import { expect, it } from 'vitest';
import { d } from '../../src/lib/money.js';
import { size } from '../../src/risk/sizing.js';

const defaults = { stopPct: 8, minNotional: d(5), potUsd: d(5_000), openCostUsd: d(0) };

it.each([
  { riskUsd: '50', stopPct: 8, live: false, expected: '625' },
  { riskUsd: '2', stopPct: 8, live: true, expected: '25' },
  { riskUsd: '50', stopPct: 7, live: false, expected: '714.28' },
])('RISK-001 sizes $riskUsd of risk at a $stopPct% stop to $expected', ({ riskUsd, stopPct, live, expected }) => {
  expect(size({ ...defaults, riskUsd: d(riskUsd), stopPct, live })).toEqual({ notional: d(expected) });
});

it('RISK-002 rejects paper below the minimum and raises live sizing to the minimum', () => {
  const input = { ...defaults, riskUsd: d('0.3999') };
  expect(size({ ...input, live: false })).toEqual({ reject: 'TOO_SMALL' });
  expect(size({ ...input, live: true })).toEqual({ notional: d(5) });
  expect(size({ ...input, riskUsd: d('0.4'), live: false })).toEqual({ notional: d(5) });
});

it.each([0, -8])('RISK-002 rejects sizing with a nonpositive stop of %d percent', (stopPct) => {
  expect(size({ ...defaults, riskUsd: d(50), stopPct, live: true })).toEqual({ reject: 'TOO_SMALL' });
});

it.each([
  { openCostUsd: '4995.01', expected: { reject: 'POT_FULL' } },
  { openCostUsd: '4995', expected: { notional: d(5) } },
  { openCostUsd: '4990.45', expected: { notional: d('9.55') } },
])('RISK-003 caps sizing against the pot with $openCostUsd already spent', ({ openCostUsd, expected }) => {
  expect(size({ ...defaults, riskUsd: d(50), openCostUsd: d(openCostUsd), live: false })).toEqual(expected);
});

it('RISK-003 applies the live minimum before checking the remaining pot', () => {
  expect(size({ ...defaults, riskUsd: d('0.1'), openCostUsd: d('4995.01'), live: true }))
    .toEqual({ reject: 'POT_FULL' });
});
