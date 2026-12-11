import type { EntryParams } from '../../books/recipes/index.js';
import type { Signal, SignalStatus } from '../../contract/api.js';
import { fmtUsd } from '../../lib/money.js';
import type { Queryable } from '../pool.js';

export interface SignalRow extends Omit<Signal, 'token' | 'created_at' | 'expires_at'> {
  mode: 'alert' | 'auto';
  token_mint: string;
  symbol: string;
  name: string;
  image_url: string | null;
  decimals: number | null;
  created_at: Date;
  expires_at: Date;
  updated_at: Date;
  request_id: string | null;
  quote_in_raw: string | null;
  quote_out_raw: string | null;
  quote_impact_pct: string | null;
  tx_signature: string | null;
  entry_params: EntryParams | null;
  prepared_message_hash: string | null;
  prepared_decimals: number | null;
  prepared_fee_usd: string | null;
  recent_blockhash: string | null;
  kill_requested: boolean;
}

const joined = 'SELECT s.*, t.symbol, t.name, t.image_url, t.decimals FROM signals s JOIN tokens t ON t.mint = s.token_mint';

export async function readSignal(db: Queryable, id: string, lock = false) {
  const { rows: [row] } = await db.query<SignalRow>(
    `${joined} WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`, [id],
  );
  return row ?? null;
}

export async function listSignals(db: Queryable, wallet: string, status?: SignalStatus) {
  const { rows } = await db.query<SignalRow>(`
    ${joined} WHERE s.mode = 'alert' AND s.wallet = $1 AND ($2::text IS NULL OR s.status = $2) ORDER BY s.created_at DESC, s.id DESC
  `, [wallet, status ?? null]);
  return rows.map(serializeSignal);
}

export async function hasSubmittedAutoSell(db: Queryable, positionId: string) {
  const { rowCount } = await db.query(`
    SELECT 1 FROM signals WHERE mode = 'auto' AND side = 'sell' AND status = 'submitted' AND position_id = $1
  `, [positionId]);
  return Boolean(rowCount);
}

export async function submittedSignals(db: Queryable) {
  const { rows } = await db.query<SignalRow>(`${joined} WHERE s.status = 'submitted' ORDER BY s.updated_at, s.id`);
  return rows;
}

export function serializeSignal(row: SignalRow): Signal {
  return {
    id: row.id, book_id: row.book_id, wallet: row.wallet, side: row.side,
    token: { mint: row.token_mint, symbol: row.symbol, image_url: row.image_url }, position_id: row.position_id,
    notional_usd: row.notional_usd === null ? null : fmtUsd(row.notional_usd), reason: row.reason,
    status: row.status, reject_reason: row.reject_reason,
    created_at: row.created_at.toISOString(), expires_at: row.expires_at.toISOString(),
  };
}
