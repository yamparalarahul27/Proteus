import type { Queryable } from '../pool.js';

interface MarketFields {
  liquidity_usd: string;
  volume_24h_usd: string;
  price_usd: string;
}

interface ScreenMarket extends MarketFields {
  mint: string;
  symbol: string;
  image_url: string | null;
  passed: boolean;
  reasons: string[];
  pool_created_at: Date | null;
}

interface TokenRow {
  mint: string;
  symbol: string;
  name: string;
  image_url: string | null;
  decimals: number | null;
  mint_authority: string | null;
  freeze_authority: string | null;
  authority_checked_at: Date | null;
  main_pool: string | null;
}

interface DayCandleRow {
  ts: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume_usd: string;
}

export function createMarketReads(db: Queryable) {
  return {
    async token(mint: string) {
      const { rows: [row] } = await db.query<TokenRow>(`
        SELECT mint, symbol, name, image_url, decimals, mint_authority, freeze_authority, authority_checked_at, main_pool
        FROM tokens WHERE mint = $1
      `, [mint]);
      return row ?? null;
    },

    async pools(mint: string) {
      const { rows } = await db.query<MarketFields & { address: string; dex: string; pool_created_at: Date }>(`
        SELECT address, dex, liquidity_usd, volume_24h_usd, price_usd, pool_created_at
        FROM pools WHERE token_mint = $1 ORDER BY liquidity_usd DESC, address
      `, [mint]);
      return rows;
    },

    async dayCandles(mainPool: string | null, before: Date) {
      if (mainPool === null) return [];
      const { rows } = await db.query<DayCandleRow>(`
        SELECT ts, open, high, low, close, volume_usd FROM candles
        WHERE pool_address = $1 AND timeframe = 'day' AND ts < $2 ORDER BY ts
      `, [mainPool, before]);
      return rows;
    },

    async tokenScreen(mint: string, runId: string) {
      const { rows: [row] } = await db.query<{ passed: boolean; reasons: string[] }>(`
        SELECT passed, reasons FROM screen_results WHERE token_mint = $1 AND run_id = $2
      `, [mint, runId]);
      return row ?? null;
    },

    async screenRows(runId: string, passed: boolean | undefined) {
      const { rows } = await db.query<ScreenMarket>(`
        SELECT t.mint, t.symbol, t.image_url, r.passed, r.reasons, p.pool_created_at,
          COALESCE(p.liquidity_usd, 0) AS liquidity_usd, COALESCE(p.volume_24h_usd, 0) AS volume_24h_usd,
          COALESCE(p.price_usd, 0) AS price_usd
        FROM screen_results r JOIN tokens t ON t.mint = r.token_mint
        LEFT JOIN pools p ON p.address = t.main_pool AND p.token_mint = t.mint
        WHERE r.run_id = $1 AND ($2::boolean IS NULL OR r.passed = $2)
        ORDER BY r.passed DESC, COALESCE(p.liquidity_usd, 0) DESC, t.mint
      `, [runId, passed ?? null]);
      return rows;
    },
  };
}
