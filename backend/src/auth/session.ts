import { createHash, randomBytes } from 'node:crypto';
import type { preHandlerAsyncHookHandler } from 'fastify';
import type { Queryable } from '../db/pool.js';
import type { Clock } from '../lib/clock.js';
import { AuthError } from '../lib/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    wallet: string;
  }
}

const sessionTtlMs = 24 * 60 * 60_000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Queryable, now: Date, wallet: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(now.getTime() + sessionTtlMs);
  await db.query('DELETE FROM sessions WHERE expires_at <= $1', [now]);
  await db.query('INSERT INTO sessions (token_hash, wallet, created_at, expires_at) VALUES ($1, $2, $3, $4)',
    [hash(token), wallet, now, expires]);
  return { token, expires_at: expires.toISOString() };
}

export async function resolveSession(db: Queryable, clock: Clock, token: unknown) {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return null;
  const { rows: [session] } = await db.query<{ wallet: string; expires_at: Date }>(
    'SELECT wallet, expires_at FROM sessions WHERE token_hash = $1 AND expires_at > $2', [hash(token), clock.now()],
  );
  return session ?? null;
}

export function requireWallet(db: Queryable, clock: Clock): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const token = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    const session = await resolveSession(db, clock, token);
    if (!session) throw new AuthError();
    request.wallet = session.wallet;
  };
}
