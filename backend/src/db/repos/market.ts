import type { PoolRecord } from '../../data/coingecko/client.js';
import type { MintInfo } from '../../data/solana/rpc.js';
import type { Queryable } from '../pool.js';

export interface RankedPool extends PoolRecord {
  trendingRank: number | null;
}

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

export function trackingCutoff(now: Date, trackDays: number): Date {
  return new Date(now.getTime() - trackDays * dayMs);
}

function poolMetrics(pool: PoolRecord) {
  return {
    address: pool.address,
    token_mint: pool.tokenMint,
    liquidity_usd: pool.liquidityUsd.toString(),
    volume_24h_usd: pool.volume24hUsd?.toString() ?? '0',
    price_usd: pool.priceUsd.toString(),
    price_change_24h_pct: pool.priceChange24hPct?.toString() ?? null,
  };
}

export function createMarketRepo(db: Queryable) {
  return {
    async upsertTokens(pools: readonly PoolRecord[], at: Date): Promise<void> {
      if (!pools.length) return;
      const tokens = new Map(pools.map(({ tokenMint: mint, tokenSymbol: symbol, tokenName: name, tokenImageUrl: image_url }) =>
        [mint, { mint, symbol, name, image_url }]));
      await db.query(`
        INSERT INTO tokens (mint, symbol, name, image_url, first_seen_at, last_seen_at)
        SELECT mint, symbol, name, image_url, $2, $2
        FROM jsonb_to_recordset($1::jsonb) AS token(mint text, symbol text, name text, image_url text)
        ON CONFLICT (mint) DO UPDATE SET
          symbol = EXCLUDED.symbol, name = EXCLUDED.name, last_seen_at = EXCLUDED.last_seen_at,
          image_url = COALESCE(EXCLUDED.image_url, tokens.image_url)
      `, [JSON.stringify([...tokens.values()]), at]);
    },

    async upsertPools(pools: readonly RankedPool[], at: Date): Promise<void> {
      if (!pools.length) return;
      const rows = pools.map((pool) => ({
        ...poolMetrics(pool),
        quote_mint: pool.quoteMint ?? '',
        dex: pool.dex ?? '',
        name: pool.name ?? '',
        pool_created_at: pool.poolCreatedAt,
        trending_rank: pool.trendingRank,
      }));
      await db.query(`
        INSERT INTO pools (address, token_mint, quote_mint, dex, name, liquidity_usd, volume_24h_usd,
          price_usd, price_change_24h_pct, pool_created_at, trending_rank, updated_at)
        SELECT address, token_mint, quote_mint, dex, name, liquidity_usd, volume_24h_usd,
          price_usd, price_change_24h_pct, pool_created_at, trending_rank, $2
        FROM jsonb_to_recordset($1::jsonb) AS pool(address text, token_mint text, quote_mint text, dex text,
          name text, liquidity_usd numeric, volume_24h_usd numeric, price_usd numeric, price_change_24h_pct numeric,
          pool_created_at timestamptz, trending_rank int)
        ON CONFLICT (address) DO UPDATE SET
          token_mint = EXCLUDED.token_mint,
          quote_mint = COALESCE(NULLIF(EXCLUDED.quote_mint, ''), pools.quote_mint),
          dex = COALESCE(NULLIF(EXCLUDED.dex, ''), pools.dex),
          name = COALESCE(NULLIF(EXCLUDED.name, ''), pools.name),
          liquidity_usd = EXCLUDED.liquidity_usd,
          volume_24h_usd = EXCLUDED.volume_24h_usd,
          price_usd = EXCLUDED.price_usd,
          price_change_24h_pct = EXCLUDED.price_change_24h_pct,
          pool_created_at = EXCLUDED.pool_created_at,
          trending_rank = EXCLUDED.trending_rank,
          updated_at = EXCLUDED.updated_at
      `, [JSON.stringify(rows), at]);
    },

    async clearTrendingExcept(addresses: readonly string[]): Promise<void> {
      await db.query(`
        UPDATE pools SET trending_rank = NULL
        WHERE trending_rank IS NOT NULL AND NOT (address = ANY($1::text[]))
      `, [addresses]);
    },

    async trackedTokens(now: Date, trackDays: number) {
      const { rows } = await db.query<{ mint: string; main_pool: string | null }>(`
        SELECT mint, main_pool FROM tokens WHERE last_seen_at >= $1 ORDER BY mint
      `, [trackingCutoff(now, trackDays)]);
      return rows;
    },

    async refreshPools(pools: readonly PoolRecord[], at: Date): Promise<number> {
      if (!pools.length) return 0;
      const rows = new Map(pools.map((pool) => [pool.address, poolMetrics(pool)]));
      const { rowCount } = await db.query(`
        UPDATE pools SET liquidity_usd = fresh.liquidity_usd, volume_24h_usd = fresh.volume_24h_usd,
          price_usd = fresh.price_usd, price_change_24h_pct = fresh.price_change_24h_pct, updated_at = $2
        FROM jsonb_to_recordset($1::jsonb) AS fresh(address text, token_mint text, liquidity_usd numeric,
          volume_24h_usd numeric, price_usd numeric, price_change_24h_pct numeric)
        WHERE pools.address = fresh.address AND pools.token_mint = fresh.token_mint
      `, [JSON.stringify([...rows.values()]), at]);
      return rowCount ?? 0;
    },

    async fillMissingImages(pools: readonly PoolRecord[]): Promise<void> {
      const images = new Map<string, { mint: string; image_url: string }>();
      for (const { tokenMint: mint, tokenImageUrl: image_url } of pools) {
        if (image_url !== null) images.set(mint, { mint, image_url });
      }
      if (!images.size) return;

      await db.query(`
        UPDATE tokens SET image_url = fresh.image_url
        FROM jsonb_to_recordset($1::jsonb) AS fresh(mint text, image_url text)
        WHERE tokens.mint = fresh.mint AND tokens.image_url IS NULL
      `, [JSON.stringify([...images.values()])]);
    },

    async setMainPools(): Promise<void> {
      await db.query(`
        WITH best AS (
          SELECT DISTINCT ON (token_mint) token_mint, address
          FROM pools ORDER BY token_mint, liquidity_usd DESC, address
        ), main AS (
          SELECT tokens.mint, best.address FROM tokens LEFT JOIN best ON best.token_mint = tokens.mint
        )
        UPDATE tokens SET main_pool = main.address FROM main
        WHERE tokens.mint = main.mint AND tokens.main_pool IS DISTINCT FROM main.address
      `);
    },

    async tokensNeedingAuthority(now: Date, trackDays: number, recheckHours: number): Promise<string[]> {
      const staleBefore = new Date(now.getTime() - recheckHours * hourMs);
      const { rows } = await db.query<{ mint: string }>(`
        SELECT mint FROM tokens
        WHERE last_seen_at >= $1 AND (authority_checked_at IS NULL OR authority_checked_at < $2)
        ORDER BY mint
      `, [trackingCutoff(now, trackDays), staleBefore]);
      return rows.map(({ mint }) => mint);
    },

    async setAuthority(mint: string, info: MintInfo, at: Date): Promise<void> {
      await db.query(`
        UPDATE tokens SET decimals = $2, mint_authority = $3, freeze_authority = $4, authority_checked_at = $5
        WHERE mint = $1 AND (authority_checked_at IS NULL OR authority_checked_at <= $5)
      `, [mint, info.decimals, info.mintAuthority, info.freezeAuthority, at]);
    },

    async countTokens(): Promise<number> {
      const { rows: [row] } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM tokens');
      return row!.count;
    },
  };
}
