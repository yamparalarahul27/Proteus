import { expect, it } from 'vitest';
import type { Candle, CoinGecko, PoolRecord } from '../../src/data/coingecko/client.js';
import { d } from '../../src/lib/money.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';

const start = new Date('2026-01-02T12:00:00Z');
const pool: PoolRecord = {
  address: 'pool-fixture', tokenMint: 'mint-fixture', tokenSymbol: 'FIX', tokenName: 'Fixture', tokenDecimals: 6,
  tokenImageUrl: null,
  quoteMint: 'quote-fixture', dex: 'dex-fixture', name: 'FIX / USD', liquidityUsd: d('100000'),
  volume24hUsd: d('75000'), priceUsd: d('1.23'), priceChange24hPct: null, poolCreatedAt: start,
};
const older: Candle = { ts: start, open: d('1.22'), high: d('1.25'), low: d('1.21'), close: d('1.24'), volumeUsd: d('600') };
const newer = { ...older, ts: new Date(start.getTime() + 3_600_000) };

it('CG-011 configures paged pools, pool lookups, candles, prices, and the chart in memory', async () => {
  const fake = new FakeCoinGecko();
  const cg: CoinGecko = fake;
  fake.setTrendingPools(2, [pool]);
  fake.setNewPools(1, [pool]);
  fake.setPoolsMulti([pool]);
  fake.setPoolOhlcv(pool.address, 'hour', [newer, older]);
  fake.setTokenPrices(new Map([[pool.tokenMint, pool.priceUsd]]));
  fake.setSolMarketChart3d([[start, d('123.45')]]);

  await expect(cg.trendingPools(1)).resolves.toEqual({ pools: [], skipped: 0 });
  await expect(cg.trendingPools(2)).resolves.toEqual({ pools: [pool], skipped: 0 });
  await expect(cg.newPools(1)).resolves.toEqual({ pools: [pool], skipped: 0 });
  await expect(cg.poolsMulti(['missing', pool.address])).resolves.toEqual({ pools: [pool], skipped: 0 });
  await expect(cg.poolOhlcv(pool.address, 'hour', 2)).resolves.toEqual([older, newer]);
  await expect(cg.poolOhlcv(pool.address, 'hour', 1)).resolves.toEqual([newer]);
  await expect(cg.poolOhlcv(pool.address, 'day', 2)).resolves.toEqual([]);
  await expect(cg.tokenPrices(['missing', pool.tokenMint])).resolves.toEqual(new Map<string, PoolRecord['priceUsd'] | null>([
    ['missing', null], [pool.tokenMint, pool.priceUsd],
  ]));
  await expect(cg.solMarketChart3d()).resolves.toEqual([[start, d('123.45')]]);
});

it('CG-011 can simulate and clear a source failure', async () => {
  const fake = new FakeCoinGecko();
  const failure = new Error('fixture failure');
  fake.setError(failure);
  await expect(fake.trendingPools(1)).rejects.toBe(failure);
  await expect(fake.solMarketChart3d()).rejects.toBe(failure);

  fake.setError(null);
  await expect(fake.trendingPools(1)).resolves.toEqual({ pools: [], skipped: 0 });
});
