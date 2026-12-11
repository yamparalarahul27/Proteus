import { expect, it } from 'vitest';
import { avgDailyRangePct, avgVolume, changePct } from '../../src/books/helpers.js';
import type { Candle } from '../../src/data/coingecko/client.js';
import { d } from '../../src/lib/money.js';

const candles: Candle[] = [
  { ts: new Date('2025-12-29'), open: d(2), high: d(3), low: d(1), close: d(2), volumeUsd: d(100) },
  { ts: new Date('2025-12-30'), open: d(6), high: d(9), low: d(5), close: d(8), volumeUsd: d(5) },
  { ts: new Date('2025-12-31'), open: d(8), high: d(11), low: d(7), close: d(10), volumeUsd: d(8) },
];

it('BOOK-001 calculates range, close change and volume over their exact windows', () => {
  expect(avgDailyRangePct(candles, 2)).toEqual(d(45));
  expect(changePct(candles, 2)).toEqual(d(400));
  expect(changePct(candles, 1)).toEqual(d(25));
  expect(avgVolume(candles, 2)).toEqual(d('6.5'));
});

it('BOOK-001 returns null when a window is incomplete', () => {
  expect(avgDailyRangePct(candles, 4)).toBeNull();
  expect(changePct(candles, 3)).toBeNull();
  expect(avgVolume(candles, 4)).toBeNull();
});

it('BOOK-001 returns null when a percentage would divide by a zero close', () => {
  const zeroClose = { ...candles[0]!, close: d(0) };
  expect(avgDailyRangePct([zeroClose], 1)).toBeNull();
  expect(changePct([zeroClose, candles[1]!], 1)).toBeNull();
});
