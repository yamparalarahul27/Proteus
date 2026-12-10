import { beforeEach, expect, it } from 'vitest';
import { getSettings } from '../../src/config/settings.js';
import { getHealth } from '../../src/data/health.js';
import { createReconciler } from '../../src/execution/reconcile.js';
import { createSignalService } from '../../src/execution/signals.js';
import { append } from '../../src/journal/journal.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { book, mint, now, seedApi } from '../support/api.js';
import { db } from '../support/db.js';
import { walletKey } from '../support/wallet.js';

beforeEach(seedApi);

async function seedSignals(status: 'pending' | 'prepared' | 'submitted', signatures: (string | null)[]) {
  for (const [index, signature] of signatures.entries()) {
    await db.query(`
      INSERT INTO signals (id, book_id, wallet, side, token_mint, reason, status, tx_signature, created_at, expires_at, updated_at)
      VALUES ($1, $2, $3, 'buy', $4, 'fixture', $5, $6, $7, $7, $7)
    `, [`signal-${index}`, book, walletKey().wallet, mint, status, signature, now]);
  }
}

async function states() {
  return (await db.query('SELECT status, reject_reason FROM signals ORDER BY id')).rows;
}

it('ALERT-005 continues after a failing RPC read, waits on processed signatures, and queries outside transactions', async () => {
  const clock = new FakeClock(new Date(now.getTime() + 91_000));
  await seedSignals('submitted', ['fixture-rpc-error', 'fixture-processed', 'fixture-failed', 'fixture-legacy-missing']);
  const fake = createFakeRpc({ statuses: { 'fixture-processed': 'processed', 'fixture-failed': 'failed' } });
  const checked: string[] = [];
  const reconcile = createReconciler({
    db, clock, journal: { append }, isExecuting: () => false,
    rpc: {
      isBlockhashValid: fake.isBlockhashValid,
      async getSignatureStatus(signature) {
        const { rows } = await db.query(`
          SELECT count(*)::int AS count FROM pg_stat_activity
          WHERE datname = current_database() AND state = 'idle in transaction'
        `);
        if (rows[0]?.count === 0) checked.push(signature);
        if (signature === 'fixture-rpc-error') throw new Error('Fixture RPC unavailable');
        return fake.getSignatureStatus(signature);
      },
    },
  });
  await reconcile();
  expect(checked).toEqual(['fixture-rpc-error', 'fixture-processed', 'fixture-failed', 'fixture-legacy-missing']);
  expect(await states()).toEqual([
    { status: 'submitted', reject_reason: null },
    { status: 'submitted', reject_reason: null },
    { status: 'failed', reject_reason: 'ON_CHAIN_FAILED' },
    { status: 'submitted', reject_reason: null },
  ]);
  expect((await db.query("SELECT payload FROM journal WHERE kind = 'JOB_FAILED'")).rows)
    .toEqual([{ payload: { job: 'reconcile', error: 'Could not reconcile submitted signal' } }]);
});

it('ALERT-006 rolls back a failed expiry journal and still expires the next signal', async () => {
  const clock = new FakeClock(now);
  await seedSignals('prepared', [null, null]);
  const appendWithFailure: typeof append = async (tx, entry) => {
    const row = await append(tx, entry);
    if (entry.kind === 'SIGNAL_EXPIRED' && entry.payload.signal_id === 'signal-0') throw new Error('Fixture append failed');
    return row;
  };
  const signals = createSignalService({ db, clock, journal: { append: appendWithFailure },
    health: { getHealth }, getSettings: () => getSettings(db) });
  await signals.expire();
  expect(await states()).toEqual([{ status: 'prepared', reject_reason: null }, { status: 'expired', reject_reason: null }]);
  expect((await db.query("SELECT payload->>'signal_id' AS id FROM journal WHERE kind = 'SIGNAL_EXPIRED'")).rows)
    .toEqual([{ id: 'signal-1' }]);
});
