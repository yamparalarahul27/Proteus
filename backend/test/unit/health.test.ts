import { expect, it, vi } from 'vitest';
import { getHealth, overallStatus, reportError, reportOk, type SourceHealth } from '../../src/data/health.js';
import type { Queryable } from '../../src/db/pool.js';

function database(rows: unknown[] = []) {
  const query = vi.fn<(sql: string, parameters?: unknown[]) => Promise<{ rows: unknown[] }>>()
    .mockResolvedValue({ rows });
  return { query, db: { query } as unknown as Queryable };
}

it('CG-010 upserts only the success timestamp when a source succeeds', async () => {
  const { db, query } = database();
  const at = new Date('2026-01-02T12:00:00Z');

  await reportOk(db, 'coingecko', at);

  expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/INSERT INTO source_health \(source, last_ok_at\)/i), ['coingecko', at]);
  const sql = query.mock.calls[0]?.[0];
  expect(sql).toMatch(/on conflict \(source\).*greatest/is);
  expect(sql).not.toContain('last_error');
});

it('CG-010 upserts a sanitized error before applying the 300 character limit', async () => {
  const { db, query } = database();
  const at = new Date('2026-01-02T12:00:00Z');

  await reportError(db, 'rpc', at,
    `HTTP 403 from https://fixture.example.invalid/rpc/fixture-value?api-key="fixture-value"; "authorization": "Bearer fixture-bearer" ${'x'.repeat(400)}`,
  );

  expect(query).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/INSERT INTO source_health \(source, last_error_at, last_error\)/i),
    ['rpc', at, expect.stringMatching(/^HTTP 403 from /)],
  );
  const [sql, values] = query.mock.calls[0]!;
  expect(sql).toMatch(/on conflict \(source\).*where.*last_error_at/is);
  expect(sql).not.toContain('last_ok_at');
  const message = values?.[2];
  expect(message).toHaveLength(300);
  expect(message).not.toMatch(/https:\/\/|fixture-value|fixture-bearer/);
});

it('CG-010 returns all sources and marks null or older successes stale', async () => {
  const now = new Date('2026-01-02T12:00:00Z');
  const { db, query } = database([
    { source: 'coingecko', last_ok_at: new Date(now.getTime() - 60_000), last_error: 'prior failure' },
    { source: 'jupiter', last_ok_at: new Date(now.getTime() - 60_001), last_error: null },
  ]);

  await expect(getHealth(db, now, 60)).resolves.toEqual({
    coingecko: { last_ok_at: '2026-01-02T11:59:00.000Z', stale: false, last_error: 'prior failure' },
    jupiter: { last_ok_at: '2026-01-02T11:58:59.999Z', stale: true, last_error: null },
    rpc: { last_ok_at: null, stale: true, last_error: null },
  });
  query.mockResolvedValueOnce({ rows: [{ source: 'rpc', last_ok_at: null, last_error: 'failed on first request' }] });
  await expect(getHealth(db, now, 60)).resolves.toMatchObject({
    rpc: { last_ok_at: null, stale: true, last_error: 'failed on first request' },
  });
});

it('API-006 overall status needs fresh CoinGecko and no failing source; idle or unused Jupiter and RPC stay ok', () => {
  const fresh: SourceHealth = { last_ok_at: '2026-01-02T12:00:00.000Z', stale: false, last_error: null };
  const unused: SourceHealth = { last_ok_at: null, stale: true, last_error: null };
  const sources = { coingecko: fresh, jupiter: unused, rpc: unused };

  expect(overallStatus(sources, new Set())).toBe('ok');
  expect(overallStatus({ ...sources, coingecko: { ...fresh, stale: true } }, new Set())).toBe('degraded');
  expect(overallStatus(sources, new Set(['jupiter'] as const))).toBe('degraded');
});
