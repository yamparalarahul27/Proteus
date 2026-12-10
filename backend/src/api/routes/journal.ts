import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { JournalEvent, Proof } from '../../contract/api.js';
import { listJournal, rowsForDay } from '../../journal/journal.js';
import { sequenceNumber, serializeJournal, type ReadDeps } from '../readers.js';
import { integerQuery, pagination, parseInput } from './query.js';

interface ProofRow extends Omit<Proof, 'first_seq' | 'last_seq' | 'explorer_url'> {
  first_seq: string | null;
  last_seq: string | null;
}

const query = z.strictObject({
  from_seq: integerQuery.pipe(z.int().nonnegative()).default(0),
  limit: pagination.limit,
});

export function registerJournalRoutes(app: FastifyInstance, { db }: ReadDeps) {
  app.get('/journal', async (request): Promise<JournalEvent[]> => {
    const { from_seq, limit } = parseInput(query, request.query);
    return (await listJournal(db, { fromSeq: from_seq, limit })).map(serializeJournal);
  });

  app.get('/proofs', async (): Promise<Proof[]> => {
    const { rows } = await db.query<ProofRow>(`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, row_count, first_seq, last_seq, sha256, memo, tx_signature, status
      FROM daily_proofs ORDER BY daily_proofs.day DESC
    `);
    return rows.map((row) => ({
      ...row,
      first_seq: row.first_seq === null ? null : sequenceNumber(row.first_seq),
      last_seq: row.last_seq === null ? null : sequenceNumber(row.last_seq),
      explorer_url: row.tx_signature === null ? null : `https://solscan.io/tx/${encodeURIComponent(row.tx_signature)}`,
    }));
  });

  app.get<{ Params: { day: string } }>('/proofs/:day/rows', async ({ params }): Promise<JournalEvent[]> => {
    const day = parseInput(z.iso.date(), params.day);
    return (await rowsForDay(db, day)).map(serializeJournal);
  });
}
