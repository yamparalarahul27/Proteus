/** Deterministic UI fixtures. No provider requests, quotes, or trading are performed. */
export const DEMO_AT = "2026-12-07T08:30:00Z";
export const DEMO_START = "2026-12-01T00:00:00Z";
export type BookId = "calm-rise" | "steady-climber" | "trending-control";
export type Book = {
  id: BookId;
  name: string;
  number: string;
  description: string;
  kind: string;
  entry: string;
  exit: string;
  stopPct: number;
  trail: string;
  holdDays: number;
  risk: number;
  pot: number;
  maxSlots: number;
  dailyBrake: number;
  /** Live only: how the backend runs the book, and its last and next run. */
  liveMode?: "off" | "alert" | "auto";
  enabled?: boolean;
  lastRunAt?: string | null;
  nextRunAt?: string;
};
export const books: Book[] = [
  {
    id: "calm-rise",
    name: "Calm Rise",
    number: "01",
    kind: "Low volatility",
    description: "Quiet ranges. A measured entry.",
    entry:
      "In risk-on conditions, select tokens in the calmest third by 14-day average daily range, trading above their 3-day average.",
    exit: "Stop at −8%. After a 15% rise, trail 12% below the high. Close after 7 days.",
    stopPct: 8,
    trail: "12% after +15%",
    holdDays: 7,
    risk: 50,
    pot: 5000,
    maxSlots: 10,
    dailyBrake: 150,
  },
  {
    id: "steady-climber",
    name: "Steady Climber",
    number: "02",
    kind: "Momentum",
    description: "Follow strength with volume behind it.",
    entry:
      "In risk-on conditions, select tokens up over both 1 day and 7 days, with 24-hour volume above their 7-day average.",
    exit: "Stop at −10%. After a 20% rise, trail 15% below the high. Close after 3 days.",
    stopPct: 10,
    trail: "15% after +20%",
    holdDays: 3,
    risk: 50,
    pot: 5000,
    maxSlots: 10,
    dailyBrake: 150,
  },
  {
    id: "trending-control",
    name: "Trending Control",
    number: "03",
    kind: "Benchmark",
    description: "Buy the trend. Set the yardstick.",
    entry:
      "Select the top 5 trending tokens that pass the screen. This control book does not apply the market-regime filter.",
    exit: "Stop at −10%. No trailing stop. Close after 3 days.",
    stopPct: 10,
    trail: "None",
    holdDays: 3,
    risk: 50,
    pot: 5000,
    maxSlots: 10,
    dailyBrake: 150,
  },
];
export type ScreenToken = {
  /** The asset's identity. Symbols are not unique; links and selection use this. */
  mint: string;
  symbol: string;
  name: string;
  price: number;
  change: number;
  liquidity: number;
  volume: number;
  age: number;
  mintRevoked: boolean;
  freezeRevoked: boolean;
  gap: number;
  /** The backend's verdict. It decides Passed or Rejected, not the checks shown. */
  passed: boolean;
  /** Raw reason codes (backend/docs/06 §1), in the backend's order. */
  codes: string[];
  /** The same reasons as screener labels. */
  reasons: string[];
  /** https logo from CoinGecko, when the backend has one. */
  image?: string;
};
/** Sample tokens are fictional, so their "mints" say so. */
const sampleMint = (symbol: string) => `sample-${symbol.toLowerCase()}`;
export const tokens: ScreenToken[] = [
  {
    mint: sampleMint("MOSS"),
    symbol: "MOSS",
    name: "Moss Protocol",
    price: 0.0248,
    change: 6.4,
    liquidity: 845000,
    volume: 231000,
    age: 42,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 0.4,
    passed: true,
    codes: [],
    reasons: [],
  },
  {
    mint: sampleMint("KITE"),
    symbol: "KITE",
    name: "Kite Network",
    price: 0.186,
    change: 8.2,
    liquidity: 1240000,
    volume: 512000,
    age: 68,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 0.7,
    passed: true,
    codes: [],
    reasons: [],
  },
  {
    mint: sampleMint("REEF"),
    symbol: "REEF",
    name: "Reef Labs",
    price: 0.0084,
    change: -2.1,
    liquidity: 328000,
    volume: 96000,
    age: 21,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 1.2,
    passed: true,
    codes: [],
    reasons: [],
  },
  {
    mint: sampleMint("EMBER"),
    symbol: "EMBER",
    name: "Ember Finance",
    price: 0.053,
    change: 4.8,
    liquidity: 562000,
    volume: 184000,
    age: 35,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 0.6,
    passed: true,
    codes: [],
    reasons: [],
  },
  {
    mint: sampleMint("NOVA"),
    symbol: "NOVA",
    name: "Nova Collective",
    price: 0.0032,
    change: 24.6,
    liquidity: 42000,
    volume: 78000,
    age: 9,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 0.8,
    passed: false,
    codes: ["LOW_LIQUIDITY"],
    reasons: ["Low liquidity"],
  },
  {
    mint: sampleMint("FERN"),
    symbol: "FERN",
    name: "Fern Token",
    price: 0.072,
    change: -5.3,
    liquidity: 218000,
    volume: 67000,
    age: 18,
    mintRevoked: false,
    freezeRevoked: false,
    gap: 1.1,
    passed: false,
    codes: ["MINT_AUTHORITY", "FREEZE_AUTHORITY"],
    reasons: ["Mint authority active", "Freeze authority active"],
  },
  {
    mint: sampleMint("TIDE"),
    symbol: "TIDE",
    name: "Tide Market",
    price: 0.014,
    change: 12.5,
    liquidity: 176000,
    volume: 34000,
    age: 1,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 0.9,
    passed: false,
    codes: ["LOW_VOLUME", "TOO_NEW"],
    reasons: ["Low volume", "Pool too young"],
  },
  {
    mint: sampleMint("WISP"),
    symbol: "WISP",
    name: "Wisp Network",
    price: 0.0056,
    change: -8.4,
    liquidity: 286000,
    volume: 92000,
    age: 24,
    mintRevoked: true,
    freezeRevoked: true,
    gap: 4.3,
    passed: false,
    codes: ["PRICE_GAP"],
    reasons: ["Price gap over 2%"],
  },
];

/**
 * Thirty daily closes for a sample token, ending at its price on the demo day:
 * a seeded walk, the same every time, rising to its price if it is up on the
 * day and falling to it if not. Fictional, like the token, and shown labelled.
 */
export function sampleCloses(t: ScreenToken, days = 30, end = DEMO_AT): { at: string; value: number }[] {
  let seed = [...t.mint].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const drift = t.change >= 0 ? 0.32 : -0.24;
  const last = Date.parse(end);
  let wobble = 0;
  return Array.from({ length: days }, (_, i) => {
    const before = days - 1 - i;
    wobble = before === 0 ? 0 : wobble * 0.6 + (random() - 0.5) * 0.08;
    return {
      at: new Date(last - before * 86_400_000).toISOString(),
      value: t.price * (1 - (drift * before) / (days - 1)) * (1 + wobble),
    };
  });
}
export type Position = {
  id: string;
  bookId: BookId;
  /** The token's mint: its identity, since symbols repeat. */
  mint: string;
  symbol: string;
  name: string;
  entry: number;
  mark: number;
  cost: number;
  fees: number;
  openedAt: string;
  closedAt?: string;
  exitReason?: string;
  high: number;
  impact: number;
  /**
   * Levels stored when the position opened. They stay fixed when a book's
   * settings change later, so history shows the rules the trade ran under.
   */
  stop: number;
  closesBy: string;
  /** The stored trailing stop once it has armed, otherwise null. */
  trailStop: number | null;
  /** https logo from CoinGecko, when the backend has one. */
  image?: string;
  /** Which of the bot's wallets traded it: on paper, or live from its own wallet. */
  mode?: "paper" | "live";
  /** The live wallet that signed the swaps; paper trades have none. */
  wallet?: string;
  /** Solana signatures of a live trade's buy and sell swaps. */
  buyTx?: string;
  sellTx?: string;
};
export const positions: Position[] = [
  {
    id: "P-010",
    bookId: "calm-rise",
    mint: sampleMint("MOSS"),
    symbol: "MOSS",
    name: "Moss Protocol",
    entry: 0.022,
    mark: 0.0248,
    cost: 625,
    fees: 1.25,
    openedAt: "2026-12-05T08:00:00Z",
    high: 0.0251,
    impact: 0.32,
    stop: 0.02024,
    closesBy: "2026-12-12T08:00:00Z",
    trailStop: null,
  },
  {
    id: "P-009",
    bookId: "steady-climber",
    mint: sampleMint("KITE"),
    symbol: "KITE",
    name: "Kite Network",
    entry: 0.17,
    mark: 0.186,
    cost: 500,
    fees: 1,
    openedAt: "2026-12-05T04:00:00Z",
    high: 0.191,
    impact: 0.45,
    stop: 0.153,
    closesBy: "2026-12-08T04:00:00Z",
    trailStop: null,
  },
  {
    id: "P-008",
    bookId: "trending-control",
    mint: sampleMint("REEF"),
    symbol: "REEF",
    name: "Reef Labs",
    entry: 0.009,
    mark: 0.0084,
    cost: 500,
    fees: 1,
    openedAt: "2026-12-05T00:00:00Z",
    high: 0.0094,
    impact: 0.61,
    stop: 0.0081,
    closesBy: "2026-12-08T00:00:00Z",
    trailStop: null,
  },
  {
    id: "P-007",
    bookId: "steady-climber",
    mint: sampleMint("EMBER"),
    symbol: "EMBER",
    name: "Ember Finance",
    entry: 0.05,
    mark: 0.053,
    cost: 500,
    fees: 1,
    openedAt: "2026-12-05T00:00:00Z",
    high: 0.055,
    impact: 0.28,
    stop: 0.045,
    closesBy: "2026-12-08T00:00:00Z",
    trailStop: null,
  },
  {
    id: "P-006",
    bookId: "trending-control",
    mint: sampleMint("KITE"),
    symbol: "KITE",
    name: "Kite Network",
    entry: 0.16,
    mark: 0.144,
    cost: 500,
    fees: 2,
    openedAt: "2026-12-03T00:00:00Z",
    closedAt: "2026-12-05T00:00:00Z",
    exitReason: "Stop hit",
    high: 0.168,
    impact: 0.42,
    stop: 0.144,
    closesBy: "2026-12-06T00:00:00Z",
    trailStop: null,
  },
  {
    id: "P-005",
    bookId: "calm-rise",
    mint: sampleMint("REEF"),
    symbol: "REEF",
    name: "Reef Labs",
    entry: 0.008,
    mark: 0.0092,
    cost: 625,
    fees: 2.5,
    openedAt: "2026-12-02T08:00:00Z",
    closedAt: "2026-12-04T16:00:00Z",
    exitReason: "Trailing stop",
    high: 0.010455,
    impact: 0.38,
    stop: 0.00736,
    closesBy: "2026-12-09T08:00:00Z",
    trailStop: 0.0092004,
  },
  {
    id: "P-004",
    bookId: "steady-climber",
    mint: sampleMint("MOSS"),
    symbol: "MOSS",
    name: "Moss Protocol",
    entry: 0.02,
    mark: 0.023,
    cost: 500,
    fees: 2,
    openedAt: "2026-12-01T08:00:00Z",
    closedAt: "2026-12-04T08:00:00Z",
    exitReason: "Time limit",
    high: 0.0236,
    impact: 0.31,
    stop: 0.018,
    closesBy: "2026-12-04T08:00:00Z",
    trailStop: null,
  },
  {
    id: "P-003",
    bookId: "trending-control",
    mint: sampleMint("EMBER"),
    symbol: "EMBER",
    name: "Ember Finance",
    entry: 0.048,
    mark: 0.05,
    cost: 500,
    fees: 2,
    openedAt: "2026-12-01T04:00:00Z",
    closedAt: "2026-12-04T04:00:00Z",
    exitReason: "Time limit",
    high: 0.052,
    impact: 0.56,
    stop: 0.0432,
    closesBy: "2026-12-04T04:00:00Z",
    trailStop: null,
  },
  {
    id: "P-002",
    bookId: "steady-climber",
    mint: sampleMint("REEF"),
    symbol: "REEF",
    name: "Reef Labs",
    entry: 0.009,
    mark: 0.0081,
    cost: 500,
    fees: 2,
    openedAt: "2026-12-01T04:00:00Z",
    closedAt: "2026-12-03T08:00:00Z",
    exitReason: "Stop hit",
    high: 0.0092,
    impact: 0.48,
    stop: 0.0081,
    closesBy: "2026-12-04T04:00:00Z",
    trailStop: null,
  },
  {
    id: "P-001",
    bookId: "calm-rise",
    mint: sampleMint("EMBER"),
    symbol: "EMBER",
    name: "Ember Finance",
    entry: 0.047,
    mark: 0.04324,
    cost: 625,
    fees: 2.5,
    openedAt: "2026-12-01T00:00:00Z",
    closedAt: "2026-12-02T12:00:00Z",
    exitReason: "Stop hit",
    high: 0.048,
    impact: 0.35,
    stop: 0.04324,
    closesBy: "2026-12-08T00:00:00Z",
    trailStop: null,
  },
];
export const netPnl = (p: Position) => p.cost * (p.mark / p.entry - 1) - p.fees;
// The helpers read the fixtures by default. Live data passes its own arrays.
export const bookFor = (id: BookId, list: Book[] = books) =>
  list.find((b) => b.id === id)!;
/** The position's own stop and time limit, not the book's current settings. */
export const stopPrice = (p: Position) => p.stop;
export const closesAt = (p: Position) => new Date(p.closesBy).toISOString();
export function scorecard(
  id?: BookId,
  all: Position[] = positions,
  list: Book[] = books,
) {
  const rows = all.filter((p) => !id || p.bookId === id);
  const closed = rows.filter((p) => p.closedAt);
  const open = rows.filter((p) => !p.closedAt);
  const realized = closed.reduce((n, p) => n + netPnl(p), 0);
  const unrealized = open.reduce((n, p) => n + netPnl(p), 0);
  const pot = id ? bookFor(id, list).pot : list.reduce((n, b) => n + b.pot, 0);
  return {
    closed,
    open,
    realized,
    unrealized,
    net: realized + unrealized,
    pot,
    equity: pot + realized + unrealized,
    deployed: open.reduce((n, p) => n + p.cost, 0),
    fees: rows.reduce((n, p) => n + p.fees, 0),
    winRate: closed.length
      ? (closed.filter((p) => netPnl(p) > 0).length / closed.length) * 100
      : 0,
  };
}
/** Closed-fill equity with a final open-position mark; no invented intraday samples. */
export function equityPoints(
  id?: BookId,
  all: Position[] = positions,
  list: Book[] = books,
  start = DEMO_START,
  end = DEMO_AT,
) {
  const stats = scorecard(id, all, list);
  let equity = stats.pot;
  return [
    { at: start, value: equity },
    ...[...stats.closed]
      .sort((a, b) => Date.parse(a.closedAt!) - Date.parse(b.closedAt!))
      .map((p) => ({ at: p.closedAt!, value: (equity += netPnl(p)) })),
    { at: end, value: stats.equity },
  ];
}
export function drawdown(
  id?: BookId,
  all: Position[] = positions,
  list: Book[] = books,
  start = DEMO_START,
  end = DEMO_AT,
) {
  let peak = 0;
  // A pot of nothing (a strategy with no live trades) has no fall to measure.
  return equityPoints(id, all, list, start, end).reduce((worst, p) => {
    peak = Math.max(peak, p.value);
    return peak > 0 ? Math.max(worst, ((peak - p.value) / peak) * 100) : worst;
  }, 0);
}
export const usd = (n: number, digits = 2) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
export const signedUsd = (n: number) =>
  `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
export const pct = (n: number) =>
  `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;
/**
 * Token prices: four decimals, five under 10¢, and four significant digits
 * under 0.1¢, where most trending Solana tokens trade ($0.00001204, not $0.00001).
 */
const TINY_PRICE = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumSignificantDigits: 2,
  maximumSignificantDigits: 4,
});
export const price = (n: number) =>
  n !== 0 && Math.abs(n) < 0.001 ? TINY_PRICE.format(n) : usd(n, n < 0.1 ? 5 : 4);
export const compact = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)}`;
export const timestamp = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }).format(new Date(at));
