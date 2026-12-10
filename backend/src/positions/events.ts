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
  type: PositionEvent['type'], at: Date, data: PositionRow,
): Promise<void> {
  const event = { type, at: at.toISOString(), data };
  // Delivery happens after commit. A sink failure must not fail a committed fill or block the other sink.
  await Promise.allSettled([
    (async () => {
      const token = await createPositionReads(db).token(data.token_mint);
      if (token) await broadcast({ ...event, data: serializePosition({ ...data, token }) });
    })(),
    Promise.resolve().then(() => type !== 'position.updated' && notify?.(event)),
  ]);
}
