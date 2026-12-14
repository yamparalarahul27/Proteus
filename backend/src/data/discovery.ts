import type { Pool } from 'pg';
import type { Settings } from '../config/settings.js';
import { withTransaction } from '../db/pool.js';
import { createMarketRepo, type RankedPool } from '../db/repos/market.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { ExternalDataError } from '../lib/errors.js';
import { poolBatches, type CoinGecko, type PoolList, type PoolRecord } from './coingecko/client.js';
import { reportError, reportOk, sanitizeSourceError } from './health.js';
import type { MintInfo, SolanaRpc } from './solana/rpc.js';

type DiscoverySettings = Pick<Settings,
  'trending_pages' | 'new_pages' | 'track_days' | 'screen_authority_recheck_hours' | 'excluded_mints'>;

interface DiscoveryOptions {
  db: Pool;
  cg: Pick<CoinGecko, 'trendingPools' | 'newPools' | 'poolsMulti'>;
  rpc: Pick<SolanaRpc, 'getMintInfo'>;
  clock: Clock;
  getSettings(): DiscoverySettings | Promise<DiscoverySettings>;
  journal: { append: typeof append };
}

export class DiscoveryCoinGeckoError extends ExternalDataError {
  declare journaled?: true;
}

async function readCoinGecko(read: () => Promise<PoolList>): Promise<PoolList> {
  try {
    return await read();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'CoinGecko request failed';
    throw new DiscoveryCoinGeckoError(sanitizeSourceError(message));
  }
}

function isSolana(pool: PoolRecord): boolean {
  return pool.network === undefined || pool.network === 'solana';
}

async function fetchMarket(cg: DiscoveryOptions['cg'], settings: DiscoverySettings, mainPools: readonly string[]) {
  const excluded = new Set(settings.excluded_mints);
  const accept = (pool: PoolRecord) => isSolana(pool) && !excluded.has(pool.tokenMint);

  const trending = new Map<string, RankedPool>();
  let pageOffset = 0;
  for (let page = 1; page <= settings.trending_pages; page++) {
    const { pools, skipped } = await readCoinGecko(() => cg.trendingPools(page));
    for (const [index, pool] of pools.entries()) {
      if (!accept(pool) || trending.has(pool.address)) continue;
      trending.set(pool.address, { ...pool, trendingRank: pageOffset + (pool.pagePosition ?? index + 1) });
    }
    pageOffset += pools.length + skipped;
  }

  const recent = new Map<string, RankedPool>();
  for (let page = 1; page <= settings.new_pages; page++) {
    const { pools } = await readCoinGecko(() => cg.newPools(page));
    for (const pool of pools) {
      if (!accept(pool) || recent.has(pool.address)) continue;
      recent.set(pool.address, { ...pool, trendingRank: trending.get(pool.address)?.trendingRank ?? null });
    }
  }

  const refreshes: PoolRecord[] = [];
  for (const batch of poolBatches(mainPools)) {
    const { pools } = await readCoinGecko(() => cg.poolsMulti(batch));
    const requested = new Set(batch);
    refreshes.push(...pools.filter((pool) => isSolana(pool) && requested.has(pool.address)));
  }

  return {
    observed: [...new Map([...trending, ...recent]).values()],
    trending: [...trending.keys()],
    newCount: recent.size,
    refreshes,
  };
}

export function createDiscovery({ db, cg, rpc, clock, getSettings, journal }: DiscoveryOptions) {
  const market = createMarketRepo(db);

  async function checkAuthorities(now: Date, settings: DiscoverySettings): Promise<void> {
    const mints = await market.tokensNeedingAuthority(now, settings.track_days, settings.screen_authority_recheck_hours);
    let checked = 0;
    let failed = 0;
    let lastError: string | undefined;
    for (const mint of mints) {
      const checkedAt = clock.now();
      let info: MintInfo;
      try {
        info = await rpc.getMintInfo(mint);
      } catch (error) {
        failed++;
        lastError = error instanceof Error && error.message ? error.message : 'RPC mint read failed';
        continue;
      }
      await market.setAuthority(mint, info, checkedAt);
      checked++;
    }

    const at = clock.now();
    await withTransaction(db, async (tx) => {
      if (checked > 0) await reportOk(tx, 'rpc', at);
      else if (lastError !== undefined) await reportError(tx, 'rpc', at, lastError);
      await journal.append(tx, { at, kind: 'AUTHORITY_CHECK', payload: { checked, failed } });
    });
  }

  return {
    async run(): Promise<void> {
      const settings = await getSettings();
      const now = clock.now();
      const tracked = await market.trackedTokens(now, settings.track_days);
      const mainPools = new Set(tracked.flatMap(({ main_pool }) => main_pool === null ? [] : [main_pool]));
      const data = await fetchMarket(cg, settings, [...mainPools]).catch(async (error: unknown) => {
        if (!(error instanceof DiscoveryCoinGeckoError)) throw error;
        const at = clock.now();
        await withTransaction(db, async (tx) => {
          await reportError(tx, 'coingecko', at, error.message);
          await journal.append(tx, { at, kind: 'JOB_FAILED', payload: { job: 'discovery', error: error.message } });
        });
        error.journaled = true;
        throw error;
      });

      await withTransaction(db, async (tx) => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('long-tail-lab:discovery'))");
        const at = clock.now();
        const txMarket = createMarketRepo(tx);
        await txMarket.upsertTokens(data.observed, at);
        await txMarket.upsertPools(data.observed, at);
        await txMarket.clearTrendingExcept(data.trending);
        const refreshed = await txMarket.refreshPools(data.refreshes, at);
        await txMarket.fillMissingImages(data.refreshes);
        await txMarket.setMainPools();
        await reportOk(tx, 'coingecko', at);
        await journal.append(tx, {
          at,
          kind: 'DISCOVERY_RUN',
          payload: {
            trending: data.trending.length,
            new: data.newCount,
            refreshed,
            tokens_total: await txMarket.countTokens(),
            // Authority reads begin after this event commits.
            authority_checked: 0,
            authority_failed: 0,
          },
        });
      });

      await checkAuthorities(now, settings);
    },
  };
}
