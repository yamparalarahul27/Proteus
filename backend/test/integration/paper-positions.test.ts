import { beforeEach, expect, it, vi } from 'vitest';
import { createBookRunner } from '../../src/books/runner.js';
import { getSettings, setSetting } from '../../src/config/settings.js';
import { reportOk } from '../../src/data/health.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { createPositionsRepo } from '../../src/db/repos/positions.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { seed } from '../../src/db/seed.js';
import { enterPaper } from '../../src/execution/paper.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createPositionManager } from '../../src/positions/manager.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { db } from '../support/db.js';
import { entries, hour, pool, start } from '../support/discovery.js';

const book = { id: 'trending-control' };
const mint = 'mint-a';
const candidate = { token_mint: mint, stop_pct: 10, trail_trigger_pct: 10, trail_pct: 5, max_hold_hours: 2 };
const buy = { inputMint: USDC_MINT, outputMint: mint, amountRaw: '19990000', slippageBps: 100 };
const sell = { inputMint: mint, outputMint: USDC_MINT, amountRaw: '2000000', slippageBps: 100 };

beforeEach(async () => {
  await seed(db);
  const market = createMarketRepo(db);
  const pools = ['a', 'b', 'c'].map((id, rank) => ({ ...pool(id), trendingRank: rank + 1 }));
  await market.upsertTokens(pools, start);
  await market.upsertPools(pools, start);
  await market.setMainPools();
  for (const { tokenMint } of pools) {
    await market.setAuthority(tokenMint, { decimals: 6, mintAuthority: null, freezeAuthority: null }, start);
  }
});

function setup() {
  const clock = new FakeClock(start);
  const cg = new FakeCoinGecko();
  const jup = createFakeJupiter({ quote: ({ outputMint }) => ({
    outAmountRaw: outputMint === USDC_MINT ? '17510000' : '2000000', priceImpactPct: d('-0.5'),
  }) });
  return { db, clock, cg, jup, journal: { append }, getSettings: () => getSettings(db),
    broadcast: vi.fn(), notify: vi.fn(), alertHook: vi.fn(), autoHook: vi.fn() };
}

async function openPaper(deps: ReturnType<typeof setup>, overrides: Partial<typeof candidate> = {}, bookId = book.id) {
  const input = { ...candidate, ...overrides };
  const quote = await createFakeJupiter({ quote: { outAmountRaw: '2000000', priceImpactPct: d('-0.5') } })
    .quote({ ...buy, outputMint: input.token_mint });
  return enterPaper({ ...deps, settings: await deps.getSettings() }, {
    book: { id: bookId }, candidate: input, notional: d('19.99'), quote, token: { decimals: 6 },
  });
}

const storedPosition = async (id: string) => (await db.query('SELECT * FROM positions WHERE id = $1', [id])).rows[0];
const fills = async () => (await db.query('SELECT * FROM fills ORDER BY id')).rows;

it('PAPER-002 opens from a passing risk check using the approved quote and publishes after commit', async () => {
  const deps = setup();
  await db.query(`UPDATE books SET enabled = (id = $1), params = params || $2::jsonb`,
    [book.id, JSON.stringify({ ...candidate, top_n: 1 })]);
  await setSetting(db, 'paper_risk_per_trade_usd', 1.999);
  const screen = createScreenRepo(db);
  const run = await screen.createRun(start);
  await screen.insertResults(run.id, [{ token_mint: mint, passed: true, reasons: [] }]);
  await reportOk(db, 'coingecko', start);
  await createRegimeRepo(db, deps.clock).insertSnapshot({
    at: start, state: 'RISK_ON', sol_price: d(101), sol_3d_avg: d(100), breadth_up_pct: d(60), breadth_count: 10,
  });
  const quote = vi.spyOn(deps.jup, 'quote');
  const observed: { events?: string[]; sides?: string[] } = {};
  deps.broadcast.mockImplementation(async () => { observed.events = (await entries()).map(({ kind }) => kind); });
  deps.notify.mockImplementation(async () => { observed.sides = (await fills()).map(({ side }) => side); });

  await createBookRunner(deps).runSlot(start);

  expect(quote).toHaveBeenCalledExactlyOnceWith(buy);
  const [position] = await createPositionsRepo(db).openAndClosing();
  expect(position).toMatchObject({
    id: expect.stringMatching(/^pos_/), book_id: book.id, mode: 'paper', wallet: null, status: 'open', token_mint: mint,
    qty_raw: '2000000', entry_cost_usd: '20', entry_price: '10', stop_price: '9', high_price: '10', last_price: '10',
    trail_trigger_pct: '10', trail_pct: '5', trail_armed: false, trail_price: null, opened_at: start, last_price_at: start,
    closes_by: new Date(start.getTime() + 2 * hour),
  });
  expect(await fills()).toMatchObject([{
    position_id: position!.id, side: 'buy', in_mint: USDC_MINT, out_mint: mint, in_amount_raw: '19990000',
    out_amount_raw: '2000000', usd_value: '19.99', fee_usd: '0.01', price_impact_pct: '-0.5', tx_signature: null, at: start,
  }]);
  expect(await entries()).toMatchObject([
    { kind: 'ENTRY_FILLED', position_id: position!.id, book_id: book.id, at: start, payload: {
      mode: 'paper', token_mint: mint, qty_raw: '2000000', cost_usd: '20', price: '10', impact_pct: '-0.5', tx_signature: null,
    } },
    { kind: 'BOOK_RUN', payload: { candidates: 1, entries: 1, rejects: 0 } },
  ]);
  expect(deps.broadcast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'position.opened' }));
  expect(deps.notify).toHaveBeenCalledTimes(1);
  expect(observed).toEqual({ events: ['ENTRY_FILLED'], sides: ['buy'] });
});

it('PAPER-002 rolls back position and fill when ENTRY_FILLED fails', async () => {
  const deps = setup();
  deps.journal.append = async (tx, entry) => {
    await append(tx, entry);
    throw new Error('journal failure');
  };

  await expect(openPaper(deps)).rejects.toThrow('journal failure');

  expect(await createPositionsRepo(db).openAndClosing()).toEqual([]);
  expect(await fills()).toEqual([]);
  expect(await entries()).toEqual([]);
  expect(deps.broadcast).not.toHaveBeenCalled();
  expect(deps.notify).not.toHaveBeenCalled();
});

it('PAPER-003 enforces one active position per scope, counts closing exposure, and allows re-entry after close', async () => {
  const deps = setup();
  const repo = createPositionsRepo(db);
  const attempts = await Promise.allSettled([openPaper(deps), openPaper(deps)]);
  const [position] = await repo.openAndClosing();
  const id = position!.id;
  expect(attempts).toEqual(expect.arrayContaining([
    expect.objectContaining({ status: 'fulfilled' }),
    expect.objectContaining({ status: 'rejected', reason: expect.objectContaining({ code: '23505' }) }),
  ]));
  await repo.setClosing(id, 'STOP', d(9));
  await expect(openPaper(deps)).rejects.toMatchObject({ code: '23505' });
  await openPaper(deps, {}, 'calm-rise');
  await expect(repo.openCount(book.id, 'paper', null)).resolves.toBe(1);
  await expect(repo.openCost(book.id, 'paper', null)).resolves.toEqual(d(20));
  await expect(repo.holding(book.id, 'paper', null, mint)).resolves.toBe(true);
  await expect(repo.holding(book.id, 'paper', null, 'mint-b')).resolves.toBe(false);
  await repo.closePosition(id, { closed_at: start, exit_proceeds_usd: '18', exit_price: '9', pnl_usd: '-2' });
  await expect(repo.openCount(book.id, 'paper', null)).resolves.toBe(0);
  await expect(repo.openCost(book.id, 'paper', null)).resolves.toEqual(d(0));
  await expect(repo.holding(book.id, 'paper', null, mint)).resolves.toBe(false);
  await expect(openPaper(deps)).resolves.toMatchObject({ book_id: book.id, status: 'open' });
  expect(await fills()).toHaveLength(3);
  expect((await entries()).map(({ kind }) => kind)).toEqual(Array<string>(3).fill('ENTRY_FILLED'));
});

it('POS-004 persists the stop before quoting outside a transaction, then closes using net proceeds', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  const manager = createPositionManager(deps);
  const originalQuote = deps.jup.quote.bind(deps.jup);
  let beforeQuote: unknown;
  const quote = vi.spyOn(deps.jup, 'quote').mockImplementation(async (request) => {
    const connectionsInUse = db.totalCount - db.idleCount;
    beforeQuote = { connectionsInUse, position: await storedPosition(id), kinds: (await entries()).map(({ kind }) => kind) };
    return originalQuote(request);
  });
  deps.cg.setTokenPrices(new Map([[mint, d(9)]]));
  deps.clock.advance(30_000);

  await manager.tick();

  expect(quote).toHaveBeenCalledExactlyOnceWith(sell);
  expect(beforeQuote).toMatchObject({ connectionsInUse: 0, position: { status: 'closing', exit_reason: 'STOP', last_price: '9' },
    kinds: ['ENTRY_FILLED', 'EXIT_TRIGGERED'] });
  expect(await storedPosition(id)).toMatchObject({ status: 'closed', exit_reason: 'STOP', exit_proceeds_usd: '17.5',
    exit_price: '8.75', pnl_usd: '-2.5', closed_at: deps.clock.now() });
  expect((await fills()).slice(1)).toMatchObject([{
    position_id: id, side: 'sell', in_mint: mint, out_mint: USDC_MINT, in_amount_raw: '2000000', out_amount_raw: '17510000',
    usd_value: '17.51', price_impact_pct: '-0.5', fee_usd: '0.01', tx_signature: null, at: deps.clock.now(),
  }]);
  expect((await entries()).slice(1)).toMatchObject([
    { kind: 'EXIT_TRIGGERED', position_id: id, payload: { reason: 'STOP', price: '9' } },
    { kind: 'EXIT_FILLED', position_id: id, payload: {
      mode: 'paper', proceeds_usd: '17.5', price: '8.75', pnl_usd: '-2.5', tx_signature: null,
    } },
  ]);
  expect(deps.broadcast.mock.calls.map(([event]) => event.type)).toEqual(['position.opened', 'position.updated', 'position.closed']);
  expect(deps.notify).toHaveBeenCalledTimes(2);
});

it('POS-004 keeps the position closing and the sell fill absent if the exit journal write rolls back', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  deps.cg.setTokenPrices(new Map([[mint, d(9)]]));
  const journal = { append: async (...args: Parameters<typeof append>) => {
    const row = await append(...args);
    if (row.kind === 'EXIT_FILLED') throw new Error('exit journal failure');
    return row;
  } };
  await expect(createPositionManager({ ...deps, journal }).tick()).rejects.toThrow('exit journal failure');
  expect(await storedPosition(id)).toMatchObject({ status: 'closing', exit_reason: 'STOP', pnl_usd: null });
  expect((await fills()).map(({ side }) => side)).toEqual(['buy']);
  expect((await entries()).map(({ kind }) => kind)).toEqual(['ENTRY_FILLED', 'EXIT_TRIGGERED']);
  await createPositionManager(deps).tick();
  expect(await storedPosition(id)).toMatchObject({ status: 'closed', pnl_usd: '-2.5' });
});

it('POS-004 commits one sell fill when two manager ticks quote the same closing position', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  await createPositionsRepo(db).setClosing(id, 'STOP', d(9));
  const originalQuote = deps.jup.quote.bind(deps.jup);
  let releaseQuotes!: () => void;
  const quotesReady = new Promise<void>((resolve) => { releaseQuotes = resolve; });
  const quote = vi.spyOn(deps.jup, 'quote').mockImplementation(async (request) => {
    if (quote.mock.calls.length === 2) releaseQuotes();
    await quotesReady;
    return originalQuote(request);
  });

  await Promise.all([createPositionManager(deps).tick(), createPositionManager(deps).tick()]);

  expect(quote.mock.calls).toEqual([[sell], [sell]]);
  expect((await fills()).map(({ side }) => side)).toEqual(['buy', 'sell']);
  expect((await entries()).map(({ kind }) => kind)).toEqual(['ENTRY_FILLED', 'EXIT_FILLED']);
  expect(deps.notify).toHaveBeenCalledTimes(2);
});

it('POS-005 journals a failed quote, retains the trigger, then closes on the following tick', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  const quote = vi.spyOn(deps.jup, 'quote').mockRejectedValueOnce(new Error('Jupiter unavailable'));
  deps.cg.setTokenPrices(new Map([[mint, d(9)]]));
  const manager = createPositionManager(deps);

  await manager.tick();
  expect(await storedPosition(id)).toMatchObject({ status: 'closing', exit_reason: 'STOP', closed_at: null });
  expect((await entries()).at(-1)).toMatchObject({ kind: 'EXIT_RETRY', position_id: id, payload: { error: 'Jupiter unavailable' } });
  expect(await fills()).toHaveLength(1);

  deps.cg.setTokenPrices(new Map([[mint, d(11)]]));
  deps.clock.advance(30_000);
  await manager.tick();
  expect(quote.mock.calls).toEqual([[sell], [sell]]);
  expect(await storedPosition(id)).toMatchObject({ status: 'closed', exit_reason: 'STOP', pnl_usd: '-2.5' });
  expect((await entries()).map(({ kind }) => kind)).toEqual(['ENTRY_FILLED', 'EXIT_TRIGGERED', 'EXIT_RETRY', 'EXIT_FILLED']);
});

it('POS-006 retains the last mark timestamp and closes at TIME even without a fresh price', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  const manager = createPositionManager(deps);
  deps.cg.setTokenPrices(new Map([[mint, d('10.25')]]));
  deps.clock.advance(30_000);
  await manager.tick();
  const lastPriceAt = deps.clock.now();
  deps.cg.setTokenPrices(new Map());
  deps.clock.advance(hour);
  await manager.tick();
  expect(await storedPosition(id)).toMatchObject({ status: 'open', last_price: '10.25', last_price_at: lastPriceAt });

  deps.clock.set(new Date(start.getTime() + 2 * hour));
  deps.cg.setError(new Error('CoinGecko unavailable'));
  await manager.tick();
  expect(await storedPosition(id)).toMatchObject({ status: 'closed', exit_reason: 'TIME', last_price: '10.25', last_price_at: lastPriceAt });
  expect((await entries()).slice(1)).toMatchObject([
    { kind: 'EXIT_TRIGGERED', payload: { reason: 'TIME', price: '10.25' } }, { kind: 'EXIT_FILLED' },
  ]);
});

it('POS-007 batches unique active mints and broadcasts only meaningful mark or trail changes', async () => {
  const deps = setup();
  const { id } = await openPaper(deps);
  const other = await openPaper(deps, {}, 'calm-rise');
  const closing = await openPaper(deps, { token_mint: 'mint-b' });
  const closed = await openPaper(deps, { token_mint: 'mint-c' });
  const repo = createPositionsRepo(db);
  await repo.setClosing(closing.id, 'STOP', d(9));
  await repo.setClosing(closed.id, 'STOP', d(9));
  await repo.closePosition(closed.id, { closed_at: start, exit_proceeds_usd: '18', exit_price: '9', pnl_usd: '-2' });
  const prices = vi.spyOn(deps.cg, 'tokenPrices');
  deps.cg.setTokenPrices(new Map([[mint, d('10.009')]]));
  deps.broadcast.mockClear();
  const manager = createPositionManager(deps);

  await manager.tick();
  expect(prices).toHaveBeenCalledExactlyOnceWith([mint, 'mint-b']);
  expect(deps.broadcast.mock.calls.map(([event]) => event.type)).toEqual(['position.closed']);
  expect(await storedPosition(id)).toMatchObject({ last_price: '10.009' });

  deps.cg.setTokenPrices(new Map([[mint, d('10.019009')]]));
  deps.broadcast.mockClear();
  await manager.tick();
  expect(deps.broadcast.mock.calls.map(([event]) => event.type)).toEqual(['position.updated', 'position.updated']);

  deps.cg.setTokenPrices(new Map([[mint, d(11)]]));
  await manager.tick();
  expect(await storedPosition(id)).toMatchObject({ high_price: '11', trail_price: '10.45', trail_armed: true });
  expect((await entries()).filter(({ kind }) => kind === 'TRAIL_ARMED')).toMatchObject(
    [id, other.id].sort().map((position_id) => ({ position_id, payload: { high_price: '11', trail_price: '10.45' } })),
  );
});
