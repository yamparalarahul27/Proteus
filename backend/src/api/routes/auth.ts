import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { consumeNonce, createNonce, verifyNonce } from '../../auth/nonce.js';
import { createSession } from '../../auth/session.js';
import { withTransaction } from '../../db/pool.js';
import { AuthError } from '../../lib/errors.js';
import type { ReadDeps } from '../readers.js';

export function registerAuthRoutes(app: FastifyInstance, { db, clock }: ReadDeps & { db: Pool }) {
  app.get<{ Querystring: { wallet?: unknown } }>('/auth/nonce', ({ query }, reply) => {
    reply.header('Cache-Control', 'no-store');
    return createNonce(db, clock, query.wallet);
  });

  app.post('/auth/verify', async ({ body }, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (typeof body !== 'object' || body === null) throw new AuthError();
    const proof = await verifyNonce(db, clock, body);
    return withTransaction(db, async (tx) => {
      const now = clock.now();
      await consumeNonce(tx, now, proof);
      return createSession(tx, now, proof.wallet);
    });
  });
}
