import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Iso, ScreenRow, TokenDetail } from '../../contract/api.js';
import { createMarketReads } from '../../db/repos/market-reads.js';
import { createScreenRepo } from '../../db/repos/screen.js';
import { NotFoundError } from '../../lib/errors.js';
import { d, fmtPrice, fmtUsd } from '../../lib/money.js';
import type { ReadDeps } from '../readers.js';
import { parseInput } from './query.js';

const query = z.strictObject({ passed: z.enum(['true', 'false']).transform((value) => value === 'true').optional() });

export function registerMarketRoutes(app: FastifyInstance, { db, clock }: ReadDeps) {
  const market = createMarketReads(db);
  const screen = createScreenRepo(db);

  app.get<{ Params: { mint: string } }>('/tokens/:mint', async ({ params }): Promise<TokenDetail> => {
    const token = await market.token(params.mint);
    if (!token) throw new NotFoundError('Token not found');
    const midnight = new Date(clock.now());
    midnight.setUTCHours(0, 0, 0, 0);
    const [pools, run, candles] = await Promise.all([
      market.pools(token.mint), screen.latestRun(), market.dayCandles(token.main_pool, midnight),
    ]);
    const result = run ? await market.tokenScreen(token.mint, run.id) : null;
    return {
      mint: token.mint, symbol: token.symbol, name: token.name, image_url: token.image_url, decimals: token.decimals,
      mint_authority_revoked: token.authority_checked_at === null ? null : token.mint_authority === null,
      freeze_authority_revoked: token.authority_checked_at === null ? null : token.freeze_authority === null,
      pools: pools.map((pool) => ({
        address: pool.address, dex: pool.dex, liquidity_usd: fmtUsd(pool.liquidity_usd),
        volume_24h_usd: fmtUsd(pool.volume_24h_usd), price_usd: fmtPrice(pool.price_usd), created_at: pool.pool_created_at.toISOString(),
      })),
      screen: run && result ? { run_at: run.run_at.toISOString(), ...result } : null,
      candles_day: candles.map((candle) => ({
        ts: candle.ts.toISOString(), open: fmtPrice(candle.open), high: fmtPrice(candle.high),
        low: fmtPrice(candle.low), close: fmtPrice(candle.close), volume_usd: fmtUsd(candle.volume_usd),
      })),
    };
  });

  app.get('/screener', async (request): Promise<{ run_at: Iso | null; rows: ScreenRow[] }> => {
    const { passed } = parseInput(query, request.query);
    const run = await screen.latestRun();
    if (!run) return { run_at: null, rows: [] };
    const rows = await market.screenRows(run.id, passed);
    return {
      run_at: run.run_at.toISOString(),
      rows: rows.map((row) => ({
        mint: row.mint, symbol: row.symbol, image_url: row.image_url, passed: row.passed, reasons: row.reasons,
        liquidity_usd: fmtUsd(row.liquidity_usd), volume_24h_usd: fmtUsd(row.volume_24h_usd),
        price_usd: fmtPrice(row.price_usd),
        pool_age_days: fmtPrice(row.pool_created_at
          ? d(Math.max(0, run.run_at.getTime() - row.pool_created_at.getTime())).div(86_400_000)
          : 0),
      })),
    };
  });
}
