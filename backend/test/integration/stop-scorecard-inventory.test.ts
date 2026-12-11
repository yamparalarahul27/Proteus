import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { seedApi } from '../support/api.js';
import { db } from '../support/db.js';

it('STOPCARD-001 inventories empty books, pending stops, missing evidence and only public retries', async () => {
  await seedApi();
  const sql = await readFile(new URL('../../docs/examples/stop-scorecard-inventory.sql', import.meta.url), 'utf8');
  const inventory = async () => (await db.query(sql)).rows;
  expect(await inventory()).toEqual([
    expect.objectContaining({ book_id: 'calm-rise', paper_positions: '2', fixed_stops: '0' }),
    expect.objectContaining({ book_id: 'steady-climber', paper_positions: '0', fixed_stops: '0' }),
    expect.objectContaining({ book_id: 'trending-control', paper_positions: '0', fixed_stops: '0' }),
  ]);

  await db.query(`
    UPDATE positions SET status = 'closing', exit_reason = 'STOP' WHERE status = 'open';
    UPDATE positions SET exit_reason = 'STOP', exit_proceeds_usd = 13 WHERE id = 'paper-closed';
    INSERT INTO journal (at, kind, book_id, position_id, private_wallet, payload) VALUES
      (now(), 'EXIT_TRIGGERED', 'calm-rise', 'paper-closed', NULL, '{"reason":"STOP","price":"0.000009"}'),
      (now(), 'EXIT_FILLED', 'calm-rise', 'paper-closed', NULL, '{"mode":"paper"}'),
      (now(), 'EXIT_RETRY', 'calm-rise', 'paper-open', NULL, '{}'),
      (now(), 'EXIT_RETRY', 'calm-rise', 'paper-open', NULL, '{}'),
      (now(), 'EXIT_RETRY', 'calm-rise', 'paper-open', 'sample-wallet', '{}'),
      (now(), 'EXIT_RETRY', 'calm-rise', 'paper-open', NULL, '{"mode":"alert"}'),
      (now(), 'EXIT_RETRY', 'calm-rise', 'alert-open', NULL, '{}');
  `);
  expect((await inventory())[0]).toMatchObject({
    fixed_stops: '2', still_closing: '1', closed: '1', recorded_retries: '2',
    closed_missing_basic_evidence: '1', example_closing_position_id: 'paper-open',
    closed_with_basic_evidence: '0', example_closed_position_id: null,
  });
  await db.query(`
    INSERT INTO fills (position_id, side, in_mint, out_mint, in_amount_raw, out_amount_raw,
      usd_value, price_impact_pct, fee_usd, at)
    SELECT 'paper-closed', 'buy', in_mint, out_mint, in_amount_raw, out_amount_raw,
      usd_value, price_impact_pct, fee_usd, at FROM fills WHERE position_id = 'paper-open'
    UNION ALL
    SELECT 'paper-closed', 'sell', out_mint, in_mint, out_amount_raw, 13010000,
      13.01, price_impact_pct, fee_usd, at FROM fills WHERE position_id = 'paper-open';
  `);
  expect((await inventory())[0]).toMatchObject({
    fixed_stops: '2', closed_with_basic_evidence: '1', closed_missing_basic_evidence: '0',
    recorded_retries: '2', example_closed_position_id: 'paper-closed',
  });
});
