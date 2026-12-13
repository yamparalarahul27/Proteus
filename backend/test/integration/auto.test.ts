import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { getSettings } from '../../src/config/settings.js';
import type { JournalEvent } from '../../src/contract/api.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import type { SolanaRpc } from '../../src/data/solana/rpc.js';
import { inspectSwapTransaction, signatureOf } from '../../src/data/solana/signature.js';
import { withTransaction } from '../../src/db/pool.js';
import { append, rowsForDay } from '../../src/journal/journal.js';
import { hashDay } from '../../src/journal/proof.js';
import { buildBackend } from '../../src/main.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { env, mint, now, seedApi } from '../support/api.js';
import { db } from '../support/db.js';
import { signIn, swapTransaction, walletKey } from '../support/wallet.js';

const book = 'trending-control';
const quoteQty = '100000000000';
const filledQty = '99000000000';
const blockhash = '11111111111111111111111111111111';
let clock: FakeClock;
let burner: ReturnType<typeof walletKey>;
let adminToken: string;
let runtime: Awaited<ReturnType<typeof buildBackend>>;

async function outsideTransaction() {
  const { rows } = await db.query(`SELECT pid FROM pg_stat_activity
    WHERE datname = current_database() AND state = 'idle in transaction'`);
  expect(rows).toEqual([]);
}

const getBalances = vi.fn<SolanaRpc['getBalances']>(async () => {
  await outsideTransaction();
  return { lamports: 10_000_000n, usdcRaw: 20_000_000n };
});
const getTokenBalance = vi.fn<SolanaRpc['getTokenBalance']>(async () => {
  await outsideTransaction();
  return BigInt(filledQty);
});
const isBlockhashValid = vi.fn<SolanaRpc['isBlockhashValid']>(async () => {
  await outsideTransaction();
  return true;
});
const getSignatureStatus = vi.fn<ReturnType<typeof createFakeRpc>['getSignatureStatus']>();
const jup = createFakeJupiter();
const quote = vi.spyOn(jup, 'quote');
const execute = vi.spyOn(jup, 'execute');
const telegramFetch = vi.fn<typeof globalThis.fetch>();

beforeEach(async () => {
  vi.resetAllMocks();
  telegramFetch.mockImplementation(async () => Response.json({ ok: true }));
  await seedApi();
  clock = new FakeClock(now);
  burner = walletKey();
  adminToken = randomBytes(32).toString('hex');
  let orders = 0;
  quote.mockImplementation(async (request) => {
    await outsideTransaction();
    const { unsigned } = await swapTransaction(burner, `order ${++orders}`);
    return createFakeJupiter({ quote: {
      requestId: `order-${orders}`, transactionBase64: unsigned,
      outAmountRaw: request.inputMint === USDC_MINT ? quoteQty : '22000000',
    } }).quote(request);
  });
  execute.mockImplementation(async ({ signedTransactionBase64 }) => {
    await outsideTransaction();
    const sig = signatureOf(signedTransactionBase64);
    const { rows } = await db.query('SELECT * FROM signals WHERE tx_signature = $1', [sig]);
    expect(rows).toMatchObject([{ status: 'submitted', wallet: burner.wallet, recent_blockhash: blockhash }]);
    expect(inspectSwapTransaction(signedTransactionBase64).signedByFeePayer()).toBe(sig);
    const buying = rows[0].side === 'buy';
    return { status: 'Success', signature: sig, inputAmountRaw: rows[0].quote_in_raw,
      outputAmountRaw: buying ? filledQty : '22000000', error: null };
  });
  getSignatureStatus.mockResolvedValue('not_found');
  const proofWallet = walletKey();
  const proofSignature = signatureOf((await swapTransaction(proofWallet)).signed);
  runtime = await buildBackend({
    db, clock, jup, cg: new FakeCoinGecko(),
    telegramHttp: { fetch: telegramFetch },
    env: { ...env, AUTO_MODE_ENABLED: true, AUTO_WALLET_SECRET: Uint8Array.from(burner.secretKey), ADMIN_TOKEN: adminToken,
      TELEGRAM_BOT_TOKEN: 'fake-telegram', TELEGRAM_CHAT_ID: '@test-channel',
      PROOF_WALLET_SECRET: Uint8Array.from(proofWallet.secretKey) },
    rpc: { ...createFakeRpc(), getBalances, getTokenBalance, getSignatureStatus, isBlockhashValid,
      prepareMemo: vi.fn(async () => ({ signature: proofSignature, lastValidBlockHeight: 150n,
        send: async () => proofSignature })),
      getFinalizedBlockHeight: vi.fn(async () => 151n) },
  });
  await db.query("UPDATE books SET enabled = id = $1, live_mode = CASE WHEN id = $1 THEN 'auto' ELSE 'off' END", [book]);
  await db.query('UPDATE pools SET trending_rank = 1');
});

afterEach(async () => {
  await runtime?.scheduler.stop();
  await runtime?.app.close();
});

const runBooks = () => runtime.scheduler.runDue(clock.now(), 'books');
const tick = () => runtime.scheduler.runDue(clock.now(), 'positions');
const reconcile = () => runtime.scheduler.runDue(clock.now(), 'reconcile');
const admin = (path: string, payload: object) => runtime.app.inject({
  method: 'POST', url: `/api/admin/${path}`, payload, headers: { authorization: `Bearer ${adminToken}` },
});

async function signals() {
  return (await db.query('SELECT * FROM signals ORDER BY created_at, id')).rows;
}

async function autoPositions() {
  return (await db.query("SELECT * FROM positions WHERE mode = 'auto' ORDER BY id")).rows;
}

async function advanceToExit() {
  clock.advance(30_000);
  await db.query("UPDATE positions SET closes_by = $1 WHERE mode = 'auto'", [clock.now()]);
}

it('TG-009 publishes committed paper and auto fills, brakes, kill toggles and proofs without waiting for Telegram', async () => {
  const observed: { text: string; committed: boolean }[] = [];
  let releaseFirstReply = () => {};
  const firstReply = new Promise<Response>((resolve) => {
    releaseFirstReply = () => resolve(Response.json({ ok: true }));
  });
  telegramFetch.mockImplementation(async (_, request) => {
    const { text } = JSON.parse(String(request?.body)) as { text: string };
    const mode = text.endsWith(' · auto') ? 'auto' : 'paper';
    const kind = text.includes(' · bought ') ? 'ENTRY_FILLED' : text.includes(' · sold ') ? 'EXIT_FILLED'
      : text.startsWith('⛔') ? 'LOSS_BRAKE_TRIPPED' : text.includes('Kill switch ') ? 'KILL_SWITCH' : 'PROOF_POSTED';
    const limit = text.match(/limit \$(\d+)\.00\./)?.[1];
    const { rowCount } = await db.query(`SELECT seq FROM journal WHERE kind = $1 AND private_wallet IS NULL
      AND CASE WHEN $1 IN ('ENTRY_FILLED', 'EXIT_FILLED') THEN payload->>'mode' = $2 AND book_id = $3
               WHEN $1 = 'KILL_SWITCH' THEN payload->>'on' = $4
               WHEN $1 = 'LOSS_BRAKE_TRIPPED' THEN payload->>'limit_usd' = $5 ELSE true END`,
    [kind, mode, book, String(text.startsWith('🛑')), limit]);
    observed.push({ text, committed: Boolean(rowCount) });
    if (observed.length === 1) return firstReply;
    return Response.json({ ok: true });
  });

  await runBooks();
  expect(await autoPositions()).toMatchObject([{ status: 'open' }]);
  await vi.waitFor(() => expect(observed).toHaveLength(1));
  releaseFirstReply();
  await vi.waitFor(() => expect(observed).toHaveLength(2));

  expect((await admin('kill-switch', { on: true })).statusCode).toBe(200);
  await advanceToExit();
  await db.query("UPDATE positions SET closes_by = $1 WHERE mode = 'paper' AND book_id = $2", [clock.now(), book]);
  await db.query("UPDATE positions SET closes_by = $1 WHERE id = 'paper-open'", [new Date('2026-12-11T00:00:00Z')]);
  execute.mockRejectedValueOnce(new Error('Ambiguous execution'));
  await tick();
  getSignatureStatus.mockResolvedValue('confirmed');
  await reconcile();
  expect((await admin('kill-switch', { on: false })).statusCode).toBe(200);
  await vi.waitFor(() => expect(observed).toHaveLength(6));

  clock.set(new Date('2026-12-10T12:05:00Z'));
  await db.query('UPDATE source_health SET last_ok_at = $1', [clock.now()]);
  await db.query('UPDATE screen_runs SET run_at = $1', [clock.now()]);
  await db.query('UPDATE regime_snapshots SET at = $1 WHERE at = $2', [clock.now(), now]);
  await db.query("UPDATE positions SET pnl_usd = '-200' WHERE book_id = $1 AND status = 'closed'", [book]);
  await runBooks();
  await vi.waitFor(() => expect(observed).toHaveLength(8));

  clock.set(new Date('2026-12-11T00:05:00Z'));
  await runtime.scheduler.runDue(clock.now(), 'proof');
  await vi.waitFor(() => expect(observed).toHaveLength(9));
  expect(observed.every(({ committed }) => committed)).toBe(true);
  const texts = observed.map(({ text }) => text);
  expect(texts).toEqual(expect.arrayContaining([
    expect.stringMatching(/Trending Control<\/b> · bought BONK · .* · paper$/),
    expect.stringMatching(/Trending Control<\/b> · bought BONK · .* · auto$/),
    expect.stringMatching(/Trending Control<\/b> · sold BONK · time limit · .* · held 0m · paper$/),
    expect.stringMatching(/Trending Control<\/b> · sold BONK · kill switch · .* · held 0m · auto$/),
    '🛑 Kill switch ON — no new entries', '✅ Kill switch OFF',
    '⛔ <b>Trending Control</b> paused: −$200.00 today, limit $150.00. No new entries until 00:00 UTC.',
    '⛔ <b>Trending Control</b> paused: −$200.00 today, limit $6.00. No new entries until 00:00 UTC.',
    expect.stringMatching(/^🧾 Daily proof · 2026-12-10 \(UTC\) · hash [a-f0-9]{12} · <a href="https:\/\/solscan.io\/tx\/[^"<>]+">View on Solscan<\/a>$/u),
  ]));
  expect(texts.join('\n')).not.toContain(burner.wallet);
});

it('TG-010 sends kill-switch messages only for committed changes, including concurrent requests', async () => {
  const notices = () => telegramFetch.mock.calls.map(([, request]) => {
    const { text } = JSON.parse(String(request?.body)) as { text: string };
    return text.match(/Kill switch (ON|OFF)/)?.[1];
  });
  expect((await admin('kill-switch', { on: false })).statusCode).toBe(200);
  const responses = await Promise.all([admin('kill-switch', { on: true }), admin('kill-switch', { on: true })]);
  expect(responses.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
  expect((await admin('kill-switch', { on: true })).statusCode).toBe(200);
  await vi.waitFor(() => expect(notices().at(-1)).toBe('ON'));
  expect((await admin('kill-switch', { on: false })).statusCode).toBe(200);
  await vi.waitFor(() => expect(notices().at(-1)).toBe('OFF'));
  expect(notices()).toEqual(['ON', 'OFF']);
  const { rows } = await db.query("SELECT payload->'on' AS on FROM journal WHERE kind = 'KILL_SWITCH' ORDER BY seq");
  expect(rows.map((row) => row.on)).toEqual([false, true, true, true, false]);
});

it.each([
  { lamports: 9_999_999n, usdcRaw: 20_000_000n },
  { lamports: 10_000_000n, usdcRaw: 19_999_999n },
])('AUTO-002 rejects insufficient SOL or USDC before quoting for the burner', async (balance) => {
  getBalances.mockResolvedValue(balance);
  await runBooks();
  expect(getBalances).toHaveBeenCalledExactlyOnceWith(burner.wallet);
  expect(quote.mock.calls.every(([request]) => request.taker === undefined)).toBe(true);
  expect(execute).not.toHaveBeenCalled();
  expect(await signals()).toEqual([]);
  expect((await rowsForDay(db, '2026-12-10', true)).map((row) => row.payload)).toContainEqual(
    expect.objectContaining({ token_mint: mint, code: 'INSUFFICIENT_BALANCE' }),
  );
});

it('AUTO-003 signs with the burner, commits before Jupiter executes, and fills with actual amounts', async () => {
  await runBooks();
  expect(quote).toHaveBeenCalledWith(expect.objectContaining({
    inputMint: USDC_MINT, outputMint: mint, taker: burner.wallet, amountRaw: '20000000',
  }));
  expect(execute).toHaveBeenCalledTimes(1);
  expect(await signals()).toMatchObject([{ side: 'buy', status: 'filled', wallet: burner.wallet,
    tx_signature: expect.any(String), quote_out_raw: quoteQty }]);
  expect(await autoPositions()).toMatchObject([{ status: 'open', wallet: burner.wallet, qty_raw: filledQty,
    entry_cost_usd: '20.01', opened_at: now }]);
});

it('AUTO-003 isolates a failed balance read and keeps running the remaining books', async () => {
  await db.query(`INSERT INTO books (id, name, recipe, params, enabled, live_mode)
    SELECT 'another-book', name, recipe, params, true, 'auto' FROM books WHERE id = $1`, [book]);
  getBalances.mockRejectedValueOnce(new Error('RPC unavailable'));
  await runBooks();
  expect(getBalances).toHaveBeenCalledTimes(2);
  expect(await autoPositions()).toMatchObject([{ book_id: book }]);
});

it('AUTO-004 sells the full held quantity, blocks repeat orders while submitted, and reconciles the exit', async () => {
  await db.query("DELETE FROM positions WHERE id = 'alert-open'");
  await runBooks();
  await advanceToExit();
  execute.mockRejectedValueOnce(new Error('Ambiguous execution'));
  await tick();
  expect(quote).toHaveBeenCalledWith(expect.objectContaining({
    inputMint: mint, outputMint: USDC_MINT, taker: burner.wallet, amountRaw: filledQty,
  }));
  const sell = (await signals()).find(({ side }) => side === 'sell');
  expect(sell).toMatchObject({ status: 'submitted', position_id: expect.any(String) });
  clock.advance(30_000);
  await tick();
  expect(getTokenBalance).toHaveBeenCalledTimes(1);
  expect(execute).toHaveBeenCalledTimes(2);
  getSignatureStatus.mockResolvedValue('confirmed');
  await reconcile();
  expect(await autoPositions()).toMatchObject([{ status: 'closed', exit_reason: 'TIME', exit_proceeds_usd: '21.99' }]);
  expect(await signals()).toMatchObject([{ status: 'filled' }, { side: 'sell', status: 'filled' }]);
});

it('KILL-001 blocks paper, alert and auto entries and keeps exits running when toggled', async () => {
  await db.query("UPDATE positions SET mode = 'auto', wallet = $1 WHERE id = 'alert-open'", [burner.wallet]);
  await db.query("UPDATE books SET enabled = true, live_mode = 'alert', recipe = 'trending-control', params = (SELECT params FROM books WHERE id = $1) WHERE id = 'calm-rise'", [book]);
  await db.query("DELETE FROM book_runs WHERE book_id = 'calm-rise'");
  const { headers } = await signIn(runtime.app, walletKey());
  expect((await runtime.app.inject({
    method: 'POST', url: '/api/subscriptions', headers, payload: { book_id: 'calm-rise' },
  })).statusCode).toBe(200);
  const response = await admin('kill-switch', { on: true });
  expect(response.statusCode).toBe(200);
  expect((await getSettings(db)).kill_switch).toBe(true);
  expect(await autoPositions()).toMatchObject([{ status: 'closing', exit_reason: 'KILL' }]);
  await runBooks();
  expect(await signals()).toEqual([]);
  expect(getBalances).not.toHaveBeenCalled();
  expect(quote).not.toHaveBeenCalled();
  const reasons = (await rowsForDay(db, '2026-12-10')).filter(({ kind }) => kind === 'RISK_REJECT');
  expect(reasons.filter(({ book_id }) => book_id === book)).toHaveLength(2);
  expect(reasons.filter(({ book_id }) => book_id === 'calm-rise')).toHaveLength(2);
  expect(reasons.every(({ payload }) => payload.code === 'KILL_SWITCH')).toBe(true);
  await tick();
  expect(await autoPositions()).toMatchObject([{ status: 'closed', exit_reason: 'KILL' }]);
  expect((await admin('kill-switch', { on: false })).statusCode).toBe(200);
  expect((await getSettings(db)).kill_switch).toBe(false);
  expect(await autoPositions()).toMatchObject([{ status: 'closed', exit_reason: 'KILL' }]);
  expect((await rowsForDay(db, '2026-12-10', true)).filter(({ kind }) => kind === 'KILL_SWITCH').map(({ payload }) => payload))
    .toEqual([{ on: true, by: 'admin' }, { on: false, by: 'admin' }]);
});

it.each(['paper', 'auto'] as const)('KILL-001 blocks an in-flight %s entry when the switch turns on during quoting', async (mode) => {
  const original = quote.getMockImplementation()!;
  let killStatus: number | undefined;
  quote.mockImplementation(async (request) => {
    if ((request.taker === undefined) === (mode === 'paper')) {
      killStatus = (await admin('kill-switch', { on: true })).statusCode;
    }
    return original(request);
  });
  await runBooks();
  expect(killStatus).toBe(200);
  expect(await signals()).toEqual([]);
  expect(execute).not.toHaveBeenCalled();
  if (mode === 'paper') {
    expect((await db.query("SELECT id FROM positions WHERE mode = 'paper' AND book_id = $1", [book])).rowCount).toBe(0);
  }
});

it('KILL-001 closes a buy that confirms after the switch was turned on and then off', async () => {
  execute.mockRejectedValueOnce(new Error('Ambiguous execution'));
  await runBooks();
  expect(await signals()).toMatchObject([{ status: 'submitted' }]);
  expect((await admin('kill-switch', { on: true })).statusCode).toBe(200);
  expect((await admin('kill-switch', { on: false })).statusCode).toBe(200);
  getSignatureStatus.mockResolvedValue('confirmed');
  await reconcile();
  expect(await autoPositions()).toMatchObject([{ status: 'closing', exit_reason: 'KILL' }]);
});

it('KILL-002 protects both routes and journals validated book changes', async () => {
  const noTokenApp = buildServer({ env, deps: { clock, db } });
  try {
    for (const path of ['kill-switch', `books/${book}`]) {
      for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(adminToken.length)}` }]) {
        expect((await runtime.app.inject({ method: 'POST', url: `/api/admin/${path}`, headers })).statusCode).toBe(401);
      }
      expect((await noTokenApp.inject({ method: 'POST', url: `/api/admin/${path}`,
        headers: { authorization: `Bearer ${adminToken}` } })).statusCode).toBe(401);
      expect((await runtime.app.inject({
        method: 'POST', url: `/api/admin/${path}?token=${adminToken}`,
        payload: '{', headers: { 'content-type': 'application/json' },
      })).statusCode).toBe(401);
    }
  } finally {
    await noTokenApp.close();
  }
  expect((await admin('kill-switch', { on: 'true' })).statusCode).toBe(400);
  expect((await admin(`books/${book}`, { live_mode: 'paper' })).statusCode).toBe(400);
  expect((await admin('books/missing', { enabled: false })).statusCode).toBe(404);
  const updated = await admin(`books/${book}`, { enabled: false, live_mode: 'alert' });
  expect(updated.statusCode).toBe(200);
  expect(updated.body).not.toContain(adminToken);
  expect((await db.query('SELECT enabled, live_mode FROM books WHERE id = $1', [book])).rows)
    .toEqual([{ enabled: false, live_mode: 'alert' }]);
  const events = await rowsForDay(db, '2026-12-10', true);
  expect(events).toContainEqual(expect.objectContaining({
    kind: 'BOOK_UPDATED', book_id: book, payload: { enabled: false, live_mode: 'alert', by: 'admin' },
  }));
  expect(JSON.stringify(events)).not.toContain(adminToken);
});

it('AUTO-005 includes auto signals and fills in the public journal, proof rows and hash', async () => {
  await runBooks();
  await advanceToExit();
  await tick();
  const privateWallet = walletKey().wallet;
  await withTransaction(db, (tx) => append(tx, {
    at: clock.now(), kind: 'SIGNAL_CREATED', private_wallet: privateWallet, payload: { wallet: privateWallet },
  }));
  const day = '2026-12-10';
  const rows = await rowsForDay(db, day, true);
  const expected = rows.filter(({ payload }) => payload.mode === 'auto').map(({ kind }) => kind);
  expect(expected).toEqual(expect.arrayContaining(['SIGNAL_SUBMITTED', 'ENTRY_FILLED', 'SIGNAL_FILLED',
    'EXIT_TRIGGERED', 'EXIT_FILLED']));
  expect(expected.filter((kind) => kind === 'SIGNAL_SUBMITTED' || kind === 'SIGNAL_FILLED')).toHaveLength(4);
  expect(JSON.stringify(rows)).not.toContain(privateWallet);

  for (const path of ['/api/journal?limit=200', `/api/proofs/${day}/rows`]) {
    const response = await runtime.app.inject(path);
    expect(response.statusCode).toBe(200);
    const publicRows = response.json<JournalEvent[]>();
    expect(publicRows.map(({ seq }) => String(seq))).toEqual(rows.map(({ seq }) => seq));
    expect(response.body).not.toContain(privateWallet);
  }
  clock.set(new Date('2026-12-11T00:05:00Z'));
  await runtime.scheduler.runDue(clock.now(), 'proof');
  expect((await db.query('SELECT sha256, row_count FROM daily_proofs WHERE day = $1', [day])).rows)
    .toEqual([{ sha256: hashDay(rows).sha256, row_count: rows.length }]);
});

it('AUTO-006 keeps a missing swap while its blockhash is valid and preserves a late landing', async () => {
  execute.mockRejectedValueOnce(new Error('Ambiguous execution'));
  await runBooks();
  const [buy] = await signals();
  expect(buy.status).toBe('submitted');
  clock.advance(120_000);
  await reconcile();
  expect(isBlockhashValid).toHaveBeenCalledExactlyOnceWith(blockhash);
  expect(await signals()).toMatchObject([{ status: 'submitted' }]);
  clock.advance(15_000);
  isBlockhashValid.mockResolvedValueOnce(false);
  getSignatureStatus.mockResolvedValueOnce('not_found').mockResolvedValueOnce('confirmed');
  await reconcile();
  expect(await signals()).toMatchObject([{ status: 'filled' }]);
  expect(await autoPositions()).toMatchObject([{ qty_raw: quoteQty }]);
});

it('AUTO-007 clips the exit to the RPC balance and closes a zero balance as a failed exit', async () => {
  execute.mockRejectedValueOnce(new Error('Ambiguous execution'));
  await runBooks();
  getSignatureStatus.mockResolvedValue('confirmed');
  await reconcile();
  await advanceToExit();
  getTokenBalance.mockResolvedValueOnce(BigInt(filledQty));
  await tick();
  expect(quote).toHaveBeenCalledWith(expect.objectContaining({ inputMint: mint, taker: burner.wallet, amountRaw: filledQty }));
  expect(await autoPositions()).toMatchObject([{ status: 'closed' }]);

  await db.query("UPDATE positions SET mode = 'auto', wallet = $1 WHERE id = 'alert-open'", [burner.wallet]);
  getTokenBalance.mockResolvedValue(0n);
  clock.advance(30_000);
  await tick();
  clock.advance(30_000);
  await tick();
  expect((await autoPositions()).find(({ id }) => id === 'alert-open')).toMatchObject({
    status: 'closed', exit_reason: 'TIME', exit_proceeds_usd: '0', pnl_usd: '-10',
  });
  expect(execute).toHaveBeenCalledTimes(2);
  expect((await rowsForDay(db, '2026-12-10', true)).filter(({ kind }) => kind === 'EXIT_FAILED')).toMatchObject([
    { position_id: 'alert-open', payload: { mode: 'auto', reason: 'ZERO_TOKEN_BALANCE' } },
  ]);
});

it('AUTO-007 isolates a failed token-balance read and exits the remaining positions', async () => {
  await runBooks();
  await db.query("UPDATE positions SET mode = 'auto', wallet = $1 WHERE id = 'alert-open'", [burner.wallet]);
  await advanceToExit();
  getTokenBalance.mockRejectedValueOnce(new Error('RPC unavailable'));
  await tick();
  expect(await autoPositions()).toMatchObject([{ id: 'alert-open', status: 'closing' }, { status: 'closed' }]);
  expect((await rowsForDay(db, '2026-12-10', true)).find(({ kind }) => kind === 'EXIT_RETRY')).toMatchObject({
    position_id: 'alert-open', payload: { error: 'Could not read burner token balance' },
  });
});
