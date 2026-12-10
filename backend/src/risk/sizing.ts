import { Decimal } from 'decimal.js';
import { d } from '../lib/money.js';

interface SizingInput {
  riskUsd: Decimal.Value;
  stopPct: Decimal.Value;
  minNotional: Decimal.Value;
  potUsd: Decimal.Value;
  openCostUsd: Decimal.Value;
  live: boolean;
}

export type SizingReject = 'TOO_SMALL' | 'POT_FULL';

export function size({
  riskUsd, stopPct, minNotional, potUsd, openCostUsd, live,
}: SizingInput): { notional: Decimal } | { reject: SizingReject } {
  const stop = d(stopPct);
  if (!stop.isFinite() || stop.lte(0)) return { reject: 'TOO_SMALL' };

  const riskNotional = d(riskUsd).times(100).div(stop).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  if (!live && riskNotional.lt(minNotional)) return { reject: 'TOO_SMALL' };
  const available = d(potUsd).minus(openCostUsd);
  if (available.lt(minNotional)) return { reject: 'POT_FULL' };
  return { notional: Decimal.min(Decimal.max(riskNotional, minNotional), available) };
}
