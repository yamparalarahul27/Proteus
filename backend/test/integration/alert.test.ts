import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings, setSetting } from '../../src/config/settings.js';
import type { Signal } from '../../src/contract/api.js';
import { getHealth } from '../../src/data/health.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import type { SolanaRpc } from '../../src/data/solana/rpc.js';
import { signatureOf } from '../../src/data/solana/signature.js';
import { createSignalService } from '../../src/execution/signals.js';
import { append, rowsForDay } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { buildBackend } from '../../src/main.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { env, mint, now, seedApi } from '../support/api.js';
import { db } from '../support/db.js';
import { signIn, swapTransaction, walletKey } from '../support/wallet.js';

const bookId = 'trending-control';
const orderId = 'fake-order';
const quoteOut = '100000000000';
const executeOut = '99000000000';
type Session = Awaited<ReturnType<typeof signIn>>;
type Statuses = NonNullable<Parameters<typeof createFakeRpc>[0]>['statuses'];

let clock: FakeClock;
let runtime: Awaited<ReturnType<typeof buildBackend>>;
let key: ReturnType<typeof walletKey>;
let session: Session;
let transaction: Awaited<ReturnType<typeof swapTransaction>>;
let jup: ReturnType<typeof createFakeJupiter>;
let rpc: ReturnType<typeof createFakeRpc>;
let statuses: Record<string, NonNullable<Statuses>[string]>;
let quoteImpact: ReturnType<typeof d>;
let isBlockhashValid: ReturnType<typeof vi.fn<SolanaRpc['isBlockhashValid']>>;

beforeEach(async () => {
  await seedApi();
  clock = new FakeClock(now);
  key = walletKey();
  transaction = await swapTransaction(key);
  quoteImpact = d('0.8');
  statuses = {};
  jup = createFakeJupiter({
    quote: ({ inputMint }) => ({
      priceImpactPct: quoteImpact, transactionBase64: transaction.unsigned,
      outAmountRaw: inputMint === USDC_MINT ? quoteOut : '21000000',
    }),
    execute: ({ signedTransactionBase64 }) => ({
      status: 'Success', signature: signatureOf(signedTransactionBase64),
      inputAmountRaw: '20000000', outputAmountRaw: executeOut, error: null,
    }),
  });
  rpc = createFakeRpc({ statuses });
  isBlockhashValid = vi.fn<SolanaRpc['isBlockhashValid']>(async () => {
    await expectNoOpenTransaction();
    return true;
  });
  runtime = await buildBackend({
    db, clock, jup, env, cg: new FakeCoinGecko(),
    rpc: { ...rpc, isBlockhashValid, prepareMemo: vi.fn(), getFinalizedBlockHeight: vi.fn() },
  });
  session = await signIn(runtime.app, key);
  await db.query("UPDATE books SET enabled = id = $1, live_mode = CASE WHEN id = $1 THEN 'alert' ELSE 'off' END", [bookId]);
  await db.query('UPDATE pools SET trending_rank = 1');
  await subscribe(session);
});

afterEach(async () => {
  await runtime?.scheduler.stop();
  await runtime?.app.close();
});

function subscribe({ headers }: Session) {
  return runtime.app.inject({ method: 'POST', url: '/api/subscriptions', headers, payload: { book_id: bookId } });
}

async function walletSignals({ headers }: Session = session) {
  const response = await runtime.app.inject({ url: '/api/signals', headers });
  expect(response.statusCode).toBe(200);
  return response.json<Signal[]>();
}

async function buy() {
  await runtime.scheduler.runDue(clock.now(), 'books');
  const [signal] = await walletSignals();
  if (!signal) throw new Error('Expected a buy signal');
  return signal;
}

function act(id: string, action: 'prepare' | 'submit' | 'skip', payload?: object) {
  return runtime.app.inject({ method: 'POST', url: `/api/signals/${id}/${action}`, headers: session.headers, payload });
}

function submit(id: string, signed_transaction: string = transaction.signed, request_id = orderId) {
  return act(id, 'submit', { request_id, signed_transaction });
}

async function prepare(id: string) {
  const response = await act(id, 'prepare');
  expect(response.statusCode).toBe(200);
  return response.json();
}

/**
 * No transaction stays open while an external call runs. A concurrent request
 * (ALERT-003 submits twice at once) can hold a short transaction of its own,
 * so wait for it to finish. A transaction held open across this call could
 * never finish while the call waits here, so it still fails.
 */
async function expectNoOpenTransaction() {
  await vi.waitFor(async () => {
    const { rows } = await db.query(`
      SELECT count(*)::int AS count FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'
    `);
    expect(rows).toEqual([{ count: 0 }]);
  }, { timeout: 2_000, interval: 25 });
}

async function stored(id: string) {
  return (await db.query('SELECT * FROM signals WHERE id = $1', [id])).rows[0];
}

it('ALERT-001 the book runner creates signals for eligible subscribers, using checks 1–6 per wallet', async () => {
  const blocked = walletKey();
  const blockedSession = await signIn(runtime.app, blocked);
  const eligible = await signIn(runtime.app, walletKey());
  const unsubscribed = await signIn(runtime.app, walletKey());
  await subscribe(blockedSession);
  await subscribe(eligible);
  await db.query(`UPDATE positions SET wallet = $1, book_id = $2, status = 'closed', pnl_usd = '-6',
    closed_at = $3 WHERE id = 'alert-open'`, [blocked.wallet, bookId, now]);
  const quote = vi.spyOn(jup, 'quote');

  const signal = await buy();
  expect(signal).toMatchObject({ wallet: key.wallet, side: 'buy', status: 'pending',
    notional_usd: '20.00', reason: bookId, expires_at: new Date(now.getTime() + 600_000).toISOString() });
  expect(await walletSignals(eligible)).toHaveLength(1);
  expect(await walletSignals(blockedSession)).toEqual([]);
  expect(await walletSignals(unsubscribed)).toEqual([]);
  expect(quote.mock.calls.map(([request]) => request.taker)).toEqual([undefined]);
  expect((await db.query("SELECT kind FROM journal WHERE kind = 'SIGNAL_CREATED'")).rowCount).toBe(2);
});

it('ALERT-002 rechecks the wallet risk and saves a taker quote with the signed impact and raw output', async () => {
  const signal = await buy();
  const originalQuote = jup.quote;
  const quote = vi.spyOn(jup, 'quote').mockImplementation(async (request) => {
    await expectNoOpenTransaction();
    return originalQuote(request);
  });
  await db.query("UPDATE settings SET value = 'true' WHERE key = 'kill_switch'");
  expect((await act(signal.id, 'prepare')).json()).toMatchObject({ error: { code: 'RISK_REJECT', message: 'KILL_SWITCH' } });
  expect(quote).not.toHaveBeenCalled();
  await db.query("UPDATE settings SET value = 'false' WHERE key = 'kill_switch'");
  await db.query("DELETE FROM source_health WHERE source <> 'coingecko'");
  quoteImpact = d('-1.01');
  expect((await act(signal.id, 'prepare')).json()).toMatchObject({ error: { code: 'RISK_REJECT', message: 'IMPACT_TOO_HIGH' } });

  quoteImpact = d('1.25');
  expect(await prepare(signal.id)).toEqual({ signal_id: signal.id, request_id: orderId,
    transaction: transaction.unsigned, quote: { in_usd: '20.00', out_amount: quoteOut, price_impact_pct: '1.25',
      out_mint: mint, out_symbol: 'BONK', out_decimals: 5, out_ui_amount: '1000000' },
    expires_at: signal.expires_at });
  expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ taker: key.wallet, amountRaw: '20000000' }));
  expect(await stored(signal.id)).toMatchObject({ status: 'prepared', request_id: orderId,
    quote_in_raw: '20000000', quote_out_raw: quoteOut, quote_impact_pct: '1.25' });
  expect(await prepare(signal.id)).toMatchObject({ request_id: orderId });
  clock.advance(600_000);
  expect((await act(signal.id, 'prepare')).statusCode).toBe(409);
});

it('ALERT-003 checks fee payer and prepared message and commits the signature before execute', async () => {
  const signal = await buy();
  await prepare(signal.id);
  const signature = signatureOf(transaction.signed);
  const execute = vi.spyOn(jup, 'execute').mockImplementation(async () => {
    await expectNoOpenTransaction();
    expect(await stored(signal.id)).toMatchObject({ status: 'submitted', tx_signature: signature });
    return { status: 'Success', signature, inputAmountRaw: '20000000', outputAmountRaw: executeOut, error: null };
  });

  expect((await submit(signal.id, (await swapTransaction(walletKey())).signed)).statusCode).toBe(403);
  expect((await submit(signal.id, (await swapTransaction(key, 'different order')).signed)).statusCode).toBe(409);
  expect((await submit(signal.id, transaction.signed, 'incorrect-order')).statusCode).toBe(409);
  expect((await submit(signal.id, 'AAAA')).statusCode).toBe(400);
  expect(execute).not.toHaveBeenCalled();
  expect(await stored(signal.id)).toMatchObject({ status: 'prepared', tx_signature: null });
  const results = await Promise.all([submit(signal.id), submit(signal.id)]);
  expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
  expect(execute).toHaveBeenCalledTimes(1);
});

it('KILL-001 blocks a prepared alert buy when the switch turns on before submit', async () => {
  const signal = await buy();
  await prepare(signal.id);
  const execute = vi.spyOn(jup, 'execute');
  await setSetting(db, 'kill_switch', true, clock.now());
  const response = await submit(signal.id);
  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ error: { code: 'RISK_REJECT', message: 'KILL_SWITCH' } });
  expect(execute).not.toHaveBeenCalled();
  expect(await stored(signal.id)).toMatchObject({ status: 'prepared', tx_signature: null });
});

it('ALERT-008 prepare names the output asset and its exact amount for a buy and for the sell that closes it', async () => {
  const signal = await buy();
  expect((await prepare(signal.id)).quote).toMatchObject({ out_amount: quoteOut, out_mint: mint, out_symbol: 'BONK',
    out_decimals: 5, out_ui_amount: '1000000' });
  const opened = (await submit(signal.id)).json();
  await db.query('UPDATE positions SET closes_by = $1 WHERE id = $2', [now, opened.position.id]);
  await runtime.scheduler.runDue(clock.now(), 'positions');
  const sell = (await walletSignals()).find(({ side }) => side === 'sell')!;
  transaction = await swapTransaction(key, 'exit order');
  expect((await prepare(sell.id)).quote).toMatchObject({ out_amount: '21000000', out_mint: USDC_MINT, out_symbol: 'USDC',
    out_decimals: 6, out_ui_amount: '21' });
});

it('ALERT-004 opens then closes an alert position with actual amounts, signed impact and B10 fees', async () => {
  const signal = await buy();
  await prepare(signal.id);
  const filled = await submit(signal.id);
  expect(filled.statusCode).toBe(200);
  const opened = filled.json();
  expect(opened).toMatchObject({ signal: { status: 'filled' }, position: {
    mode: 'alert', wallet: key.wallet, qty: '990000', entry_cost_usd: '20.01', status: 'open',
  } });
  expect((await db.query('SELECT * FROM fills WHERE position_id = $1', [opened.position.id])).rows)
    .toMatchObject([{ in_amount_raw: '20000000', out_amount_raw: executeOut, tx_signature: signatureOf(transaction.signed),
      fee_usd: '0.01', price_impact_pct: '0.8' }]);

  await db.query('UPDATE positions SET closes_by = $1 WHERE id = $2', [now, opened.position.id]);
  await runtime.scheduler.runDue(clock.now(), 'positions');
  const sell = (await walletSignals()).find(({ side }) => side === 'sell')!;
  expect(sell).toMatchObject({ position_id: opened.position.id, reason: 'TIME' });
  await db.query("UPDATE settings SET value = 'true' WHERE key = 'kill_switch'");
  transaction = await swapTransaction(key, 'exit order');
  const quote = vi.spyOn(jup, 'quote');
  await prepare(sell.id);
  expect(quote).toHaveBeenCalledWith(expect.objectContaining({ inputMint: mint, outputMint: USDC_MINT,
    amountRaw: executeOut, taker: key.wallet }));
  const signature = signatureOf(transaction.signed);
  vi.spyOn(jup, 'execute').mockResolvedValue({ status: 'Success', signature,
    inputAmountRaw: executeOut, outputAmountRaw: '22000000', error: null });
  const closed = await submit(sell.id);
  expect(closed.statusCode).toBe(200);
  expect(closed.json()).toMatchObject({ signal: { status: 'filled' }, position: {
    id: opened.position.id, status: 'closed', pnl_usd: '1.98',
  } });
  expect((await db.query("SELECT * FROM fills WHERE position_id = $1 AND side = 'sell'", [opened.position.id])).rows)
    .toMatchObject([{ tx_signature: signature, out_amount_raw: '22000000', usd_value: '22' }]);
  const day = now.toISOString().slice(0, 10);
  expect((await rowsForDay(db, day)).filter(({ position_id }) => position_id === opened.position.id).map(({ kind }) => kind))
    .toEqual(expect.arrayContaining(['ENTRY_FILLED', 'EXIT_FILLED', 'SIGNAL_FILLED']));
  expect((await rowsForDay(db, day, true)).filter(({ position_id }) => position_id === opened.position.id)).toEqual([]);
});

it('ALERT-004 a definitive Failed response journals the failure and returns 502', async () => {
  const signal = await buy();
  await prepare(signal.id);
  vi.spyOn(jup, 'execute').mockResolvedValue({ status: 'Failed', signature: null,
    inputAmountRaw: null, outputAmountRaw: null, error: 'fixture upstream detail' });
  const response = await submit(signal.id);
  expect(response.statusCode).toBe(502);
  expect(response.json()).toMatchObject({ error: { code: 'EXECUTE_FAILED' } });
  expect(await stored(signal.id)).toMatchObject({ status: 'failed' });
  expect((await db.query("SELECT kind FROM journal WHERE kind = 'SIGNAL_FAILED'")).rowCount).toBe(1);
});

it.each(['timeout', 'network', 'HTTP', 'schema', 'unknown status', 'incomplete Success'] as const)(
  'ALERT-005 %s leaves the committed signal submitted for RPC reconciliation', async (failure) => {
    const signal = await buy();
    await prepare(signal.id);
    if (failure === 'timeout') {
      vi.spyOn(jup, 'execute').mockImplementation(createFakeJupiter({ execute: 'timeout' }).execute);
    } else if (failure === 'unknown status' || failure === 'incomplete Success') {
      vi.spyOn(jup, 'execute').mockResolvedValue({
        status: (failure === 'unknown status' ? 'Unknown' : 'Success') as 'Success',
        signature: signatureOf(transaction.signed), inputAmountRaw: null, outputAmountRaw: null, error: null,
      });
    } else {
      vi.spyOn(jup, 'execute').mockRejectedValue(new Error(`fixture ${failure} failure`));
    }
    const result = await submit(signal.id);
    expect(result.statusCode).toBe(202);
    expect(result.json()).toMatchObject({ signal: { status: 'submitted' } });
    const signature = signatureOf(transaction.signed);
    expect(await stored(signal.id)).toMatchObject({ status: 'submitted', tx_signature: signature });
    statuses[signature] = 'confirmed';
    await runtime.scheduler.runDue(clock.now(), 'reconcile');
    expect(await stored(signal.id)).toMatchObject({ status: 'filled' });
    expect((await db.query('SELECT * FROM fills WHERE tx_signature = $1', [signature])).rows)
      .toMatchObject([{ out_amount_raw: quoteOut, in_amount_raw: '20000000', price_impact_pct: '0.8' }]);
  },
);

it.each(['failed', 'not_found'] as const)('ALERT-005 handles RPC %s without opening a position', async (status) => {
  const signal = await buy();
  await prepare(signal.id);
  vi.spyOn(jup, 'execute').mockRejectedValue(new Error('fixture network failure'));
  expect((await submit(signal.id)).statusCode).toBe(202);
  statuses[signatureOf(transaction.signed)] = status;
  await runtime.scheduler.runDue(clock.now(), 'reconcile');
  if (status === 'not_found') {
    expect(await stored(signal.id)).toMatchObject({ status: 'submitted' });
    clock.advance(120_000);
    await runtime.scheduler.runDue(clock.now(), 'reconcile');
    expect(await stored(signal.id)).toMatchObject({ status: 'submitted' });
    expect(isBlockhashValid).toHaveBeenLastCalledWith('11111111111111111111111111111111');
    clock.advance(15_000);
    isBlockhashValid.mockResolvedValueOnce(false);
    await runtime.scheduler.runDue(clock.now(), 'reconcile');
  }
  expect(await stored(signal.id)).toMatchObject({ status: 'failed',
    reject_reason: status === 'not_found' ? 'NOT_LANDED' : 'ON_CHAIN_FAILED' });
  expect((await db.query('SELECT id FROM fills WHERE tx_signature IS NOT NULL')).rowCount).toBe(0);
});

it('ALERT-006 expires due signals, skips pending signals, and replaces sell signals on position ticks', async () => {
  const signal = await buy();
  await prepare(signal.id);
  await db.query("UPDATE positions SET wallet = $1 WHERE id = 'alert-open'", [key.wallet]);
  await runtime.scheduler.runDue(clock.now(), 'positions');
  const first = (await walletSignals()).find(({ side }) => side === 'sell')!;
  expect(first).toMatchObject({ reason: 'TIME', status: 'pending' });
  expect((await act(first.id, 'skip')).json()).toMatchObject({ status: 'skipped' });
  clock.advance(60_000);
  await runtime.scheduler.runDue(clock.now(), 'positions');
  const second = (await walletSignals()).find(({ side, status }) => side === 'sell' && status === 'pending')!;
  expect(second.id).not.toBe(first.id);
  clock.advance(600_000);
  await runtime.scheduler.runDue(clock.now(), 'signal-expiry');
  expect(await stored(signal.id)).toMatchObject({ status: 'expired' });
  expect(await stored(second.id)).toMatchObject({ status: 'expired' });
  await runtime.scheduler.runDue(clock.now(), 'positions');
  expect((await walletSignals()).filter(({ side, status }) => side === 'sell' && status === 'pending')).toHaveLength(1);
});

it('ALERT-009 skips a prepared signal, after which its submit is refused without executing', async () => {
  const skipped = await buy();
  await prepare(skipped.id);
  const execute = vi.spyOn(jup, 'execute');
  expect((await act(skipped.id, 'skip')).json()).toMatchObject({ status: 'skipped' });
  expect((await submit(skipped.id)).statusCode).toBe(409);
  expect(execute).not.toHaveBeenCalled();
  expect(await stored(skipped.id)).toMatchObject({ status: 'skipped', tx_signature: null });
});

it('ALERT-009 lets exactly one of a skip and a submit win when they race on a prepared signal', async () => {
  const execute = vi.spyOn(jup, 'execute');
  const raced = await buy();
  await prepare(raced.id);
  const [skip, sent] = await Promise.all([act(raced.id, 'skip'), submit(raced.id)]);
  expect([skip.statusCode, sent.statusCode].sort()).toEqual([200, 409]);
  const final = await stored(raced.id);
  if (skip.statusCode === 200) {
    expect(final.status).toBe('skipped');
    expect(execute).not.toHaveBeenCalled();
  } else {
    expect(final.status).toBe('filled');
    expect(execute).toHaveBeenCalledTimes(1);
  }
  expect((await act(raced.id, 'skip')).statusCode).toBe(409);
});

it('ALERT-009 refuses to skip a prepared signal once it has expired', async () => {
  const signal = await buy();
  await prepare(signal.id);
  clock.advance(600_000);
  expect((await act(signal.id, 'skip')).statusCode).toBe(409);
  expect(await stored(signal.id)).toMatchObject({ status: 'prepared' });
});

it('ALERT-007 enforces the live-signal key across concurrent inserts and isolates a failing wallet', async () => {
  const eligible = await signIn(runtime.app, walletKey());
  await subscribe(eligible);
  const appendWithFailure: typeof append = async (tx, entry) => {
    if (entry.kind === 'SIGNAL_CREATED' && entry.payload.wallet === key.wallet) throw new Error('Fixture journal failed');
    return append(tx, entry);
  };
  const signals = createSignalService({ db, clock, health: { getHealth }, journal: { append: appendWithFailure },
    getSettings: () => getSettings(db) });
  const book = (await db.query('SELECT * FROM books WHERE id = $1', [bookId])).rows[0];
  const candidate = { token_mint: mint, stop_pct: 10, trail_trigger_pct: 15, trail_pct: 12, max_hold_hours: 72 };
  const context = { settings: await getSettings(db), tokenDecimals: 5 };
  await Promise.all([signals.createBuySignals(book, candidate, context), signals.createBuySignals(book, candidate, context)]);
  expect(await walletSignals()).toEqual([]);
  expect(await walletSignals(eligible)).toHaveLength(1);
  expect((await db.query("SELECT kind FROM journal WHERE kind = 'SIGNAL_CREATED'")).rowCount).toBe(1);
});

it('API-007 wallet signals carry the token image_url', async () => {
  const image = 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg?1696527587';
  await db.query('UPDATE tokens SET image_url = $1', [image]);
  const signal = await buy();
  expect(signal.token).toEqual({ mint: signal.token.mint, symbol: signal.token.symbol, image_url: image });
});
