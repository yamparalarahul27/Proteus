/**
 * Fixed-stop outcomes for one strategy (B20, backend/docs/08-Stop-Loss-Scorecard.md).
 * The backend grades every stop from raw records and sends the result; this
 * file only picks sample data, formats the grades and loads live cards.
 */
import {
  positionDetailSchema,
  stopScorecardSchema,
  type StopCase,
  type StopScorecard,
} from "@lab-contract/schemas";
import type { PositionDetail } from "@lab-contract/api";
import mixedFixture from "@lab-contract/fixtures/stop-scorecard.json";
import emptyFixture from "@lab-contract/fixtures/stop-scorecard-empty.json";
import detailFixture from "@lab-contract/fixtures/stop-position-detail.json";
import { usd } from "./mock-data";

export type { StopCase, StopScorecard };
export type ResolvedStop = NonNullable<StopScorecard["summary"]["worst_over_budget"]>;

/* ------------------------------------------------------------ sample data */

// The mixed sample belongs to Trending Control. Other books get an empty card
// with their own id, so the sample never shows one book's stops under another.
const sampleMixed = stopScorecardSchema.parse(mixedFixture);
const sampleEmpty = stopScorecardSchema.parse(emptyFixture);
const sampleDetail = positionDetailSchema.parse(detailFixture);
export const SAMPLE_STOP_BOOK = sampleMixed.book_id;

export function sampleStopScorecard(bookId: string): StopScorecard {
  return bookId === sampleMixed.book_id ? sampleMixed : { ...sampleEmpty, book_id: bookId };
}

/** The sample timeline exists only for the sample's worst case. */
export function sampleStopDetail(positionId: string): PositionDetail | null {
  return positionId === sampleDetail.id ? sampleDetail : null;
}

/* --------------------------------------------------------------- grading */

export type StopSummary = {
  triggered: number;
  closed: number;
  stillClosing: number;
  incomplete: number;
  within: number;
  over: number;
  /** Closed stops with a grade: within + over. */
  graded: number;
  withinPct: number | null;
  /** "1 of 2 graded exits within budget", count before percentage. */
  gradedLine: string;
  /** The book's largest overrun, from the summary, so it can be off this page. */
  worst: ResolvedStop | null;
};

export function stopSummary(card: StopScorecard): StopSummary {
  const s = card.summary;
  const graded = s.within_budget + s.over_budget;
  return {
    triggered: s.triggered,
    closed: s.closed,
    stillClosing: s.unresolved,
    incomplete: s.incomplete,
    within: s.within_budget,
    over: s.over_budget,
    graded,
    withinPct: graded ? (s.within_budget / graded) * 100 : null,
    gradedLine: graded
      ? `${s.within_budget} of ${graded} graded ${graded === 1 ? "exit" : "exits"} within budget`
      : "No graded exits yet",
    worst: s.worst_over_budget,
  };
}

export type CaseState = "within" | "over" | "closing" | "incomplete";

export function caseState(stop: StopCase): CaseState {
  switch (stop.outcome.state) {
    case "resolved":
      return stop.outcome.within_budget ? "within" : "over";
    case "unresolved":
      return "closing";
    case "incomplete":
      return "incomplete";
  }
}

export const CASE_LABELS: Record<CaseState, string> = {
  within: "Within budget",
  over: "Over budget",
  closing: "Still closing",
  incomplete: "Incomplete",
};

/**
 * The backend's boolean grade decides the words: a positive overrun that
 * rounds to zero cents is still over budget.
 */
export function overrunText(outcome: { shortfall_usd: string; within_budget: boolean }) {
  const amount = Number(outcome.shortfall_usd);
  if (!outcome.within_budget)
    return amount > 0 ? `${usd(amount)} over budget` : "Under $0.01 over budget";
  return amount === 0 ? "On budget" : `${usd(Math.abs(amount))} under budget`;
}

/** Trigger to recorded fill: "33s", "1m 05s", "2h 03m", "1d 4h". */
export function elapsedText(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86_400),
    h = Math.floor((s % 86_400) / 3600),
    m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

/** Raw USDC (6 decimals) as a dollar amount, without floating-point steps. */
export function rawUsdc(raw: string) {
  const digits = raw.replace(/^0+(?=\d)/, "").padStart(7, "0");
  return Number(`${digits.slice(0, -6)}.${digits.slice(-6)}`);
}

/* -------------------------------------------------------------- evidence */

const EVIDENCE_KINDS = ["ENTRY_FILLED", "EXIT_TRIGGERED", "EXIT_RETRY", "EXIT_FILLED"] as const;
type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export type EvidenceStep = {
  seq: number;
  at: string;
  /** UTC day of the journal row, which names its daily proof. */
  day: string;
  kind: EvidenceKind;
  /** The rows the grade was computed from. */
  graded: boolean;
  /** A retry's recorded error, when it has one. */
  note?: string;
};

/** The position's public journal rows that tell the stop's story, by sequence. */
export function stopEvidence(detail: PositionDetail, stop: StopCase): EvidenceStep[] {
  const fillSeq = stop.outcome.state === "resolved" ? stop.outcome.fill_seq : null;
  return detail.events
    .filter((e): e is typeof e & { kind: EvidenceKind } =>
      (EVIDENCE_KINDS as readonly string[]).includes(e.kind) && e.position_id === stop.position_id,
    )
    .sort((a, b) => a.seq - b.seq)
    .map((e) => {
      const error = e.kind === "EXIT_RETRY" ? e.payload.error : undefined;
      return {
        seq: e.seq,
        at: e.at,
        day: e.at.slice(0, 10),
        kind: e.kind,
        graded: e.seq === stop.trigger_seq || e.seq === fillSeq,
        ...(typeof error === "string" && error ? { note: error } : {}),
      };
    });
}

/** Distinct UTC days, in order. A stop can cross midnight. */
export function evidenceDays(steps: EvidenceStep[]) {
  return [...new Set(steps.map((s) => s.day))];
}

/* --------------------------------------------------------------- loading */

export type StopCardState = {
  bookId: string | null;
  offset: number;
  card: StopScorecard | null;
  /** The backend's `as_of` for the card shown. */
  readAt: string | null;
  /** The latest request's failure, kept until a request succeeds. */
  error: string | null;
  pending: boolean;
};
export type StopCardStatus = "loading" | "ready" | "stale" | "error";

export function stopCardStatus(state: StopCardState): StopCardStatus {
  if (state.card) return state.error ? "stale" : "ready";
  return state.error ? "error" : "loading";
}

type LoadCard = (bookId: string, offset: number, signal: AbortSignal) => Promise<StopScorecard>;

/**
 * One book's card at a time. Selecting another book cancels the request in
 * flight and ignores its answer. A failed refresh keeps the last card and its
 * time, and marks it stale.
 */
export function createStopCardStore({
  load,
  onChange,
}: {
  load: LoadCard;
  onChange: (state: StopCardState) => void;
}) {
  let state: StopCardState = {
    bookId: null,
    offset: 0,
    card: null,
    readAt: null,
    error: null,
    pending: false,
  };
  let inflight: AbortController | null = null;
  const set = (next: StopCardState) => {
    state = next;
    onChange(state);
  };
  const start = () => {
    const { bookId, offset } = state;
    if (bookId === null) return;
    inflight?.abort();
    const request = new AbortController();
    inflight = request;
    set({ ...state, pending: true });
    load(bookId, offset, request.signal).then(
      (card) => {
        if (inflight !== request) return;
        inflight = null;
        set({ ...state, card, readAt: card.as_of, error: null, pending: false });
      },
      (error: unknown) => {
        if (inflight !== request) return;
        inflight = null;
        set({ ...state, error: error instanceof Error ? error.message : String(error), pending: false });
      },
    );
  };
  return {
    get: () => state,
    select(bookId: string, offset = 0) {
      if (bookId === state.bookId && offset === state.offset && (state.pending || state.card)) return;
      const sameBook = bookId === state.bookId;
      state = {
        bookId,
        offset,
        card: sameBook ? state.card : null,
        readAt: sameBook ? state.readAt : null,
        error: null,
        pending: false,
      };
      start();
    },
    /** Reread the current page, unless a request is already running. */
    refresh() {
      if (!inflight) start();
    },
    dispose() {
      inflight?.abort();
      inflight = null;
    },
  };
}
