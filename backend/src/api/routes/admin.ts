import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { lockKillSwitch, setSetting } from '../../config/settings.js';
import { withTransaction } from '../../db/pool.js';
import { createPositionsRepo } from '../../db/repos/positions.js';
import { append } from '../../journal/journal.js';
import { AuthError, NotFoundError } from '../../lib/errors.js';
import { appendExitTriggered } from '../../positions/events.js';
import type { ReadDeps } from '../readers.js';
import { ApiRequestError } from '../errors.js';

const killSwitchBody = z.strictObject({ on: z.boolean() });
const bookBody = z.strictObject({
  enabled: z.boolean().optional(),
  live_mode: z.enum(['off', 'alert', 'auto']).optional(),
});

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function body<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiRequestError('BAD_REQUEST', 'Invalid admin request');
  return parsed.data;
}

export function registerAdminRoutes(
  app: FastifyInstance, { db, clock }: ReadDeps & { db: Pool }, token: string | undefined,
  notifyKillSwitch?: (on: boolean) => void,
) {
  const expected = token ? digest(token) : null;
  const onRequest = async (request: FastifyRequest) => {
    const credential = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!expected || !credential || !timingSafeEqual(digest(credential), expected)) throw new AuthError('Authentication failed');
  };

  app.post('/admin/kill-switch', { onRequest }, async (request) => {
    const { on } = body(killSwitchBody, request.body);
    const changed = await withTransaction(db, async (tx) => {
      const at = clock.now();
      const previous = await lockKillSwitch(tx, 'update');
      await setSetting(tx, 'kill_switch', on, at);
      await append(tx, { at, kind: 'KILL_SWITCH', payload: { on, by: 'admin' } });
      if (on) {
        await tx.query(`
          UPDATE signals SET kill_requested = true
          WHERE mode = 'auto' AND side = 'buy' AND status = 'submitted' AND NOT kill_requested
        `);
        const closing = await createPositionsRepo(tx).killOpenAutoPositions();
        for (const position of closing) await appendExitTriggered(tx, { append }, position, at);
      }
      return previous !== on;
    });
    if (changed) notifyKillSwitch?.(on);
    return { on };
  });

  app.post<{ Params: { id: string } }>('/admin/books/:id', { onRequest }, async (request) => {
    const { enabled, live_mode } = body(bookBody, request.body);
    return withTransaction(db, async (tx) => {
      const { rows: [book] } = await tx.query<{ id: string; enabled: boolean; live_mode: 'off' | 'alert' | 'auto' }>(`
        UPDATE books SET enabled = COALESCE($2, enabled), live_mode = COALESCE($3, live_mode)
        WHERE id = $1 RETURNING id, enabled, live_mode
      `, [request.params.id, enabled ?? null, live_mode ?? null]);
      if (!book) throw new NotFoundError('Book not found');
      await append(tx, { at: clock.now(), kind: 'BOOK_UPDATED', book_id: book.id,
        payload: { enabled: book.enabled, live_mode: book.live_mode, by: 'admin' } });
      return book;
    });
  });
}
