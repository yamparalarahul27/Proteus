import { seed } from '../../src/db/seed.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { append } from '../../src/journal/journal.js';
import { withTransaction } from '../../src/db/pool.js';
import { d } from '../../src/lib/money.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { db } from './db.js';

export const now = new Date('2026-12-10T08:30:00.000Z');
export const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6Jmikd5NopM1kpPB';
export const book = 'calm-rise';
export const origin = 'https://dashboard.example';
export const env = { WEB_ORIGIN: [origin], LOG_LEVEL: 'silent' } as const;

export async function seedApi() {
  await seed(db);
  await db.query(`
    INSERT INTO tokens (mint, symbol, name, decimals, authority_checked_at, first_seen_at, last_seen_at, main_pool)
    VALUES ($1, 'BONK', 'Bonk', 5, $2, $2, $2, 'bonk-pool'),
           ('no-pool-mint', 'NEW', 'New Token', NULL, NULL, $2, $2, NULL);
  `, [mint, now]);
  await db.query(`
    INSERT INTO pools (address, token_mint, quote_mint, dex, name, liquidity_usd, volume_24h_usd,
      price_usd, pool_created_at, updated_at)
    VALUES ('bonk-pool', $1, 'usdc', 'orca', 'BONK/USDC', 123456.785, 76543.21, 0.00001,
      '2026-12-06T08:30:00Z', $2)
  `, [mint, now]);
  await db.query(`
    INSERT INTO candles (pool_address, timeframe, ts, open, high, low, close, volume_usd, fetched_at)
    VALUES ('bonk-pool', 'day', '2026-12-09T00:00:00Z', 0.000009, 0.000012, 0.000008, 0.00001, 76000, $1)
  `, [now]);
  await db.query(`
    UPDATE books SET enabled = false WHERE id = 'trending-control';
    INSERT INTO book_runs (book_id, slot, ran_at, candidates, entries, rejects)
    VALUES ('calm-rise', '2026-12-10T08:05:00Z', '2026-12-10T08:06:00Z', 3, 1, 2);
  `);
  await db.query(`
    INSERT INTO positions (id, book_id, mode, wallet, token_mint, status, qty_raw, entry_cost_usd, entry_price,
      stop_price, trail_trigger_pct, trail_pct, high_price, last_price, last_price_at, opened_at, closes_by,
      exit_reason, exit_price, closed_at, pnl_usd)
    VALUES ('paper-open', 'calm-rise', 'paper', NULL, $1, 'open', 100000000000, 10, 0.00001, 0.000009,
        15, 12, 0.000013, 0.000012, $2, '2026-12-10T08:00:00Z', $2, NULL, NULL, NULL, NULL),
      ('paper-closed', 'calm-rise', 'paper', NULL, $1, 'closed', 100000000000, 10, 0.00001, 0.000009,
        15, 12, 0.000013, 0.000013, $2, '2026-12-09T08:00:00Z', $2, 'TIME', 0.000013, $2, 3),
      ('alert-open', 'calm-rise', 'alert', 'example-wallet', $1, 'open', 100000000000, 10, 0.00001, 0.000009,
        15, 12, 0.000013, 0.000012, $2, '2026-12-10T08:01:00Z', $2, NULL, NULL, NULL, NULL)
  `, [mint, now]);
  await db.query(`
    INSERT INTO fills (position_id, side, in_mint, out_mint, in_amount_raw, out_amount_raw, usd_value,
      price_impact_pct, fee_usd, at)
    VALUES ('paper-open', 'buy', 'usdc', $1, 9990000, 100000000000, 9.99, -0.12, 0.01, $2)
  `, [mint, now]);
  const clock = new FakeClock(now);
  const regimes = createRegimeRepo(db, clock);
  for (const at of [new Date('2026-12-02T08:30:00Z'), now]) {
    await regimes.insertSnapshot({
      at, sol_price: d('146.25'), sol_3d_avg: d('143.61'), breadth_up_pct: d('62.5'),
      breadth_count: 16, state: 'RISK_ON',
    });
  }
  await db.query("INSERT INTO source_health (source, last_ok_at) VALUES ('coingecko', $1), ('jupiter', $1)", [now]);
  const screen = createScreenRepo(db);
  const run = await screen.createRun(now);
  await screen.insertResults(run.id, [
    { token_mint: 'no-pool-mint', passed: false, reasons: ['NO_POOL'] },
    { token_mint: mint, passed: true, reasons: [] },
  ]);
  await withTransaction(db, async (tx) => {
    await append(tx, { at: now, kind: 'ENTRY_FILLED', book_id: book, position_id: 'paper-open',
      payload: { mode: 'paper', cost_usd: '10.00', detail: { second: 2, first: 1 } } });
  });
}
