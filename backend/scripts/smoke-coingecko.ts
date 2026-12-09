import { setTimeout as sleep } from 'node:timers/promises';
import { loadCoinGeckoEnv } from '../src/config/env.js';
import { createCoinGecko } from '../src/data/coingecko/client.js';
import { systemClock } from '../src/lib/clock.js';
import { ConfigError, ExternalDataError } from '../src/lib/errors.js';
import { getJson } from '../src/lib/http.js';
import { createLimiter } from '../src/lib/rate-limiter.js';

async function main() {
  const env = loadCoinGeckoEnv();
  const limiter = createLimiter({ perMinute: env.CG_RATE_PER_MIN }, systemClock, sleep);
  const cg = createCoinGecko({ env, http: { getJson }, limiter, clock: systemClock, onOk() {}, onError() {} });

  async function inspect<T>(name: string, read: () => Promise<T[]>): Promise<T[] | null> {
    try {
      const rows = await read();
      const first = JSON.stringify(rows[0] ?? null).replaceAll(env.COINGECKO_API_KEY, '[redacted]');
      console.log(`${name} count=${rows.length} first=${first}`);
      return rows;
    } catch (error) {
      const message = error instanceof ExternalDataError ? error.message : `${name} failed`;
      console.error(message.replaceAll(env.COINGECKO_API_KEY, '[redacted]'));
      process.exitCode = 1;
      return null;
    }
  }

  const trending = await inspect('trendingPools', () => cg.trendingPools(1));
  const recent = await inspect('newPools', () => cg.newPools(1));
  const discovered = [...(trending ?? []), ...(recent ?? [])];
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

  const mints = [...new Set(discovered.flatMap(({ tokenMint, quoteMint }) => [tokenMint, quoteMint]))].slice(0, 30);
  const prices = await inspect('tokenPrices', async () => [...await cg.tokenPrices(mints)]);
  const priced = prices?.filter(([, price]) => price !== null).length ?? 0;
  const batchWorked = mints.length === 30 && env.CG_PRICE_BATCH >= 30 && !!prices && priced > 0;
  console.log(`30-mint token_price batch worked=${batchWorked ? 'yes' : 'no'} requested=${mints.length} priced=${priced} configuredLimit=${env.CG_PRICE_BATCH}`);
  if (!batchWorked) process.exitCode = 1;

  await inspect('solMarketChart3d', () => cg.solMarketChart3d());
}

try {
  await main();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : 'CoinGecko smoke command failed');
  process.exitCode = 1;
}
