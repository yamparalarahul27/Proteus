import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireWallet } from '../../auth/index.js';
import { getSettings } from '../../config/settings.js';
import { exitsRequestSchema, signalSchema } from '../../contract/schemas.js';
import { createPositionReads } from '../../db/repos/position-reads.js';
import { listSignals } from '../../db/repos/signals.js';
import type { createAlertExecution } from '../../execution/alert.js';
import type { createSignalService } from '../../execution/signals.js';
import { NotFoundError } from '../../lib/errors.js';
import type { createUserExits } from '../../positions/user-exits.js';
import { serializePosition } from '../../positions/view.js';
import type { ReadDeps } from '../readers.js';
import { pagination, parseInput } from './query.js';

const signalQuery = z.strictObject({ status: signalSchema.shape.status.optional() });
const positionQuery = z.strictObject({ status: z.enum(['open', 'closed', 'all']).default('open'), ...pagination });
const subscription = z.strictObject({ book_id: z.string().min(1).max(128) });

export interface WalletActions {
  alert: ReturnType<typeof createAlertExecution>;
  signals: ReturnType<typeof createSignalService>;
  exits: ReturnType<typeof createUserExits>;
}

export function registerWalletRoutes(app: FastifyInstance, { db, clock }: ReadDeps, actions?: WalletActions) {
  const options = { preHandler: requireWallet(db, clock) };
  const positions = createPositionReads(db);

  async function subscriptions(wallet: string) {
    const { rows } = await db.query<{ book_id: string }>(
      'SELECT book_id FROM subscriptions WHERE wallet = $1 ORDER BY book_id', [wallet],
    );
    return { book_ids: rows.map(({ book_id }) => book_id) };
  }

  app.get('/subscriptions', options, ({ wallet }) => subscriptions(wallet));
  app.post('/subscriptions', options, async ({ wallet, body }) => {
    const { book_id } = parseInput(subscription, body);
    const { rows: [row] } = await db.query<{ found: boolean }>(`
      WITH target AS (SELECT id FROM books WHERE id = $2), inserted AS (
        INSERT INTO subscriptions (wallet, book_id, created_at)
        SELECT $1, id, $3 FROM target ON CONFLICT DO NOTHING
      ) SELECT EXISTS (SELECT 1 FROM target) AS found
    `, [wallet, book_id, clock.now()]);
    if (!row?.found) throw new NotFoundError('Book not found');
    return subscriptions(wallet);
  });
  app.delete<{ Params: { book_id: string } }>('/subscriptions/:book_id', options, async ({ wallet, params }) => {
    await db.query('DELETE FROM subscriptions WHERE wallet = $1 AND book_id = $2', [wallet, params.book_id]);
    return subscriptions(wallet);
  });

  app.get('/signals', options, ({ wallet, query }) => listSignals(db, wallet, parseInput(signalQuery, query).status));
  app.get('/me/positions', options, async ({ wallet, query }) => {
    const filters = parseInput(positionQuery, query);
    const { items, total } = await positions.list({ ...filters, mode: 'alert', wallet });
    return { items: items.map(serializePosition), total, limit: filters.limit, offset: filters.offset };
  });

  if (!actions) return;
  // B21: the wallet moves its own open alert position's stop and trail start.
  app.post<{ Params: { id: string } }>('/me/positions/:id/exits', options, async ({ params, wallet, body }) => {
    const request = parseInput(exitsRequestSchema, body);
    await actions.exits.move(params.id, wallet, request, await getSettings(db));
    const row = await positions.byId(params.id);
    if (!row) throw new NotFoundError('Position not found');
    return serializePosition(row);
  });
  app.post<{ Params: { id: string } }>('/signals/:id/prepare', options, ({ params, wallet }) =>
    actions.alert.prepare(params.id, wallet));
  app.post<{ Params: { id: string } }>('/signals/:id/submit', options, async ({ params, wallet, body }, reply) => {
    // Ownership is checked before any signed transaction is decoded.
    const result = await actions.alert.submit(params.id, wallet, body);
    return reply.code('position' in result ? 200 : 202).send(result);
  });
  app.post<{ Params: { id: string } }>('/signals/:id/skip', options, ({ params, wallet }) =>
    actions.signals.skip(params.id, wallet));
}
