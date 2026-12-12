import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings } from '../../src/config/settings.js';
import { positionSchema } from '../../src/contract/schemas.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { buildBackend } from '../../src/main.js';
import { createPositionManager } from '../../src/positions/manager.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { env, mint, now, seedApi } from '../support/api.js';
import { db } from '../support/db.js';
import { signIn, walletKey } from '../support/wallet.js';

let clock: FakeClock;
let cg: FakeCoinGecko;
let app: Awaited<ReturnType<typeof buildBackend>>['app'];
const key = walletKey();

// Entry 0.00001, stop 0.000009 (−10%), price now 0.000012 (+20%), high 0.000013,
// trail from +15% following 12% under the high, not yet armed.
async function insertAlert(id: string, wallet: string, status = 'open', book = 'calm-rise') {
  await db.query(`
    INSERT INTO positions (id, book_id, mode, wallet, token_mint, status, qty_raw, entry_cost_usd, entry_price,
      stop_price, trail_trigger_pct, trail_pct, high_price, last_price, last_price_at, opened_at, closes_by,
      exit_reason, exit_price, closed_at, pnl_usd)
    VALUES ($1, $10, 'alert', $2, $3, $4, 100000000000, 10, 0.00001, 0.000009, 15, 12, 0.000013, 0.000012,
      $5, '2026-12-10T08:01:00Z', '2026-12-17T08:01:00Z', $6, $7, $8, $9)
  `, status === 'closed'
    ? [id, wallet, mint, status, now, 'TIME', 0.000012, now, 2, book]
    : [id, wallet, mint, status, now, status === 'closing' ? 'STOP' : null, null, null, null, book]);
}

const stored = async (id: string) => (await db.query<{ stop_price: string; trail_trigger_pct: string }>(
  'SELECT stop_price::text, trail_trigger_pct::text FROM positions WHERE id = $1', [id],
)).rows[0];
const moved = async () => (await db.query<{ private_wallet: string | null; position_id: string; payload: unknown }>(
  "SELECT private_wallet, position_id, payload FROM journal WHERE kind = 'EXITS_MOVED' ORDER BY seq",
)).rows;

beforeEach(async () => {
  await seedApi();
  await insertAlert('mine-open', key.wallet);
  // One active position per strategy, wallet and token, so this one is another strategy's.
  await insertAlert('mine-closing', key.wallet, 'closing', 'steady-climber');
  await insertAlert('mine-closed', key.wallet, 'closed');
  clock = new FakeClock(now);
  cg = new FakeCoinGecko();
  ({ app } = await buildBackend({
    db, clock, env, cg, jup: createFakeJupiter(),
    rpc: { ...createFakeRpc(), prepareMemo: vi.fn(), getFinalizedBlockHeight: vi.fn() },
  }));
});

afterEach(async () => {
  await app?.close();
});

const move = (id: string, payload: unknown, headers?: Record<string, string>) =>
  app.inject({ method: 'POST', url: `/api/me/positions/${id}/exits`, payload: payload as object, headers });

it('EXITS-B1 moves only the signed-in wallet’s own open alert position', async () => {
  const { headers } = await signIn(app, key);
  const body = { stop_move_pct: '-8', trail_trigger_pct: null };

  expect((await move('mine-open', body)).statusCode).toBe(401);
  for (const [id, status, code] of [
    ['no-such-position', 404, 'NOT_FOUND'],
    ['alert-open', 403, 'FORBIDDEN'], // another wallet's alert position
    ['paper-open', 403, 'FORBIDDEN'], // a strategy's paper position
    ['mine-closing', 409, 'POSITION_NOT_OPEN'],
    ['mine-closed', 409, 'POSITION_NOT_OPEN'],
  ] as const) {
    const result = await move(id, body, headers);
    expect([id, result.statusCode, result.json()]).toEqual([id, status, { error: { code, message: expect.any(String) } }]);
  }
  expect(await stored('alert-open')).toEqual({ stop_price: '0.000009', trail_trigger_pct: '15' });

  const result = await move('mine-open', body, headers);
  expect(result.statusCode).toBe(200);
  const position = positionSchema.parse(result.json());
  expect(position).toMatchObject({ id: 'mine-open', mode: 'alert', wallet: key.wallet, stop_price: '0.0000092', trail_trigger_pct: '15' });
  expect(await stored('mine-open')).toEqual({ stop_price: '0.0000092', trail_trigger_pct: '15' });

  // The wallet's own list carries the new values too.
  const listed = (await app.inject({ url: '/api/me/positions', headers })).json<{ items: { id: string; stop_price: string }[] }>();
  expect(listed.items.find(({ id }) => id === 'mine-open')?.stop_price).toBe('0.0000092');
});

it('EXITS-B2 a move outside the bounds is refused with its reason and changes nothing', async () => {
  const { headers } = await signIn(app, key);
  for (const body of [
    { stop_move_pct: '19.5', trail_trigger_pct: '30' }, // within 1 point of the price now
    { stop_move_pct: '-8', trail_trigger_pct: '15.2' }, // not a whole step
    { stop_move_pct: '-8' }, // missing field
  ]) {
    const result = await move('mine-open', body, headers);
    expect(result.statusCode).toBe(400);
    expect(result.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
  }
  clock.advance(601_000);
  const stale = await move('mine-open', { stop_move_pct: '-8', trail_trigger_pct: null }, headers);
  expect(stale.statusCode).toBe(503);
  expect(stale.json()).toMatchObject({ error: { code: 'UPSTREAM_UNAVAILABLE' } });
  expect(await stored('mine-open')).toEqual({ stop_price: '0.000009', trail_trigger_pct: '15' });
  expect(await moved()).toEqual([]);
});

it('EXITS-B3 journals the move for the wallet only, in the same transaction', async () => {
  const { headers } = await signIn(app, key);
  expect((await move('mine-open', { stop_move_pct: '10', trail_trigger_pct: '40' }, headers)).statusCode).toBe(200);
  expect(await moved()).toEqual([{
    private_wallet: key.wallet, position_id: 'mine-open',
    payload: {
      wallet: key.wallet,
      from: { stop_price: '0.000009', trail_trigger_pct: '15' },
      to: { stop_price: '0.000011', trail_trigger_pct: '40' },
    },
  }]);
  const journal = (await app.inject('/api/journal?limit=200')).json<{ kind: string }[]>();
  expect(journal.map(({ kind }) => kind)).not.toContain('EXITS_MOVED');
});

it('EXITS-B4 the next price check uses the moved stop and trail start', async () => {
  const { headers } = await signIn(app, key);
  // Stop to +10% (0.000011), trail start to +40%, past the high of +30%.
  expect((await move('mine-open', { stop_move_pct: '10', trail_trigger_pct: '40' }, headers)).statusCode).toBe(200);
  // Only this position is checked: the seeded ones close at `now`.
  await db.query(`UPDATE positions SET status = 'closed', exit_reason = 'TIME', exit_price = last_price, closed_at = $1,
    pnl_usd = 0 WHERE id <> 'mine-open'`, [now]);
  const manager = createPositionManager({
    db, cg, jup: createFakeJupiter(), clock, getSettings: () => getSettings(db), journal: { append },
  });

  // +35%: under the new trail start, so the trail stays off.
  cg.setTokenPrices(new Map([[mint, d('0.0000135')]]));
  clock.advance(30_000);
  await manager.tick();
  expect((await db.query('SELECT status, trail_armed FROM positions WHERE id = $1', ['mine-open'])).rows)
    .toEqual([{ status: 'open', trail_armed: false }]);

  // +8%: above the old stop (−10%), under the new one (+10%).
  cg.setTokenPrices(new Map([[mint, d('0.0000108')]]));
  clock.advance(30_000);
  await manager.tick();
  expect((await db.query('SELECT status, exit_reason FROM positions WHERE id = $1', ['mine-open'])).rows)
    .toEqual([{ status: 'closing', exit_reason: 'STOP' }]);
});

it('EXITS-B5 an armed trail refuses a new start but its stop still moves', async () => {
  const { headers } = await signIn(app, key);
  await db.query("UPDATE positions SET trail_armed = true, trail_price = 0.00001144 WHERE id = 'mine-open'");
  const refused = await move('mine-open', { stop_move_pct: '-8', trail_trigger_pct: '20' }, headers);
  expect(refused.statusCode).toBe(400);
  expect(refused.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
  expect((await move('mine-open', { stop_move_pct: '18', trail_trigger_pct: null }, headers)).statusCode).toBe(200);
  expect(await stored('mine-open')).toEqual({ stop_price: '0.0000118', trail_trigger_pct: '15' });
});
