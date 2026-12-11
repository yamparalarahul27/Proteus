import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { WebSocket } from '@fastify/websocket';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { broadcast } from '../../src/api/ws.js';
import type { Signal } from '../../src/contract/api.js';
import { buildBackend } from '../../src/main.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { book, env, mint, now, origin, seedApi } from '../support/api.js';
import { db } from '../support/db.js';
import { signIn, signInMessage, walletKey } from '../support/wallet.js';

let clock: FakeClock;
let app: Awaited<ReturnType<typeof buildBackend>>['app'];
const sockets: WebSocket[] = [];

beforeEach(async () => {
  await seedApi();
  clock = new FakeClock(now);
  ({ app } = await buildBackend({
    db, clock, env, cg: new FakeCoinGecko(), jup: createFakeJupiter(),
    rpc: { ...createFakeRpc(), prepareMemo: vi.fn(), getFinalizedBlockHeight: vi.fn() },
  }));
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  await app?.close();
});

it('AUTH-001 uses the exact message, binds it to its wallet, consumes it once and cleans up expired challenges', async () => {
  const first = walletKey();
  const second = walletKey();
  const challenge = async () => (await app.inject(`/api/auth/nonce?wallet=${first.wallet}`))
    .json<{ nonce: string; message: string; expires_at: string }>();
  const verify = (payload: object) => app.inject({ method: 'POST', url: '/api/auth/verify', payload });
  const invalid = { error: { code: 'AUTH_FAILED' } };

  const expired = await challenge();
  expect(expired.nonce).toMatch(/^[0-9a-f]{32}$/);
  expect(expired.message).toBe(`Long-Tail Lab sign-in\nWallet: ${first.wallet}\nNonce: ${expired.nonce}\nIssued: ${now.toISOString()}`);
  expect(expired.expires_at).toBe(new Date(now.getTime() + 300_000).toISOString());
  clock.advance(300_000);
  const tooLate = await verify({ wallet: first.wallet, nonce: expired.nonce, signature: signInMessage(first, expired.message) });
  expect(tooLate.statusCode).toBe(401);

  const fresh = await challenge();
  expect((await db.query('SELECT nonce FROM auth_nonces')).rows).toEqual([{ nonce: fresh.nonce }]);
  const valid = { wallet: first.wallet, nonce: fresh.nonce, signature: signInMessage(first, fresh.message) };
  for (const payload of [
    { ...valid, wallet: second.wallet, signature: signInMessage(second, fresh.message) },
    { ...valid, wallet: '0' }, { ...valid, nonce: [] }, { ...valid, nonce: 'z'.repeat(32) },
    { ...valid, signature: '0' }, { ...valid, signature: {} },
  ]) {
    const result = await verify(payload);
    expect(result.statusCode).toBe(401);
    expect(result.json()).toMatchObject(invalid);
  }
  expect((await app.inject('/api/auth/nonce?wallet=0')).statusCode).toBe(401);
  const outcomes = await Promise.all([verify(valid), verify(valid)]);
  expect(outcomes.map(({ statusCode }) => statusCode).sort()).toEqual([200, 401]);
  expect((await verify(valid)).json()).toMatchObject(invalid);
  expect((await db.query('SELECT used_at FROM auth_nonces WHERE nonce = $1', [fresh.nonce])).rows)
    .toEqual([{ used_at: clock.now() }]);
});

it('AUTH-003 stores only the token hash, expires and cleans up sessions, and accepts bearer auth only', async () => {
  const key = walletKey();
  const session = await signIn(app, key);
  expect(session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(session.expires_at).toBe(new Date(now.getTime() + 86_400_000).toISOString());
  expect((await db.query('SELECT * FROM sessions')).rows).toEqual([{
    token_hash: createHash('sha256').update(session.token).digest('hex'), wallet: key.wallet,
    created_at: now, expires_at: new Date(session.expires_at),
  }]);
  expect((await app.inject({ url: '/api/subscriptions', headers: session.headers })).statusCode).toBe(200);
  expect((await app.inject(`/api/subscriptions?token=${session.token}`)).statusCode).toBe(401);
  clock.advance(86_400_000);
  expect((await app.inject({ url: '/api/subscriptions', headers: session.headers })).statusCode).toBe(401);
  await signIn(app, key);
  expect((await db.query('SELECT token_hash FROM sessions')).rowCount).toBe(1);

  for (const webOrigin of [origin, 'https://other.example']) {
    const response = await app.inject({
      method: 'OPTIONS', url: `/api/subscriptions/${book}`, headers: {
        origin: webOrigin, 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'authorization',
      },
    });
    expect(response.headers['access-control-allow-origin']).toBe(webOrigin === origin ? origin : undefined);
    if (webOrigin === origin) {
      expect(response.headers['access-control-allow-headers']).toMatch(/authorization/i);
      expect(response.headers['access-control-allow-methods']).toContain('DELETE');
    }
  }
});

it('AUTH-004 isolates subscriptions, signal actions, position reads, journal and proof rows by wallet', async () => {
  const owner = walletKey();
  const other = walletKey();
  const first = await signIn(app, owner);
  const second = await signIn(app, other);
  await db.query("UPDATE positions SET wallet = $1 WHERE id = 'alert-open'", [owner.wallet]);
  await db.query(`INSERT INTO signals (id, book_id, wallet, side, token_mint, position_id, reason, status, created_at, expires_at, updated_at)
    VALUES ('sig-owned', $1, $2, 'sell', $3, 'alert-open', 'TIME', 'pending', $4, $5, $4)`,
  [book, owner.wallet, mint, now, new Date(now.getTime() + 600_000)]);
  const call = (url: string, headers = first.headers) => app.inject({ url: `/api${url}`, headers });
  const mutate = (method: 'POST' | 'DELETE', url: string, headers = first.headers, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers, payload });

  expect((await mutate('POST', '/subscriptions', first.headers, { book_id: 'missing' })).statusCode).toBe(404);
  expect((await mutate('POST', '/subscriptions', first.headers, { book_id: book })).json()).toEqual({ book_ids: [book] });
  expect((await call('/subscriptions', second.headers)).json()).toEqual({ book_ids: [] });
  expect((await mutate('DELETE', `/subscriptions/${book}`, second.headers)).json()).toEqual({ book_ids: [] });
  expect((await call('/subscriptions')).json()).toEqual({ book_ids: [book] });
  expect((await mutate('DELETE', `/subscriptions/${book}`)).json()).toEqual({ book_ids: [] });

  expect((await call('/signals?status=pending')).json()).toMatchObject([{ id: 'sig-owned', wallet: owner.wallet }]);
  expect((await call('/signals', second.headers)).json()).toEqual([]);
  expect((await call('/me/positions')).json()).toMatchObject({ total: 1, items: [{ id: 'alert-open' }] });
  expect((await call('/me/positions', second.headers)).json()).toMatchObject({ total: 0, items: [] });
  expect((await call('/positions?mode=alert', second.headers)).statusCode).toBe(403);
  expect((await call('/positions/alert-open', second.headers)).statusCode).toBe(403);
  for (const action of ['prepare', 'submit', 'skip']) {
    const response = await mutate('POST', `/signals/sig-owned/${action}`, second.headers,
      action === 'submit' ? { request_id: 'order', signed_transaction: 'AAAA' } : undefined);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
  }

  expect((await mutate('POST', '/signals/sig-owned/skip')).json()).toMatchObject({ status: 'skipped' });
  expect((await db.query("SELECT kind FROM journal WHERE kind = 'SIGNAL_SKIPPED'")).rowCount).toBe(1);
  await db.query(`INSERT INTO journal (at, kind, position_id, payload)
    VALUES ($1, 'EXIT_TRIGGERED', 'alert-open', '{}')`, [now]);
  for (const path of ['/journal', '/proofs/2026-12-10/rows']) {
    expect((await call(path, second.headers)).json()).toMatchObject([{ kind: 'ENTRY_FILLED', position_id: 'paper-open' }]);
    expect((await call(path, second.headers)).json()).toHaveLength(1);
  }
});

it('AUTH-004 delivers wallet events only to an authenticated matching WebSocket until session expiry', async () => {
  const owner = walletKey();
  const first = await signIn(app, owner);
  const second = await signIn(app, walletKey());
  await app.ready();

  const subscribe = async (channels: string[], token?: string, url = '/ws') => {
    const socket = await app.injectWS(url);
    sockets.push(socket);
    const frames: unknown[] = [];
    socket.on('message', (message) => { frames.push(JSON.parse(message.toString())); });
    socket.send(JSON.stringify({ subscribe: channels, token }));
    return { socket, frames };
  };

  const sessions = vi.spyOn(db, 'query');
  let clients: Awaited<ReturnType<typeof subscribe>>[] = [];
  try {
    clients = await Promise.all([
      subscribe(['wallet'], first.token), subscribe(['wallet'], second.token),
      subscribe(['public']), subscribe(['wallet'], undefined, `/ws?token=${first.token}`),
    ]);
    await vi.waitFor(() => expect(sessions.mock.calls.filter(([query]) => String(query).includes('FROM sessions'))).toHaveLength(2));
    await Promise.all(sessions.mock.results.map(({ value }) => value));
  } finally {
    sessions.mockRestore();
  }

  const signal: Signal = {
    id: 'sig-owned', book_id: book, wallet: owner.wallet, side: 'sell', token: { mint, symbol: 'BONK', image_url: null },
    notional_usd: null, position_id: 'alert-open', reason: 'TIME', status: 'pending', reject_reason: null,
    created_at: now.toISOString(), expires_at: now.toISOString(),
  };
  const row = (await app.inject('/api/positions/paper-open')).json();
  broadcast({ type: 'signal.created', at: now.toISOString(), data: signal });
  broadcast({ type: 'position.updated', at: now.toISOString(), data: { ...row, wallet: owner.wallet, mode: 'alert' } });
  await vi.waitFor(() => expect(clients[0]?.frames).toHaveLength(2));
  const drain = (socket: WebSocket) => {
    if (socket.readyState !== socket.OPEN) return Promise.resolve();
    const pong = once(socket, 'pong');
    socket.ping();
    return pong;
  };
  await Promise.all(clients.map(({ socket }) => drain(socket)));
  expect(clients.slice(1).map(({ frames }) => frames)).toEqual([[], [], []]);
  clock.advance(86_400_000);
  broadcast({ type: 'signal.updated', at: clock.now().toISOString(), data: signal });
  await Promise.all(clients.map(({ socket }) => drain(socket)));
  expect(clients[0]?.frames).toHaveLength(2);
});
