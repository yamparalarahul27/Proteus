import type { Clock } from "../lib/clock.js";

const DRAIN_MS = 20_000;
const READINESS_RETRY_MS = 1_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

type Job = {
  name: string;
  run: (scheduledAt: Date) => unknown;
};

export type IntervalJob = Job & { intervalMs: number };

export type SlotJob = Job & {
  nextSlot: (atOrAfter: Date) => Date;
  lookbackMs?: number;
  isReady?: () => boolean | Promise<boolean>;
};

export type SchedulerJob = IntervalJob | SlotJob;

export type SchedulerOptions = {
  clock: Pick<Clock, "now">;
  jobs: readonly SchedulerJob[];
  journal: (type: "JOB_FAILED", data: { job: string; error: string }) => unknown;
  log: {
    debug: (fields: { job: string }, message: string) => void;
    error: (fields: { job: string; err: unknown }, message: string) => void;
  };
};

type JobState = {
  job: SchedulerJob;
  nextAt: number;
  active?: Promise<void>;
  retry?: { slotAt: number; retryAt: number };
};

export function createScheduler({ clock, jobs, journal, log }: SchedulerOptions) {
  const states = jobs.map<JobState>((job) => {
    if ("intervalMs" in job && (!Number.isSafeInteger(job.intervalMs) || job.intervalMs <= 0)) {
      throw new RangeError(`Invalid interval for job ${job.name}`);
    }
    return { job, nextAt: Number.NaN };
  });
  if (new Set(jobs.map(({ name }) => name)).size !== jobs.length) {
    throw new Error("Scheduler job names must be unique");
  }

  let running = false;
  let accepting = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function armTimer() {
    if (!running) return;
    clearTimeout(timer);
    const nextAt = Math.min(...states.map((state) => state.retry?.retryAt ?? state.nextAt)
      .filter(Number.isFinite));
    if (!Number.isFinite(nextAt)) return;
    const delay = Math.min(MAX_TIMER_DELAY_MS, Math.max(0, nextAt - clock.now().getTime()));
    timer = setTimeout(() => { void runDue(clock.now()); }, delay);
  }

  async function reportFailure(job: string, error: unknown) {
    try {
      if (error instanceof Error && "journaled" in error && error.journaled === true) return;
      const message = error instanceof Error ? error.message : String(error);
      await journal("JOB_FAILED", { job, error: message });
    } catch (err) {
      log.error({ job, err }, "Could not journal job failure");
    }
  }

  async function execute(state: JobState, scheduledAt: number, now: number) {
    const { job } = state;
    try {
      if ("nextSlot" in job && job.isReady && !await job.isReady()) {
        const retryAt = Math.max(now, clock.now().getTime()) + READINESS_RETRY_MS;
        if (retryAt < state.nextAt && retryAt - scheduledAt < (job.lookbackMs ?? 0)) {
          state.retry = { slotAt: scheduledAt, retryAt };
          armTimer();
        }
        return;
      }
      await job.run(new Date(scheduledAt));
    } catch (error) {
      await reportFailure(job.name, error);
    }
  }

  async function runDue(now: Date, onlyJob?: string): Promise<void> {
    if (!accepting) return;
    const at = now.getTime();
    const launched: Promise<void>[] = [];

    for (const state of states) {
      if (onlyJob !== undefined && state.job.name !== onlyJob) continue;
      const scheduledAt = takeDueOccurrence(state, at);
      if (scheduledAt === undefined) continue;
      if (state.active) {
        log.debug({ job: state.job.name }, "Skipping due job while its previous run is active");
        continue;
      }
      // Claim the occurrence before invoking any job code, including synchronous handlers.
      state.active = Promise.resolve()
        .then(() => execute(state, scheduledAt, at))
        .finally(() => { delete state.active; });
      launched.push(state.active);
    }

    armTimer();
    await Promise.allSettled(launched);
  }

  function start() {
    if (running) return;
    running = true;
    accepting = true;
    void runDue(clock.now());
  }

  async function stop() {
    running = false;
    accepting = false;
    clearTimeout(timer);
    const active = states.flatMap((state) => state.active ? [state.active] : []);
    if (!active.length) return;

    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled(active),
        new Promise<void>((resolve) => { deadline = setTimeout(resolve, DRAIN_MS); }),
      ]);
    } finally {
      clearTimeout(deadline);
    }
  }

  return { runDue, start, stop };
}

function takeDueOccurrence(state: JobState, now: number): number | undefined {
  const { job } = state;
  if ("intervalMs" in job) {
    const nextAt = Number.isNaN(state.nextAt) ? now : state.nextAt;
    if (nextAt > now) return;
    const scheduledAt = nextAt + Math.floor((now - nextAt) / job.intervalMs) * job.intervalMs;
    state.nextAt = scheduledAt + job.intervalMs;
    return scheduledAt;
  }

  const earliest = job.lookbackMs === undefined ? now : now - job.lookbackMs + 1;
  if (Number.isNaN(state.nextAt) || (job.lookbackMs !== undefined && state.nextAt < earliest)) {
    state.nextAt = job.nextSlot(new Date(earliest)).getTime();
  }
  if (state.nextAt <= now) {
    const scheduledAt = state.nextAt;
    state.nextAt = job.nextSlot(new Date(now + 1)).getTime();
    delete state.retry;
    return scheduledAt;
  }
  if (state.retry && state.retry.retryAt <= now) {
    const { slotAt } = state.retry;
    delete state.retry;
    if (slotAt >= earliest) return slotAt;
  }
}
