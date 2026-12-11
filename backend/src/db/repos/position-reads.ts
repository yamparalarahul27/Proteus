import type { Mode } from '../../contract/api.js';
import { publicJournalRows, type JournalRow } from '../../journal/journal.js';
import type { Queryable } from '../pool.js';
import type { PositionRow } from './positions.js';

export interface PositionToken {
  mint: string;
  symbol: string;
  name: string;
  image_url: string | null;
  decimals: number | null;
}

export interface PositionWithToken extends PositionRow {
  token: PositionToken;
}

interface FillRow {
  side: 'buy' | 'sell';
  usd_value: string;
  price_impact_pct: string;
  fee_usd: string;
  tx_signature: string | null;
  at: Date;
}

interface PositionQuery {
  mode: Mode;
  status: 'open' | 'closed' | 'all';
  book?: string;
  wallet?: string;
  limit: number;
  offset: number;
}

const joined = `SELECT p.*, jsonb_build_object('mint', t.mint, 'symbol', t.symbol,
  'name', t.name, 'image_url', t.image_url, 'decimals', t.decimals) AS token
  FROM positions p JOIN tokens t ON t.mint = p.token_mint`;
const recentFirst = 'COALESCE(closed_at, opened_at) DESC, id DESC';

export function createPositionReads(db: Queryable) {
  return {
    async list({ mode, status, book, wallet, limit, offset }: PositionQuery) {
      const { rows } = await db.query<(PositionWithToken | { id: null }) & { total: number }>(`
        WITH matching AS NOT MATERIALIZED (
          ${joined}
          WHERE p.mode = $1 AND ($2::text IS NULL OR p.book_id = $2)
            AND ($1 <> 'alert' OR p.wallet = $6)
            AND ($3 = 'all' OR p.status = $3 OR ($3 = 'open' AND p.status = 'closing'))
        )
        SELECT page.*, count.total FROM (SELECT count(*)::int AS total FROM matching) count
        LEFT JOIN LATERAL (SELECT * FROM matching ORDER BY ${recentFirst} LIMIT $4 OFFSET $5) page ON true
        ORDER BY ${recentFirst}
      `, [mode, book ?? null, status, limit, offset, wallet ?? null]);
      return { items: rows.filter((row) => row.id !== null), total: rows[0]?.total ?? 0 };
    },

    async byId(id: string) {
      const { rows: [row] } = await db.query<PositionWithToken>(`${joined} WHERE p.id = $1`, [id]);
      return row ?? null;
    },

    async byBook(book?: string) {
      const { rows } = await db.query<PositionWithToken>(
        `${joined} WHERE p.mode = 'paper' AND ($1::text IS NULL OR p.book_id = $1) ORDER BY p.id`,
        [book ?? null],
      );
      return rows;
    },

    async fills(id: string) {
      const { rows } = await db.query<FillRow>(`
        SELECT side, usd_value, price_impact_pct, fee_usd, tx_signature, at FROM fills
        WHERE position_id = $1 ORDER BY at, id
      `, [id]);
      return rows;
    },

    async events(id: string) {
      const { rows } = await db.query<JournalRow>('SELECT * FROM journal WHERE position_id = $1 ORDER BY seq', [id]);
      return rows;
    },

    /** The position's journal rows that the public journal and proofs also show. */
    async publicEvents(id: string) {
      const { rows } = await db.query<JournalRow>(
        `SELECT * FROM journal WHERE position_id = $1 AND ${publicJournalRows} ORDER BY seq`, [id],
      );
      return rows;
    },

    async token(mint: string) {
      const { rows: [row] } = await db.query<PositionToken>('SELECT mint, symbol, name, image_url, decimals FROM tokens WHERE mint = $1', [mint]);
      return row ?? null;
    },

    async tokenWithBook(mint: string, bookId: string) {
      const { rows: [row] } = await db.query<PositionToken & { book_name: string }>(`
        SELECT t.mint, t.symbol, t.name, t.image_url, t.decimals, b.name AS book_name
        FROM tokens t JOIN books b ON b.id = $2 WHERE t.mint = $1
      `, [mint, bookId]);
      return row ?? null;
    },
  };
}
