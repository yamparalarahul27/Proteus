import type { Queryable } from '../db/pool.js';

export type Source = 'coingecko' | 'jupiter' | 'rpc';

interface HealthRow {
  source: Source;
  last_ok_at: Date | null;
  last_error: string | null;
}

export interface SourceHealth {
  last_ok_at: string | null;
  stale: boolean;
  last_error: string | null;
}

export function sanitizeSourceError(message: string): string {
  return message
    .replace(/\b[a-z][a-z\d+.-]*(?::\/\/|%3a%2f%2f)\S+/gi, '[redacted URL]')
    .replace(/\b(?:[\w-]*api[-_ ]?key|authorization|[\w-]*token|secret|password)["']?\s*[:=]\s*(?:bearer\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '[redacted credential]')
    .slice(0, 300);
}

export async function reportOk(db: Queryable, source: Source, at: Date): Promise<void> {
  await db.query(`
    INSERT INTO source_health (source, last_ok_at)
    VALUES ($1, $2)
    ON CONFLICT (source) DO UPDATE
      SET last_ok_at = GREATEST(source_health.last_ok_at, EXCLUDED.last_ok_at)
  `, [source, at]);
}

export async function reportError(db: Queryable, source: Source, at: Date, message: string): Promise<void> {
  await db.query(`
    INSERT INTO source_health (source, last_error_at, last_error)
    VALUES ($1, $2, $3)
    ON CONFLICT (source) DO UPDATE
      SET last_error_at = EXCLUDED.last_error_at, last_error = EXCLUDED.last_error
      WHERE source_health.last_error_at IS NULL OR source_health.last_error_at <= EXCLUDED.last_error_at
  `, [source, at, sanitizeSourceError(message)]);
}

export async function getHealth(db: Queryable, now: Date, staleAfterSec: number): Promise<Record<Source, SourceHealth>> {
  const { rows } = await db.query<HealthRow>('SELECT source, last_ok_at, last_error FROM source_health');
  const cutoff = now.getTime() - staleAfterSec * 1_000;
  const empty = (): SourceHealth => ({ last_ok_at: null, stale: true, last_error: null });
  const health = { coingecko: empty(), jupiter: empty(), rpc: empty() };

  for (const row of rows) {
    health[row.source] = {
      last_ok_at: row.last_ok_at?.toISOString() ?? null,
      stale: row.last_ok_at === null || row.last_ok_at.getTime() < cutoff,
      last_error: row.last_error,
    };
  }
  return health;
}

/**
 * Sources whose most recent call failed: an error newer than the last success, or an error with no success yet.
 */
export async function failingSources(db: Queryable): Promise<Set<Source>> {
  const { rows } = await db.query<{ source: Source }>(`
    SELECT source FROM source_health
    WHERE last_error_at IS NOT NULL AND (last_ok_at IS NULL OR last_error_at > last_ok_at)
  `);
  return new Set(rows.map(({ source }) => source));
}

/**
 * Overall `/api/health` status. CoinGecko is polled on a timer, so it must be fresh.
 * Jupiter and RPC are called on demand, so idle or never-used is normal: they count only when their latest call failed.
 */
export function overallStatus(sources: Record<Source, SourceHealth>, failing: ReadonlySet<Source>): 'ok' | 'degraded' {
  return sources.coingecko.stale || failing.size > 0 ? 'degraded' : 'ok';
}
