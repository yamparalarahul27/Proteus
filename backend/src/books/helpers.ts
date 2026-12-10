import type { Decimal } from 'decimal.js';
import type { Candle } from '../data/coingecko/client.js';
import { d } from '../lib/money.js';

export function meanLast(
  candles: readonly Candle[],
  n: number,
  value: (candle: Candle) => Decimal | null,
): Decimal | null {
  if (!Number.isInteger(n) || n < 1 || candles.length < n) return null;
  let sum = d(0);
  for (const candle of candles.slice(-n)) {
    const sample = value(candle);
    if (sample === null) return null;
    sum = sum.plus(sample);
  }
  return sum.div(n);
}

export function avgDailyRangePct(candles: readonly Candle[], n: number): Decimal | null {
  return meanLast(candles, n, ({ high, low, close }) => close.isZero() ? null : high.minus(low).div(close).times(100));
}

export function changePct(candles: readonly Candle[], n: number): Decimal | null {
  if (!Number.isInteger(n) || n < 0) return null;
  const last = candles.at(-1);
  const previous = candles.at(-1 - n);
  if (!last || !previous || previous.close.isZero()) return null;
  return last.close.minus(previous.close).div(previous.close).times(100);
}

export function avgVolume(candles: readonly Candle[], n: number): Decimal | null {
  return meanLast(candles, n, ({ volumeUsd }) => volumeUsd);
}
