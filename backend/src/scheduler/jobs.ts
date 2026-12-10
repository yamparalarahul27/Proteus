import type { SchedulerJob } from "./scheduler.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

type TimingSettings = {
  discovery_interval_sec: number;
  regime_interval_sec: number;
  book_interval_hours: number;
  book_slot_offset_min: number;
  positions_interval_sec: number;
  signal_expiry_interval_sec: number;
  proof_time_utc: string;
};

export type JobRegistrations = {
  settings: TimingSettings;
  discovery: () => unknown;
  screen: () => unknown;
  regime: () => unknown;
  // The book runner claims each (book_id, slot) in the database before doing any work.
  books: (slot: Date) => unknown;
  positions: () => unknown;
  expireSignals: () => unknown;
  reconcile: () => unknown;
  proof: () => unknown;
  retryProof: () => unknown;
  hasScreenRun: () => boolean | Promise<boolean>;
  hasRegimeSnapshot: () => boolean | Promise<boolean>;
  hasSubmittedSignals: () => boolean | Promise<boolean>;
};

export function registerJobs(services: JobRegistrations): SchedulerJob[] {
  const { settings } = services;
  const bookOffset = settings.book_slot_offset_min * MINUTE_MS;
  const [proofHour = Number.NaN, proofMinute = Number.NaN, proofSecond = 0] = settings.proof_time_utc
    .split(":")
    .map(Number);
  const proofOffset = proofHour * HOUR_MS + proofMinute * MINUTE_MS + proofSecond * 1_000;

  return [
    {
      name: "discovery",
      intervalMs: settings.discovery_interval_sec * 1_000,
      run: async () => {
        await services.discovery();
        await services.screen();
      },
    },
    { name: "regime", intervalMs: settings.regime_interval_sec * 1_000, run: services.regime },
    {
      name: "books",
      lookbackMs: 30 * MINUTE_MS,
      nextSlot: (atOrAfter) => {
        const at = atOrAfter.getTime();
        const day = Math.floor(at / DAY_MS) * DAY_MS;
        const hours = Math.ceil((at - day - bookOffset) / HOUR_MS);
        const slotHour = Math.ceil(hours / settings.book_interval_hours) * settings.book_interval_hours;
        return new Date(day + (slotHour < 24 ? slotHour * HOUR_MS : DAY_MS) + bookOffset);
      },
      isReady: async () => {
        const [screen, regime] = await Promise.all([services.hasScreenRun(), services.hasRegimeSnapshot()]);
        return screen && regime;
      },
      run: services.books,
    },
    { name: "positions", intervalMs: settings.positions_interval_sec * 1_000, run: services.positions },
    { name: "signal-expiry", intervalMs: settings.signal_expiry_interval_sec * 1_000, run: services.expireSignals },
    {
      name: "reconcile",
      intervalMs: 15_000,
      run: async () => {
        if (await services.hasSubmittedSignals()) await services.reconcile();
      },
    },
    {
      name: "proof",
      nextSlot: (atOrAfter) => {
        const at = atOrAfter.getTime();
        const slot = Math.floor(at / DAY_MS) * DAY_MS + proofOffset;
        return new Date(slot < at ? slot + DAY_MS : slot);
      },
      run: () => services.proof(),
    },
    { name: "proof-retry", intervalMs: HOUR_MS, run: services.retryProof },
  ];
}
