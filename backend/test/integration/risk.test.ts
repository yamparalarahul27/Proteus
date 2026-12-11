import { expect, it, vi } from 'vitest';
import { createBookRunner } from '../../src/books/runner.js';
import { getSettings } from '../../src/config/settings.js';
import { getHealth, reportOk } from '../../src/data/health.js';
import { withTransaction } from '../../src/db/pool.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { seed } from '../../src/db/seed.js';
import { append, listJournal } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { realizedToday } from '../../src/risk/brake.js';
import { checkEntry } from '../../src/risk/checks.js';
import type { EntryMode } from '../../src/risk/limits.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { db } from '../support/db.js';
import { pool } from '../support/discovery.js';

const now = new Date('2026-01-02T00:05:00Z');
const start = '2026-01-02T00:00:00Z';
const tomorrow = '2026-01-03T00:00:00Z';
const book = { id: 'trending-control' };
const otherBook = { id: 'calm-rise' };
const candidate = { token_mint: 'mint-a', stop_pct: 8 };
const paper = { book, candidate, mode: 'paper', wallet: null, tokenDecimals: 5 } as const;

async function refreshEntryInputs(clock: FakeClock) {
  const at = clock.now();
  await reportOk(db, 'coingecko', at);
  const screen = createScreenRepo(db);
  const run = await screen.createRun(at);
  await screen.insertResults(run.id, ['mint-a', 'mint-b', 'mint-c'].map((token_mint) => ({
    token_mint, passed: true, reasons: [],
  })));
  await createRegimeRepo(db, clock).insertSnapshot({
    at, state: 'RISK_ON', sol_price: d(101), sol_3d_avg: d(100), breadth_up_pct: d(60), breadth_count: 10,
  });
}

async function setup() {
  const clock = new FakeClock(now);
  const jup = createFakeJupiter();
  await seed(db);
  const market = createMarketRepo(db);
  const pools = ['a', 'b', 'c'].map((id, rank) => ({ ...pool(id), trendingRank: rank + 1 }));
  await market.upsertTokens(pools, now);
  await market.upsertPools(pools, now);
  await market.setMainPools();
  for (const { tokenMint } of pools) {
    await market.setAuthority(tokenMint, { decimals: 5, mintAuthority: null, freezeAuthority: null }, now);
  }
  await refreshEntryInputs(clock);
  return { db, clock, jup, settings: await getSettings(db), health: { getHealth }, journal: { append } };
}

async function position(id: string, {
  bookId = book.id, mode = 'paper', wallet = null, tokenMint = 'mint-b', status = 'closed',
  cost = '10', pnl = null, closedAt = start,
}: {
  bookId?: string; mode?: EntryMode; wallet?: string | null; tokenMint?: string; status?: 'open' | 'closing' | 'closed';
  cost?: string; pnl?: string | null; closedAt?: string | null;
} = {}) {
  await db.query(`
    INSERT INTO positions (id, book_id, mode, wallet, token_mint, status, entry_cost_usd, pnl_usd, closed_at,
      qty_raw, entry_price, stop_price, trail_trigger_pct, trail_pct, high_price, last_price,
      last_price_at, opened_at, closes_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 10, 9, 0, 0, 10, 10, $10, $10, $11)
  `, [id, bookId, mode, wallet, tokenMint, status, cost, pnl, closedAt, start, tomorrow]);
}

const events = () => listJournal(db, { fromSeq: 0, limit: 100 });

it('RISK-006 brakes on net realized PnL at the limit for the book, mode, and UTC day', async () => {
  const deps = await setup();
  await position('loss', { pnl: '-200.25' });
  await position('gain', { pnl: '50.25' });
  await position('yesterday', { pnl: '-999', closedAt: '2026-01-01T23:59:59.999Z' });
  await position('next-day', { pnl: '-999', closedAt: tomorrow });
  await position('closing', { pnl: '-999', status: 'closing' });
  await position('other-book', { pnl: '-999', bookId: otherBook.id });
  await position('other-mode', { pnl: '-999', mode: 'auto' });
  const quote = vi.spyOn(deps.jup, 'quote');

  await expect(realizedToday(db, { bookId: book.id, mode: 'paper', wallet: null, now })).resolves.toEqual(d(-150));
  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ ok: false, code: 'LOSS_BRAKE' });
  expect(quote).not.toHaveBeenCalled();
  expect(await events()).toMatchObject([
    { kind: 'RISK_REJECT', at: now, book_id: book.id, payload: { code: 'LOSS_BRAKE', token_mint: candidate.token_mint } },
    { kind: 'LOSS_BRAKE_TRIPPED', at: now, book_id: book.id,
      payload: { day: '2026-01-02', realized_pnl_usd: '-150', limit_usd: '150' } },
  ]);
});

it('RISK-006 scopes alert losses by wallet and keeps auto losses book-scoped', async () => {
  const deps = await setup();
  await position('alert-a', { mode: 'alert', wallet: 'wallet-a', pnl: '-6' });
  await position('alert-b', { mode: 'alert', wallet: 'wallet-b', pnl: '-5.99' });
  await position('auto', { mode: 'auto', wallet: 'old-burner', pnl: '-6' });

  await expect(checkEntry(deps, { ...paper, mode: 'alert', wallet: 'wallet-a' }))
    .resolves.toMatchObject({ code: 'LOSS_BRAKE' });
  await expect(checkEntry(deps, { ...paper, mode: 'alert', wallet: 'wallet-b' }))
    .resolves.toMatchObject({ ok: true, notional: d(25) });
  await expect(checkEntry(deps, { ...paper, mode: 'auto', wallet: 'new-burner' }))
    .resolves.toMatchObject({ code: 'LOSS_BRAKE' });
  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ ok: true, notional: d(625) });
});

it('RISK-011 journals once per book, mode and wallet across concurrent checks and starts over at UTC midnight', async () => {
  const deps = await setup();
  await position('first-book-loss', { pnl: '-150' });
  await position('other-book-loss', { bookId: otherBook.id, pnl: '-150' });
  await position('alert-a', { mode: 'alert', wallet: 'wallet-a', pnl: '-6' });
  await position('alert-b', { mode: 'alert', wallet: 'wallet-b', pnl: '-6' });
  await position('auto', { mode: 'auto', wallet: 'wallet-a', pnl: '-6' });
  const targets = [paper, { ...paper, book: otherBook },
    { ...paper, mode: 'alert', wallet: 'wallet-a' }, { ...paper, mode: 'alert', wallet: 'wallet-b' },
    { ...paper, mode: 'auto', wallet: 'wallet-a' }, { ...paper, mode: 'auto', wallet: 'wallet-b' },
  ] as const;
  const results = await Promise.all([...targets, ...targets].map((target) => checkEntry(deps, target)));
  expect(results).toEqual(Array.from({ length: 12 }, () => ({ ok: false, code: 'LOSS_BRAKE', detail: expect.any(String) })));
  const today = await events();
  expect(today.filter((row) => row.kind === 'RISK_REJECT')).toHaveLength(12);
  const trips = today.filter((row) => row.kind === 'LOSS_BRAKE_TRIPPED');
  expect(trips).toHaveLength(targets.length);
  expect(trips).toEqual(expect.arrayContaining(targets.map((target) => expect.objectContaining({
    book_id: target.book.id, payload: expect.objectContaining({ day: '2026-01-02', mode: target.mode, wallet: target.wallet }),
  }))));

  deps.clock.set(new Date(tomorrow));
  await refreshEntryInputs(deps.clock);
  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ ok: true });
  await position('next-day-loss', { pnl: '-151', closedAt: tomorrow });
  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ code: 'LOSS_BRAKE' });
  expect((await events()).filter((row) => row.kind === 'LOSS_BRAKE_TRIPPED' && row.book_id === book.id && row.payload.mode === 'paper')
    .map((row) => row.payload.day))
    .toEqual(['2026-01-02', '2026-01-03']);
});

it('RISK-011 records a scoped trip when the journal has an older event without mode or wallet', async () => {
  const deps = await setup();
  await position('loss', { pnl: '-150' });
  await withTransaction(db, (tx) => append(tx, {
    at: now, book_id: book.id, kind: 'LOSS_BRAKE_TRIPPED', payload: { day: '2026-01-02', realized_pnl_usd: '-150', limit_usd: '150' },
  }));

  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ code: 'LOSS_BRAKE' });
  expect((await events()).at(-1)).toMatchObject({ kind: 'LOSS_BRAKE_TRIPPED', payload: { mode: 'paper', wallet: null } });
});

it('RISK-006 rolls back the reject and daily trip together if journaling fails', async () => {
  const deps = await setup();
  await position('loss', { pnl: '-150' });
  const failingAppend: typeof append = async (tx, entry) => {
    const row = await append(tx, entry);
    if (entry.kind === 'LOSS_BRAKE_TRIPPED') throw new Error('Fixture journal failure');
    return row;
  };

  await expect(checkEntry({ ...deps, journal: { append: failingAppend } }, paper)).rejects.toThrow('Fixture journal failure');
  expect(await events()).toEqual([]);
  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ code: 'LOSS_BRAKE' });
  expect((await events()).map((row) => row.kind)).toEqual(['RISK_REJECT', 'LOSS_BRAKE_TRIPPED']);
});

type RiskFixture = Awaited<ReturnType<typeof setup>>;

const rejectCases: [string, (deps: RiskFixture) => unknown][] = [
  ['KILL_SWITCH', ({ settings }) => { settings.kill_switch = true; }],
  ['STALE_DATA', () => db.query("DELETE FROM source_health WHERE source = 'coingecko'")],
  ['LOSS_BRAKE', () => position('loss', { pnl: '-150' })],
  ['NO_SLOT', ({ settings }) => {
    settings.paper_max_open_per_book = 1;
    return position('last-slot', { status: 'closing' });
  }],
  ['ALREADY_HOLDING', () => position('held', { status: 'closing', tokenMint: candidate.token_mint })],
  ['POT_FULL', () => position('cost', { status: 'closing', cost: '4995.01' })],
  ['TOO_SMALL', ({ settings }) => { settings.paper_risk_per_trade_usd = 0.1; }],
  ['QUOTE_FAILED', ({ jup }) => vi.spyOn(jup, 'quote').mockRejectedValue(new Error('Fixture quote failure'))],
  ['IMPACT_TOO_HIGH', (deps) => { deps.jup = createFakeJupiter({ quote: { priceImpactPct: d('-1.01') } }); }],
];

it.each(rejectCases)('RISK-008 journals %s with the same detail and token returned by checkEntry', async (code, arrange) => {
  const deps = await setup();
  await arrange(deps);

  const result = await checkEntry(deps, paper);

  expect(result).toMatchObject({ ok: false, code, detail: expect.any(String) });
  if (result.ok) throw new Error('Expected a risk reject');
  expect((await events()).filter((row) => row.kind === 'RISK_REJECT')).toMatchObject([{
    at: now, book_id: book.id, payload: { token_mint: candidate.token_mint, code, detail: result.detail },
  }]);
});

it('RISK-008 scopes open exposure by book and mode, and by wallet for alert', async () => {
  const deps = await setup();
  const tokenMint = candidate.token_mint;
  await position('alert', { mode: 'alert', wallet: 'wallet-a', tokenMint, status: 'closing', cost: '100' });
  await position('other-book', { bookId: otherBook.id, tokenMint, status: 'open', cost: '5000' });
  await position('auto', { mode: 'auto', wallet: 'old-burner', tokenMint, status: 'open', cost: '100' });
  await position('closed', { tokenMint, cost: '5000' });

  await expect(checkEntry(deps, paper)).resolves.toMatchObject({ ok: true, notional: d(625) });
  await expect(checkEntry(deps, { ...paper, mode: 'alert', wallet: 'wallet-b' }))
    .resolves.toMatchObject({ ok: true, notional: d(25) });
  await expect(checkEntry(deps, { ...paper, mode: 'alert', wallet: 'wallet-a' }))
    .resolves.toMatchObject({ code: 'ALREADY_HOLDING' });
  await expect(checkEntry(deps, { ...paper, mode: 'alert', wallet: 'wallet-a', candidate: { ...candidate, token_mint: 'mint-b' } }))
    .resolves.toMatchObject({ code: 'POT_FULL' });
  await expect(checkEntry(deps, { ...paper, mode: 'auto', wallet: 'new-burner' }))
    .resolves.toMatchObject({ code: 'ALREADY_HOLDING' });
});

async function paperRunner(deps: RiskFixture) {
  await db.query('UPDATE books SET enabled = (id = $1)', [book.id]);
  return createBookRunner({
    db, cg: new FakeCoinGecko(), clock: deps.clock, journal: deps.journal, jup: deps.jup,
    getSettings: () => deps.settings,
  });
}

it.each(['NO_SLOT', 'LOSS_BRAKE'])('RISK-008 ends the paper candidate loop after %s', async (code) => {
  const deps = await setup();
  if (code === 'NO_SLOT') {
    deps.settings.paper_max_open_per_book = 1;
    await position('last-slot', { status: 'closing' });
  } else {
    await position('loss', { pnl: '-150' });
  }
  const quote = vi.spyOn(deps.jup, 'quote');
  const runner = await paperRunner(deps);

  await runner.runSlot(now);

  const rows = await events();
  expect(rows.filter((row) => row.kind === 'RISK_REJECT')).toMatchObject([{
    book_id: book.id, payload: { token_mint: 'mint-a', code },
  }]);
  expect(rows.at(-1)).toMatchObject({ kind: 'BOOK_RUN', payload: { candidates: 3, entries: 0, rejects: 1 } });
  expect(quote).not.toHaveBeenCalled();
});

it('RISK-008 continues after a nonterminal reject and fills the passing candidates', async () => {
  const deps = await setup();
  await position('held', { tokenMint: 'mint-a', status: 'open' });
  const originalQuote = deps.jup.quote.bind(deps.jup);
  const quote = vi.spyOn(deps.jup, 'quote').mockImplementation((request) => {
    expect(db.totalCount - db.idleCount).toBe(0);
    return originalQuote(request);
  });
  const runner = await paperRunner(deps);

  await runner.runSlot(now);

  expect(quote.mock.calls.map(([request]) => [request.outputMint, request.amountRaw]))
    .toEqual([['mint-b', '500000000'], ['mint-c', '500000000']]);
  expect(await events()).toMatchObject([
    { kind: 'RISK_REJECT', payload: { token_mint: 'mint-a', code: 'ALREADY_HOLDING' } },
    { kind: 'ENTRY_FILLED', payload: { token_mint: 'mint-b' } },
    { kind: 'ENTRY_FILLED', payload: { token_mint: 'mint-c' } },
    { kind: 'BOOK_RUN', payload: { candidates: 3, entries: 2, rejects: 1 } },
  ]);
  expect((await db.query('SELECT token_mint FROM positions ORDER BY token_mint')).rows)
    .toEqual(['mint-a', 'mint-b', 'mint-c'].map((token_mint) => ({ token_mint })));
  expect((await db.query('SELECT side FROM fills')).rows).toEqual([{ side: 'buy' }, { side: 'buy' }]);
});

it('RISK-010 rejects the runner’s expired decision inputs after newer database rows arrive', async () => {
  const deps = await setup();
  const originalQuote = deps.jup.quote.bind(deps.jup);
  const quote = vi.spyOn(deps.jup, 'quote').mockImplementationOnce(async (request) => {
    deps.clock.set(new Date(now.getTime() + 1_801_000));
    await refreshEntryInputs(deps.clock);
    return originalQuote(request);
  });
  const runner = await paperRunner(deps);

  await runner.runSlot(now);

  expect(quote).toHaveBeenCalledTimes(1);
  expect((await events()).filter((row) => row.kind === 'RISK_REJECT').map((row) => row.payload)).toEqual(
    ['mint-b', 'mint-c'].map((token_mint) => ({
      token_mint, code: 'STALE_DATA', detail: expect.stringMatching(/screen run.*regime snapshot/i),
    })),
  );
  expect((await events()).filter(({ kind }) => kind === 'ENTRY_FILLED')).toMatchObject([
    { payload: { token_mint: 'mint-a' } },
  ]);
  await expect(checkEntry(deps, { ...paper, candidate: { ...candidate, token_mint: 'mint-b' } }))
    .resolves.toMatchObject({ ok: true });
});
