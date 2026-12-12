import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { getSettings, seedSettings, setSetting } from '../../src/config/settings.js';
import { migrate } from '../../src/db/migrate.js';
import { withTransaction } from '../../src/db/pool.js';
import { seed } from '../../src/db/seed.js';
import { append, listJournal, rowsForDay } from '../../src/journal/journal.js';
import { ConfigError } from '../../src/lib/errors.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { createTestPool } from '../support/db-setup.js';
import { db } from '../support/db.js';

const journalClock = new FakeClock(new Date('2026-01-02T00:00:00Z'));

it('DB-001 applies migrations in order, rolls back a failed migration, and reruns safely', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ltl-migrations-'));
  const schema = `migration_${randomUUID().replaceAll('-', '')}`;
  const isolatedDb = createTestPool(process.env.DATABASE_URL_TEST, { options: `-c search_path=${schema}` });

  try {
    await db.query(`CREATE SCHEMA ${schema}`);
    await copyFile(new URL('../../migrations/001_init.sql', import.meta.url), join(directory, '001_init.sql'));
    await writeFile(join(directory, '003_probe_insert.sql'), 'INSERT INTO migration_probe VALUES (42);');
    await writeFile(join(directory, '002_probe_table.sql'), 'CREATE TABLE migration_probe (value int);');

    await Promise.all([migrate(isolatedDb, directory), migrate(isolatedDb, directory)]);
    const firstRun = await isolatedDb.query('SELECT * FROM schema_migrations ORDER BY name');
    expect(firstRun.rows.map((row) => row.name)).toEqual([
      '001_init.sql', '002_probe_table.sql', '003_probe_insert.sql',
    ]);
    await migrate(isolatedDb, directory);
    expect((await isolatedDb.query('SELECT * FROM schema_migrations ORDER BY name')).rows).toEqual(firstRun.rows);
    expect((await isolatedDb.query('SELECT * FROM migration_probe')).rows).toEqual([{ value: 42 }]);

    await writeFile(join(directory, '004_invalid.sql'), 'CREATE TABLE rolled_back (id int); SELECT 1 / 0;');
    await expect(migrate(isolatedDb, directory)).rejects.toThrow(/division by zero/);
    expect((await isolatedDb.query("SELECT to_regclass('rolled_back') AS relation")).rows)
      .toEqual([{ relation: null }]);
    expect((await isolatedDb.query('SELECT * FROM schema_migrations ORDER BY name')).rows).toEqual(firstRun.rows);
  } finally {
    await isolatedDb.end();
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await rm(directory, { recursive: true, force: true });
  }
});

it('CFG-004 seeds every setting and preserves an existing override', async () => {
  await db.query("INSERT INTO settings (key, value) VALUES ('new_pages', '3')");
  await seedSettings(db);
  await seedSettings(db);

  const { rows } = await db.query('SELECT key, value FROM settings');
  expect(Object.fromEntries(rows.map(({ key, value }) => [key, value]))).toEqual({
    discovery_interval_sec: 300,
    trending_pages: 2,
    new_pages: 3,
    track_days: 7,
    regime_interval_sec: 900,
    book_interval_hours: 4,
    book_slot_offset_min: 5,
    positions_interval_sec: 30,
    signal_expiry_interval_sec: 60,
    proof_time_utc: '00:05',
    screen_min_liquidity_usd: 100000,
    screen_min_volume_24h_usd: 50000,
    screen_min_pool_age_days: 3,
    screen_max_price_gap_pct: 2,
    screen_authority_recheck_hours: 24,
    excluded_mints: [
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      'So11111111111111111111111111111111111111112',
      'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
      'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
      'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
      'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v',
    ],
    regime_breadth_min_pct: 50,
    regime_breadth_min_count: 10,
    paper_risk_per_trade_usd: 50,
    paper_max_open_per_book: 10,
    paper_pot_usd: 5000,
    paper_daily_loss_limit_usd: 150,
    live_risk_per_trade_usd: 2,
    live_max_open_per_book: 5,
    live_pot_usd: 100,
    live_daily_loss_limit_usd: 6,
    impact_cap_pct: 1,
    min_notional_usd: 5,
    stale_after_sec: 600,
    slippage_bps: 100,
    tx_fee_usd: 0.01,
    signal_ttl_min: 10,
    kill_switch: false,
    auto_min_sol_lamports: 10000000,
    user_exit_step_pct: 0.5,
    user_stop_floor_pct: 50,
    user_stop_gap_pct: 1,
    user_exit_gap_pct: 2,
    user_trail_trigger_max_pct: 100,
  });
});

it('CFG-005 reads typed settings, updates timestamps, and reports corrupt values', async () => {
  await seedSettings(db);
  await db.query("INSERT INTO settings (key, value) VALUES ('unknown_fixture_key', '5')");
  await db.query("UPDATE settings SET updated_at = '2000-01-01T00:00:00Z' WHERE key = 'kill_switch'");
  await setSetting(db, 'kill_switch', true);
  const settings = await getSettings(db);
  expect(settings).toMatchObject({ kill_switch: true, proof_time_utc: '00:05', tx_fee_usd: 0.01 });
  expect(settings).not.toHaveProperty('unknown_fixture_key');
  const { rows } = await db.query<{ updated: boolean }>(`
    SELECT updated_at > '2000-01-01T00:00:00Z' AS updated FROM settings WHERE key = 'kill_switch'
  `);
  expect(rows).toEqual([{ updated: true }]);

  await db.query('UPDATE settings SET value = $1::jsonb WHERE key = $2', ['"300"', 'discovery_interval_sec']);
  await expect(getSettings(db)).rejects.toThrow(ConfigError);
  await expect(getSettings(db)).rejects.toThrow(/discovery_interval_sec/);
  await db.query("DELETE FROM settings WHERE key = 'kill_switch'");
  await expect(getSettings(db)).rejects.toThrow(/kill_switch/);
});

it('DB-002 seeds three books with the documented params and preserves edits', async () => {
  await seed(db);
  const { rows } = await db.query('SELECT id, name, recipe, live_mode, enabled, params FROM books ORDER BY id');
  expect(rows).toEqual([
    {
      id: 'calm-rise', name: 'Calm Rise', recipe: 'calm-rise', live_mode: 'off', enabled: true,
      params: {
        stop_pct: 8, trail_trigger_pct: 15, trail_pct: 12, max_hold_hours: 168,
        calm_days: 14, avg_days: 3, calm_fraction: 0.3333,
      },
    },
    {
      id: 'steady-climber', name: 'Steady Climber', recipe: 'steady-climber', live_mode: 'off', enabled: true,
      params: { stop_pct: 10, trail_trigger_pct: 20, trail_pct: 15, max_hold_hours: 72, lookback_days: 7 },
    },
    {
      id: 'trending-control', name: 'Trending Control', recipe: 'trending-control', live_mode: 'off', enabled: true,
      params: { stop_pct: 10, trail_trigger_pct: 0, trail_pct: 0, max_hold_hours: 72, top_n: 5 },
    },
  ]);
  expect((await getSettings(db)).book_interval_hours).toBe(4);

  await db.query("UPDATE books SET live_mode = 'alert', enabled = false WHERE id = 'calm-rise'");
  await seed(db);
  expect((await db.query("SELECT live_mode, enabled FROM books WHERE id = 'calm-rise'")).rows)
    .toEqual([{ live_mode: 'alert', enabled: false }]);
  expect((await db.query('SELECT id FROM books')).rowCount).toBe(3);
});

it('JRN-001 appends inside the caller transaction and lists committed rows by sequence', async () => {
  const input = {
    at: journalClock.now(),
    kind: 'BOOK_RUN',
    book_id: 'calm-rise',
    position_id: 'fixture-position',
    payload: { entries: 0 },
  };
  const rollback = new Error('roll back journal fixture');
  await expect(withTransaction(db, async (tx) => {
    const row = await append(tx, input);
    expect(row).toMatchObject(input);
    expect(await listJournal(tx, { fromSeq: 0, limit: 10 })).toEqual([row]);
    expect(await listJournal(db, { fromSeq: 0, limit: 10 })).toEqual([]);
    throw rollback;
  })).rejects.toBe(rollback);
  expect(await listJournal(db, { fromSeq: 0, limit: 10 })).toEqual([]);

  await expect(withTransaction(db, async (tx) => {
    await append(tx, input);
    await expect(tx.query('SELECT 1 / 0')).rejects.toThrow('division by zero');
  })).rejects.toThrow('Transaction rolled back instead of committing');
  expect(await listJournal(db, { fromSeq: 0, limit: 10 })).toEqual([]);

  const [first, second, third] = await withTransaction(db, async (tx) => {
    const first = await append(tx, input);
    const second = await append(tx, {
      at: journalClock.now(),
      kind: 'JOB_FAILED',
      payload: { job: 'fixture', error: 'fixture' },
    });
    const third = await append(tx, input);
    return [first, second, third] as const;
  });
  expect(second).toMatchObject({ book_id: null, position_id: null });
  expect(await listJournal(db, { fromSeq: 0, limit: 10 })).toEqual([first, second, third]);
  expect(await listJournal(db, { fromSeq: first.seq, limit: 1 })).toEqual([second]);
});

it('JRN-001 reads both UTC boundaries regardless of the session time zone', async () => {
  await withTransaction(db, async (tx) => {
    await tx.query("SET LOCAL TIME ZONE 'America/Los_Angeles'");
    await tx.query(`
      INSERT INTO journal (at, kind, payload) VALUES
        ('2026-12-08T23:59:59Z', 'previous-day', '{}'),
        ('2026-12-09T23:59:59Z', 'late', '{}'),
        ('2026-12-09T00:00:00Z', 'midnight', '{}'),
        ('2026-12-10T00:00:00Z', 'next-day', '{}')
    `);
    expect((await rowsForDay(tx, '2026-12-09')).map((row) => row.kind)).toEqual(['late', 'midnight']);
  });
});

it.each([
  ['UPDATE', "UPDATE journal SET kind = 'changed' WHERE seq = $1"],
  ['DELETE', 'DELETE FROM journal WHERE seq = $1'],
])('JRN-002 rejects %s on a journal row', async (_operation, sql) => {
  const row = await withTransaction(db, (tx) => append(tx, { at: journalClock.now(), kind: 'BOOK_RUN', payload: {} }));
  await expect(db.query(sql, [row.seq])).rejects.toThrow('journal is append-only');
  expect(await listJournal(db, { fromSeq: 0, limit: 1 })).toEqual([row]);
});

it('JRN-004 journal.at equals the injected clock time', async () => {
  const instant = new Date('2026-01-02T03:04:05.678Z');
  const clock = new FakeClock(instant);
  const entry = { at: clock.now(), kind: 'BOOK_RUN', payload: { entries: 0 } };
  const row = await withTransaction(db, (tx) => append(tx, entry));

  const [stored] = await listJournal(db, { fromSeq: 0, limit: 1 });
  expect(stored?.at).toEqual(instant);
  expect(await rowsForDay(db, '2026-01-02')).toEqual([row]);
});
