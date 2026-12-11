import type { BookSummary } from "@lab-contract/api";
import type { StopCase, StopScorecard } from "@lab-contract/schemas";

/*
 * Watch one strategy on this device, with no wallet or account. The visitor's
 * last reviewed state (a "snapshot") is kept in localStorage, and the next
 * visit compares a fresh read against it. Sample and live watches use
 * separate keys, so a sample event can never mark live activity as seen.
 */

export type WatchMode = "sample" | "live";
export const watchKey = (mode: WatchMode) => `lab:watch:v1:${mode}`;

export type CaseState = StopCase["outcome"]["state"];
export type StopCounts = {
  triggered: number;
  closed: number;
  stillClosing: number;
  within: number;
  over: number;
  incomplete: number;
};
export type WatchSnapshot = {
  /** When the visitor's browser read this state. */
  at: string;
  /** The scorecard's own read time. */
  asOf: string;
  /** The book's last completed run, when the source reports one. */
  lastRunAt: string | null;
  stops: StopCounts;
  /** Outcome per position on the newest page only. Counts cover the whole book. */
  cases: Record<string, CaseState>;
};
export type Watch = { v: 1; bookId: string; since: string; seen: WatchSnapshot | null };

export function startWatch(bookId: string, at: string): Watch {
  return { v: 1, bookId, since: at, seen: null };
}

export function markSeen(watch: Watch, snapshot: WatchSnapshot): Watch {
  return { ...watch, seen: snapshot };
}

export function snapshotOf(card: StopScorecard, lastRunAt: string | null, at: string): WatchSnapshot {
  const s = card.summary;
  return {
    at,
    asOf: card.as_of,
    lastRunAt,
    stops: {
      triggered: s.triggered,
      closed: s.closed,
      stillClosing: s.unresolved,
      within: s.within_budget,
      over: s.over_budget,
      incomplete: s.incomplete,
    },
    cases: Object.fromEntries(card.cases.items.map((c) => [c.position_id, c.outcome.state])),
  };
}

const isIso = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
const STATES = new Set<unknown>(["resolved", "unresolved", "incomplete"]);

function validSnapshot(v: unknown): v is WatchSnapshot {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  if (!isIso(s.at) || !isIso(s.asOf) || !(s.lastRunAt === null || isIso(s.lastRunAt))) return false;
  const stops = s.stops as Record<string, unknown> | null;
  if (!stops || typeof stops !== "object") return false;
  if (!["triggered", "closed", "stillClosing", "within", "over", "incomplete"].every((k) => isCount(stops[k]))) return false;
  const cases = s.cases as Record<string, unknown> | null;
  return !!cases && typeof cases === "object" && Object.values(cases).every((c) => STATES.has(c));
}

/** A stored watch, or null when it is missing, malformed, from another version or for a book that no longer exists. */
export function parseWatch(raw: string | null, bookIds: readonly string[]): Watch | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const w = v as Record<string, unknown>;
  if (w.v !== 1 || typeof w.bookId !== "string" || !bookIds.includes(w.bookId) || !isIso(w.since)) return null;
  if (w.seen !== null && !validSnapshot(w.seen)) return null;
  return { v: 1, bookId: w.bookId, since: w.since, seen: w.seen as WatchSnapshot | null };
}

export type CaseChange = { positionId: string; symbol: string; from: CaseState | null; to: CaseState };
export type WatchDiff = {
  newStops: number;
  newlyClosed: number;
  over: { from: number; to: number } | null;
  within: { from: number; to: number } | null;
  /** New or changed cases on the newest page. Older pages are not compared. */
  cases: CaseChange[];
  /** A completed run after the one the visitor saw. */
  ranAt: string | null;
  /** A completed run that changed no stop. */
  quiet: boolean;
  changed: boolean;
};

export function diffWatch(seen: WatchSnapshot, now: WatchSnapshot, card: StopScorecard): WatchDiff {
  const newStops = Math.max(0, now.stops.triggered - seen.stops.triggered);
  const newlyClosed = Math.max(0, now.stops.closed - seen.stops.closed);
  const over = now.stops.over !== seen.stops.over ? { from: seen.stops.over, to: now.stops.over } : null;
  const within = now.stops.within !== seen.stops.within ? { from: seen.stops.within, to: now.stops.within } : null;
  const cases: CaseChange[] = [];
  for (const c of card.cases.items) {
    const before = seen.cases[c.position_id] ?? null;
    if (before === c.outcome.state) continue;
    // A case missing from the old page may simply have been older; call it new only if the count grew.
    if (before === null && !newStops) continue;
    cases.push({ positionId: c.position_id, symbol: c.token.symbol, from: before, to: c.outcome.state });
  }
  const ranAt =
    now.lastRunAt && (!seen.lastRunAt || Date.parse(now.lastRunAt) > Date.parse(seen.lastRunAt)) ? now.lastRunAt : null;
  const changed =
    newStops > 0 ||
    newlyClosed > 0 ||
    over !== null ||
    within !== null ||
    now.stops.incomplete !== seen.stops.incomplete ||
    cases.length > 0;
  return { newStops, newlyClosed, over, within, cases, ranAt, quiet: !!ranAt && !changed, changed };
}

/**
 * The case a shared link names: from the loaded page, as the book's worst
 * case, or by reading older pages until it turns up.
 */
export async function findStopCase(
  card: StopScorecard,
  positionId: string,
  load: (offset: number) => Promise<StopScorecard>,
): Promise<StopCase | null> {
  const here = card.cases.items.find((c) => c.position_id === positionId);
  if (here) return here;
  if (card.summary.worst_over_budget?.position_id === positionId) return card.summary.worst_over_budget;
  const { limit, total } = card.cases;
  for (let offset = 0; offset < total; offset += limit) {
    if (offset === card.cases.offset) continue;
    const page = await load(offset);
    const found = page.cases.items.find((c) => c.position_id === positionId);
    if (found) return found;
  }
  return null;
}

export type Availability = { label: string; detail: string; tone: "positive" | "neutral" | "warning"; signals: boolean };

/** Whether following a strategy can deliver wallet signals, said before any wallet step. */
export function signalAvailability(book: {
  sample: boolean;
  liveMode?: BookSummary["live_mode"];
  enabled?: boolean;
}): Availability {
  if (book.sample)
    return {
      label: "Sample · no live signals",
      detail: "This preview runs on sample data, so following can’t deliver signals yet. You can still watch it on this device.",
      tone: "neutral",
      signals: false,
    };
  if (!book.liveMode)
    return {
      label: "Signals unknown",
      detail: "The Lab hasn’t read how this strategy runs yet, so it can’t say whether following sends signals.",
      tone: "neutral",
      signals: false,
    };
  if (book.enabled === false)
    return {
      label: "Paused",
      detail: "This strategy is paused, so it sends no signals until it is switched back on.",
      tone: "warning",
      signals: false,
    };
  switch (book.liveMode) {
    case "alert":
      return {
        label: "Sends wallet signals",
        detail: "When it wants to trade, followers get a signal on the Trade desk to review and sign.",
        tone: "positive",
        signals: true,
      };
    case "auto":
      return {
        label: "Trades its own wallet",
        detail: "This strategy trades the Lab’s own wallet, so followers get no signals. Watch it to see its results.",
        tone: "neutral",
        signals: false,
      };
    default:
      return {
        label: "Paper only",
        detail: "This strategy trades on paper only, so it sends no wallet signals yet. Watch it to see what it does.",
        tone: "neutral",
        signals: false,
      };
  }
}
