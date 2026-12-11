import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { positionDetailSchema, stopScorecardSchema } from '../../src/contract/schemas.js';
import { d, fmtUsd } from '../../src/lib/money.js';

function fixture(name: string) {
  return stopScorecardSchema.parse(readFixture(name));
}

function readFixture(name: string): unknown {
  const file = new URL(`../../src/contract/fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, 'utf8'));
}

it('STOPCARD-001 exposes an empty cohort and all four example outcomes', () => {
  const empty = fixture('stop-scorecard-empty');
  expect(empty.cases.total).toBe(0);
  expect(empty.summary.worst_over_budget).toBeNull();
  const card = fixture('stop-scorecard');
  expect(card.cases.items.map(row => row.outcome.state)).toEqual([
    'resolved', 'unresolved', 'incomplete', 'resolved',
  ]);
  expect(card.summary.triggered).toBe(card.cases.total);
  expect(card.summary.triggered).toBe(card.summary.closed + card.summary.unresolved);
  expect(card.summary.closed).toBe(card.summary.within_budget + card.summary.over_budget + card.summary.incomplete);
});

it('STOPCARD-001 reconciles quoted outcomes with the stored stop and modeled fees', () => {
  const card = fixture('stop-scorecard');
  for (const row of card.cases.items) {
    const result = row.outcome;
    if (result.state !== 'resolved') continue;
    const target = d(row.qty!).times(row.stop_price).minus(row.planned_exit_fee_usd!);
    const proceeds = d(result.quote_out_raw).div(1_000_000).minus(result.exit_fee_usd);
    const shortfall = target.minus(proceeds);
    expect(row.planned_loss_usd).toBe(fmtUsd(d(row.entry_cost_usd).minus(target)));
    expect(result.net_proceeds_usd).toBe(fmtUsd(proceeds));
    expect(result.paper_loss_usd).toBe(fmtUsd(d(row.entry_cost_usd).minus(proceeds)));
    expect(result.shortfall_usd).toBe(fmtUsd(shortfall));
    expect(result.shortfall_pct_of_entry).toBe(shortfall.times(100).div(row.entry_cost_usd).toFixed(2));
    expect(result.within_budget).toBe(shortfall.lte(0));
    expect(result.elapsed_ms).toBe(Date.parse(result.recorded_at) - Date.parse(row.triggered_at!));
  }
});

it('STOPCARD-001 links the worst stop to its matching public timeline across UTC days', () => {
  const card = fixture('stop-scorecard');
  const detail = positionDetailSchema.parse(readFixture('stop-position-detail'));
  const row = card.cases.items.find(item => item.position_id === card.summary.worst_over_budget?.position_id);
  if (!row || row.outcome.state !== 'resolved') throw new Error('Missing worst stop');
  expect(card.summary.worst_over_budget).toEqual(row);
  const { fill_seq, recorded_at, net_proceeds_usd } = row.outcome;
  expect(detail.id).toBe(row.position_id);
  expect(detail.events.find(e => e.seq === row.trigger_seq)).toMatchObject({
    kind: 'EXIT_TRIGGERED', at: row.triggered_at, payload: { reason: 'STOP', price: row.trigger_price },
  });
  expect(detail.events.find(e => e.seq === fill_seq)).toMatchObject({
    kind: 'EXIT_FILLED', at: recorded_at, payload: { proceeds_usd: net_proceeds_usd },
  });
  expect(detail.events.filter(e => e.kind === 'EXIT_RETRY')).toHaveLength(row.retry_count);
  expect(row.triggered_at?.slice(0, 10)).not.toBe(row.outcome.recorded_at.slice(0, 10));
});

it('STOPCARD-001 rejects a fill amount on an unresolved stop', () => {
  const card = fixture('stop-scorecard');
  const row = card.cases.items.find(item => item.outcome.state === 'unresolved')!;
  const cases = { ...card.cases, items: [{ ...row, outcome: { state: 'unresolved', net_proceeds_usd: '0.00' } }] };
  expect(stopScorecardSchema.safeParse({ ...card, cases }).success).toBe(false);
});
