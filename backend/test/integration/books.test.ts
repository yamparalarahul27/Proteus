import { afterEach, expect, it, vi } from 'vitest';
import { createBookRunner, type TryEnter } from '../../src/books/runner.js';
import { getSettings, setSetting } from '../../src/config/settings.js';
import type { Candle } from '../../src/data/coingecko/client.js';
import * as sourceHealth from '../../src/data/health.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { seed } from '../../src/db/seed.js';
import { append, listJournal } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { db } from '../support/db.js';
import { day, pool } from '../support/discovery.js';

const now = new Date('2026-01-01T00:06:00Z');
const slot = new Date('2026-01-01T00:05:00Z');

afterEach(() => vi.restoreAllMocks());

async function setup() {
  const clock = new FakeClock(now);
  const cg = new FakeCoinGecko();
  const market = createMarketRepo(db);
  const screen = createScreenRepo(db);
  const rows = [
    { ...pool('a'), trendingRank: 4 },
    { ...pool('b'), trendingRank: 2 },
    { ...pool('c'), trendingRank: 1 },
    { ...pool('d'), trendingRank: 3 },
    { ...pool('filtered'), trendingRank: 1 },
  ].map((row) => ({ ...row, priceUsd: d(200), priceChange24hPct: d(1) }));

  await seed(db);
  await market.upsertTokens(rows, now);
  await market.upsertPools(rows, now);
  await market.setMainPools();
  const oldScreen = await screen.createRun(new Date(now.getTime() - day));
  await screen.insertResults(oldScreen.id, [{ token_mint: 'mint-filtered', passed: true, reasons: [] }]);
  const latestScreen = await screen.createRun(now);
  await screen.insertResults(latestScreen.id, rows.map(({ tokenMint }) => ({
    token_mint: tokenMint, passed: tokenMint !== 'mint-filtered', reasons: [],
  })));

  return { db, cg, clock, getSettings: () => getSettings(db), journal: { append } };
}

async function trendingOnly() {
  await db.query("UPDATE books SET enabled = (id = 'trending-control')");
}

const runs = async () => (await db.query(
  'SELECT book_id, slot, ran_at, candidates, entries, rejects FROM book_runs ORDER BY book_id, slot',
)).rows;
const bookEvents = async () => (await listJournal(db, { fromSeq: 0, limit: 20 }))
  .map(({ at, kind, book_id, payload }) => ({ at, kind, book_id, payload }));

it('BOOK-006 skips a completed book slot on a fresh runner and accepts a new UTC slot', async () => {
  const deps = await setup();
  await trendingOnly();
  const tryEnter = vi.fn<TryEnter>().mockResolvedValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);
  await createBookRunner({ ...deps, tryEnter }).runSlot(new Date(slot));

  expect(tryEnter).toHaveBeenCalledTimes(4);
  expect(await runs()).toEqual([{
    book_id: 'trending-control', slot, ran_at: now, candidates: 4, entries: 4, rejects: 0,
  }]);
  expect(await bookEvents()).toHaveLength(1);

  const laterSlot = new Date('2026-01-01T04:05:00Z');
  deps.clock.set(laterSlot);
  await createBookRunner({ ...deps, tryEnter }).runSlot(laterSlot);
  expect(tryEnter).toHaveBeenCalledTimes(8);
  expect((await runs()).map((row) => row.slot)).toEqual([slot, laterSlot]);
  expect(await bookEvents()).toHaveLength(2);
});

it('BOOK-006 claims a slot once when runners overlap', async () => {
  const deps = await setup();
  await trendingOnly();
  const tryEnter = vi.fn<TryEnter>().mockResolvedValue({ reject: 'NO_SLOT' });
  await Promise.all([
    createBookRunner({ ...deps, tryEnter }).runSlot(slot),
    createBookRunner({ ...deps, tryEnter }).runSlot(slot),
  ]);
  expect(tryEnter).toHaveBeenCalledTimes(1);
  expect(await runs()).toHaveLength(1);
  expect(await bookEvents()).toHaveLength(1);
});

it('BOOK-006 skips a claimed book and still runs the next enabled book for the slot', async () => {
  const deps = await setup();
  await trendingOnly();
  await db.query("UPDATE books SET enabled = true WHERE id = 'calm-rise'");
  await db.query(`
    INSERT INTO book_runs (book_id, slot, ran_at, candidates, entries, rejects)
    VALUES ('calm-rise', $1, $2, 2, 1, 1)
  `, [slot, now]);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv');
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(fetch).not.toHaveBeenCalled();
  expect(tryEnter.mock.calls.map(([, { book }]) => book.id)).toEqual(Array<string>(4).fill('trending-control'));
  expect((await runs()).map((row) => [row.book_id, row.entries])).toEqual([['calm-rise', 1], ['trending-control', 4]]);
  expect((await bookEvents()).map(({ book_id }) => book_id)).toEqual(['trending-control']);
});

// seedTradingInputs makes the newest regime snapshot RISK_ON at `now`.
const riskOn = { regime: 'RISK_ON', regime_at: now.toISOString() };

async function seedTradingInputs({ cg, clock }: Awaited<ReturnType<typeof setup>>) {
  const regime = createRegimeRepo(db, clock);
  const fields = { sol_price: d(102), sol_3d_avg: d(100), breadth_up_pct: d(60), breadth_count: 10 };
  await regime.insertSnapshot({ ...fields, at: new Date(now.getTime() - day), state: 'RISK_OFF' });
  await regime.insertSnapshot({ ...fields, at: now, state: 'RISK_ON' });

  for (const [id, growth, range] of [['a', 1, 1], ['b', 2, 2], ['c', 3, 6], ['d', 4, 8]] as const) {
    const candles: Candle[] = Array.from({ length: 15 }, (_, i) => {
      const close = d(100 + i * growth);
      return {
        ts: new Date(Date.UTC(2025, 11, 18 + i)), open: close, close,
        high: close.plus(range), low: close, volumeUsd: d(50_000),
      };
    });
    // A sharp partial-day drop would remove these candidates if included in the recipe.
    candles[14] = { ...candles[14]!, close: d(1) };
    cg.setPoolOhlcv(`pool-${id}`, 'day', candles);
    if (id === 'a') {
      for (const { ts, open, high, low, close, volumeUsd } of candles.slice(0, -1)) {
        await db.query(`
          INSERT INTO candles (pool_address, timeframe, ts, open, high, low, close, volume_usd, fetched_at)
          VALUES ('pool-a', 'day', $1, $2, $3, $4, $5, $6, $7)
        `, [ts, open.toFixed(), high.toFixed(), low.toFixed(), close.toFixed(), volumeUsd.toFixed(), now]);
      }
    }
  }
}

it.each(['NO_SLOT', 'LOSS_BRAKE'])('BOOK-007 tries ranked paper candidates, stops on %s, and records per-book totals', async (stopCode) => {
  const deps = await setup();
  await seedTradingInputs(deps);
  await setSetting(db, 'paper_max_open_per_book', 2);
  await db.query(`
    UPDATE books SET params = params || '{"top_n": 3, "stop_pct": 11}'::jsonb, live_mode = 'alert'
    WHERE id = 'trending-control'
  `);
  const poolOhlcv = deps.cg.poolOhlcv.bind(deps.cg);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv').mockImplementation(async (...args) => {
    expect(db.totalCount - db.idleCount).toBe(0);
    return poolOhlcv(...args);
  });
  const tryEnter = vi.fn<TryEnter>().mockImplementation(async (candidate, ctx) => {
    expect(db.totalCount - db.idleCount).toBe(0);
    expect(ctx).toMatchObject({ slot, mode: 'paper', settings: { paper_max_open_per_book: 2 } });
    expect(candidate.pool.address).toBe(candidate.token_mint.replace('mint-', 'pool-'));
    if (ctx.book.id === 'calm-rise' && candidate.token_mint === 'mint-a') return { reject: 'ALREADY_HOLDING' };
    if (ctx.book.id === 'steady-climber' && candidate.token_mint === 'mint-c') return { reject: stopCode };
    if (ctx.book.id === 'trending-control') {
      expect(candidate.stop_pct).toBe(11);
      if (candidate.token_mint === 'mint-d') return { reject: 'ALREADY_HOLDING' };
    }
    return 'entered';
  });

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(tryEnter.mock.calls.map(([{ token_mint }, { book }]) => [book.id, token_mint])).toEqual([
    ['calm-rise', 'mint-a'], ['calm-rise', 'mint-b'],
    ['steady-climber', 'mint-d'], ['steady-climber', 'mint-c'],
    ['trending-control', 'mint-c'], ['trending-control', 'mint-b'], ['trending-control', 'mint-d'],
  ]);
  expect(fetch.mock.calls).toEqual(['b', 'c', 'd'].map((id) => [`pool-${id}`, 'day', 30]));
  const counts = [
    { book_id: 'calm-rise', candidates: 2, entries: 1, rejects: 1 },
    { book_id: 'steady-climber', candidates: 4, entries: 1, rejects: 1 },
    { book_id: 'trending-control', candidates: 3, entries: 2, rejects: 1 },
  ];
  expect(await runs()).toEqual(counts.map((row) => ({ ...row, slot, ran_at: now })));
  expect(await bookEvents()).toEqual(counts.map(({ book_id, ...row }) => ({
    at: now, kind: 'BOOK_RUN', book_id, payload: { ...row, slot: slot.toISOString(), candle_failures: 0, ...riskOn },
  })));
});

it('BOOK-007 runs Trending Control without requesting candles when it is the only enabled book', async () => {
  const deps = await setup();
  await trendingOnly();
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv');
  deps.cg.setError(new Error('unexpected candle request'));
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(fetch).not.toHaveBeenCalled();
  expect(tryEnter.mock.calls.map(([candidate]) => candidate.token_mint)).toEqual(['mint-c', 'mint-b', 'mint-d', 'mint-a']);
});

it('BOOK-007 rolls back the counts and BOOK_RUN together when journaling fails', async () => {
  const deps = await setup();
  await trendingOnly();
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');
  const failingAppend: typeof append = async (tx, entry) => {
    await append(tx, entry);
    throw new Error('journal fixture failure');
  };

  await expect(createBookRunner({ ...deps, tryEnter, journal: { append: failingAppend } }).runSlot(slot))
    .rejects.toThrow('journal fixture failure');

  expect(await runs()).toEqual([{
    book_id: 'trending-control', slot, ran_at: now, candidates: 0, entries: 0, rejects: 0,
  }]);
  expect(await bookEvents()).toEqual([]);
  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);
  expect(tryEnter).toHaveBeenCalledTimes(4);
});

it.each([
  { failedPools: ['pool-b'], steadyMints: ['mint-d', 'mint-c', 'mint-a'], healthWriteFails: false },
  { failedPools: ['pool-b', 'pool-c'], steadyMints: ['mint-d', 'mint-a'], healthWriteFails: false },
  { failedPools: ['pool-b'], steadyMints: ['mint-d', 'mint-c', 'mint-a'], healthWriteFails: true },
])('BOOK-009 skips tokens with failed candles and completes the slot ($failedPools, health write fails: $healthWriteFails)', async ({
  failedPools, steadyMints, healthWriteFails,
}) => {
  const deps = await setup();
  await seedTradingInputs(deps);
  const poolOhlcv = deps.cg.poolOhlcv.bind(deps.cg);
  const fetch = vi.spyOn(deps.cg, 'poolOhlcv').mockImplementation(async (...args) => {
    if (failedPools.includes(args[0])) throw new Error('candle fixture failed https://example.invalid/candles');
    return poolOhlcv(...args);
  });
  const report = vi.spyOn(sourceHealth, 'reportError');
  if (healthWriteFails) report.mockRejectedValueOnce(new Error('health fixture failed'));
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(fetch.mock.calls.map(([address]) => address)).toEqual(['pool-b', 'pool-c', 'pool-d']);
  expect(tryEnter.mock.calls.map(([candidate, ctx]) => [ctx.book.id, candidate.token_mint])).toEqual([
    ['calm-rise', 'mint-a'],
    ...steadyMints.map((mint) => ['steady-climber', mint]),
    ...['mint-c', 'mint-b', 'mint-d', 'mint-a'].map((mint) => ['trending-control', mint]),
  ]);
  expect(report).toHaveBeenCalledTimes(1);
  const { rows } = await db.query('SELECT source, last_error_at, last_error FROM source_health');
  expect(rows).toEqual(healthWriteFails ? [] : [{
    source: 'coingecko', last_error_at: now, last_error: 'candle fixture failed [redacted URL]',
  }]);
  const counts = [
    { book_id: 'calm-rise', candidates: 1, entries: 1, rejects: 0 },
    { book_id: 'steady-climber', candidates: steadyMints.length, entries: steadyMints.length, rejects: 0 },
    { book_id: 'trending-control', candidates: 4, entries: 4, rejects: 0 },
  ];
  expect(await runs()).toEqual(counts.map((row) => ({ ...row, slot, ran_at: now })));
  expect(await bookEvents()).toEqual(counts.map(({ book_id, ...row }) => ({
    at: now, kind: 'BOOK_RUN', book_id,
    payload: {
      ...row, slot: slot.toISOString(), candle_failures: book_id === 'trending-control' ? 0 : failedPools.length, ...riskOn,
    },
  })));
});

it('BOOK-010 records partial counts and the sanitized entry error, then runs the next books', async () => {
  const deps = await setup();
  await seedTradingInputs(deps);
  await db.query(`UPDATE books SET params = params || '{"calm_fraction": 1}'::jsonb WHERE id = 'calm-rise'`);
  const tryEnter = vi.fn<TryEnter>().mockImplementation((candidate, ctx) => {
    if (ctx.book.id === 'calm-rise' && candidate.token_mint === 'mint-b') return { reject: 'ALREADY_HOLDING' };
    if (ctx.book.id === 'calm-rise' && candidate.token_mint === 'mint-c') {
      throw new Error('entry fixture failed https://example.invalid/entry api_key=fixture-placeholder');
    }
    return 'entered';
  });

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(tryEnter.mock.calls.filter(([, ctx]) => ctx.book.id === 'calm-rise').map(([candidate]) => candidate.token_mint))
    .toEqual(['mint-a', 'mint-b', 'mint-c']);
  const counts = [
    { book_id: 'calm-rise', candidates: 4, entries: 1, rejects: 1 },
    { book_id: 'steady-climber', candidates: 4, entries: 4, rejects: 0 },
    { book_id: 'trending-control', candidates: 4, entries: 4, rejects: 0 },
  ];
  expect(await runs()).toEqual(counts.map((row) => ({ ...row, slot, ran_at: now })));
  expect(await bookEvents()).toEqual(counts.map(({ book_id, ...row }) => ({
    at: now, kind: 'BOOK_RUN', book_id, payload: {
      ...row, slot: slot.toISOString(), candle_failures: 0, ...riskOn,
      ...(book_id === 'calm-rise' ? { error: 'entry fixture failed [redacted URL] [redacted credential]' } : {}),
    },
  })));
});

it('BOOK-010 records a recipe failure with zero counts and still runs Trending Control', async () => {
  const deps = await setup();
  await seedTradingInputs(deps);
  await db.query(`UPDATE books SET params = '{}'::jsonb WHERE id = 'steady-climber'`);
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);

  expect(await bookEvents()).toMatchObject([
    { book_id: 'calm-rise', payload: { candidates: 2, entries: 2, rejects: 0 } },
    { book_id: 'steady-climber', payload: { candidates: 0, entries: 0, rejects: 0, error: 'Invalid recipe params for book steady-climber' } },
    { book_id: 'trending-control', payload: { candidates: 4, entries: 4, rejects: 0 } },
  ]);
});

it('BOOK-011 records the regime each book saw, and RISK_OFF with a null time when no snapshot exists', async () => {
  const deps = await setup();
  await trendingOnly();
  const tryEnter = vi.fn<TryEnter>().mockReturnValue('entered');

  await createBookRunner({ ...deps, tryEnter }).runSlot(slot);
  expect((await bookEvents()).at(-1)).toMatchObject({ payload: { regime: 'RISK_OFF', regime_at: null } });

  const snapshotAt = new Date(now.getTime() - 60_000);
  await createRegimeRepo(db, deps.clock).insertSnapshot({
    sol_price: d(102), sol_3d_avg: d(100), breadth_up_pct: d(60), breadth_count: 10, at: snapshotAt, state: 'RISK_ON',
  });
  const laterSlot = new Date('2026-01-01T04:05:00Z');
  deps.clock.set(laterSlot);
  await createBookRunner({ ...deps, tryEnter }).runSlot(laterSlot);
  expect((await bookEvents()).at(-1)).toMatchObject({ payload: { regime: 'RISK_ON', regime_at: snapshotAt.toISOString() } });
});
