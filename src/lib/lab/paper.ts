/**
 * The paper wallet's backend.
 *
 * It answers the same calls the Lab backend answers for a real wallet
 * (backend/docs/03 §2.2), in the same shapes, from the sample strategies and
 * tokens. Nothing leaves the browser: signals, quotes, fills and exits are
 * simulated and kept on this device. Trades are sized as the backend sizes
 * them (backend/docs/06 §4.1), so a paper trade is the size a real one is.
 */
import type { BookSummary, ExitReason, Position, PreparedSignal, Signal } from "@lab-contract/api";
import { books as sampleBooks, tokens as sampleTokens, type Book } from "./mock-data";
import { exitPlan } from "./plan";
import { USDC_MINT, groupDecimal, rawToUnits } from "./quote";
import { WalletApiError, fromBase64, toBase64, type WalletApi } from "./wallet";

export const PAPER_KEY = "lab:paper:v1";
export const PAPER_WALLET = "Paper wallet";
/** A signal stays open as long as a real one does. */
export const SIGNAL_WINDOW_MS = 5 * 60_000;
/** A strategy's first buy arrives this long after you follow it. */
export const ARRIVE_MS = 4_000;
/** After a skip or an expiry, the next signal arrives this much later. */
export const AGAIN_MS = 8_000;
/** Each fill pays this share of its value in fees, as the sample fills do. */
export const FEE_RATE = 0.002;
/** Solana's network fee on each swap, in dollars. */
export const TX_FEE_USD = 0.01;
/** The steps a fast-forward takes over a position's whole time limit. */
export const REPLAY_STEPS = 56;
const DECIMALS = 6;
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ state */

/** What a position has paid so far, and the price it was quoted before impact. */
export type PaperCosts = { quoted: number; fees: number; impact: number };
/** An exit that fired and waits for its sell to be signed. */
export type PaperExit = { reason: Exclude<ExitReason, "KILL" | "MANUAL">; price: number };
type PaperQuote = { request: string; price: number; out: number; impactPct: number; inUsd: number };

export type PaperState = {
  v: 1;
  address: string;
  /** The guided setup is on until it finishes or is closed. */
  setup: boolean;
  following: string[];
  signals: Signal[];
  positions: Position[];
  quotes: Record<string, PaperQuote>;
  costs: Record<string, PaperCosts>;
  exits: Record<string, PaperExit>;
  /** How far each position's fast-forward has run, in steps. */
  steps: Record<string, number>;
  /** Whether the person saved exits of their own on a position. */
  exitsSet: boolean;
  seq: number;
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A paper address: base58 like a real one, and plainly not one, since it starts with "Paper". */
export function paperAddress(random: (n: number) => Uint8Array = randomBytes) {
  return `Paper${[...random(39)].map((b) => B58[b % 58]).join("")}`;
}

export function freshPaper(address = paperAddress()): PaperState {
  return {
    v: 1,
    address,
    setup: false,
    following: [],
    signals: [],
    positions: [],
    quotes: {},
    costs: {},
    exits: {},
    steps: {},
    exitsSet: false,
    seq: 0,
  };
}

/* ------------------------------------------------------------------ store */

export type PaperStore = { read(): PaperState; write(next: PaperState): void; now(): number };

let cachedRaw: string | null | undefined;
let cached: PaperState | null = null;
const listeners = new Set<() => void>();

function parse(raw: string | null): PaperState | null {
  if (!raw) return null;
  try {
    const state = JSON.parse(raw) as PaperState;
    return state?.v === 1 && typeof state.address === "string" ? state : null;
  } catch {
    return null;
  }
}

/** The paper wallet's state on this device. Unchanged reads return the same object. */
export function readPaper(): PaperState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PAPER_KEY);
  } catch {
    // Storage off: the paper wallet lasts for this page only.
    if (cached) return cached;
  }
  if (cached && raw === cachedRaw) return cached;
  // Nothing stored yet: one fresh state for the page, saved on its first change.
  if (raw === null && cached && cachedRaw === null) return cached;
  cachedRaw = raw;
  cached = parse(raw) ?? freshPaper();
  return cached;
}

export const paperStore: PaperStore = {
  read: readPaper,
  write(next) {
    const raw = JSON.stringify(next);
    try {
      localStorage.setItem(PAPER_KEY, raw);
    } catch {
      // Storage off: kept in memory instead.
    }
    cachedRaw = raw;
    cached = next;
    listeners.forEach((l) => l());
  },
  now: () => Date.now(),
};

export function subscribePaper(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PAPER_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Start over: the same paper address, nothing followed, held or signed. */
export function resetPaper(store: PaperStore = paperStore, setup = true) {
  store.write({ ...freshPaper(store.read().address), setup });
}

/** Keep the strategy's exits: the exits step is done without moving them. */
export function keepPaperExits(store: PaperStore = paperStore) {
  const state = store.read();
  if (!state.exitsSet) store.write({ ...state, exitsSet: true });
}

export function setPaperSetup(on: boolean, store: PaperStore = paperStore) {
  const state = store.read();
  if (state.setup !== on) store.write({ ...state, setup: on });
}

/* ---------------------------------------------------------------- helpers */

/** A decimal string the contract accepts, with about eight significant digits. */
export function dec(n: number) {
  const places = Math.min(12, Math.max(2, 7 - Math.floor(Math.log10(Math.abs(n) || 1))));
  return n.toFixed(places);
}
const usd2 = (n: number) => n.toFixed(2);
const iso = (ms: number) => new Date(ms).toISOString();
const clone = (s: PaperState): PaperState => JSON.parse(JSON.stringify(s));
const ACTIVE = new Set<Signal["status"]>(["pending", "prepared"]);

const passed = sampleTokens.filter((t) => t.passed);
const bookOf = (id: string): Book | undefined => sampleBooks.find((b) => b.id === id);

/** The sample token a strategy's paper buy picks: a different one per strategy. */
export function paperToken(bookId: string) {
  const i = Math.max(0, sampleBooks.findIndex((b) => b.id === bookId));
  return passed[i % passed.length];
}

/** The trade size: the strategy's risk over its stop distance, rounded down to cents (backend/docs/06 §4.1). */
export const paperNotional = (book: Pick<Book, "risk" | "stopPct">) =>
  Math.floor((book.risk / (book.stopPct / 100)) * 100) / 100;

/** Price impact grows with the trade's share of the pool: 2% for each 1% of it, and at least 0.05%. */
export const paperImpact = (notional: number, liquidity: number) =>
  Math.max(0.05, Math.round((notional / liquidity) * 200 * 100) / 100);

/** Whole units from a raw integer amount, as the quote states them. */
const units = (raw: string) => rawToUnits(raw, DECIMALS);
const rawOf = (amount: number) => String(Math.floor(amount * 10 ** DECIMALS));

/** What the paper transaction carries, so the paper wallet can show it before you approve. */
export type PaperSwap = { paper: true; send: string; receive: string };
export function readPaperSwap(transaction: Uint8Array): PaperSwap | null {
  try {
    const swap = JSON.parse(new TextDecoder().decode(transaction)) as PaperSwap;
    return swap?.paper === true ? swap : null;
  } catch {
    return null;
  }
}
const encodeSwap = (swap: PaperSwap) => toBase64(new TextEncoder().encode(JSON.stringify(swap)));

/* ------------------------------------------------------------------- desk */

function newSignal(
  s: PaperState,
  input: Pick<Signal, "book_id" | "side" | "token" | "position_id" | "notional_usd" | "reason">,
  at: number,
): Signal {
  s.seq += 1;
  return {
    id: `paper-signal-${s.seq}`,
    wallet: s.address,
    status: "pending",
    reject_reason: null,
    created_at: iso(at),
    expires_at: iso(at + SIGNAL_WINDOW_MS),
    ...input,
  };
}

/** What a strategy's paper buy carries: the same token, size and reason each time. */
function buyInput(bookId: string) {
  const book = bookOf(bookId);
  if (!book) return null;
  const token = paperToken(bookId);
  return {
    book_id: bookId,
    side: "buy" as const,
    token: { mint: token.mint, symbol: token.symbol, image_url: null },
    position_id: null,
    notional_usd: usd2(paperNotional(book)),
    reason: "Passed all six safety checks and is trending up (sample token)",
  };
}

function buySignal(s: PaperState, bookId: string, at: number): Signal | null {
  const input = buyInput(bookId);
  return input ? newSignal(s, input, at) : null;
}

/**
 * The buy a strategy's paper wallet is about to send, before it sends it: the
 * setup lays its card out under the scan, so nothing jumps when it arrives.
 */
export function upcomingPaperBuy(bookId: string, at: number): Signal | null {
  const input = buyInput(bookId);
  if (!input) return null;
  return {
    id: "paper-signal-upcoming",
    wallet: "",
    status: "pending",
    reject_reason: null,
    created_at: iso(at),
    expires_at: iso(at + SIGNAL_WINDOW_MS),
    ...input,
  };
}

const EXIT_TEXT: Record<PaperExit["reason"], (book: Book) => string> = {
  TRAIL: (book) => `Trailing stop hit: ${exitPlan(book).trailPct ?? 0}% under the high`,
  STOP: () => "Stop-loss hit",
  TIME: (book) => `Time limit reached after ${book.holdDays} days`,
};

function sellSignal(s: PaperState, p: Position, exit: PaperExit, at: number): Signal {
  const book = bookOf(p.book_id);
  return newSignal(
    s,
    {
      book_id: p.book_id,
      side: "sell",
      token: { mint: p.token.mint, symbol: p.token.symbol, image_url: p.token.image_url },
      position_id: p.id,
      notional_usd: null,
      reason: book ? EXIT_TEXT[exit.reason](book) : "Exit fired",
    },
    at,
  );
}

/**
 * Bring the desk up to `now`: open signals past their deadline expire, a
 * followed strategy with nothing open or waiting gets its next buy, and a
 * fired exit whose sell went unsigned gets a new sell. Returns the same
 * object when nothing changed, so a read never writes.
 */
export function tick(state: PaperState, now: number): PaperState {
  let s: PaperState | null = null;
  const edit = () => (s ??= clone(state));
  state.signals.forEach((sig, i) => {
    if (ACTIVE.has(sig.status) && Date.parse(sig.expires_at) <= now) edit().signals[i] = { ...sig, status: "expired" };
  });
  const cur = () => s ?? state;
  for (const bookId of cur().following) {
    const open = cur().positions.some((p) => p.book_id === bookId && p.status !== "closed");
    const waiting = cur().signals.some((x) => x.book_id === bookId && ACTIVE.has(x.status));
    if (open || waiting) continue;
    const next = buySignal(edit(), bookId, now + AGAIN_MS);
    if (next) edit().signals.unshift(next);
  }
  for (const p of cur().positions) {
    const exit = cur().exits[p.id];
    if (p.status !== "closing" || !exit) continue;
    if (cur().signals.some((x) => x.position_id === p.id && x.side === "sell" && ACTIVE.has(x.status))) continue;
    edit().signals.unshift(sellSignal(edit(), p, exit, now + AGAIN_MS));
  }
  return s ?? state;
}

/** Follow or unfollow. A newly followed strategy sends its first buy a few seconds later. */
export function follow(state: PaperState, bookId: string, on: boolean, now: number): PaperState {
  if (!bookOf(bookId))
    throw new WalletApiError(404, "NOT_FOUND", "The paper wallet follows the sample strategies. Pick one in the paper setup on the Trade desk.");
  const s = clone(state);
  if (on && !s.following.includes(bookId)) {
    s.following.push(bookId);
    const open = s.positions.some((p) => p.book_id === bookId && p.status !== "closed");
    const waiting = s.signals.some((x) => x.book_id === bookId && ACTIVE.has(x.status));
    const next = open || waiting ? null : buySignal(s, bookId, now + ARRIVE_MS);
    if (next) s.signals.unshift(next);
  }
  if (!on) {
    s.following = s.following.filter((id) => id !== bookId);
    // Unfollowing withdraws its waiting buys, as the backend stops sending them.
    s.signals = s.signals.filter((x) => !(x.book_id === bookId && x.side === "buy" && ACTIVE.has(x.status)));
  }
  return s;
}

/** Signals already sent, newest first. */
export const visibleSignals = (state: PaperState, now: number) =>
  state.signals.filter((x) => Date.parse(x.created_at) <= now);

function openSignal(state: PaperState, signalId: string, now: number) {
  const signal = visibleSignals(state, now).find((x) => x.id === signalId);
  if (!signal) throw new WalletApiError(404, "NOT_FOUND", "No such signal.");
  if (!ACTIVE.has(signal.status) || Date.parse(signal.expires_at) <= now)
    throw new WalletApiError(409, "SIGNAL_NOT_PENDING", "Signal is no longer open.");
  return signal;
}

/** A quote in the shape Jupiter's prepare returns, with the paper swap where the transaction goes. */
export function prepare(state: PaperState, signalId: string, now: number): { state: PaperState; prepared: PreparedSignal } {
  const signal = openSignal(state, signalId, now);
  const s = clone(state);
  s.seq += 1;
  const request = `paper-request-${s.seq}`;
  let quote: PaperQuote;
  let prepared: PreparedSignal;
  if (signal.side === "buy") {
    const token = sampleTokens.find((t) => t.mint === signal.token.mint);
    if (!token) throw new WalletApiError(404, "NOT_FOUND", "No such token.");
    const inUsd = Number(signal.notional_usd);
    const impactPct = paperImpact(inUsd, token.liquidity);
    const price = token.price * (1 + impactPct / 100);
    const raw = rawOf(inUsd / price);
    quote = { request, price: token.price, out: Number(units(raw)), impactPct, inUsd };
    prepared = {
      signal_id: signal.id,
      request_id: request,
      transaction: encodeSwap({
        paper: true,
        send: `${usd2(inUsd)} USDC`,
        receive: `${groupDecimal(units(raw))} ${token.symbol}`,
      }),
      quote: {
        in_usd: usd2(inUsd),
        out_amount: raw,
        out_mint: token.mint,
        out_symbol: token.symbol,
        out_decimals: DECIMALS,
        out_ui_amount: units(raw),
        price_impact_pct: (-impactPct).toFixed(2),
      },
      expires_at: signal.expires_at,
    };
  } else {
    const p = s.positions.find((x) => x.id === signal.position_id);
    const exit = p && s.exits[p.id];
    if (!p || !exit) throw new WalletApiError(409, "SIGNAL_NOT_PENDING", "Nothing to sell.");
    const qty = Number(p.qty);
    const token = sampleTokens.find((t) => t.mint === p.token.mint);
    const inUsd = qty * exit.price;
    const impactPct = paperImpact(inUsd, token?.liquidity ?? 500_000);
    const raw = rawOf(inUsd * (1 - impactPct / 100));
    quote = { request, price: exit.price, out: Number(units(raw)), impactPct, inUsd };
    prepared = {
      signal_id: signal.id,
      request_id: request,
      transaction: encodeSwap({
        paper: true,
        send: `${groupDecimal(p.qty)} ${p.token.symbol}`,
        receive: `${groupDecimal(units(raw))} USDC`,
      }),
      quote: {
        in_usd: usd2(inUsd),
        out_amount: raw,
        out_mint: USDC_MINT,
        out_symbol: "USDC",
        out_decimals: DECIMALS,
        out_ui_amount: units(raw),
        price_impact_pct: (-impactPct).toFixed(2),
      },
      expires_at: signal.expires_at,
    };
  }
  s.quotes[signal.id] = quote;
  s.signals = s.signals.map((x) => (x.id === signal.id ? { ...x, status: "prepared" } : x));
  return { state: s, prepared };
}

/** The signed paper swap fills: a buy opens a position with the strategy's exits, a sell closes one. */
export function submit(
  state: PaperState,
  signalId: string,
  requestId: string,
  signed: Uint8Array,
  now: number,
): { state: PaperState; signal: Signal; position: Position } {
  const signal = openSignal(state, signalId, now);
  const quote = state.quotes[signalId];
  if (!quote || quote.request !== requestId || !readPaperSwap(signed))
    throw new WalletApiError(409, "STALE_QUOTE", "This quote changed. Get a new one.");
  const s = clone(state);
  const filled: Signal = { ...signal, status: "filled" };
  s.signals = s.signals.map((x) => (x.id === signalId ? filled : x));
  delete s.quotes[signalId];
  let position: Position;
  if (signal.side === "buy") {
    const book = bookOf(signal.book_id)!;
    const token = sampleTokens.find((t) => t.mint === signal.token.mint)!;
    const plan = exitPlan(book);
    const entry = quote.inUsd / quote.out;
    s.seq += 1;
    position = {
      id: `paper-position-${s.seq}`,
      book_id: book.id,
      mode: "alert",
      wallet: s.address,
      token: { mint: token.mint, symbol: token.symbol, name: token.name, image_url: null },
      status: "open",
      qty: String(quote.out),
      entry_cost_usd: usd2(quote.inUsd + TX_FEE_USD),
      entry_price: dec(entry),
      stop_price: dec(entry * (1 - plan.stopPct / 100)),
      trail_armed: false,
      trail_price: null,
      trail_trigger_pct: plan.armPct === null ? "0" : plan.armPct.toFixed(1),
      high_price: dec(entry),
      last_price: dec(entry),
      last_price_at: iso(now),
      unrealized_pnl_usd: usd2(-(quote.inUsd * FEE_RATE + TX_FEE_USD)),
      opened_at: iso(now),
      closes_by: iso(now + book.holdDays * DAY_MS),
      exit_reason: null,
      exit_price: null,
      closed_at: null,
      pnl_usd: null,
    };
    s.positions.unshift(position);
    s.costs[position.id] = {
      quoted: quote.price,
      fees: quote.inUsd * FEE_RATE + TX_FEE_USD,
      impact: quote.inUsd - quote.out * quote.price,
    };
    s.steps[position.id] = 0;
  } else {
    const i = s.positions.findIndex((x) => x.id === signal.position_id);
    const p = s.positions[i];
    const exit = s.exits[p.id];
    const proceeds = quote.out;
    const costs = s.costs[p.id];
    costs.fees += proceeds * FEE_RATE + TX_FEE_USD;
    costs.impact += quote.inUsd - proceeds;
    const pnl = proceeds - Number(p.entry_cost_usd) + TX_FEE_USD - costs.fees;
    position = {
      ...p,
      status: "closed",
      exit_reason: exit.reason,
      exit_price: dec(proceeds / Number(p.qty)),
      closed_at: iso(now),
      pnl_usd: usd2(pnl),
      unrealized_pnl_usd: null,
    };
    s.positions[i] = position;
    delete s.exits[p.id];
  }
  return { state: s, signal: filled, position };
}

export function skip(state: PaperState, signalId: string, now: number): { state: PaperState; signal: Signal } {
  const signal = openSignal(state, signalId, now);
  const s = clone(state);
  const skipped: Signal = { ...signal, status: "skipped" };
  s.signals = s.signals.map((x) => (x.id === signalId ? skipped : x));
  delete s.quotes[signalId];
  return { state: s, signal: skipped };
}

/** Move an open position's stop and trail start (the B21 body, backend/docs/03 §2.2). */
export function setExits(
  state: PaperState,
  positionId: string,
  body: { stop_move_pct: string; trail_trigger_pct: string | null },
): { state: PaperState; position: Position } {
  const s = clone(state);
  const i = s.positions.findIndex((p) => p.id === positionId);
  const p = s.positions[i];
  if (!p || p.status !== "open") throw new WalletApiError(409, "NOT_OPEN", "This position is no longer open.");
  const entry = Number(p.entry_price);
  const next: Position = { ...p, stop_price: dec(entry * (1 + Number(body.stop_move_pct) / 100)) };
  if (body.trail_trigger_pct !== null && !p.trail_armed) next.trail_trigger_pct = body.trail_trigger_pct;
  s.positions[i] = next;
  s.exitsSet = true;
  return { state: s, position: next };
}

/* ----------------------------------------------------------- fast-forward */

function noise(seed: string, i: number) {
  let h = 2166136261;
  for (const c of `${seed}:${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * The simulated price over a position's time limit, as percent moves from
 * entry: a rise to about +26% by 40% of the way, then a slide to about −16%.
 * So a trailing stop gets to follow the high and fire on the way down, a
 * stop-loss fires when there is no trail, and exits moved out of reach end
 * at the time limit.
 */
export function replayPath(seed: string): number[] {
  return Array.from({ length: REPLAY_STEPS + 1 }, (_, i) => {
    if (i === 0) return 0;
    const t = i / REPLAY_STEPS;
    const base = t < 0.4 ? 26 * Math.sin(((t / 0.4) * Math.PI) / 2) : 26 - 42 * ((t - 0.4) / 0.6) ** 1.25;
    return Math.round((base + (noise(seed, i) - 0.5) * 3) * 100) / 100;
  });
}

/**
 * The trailing stop's level at each step of a path, in percent from entry:
 * null until the high reaches the trail's start, then `trailPct` under the
 * highest price so far. It only ever rises.
 */
export function replayTrail(path: readonly number[], arm: number | null, trailPct: number | null) {
  if (arm === null || trailPct === null) return path.map(() => null);
  return path.reduce<{ high: number; armed: boolean; out: (number | null)[] }>(
    (acc, move) => {
      const high = Math.max(acc.high, move);
      const armed = acc.armed || high >= arm;
      return { high, armed, out: [...acc.out, armed ? ((1 + high / 100) * (1 - trailPct / 100) - 1) * 100 : null] };
    },
    { high: 0, armed: false, out: [] },
  ).out;
}

/**
 * One step of the fast-forward for an open position: the price moves, the
 * trail starts once the price reaches its start and then follows the high,
 * and the first exit that fires sends a sell signal.
 */
export function advance(state: PaperState, positionId: string, now: number): PaperState {
  const i = state.positions.findIndex((p) => p.id === positionId);
  const p = state.positions[i];
  if (!p || p.status !== "open") return state;
  const step = (state.steps[p.id] ?? 0) + 1;
  if (step > REPLAY_STEPS) return state;
  const book = bookOf(p.book_id);
  const trailPct = book ? exitPlan(book).trailPct : null;
  const entry = Number(p.entry_price);
  const last = entry * (1 + replayPath(p.id)[step] / 100);
  const high = Math.max(Number(p.high_price), last);
  const arm = p.trail_trigger_pct === null ? null : Number(p.trail_trigger_pct);
  const armed = p.trail_armed || (trailPct !== null && arm !== null && arm > 0 && high >= entry * (1 + arm / 100));
  const trail = armed && trailPct !== null ? Math.max(Number(p.trail_price ?? 0), high * (1 - trailPct / 100)) : null;
  const stop = Number(p.stop_price);
  const exit: PaperExit | null =
    trail !== null && last <= trail
      ? { reason: "TRAIL", price: trail }
      : last <= stop
        ? { reason: "STOP", price: stop }
        : step === REPLAY_STEPS
          ? { reason: "TIME", price: last }
          : null;
  const s = clone(state);
  const costs = s.costs[p.id];
  const opened = Date.parse(p.opened_at);
  const span = Date.parse(p.closes_by) - opened;
  const next: Position = {
    ...p,
    status: exit ? "closing" : "open",
    high_price: dec(high),
    last_price: dec(exit ? exit.price : last),
    last_price_at: iso(opened + (span * step) / REPLAY_STEPS),
    trail_armed: armed,
    trail_price: trail === null ? null : dec(trail),
    unrealized_pnl_usd: usd2(Number(p.qty) * (exit ? exit.price : last) - Number(p.entry_cost_usd) + TX_FEE_USD - (costs?.fees ?? 0)),
  };
  s.positions[i] = next;
  s.steps[p.id] = step;
  if (exit) {
    s.exits[p.id] = exit;
    s.signals.unshift(sellSignal(s, next, exit, now));
  }
  return s;
}

/** How far into its time limit a position's fast-forward is, in days. */
export const replayDay = (state: PaperState, p: Pick<Position, "id" | "opened_at" | "closes_by">) =>
  ((state.steps[p.id] ?? 0) / REPLAY_STEPS) * ((Date.parse(p.closes_by) - Date.parse(p.opened_at)) / DAY_MS);

/** A closed paper trade's result: before costs, the fees and price impact it paid, and what it kept. */
export function paperResult(state: PaperState, p: Position) {
  const costs = state.costs[p.id];
  if (!costs || p.pnl_usd === null) return null;
  const net = Number(p.pnl_usd);
  const fees = Math.round(costs.fees * 100) / 100;
  const impact = Math.round(costs.impact * 100) / 100;
  return { before: Math.round((net + fees + impact) * 100) / 100, fees, impact, net };
}

/* -------------------------------------------------------------------- API */

/** The strategies as the backend lists them, all sending signals, each with its next signal's time. */
export function paperBooks(state: PaperState, now: number): BookSummary[] {
  return sampleBooks.map((b) => {
    const next = state.signals
      .filter((x) => x.book_id === b.id && Date.parse(x.created_at) > now)
      .map((x) => Date.parse(x.created_at))
      .sort((a, z) => a - z)[0];
    return {
      id: b.id,
      name: b.name,
      recipe: b.kind,
      live_mode: "alert",
      enabled: true,
      description: b.description,
      scorecard: {
        trades: 0,
        wins: 0,
        win_rate_pct: "0",
        net_pnl_usd: "0",
        avg_pnl_usd: "0",
        max_drawdown_usd: "0",
        open_count: 0,
        open_unrealized_usd: "0",
        open_cost_usd: "0",
      },
      last_run_at: null,
      next_run_at: iso(next ?? now + 60 * 60_000),
    };
  });
}

/** The sign-in message, in the documented format the wallet code checks before signing. */
export const paperChallenge = (wallet: string, nonce: string, now: number) =>
  ["Long-Tail Lab sign-in", `Wallet: ${wallet}`, `Nonce: ${nonce}`, `Issued: ${iso(now)}`].join("\n");

const wait = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * The paper backend behind the same calls as the real one, so the trade desk,
 * the review and the exits run unchanged. `latency` gives answers the pause a
 * network call has; tests pass 0.
 */
export function createPaperApi({ store = paperStore, latency = 350 }: { store?: PaperStore; latency?: number } = {}): WalletApi {
  const now = () => store.now();
  const read = () => {
    const state = store.read();
    const next = tick(state, now());
    if (next !== state) store.write(next);
    return next;
  };
  const answer = async <T,>(fn: () => T, pause = latency): Promise<T> => {
    await wait(pause);
    return fn();
  };
  let nonce = 0;
  return {
    challenge: (wallet) =>
      answer(() => {
        nonce += 1;
        const at = now();
        return { nonce: `paper-${nonce}`, message: paperChallenge(wallet, `paper-${nonce}`, at), expires_at: iso(at + 5 * 60_000) };
      }),
    verify: (wallet) => answer(() => ({ token: `paper-session-${wallet.slice(-6)}`, expires_at: iso(now() + 7 * DAY_MS) })),
    books: () => answer(() => paperBooks(read(), now()), 0),
    subscriptions: () => answer(() => ({ book_ids: read().following }), 0),
    follow: (_token, bookId) =>
      answer(() => {
        const next = follow(read(), bookId, true, now());
        store.write(next);
        return { book_ids: next.following };
      }),
    unfollow: (_token, bookId) =>
      answer(() => {
        const next = follow(read(), bookId, false, now());
        store.write(next);
        return { book_ids: next.following };
      }),
    signals: () => answer(() => visibleSignals(read(), now()), 0),
    positions: () =>
      answer(() => {
        const items = read().positions;
        return { items, total: items.length, limit: 200, offset: 0 };
      }, 0),
    prepare: (_token, signalId) =>
      answer(() => {
        const { state, prepared } = prepare(read(), signalId, now());
        store.write(state);
        return prepared;
      }),
    submit: (_token, signalId, requestId, signed) =>
      answer(() => {
        const { state, signal, position } = submit(read(), signalId, requestId, fromBase64(signed), now());
        store.write(state);
        return { signal, position };
      }, latency * 2),
    skip: (_token, signalId) =>
      answer(() => {
        const { state, signal } = skip(read(), signalId, now());
        store.write(state);
        return signal;
      }),
    setExits: (_token, positionId, body) =>
      answer(() => {
        const { state, position } = setExits(read(), positionId, body);
        store.write(state);
        return position;
      }),
  };
}

/** One fast-forward step for a position, saved. Returns whether the position is still open. */
export function advancePaper(positionId: string, store: PaperStore = paperStore) {
  const state = store.read();
  const next = advance(state, positionId, store.now());
  if (next !== state) store.write(next);
  return next.positions.find((p) => p.id === positionId)?.status === "open";
}
