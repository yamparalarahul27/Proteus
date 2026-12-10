import type { Decimal } from 'decimal.js';
import { expect, it } from 'vitest';
import { ExternalDataError } from '../../src/lib/errors.js';
import { d } from '../../src/lib/money.js';
import { computeRegime } from '../../src/regime/regime.js';

const settings = { regime_breadth_min_count: 3, regime_breadth_min_pct: 50 };

function solPrices(...prices: string[]): [Date, Decimal][] {
  return prices.map((price, index) => [new Date(Date.UTC(2026, 0, 1 + index)), d(price)]);
}

function passed(...changes: (string | null)[]) {
  return changes.map((change) => ({ priceChange24hPct: change === null ? null : d(change) }));
}

it('REG-001 calculates the snapshot and accepts a sample at the minimum count', () => {
  expect(computeRegime({
    solPrices: solPrices('98.000000000000000005', '99.000000000000000005', '103.000000000000000005'),
    passed: passed('1', '0', '0.0000000000000000001', null),
    settings,
  })).toEqual({
    sol_price: d('103.000000000000000005'),
    sol_3d_avg: d('100.000000000000000005'),
    breadth_up_pct: d(200).div(3),
    breadth_count: 3,
    state: 'RISK_ON',
  });
});

it.each(['98', '100'])('REG-001 stays off when the latest SOL price %s is at or below its mean', (last) => {
  expect(computeRegime({ solPrices: solPrices('101', '99', last), passed: passed('1', '1', '1'), settings }).state)
    .toBe('RISK_OFF');
});

it('REG-001 rejects an empty SOL price series', () => {
  expect(() => computeRegime({ solPrices: [], passed: passed('1', '1', '1'), settings })).toThrow(ExternalDataError);
});

it.each([
  { label: 'exactly half are up', changes: passed('1', '2', '0', '-1'), count: 4, percent: 50 },
  { label: 'the sample is below the minimum', changes: passed('1', '2', null), count: 2, percent: 100 },
  { label: 'all changes are missing', changes: passed(null, null, null), count: 0, percent: 0 },
])('REG-002 stays off when $label', ({ changes, count, percent }) => {
  expect(computeRegime({ solPrices: solPrices('98', '99', '103'), passed: changes, settings })).toMatchObject({
    breadth_count: count,
    breadth_up_pct: d(percent),
    state: 'RISK_OFF',
  });
});
