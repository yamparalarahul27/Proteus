import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { JournalEvent } from '../../contract/api.js';
import { listProofs } from '../../db/repos/proofs.js';
import { listJournal, rowsForDay } from '../../journal/journal.js';
import { serializeJournal, type ReadDeps } from '../readers.js';
import { integerQuery, pagination, parseInput } from './query.js';

const query = z.strictObject({
  from_seq: integerQuery.pipe(z.int().nonnegative()).default(0),
  limit: pagination.limit,
});

export function registerJournalRoutes(app: FastifyInstance, { db }: ReadDeps) {
  app.get('/journal', async (request): Promise<JournalEvent[]> => {
    const { from_seq, limit } = parseInput(query, request.query);
    return (await listJournal(db, { fromSeq: from_seq, limit, publicOnly: true })).map(serializeJournal);
  });

  app.get('/proofs', () => listProofs(db));

  app.get<{ Params: { day: string } }>('/proofs/:day/rows', async ({ params }): Promise<JournalEvent[]> => {
    const day = parseInput(z.iso.date(), params.day);
    return (await rowsForDay(db, day, true)).map(serializeJournal);
  });
}
