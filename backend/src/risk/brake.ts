import type { Decimal } from 'decimal.js';
import type { PoolClient } from 'pg';
import type { Queryable } from '../db/pool.js';
import type { append } from '../journal/journal.js';
import { d } from '../lib/money.js';
import type { EntryMode } from './limits.js';

// The UTC date windows below start at midnight.
export const brakeResetTime = '00:00 UTC';

export interface PositionScope {
  bookId: string;
  mode: EntryMode;
  wallet: string | null;
}

export async function realizedToday(db: Queryable, { bookId, mode, wallet, now }: PositionScope & { now: Date }): Promise<Decimal> {
  const day = now.toISOString().slice(0, 10);
  const { rows: [row] } = await db.query<{ realized_pnl_usd: string }>(`
    SELECT COALESCE(SUM(pnl_usd), 0) AS realized_pnl_usd FROM positions
    WHERE book_id = $1 AND mode = $2 AND ($2 <> 'alert' OR wallet IS NOT DISTINCT FROM $3)
      AND status = 'closed'
      AND closed_at >= ($4::date::timestamp AT TIME ZONE 'UTC')
      AND closed_at < (($4::date + 1)::timestamp AT TIME ZONE 'UTC')
  `, [bookId, mode, wallet, day]);
  if (!row) throw new Error('Could not read realized PnL');
  return d(row.realized_pnl_usd);
}

export function brakeTripped(realizedPnlUsd: Decimal, dailyLossLimitUsd: Decimal): boolean {
  return realizedPnlUsd.lte(dailyLossLimitUsd.negated());
}

export async function appendBrakeTrip(
  tx: PoolClient, appendJournal: typeof append,
  { bookId, mode, wallet, now, pnl, limit }: PositionScope & { now: Date; pnl: Decimal; limit: Decimal },
): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  // Serialize the existence check and append for this scope and day.
  const lockKey = `long-tail-lab:loss-brake:${JSON.stringify([day, bookId, mode, wallet])}`;
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
  const { rows: [row] } = await tx.query<{ tripped: boolean }>(`
    SELECT EXISTS (
      SELECT 1 FROM journal WHERE kind = 'LOSS_BRAKE_TRIPPED' AND book_id = $2
        AND payload->>'mode' = $3 AND (payload->>'wallet') IS NOT DISTINCT FROM $4
        AND at >= ($1::date::timestamp AT TIME ZONE 'UTC')
        AND at < (($1::date + 1)::timestamp AT TIME ZONE 'UTC')
    ) AS tripped
  `, [day, bookId, mode, wallet]);
  if (!row) throw new Error('Could not read daily loss brake journal');
  if (row.tripped) return false;

  await appendJournal(tx, {
    at: now, kind: 'LOSS_BRAKE_TRIPPED', book_id: bookId,
    ...(mode === 'alert' ? { private_wallet: wallet } : {}),
    payload: { day, mode, wallet, realized_pnl_usd: pnl.toFixed(), limit_usd: limit.toFixed() },
  });
  return true;
}
