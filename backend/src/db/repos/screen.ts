import { d } from '../../lib/money.js';
import type { ReasonCode } from '../../screen/screen.js';
import type { Queryable } from '../pool.js';
import { trackingCutoff } from './market.js';

interface ScreenRun {
  id: string;
  run_at: Date;
}

interface ScreenResult {
  run_id: string;
  token_mint: string;
  passed: boolean;
  reasons: ReasonCode[];
}

interface TokenRow {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  mint_authority: string | null;
  freeze_authority: string | null;
  authority_checked_at: Date | null;
  first_seen_at: Date;
  last_seen_at: Date;
  main_pool: string | null;
}

interface PoolColumns {
  pool_address: string;
  pool_name: string;
  token_mint: string;
  quote_mint: string;
  dex: string;
  liquidity_usd: string;
  volume_24h_usd: string;
  price_usd: string;
  price_change_24h_pct: string | null;
  pool_created_at: Date;
  trending_rank: number | null;
  updated_at: Date;
}

const marketColumns = `t.*, p.address AS pool_address, p.name AS pool_name, p.token_mint, p.quote_mint, p.dex,
  p.liquidity_usd, p.volume_24h_usd, p.price_usd, p.price_change_24h_pct, p.pool_created_at, p.trending_rank, p.updated_at`;
const mainPoolMatch = 'p.address = t.main_pool AND p.token_mint = t.mint';

function readToken({
  mint, symbol, name, decimals, mint_authority, freeze_authority, authority_checked_at, first_seen_at, last_seen_at, main_pool,
}: TokenRow): TokenRow {
  return {
    mint, symbol, name, decimals, mint_authority, freeze_authority, authority_checked_at, first_seen_at, last_seen_at, main_pool,
  };
}

function readPool(pool: PoolColumns) {
  return {
    address: pool.pool_address,
    name: pool.pool_name,
    token_mint: pool.token_mint,
    quote_mint: pool.quote_mint,
    dex: pool.dex,
    liquidity_usd: d(pool.liquidity_usd),
    volume_24h_usd: d(pool.volume_24h_usd),
    price_usd: d(pool.price_usd),
    price_change_24h_pct: pool.price_change_24h_pct === null ? null : d(pool.price_change_24h_pct),
    pool_created_at: pool.pool_created_at,
    trending_rank: pool.trending_rank,
    updated_at: pool.updated_at,
  };
}

export type MainPool = ReturnType<typeof readPool>;

export function createScreenRepo(db: Queryable) {
  return {
    async createRun(at: Date): Promise<ScreenRun> {
      const { rows: [run] } = await db.query<ScreenRun>(`
        INSERT INTO screen_runs (run_at) VALUES ($1) RETURNING id, run_at
      `, [at]);
      if (!run) throw new Error('Screen run insert returned no row');
      return run;
    },

    async trackedTokens(now: Date, trackDays: number) {
      const { rows } = await db.query<TokenRow & (PoolColumns | { pool_address: null })>(`
        SELECT ${marketColumns} FROM tokens t LEFT JOIN pools p ON ${mainPoolMatch}
        WHERE t.last_seen_at >= $1 ORDER BY t.mint
      `, [trackingCutoff(now, trackDays)]);
      return rows.map((row) => ({ token: readToken(row), mainPool: row.pool_address === null ? null : readPool(row) }));
    },

    async insertResults(runId: string, results: readonly Omit<ScreenResult, 'run_id'>[]): Promise<void> {
      if (!results.length) return;
      await db.query(`
        INSERT INTO screen_results (run_id, token_mint, passed, reasons)
        SELECT $1, token_mint, passed, reasons
        FROM jsonb_to_recordset($2::jsonb) AS result(token_mint text, passed boolean, reasons text[])
      `, [runId, JSON.stringify(results)]);
    },

    async latestRun(): Promise<ScreenRun | null> {
      const { rows: [run] } = await db.query<ScreenRun>(`
        SELECT id, run_at FROM screen_runs ORDER BY run_at DESC, id DESC LIMIT 1
      `);
      return run ?? null;
    },

    async passedTokens(runId: string) {
      const { rows } = await db.query<TokenRow & PoolColumns>(`
        SELECT ${marketColumns} FROM screen_results r
        JOIN tokens t ON t.mint = r.token_mint JOIN pools p ON ${mainPoolMatch}
        WHERE r.run_id = $1 AND r.passed ORDER BY t.mint
      `, [runId]);
      return rows.map((row) => ({ token: readToken(row), mainPool: readPool(row) }));
    },

    async resultsForRun(runId: string): Promise<ScreenResult[]> {
      const { rows } = await db.query<ScreenResult>(`
        SELECT run_id, token_mint, passed, reasons FROM screen_results WHERE run_id = $1 ORDER BY token_mint
      `, [runId]);
      return rows;
    },
  };
}
