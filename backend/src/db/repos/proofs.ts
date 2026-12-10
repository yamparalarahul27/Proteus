import type { Proof } from '../../contract/api.js';
import { sequenceNumber } from '../../journal/canonical.js';
import { publicJournalRows } from '../../journal/journal.js';
import type { Queryable } from '../pool.js';

interface ProofRow extends Omit<Proof, 'first_seq' | 'last_seq' | 'explorer_url'> {
  first_seq: string | null;
  last_seq: string | null;
}

type StoredProof = ProofRow & { last_valid_block_height: string | null };

const columns = "to_char(day, 'YYYY-MM-DD') AS day, row_count, first_seq, last_seq, sha256, memo, tx_signature, status";

export function serializeProof({ day, row_count, first_seq, last_seq, sha256, memo, tx_signature, status }: ProofRow): Proof {
  return {
    day, row_count, sha256, memo, tx_signature, status,
    first_seq: first_seq === null ? null : sequenceNumber(first_seq),
    last_seq: last_seq === null ? null : sequenceNumber(last_seq),
    explorer_url: status === 'posted' && tx_signature !== null
      ? `https://solscan.io/tx/${encodeURIComponent(tx_signature)}` : null,
  };
}

export async function listProofs(db: Queryable): Promise<Proof[]> {
  const { rows } = await db.query<ProofRow>(`SELECT ${columns} FROM daily_proofs ORDER BY daily_proofs.day DESC`);
  return rows.map(serializeProof);
}

export async function findProof(db: Queryable, day: string) {
  const { rows } = await db.query<StoredProof>(`
    SELECT ${columns}, last_valid_block_height FROM daily_proofs WHERE day = $1
  `, [day]);
  return rows[0];
}

export async function retryProofDays(db: Queryable, from: string, until: string) {
  const { rows } = await db.query<{ day: string }>(`
    WITH candidates AS (
      SELECT $1::date + day_offset AS day
      FROM generate_series(0, $2::date - $1::date - 1) AS day_offset
    )
    SELECT to_char(candidates.day, 'YYYY-MM-DD') AS day
    FROM candidates
    WHERE candidates.day >= (SELECT (MIN(at) AT TIME ZONE 'UTC')::date FROM journal WHERE ${publicJournalRows})
      AND NOT EXISTS (
        SELECT 1 FROM daily_proofs WHERE day = candidates.day AND status = 'posted'
      )
    ORDER BY candidates.day
  `, [from, until]);
  return rows.map(({ day }) => day);
}

export async function upsertPendingProof(db: Queryable, proof: {
  day: string; rowCount: number; firstSeq: number | null; lastSeq: number | null; sha256: string; memo: string;
}, at: Date) {
  const { day, rowCount, firstSeq, lastSeq, sha256, memo } = proof;
  const { rows } = await db.query<StoredProof>(`
    INSERT INTO daily_proofs (day, row_count, first_seq, last_seq, sha256, memo, status, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
    ON CONFLICT (day) DO UPDATE SET status = 'pending', row_count = EXCLUDED.row_count,
      first_seq = EXCLUDED.first_seq, last_seq = EXCLUDED.last_seq, sha256 = EXCLUDED.sha256, memo = EXCLUDED.memo
    WHERE daily_proofs.status <> 'posted' AND daily_proofs.tx_signature IS NULL
    RETURNING ${columns}, last_valid_block_height
  `, [day, rowCount, firstSeq, lastSeq, sha256, memo, at]);
  return rows[0];
}

export async function saveProofSignature(db: Queryable, proof: ProofRow, signature: string, lastValidBlockHeight: bigint) {
  const { rowCount } = await db.query(`
    UPDATE daily_proofs SET status = 'pending', tx_signature = $2, last_valid_block_height = $3
    WHERE day = $1 AND status <> 'posted' AND tx_signature IS NOT DISTINCT FROM $4
      AND tx_signature IS DISTINCT FROM $2 AND memo = $5
  `, [proof.day, signature, lastValidBlockHeight.toString(), proof.tx_signature, proof.memo]);
  return rowCount === 1;
}

export async function setProofFailed(db: Queryable, day: string, signature: string | null) {
  await db.query(`
    UPDATE daily_proofs SET status = 'failed'
    WHERE day = $1 AND status <> 'posted' AND tx_signature IS NOT DISTINCT FROM $2
  `, [day, signature]);
}

export async function setProofPosted(db: Queryable, day: string, signature: string) {
  const { rows } = await db.query<ProofRow>(`
    UPDATE daily_proofs SET status = 'posted' WHERE day = $1 AND tx_signature = $2 AND status <> 'posted'
    RETURNING ${columns}
  `, [day, signature]);
  return rows[0];
}
