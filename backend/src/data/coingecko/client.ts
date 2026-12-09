import type { Decimal } from 'decimal.js';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Clock } from '../../lib/clock.js';
import { ExternalDataError, HttpError } from '../../lib/errors.js';
import type { HttpOptions } from '../../lib/http.js';
import { poolOhlcvSchema, poolsSchema, solMarketChartSchema, tokenPricesSchema } from './schemas.js';

const networkPath = '/onchain/networks/solana';
const poolInclude = 'base_token,quote_token,dex';
const poolBatchSize = 30;

export interface PoolRecord {
  address: string;
  tokenMint: string;
  tokenSymbol: string;
  tokenName: string;
  tokenDecimals: number | null;
  quoteMint: string;
  dex: string;
  name: string;
  liquidityUsd: Decimal;
  volume24hUsd: Decimal;
  priceUsd: Decimal;
  priceChange24hPct: Decimal | null;
  poolCreatedAt: Date;
}

export interface Candle {
  ts: Date;
  open: Decimal;
  high: Decimal;
  low: Decimal;
  close: Decimal;
  volumeUsd: Decimal;
}

export type Timeframe = 'day' | 'hour';

export interface CoinGecko {
  trendingPools(page: number): Promise<PoolRecord[]>;
  newPools(page: number): Promise<PoolRecord[]>;
  poolsMulti(addresses: readonly string[]): Promise<PoolRecord[]>;
  poolOhlcv(pool: string, timeframe: Timeframe, limit: number): Promise<Candle[]>;
  tokenPrices(mints: readonly string[]): Promise<Map<string, Decimal | null>>;
  solMarketChart3d(): Promise<[Date, Decimal][]>;
}

function stripNetwork(id: string): string {
  return id.replace(/^solana_/, '');
}

function* batches(values: readonly string[], size: number): Generator<string[]> {
  for (let offset = 0; offset < values.length; offset += size) {
    yield values.slice(offset, offset + size);
  }
}

function addressList(addresses: readonly string[]): string {
  return addresses.map(encodeURIComponent).join(',');
}

const poolRecordsSchema = poolsSchema.transform(({ data, included }, ctx): PoolRecord[] => {
  const tokens = new Map(included.flatMap((resource) =>
    'attributes' in resource ? [[resource.attributes.address, resource.attributes] as const] : [],
  ));
  return data.map(({ attributes, relationships }, index) => {
    const tokenMint = stripNetwork(relationships.base_token.data.id);
    const token = tokens.get(tokenMint);
    if (!token) {
      ctx.addIssue({ code: 'custom', path: ['data', index, 'relationships', 'base_token'], message: 'Missing base token metadata' });
      return z.NEVER;
    }

    return {
      address: attributes.address,
      tokenMint,
      tokenSymbol: token.symbol,
      tokenName: token.name,
      tokenDecimals: token.decimals,
      quoteMint: stripNetwork(relationships.quote_token.data.id),
      dex: stripNetwork(relationships.dex.data.id),
      name: attributes.name,
      liquidityUsd: attributes.reserve_in_usd,
      volume24hUsd: attributes.volume_usd.h24,
      priceUsd: attributes.base_token_price_usd,
      priceChange24hPct: attributes.price_change_percentage.h24,
      poolCreatedAt: attributes.pool_created_at,
    };
  });
});

interface CoinGeckoOptions {
  env: Pick<Env, 'COINGECKO_API_KEY' | 'COINGECKO_BASE_URL' | 'CG_PRICE_BATCH'>;
  http: { getJson(url: string, options: HttpOptions): Promise<unknown> };
  limiter: { take(): Promise<void> };
  clock: Clock;
  onOk(source: 'coingecko', at: Date): void | Promise<void>;
  onError(source: 'coingecko', at: Date, message: string): void | Promise<void>;
}

function describeFailure(error: unknown): string {
  if (error instanceof HttpError) return `HTTP ${error.status}`;
  if (error instanceof SyntaxError) return 'invalid JSON response';
  if (error instanceof Error && error.name === 'TimeoutError') return 'request timed out';
  return 'request failed';
}

export function createCoinGecko({ env, http, limiter, clock, onOk, onError }: CoinGeckoOptions): CoinGecko {
  async function fail(operation: keyof CoinGecko, detail: string): Promise<never> {
    const message = `CoinGecko ${operation}: ${detail}`;
    try {
      await onError('coingecko', clock.now(), message);
    } catch {
      throw new ExternalDataError(`${message} (health update failed)`);
    }
    throw new ExternalDataError(message);
  }

  async function request<T>(
    operation: keyof CoinGecko,
    path: string,
    schema: z.ZodType<T>,
    params?: Record<string, string>,
  ): Promise<T> {
    const url = new URL(env.COINGECKO_BASE_URL);
    url.pathname = url.pathname.replace(/\/+$/, '') + path;
    url.search = new URLSearchParams(params).toString();
    url.hash = '';

    let body: unknown;
    try {
      await limiter.take();
      body = await http.getJson(url.toString(), {
        headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY },
        redirect: 'manual',
        beforeRetry: () => limiter.take(),
      });
    } catch (error) {
      return fail(operation, describeFailure(error));
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail(operation, 'response did not match its schema');
    await onOk('coingecko', clock.now());
    return parsed.data;
  }

  function listPools(operation: 'trendingPools' | 'newPools', path: string, page: number): Promise<PoolRecord[]> {
    return request(operation, `${networkPath}/${path}`, poolRecordsSchema, { include: poolInclude, page: String(page) });
  }

  return {
    trendingPools(page: number) {
      return listPools('trendingPools', 'trending_pools', page);
    },
    newPools(page: number) {
      return listPools('newPools', 'new_pools', page);
    },
    async poolsMulti(addresses: readonly string[]): Promise<PoolRecord[]> {
      const pools: PoolRecord[] = [];
      for (const batch of batches(addresses, poolBatchSize)) {
        const path = `${networkPath}/pools/multi/${addressList(batch)}`;
        pools.push(...await request('poolsMulti', path, poolRecordsSchema, { include: poolInclude }));
      }
      return pools;
    },
    async poolOhlcv(pool: string, timeframe: Timeframe, limit: number): Promise<Candle[]> {
      const path = `${networkPath}/pools/${encodeURIComponent(pool)}/ohlcv/${timeframe}`;
      const { data } = await request('poolOhlcv', path, poolOhlcvSchema, {
        aggregate: '1', limit: String(limit), currency: 'usd', token: 'base',
      });
      return data.attributes.ohlcv_list
        .map(([ts, open, high, low, close, volumeUsd]) => ({ ts, open, high, low, close, volumeUsd }))
        .sort((a, b) => a.ts.getTime() - b.ts.getTime());
    },
    async tokenPrices(mints: readonly string[]): Promise<Map<string, Decimal | null>> {
      const prices = new Map<string, Decimal | null>();
      for (const batch of batches(mints, env.CG_PRICE_BATCH)) {
        const path = `/onchain/simple/networks/solana/token_price/${addressList(batch)}`;
        const { data } = await request('tokenPrices', path, tokenPricesSchema);
        const batchPrices = data.attributes.token_prices;
        for (const mint of batch) {
          prices.set(mint, Object.hasOwn(batchPrices, mint) ? batchPrices[mint] ?? null : null);
        }
      }
      return prices;
    },
    async solMarketChart3d(): Promise<[Date, Decimal][]> {
      const chart = await request('solMarketChart3d', '/coins/solana/market_chart', solMarketChartSchema, {
        vs_currency: 'usd', days: '3',
      });
      return chart.prices;
    },
  };
}
