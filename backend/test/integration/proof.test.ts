import { generateKeyPairSync } from 'node:crypto';
import { createSolanaRpcFromTransport, getSignatureFromTransaction, getTransactionDecoder } from '@solana/kit';
import { expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import type { Env } from '../../src/config/env.js';
import { journalResponseSchema, proofsResponseSchema } from '../../src/contract/schemas.js';
import { createMemo } from '../../src/data/solana/memo.js';
import { createRpc } from '../../src/data/solana/rpc.js';
import { withTransaction } from '../../src/db/pool.js';
import { append } from '../../src/journal/journal.js';
import { createProofJob, hashDay } from '../../src/journal/proof.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { createFakeRpcTransport } from '../fakes/fake-rpc.js';
import { db } from '../support/db.js';

const day = '2026-12-09';
const midnight = new Date('2026-12-10T00:00:00.000Z');

function testWallet() {
  const { d, x } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  if (!d || !x) throw new Error('Could not generate a fake proof wallet');
  return Buffer.concat([Buffer.from(d, 'base64url'), Buffer.from(x, 'base64url')]);
}

async function assertOutsideTransaction() {
  const { rows } = await db.query(`SELECT pid FROM pg_stat_activity
    WHERE datname = current_database() AND state = 'idle in transaction'`);
  expect(rows).toEqual([]);
}

function harness(env: Pick<Env, 'PROOF_WALLET_SECRET'> = { PROOF_WALLET_SECRET: testWallet() }) {
  const clock = new FakeClock(midnight);
  const send = vi.fn<(params: unknown) => Promise<string>>(async () => 'fake-rpc-response');
  const status = vi.fn<(params: unknown) => Promise<unknown>>(async () => ({ confirmationStatus: 'confirmed', err: null }));
  const blockhash = vi.fn(async () => ({
    context: { slot: 20 }, value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 150 },
  }));
  const height = vi.fn<(params: unknown) => number>(() => 151);
  const transport = createFakeRpcTransport(async (method, params) => {
    await assertOutsideTransaction();
    switch (method) {
      case 'getLatestBlockhash': return blockhash();
      case 'sendTransaction': return send(params);
      case 'getSignatureStatuses': return { context: { slot: 20 }, value: [await status(params)] };
      case 'getBlockHeight': return height(params);
      default: throw new Error(`Unexpected RPC method ${method}`);
    }
  });
  const kit = createSolanaRpcFromTransport(transport);
  const rpc = { ...createRpc({ rpc: kit }), ...createMemo({ rpc: kit, sleep: async () => {} }) };
  const log = vi.fn();
  const broadcast = vi.fn(async () => {
    const { rows } = await db.query("SELECT seq FROM journal WHERE kind = 'PROOF_POSTED'");
    expect(rows.length).toBeGreaterThan(0);
  });
  const notify = vi.fn(async () => assertOutsideTransaction());
  const appendProof = vi.fn(append);
  const job = createProofJob({ db, clock, env, rpc, journal: { append: appendProof }, broadcast, notify, log });
  return { job, clock, send, status, blockhash, height, broadcast, notify, log, appendProof };
}

async function stored() {
  const { rows } = await db.query<{ day: string; status: string; tx_signature: string | null }>(`
    SELECT day::text, status, tx_signature FROM daily_proofs ORDER BY day
  `);
  return rows;
}

function addJournalRow(at = `${day}T12:00:00.000Z`) {
  return withTransaction(db, (client) => append(client, { at: new Date(at), kind: 'TEST', payload: {} }));
}

it('PROOF-004 proves yesterday at midnight, skips posted days, and refuses open or invalid days', async () => {
  const { job, clock, send, broadcast, notify } = harness();
  await withTransaction(db, async (client) => {
    for (const at of ['2026-12-08T23:59:59.999Z', '2026-12-09T00:00:00.000Z', '2026-12-09T23:59:59.999Z', midnight]) {
      await append(client, { at: new Date(at), kind: 'TEST', payload: { z: [1, { b: 2, a: 1 }] } });
    }
  });
  clock.set(new Date(midnight.getTime() - 1));
  await expect(job.run(day)).rejects.toThrow(/completed UTC day/i);
  await expect(job.run('2026-02-30')).rejects.toThrow(/UTC day/i);
  await expect(job.run('2026-12-11')).rejects.toThrow(/completed UTC day/i);
  expect(await stored()).toEqual([]);
  expect(send).not.toHaveBeenCalled();

  clock.set(midnight);
  await job.run();
  await job.run(day);
  expect(send).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);

  const app = buildServer({ deps: { db, clock }, env: { WEB_ORIGIN: [], LOG_LEVEL: 'silent' } });
  try {
    const [proof] = proofsResponseSchema.parse((await app.inject('/api/proofs')).json());
    const rows = journalResponseSchema.parse((await app.inject(`/api/proofs/${day}/rows`)).json());
    expect(rows.map(({ seq }) => seq)).toEqual([2, 3]);
    expect(proof).toMatchObject({
      day, status: 'posted', sha256: hashDay(rows).sha256, row_count: 2,
      first_seq: 2, last_seq: 3, explorer_url: `https://solscan.io/tx/${proof?.tx_signature}`,
    });
    expect(broadcast).toHaveBeenCalledExactlyOnceWith({ type: 'proof.posted', at: midnight.toISOString(), data: proof });
    expect(notify).toHaveBeenCalledExactlyOnceWith(proof);
    const events = journalResponseSchema.parse((await app.inject('/api/journal')).json());
    expect(events.at(-1)).toMatchObject({
      at: midnight.toISOString(), kind: 'PROOF_POSTED',
      payload: { day, sha256: proof?.sha256, tx_signature: proof?.tx_signature },
    });
  } finally {
    await app.close();
  }
});

it('PROOF-004 retries pending and failed rows only within the last three completed days', async () => {
  const { job, blockhash } = harness();
  await addJournalRow('2026-12-06T12:00:00.000Z');
  blockhash.mockRejectedValueOnce(new Error('Unavailable RPC'));
  await job.run();
  expect(await stored()).toEqual([{ day, status: 'failed', tx_signature: null }]);
  await db.query(`
    INSERT INTO daily_proofs (day, row_count, sha256, memo, status, created_at)
    SELECT d::date, 0, $1, 'empty', 'pending', $2 FROM unnest($3::text[]) AS d
  `, [hashDay([]).sha256, midnight, ['2026-12-06', '2026-12-07', '2026-12-10', '2026-12-11']]);
  await job.retry();
  expect((await stored()).map(({ day, status }) => [day, status])).toEqual([
    ['2026-12-06', 'pending'], ['2026-12-07', 'posted'], ['2026-12-08', 'posted'], ['2026-12-09', 'posted'],
    ['2026-12-10', 'pending'], ['2026-12-11', 'pending'],
  ]);
});

it('PROOF-005 posts yesterday on retry when the daily run left no proof row', async () => {
  const { job, send } = harness();
  const journalRows = [await addJournalRow(), await addJournalRow(`${day}T13:00:00.000Z`)];
  expect(await stored()).toEqual([]);

  await job.retry();

  expect(await stored()).toEqual([{ day, status: 'posted', tx_signature: expect.any(String) }]);
  const { rows } = await db.query('SELECT row_count, sha256 FROM daily_proofs WHERE day = $1', [day]);
  expect(rows).toEqual([{ row_count: 2, sha256: hashDay(journalRows).sha256 }]);
  expect(send).toHaveBeenCalledTimes(1);
  await job.retry();
  expect(send).toHaveBeenCalledTimes(1);
});

it('PROOF-005 skips days before the first journal row’s UTC day', async () => {
  const { job, send } = harness();
  await db.query(`
    INSERT INTO daily_proofs (day, row_count, sha256, memo, status, created_at)
    VALUES ('2026-12-07', 0, $1, 'empty', 'pending', $2)
  `, [hashDay([]).sha256, midnight]);

  await job.retry();
  expect(send).toHaveBeenCalledTimes(0);

  await addJournalRow('2026-12-09T00:30:00+01:00');
  await job.retry();

  expect((await stored()).map(({ day, status }) => [day, status])).toEqual([
    ['2026-12-07', 'pending'], ['2026-12-08', 'posted'], ['2026-12-09', 'posted'],
  ]);
  expect(send).toHaveBeenCalledTimes(2);

  await expect(job.run('2026-12-06')).resolves.toMatchObject({ day: '2026-12-06', row_count: 0, status: 'posted' });
  expect(send).toHaveBeenCalledTimes(3);
});

it('PROOF-005 logs once and performs no proof work when the wallet is disabled', async () => {
  const { job, blockhash, log, send, status, notify, broadcast } = harness({});
  await job.run();
  await job.retry();
  await job.run();
  expect(log).toHaveBeenCalledExactlyOnceWith('proof disabled');
  for (const call of [blockhash, send, status, notify, broadcast]) expect(call).not.toHaveBeenCalled();
  expect(await stored()).toEqual([]);
});

it.each(['pending', 'failed'])('PROOF-005 recovers a confirmed %s signature after an ambiguous send', async (savedStatus) => {
  const { job, send, status, blockhash, broadcast } = harness();
  await addJournalRow();
  let observed: Awaited<ReturnType<typeof stored>> = [];
  let signature: string | undefined;
  send.mockImplementationOnce(async (params) => {
    if (!Array.isArray(params) || typeof params[0] !== 'string') throw new Error('Missing fake transaction');
    signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(params[0], 'base64')));
    observed = await stored();
    throw new Error('Send timed out');
  });
  await job.run();
  expect(signature).toEqual(expect.any(String));
  expect(observed).toEqual([{ day, status: 'pending', tx_signature: signature }]);
  expect(await stored()).toEqual([{ day, status: 'failed', tx_signature: signature }]);
  await db.query('UPDATE daily_proofs SET status = $1 WHERE day = $2', [savedStatus, day]);

  await job.retry();
  expect(status).toHaveBeenCalledWith([[signature], { searchTransactionHistory: true }]);
  expect(blockhash).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await stored()).toEqual([{ day, status: 'posted', tx_signature: signature }]);
  expect(broadcast).toHaveBeenCalledTimes(1);
});

it('PROOF-005 waits on a missing signature until its lifetime expires at finalized commitment', async () => {
  const { job, send, status, height, blockhash, clock } = harness();
  await addJournalRow();
  send.mockRejectedValueOnce(new Error('Send timed out'));
  await job.run();
  const [first] = await stored();
  status.mockResolvedValue(null);
  height.mockReturnValue(150);
  await job.retry();
  // Solana Kit omits explicit finalized commitment, which is the server default.
  expect(height).toHaveBeenCalledExactlyOnceWith([]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await stored()).toEqual([first]);

  const app = buildServer({ deps: { db, clock }, env: { WEB_ORIGIN: [], LOG_LEVEL: 'silent' } });
  try {
    const [proof] = proofsResponseSchema.parse((await app.inject('/api/proofs')).json());
    expect(proof).toMatchObject({ tx_signature: first?.tx_signature, explorer_url: null });
  } finally {
    await app.close();
  }

  height.mockReturnValue(151);
  status.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({ confirmationStatus: 'confirmed', err: null });
  blockhash.mockResolvedValueOnce({
    context: { slot: 21 }, value: { blockhash: '11111111111111111111111111111112', lastValidBlockHeight: 250 },
  });
  await job.retry();
  expect(send).toHaveBeenCalledTimes(2);
  const [posted] = await stored();
  expect(posted).toMatchObject({ status: 'posted', tx_signature: expect.any(String) });
  expect(posted?.tx_signature).not.toBe(first?.tx_signature);
});

it('PROOF-005 claims the signed attempt once across concurrent runners', async () => {
  const { job, send, broadcast, blockhash } = harness();
  let release = () => {};
  const bothSigning = new Promise<void>((resolve) => { release = resolve; });
  const latest = await blockhash();
  blockhash.mockClear();
  blockhash.mockImplementation(async () => {
    if (blockhash.mock.calls.length === 2) release();
    await bothSigning;
    return latest;
  });
  await Promise.all([job.run(), job.run()]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(broadcast).toHaveBeenCalledTimes(1);
  const { rows } = await db.query("SELECT seq FROM journal WHERE kind = 'PROOF_POSTED'");
  expect(rows).toHaveLength(1);
});

it('PROOF-005 rolls back posted status when journaling fails and recovers without resending', async () => {
  const { job, appendProof, send, broadcast, notify } = harness();
  await addJournalRow();
  appendProof.mockRejectedValueOnce(new Error('Journal unavailable'));
  await expect(job.run()).rejects.toThrow('Journal unavailable');
  const [pending] = await stored();
  expect(pending).toMatchObject({ day, status: 'pending', tx_signature: expect.any(String) });
  expect(broadcast).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();

  await job.retry();
  expect(await stored()).toEqual([{ ...pending, status: 'posted' }]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(broadcast).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);
});
