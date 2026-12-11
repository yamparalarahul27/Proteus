import { setTimeout as sleep } from 'node:timers/promises';
import { loadCoinGeckoEnv } from '../src/config/env.js';
import { createCoinGecko, type PoolRecord } from '../src/data/coingecko/client.js';
import { formatSchemaIssue } from '../src/data/coingecko/diagnostics.js';
import { systemClock } from '../src/lib/clock.js';
import { ConfigError, ExternalDataError } from '../src/lib/errors.js';
import { getJson } from '../src/lib/http.js';
import { createLimiter } from '../src/lib/rate-limiter.js';

const priceBatchTarget = 30;
const lastNewPoolPage = 5;

async function main() {
  const env = loadCoinGeckoEnv();
  const limiter = createLimiter({ perMinute: env.CG_RATE_PER_MIN }, systemClock, sleep);
  const cg = createCoinGecko({
    env, http: { getJson }, limiter, clock: systemClock, onOk() {}, onError() {},
    onSchemaIssue(operation, issue) {
      console.error(`${operation} ${formatSchemaIssue(issue, env.COINGECKO_API_KEY)}`);
    },
  });

  async function inspect<T>(name: string, read: () => Promise<T[] | { pools: T[]; skipped: number }>): Promise<T[] | null> {
    try {
      const result = await read();
      const rows = Array.isArray(result) ? result : result.pools;
      const skipped = Array.isArray(result) ? '' : ` skipped=${result.skipped}`;
      const first = JSON.stringify(rows[0] ?? null).replaceAll(env.COINGECKO_API_KEY, '[redacted]');
      console.log(`${name} count=${rows.length}${skipped} first=${first}`);
      return rows;
    } catch (error) {
      const message = error instanceof ExternalDataError ? error.message : `${name} failed`;
      console.error(message.replaceAll(env.COINGECKO_API_KEY, '[redacted]'));
      process.exitCode = 1;
      return null;
    }
  }

  const trending1 = await inspect('trendingPools page=1', () => cg.trendingPools(1));
  const trending2 = await inspect('trendingPools page=2', () => cg.trendingPools(2));
  const recent = await inspect('newPools', () => cg.newPools(1));
  const discovered = [...(trending1 ?? []), ...(trending2 ?? []), ...(recent ?? [])];
  const mints = new Set<string>();

  function addMints(pools: readonly PoolRecord[]): void {
    for (const { tokenMint, quoteMint } of pools) {
      mints.add(tokenMint);
      if (quoteMint) mints.add(quoteMint);
    }
  }

  addMints(discovered);
  for (let page = 2; mints.size < priceBatchTarget && page <= lastNewPoolPage; page++) {
    const additional = await inspect(`newPools page=${page}`, () => cg.newPools(page));
    if (!additional) break;
    discovered.push(...additional);
    addMints(additional);
  }

  const addresses = [...new Set(discovered.map(({ address }) => address))].slice(0, 30);

  const multi = await inspect('poolsMulti', () => cg.poolsMulti(addresses));
  const multiWorked = (multi?.length ?? 0) > 0;
  console.log(`pools/multi worked=${multiWorked ? 'yes' : 'no'}`);
  if (!multiWorked) process.exitCode = 1;

  const sample = multi?.[0] ?? discovered[0];
  if (sample) {
    await inspect('poolOhlcv', () => cg.poolOhlcv(sample.address, 'hour', 3));
  } else {
    console.error('poolOhlcv needs a Solana pool from the pool lists');
    process.exitCode = 1;
  }

  const batch = [...mints].slice(0, Math.min(priceBatchTarget, env.CG_PRICE_BATCH));
  const prices = await inspect('tokenPrices', async () => [...await cg.tokenPrices(batch)]);
  const priced = prices?.filter(([, price]) => price !== null).length ?? 0;
  const batchWorked = priced > 0;
  const status = batch.length === 0 ? 'untested' : batchWorked ? 'yes' : 'no';
  const targetVerified = batchWorked && batch.length === priceBatchTarget;
  console.log(`token_price batch size=${batch.length} priced=${priced} worked=${status} target30=${targetVerified ? 'verified' : 'unverified'} distinctMints=${mints.size} configuredLimit=${env.CG_PRICE_BATCH}`);
  if (!targetVerified) process.exitCode = 1;

  await inspect('solMarketChart3d', () => cg.solMarketChart3d());
}

try {
  await main();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : 'CoinGecko smoke command failed');
  process.exitCode = 1;
}
