/**
 * Long-Tail Lab backend client. Every response is validated with the shared
 * contract schemas, then mapped to the dashboard's existing types. Decimal
 * strings become numbers only here.
 */
import type { z } from "zod";
import {
  apiErrorSchema,
  bookDetailSchema,
  booksResponseSchema,
  healthSchema,
  positionDetailSchema,
  positionsResponseSchema,
  regimeResponseSchema,
  screenerResponseSchema,
  stopScorecardSchema,
  tokenDetailSchema,
} from "@lab-contract/schemas";
import type {
  BookDetail as ApiBookDetail,
  ExitReason,
  Fill as ApiFill,
  Health as ApiHealth,
  Position as ApiPosition,
  RegimeSnapshot as ApiRegimeSnapshot,
  ScreenRow as ApiScreenRow,
  TokenDetail as ApiTokenDetail,
} from "@lab-contract/api";
import {
  books as bookCopy,
  type Book,
  type BookId,
  type Position,
  type ScreenToken,
} from "./mock-data";

type Fetch = typeof fetch;

/** INT-002: the labels the positions table already uses. */
export const EXIT_REASON_LABELS: Record<ExitReason, string> = {
  STOP: "Stop hit",
  TRAIL: "Trailing stop",
  TIME: "Time limit",
  KILL: "Kill switch",
  MANUAL: "Manual",
};

/** INT-003: screen reason codes (backend/docs/06 §1) as screener labels. */
export const SCREEN_REASON_LABELS: Record<string, string> = {
  EXCLUDED: "Excluded token",
  NO_POOL: "No pool",
  LOW_LIQUIDITY: "Low liquidity",
  LOW_VOLUME: "Low volume",
  TOO_NEW: "Pool too young",
  AUTHORITY_UNKNOWN: "Authority unchecked",
  MINT_AUTHORITY: "Mint authority active",
  FREEZE_AUTHORITY: "Freeze authority active",
  NO_PRICE: "No reference price",
  PRICE_GAP: "Price gap over 2%",
};

export const exitReasonLabel = (code: ExitReason) => EXIT_REASON_LABELS[code];

/** Unknown future codes still read as words rather than constants. */
export function screenReasonLabel(code: string) {
  if (SCREEN_REASON_LABELS[code]) return SCREEN_REASON_LABELS[code];
  const words = code.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const num = (value: string) => Number(value);
const bookIds = new Set<string>(bookCopy.map((b) => b.id));
const isBookId = (id: string): id is BookId => bookIds.has(id);
export const shortMint = (mint: string) => `${mint.slice(0, 4)}…${mint.slice(-4)}`;

/**
 * Product copy (name, number, kind, description, entry and exit text) stays
 * from the fixture books; numbers come from the backend. Unknown book ids
 * return null because `BookId` is a closed set.
 */
export function mapBook(detail: ApiBookDetail): Book | null {
  if (!isBookId(detail.id)) return null;
  const copy = bookCopy.find((b) => b.id === detail.id)!;
  const { stop_pct, max_hold_hours, trail_pct, trail_trigger_pct } =
    detail.params;
  const trail =
    typeof trail_trigger_pct === "number" && typeof trail_pct === "number"
      ? trail_trigger_pct > 0
        ? `${trail_pct}% after +${trail_trigger_pct}%`
        : "None"
      : copy.trail;
  return {
    ...copy,
    id: detail.id,
    stopPct: typeof stop_pct === "number" ? stop_pct : copy.stopPct,
    holdDays:
      typeof max_hold_hours === "number" ? max_hold_hours / 24 : copy.holdDays,
    trail,
    risk: num(detail.risk.risk_per_trade_usd),
    pot: num(detail.risk.pot_usd),
    maxSlots: detail.risk.max_open,
    dailyBrake: num(detail.risk.daily_loss_limit_usd),
    liveMode: detail.live_mode,
    enabled: detail.enabled,
    lastRunAt: detail.last_run_at,
    nextRunAt: detail.next_run_at,
  };
}

/**
 * A token logo the dashboard may load: a well-formed https URL of reasonable
 * length, as the backend stores it. Anything else draws the generated mark.
 */
export function tokenImage(url: string | null | undefined): string | null {
  if (!url || url.length > 2048) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const withImage = (url: string | null | undefined) => {
  const image = tokenImage(url);
  return image ? { image } : {};
};

/**
 * The backend folds each fill's fee into `entry_price`, `entry_cost_usd` and
 * `exit_price` (backend/docs/06 §4.3). The dashboard's `netPnl` subtracts
 * `fees` itself, so entry capital and prices here are before fees. That keeps
 * `netPnl` equal to the backend's `pnl_usd` (closed) and
 * `unrealized_pnl_usd` (open) instead of counting the fees twice.
 */
export function mapPosition(
  position: ApiPosition,
  fills: ApiFill[],
): Position | null {
  if (!isBookId(position.book_id)) return null;
  const qty = num(position.qty);
  const buy = fills.find((f) => f.side === "buy");
  const sell = fills.findLast((f) => f.side === "sell");
  const buyFee = buy ? num(buy.fee_usd) : 0;
  const sellFee = sell ? num(sell.fee_usd) : 0;
  const cost = num(position.entry_cost_usd) - buyFee;
  const closed = position.status === "closed";
  const exitPrice = num(position.exit_price ?? position.last_price);
  return {
    id: position.id,
    bookId: position.book_id,
    mint: position.token.mint,
    symbol: position.token.symbol,
    name: position.token.name,
    entry: qty > 0 ? cost / qty : num(position.entry_price),
    mark: closed
      ? qty > 0
        ? exitPrice + sellFee / qty
        : exitPrice
      : num(position.last_price),
    cost,
    fees: fills.reduce((n, f) => n + num(f.fee_usd), 0),
    openedAt: position.opened_at,
    ...(closed && position.closed_at ? { closedAt: position.closed_at } : {}),
    ...(closed && position.exit_reason
      ? { exitReason: exitReasonLabel(position.exit_reason) }
      : {}),
    high: num(position.high_price),
    // Fills store Jupiter's signed impact; the dashboard shows the cost.
    impact: buy ? -num(buy.price_impact_pct) : 0,
    mode: position.mode === "auto" ? "live" : "paper",
    ...(position.wallet ? { wallet: position.wallet } : {}),
    ...(buy?.tx_signature ? { buyTx: buy.tx_signature } : {}),
    ...(sell?.tx_signature ? { sellTx: sell.tx_signature } : {}),
    // The levels the backend stored at entry. They are market prices, so the
    // fee adjustment above doesn't apply, and later book changes can't move them.
    stop: num(position.stop_price),
    closesBy: position.closes_by,
    trailStop:
      position.trail_armed && position.trail_price !== null
        ? num(position.trail_price)
        : null,
    ...withImage(position.token.image_url),
  };
}

/**
 * The screener contract has no 24-hour change or reference/pool price gap,
 * so `change` and `gap` are NaN and the dashboard shows a dash. Authorities
 * come from the token detail when it has them, otherwise from the reasons.
 * The mint, the backend's `passed` and the raw reason codes are kept as sent:
 * the verdict and every link come from them, never from the symbol.
 */
export function mapScreenRow(
  row: ApiScreenRow,
  detail?: ApiTokenDetail,
  knownName?: string,
): ScreenToken {
  const has = (code: string) => row.reasons.includes(code);
  const unknown = has("AUTHORITY_UNKNOWN");
  return {
    mint: row.mint,
    symbol: row.symbol,
    name: detail?.name || knownName || shortMint(row.mint),
    price: num(row.price_usd),
    change: Number.NaN,
    liquidity: num(row.liquidity_usd),
    volume: num(row.volume_24h_usd),
    age: Math.floor(num(row.pool_age_days)),
    mintRevoked:
      detail?.mint_authority_revoked ?? (!unknown && !has("MINT_AUTHORITY")),
    freezeRevoked:
      detail?.freeze_authority_revoked ??
      (!unknown && !has("FREEZE_AUTHORITY")),
    gap: Number.NaN,
    passed: row.passed,
    codes: [...row.reasons],
    reasons: row.reasons.map(screenReasonLabel),
    ...withImage(row.image_url),
  };
}

/** What the regime panel shows. Null means the backend has no value yet. */
export type LabRegime = {
  state: "RISK_ON" | "RISK_OFF" | null;
  at: string | null;
  solPrice: number | null;
  sol3dAvg: number | null;
  breadthUp: number | null;
  breadthCount: number | null;
  breadthPct: number | null;
  impactCapPct: number | null;
  killSwitch: boolean | null;
};

export function mapRegime(
  snapshot: ApiRegimeSnapshot | null,
  health?: ApiHealth,
  impactCapPct?: string,
): LabRegime {
  const pct = snapshot ? num(snapshot.breadth_up_pct) : null;
  return {
    state: snapshot?.state ?? null,
    at: snapshot?.at ?? null,
    solPrice: snapshot ? num(snapshot.sol_price) : null,
    sol3dAvg: snapshot ? num(snapshot.sol_3d_avg) : null,
    breadthUp:
      snapshot && pct !== null
        ? Math.round((snapshot.breadth_count * pct) / 100)
        : null,
    breadthCount: snapshot?.breadth_count ?? null,
    breadthPct: pct,
    impactCapPct: impactCapPct === undefined ? null : num(impactCapPct),
    killSwitch: health?.kill_switch ?? null,
  };
}

/** When an outside source last answered the backend, and whether the backend counts it stale. */
export type SourceTime = { lastOkAt: string | null; stale: boolean };
export type LabSources = { coingecko: SourceTime; jupiter: SourceTime; rpc: SourceTime };

/** Each source's last answer. Its error text is for the backend's operators, so it stays out. */
export function mapSources(health: ApiHealth): LabSources {
  const time = ({ last_ok_at, stale }: ApiHealth["sources"]["rpc"]): SourceTime => ({ lastOkAt: last_ok_at, stale });
  return {
    coingecko: time(health.sources.coingecko),
    jupiter: time(health.sources.jupiter),
    rpc: time(health.sources.rpc),
  };
}

export class LabApiError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(`${path} failed with ${status} ${code}`);
    this.name = "LabApiError";
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 200;
/** The stop scorecard's page size: the backend's default. */
export const STOP_PAGE_LIMIT = 50;

export function createLabApi(baseUrl: string, fetchImpl: Fetch = fetch) {
  const base = baseUrl.replace(/\/+$/, "");
  async function get<T extends z.ZodType>(
    path: string,
    schema: T,
    cancel?: AbortSignal,
  ): Promise<z.infer<T>> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetchImpl(`${base}/api${path}`, {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout,
      });
    } catch {
      throw new LabApiError(path, 0, "NETWORK");
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = apiErrorSchema.safeParse(body);
      throw new LabApiError(
        path,
        response.status,
        error.success ? error.data.error.code : "HTTP_ERROR",
      );
    }
    return schema.parse(body);
  }
  const id = encodeURIComponent;
  return {
    books: () => get("/books", booksResponseSchema),
    book: (bookId: string) => get(`/books/${id(bookId)}`, bookDetailSchema),
    /**
     * Open and closed positions, every page: paper by default, or the live
     * wallet's (`auto`). Only rows of that mode are kept, so a filter the
     * backend ignores can't mix the two.
     */
    async positions(mode: "paper" | "auto" = "paper") {
      const items: ApiPosition[] = [];
      for (let offset = 0; ; offset += PAGE_LIMIT) {
        const page = await get(
          `/positions?status=all&mode=${mode}&limit=${PAGE_LIMIT}&offset=${offset}`,
          positionsResponseSchema,
        );
        items.push(...page.items.filter((p) => p.mode === mode));
        if (!page.items.length || offset + PAGE_LIMIT >= page.total)
          return items;
      }
    },
    position: (positionId: string, cancel?: AbortSignal) =>
      get(`/positions/${id(positionId)}`, positionDetailSchema, cancel),
    /** B20 fixed-stop outcomes for one book: all-time totals and one page of cases. */
    stopScorecard: (bookId: string, offset = 0, cancel?: AbortSignal) =>
      get(
        `/books/${id(bookId)}/stop-scorecard?limit=${STOP_PAGE_LIMIT}&offset=${offset}`,
        stopScorecardSchema,
        cancel,
      ),
    screener: () => get("/screener", screenerResponseSchema),
    regime: () => get("/regime", regimeResponseSchema),
    health: () => get("/health", healthSchema),
    token: (mint: string) => get(`/tokens/${id(mint)}`, tokenDetailSchema),
  };
}

export type LabApi = ReturnType<typeof createLabApi>;
