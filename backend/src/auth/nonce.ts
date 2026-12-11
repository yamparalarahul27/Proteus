import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { withTransaction, type Queryable } from '../db/pool.js';
import type { Clock } from '../lib/clock.js';
import { AuthError } from '../lib/errors.js';
import { isWallet, verifyWalletSignature } from './verify.js';

const nonceTtlMs = 5 * 60_000;

export async function createNonce(db: Pool, clock: Clock, wallet: unknown) {
  if (!isWallet(wallet)) throw new AuthError();
  const now = clock.now();
  const nonce = randomBytes(16).toString('hex');
  const message = `Long-Tail Lab sign-in\nWallet: ${wallet}\nNonce: ${nonce}\nIssued: ${now.toISOString()}`;
  const expires = new Date(now.getTime() + nonceTtlMs);
  await withTransaction(db, async (tx) => {
    await tx.query('DELETE FROM auth_nonces WHERE expires_at <= $1', [now]);
    await tx.query('INSERT INTO auth_nonces (nonce, wallet, message, expires_at) VALUES ($1, $2, $3, $4)',
      [nonce, wallet, message, expires]);
  });
  return { nonce, message, expires_at: expires.toISOString() };
}

export async function verifyNonce(db: Queryable, clock: Clock, { wallet, nonce, signature }: {
  wallet?: unknown; nonce?: unknown; signature?: unknown;
}): Promise<{ wallet: string; nonce: string; message: string }> {
  if (!isWallet(wallet) || typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce)) throw new AuthError();
  const { rows: [row] } = await db.query<{ message: string }>(`
    SELECT message FROM auth_nonces
    WHERE nonce = $1 AND wallet = $2 AND used_at IS NULL AND expires_at > $3
  `, [nonce, wallet, clock.now()]);
  if (!row || !verifyWalletSignature(wallet, row.message, signature)) throw new AuthError();
  return { wallet, nonce, message: row.message };
}

export async function consumeNonce(db: Queryable, now: Date, { wallet, nonce, message }: {
  wallet: string; nonce: string; message: string;
}) {
  const { rowCount } = await db.query(`
    UPDATE auth_nonces SET used_at = $1
    WHERE nonce = $2 AND wallet = $3 AND message = $4 AND used_at IS NULL AND expires_at > $1
    RETURNING nonce
  `, [now, nonce, wallet, message]);
  if (rowCount !== 1) throw new AuthError();
}
