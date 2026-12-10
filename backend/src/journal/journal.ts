import type { PoolClient } from 'pg';
import type { Queryable } from '../db/pool.js';

// The position join also protects alert rows written before the wallet marker was added.
export const publicJournalRows = `private_wallet IS NULL
  AND COALESCE(payload->>'mode', '') <> 'alert'
  AND NOT EXISTS (SELECT 1 FROM positions WHERE id = journal.position_id AND mode = 'alert')`;

const forbiddenPayloadKeys = new Set(['secret', 'token', 'signed_transaction', 'private_key']);

interface JournalInput {
  at: Date;
  kind: string;
  book_id?: string;
  position_id?: string;
  private_wallet?: string | null;
  payload: Record<string, unknown>;
}

export interface JournalRow {
  seq: string;
  at: Date;
  kind: string;
  book_id: string | null;
  position_id: string | null;
  payload: Record<string, unknown>;
}

export function sanitizePayload(payload: Record<string, unknown>): string {
  // Check the keys JSON actually writes, including fields produced by toJSON().
  const json = JSON.stringify(payload, (key, value: unknown) => {
    const normalizedKey = key.toLowerCase();
    if (forbiddenPayloadKeys.has(normalizedKey)) {
      throw new Error(`Forbidden journal payload key: ${normalizedKey}`);
    }
    return value;
  });
  if (!json?.startsWith('{')) throw new Error('Journal payload must be a JSON object');
  return json;
}

export async function append(client: PoolClient, entry: JournalInput): Promise<JournalRow> {
  const payload = sanitizePayload(entry.payload);
  const { rows } = await client.query<JournalRow>(`
    INSERT INTO journal (at, kind, book_id, position_id, payload, private_wallet)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6)
    RETURNING *
  `, [entry.at, entry.kind, entry.book_id ?? null, entry.position_id ?? null, payload, entry.private_wallet ?? null]);

  const row = rows[0];
  if (!row) throw new Error('Journal insert returned no row');
  return row;
}

export async function listJournal(
  db: Queryable,
  { fromSeq, limit, publicOnly = false }: { fromSeq: number | string | bigint; limit: number; publicOnly?: boolean },
): Promise<JournalRow[]> {
  const { rows } = await db.query<JournalRow>(`
    SELECT * FROM journal WHERE seq > $1 ${publicOnly ? `AND ${publicJournalRows}` : ''}
    ORDER BY seq LIMIT $2
  `, [fromSeq, limit]);
  return rows;
}

export async function rowsForDay(db: Queryable, day: string, publicOnly = false): Promise<JournalRow[]> {
  const { rows } = await db.query<JournalRow>(`
    SELECT * FROM journal
    WHERE at >= ($1::date::timestamp AT TIME ZONE 'UTC')
      AND at < (($1::date + 1)::timestamp AT TIME ZONE 'UTC')
      ${publicOnly ? `AND ${publicJournalRows}` : ''}
    ORDER BY seq
  `, [day]);
  return rows;
}
