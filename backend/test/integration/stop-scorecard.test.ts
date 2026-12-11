import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { getSettings } from '../../src/config/settings.js';
import { apiErrorSchema, positionDetailSchema, stopScorecardSchema, type StopScorecard } from '../../src/contract/schemas.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { withTransaction } from '../../src/db/pool.js';
import { seed } from '../../src/db/seed.js';
import { enterPaper } from '../../src/execution/paper.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createPositionManager } from '../../src/positions/manager.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { env } from '../support/api.js';
import { db } from '../support/db.js';
import { fill, opened, seedStop, trigger } from '../support/stops.js';

const asOf = new Date('2026-12-11T00:05:00.000Z');
const book = 'trending-control';
let app: ReturnType<typeof buildServer>;

beforeEach(async () => {
  await seed(db);
  app = buildServer({ deps: { db, clock: new FakeClock(asOf) }, env });
});

afterEach(async () => {
  await app?.close();
});

async function scorecard(bookId = book, query = ''): Promise<StopScorecard> {
  const response = await app.inject(`/api/books/${bookId}/stop-scorecard${query}`);
  expect(response.statusCode, response.body).toBe(200);
  const body: unknown = response.json();
  const card = stopScorecardSchema.parse(body);
  expect(card).toEqual(body);
  return card;
}

const at = (time: string) => new Date(`2026-12-10T${time}.000Z`);
const ids = (card: StopScorecard) => card.cases.items.map((row) => row.position_id);
const states = (card: StopScorecard) => card.cases.items.map((row) => row.outcome.state);
const empty = JSON.parse(readFileSync(new URL('../../src/contract/fixtures/stop-scorecard-empty.json', import.meta.url), 'utf8'));

it('STOPCARD-003 returns 200 for each of the three books, an empty card for a book without stops and 404 for an unknown book', async () => {
  await seedStop({ id: 'pos_over' });
  for (const id of ['calm-rise', 'steady-climber']) {
    expect(await scorecard(id)).toEqual({ ...empty, book_id: id, as_of: asOf.toISOString() });
  }
  expect(await scorecard(book)).toMatchObject({
    method: 'paper-fixed-stop-v1', book_id: book, as_of: asOf.toISOString(), first_trigger_at: trigger.toISOString(),
    summary: { triggered: 1, closed: 1, over_budget: 1, worst_over_budget: { position_id: 'pos_over' } },
    cases: { total: 1, limit: 50, offset: 0 },
  });

  const unknown = await app.inject('/api/books/unknown/stop-scorecard');
  expect(unknown.statusCode).toBe(404);
  expect(apiErrorSchema.parse(unknown.json()).error.code).toBe('NOT_FOUND');
});

it('STOPCARD-003 rejects invalid pagination and keeps totals on a page past the end', async () => {
  await seedStop({ id: 'pos_over' });
  for (const query of ['limit=0', 'limit=201', 'limit=', 'limit=abc', 'offset=-1', 'offset=1.5', 'limit=1&limit=2', 'extra=1']) {
    const response = await app.inject(`/api/books/${book}/stop-scorecard?${query}`);
    expect(response.statusCode, query).toBe(400);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe('BAD_REQUEST');
  }
  const past = await scorecard(book, '?limit=200&offset=5');
  expect(past.cases).toEqual({ items: [], total: 1, limit: 200, offset: 5 });
  expect(past.summary).toMatchObject({ triggered: 1, worst_over_budget: { position_id: 'pos_over' } });
});

it('STOPCARD-003 keeps closing and incomplete stops in totals, excludes other records and pages in a stable order', async () => {
  await seedStop({ id: 'pos_over' });
  await seedStop({ id: 'pos_pending', triggeredAt: at('23:58:00'), closedAt: null, retries: 2 });
  await seedStop({ id: 'pos_legacy', triggeredAt: at('23:57:00'), closedAt: at('23:57:30'), outRaw: null });
  await seedStop({ id: 'pos_within', triggeredAt: at('23:56:00'), closedAt: at('23:56:02'), outRaw: '90500000' });
  await seedStop({ id: 'pos_tie_b', triggeredAt: at('23:55:00'), closedAt: at('23:55:01'), outRaw: '90500000' });
  await seedStop({ id: 'pos_tie_a', triggeredAt: at('23:55:00'), closedAt: at('23:55:01'), outRaw: '90500000' });
  await seedStop({ id: 'pos_no_trigger', triggeredAt: null, closedAt: at('23:54:00') });
  const early = new Date('2026-12-09T00:00:00.000Z');
  await seedStop({ id: 'pos_trail', reason: 'TRAIL', triggeredAt: early });
  await seedStop({ id: 'pos_time', reason: 'TIME', triggeredAt: early });
  await seedStop({ id: 'pos_alert', mode: 'alert', wallet: 'wallet-a', triggeredAt: early, outRaw: '50000000' });
  await seedStop({ id: 'pos_auto', mode: 'auto', wallet: 'burner-wallet', triggeredAt: early, outRaw: '50000000' });
  await seedStop({ id: 'pos_paper_wallet', wallet: 'wallet-b', triggeredAt: early, outRaw: '50000000' });
  await seedStop({ id: 'pos_calm', book: 'calm-rise', triggeredAt: early, outRaw: '50000000' });

  const order = ['pos_over', 'pos_pending', 'pos_legacy', 'pos_within', 'pos_tie_a', 'pos_tie_b', 'pos_no_trigger'];
  const card = await scorecard();
  expect(ids(card)).toEqual(order);
  expect(states(card)).toEqual(['resolved', 'unresolved', 'incomplete', 'resolved', 'resolved', 'resolved', 'incomplete']);
  expect(card.summary).toMatchObject({ triggered: 7, closed: 6, unresolved: 1, within_budget: 3, over_budget: 1, incomplete: 2 });
  expect(card.first_trigger_at).toBe(at('23:55:00').toISOString());
  expect(card.cases.items[1]).toMatchObject({ retry_count: 2, planned_loss_usd: '10.01', trigger_price: '0.088' });
  expect(card.cases.items[3]?.outcome).toMatchObject({ shortfall_usd: '-0.49', within_budget: true });
  expect(card.cases.items[6]).toMatchObject({ triggered_at: null, trigger_seq: null, planned_loss_usd: '10.01' });

  const pages = [];
  for (let offset = 0; offset < 9; offset += 3) pages.push(...ids(await scorecard(book, `?limit=3&offset=${offset}`)));
  expect(pages).toEqual(order);
  const middle = await scorecard(book, '?limit=2&offset=2');
  expect(ids(middle)).toEqual(['pos_legacy', 'pos_within']);
  expect(middle.summary).toEqual(card.summary);
  expect(middle.summary.worst_over_budget).toEqual(card.cases.items[0]);
  expect(middle.summary.worst_over_budget?.outcome).toMatchObject({ shortfall_usd: '3.01', shortfall_pct_of_entry: '3.01' });

  expect(await scorecard('calm-rise')).toMatchObject({ summary: { triggered: 1 }, cases: { items: [{ position_id: 'pos_calm' }] } });
});

it('STOPCARD-003 counts a new retry on a closing stop without a status change', async () => {
  await seedStop({ id: 'pos_pending', closedAt: null, retries: 1 });
  expect((await scorecard()).cases.items[0]).toMatchObject({ retry_count: 1, outcome: { state: 'unresolved' } });
  await withTransaction(db, (tx) => append(tx, { at: asOf, kind: 'EXIT_RETRY', book_id: book, position_id: 'pos_pending',
    payload: { error: 'Jupiter sell quote has no output amount' } }));
  const card = await scorecard();
  expect(card.cases.items[0]).toMatchObject({ retry_count: 2, outcome: { state: 'unresolved' } });
  expect(card.summary).toMatchObject({ triggered: 1, closed: 0, unresolved: 1 });
});

it('STOPCARD-003 grades a stop recorded by the paper engine after a failed quote', async () => {
  const mint = 'engine-mint';
  await db.query(`INSERT INTO tokens (mint, symbol, name, decimals, first_seen_at, last_seen_at)
    VALUES ($1, 'ENG', 'Engine token', 6, $2, $2)`, [mint, opened]);
  const clock = new FakeClock(opened);
  const cg = new FakeCoinGecko();
  const jup = createFakeJupiter({ quote: ({ outputMint }) => ({
    outAmountRaw: outputMint === USDC_MINT ? '17510000' : '2000000', priceImpactPct: d('-0.5'),
  }) });
  const deps = { db, clock, cg, jup, journal: { append }, getSettings: () => getSettings(db), broadcast: vi.fn() };
  const quote = await jup.quote({ inputMint: USDC_MINT, outputMint: mint, amountRaw: '19990000', slippageBps: 100 });
  const { id } = await enterPaper({ ...deps, settings: await getSettings(db) }, {
    book: { id: book }, notional: d('19.99'), quote, token: { decimals: 6 },
    candidate: { token_mint: mint, stop_pct: 10, trail_trigger_pct: 10, trail_pct: 5, max_hold_hours: 2 },
  });
  vi.spyOn(jup, 'quote').mockRejectedValueOnce(new Error('Jupiter unavailable'));
  cg.setTokenPrices(new Map([[mint, d(9)]]));
  clock.advance(60_000);
  const manager = createPositionManager(deps);
  await manager.tick();
  expect((await scorecard()).cases.items[0]).toMatchObject({ position_id: id, retry_count: 1, outcome: { state: 'unresolved' } });

  clock.advance(30_000);
  await manager.tick();
  const { rows } = await db.query<{ seq: string; kind: string }>('SELECT seq, kind FROM journal WHERE position_id = $1 ORDER BY seq', [id]);
  const seq = (kind: string) => Number(rows.find((row) => row.kind === kind)?.seq);
  const card = await scorecard();
  expect(card.cases.items).toEqual([{
    position_id: id, token: { mint, symbol: 'ENG' }, qty: '2', entry_cost_usd: '20.00', stop_price: '9',
    planned_exit_fee_usd: '0.01', planned_loss_usd: '2.01', triggered_at: new Date(opened.getTime() + 60_000).toISOString(),
    trigger_price: '9', trigger_seq: seq('EXIT_TRIGGERED'), retry_count: 1,
    outcome: {
      state: 'resolved', quote_out_raw: '17510000', exit_fee_usd: '0.01', net_proceeds_usd: '17.50', paper_loss_usd: '2.50',
      shortfall_usd: '0.49', shortfall_pct_of_entry: '2.45', within_budget: false, recorded_at: clock.now().toISOString(),
      elapsed_ms: 30_000, fill_seq: seq('EXIT_FILLED'),
    },
  }]);
  expect(card.summary.worst_over_budget).toEqual(card.cases.items[0]);
});

it('STOPCARD-003 reads the summary and the page from one snapshot while a stop closes', async () => {
  await seedStop({ id: 'pos_pending', closedAt: null, retries: 1 });
  const client = await db.connect();
  const coherent = (card: StopScorecard) => {
    const [row] = card.cases.items;
    const before = card.summary.unresolved === 1 && card.summary.closed === 0 && row?.outcome.state === 'unresolved';
    const after = card.summary.closed === 1 && card.summary.over_budget === 1 && card.summary.incomplete === 0
      && row?.outcome.state === 'resolved' && card.summary.worst_over_budget?.position_id === row.position_id;
    return before ? 'before' : after ? 'after' : 'mixed';
  };
  try {
    await client.query('BEGIN');
    const sell = d('87000000').div(1_000_000).minus('0.02');
    await client.query(`UPDATE positions SET status = 'closed', exit_proceeds_usd = $2, exit_price = $3, closed_at = $4,
      pnl_usd = $5 WHERE id = $1`, ['pos_pending', sell.toFixed(), sell.div(1000).toFixed(), fill, sell.minus(100).toFixed()]);
    await client.query(`INSERT INTO fills (position_id, side, in_mint, out_mint, in_amount_raw, out_amount_raw, usd_value,
      price_impact_pct, fee_usd, at) VALUES ($1, 'sell', $2, $3, 1000000000, 87000000, 87, -0.4, 0.02, $4)`,
    ['pos_pending', 'mint-pos_pending', USDC_MINT, fill]);
    expect(coherent(await scorecard())).toBe('before');
    await append(client, { at: fill, kind: 'EXIT_FILLED', book_id: book, position_id: 'pos_pending', payload: {
      mode: 'paper', proceeds_usd: sell.toFixed(), price: sell.div(1000).toFixed(), pnl_usd: sell.minus(100).toFixed(), tx_signature: null,
    } });
    expect(coherent(await scorecard())).toBe('before');

    const reads = Array.from({ length: 12 }, () => scorecard());
    await client.query('COMMIT');
    const results = (await Promise.all(reads)).map(coherent);
    expect(results.every((result) => result !== 'mixed'), results.join(',')).toBe(true);
  } finally {
    client.release();
  }
  expect(coherent(await scorecard())).toBe('after');
});

it('STOPCARD-004 hides private and legacy alert events on a public paper stop from the scorecard and position detail', async () => {
  const stop = await seedStop({ id: 'pos_over', retries: 1 });
  await withTransaction(db, async (tx) => {
    const scope = { book_id: book, position_id: stop.id };
    await append(tx, { ...scope, at: trigger, kind: 'EXIT_RETRY', private_wallet: 'wallet-x', payload: { error: 'private' } });
    await append(tx, { ...scope, at: trigger, kind: 'EXIT_TRIGGERED', private_wallet: 'wallet-x', payload: { reason: 'STOP', price: '0.05' } });
    await append(tx, { ...scope, at: fill, kind: 'EXIT_RETRY', payload: { mode: 'alert', error: 'legacy alert' } });
    await append(tx, { ...scope, at: fill, kind: 'EXIT_FILLED', payload: { mode: 'alert', proceeds_usd: '50' } });
  });

  const card = await scorecard();
  expect(card.cases.items).toEqual([card.summary.worst_over_budget]);
  expect(card.cases.items[0]).toMatchObject({
    retry_count: 1, trigger_seq: stop.triggerSeq, trigger_price: '0.088',
    outcome: { state: 'resolved', fill_seq: stop.fillSeq, net_proceeds_usd: '86.98' },
  });

  const response = await app.inject(`/api/positions/${stop.id}`);
  expect(response.statusCode).toBe(200);
  const detail = positionDetailSchema.parse(response.json());
  expect(detail.events.map((event) => event.kind)).toEqual(['ENTRY_FILLED', 'EXIT_TRIGGERED', 'EXIT_RETRY', 'EXIT_FILLED']);
  expect(detail.events.some((event) => event.payload.mode === 'alert' || event.payload.error === 'private')).toBe(false);
  expect(detail.events.find((event) => event.seq === stop.triggerSeq)).toMatchObject({ at: trigger.toISOString(), payload: { price: '0.088' } });
});

it('STOPCARD-004 identifies stop evidence by sequence across UTC days with posted and absent proofs', async () => {
  const stop = await seedStop({ id: 'pos_over', retries: 1 });
  await withTransaction(db, (tx) => append(tx, { at: fill, kind: 'EXIT_RETRY', book_id: book, position_id: stop.id,
    private_wallet: 'wallet-x', payload: { error: 'private' } }));
  await db.query(`INSERT INTO daily_proofs (day, row_count, first_seq, last_seq, sha256, memo, tx_signature, status, created_at)
    VALUES ('2026-12-10', 3, 1, 3, $1, 'proof memo', 'example-signature', 'posted', $2)`, ['a'.repeat(64), asOf]);

  const [row] = (await scorecard()).cases.items;
  if (row?.outcome.state !== 'resolved') throw new Error('Expected a resolved stop');
  expect(row.triggered_at?.slice(0, 10)).toBe('2026-12-10');
  expect(row.outcome.recorded_at.slice(0, 10)).toBe('2026-12-11');

  const dayRows = async (day: string) => positionDetailSchema.shape.events.parse((await app.inject(`/api/proofs/${day}/rows`)).json());
  const first = await dayRows('2026-12-10');
  const second = await dayRows('2026-12-11');
  expect(first.find((event) => event.seq === row.trigger_seq)).toMatchObject({
    kind: 'EXIT_TRIGGERED', at: row.triggered_at, payload: { reason: 'STOP', price: row.trigger_price },
  });
  expect(first.some((event) => event.seq === row.outcome.fill_seq)).toBe(false);
  expect(second.map((event) => event.seq)).toEqual([row.outcome.fill_seq]);
  expect(second[0]).toMatchObject({ kind: 'EXIT_FILLED', at: row.outcome.recorded_at, payload: { proceeds_usd: '86.98' } });

  const proofs = (await app.inject('/api/proofs')).json<{ day: string }[]>();
  expect(proofs.map((proof) => proof.day)).toEqual(['2026-12-10']);
  const detail = positionDetailSchema.parse((await app.inject(`/api/positions/${stop.id}`)).json());
  expect(detail.events.map((event) => event.seq)).toEqual([...first, ...second].map((event) => event.seq));
});
