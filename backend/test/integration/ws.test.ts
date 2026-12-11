import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { WebSocket } from '@fastify/websocket';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { broadcast } from '../../src/api/ws.js';
import { getSettings } from '../../src/config/settings.js';
import { positionDetailSchema, signalSchema, wsEventSchema } from '../../src/contract/schemas.js';
import * as sourceHealth from '../../src/data/health.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { createPositionReads } from '../../src/db/repos/position-reads.js';
import { enterPaper } from '../../src/execution/paper.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createPositionManager } from '../../src/positions/manager.js';
import { serializePosition } from '../../src/positions/view.js';
import { createRegimeJob } from '../../src/regime/run.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { env, mint, now, seedApi } from '../support/api.js';
import { db } from '../support/db.js';

let app: ReturnType<typeof buildServer>;
let clock: FakeClock;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  await seedApi();
  clock = new FakeClock(now);
  app = buildServer({ deps: { db, clock }, env });
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  await app?.close();
  vi.useRealTimers();
});

async function drain(socket: WebSocket) {
  const ready = once(socket, 'pong');
  socket.ping();
  await ready;
}

async function subscribe(channel: 'public' | 'wallet' | null) {
  await app.ready();
  const socket = await app.injectWS('/ws');
  sockets.push(socket);
  const frames: unknown[] = [];
  socket.on('message', (message) => { frames.push(JSON.parse(message.toString())); });
  if (channel) socket.send(JSON.stringify(channel === 'wallet'
    ? { subscribe: [channel], token: 'example-subscription' } : { subscribe: [channel] }));
  await drain(socket);
  return { socket, frames };
}

it('WS-001 sends committed position and regime events to public subscribers and filters wallet events', async () => {
  const publicClient = await subscribe('public');
  const walletClient = await subscribe('wallet');
  const idleClient = await subscribe(null);
  const cg = new FakeCoinGecko();
  const jup = createFakeJupiter({ quote: ({ outputMint }) => ({
    outAmountRaw: outputMint === USDC_MINT ? '11010000' : '100000000000',
  }) });
  const deps = { db, clock, cg, jup, journal: { append }, getSettings: () => getSettings(db) };
  const opened = await enterPaper({ ...deps, settings: await getSettings(db) }, {
    book: { id: 'steady-climber' },
    candidate: { token_mint: mint, stop_pct: 10, trail_trigger_pct: 0, trail_pct: 0, max_hold_hours: 2 },
    notional: d('9.99'),
    quote: await jup.quote({ inputMint: USDC_MINT, outputMint: mint, amountRaw: '9990000', slippageBps: 100 }),
    token: { decimals: 5 },
  });
  cg.setTokenPrices(new Map([[mint, d('0.000012')]]));
  await createPositionManager(deps).tick();
  cg.setSolMarketChart3d([[now, d(130)]]);
  await createRegimeJob(deps).run();

  expect((await app.inject('/api/positions/alert-open')).statusCode).toBe(403);
  const positions = createPositionReads(db);
  const alert = await positions.byId('alert-open');
  if (!alert) throw new Error('Expected the alert position fixture');
  expect(await positions.fills(alert.id)).toEqual([]);
  expect((await positions.events(alert.id)).map(({ kind }) => kind)).toEqual(['TRAIL_ARMED', 'EXIT_TRIGGERED']);
  const alertPosition = serializePosition(alert);
  broadcast({ type: 'position.updated', at: now.toISOString(), data: alertPosition });
  broadcast({ type: 'position.updated', at: now.toISOString(), data: { ...alertPosition, mode: 'auto' } });
  const signal = signalSchema.parse(JSON.parse(await readFile(
    new URL('../../src/contract/fixtures/signal.json', import.meta.url), 'utf8',
  )));
  broadcast({ type: 'signal.created', at: now.toISOString(), data: signal });

  await Promise.all([drain(publicClient.socket), drain(walletClient.socket), drain(idleClient.socket)]);
  const changes = publicClient.frames.map((frame) => wsEventSchema.parse(frame));
  expect(changes.map(({ type }) => type)).toEqual([
    'position.opened', 'position.updated', 'position.closed', 'position.updated', 'regime.changed',
  ]);
  expect(changes[0]).toMatchObject({ data: { id: opened.id, qty: '1000000', status: 'open', mode: 'paper' } });
  expect(changes[2]).toMatchObject({ data: { id: 'paper-open', status: 'closed', pnl_usd: '1.00' } });
  expect(changes.at(-1)).toMatchObject({ data: { state: 'RISK_OFF', sol_price: '130' } });
  const persisted = positionDetailSchema.parse((await app.inject('/api/positions/paper-open')).json());
  expect(persisted).toMatchObject({ status: 'closed', fills: [{ side: 'buy' }, { side: 'sell' }] });
  expect(walletClient.frames).toEqual([]);
  expect(idleClient.frames).toEqual([]);
});

it('WS-001 delivers source staleness transitions even when the overall status stays degraded', async () => {
  const healthReads = vi.spyOn(sourceHealth, 'getHealth');
  const subscriber = await subscribe('public');
  await vi.waitFor(() => expect(healthReads).toHaveBeenCalled());
  await healthReads.mock.results[0]?.value;
  healthReads.mockRestore();
  await sourceHealth.reportOk(db, 'rpc', now);
  await vi.waitFor(() => expect(subscriber.frames).toContainEqual(expect.objectContaining({
    type: 'health.changed', data: expect.objectContaining({ status: 'ok' }),
  })), { timeout: 2_500 });
  clock.advance(600_001);
  await vi.waitFor(() => expect(subscriber.frames).toContainEqual(expect.objectContaining({
    type: 'health.changed', data: expect.objectContaining({ status: 'degraded' }),
  })), { timeout: 2_500 });
  await sourceHealth.reportOk(db, 'rpc', clock.now());
  await vi.waitFor(() => expect(subscriber.frames).toHaveLength(3), { timeout: 2_500 });
  expect(subscriber.frames.map((frame) => wsEventSchema.parse(frame)).at(-1)).toMatchObject({
    type: 'health.changed', data: { status: 'degraded', sources: { rpc: { stale: false } } },
  });
}, 9_000);

it('WS-002 sends a ping every 25 seconds and closes bad JSON with code 1003', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { socket, frames } = await subscribe(null);
  vi.advanceTimersByTime(24_999);
  await drain(socket);
  expect(frames).toEqual([]);
  vi.advanceTimersByTime(1);
  await drain(socket);
  expect(frames).toEqual([{ type: 'ping' }]);
  vi.advanceTimersByTime(25_000);
  await drain(socket);
  expect(frames).toEqual([{ type: 'ping' }, { type: 'ping' }]);

  const closed = once(socket, 'close');
  socket.send('{');
  expect((await closed)[0]).toBe(1003);
});
