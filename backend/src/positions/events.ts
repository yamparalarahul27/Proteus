import { broadcast as broadcastWs } from '../api/ws.js';
import type { Position, WsEvent } from '../contract/api.js';
import type { PoolClient } from 'pg';
import type { Queryable } from '../db/pool.js';
import { createPositionReads } from '../db/repos/position-reads.js';
import type { PositionRow } from '../db/repos/positions.js';
import type { append } from '../journal/journal.js';
import { serializePosition } from './view.js';

type PositionWsEvent = Extract<WsEvent, { data: Position }>;
interface PositionEvent {
  type: PositionWsEvent['type'];
  at: string;
  data: PositionRow;
  book: string;
  symbol: string;
  impactPct?: string;
}

export interface PositionEvents {
  broadcast?(event: PositionWsEvent): void | Promise<void>;
  notify?(event: PositionEvent): void | Promise<void>;
}

export function appendExitTriggered(tx: PoolClient, journal: { append: typeof append }, position: PositionRow, at: Date) {
  return journal.append(tx, {
    at, kind: 'EXIT_TRIGGERED', book_id: position.book_id, position_id: position.id,
    ...(position.mode === 'alert' ? { private_wallet: position.wallet } : {}),
    payload: { reason: position.exit_reason, price: position.last_price,
      ...(position.mode === 'auto' ? { mode: position.mode } : {}) },
  });
}

export async function publishPosition(
  { db, broadcast = broadcastWs, notify }: PositionEvents & { db: Queryable },
  type: PositionEvent['type'], at: Date, data: PositionRow, impactPct?: string,
): Promise<void> {
  const event = { type, at: at.toISOString(), data };
  const reads = createPositionReads(db);
  const publicNotice = notify && type !== 'position.updated' && data.mode !== 'alert';
  // Share the token read with the existing WebSocket publication and keep both sinks best effort.
  try {
    if (publicNotice) {
      const token = await reads.tokenWithBook(data.token_mint, data.book_id);
      if (!token) return;
      await Promise.allSettled([
        Promise.resolve().then(() => notify({ ...event, book: token.book_name, symbol: token.symbol, impactPct })),
        Promise.resolve().then(() => broadcast({ ...event, data: serializePosition({ ...data, token }) })),
      ]);
    } else {
      const token = await reads.token(data.token_mint);
      if (token) await broadcast({ ...event, data: serializePosition({ ...data, token }) });
    }
  } catch { /* A publication failure does not change the committed position. */ }
}
