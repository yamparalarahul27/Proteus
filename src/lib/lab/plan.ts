/**
 * Derived numbers the visual dashboard draws: a book's exit plan, where a
 * position's stop and trailing stop sit, how much of its holding time is
 * used, and which screen checks a token passed. Pure functions, so tests can
 * pin them down.
 */
import { screenReasonLabel } from "./api";
import { usd, type Book, type Position, type ScreenToken } from "./mock-data";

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

/**
 * A position's levels. The stop and the armed trailing stop are the values
 * stored with the position, so changing a book later leaves them alone. The
 * contract doesn't carry the position's own trail trigger, so the price that
 * arms the trail still comes from the book's current rule.
 */
export function positionLevels(p: Position, book: Book) {
  const plan = exitPlan(book);
  const arm = plan.armPct === null ? null : p.entry * (1 + plan.armPct / 100);
  return {
    stop: p.stop,
    arm,
    armed: p.trailStop !== null,
    trailStop: p.trailStop,
    exitAt: Math.max(p.stop, p.trailStop ?? 0),
  };
}

/**
 * Dollars lost to entry price impact. The impact is already inside each fill
 * price; this only makes it visible. Better-than-quoted fills count as zero.
 */
export const impactCost = (positions: readonly Position[]) =>
  positions.reduce((n, p) => n + (p.cost * Math.max(p.impact, 0)) / 100, 0);

/** Share of the position's own time limit used, and time left, at `now` (ISO). */
export function holding(p: Position, now: string) {
  const opened = Date.parse(p.openedAt);
  const limit = Date.parse(p.closesBy);
  const end = p.closedAt ? Date.parse(p.closedAt) : Date.parse(now);
  return {
    share: (end - opened) / (limit - opened),
    leftMs: limit - end,
    heldMs: end - opened,
    limitMs: limit - opened,
    limitAt: new Date(limit).toISOString(),
  };
}

// Rounds exactly as `usd` displays (Intl rounds the shortest decimal form,
// so 1.115 shows as 1.12 where toFixed would give 1.11).
const CENTS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});
const toCents = (n: number) => Math.round(Number(CENTS.format(n)) * 100);

/**
 * The cost bridge as displayed: every part rounded to the cent the way `usd`
 * shows it, with "before costs" taken as net plus the rounded costs so the
 * rows add up to the headline. The exact figures are unchanged elsewhere.
 */
export function costBridge(net: number, costs: readonly number[]) {
  const netCents = toCents(net);
  const costCents = costs.map(toCents);
  const beforeCents = costCents.reduce((n, c) => n + c, netCents);
  return {
    before: beforeCents / 100,
    costs: costCents.map((c) => c / 100),
    net: netCents / 100,
  };
}

/* ------------------------------------------------------------------ screen */

export type CheckKey = "liquidity" | "volume" | "age" | "mint" | "freeze" | "price";

/** The six screen checks shown for every token. */
export const SCREEN_CHECKS: { key: CheckKey; label: string; rule: string }[] = [
  { key: "liquidity", label: "Liquidity", rule: "At least $100k in the pool" },
  { key: "volume", label: "24h volume", rule: "At least $50k traded" },
  { key: "age", label: "Pool age", rule: "At least 3 days old" },
  { key: "mint", label: "Mint authority", rule: "Revoked: no one can print more" },
  { key: "freeze", label: "Freeze authority", rule: "Revoked: no one can freeze wallets" },
  { key: "price", label: "Price agreement", rule: "Pool and reference within 2%" },
];

/**
 * true = passed, false = failed, null = not checked. Read from the raw
 * reason codes (backend/docs/06 §1). Without a pool the volume, age and
 * price comparisons never ran; without a reference price neither did the
 * price comparison; an unknown authority was not checked.
 */
export function checkResults(token: ScreenToken): Record<CheckKey, boolean | null> {
  const has = (code: string) => token.codes.includes(code);
  const noPool = has("NO_POOL");
  const authority = (code: string) =>
    has(code) ? false : has("AUTHORITY_UNKNOWN") ? null : true;
  return {
    liquidity: !noPool && !has("LOW_LIQUIDITY"),
    volume: noPool ? null : !has("LOW_VOLUME"),
    age: noPool ? null : !has("TOO_NEW"),
    mint: authority("MINT_AUTHORITY"),
    freeze: authority("FREEZE_AUTHORITY"),
    price: has("PRICE_GAP") ? false : noPool || has("NO_PRICE") ? null : true,
  };
}

/** The value shown beside each check. */
export function checkText(t: ScreenToken, key: CheckKey): string {
  const has = (code: string) => t.codes.includes(code);
  const r = checkResults(t)[key];
  switch (key) {
    case "liquidity":
      return has("NO_POOL") ? "No pool" : usd(t.liquidity, 0);
    case "volume":
      return has("NO_POOL") ? "No pool" : usd(t.volume, 0);
    case "age":
      return has("NO_POOL") ? "No pool" : `${t.age} ${t.age === 1 ? "day" : "days"}`;
    case "mint":
    case "freeze":
      return r === null ? "Unchecked" : r ? "Revoked" : "Active";
    case "price":
      if (has("NO_PRICE")) return "No reference price";
      if (has("NO_POOL")) return "No pool to compare";
      if (Number.isFinite(t.gap)) return `${t.gap.toFixed(1)}% gap`;
      return r ? "Within 2%" : "Over 2% apart";
  }
}

export type ScreenVerdict = {
  /** The backend's verdict. */
  passed: boolean;
  kind: "passed" | "excluded" | "failed" | "unchecked" | "rejected";
  label: "Passed" | "Excluded" | "Rejected";
  /** Tone of the verdict tag. */
  tone: "positive" | "warning" | "negative";
  /** Tone of the explanation card. */
  calloutTone: "positive" | "warning" | "negative";
  failed: CheckKey[];
  unknown: CheckKey[];
  summary: string;
};

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Passed or not comes from the backend's `passed`, never from counting the
 * checks shown: a policy exclusion, a check that couldn't run or a reason
 * the dashboard doesn't know all reject a token while the checks it draws
 * may look fine.
 */
export function screenVerdict(t: ScreenToken): ScreenVerdict {
  const results = checkResults(t);
  const failed = SCREEN_CHECKS.filter((c) => results[c.key] === false).map((c) => c.key);
  const unknown = SCREEN_CHECKS.filter((c) => results[c.key] === null).map((c) => c.key);
  const base = { passed: t.passed, failed, unknown };
  if (t.passed)
    return {
      ...base,
      kind: "passed",
      label: "Passed",
      tone: "positive",
      calloutTone: "positive",
      summary: "Passed all 6 checks. Strategies may buy it if their entry rule is met.",
    };
  if (t.codes.includes("EXCLUDED"))
    return {
      ...base,
      kind: "excluded",
      label: "Excluded",
      tone: "warning",
      calloutTone: "warning",
      summary: `Excluded by policy: this token is on the Lab’s do-not-trade list, so no strategy buys it.${
        failed.length ? ` It also failed ${count(failed.length, "check")}.` : ""
      }`,
    };
  if (failed.length)
    return {
      ...base,
      kind: "failed",
      label: "Rejected",
      tone: "negative",
      calloutTone: "negative",
      summary: `Failed ${failed.length} of 6 checks, so no strategy can buy it.${
        unknown.length ? ` ${count(unknown.length, "more check")} couldn’t run.` : ""
      }`,
    };
  if (unknown.length)
    return {
      ...base,
      kind: "unchecked",
      label: "Rejected",
      tone: "negative",
      calloutTone: "warning",
      summary: `Rejected: ${count(unknown.length, "check")} couldn’t be checked. The Lab buys a token only when every check passes.`,
    };
  return {
    ...base,
    kind: "rejected",
    label: "Rejected",
    tone: "negative",
    calloutTone: "negative",
    summary: `Rejected by the screen: ${
      t.codes.length ? t.codes.map(screenReasonLabel).join(", ") : "no reason given"
    }.`,
  };
}

export type BlockerKey = CheckKey | "excluded" | "unchecked" | "other";

/** Which row of "What blocks tokens" each reason code counts toward. */
const BLOCKED_BY: Record<string, BlockerKey> = {
  EXCLUDED: "excluded",
  NO_POOL: "liquidity",
  LOW_LIQUIDITY: "liquidity",
  LOW_VOLUME: "volume",
  TOO_NEW: "age",
  AUTHORITY_UNKNOWN: "unchecked",
  MINT_AUTHORITY: "mint",
  FREEZE_AUTHORITY: "freeze",
  NO_PRICE: "unchecked",
  PRICE_GAP: "price",
};
const MORE_BLOCKERS: { key: BlockerKey; label: string }[] = [
  { key: "excluded", label: "Excluded by policy" },
  { key: "unchecked", label: "Couldn’t be checked" },
  { key: "other", label: "Other reasons" },
];

/** How many tokens each reason blocked, most first. */
export function blockers(tokens: readonly ScreenToken[]) {
  const counts = new Map<BlockerKey, number>();
  for (const t of tokens) {
    const keys = new Set(t.codes.map((c) => BLOCKED_BY[c] ?? "other"));
    if (!t.passed && !keys.size) keys.add("other");
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...SCREEN_CHECKS, ...MORE_BLOCKERS]
    .map((c) => ({ key: c.key, label: c.label, count: counts.get(c.key) ?? 0 }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * The token a link names: by mint. An older link that names a symbol still
 * opens its token, but only when no other token shares that symbol.
 */
export function findToken<T extends { mint: string; symbol: string }>(
  tokens: readonly T[],
  key: string | null,
): T | null {
  if (!key) return null;
  const byMint = tokens.find((t) => t.mint === key);
  if (byMint) return byMint;
  const bySymbol = tokens.filter((t) => t.symbol === key);
  return bySymbol.length === 1 ? bySymbol[0] : null;
}

/** Rows the screener draws at a time: a live screen holds thousands of tokens. */
export const SCREEN_PAGE = 50;

/** The screener's rows for a result and a search, tokens that passed first. */
export function screenRows<T extends { symbol: string; name: string; passed: boolean }>(
  tokens: readonly T[],
  result: "all" | "passed" | "rejected",
  q: string,
): T[] {
  const needle = q.toLowerCase();
  return tokens
    .filter(
      (t) =>
        (result === "all" || (result === "passed") === t.passed) &&
        `${t.symbol} ${t.name}`.toLowerCase().includes(needle),
    )
    .sort((a, b) => Number(b.passed) - Number(a.passed));
}

/** Mints held in an open position. */
export const heldMints = (positions: readonly Position[]) =>
  new Set(positions.filter((p) => !p.closedAt).map((p) => p.mint));
