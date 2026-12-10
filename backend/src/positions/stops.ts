import { Decimal } from 'decimal.js';
import type { EntryMode } from '../risk/limits.js';
import { d } from '../lib/money.js';

export type ExitReason = 'KILL' | 'TRAIL' | 'STOP' | 'TIME' | 'MANUAL';

interface StopPosition {
  mode: EntryMode;
  entry_price: Decimal.Value;
  stop_price: Decimal.Value;
  high_price: Decimal.Value;
  trail_armed: boolean;
  trail_trigger_pct: Decimal.Value;
  trail_pct: Decimal.Value;
  trail_price: Decimal.Value | null;
  closes_by: Date;
}

export function evaluate({ position, price, now, killSwitch }: {
  position: StopPosition;
  price: Decimal | null;
  now: Date;
  killSwitch: boolean;
}) {
  const high = price === null ? d(position.high_price) : Decimal.max(position.high_price, price);
  const trigger = d(position.trail_trigger_pct);
  const armedNow = price !== null && !position.trail_armed && trigger.gt(0)
    && high.gte(d(position.entry_price).times(trigger.div(100).plus(1)));
  const trailArmed = position.trail_armed || armedNow;
  let trailPrice = position.trail_price === null ? null : d(position.trail_price);
  if (price !== null && trailArmed) {
    trailPrice = Decimal.max(trailPrice ?? 0, high.times(d(1).minus(d(position.trail_pct).div(100))));
  }

  let exit: ExitReason | null = null;
  if (killSwitch && position.mode === 'auto') exit = 'KILL';
  else if (price !== null && trailArmed && trailPrice !== null && price.lte(trailPrice)) exit = 'TRAIL';
  else if (price !== null && price.lte(position.stop_price)) exit = 'STOP';
  else if (now >= position.closes_by) exit = 'TIME';

  return { high, trailArmed, trailPrice, exit, armedNow };
}
