import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import * as schemas from '../../src/contract/schemas.js';
import { withTransaction } from '../../src/db/pool.js';
import { append } from '../../src/journal/journal.js';
import { AuthError, ExecuteTimeoutError, ExternalDataError, RiskRejectError } from '../../src/lib/errors.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { book, env, mint, now, origin, seedApi } from '../support/api.js';
import { db } from '../support/db.js';

let app: ReturnType<typeof buildServer>;

beforeEach(async () => {
  await seedApi();
  app = buildServer({ deps: { db, clock: new FakeClock(now) }, env });
});

afterEach(async () => {
  await app?.close();
});

it('API-001 validates the exact shape and persisted data for every public endpoint and shared fixture', async () => {
  const cases = [
    ['/health', schemas.healthSchema, { status: 'ok', sources: { rpc: { stale: true } }, regime: 'RISK_ON' }],
    ['/regime', schemas.regimeResponseSchema, { latest: { sol_price: '146.25' }, history: [expect.anything()] }],
    ['/books', schemas.booksResponseSchema, [
      expect.objectContaining({ id: book, last_run_at: '2026-12-10T08:06:00.000Z', next_run_at: '2026-12-10T12:05:00.000Z' }),
      expect.objectContaining({ id: 'steady-climber' }),
      expect.objectContaining({ id: 'trending-control', enabled: false }),
    ]],
    [`/books/${book}`, schemas.bookDetailSchema, {
      scorecard: { net_pnl_usd: '3.00', trades: 1, open_unrealized_usd: '2.00', open_count: 1 },
      risk: { pot_usd: '5000.00' }, equity: [{ at: now.toISOString(), cum_pnl_usd: '3.00' }], brake_tripped_today: false,
    }],
    ['/positions', schemas.positionsResponseSchema, {
      total: 1, items: [{ id: 'paper-open', qty: '1000000', unrealized_pnl_usd: '2.00', token: { mint } }],
    }],
    ['/positions/paper-open', schemas.positionDetailSchema, {
      fills: [{ side: 'buy', usd_value: '9.99', fee_usd: '0.01' }],
      events: [{ seq: 1, kind: 'ENTRY_FILLED' }],
    }],
    [`/tokens/${mint}`, schemas.tokenDetailSchema, {
      mint_authority_revoked: true, freeze_authority_revoked: true,
      pools: [{ address: 'bonk-pool', liquidity_usd: '123456.79' }],
      screen: { run_at: now.toISOString(), passed: true },
      candles_day: [{ close: '0.00001', volume_usd: '76000.00' }],
    }],
    ['/screener', schemas.screenerResponseSchema, {
      rows: [{ mint, passed: true, pool_age_days: '4' }, { mint: 'no-pool-mint', passed: false, reasons: ['NO_POOL'] }],
    }],
    ['/journal', schemas.journalResponseSchema, [{ seq: 1, at: now.toISOString() }]],
    ['/proofs', schemas.proofsResponseSchema, []],
    ['/proofs/2026-12-10/rows', schemas.journalResponseSchema, [{ seq: 1, kind: 'ENTRY_FILLED' }]],
  ] as const;
  for (const [path, schema, expected] of cases) {
    const response = await app.inject(`/api${path}`);
    expect(response.statusCode, path).toBe(200);
    const body: unknown = response.json();
    expect(schema.parse(body), path).toEqual(body);
    expect(body, path).toMatchObject(expected);
  }

  const fixtureSchemas = {
    'stop-scorecard': schemas.stopScorecardSchema, 'stop-scorecard-empty': schemas.stopScorecardSchema,
    'stop-position-detail': schemas.positionDetailSchema,
    'api-error': schemas.apiErrorSchema, book: schemas.bookSummarySchema, 'book-detail': schemas.bookDetailSchema,
    books: schemas.booksResponseSchema, candle: schemas.candleSchema, fill: schemas.fillSchema,
    health: schemas.healthSchema, journal: schemas.journalResponseSchema, 'journal-event': schemas.journalEventSchema,
    position: schemas.positionSchema, 'position-detail': schemas.positionDetailSchema, positions: schemas.positionsResponseSchema,
    'prepared-signal': schemas.preparedSignalSchema, proof: schemas.proofSchema, proofs: schemas.proofsResponseSchema,
    regime: schemas.regimeResponseSchema, 'regime-snapshot': schemas.regimeSnapshotSchema, scorecard: schemas.scorecardSchema,
    screener: schemas.screenerResponseSchema, 'screen-row': schemas.screenRowSchema, signal: schemas.signalSchema,
    'source-health': schemas.sourceHealthSchema, 'token-detail': schemas.tokenDetailSchema, 'ws-event': schemas.wsEventSchema,
  };
  const directory = new URL('../../src/contract/fixtures/', import.meta.url);
  expect((await readdir(directory)).filter((file) => file.endsWith('.json')).sort())
    .toEqual(Object.keys(fixtureSchemas).map((name) => `${name}.json`).sort());
  for (const [name, schema] of Object.entries(fixtureSchemas)) {
    const fixture: unknown = JSON.parse(await readFile(new URL(`${name}.json`, directory), 'utf8'));
    expect(schema.parse(fixture), name).toEqual(fixture);
  }
});

it('API-002 applies pagination, open and mode defaults, filtering, and the 200 limit', async () => {
  const defaults = schemas.positionsResponseSchema.parse((await app.inject('/api/positions')).json());
  expect(defaults).toMatchObject({ limit: 50, offset: 0, total: 1, items: [{ id: 'paper-open' }] });

  for (const [query, expectedIds] of [
    ['status=all&book=calm-rise&limit=200', ['paper-closed', 'paper-open']],
    ['status=all&limit=1&offset=1', ['paper-open']],
    ['status=closed', ['paper-closed']],
    ['offset=500', []],
  ] as const) {
    const page = schemas.positionsResponseSchema.parse((await app.inject(`/api/positions?${query}`)).json());
    expect(page.items.map(({ id }) => id)).toEqual(expectedIds);
    expect(page.total).toBe(query.includes('status=all') ? 2 : 1);
  }

  const privateMode = await app.inject('/api/positions?mode=alert');
  expect(privateMode.statusCode).toBe(403);
  expect(schemas.apiErrorSchema.parse(privateMode.json()).error.code).toBe('FORBIDDEN');

  const failed = schemas.screenerResponseSchema.parse((await app.inject('/api/screener?passed=false')).json());
  expect(failed.rows.map(({ mint }) => mint)).toEqual(['no-pool-mint']);
  const journal = schemas.journalResponseSchema.parse((await app.inject('/api/journal?from_seq=1&limit=1')).json());
  expect(journal).toEqual([]);
  const unknown = schemas.tokenDetailSchema.parse((await app.inject('/api/tokens/no-pool-mint')).json());
  expect(unknown).toMatchObject({ decimals: null, mint_authority_revoked: null, freeze_authority_revoked: null });
});

it('API-002 rejects invalid, repeated, and unknown query parameters and invalid UTC dates', async () => {
  const paths = [
    '/positions?limit=201', '/positions?limit=0', '/positions?limit=', '/positions?offset=-1',
    '/positions?offset=9007199254740992', '/positions?status=closing', '/positions?mode=live',
    '/positions?book=', '/positions?limit=1&limit=2', '/positions?extra=1',
    '/screener?passed=maybe', '/journal?from_seq=0x10', '/journal?limit=1.5', '/proofs/2026-02-30/rows',
  ];
  for (const path of paths) {
    const response = await app.inject(`/api${path}`);
    expect(response.statusCode, path).toBe(400);
    expect(schemas.apiErrorSchema.parse(response.json()).error.code).toBe('BAD_REQUEST');
  }
});

it('API-003 returns typed not-found, upstream, auth, execution and risk errors and redacts internal failures', async () => {
  for (const path of ['/api/books/unknown', '/api/positions/unknown', '/api/tokens/unknown', '/api/unknown']) {
    const response = await app.inject(path);
    expect(response.statusCode).toBe(404);
    expect(schemas.apiErrorSchema.parse(response.json()).error.code).toBe('NOT_FOUND');
  }

  const query = vi.spyOn(db, 'query');
  try {
    for (const [error, status, code, message] of [
      [new Error('Private database details'), 500, 'INTERNAL', 'Internal server error'],
      [new ExternalDataError('Private upstream information'), 503, 'UPSTREAM_UNAVAILABLE', 'Upstream service unavailable'],
      [new AuthError('Private auth information'), 401, 'AUTH_FAILED', 'Authentication failed'],
      [new ExecuteTimeoutError('Private execution information'), 502, 'EXECUTE_FAILED', 'Execution could not be confirmed'],
      [new RiskRejectError('DAILY_BRAKE', 'Private risk information'), 422, 'RISK_REJECT', 'DAILY_BRAKE'],
    ] as const) {
      query.mockRejectedValueOnce(error);
      const response = await app.inject('/api/journal');
      expect(response.statusCode).toBe(status);
      expect(schemas.apiErrorSchema.parse(response.json())).toEqual({ error: { code, message } });
    }
  } finally {
    query.mockRestore();
  }
});

it('API-004 emits CORS permission for WEB_ORIGIN only', async () => {
  const disallowed = ['https://other.example', 'https://dashboard.example.other.example', 'null', undefined];
  for (const requestOrigin of [origin, ...disallowed]) {
    const response = await app.inject({ url: '/api/health', headers: requestOrigin === undefined ? {} : { origin: requestOrigin } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(requestOrigin === origin ? origin : undefined);
  }
  const preflight = await app.inject({
    method: 'OPTIONS', url: '/api/health', headers: { origin, 'access-control-request-method': 'GET' },
  });
  expect(preflight.statusCode).toBe(204);
  expect(preflight.headers['access-control-allow-origin']).toBe(origin);
});

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)
    .map(([key, member]) => `${JSON.stringify(key)}:${canonical(member)}`).join(',')}}`;
}

it('API-005 exposes proof rows in sequence order and reproduces the stored UTC day hash', async () => {
  await withTransaction(db, async (tx) => {
    await append(tx, { at: new Date('2026-12-10T00:00:00.000Z'), kind: 'JOB_FAILED', payload: { z: [true, { b: 2, a: 1 }] } });
    await append(tx, { at: new Date('2026-12-09T23:59:59.999Z'), kind: 'BOOK_RUN', payload: {} });
    await append(tx, { at: new Date('2026-12-11T00:00:00.000Z'), kind: 'BOOK_RUN', payload: {} });
  });
  const expected = [
    { seq: 1, at: now.toISOString(), kind: 'ENTRY_FILLED', book_id: book, position_id: 'paper-open',
      payload: { mode: 'paper', cost_usd: '10.00', detail: { second: 2, first: 1 } } },
    { seq: 2, at: '2026-12-10T00:00:00.000Z', kind: 'JOB_FAILED', book_id: null, position_id: null,
      payload: { z: [true, { b: 2, a: 1 }] } },
  ];
  const hash = (rows: unknown[]) => createHash('sha256').update(rows.map(canonical).join('\n')).digest('hex');
  const storedHash = hash(expected);
  const signature = 'example-signature';
  await db.query(`
    INSERT INTO daily_proofs (day, row_count, first_seq, last_seq, sha256, memo, tx_signature, status, created_at)
    VALUES ('2026-12-10', 2, 1, 2, $1, $2, $3, 'posted', $4),
           ('2026-12-09', 0, NULL, NULL, $5, 'empty proof', NULL, 'pending', $4)
  `, [storedHash, `LTL proof v1 2026-12-10 sha256=${storedHash} rows=2 seq=1-2`, signature, now, hash([])]);

  const proofs = schemas.proofsResponseSchema.parse((await app.inject('/api/proofs')).json());
  expect(proofs.map(({ day }) => day)).toEqual(['2026-12-10', '2026-12-09']);
  expect(proofs[0]).toMatchObject({ first_seq: 1, last_seq: 2, explorer_url: `https://solscan.io/tx/${signature}` });
  const rows = schemas.journalResponseSchema.parse((await app.inject('/api/proofs/2026-12-10/rows')).json());
  expect(rows).toEqual(expected);
  expect(hash(rows)).toBe(proofs[0]?.sha256);
});

it('API-006 reports degraded health when CoinGecko is stale or a source\'s latest call failed, not when a source is unused', async () => {
  const status = async () => ((await app.inject('/api/health')).json() as { status: string }).status;
  expect(await status()).toBe('ok');

  await db.query("INSERT INTO source_health (source, last_error_at, last_error) VALUES ('rpc', $1, 'fixture failure')", [now]);
  expect(await status()).toBe('degraded');
  await db.query("UPDATE source_health SET last_ok_at = $1 WHERE source = 'rpc'", [new Date(now.getTime() + 1)]);
  expect(await status()).toBe('ok');

  await db.query("UPDATE source_health SET last_ok_at = $1 WHERE source = 'coingecko'", [new Date(now.getTime() - 600_001)]);
  expect(await status()).toBe('degraded');
});

it('API-007 screener rows, token details and positions carry the token image_url, or null', async () => {
  const image = 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg?1696527587';
  await db.query('UPDATE tokens SET image_url = $1 WHERE mint = $2', [image, mint]);
  const get = async <T>(path: string) => (await app.inject(`/api${path}`)).json<T>();

  const screener = await get<{ rows: { mint: string; image_url?: unknown }[] }>('/screener');
  expect(screener.rows.map((row) => [row.mint, row.image_url])).toEqual([[mint, image], ['no-pool-mint', null]]);
  expect(await get(`/tokens/${mint}`)).toMatchObject({ image_url: image });
  expect(await get('/tokens/no-pool-mint')).toMatchObject({ image_url: null });
  const positions = await get<{ items: { token: unknown }[] }>('/positions');
  expect(positions.items.map((item) => item.token)).toEqual([{ mint, symbol: 'BONK', name: 'Bonk', image_url: image }]);
  expect(await get('/positions/paper-open')).toMatchObject({ token: { image_url: image } });
});
