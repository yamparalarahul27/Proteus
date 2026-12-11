import type { Decimal } from 'decimal.js';
import type { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Clock } from '../../lib/clock.js';
import { ExternalDataError, HttpError } from '../../lib/errors.js';
import type { HttpOptions } from '../../lib/http.js';
import { schemaIssues, type SchemaIssue } from './diagnostics.js';
import { parsePoolList, type PoolList } from './pools.js';
import { poolOhlcvSchema, poolsEnvelopeSchema, solMarketChartSchema, tokenPricesSchema } from './schemas.js';

export type { PoolList, PoolRecord } from './pools.js';

const networkPath = '/onchain/networks/solana';
const poolInclude = 'base_token,quote_token,dex';
const poolBatchSize = 30;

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
  trendingPools(page: number): Promise<PoolList>;
  newPools(page: number): Promise<PoolList>;
  poolsMulti(addresses: readonly string[]): Promise<PoolList>;
  poolOhlcv(pool: string, timeframe: Timeframe, limit: number): Promise<Candle[]>;
  tokenPrices(mints: readonly string[]): Promise<Map<string, Decimal | null>>;
  solMarketChart3d(): Promise<[Date, Decimal][]>;
}

function* batches(values: readonly string[], size: number): Generator<string[]> {
  for (let offset = 0; offset < values.length; offset += size) {
    yield values.slice(offset, offset + size);
  }
}

export function poolBatches(addresses: readonly string[]): Generator<string[]> {
  return batches(addresses, poolBatchSize);
}

function addressList(addresses: readonly string[]): string {
  return addresses.map(encodeURIComponent).join(',');
}

interface CoinGeckoOptions {
  env: Pick<Env, 'COINGECKO_API_KEY' | 'COINGECKO_BASE_URL' | 'CG_PRICE_BATCH'>;
  http: { getJson(url: string, options: HttpOptions): Promise<unknown> };
  limiter: { take(): Promise<void> };
  clock: Clock;
  onOk(source: 'coingecko', at: Date): void | Promise<void>;
  onError(source: 'coingecko', at: Date, message: string): void | Promise<void>;
  onSchemaIssue?(operation: keyof CoinGecko, issue: SchemaIssue): void;
}

function describeFailure(error: unknown): string {
  if (error instanceof HttpError) return `HTTP ${error.status}`;
  if (error instanceof SyntaxError) return 'invalid JSON response';
  if (error instanceof Error && error.name === 'TimeoutError') return 'request timed out';
  return 'request failed';
}

export function createCoinGecko({ env, http, limiter, clock, onOk, onError, onSchemaIssue }: CoinGeckoOptions): CoinGecko {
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
    if (!parsed.success) {
      if (onSchemaIssue) {
        for (const issue of schemaIssues(parsed.error.issues, body)) onSchemaIssue(operation, issue);
      }
      return fail(operation, 'response did not match its schema');
    }
    await onOk('coingecko', clock.now());
    return parsed.data;
  }

  async function listPools(operation: 'trendingPools' | 'newPools' | 'poolsMulti', path: string, page?: number): Promise<PoolList> {
    const params = { include: poolInclude, ...(page === undefined ? {} : { page: String(page) }) };
    const envelope = await request(operation, `${networkPath}/${path}`, poolsEnvelopeSchema, params);
    return parsePoolList(envelope, onSchemaIssue && ((issue) => onSchemaIssue(operation, issue)));
  }

  return {
    trendingPools(page: number) {
      return listPools('trendingPools', 'trending_pools', page);
    },
    newPools(page: number) {
      return listPools('newPools', 'new_pools', page);
    },
    async poolsMulti(addresses: readonly string[]): Promise<PoolList> {
      const result: PoolList = { pools: [], skipped: 0 };
      for (const batch of poolBatches(addresses)) {
        const { pools, skipped } = await listPools('poolsMulti', `pools/multi/${addressList(batch)}`);
        result.pools.push(...pools);
        result.skipped += skipped;
      }
      return result;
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
