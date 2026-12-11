import { createHash } from 'node:crypto';
import { createKeyPairSignerFromBytes } from '@solana/kit';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import type { Proof, WsEvent } from '../contract/api.js';
import type { createMemo } from '../data/solana/memo.js';
import type { SignatureStatus, SolanaRpc } from '../data/solana/rpc.js';
import { withTransaction } from '../db/pool.js';
import {
  findProof, retryProofDays, saveProofSignature, serializeProof, setProofFailed, setProofPosted, upsertPendingProof,
} from '../db/repos/proofs.js';
import type { Clock } from '../lib/clock.js';
import { ConfigError } from '../lib/errors.js';
import { canonical, sequenceNumber, type CanonicalRow } from './canonical.js';
import { rowsForDay, type append } from './journal.js';

const dayMs = 86_400_000;
const daySchema = z.iso.date();

export function hashDay(rows: readonly CanonicalRow[]) {
  const ordered = rows.map((row) => ({ ...row, seq: sequenceNumber(row.seq) })).sort((a, b) => a.seq - b.seq);
  return {
    sha256: createHash('sha256').update(ordered.map(canonical).join('\n')).digest('hex'),
    rowCount: ordered.length,
    firstSeq: ordered[0]?.seq ?? null,
    lastSeq: ordered.at(-1)?.seq ?? null,
  };
}

export function memoText(day: string, { sha256, rowCount, firstSeq, lastSeq }: ReturnType<typeof hashDay>): string {
  const seq = rowCount === 0 ? 'none' : `${firstSeq}-${lastSeq}`;
  return `LTL proof v1 ${day} sha256=${sha256} rows=${rowCount} seq=${seq}`;
}

export function completedProofDay(now: Date, day = new Date(now.getTime() - dayMs).toISOString().slice(0, 10)): string {
  if (!daySchema.safeParse(day).success) throw new ConfigError('Expected a UTC day in YYYY-MM-DD format');
  if (Date.parse(`${day}T00:00:00.000Z`) + dayMs > now.getTime()) {
    throw new ConfigError('Proof requires a completed UTC day');
  }
  return day;
}

export type ProofRpc = Pick<ReturnType<typeof createMemo>, 'prepareMemo' | 'getFinalizedBlockHeight'>
  & Pick<SolanaRpc, 'getSignatureStatus'>;

interface ProofJobOptions {
  db: Pool;
  rpc: ProofRpc;
  clock: Clock;
  env: Pick<Env, 'PROOF_WALLET_SECRET'>;
  journal: { append: typeof append };
  broadcast?(event: Extract<WsEvent, { type: 'proof.posted' }>): unknown;
  notify?(proof: Proof): unknown;
  log?(message: string): void;
}

function isConfirmed(status: SignatureStatus): boolean {
  return status === 'confirmed' || status === 'finalized';
}

export function createProofJob({ db, rpc, clock, env, journal, broadcast, notify, log }: ProofJobOptions) {
  let signer: ReturnType<typeof createKeyPairSignerFromBytes> | undefined;
  let loggedDisabled = false;
  const secret = env.PROOF_WALLET_SECRET;

  function getSigner() {
    if (secret === undefined) {
      if (!loggedDisabled) log?.('proof disabled');
      loggedDisabled = true;
      return;
    }
    signer ??= createKeyPairSignerFromBytes(secret).catch(() => {
      throw new ConfigError('Invalid PROOF_WALLET_SECRET');
    });
    return signer;
  }

  async function current(day: string) {
    const row = await findProof(db, day);
    return row ? serializeProof(row) : null;
  }

  async function fail(day: string, signature: string | null) {
    await setProofFailed(db, day, signature);
    return current(day);
  }

  async function savedAttempt(signature: string, lastValidBlockHeight: string | null) {
    if (isConfirmed(await rpc.getSignatureStatus(signature))) return 'confirmed';
    if (lastValidBlockHeight === null || await rpc.getFinalizedBlockHeight() <= BigInt(lastValidBlockHeight)) {
      return 'wait';
    }
    // Check history again after observing expiration so a late confirmation is preserved.
    return isConfirmed(await rpc.getSignatureStatus(signature)) ? 'confirmed' : 'expired';
  }

  async function post(day: string, signature: string) {
    const at = clock.now();
    const posted = await withTransaction(db, async (client) => {
      const row = await setProofPosted(client, day, signature);
      if (row) await journal.append(client, {
        at, kind: 'PROOF_POSTED', payload: { day, sha256: row.sha256, tx_signature: signature },
      });
      return row;
    });
    if (!posted) return current(day);

    const proof = serializeProof(posted);
    await Promise.allSettled([
      Promise.resolve().then(() => broadcast?.({ type: 'proof.posted', at: at.toISOString(), data: proof })),
      Promise.resolve().then(() => notify?.(proof)),
    ]);
    return proof;
  }

  async function run(requestedDay?: string): Promise<Proof | null> {
    const day = completedProofDay(clock.now(), requestedDay);
    const wallet = await getSigner();
    if (!wallet) return null;

    let pending = await findProof(db, day);
    if (pending?.status === 'posted') return serializeProof(pending);
    if (!pending?.tx_signature) {
      const hash = hashDay(await rowsForDay(db, day, true));
      pending = await upsertPendingProof(db, { day, ...hash, memo: memoText(day, hash) }, clock.now());
      if (!pending) return current(day);
    }

    const previousSignature = pending.tx_signature;
    let memo: Awaited<ReturnType<ProofRpc['prepareMemo']>>;
    try {
      if (previousSignature !== null) {
        const state = await savedAttempt(previousSignature, pending.last_valid_block_height);
        if (state === 'confirmed') return post(day, previousSignature);
        if (state === 'wait') return current(day);
      }
      memo = await rpc.prepareMemo(pending.memo, wallet);
    } catch {
      return fail(day, previousSignature);
    }

    // A concurrent runner can sign, but only the runner that commits the new signature can send it.
    if (!await saveProofSignature(db, pending, memo.signature, memo.lastValidBlockHeight)) return current(day);
    try {
      await memo.send();
    } catch {
      return fail(day, memo.signature);
    }
    return post(day, memo.signature);
  }

  async function retry(): Promise<void> {
    if (!await getSigner()) return;
    const now = clock.now();
    const until = now.toISOString().slice(0, 10);
    const from = new Date(now.getTime() - 3 * dayMs).toISOString().slice(0, 10);
    for (const day of await retryProofDays(db, from, until)) await run(day);
  }

  return { run, retry };
}
