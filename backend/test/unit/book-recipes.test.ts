import { expect, it } from 'vitest';
import * as calmRise from '../../src/books/recipes/calm-rise.js';
import * as steadyClimber from '../../src/books/recipes/steady-climber.js';
import * as trendingControl from '../../src/books/recipes/trending-control.js';
import type { RecipeToken } from '../../src/books/recipes/index.js';
import type { Candle } from '../../src/data/coingecko/client.js';
import { d } from '../../src/lib/money.js';

const entryParams = { stop_pct: 9.5, trail_trigger_pct: 20.5, trail_pct: 12.5, max_hold_hours: 48 };
const calmParams = { ...entryParams, calm_days: 14, avg_days: 3, calm_fraction: 0.3333 };
const steadyParams = { ...entryParams, lookback_days: 7 };
const trendingParams = { ...entryParams, top_n: 2 };

function candles(closes: readonly number[], range = 2): Candle[] {
  return closes.map((close, i) => ({
    ts: new Date(Date.UTC(2025, 11, i + 1)),
    open: d(close), high: d(close + range / 2), low: d(close - range / 2), close: d(close), volumeUsd: d(10),
  }));
}

function token(mint: string, days: Candle[], overrides: Partial<RecipeToken['pool']> = {}): RecipeToken {
  return {
    token_mint: mint,
    candles: days,
    pool: {
      address: `pool-${mint}`, token_mint: mint, name: `Pool ${mint}`, quote_mint: 'usdc', dex: 'orca',
      price_usd: d(101), price_change_24h_pct: d(1), volume_24h_usd: d(11), liquidity_usd: d(100_000),
      trending_rank: null, pool_created_at: new Date('2025-12-01'), updated_at: new Date('2025-12-31'),
      ...overrides,
    },
  };
}

const calmDays = (range: number, count = 14) => candles(Array<number>(count).fill(100), range);
const climbDays = (last: number) => candles([100, 100, 100, 100, 100, 100, 100, last]);

it('BOOK-002 Calm Rise requires RISK_ON', () => {
  expect(calmRise.run({ tokens: [token('calm', calmDays(2))], regime: 'RISK_OFF', params: calmParams })).toEqual([]);
});

it('BOOK-002 rounds the calm fraction up, sorts by range, and excludes short histories before ranking', () => {
  const tokens = [token('noisy', calmDays(4)), token('second', calmDays(2)),
    token('short', calmDays(0, 13)), token('first', calmDays(1)), token('third', calmDays(3))];
  const result = calmRise.run({ tokens, regime: 'RISK_ON', params: calmParams });
  expect(result.map(({ token_mint, rank_value }) => [token_mint, rank_value])).toEqual([
    ['first', d(1)], ['second', d(2)],
  ]);
  expect(tokens.map(({ token_mint }) => token_mint)).toEqual(['noisy', 'second', 'short', 'first', 'third']);
});

it('BOOK-002 applies the strict three-day price filter after selecting the calmest third', () => {
  const closes = [...Array<number>(11).fill(70), 98, 100, 102];
  const tokens = [
    token('equal', candles(closes, 1), { price_usd: d(100) }),
    token('above', candles(closes, 2), { price_usd: d('100.000000001') }),
    token('would-backfill', calmDays(3)),
    token('noisy', calmDays(4)),
  ];
  expect(calmRise.run({ tokens, regime: 'RISK_ON', params: calmParams }).map(({ token_mint }) => token_mint))
    .toEqual(['above']);
});

it('BOOK-003 Steady Climber requires RISK_ON', () => {
  expect(steadyClimber.run({ tokens: [token('climb', climbDays(110))], regime: 'RISK_OFF', params: steadyParams }))
    .toEqual([]);
});

it('BOOK-003 requires eight closes, positive market and seven-day changes, and volume above average', () => {
  const tokens = [
    token('slower', climbDays(105)),
    token('bad-24h', climbDays(150), { price_change_24h_pct: d(0) }),
    token('unknown-24h', climbDays(150), { price_change_24h_pct: null }),
    token('short', climbDays(150).slice(1)),
    token('flat-week', climbDays(100)),
    token('flat-volume', climbDays(150), { volume_24h_usd: d(10) }),
    token('faster', climbDays(111), { volume_24h_usd: d('10.000000001') }),
  ];
  const result = steadyClimber.run({ tokens, regime: 'RISK_ON', params: steadyParams });
  expect(result.map(({ token_mint, rank_value }) => [token_mint, rank_value])).toEqual([
    ['faster', d(11)], ['slower', d(5)],
  ]);
});

it('BOOK-004 Trending Control works in RISK_OFF without candles and takes the configured top N by rank', () => {
  const tokens = [token('third', [], { trending_rank: 30 }), token('unranked', []),
    token('second', [], { trending_rank: 12 }), token('first', [], { trending_rank: 2 })];
  const result = trendingControl.run({ tokens, regime: 'RISK_OFF', params: trendingParams });
  expect(result.map(({ token_mint, rank_value }) => [token_mint, rank_value])).toEqual([
    ['first', d(2)], ['second', d(12)],
  ]);
});

it('BOOK-005 all recipes copy book stop, trailing and hold parameters onto candidates', () => {
  const passed = token('candidate', climbDays(110), { price_usd: d(111), trending_rank: 1 });
  const input = { tokens: [passed], regime: 'RISK_ON' } as const;
  const noTrailing = { ...trendingParams, trail_trigger_pct: 0, trail_pct: 0 };
  const expected = { pool: passed.pool, token_mint: passed.token_mint };
  expect(calmRise.run({ ...input, params: { ...calmParams, calm_days: 8 } }))
    .toEqual([{ ...expected, ...entryParams, rank_value: expect.anything() }]);
  expect(steadyClimber.run({ ...input, params: steadyParams }))
    .toEqual([{ ...expected, ...entryParams, rank_value: d(10) }]);
  expect(trendingControl.run({ ...input, params: noTrailing })).toEqual([{
    ...expected, ...entryParams, trail_trigger_pct: 0, trail_pct: 0, rank_value: d(1),
  }]);
});
