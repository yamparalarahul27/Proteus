import { expect, it, vi } from 'vitest';
import { getDayCandles } from '../../src/data/candles.js';
import type { Candle, Timeframe } from '../../src/data/coingecko/client.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { d } from '../../src/lib/money.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { db } from '../support/db.js';
import { hour, pool } from '../support/discovery.js';

const now = new Date('2026-01-01T00:30:00Z');
const address = 'pool-candles';

function candle(date: string, close: string): Candle {
  return { ts: new Date(date), open: d(4), high: d(5), low: d(3), close: d(close), volumeUsd: d('1800.275') };
}

const older = candle('2025-12-30T00:00:00Z', '4.125');
const yesterday = candle('2025-12-31T00:00:00Z', '4.987654321987654321');
const partial = candle('2026-01-01T00:00:00Z', '4.25');

async function setup() {
  const clock = new FakeClock(now);
  const cg = new FakeCoinGecko();
  const market = createMarketRepo(db);
  const record = pool('candles');
  await market.upsertTokens([record], now);
  await market.upsertPools([{ ...record, trendingRank: null }], now);
  return { db, cg, clock };
}

async function store(candle: Candle, timeframe: Timeframe = 'day') {
  await db.query(`
    INSERT INTO candles (pool_address, timeframe, ts, open, high, low, close, volume_usd, fetched_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $3)
  `, [address, timeframe, candle.ts, candle.open.toFixed(), candle.high.toFixed(), candle.low.toFixed(),
    candle.close.toFixed(), candle.volumeUsd.toFixed()]);
}

it.each([
  { cache: 'missing', stale: false, limit: undefined },
  { cache: 'stale', stale: true, limit: 3 },
])('CAN-001 refreshes a $cache cache and persists only complete UTC days', async ({ stale, limit }) => {
  const deps = await setup();
  if (stale) await store({ ...older, close: d('3.25') });
  await store(yesterday, 'hour');
  deps.cg.setPoolOhlcv(address, 'day', [partial, yesterday, older]);
  const ohlcv = deps.cg.poolOhlcv.bind(deps.cg);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv').mockImplementation(async (...args) => {
    expect(db.totalCount - db.idleCount).toBe(0);
    return ohlcv(...args);
  });

  await expect(getDayCandles(deps, address, limit)).resolves.toEqual([older, yesterday]);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(address, 'day', limit ?? 30);
  const { rows } = await db.query('SELECT timeframe, ts, close, fetched_at FROM candles ORDER BY timeframe, ts');
  expect(rows).toEqual([
    { timeframe: 'day', ts: older.ts, close: older.close.toFixed(), fetched_at: now },
    { timeframe: 'day', ts: yesterday.ts, close: yesterday.close.toFixed(), fetched_at: now },
    { timeframe: 'hour', ts: yesterday.ts, close: yesterday.close.toFixed(), fetched_at: yesterday.ts },
  ]);
});

it('CAN-002 serves the newest requested complete days from a fresh cache without fetching', async () => {
  const deps = await setup();
  await store(candle('2025-12-29T00:00:00Z', '4'));
  await store(older);
  await store(yesterday);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv');
  deps.cg.setError(new Error('fixture unexpected fetch'));

  await expect(getDayCandles(deps, address, 2)).resolves.toEqual([older, yesterday]);
  expect(fetch).not.toHaveBeenCalled();
});

it("CAN-003 a pool fetched within 6 h is not refetched even if yesterday's candle is missing", async () => {
  const deps = await setup();
  deps.cg.setPoolOhlcv(address, 'day', [older, partial]);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv');

  await expect(getDayCandles(deps, address)).resolves.toEqual([older]);
  expect(fetch).toHaveBeenCalledTimes(1);

  deps.clock.advance(6 * hour - 1);
  await expect(getDayCandles(deps, address)).resolves.toEqual([older]);
  expect(fetch).toHaveBeenCalledTimes(1);

  deps.clock.advance(1);
  await expect(getDayCandles(deps, address)).resolves.toEqual([older]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
