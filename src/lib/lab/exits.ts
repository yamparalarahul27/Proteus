/**
 * Exits a person sets by dragging: the stop loss and the price where the
 * trailing stop starts, each as a percent move from the entry price. Pure
 * rules, shared by the drag ladder, the practice and their tests. The backend
 * applies the same bounds from its `user_*` settings when it accepts a moved
 * stop (backend/src/positions/user-exits.ts, 03-Contracts §2.2).
 */

/** Moving a real position's stop needs backend endpoint B21 deployed. Until then, real exits are shown, not moved. */
export const USER_STOPS_LIVE = process.env.NEXT_PUBLIC_LAB_USER_STOPS === "on";

export const EXIT_STEP = 0.5;
/** The stop goes no lower than half the entry price. */
export const STOP_FLOOR = -50;
/** The trail starts no higher than double the entry price. */
export const ARM_CEILING = 100;
/** Kept between the stop and the price now, so a stop can't fire the moment it's set. */
export const STOP_GAP = 1;
/** Kept between the stop and the line where the trail starts. */
export const LINE_GAP = 2;

/** Percent moves from entry: stop −8 is 8% under it; arm +15 starts the trail 15% over it. */
export type Exits = { stop: number; arm: number | null };
export type ExitLine = "stop" | "arm";

const down = (n: number) => Math.floor(n / EXIT_STEP + 1e-9) * EXIT_STEP;
const up = (n: number) => Math.ceil(n / EXIT_STEP - 1e-9) * EXIT_STEP;
export const snap = (n: number) => Math.round(n / EXIT_STEP) * EXIT_STEP;

/** A price as a percent move from entry. */
export const moveOf = (entry: number, at: number) => (at / entry - 1) * 100;

/** Where each line may go while the price is `now` (percent from entry). */
export function exitBounds(exits: Exits, now: number) {
  const stopMax = down(Math.min(now - STOP_GAP, exits.arm === null ? Infinity : exits.arm - LINE_GAP));
  return {
    stop: { min: STOP_FLOOR, max: Math.max(STOP_FLOOR, stopMax) },
    arm: { min: up(Math.max(LINE_GAP, exits.stop + LINE_GAP)), max: ARM_CEILING },
  };
}

/** One line moved to `to`, snapped to the step and kept inside its bounds. */
export function moveExit(exits: Exits, line: ExitLine, to: number, now: number): Exits {
  const { min, max } = exitBounds(exits, now)[line];
  const value = Math.min(max, Math.max(min, snap(to)));
  return line === "stop" ? { ...exits, stop: value } : { ...exits, arm: value };
}

/** Whether two sets of exits differ by at least half a step. */
export const exitsChanged = (a: Exits, b: Exits) =>
  Math.abs(a.stop - b.stop) >= EXIT_STEP / 2 ||
  (a.arm === null) !== (b.arm === null) ||
  (a.arm !== null && b.arm !== null && Math.abs(a.arm - b.arm) >= EXIT_STEP / 2);

/** The window the ladder draws, in percent from entry: every line plus room to drag. */
export function ladderWindow(levels: readonly number[]) {
  const lo = Math.min(...levels);
  const hi = Math.max(...levels);
  const pad = Math.max(4, (hi - lo) * 0.25);
  return { lo: lo - pad, hi: hi + pad };
}
export type LadderWindow = ReturnType<typeof ladderWindow>;

/** Price and dollar result, before fees, of a move of `pct` from entry on `cost` dollars. */
export const atMove = (entry: number, cost: number, pct: number) => ({
  price: entry * (1 + pct / 100),
  usd: (cost * pct) / 100,
});

/**
 * The least a trade keeps once the trail has started at +arm% and follows
 * trail% under the high: the stop sits at arm × (1 − trail) or higher.
 */
export const trailFloor = (arm: number, trail: number) => ((1 + arm / 100) * (1 - trail / 100) - 1) * 100;

/** "−8.0%", "+15.0%", "0.0%". */
export const movePct = (n: number) => `${n > 0.04 ? "+" : n < -0.04 ? "−" : ""}${Math.abs(n).toFixed(1)}%`;

/**
 * The body B21 takes: decimal strings, as the contract uses. The trail start
 * goes only when it moved; null keeps the stored one (and is all an armed or
 * absent trail accepts).
 */
export const exitsBody = (exits: Exits, saved: Exits) => ({
  stop_move_pct: snap(exits.stop).toFixed(1),
  trail_trigger_pct:
    exits.arm === null || (saved.arm !== null && Math.abs(exits.arm - saved.arm) < EXIT_STEP / 2)
      ? null
      : snap(exits.arm).toFixed(1),
});

/**
 * A position's trail start: its own stored value when the backend sends it
 * (B21), else the strategy's rule. Null when there is no trail to start, or it
 * already follows the price.
 */
export function trailStart(stored: string | null, armed: boolean, bookArm: number | null) {
  if (armed) return null;
  if (stored === null) return bookArm;
  const pct = Number(stored);
  return pct > 0 ? pct : null;
}
