/**
 * Derived numbers the visual dashboard draws: a book's exit plan, where a
 * position's stop and trailing stop sit, how much of its holding time is
 * used, and which screen checks a token passed. Pure functions, so tests can
 * pin them down.
 */
import { SCREEN_REASON_LABELS as R } from "./api";
import type { Book, Position, ScreenToken } from "./mock-data";

/** "12% after +15%" → trail 12% below the high once the price is 15% up. */
export function exitPlan(book: Book) {
  const match = book.trail.match(/^([\d.]+)% after \+([\d.]+)%$/);
  return {
    stopPct: book.stopPct,
    trailPct: match ? Number(match[1]) : null,
    armPct: match ? Number(match[2]) : null,
    holdDays: book.holdDays,
  };
}

export function positionLevels(p: Position, book: Book) {
  const plan = exitPlan(book);
  const stop = p.entry * (1 - plan.stopPct / 100);
  const arm = plan.armPct === null ? null : p.entry * (1 + plan.armPct / 100);
  const armed = arm !== null && p.high >= arm;
  const trailStop =
    armed && plan.trailPct !== null ? p.high * (1 - plan.trailPct / 100) : null;
  return { stop, arm, armed, trailStop, exitAt: Math.max(stop, trailStop ?? 0) };
}

/**
 * Dollars lost to entry price impact. The impact is already inside each fill
 * price; this only makes it visible. Better-than-quoted fills count as zero.
 */
export const impactCost = (positions: readonly Position[]) =>
  positions.reduce((n, p) => n + (p.cost * Math.max(p.impact, 0)) / 100, 0);

/** Share of the holding period used, and time left, at `now` (ISO). */
export function holding(p: Position, book: Book, now: string) {
  const opened = Date.parse(p.openedAt);
  const limit = opened + book.holdDays * 86_400_000;
  const end = p.closedAt ? Date.parse(p.closedAt) : Date.parse(now);
  return {
    share: (end - opened) / (limit - opened),
    leftMs: limit - end,
    heldMs: end - opened,
    limitAt: new Date(limit).toISOString(),
  };
}

export type CheckKey = "liquidity" | "volume" | "age" | "mint" | "freeze" | "price";

/** The six screen checks, judged by the reasons the screener recorded. */
export const SCREEN_CHECKS: {
  key: CheckKey;
  label: string;
  rule: string;
  fails: string[];
}[] = [
  { key: "liquidity", label: "Liquidity", rule: "At least $100k in the pool", fails: [R.LOW_LIQUIDITY, R.NO_POOL] },
  { key: "volume", label: "24h volume", rule: "At least $50k traded", fails: [R.LOW_VOLUME, R.NO_POOL] },
  { key: "age", label: "Pool age", rule: "At least 3 days old", fails: [R.TOO_NEW, R.NO_POOL] },
  { key: "mint", label: "Mint authority", rule: "Revoked: no one can print more", fails: [R.MINT_AUTHORITY] },
  { key: "freeze", label: "Freeze authority", rule: "Revoked: no one can freeze wallets", fails: [R.FREEZE_AUTHORITY] },
  { key: "price", label: "Price agreement", rule: "Pool and reference within 2%", fails: [R.PRICE_GAP, R.NO_PRICE] },
];

/** true = passed, false = failed, null = not checked (authority unknown). */
export function checkResults(token: ScreenToken): Record<CheckKey, boolean | null> {
  const has = (label: string) => token.reasons.includes(label);
  const unknown = has(R.AUTHORITY_UNKNOWN);
  const out = {} as Record<CheckKey, boolean | null>;
  for (const c of SCREEN_CHECKS) {
    const failed = c.fails.some(has);
    out[c.key] =
      failed ? false : unknown && (c.key === "mint" || c.key === "freeze") ? null : true;
  }
  return out;
}

/** How many tokens each check blocked, most first. */
export function blockers(tokens: readonly ScreenToken[]) {
  return SCREEN_CHECKS.map((c) => ({
    ...c,
    count: tokens.filter((t) => checkResults(t)[c.key] === false).length,
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
}
