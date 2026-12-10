import { getSettings } from '../config/settings.js';
import type { Health, JournalEvent } from '../contract/api.js';
import { failingSources, getHealth, overallStatus } from '../data/health.js';
import type { Queryable } from '../db/pool.js';
import { createRegimeRepo } from '../db/repos/regime.js';
import type { JournalRow } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';

export interface ReadDeps {
  db: Queryable;
  clock: Clock;
}

export function sequenceNumber(value: string): number {
  const seq = Number(value);
  if (!Number.isSafeInteger(seq)) throw new RangeError('Journal sequence exceeds the API integer range');
  return seq;
}

export function serializeJournal(row: JournalRow): JournalEvent {
  return {
    seq: sequenceNumber(row.seq), at: row.at.toISOString(), kind: row.kind,
    book_id: row.book_id, position_id: row.position_id, payload: row.payload,
  };
}

export async function readHealth({ db, clock }: ReadDeps): Promise<Health> {
  const now = clock.now();
  const settings = await getSettings(db);
  const [sources, failing, latest] = await Promise.all([
    getHealth(db, now, settings.stale_after_sec),
    failingSources(db),
    createRegimeRepo(db, clock).latestSnapshot(),
  ]);
  return {
    status: overallStatus(sources, failing),
    sources, regime: latest?.state ?? null, kill_switch: settings.kill_switch, server_time: now.toISOString(),
  };
}
