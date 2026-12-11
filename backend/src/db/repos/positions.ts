import type { Decimal } from 'decimal.js';
import { d } from '../../lib/money.js';
import type { ExitReason } from '../../positions/stops.js';
import type { EntryMode } from '../../risk/limits.js';
import type { Queryable } from '../pool.js';

export interface PositionRow {
  id: string;
  book_id: string;
  mode: EntryMode;
  wallet: string | null;
  token_mint: string;
  status: 'open' | 'closing' | 'closed';
  qty_raw: string;
  entry_cost_usd: string;
  entry_price: string;
  stop_price: string;
  trail_trigger_pct: string;
  trail_pct: string;
  trail_armed: boolean;
  trail_price: string | null;
  high_price: string;
  last_price: string;
  last_price_at: Date;
  opened_at: Date;
  closes_by: Date;
  exit_reason: ExitReason | null;
  exit_proceeds_usd: string | null;
  exit_price: string | null;
  closed_at: Date | null;
  pnl_usd: string | null;
}

type NewPosition = Pick<PositionRow, 'id' | 'book_id' | 'mode' | 'wallet' | 'token_mint' | 'qty_raw'
  | 'entry_cost_usd' | 'entry_price' | 'stop_price' | 'trail_trigger_pct' | 'trail_pct' | 'opened_at' | 'closes_by'>;
type Marks = Pick<PositionRow, 'high_price' | 'last_price' | 'last_price_at' | 'trail_armed' | 'trail_price'>;
type CloseFields = { [K in 'exit_proceeds_usd' | 'exit_price' | 'closed_at' | 'pnl_usd']: NonNullable<PositionRow[K]> };
type ActiveStatus = 'open' | 'closing';

interface NewFill {
  position_id: string;
  side: 'buy' | 'sell';
  in_mint: string;
  out_mint: string;
  in_amount_raw: string;
  out_amount_raw: string;
  usd_value: string;
  price_impact_pct: string;
  fee_usd: string;
  tx_signature: string | null;
  at: Date;
}

export function createPositionsRepo(db: Queryable) {
  async function openExposure(bookId: string, mode: EntryMode, wallet: string | null, tokenMint: string | null = null) {
    const { rows: [row] } = await db.query<{ open_count: number; holding: boolean; open_cost_usd: string }>(`
      SELECT COUNT(*)::int AS open_count, COALESCE(BOOL_OR(token_mint = $4), false) AS holding,
        COALESCE(SUM(entry_cost_usd), 0) AS open_cost_usd
      FROM (
        SELECT token_mint, entry_cost_usd FROM positions
        WHERE book_id = $1 AND mode = $2 AND ($2 <> 'alert' OR wallet IS NOT DISTINCT FROM $3)
          AND status <> 'closed'
        UNION ALL
        SELECT token_mint, notional_usd + prepared_fee_usd FROM signals
        WHERE $2 = 'auto' AND mode = 'auto' AND book_id = $1 AND side = 'buy' AND status = 'submitted'
      ) AS exposure
    `, [bookId, mode, wallet, tokenMint]);
    if (!row) throw new Error('Could not read open exposure');
    return row;
  }

  return {
    async insertPosition(position: NewPosition): Promise<PositionRow> {
      const { rows: [row] } = await db.query<PositionRow>(`
        INSERT INTO positions (id, book_id, mode, wallet, token_mint, status, qty_raw, entry_cost_usd, entry_price,
          stop_price, trail_trigger_pct, trail_pct, high_price, last_price, last_price_at, opened_at, closes_by)
        VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10, $11, $8, $8, $12, $12, $13)
        RETURNING *
      `, [position.id, position.book_id, position.mode, position.wallet, position.token_mint, position.qty_raw,
        position.entry_cost_usd, position.entry_price, position.stop_price, position.trail_trigger_pct,
        position.trail_pct, position.opened_at, position.closes_by]);
      if (!row) throw new Error('Position insert returned no row');
      return row;
    },

    async insertFill(fill: NewFill): Promise<void> {
      await db.query(`
        INSERT INTO fills (position_id, side, in_mint, out_mint, in_amount_raw, out_amount_raw, usd_value,
          price_impact_pct, fee_usd, tx_signature, at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `, [fill.position_id, fill.side, fill.in_mint, fill.out_mint, fill.in_amount_raw, fill.out_amount_raw, fill.usd_value,
        fill.price_impact_pct, fill.fee_usd, fill.tx_signature, fill.at]);
    },

    async openAndClosing(): Promise<(PositionRow & { decimals: number | null })[]> {
      const { rows } = await db.query<PositionRow & { decimals: number | null }>(`
        SELECT p.*, t.decimals FROM positions p JOIN tokens t ON t.mint = p.token_mint
        WHERE p.status <> 'closed' ORDER BY p.id
      `);
      return rows;
    },

    async lockActive(id: string, status: ActiveStatus): Promise<PositionRow | null> {
      const { rows: [row] } = await db.query<PositionRow>(
        'SELECT * FROM positions WHERE id = $1 AND status = $2 FOR UPDATE', [id, status],
      );
      return row ?? null;
    },

    async setClosing(id: string, reason: ExitReason, price: Decimal.Value): Promise<PositionRow | null> {
      const { rows: [row] } = await db.query<PositionRow>(`
        UPDATE positions SET status = 'closing', exit_reason = $2, last_price = $3
        WHERE id = $1 AND status = 'open' RETURNING *
      `, [id, reason, d(price).toFixed()]);
      return row ?? null;
    },

    async killOpenAutoPositions(): Promise<PositionRow[]> {
      const { rows } = await db.query<PositionRow>(`
        UPDATE positions SET status = 'closing', exit_reason = 'KILL'
        WHERE mode = 'auto' AND status = 'open' RETURNING *
      `);
      return rows;
    },

    async closePosition(id: string, fields: CloseFields): Promise<PositionRow | null> {
      const { rows: [row] } = await db.query<PositionRow>(`
        UPDATE positions SET status = 'closed', exit_proceeds_usd = $2, exit_price = $3, closed_at = $4, pnl_usd = $5
        WHERE id = $1 AND status = 'closing' RETURNING *
      `, [id, fields.exit_proceeds_usd, fields.exit_price, fields.closed_at, fields.pnl_usd]);
      return row ?? null;
    },

    async updateMarks(id: string, fields: Marks): Promise<PositionRow | null> {
      const { rows: [row] } = await db.query<PositionRow>(`
        UPDATE positions SET high_price = $2, last_price = $3, last_price_at = $4, trail_armed = $5, trail_price = $6
        WHERE id = $1 AND status = 'open' AND last_price_at <= $4 RETURNING *
      `, [id, fields.high_price, fields.last_price, fields.last_price_at, fields.trail_armed, fields.trail_price]);
      return row ?? null;
    },

    openExposure,

    async openCost(bookId: string, mode: EntryMode, wallet: string | null): Promise<Decimal> {
      return d((await openExposure(bookId, mode, wallet)).open_cost_usd);
    },

    async openCount(bookId: string, mode: EntryMode, wallet: string | null): Promise<number> {
      return (await openExposure(bookId, mode, wallet)).open_count;
    },

    async holding(bookId: string, mode: EntryMode, wallet: string | null, tokenMint: string): Promise<boolean> {
      return (await openExposure(bookId, mode, wallet, tokenMint)).holding;
    },
  };
}
