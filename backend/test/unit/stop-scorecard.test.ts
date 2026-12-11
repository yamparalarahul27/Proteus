import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stopScorecardSchema } from '../../src/contract/schemas.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { buildStopScorecard, gradeStop, type StopRecord } from '../../src/journal/stop-scorecard.js';

const at = (iso: string) => new Date(iso);
const asOf = at('2026-12-11T00:05:00.000Z');

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../src/contract/fixtures/${name}.json`, import.meta.url), 'utf8'));
}

/** Raw records behind the four cases of the mixed sample in `stop-scorecard.json`. */
function overRecord(): StopRecord {
  const mint = 'sample-mint-over';
  return {
    position_id: 'pos_sample_stop_over', status: 'closed',
    token: { mint, symbol: 'DEMO-OVER', decimals: 6 },
    qty_raw: '1000000000', entry_cost_usd: '100', stop_price: '0.09',
    exit_proceeds_usd: '86.98', pnl_usd: '-13.02', closed_at: at('2026-12-11T00:00:25.000Z'),
    fills: [
      { side: 'buy', in_mint: USDC_MINT, out_mint: mint, in_amount_raw: '99990000', out_amount_raw: '1000000000',
        fee_usd: '0.01', at: at('2026-12-10T22:00:00.000Z') },
      { side: 'sell', in_mint: mint, out_mint: USDC_MINT, in_amount_raw: '1000000000', out_amount_raw: '87000000',
        fee_usd: '0.02', at: at('2026-12-11T00:00:25.000Z') },
    ],
    events: [
      { seq: '501', at: at('2026-12-10T23:59:52.000Z'), kind: 'EXIT_TRIGGERED', payload: { reason: 'STOP', price: '0.088' } },
      { seq: '503', at: at('2026-12-11T00:00:25.000Z'), kind: 'EXIT_FILLED', payload: {
        mode: 'paper', proceeds_usd: '86.98', price: '0.08698', pnl_usd: '-13.02', tx_signature: null,
      } },
    ],
    retry_count: 1,
  };
}

function pendingRecord(): StopRecord {
  const mint = 'sample-mint-pending';
  return {
    position_id: 'pos_sample_stop_pending', status: 'closing',
    token: { mint, symbol: 'DEMO-PENDING', decimals: 6 },
    qty_raw: '50000000', entry_cost_usd: '100', stop_price: '1.8',
    exit_proceeds_usd: null, pnl_usd: null, closed_at: null,
    fills: [{ side: 'buy', in_mint: USDC_MINT, out_mint: mint, in_amount_raw: '99990000', out_amount_raw: '50000000',
      fee_usd: '0.01', at: at('2026-12-10T21:00:00.000Z') }],
    events: [{ seq: '498', at: at('2026-12-10T23:58:00.000Z'), kind: 'EXIT_TRIGGERED', payload: { reason: 'STOP', price: '1.79' } }],
    retry_count: 2,
  };
}

function legacyRecord(): StopRecord {
  return {
    position_id: 'pos_sample_stop_legacy', status: 'closed',
    token: { mint: 'sample-mint-legacy', symbol: 'DEMO-LEGACY', decimals: 6 },
    qty_raw: '100000000', entry_cost_usd: '100', stop_price: '0.9',
    exit_proceeds_usd: '88', pnl_usd: '-12', closed_at: at('2026-12-10T23:57:30.000Z'),
    fills: [],
    events: [{ seq: '495', at: at('2026-12-10T23:57:00.000Z'), kind: 'EXIT_TRIGGERED', payload: { reason: 'STOP', price: '0.89' } }],
    retry_count: 0,
  };
}

function withinRecord(): StopRecord {
  const mint = 'sample-mint-within';
  return {
    position_id: 'pos_sample_stop_within', status: 'closed',
    token: { mint, symbol: 'DEMO-WITHIN', decimals: 6 },
    qty_raw: '100000000', entry_cost_usd: '50', stop_price: '0.45',
    exit_proceeds_usd: '45.19', pnl_usd: '-4.81', closed_at: at('2026-12-10T23:56:02.000Z'),
    fills: [
      { side: 'buy', in_mint: USDC_MINT, out_mint: mint, in_amount_raw: '49990000', out_amount_raw: '100000000',
        fee_usd: '0.01', at: at('2026-12-10T20:00:00.000Z') },
      { side: 'sell', in_mint: mint, out_mint: USDC_MINT, in_amount_raw: '100000000', out_amount_raw: '45200000',
        fee_usd: '0.01', at: at('2026-12-10T23:56:02.000Z') },
    ],
    events: [
      { seq: '490', at: at('2026-12-10T23:56:00.000Z'), kind: 'EXIT_TRIGGERED', payload: { reason: 'STOP', price: '0.449' } },
      { seq: '491', at: at('2026-12-10T23:56:02.000Z'), kind: 'EXIT_FILLED', payload: {
        mode: 'paper', proceeds_usd: '45.19', price: '0.4519', pnl_usd: '-4.81', tx_signature: null,
      } },
    ],
    retry_count: 0,
  };
}

const sampleRecords = () => [withinRecord(), legacyRecord(), overRecord(), pendingRecord()];

/** Replaces the sell fill and the stored close so they agree with a different quote. */
function sold(record: StopRecord, { outRaw, fee = '0.02', proceeds, pnl }: {
  outRaw: string; fee?: string; proceeds: string; pnl: string;
}): StopRecord {
  const [buy, sell] = record.fills;
  const [trigger, filled] = record.events;
  return {
    ...record, exit_proceeds_usd: proceeds, pnl_usd: pnl,
    fills: [buy!, { ...sell!, out_amount_raw: outRaw, fee_usd: fee }],
    events: [trigger!, { ...filled!, payload: { ...filled!.payload, proceeds_usd: proceeds, pnl_usd: pnl } }],
  };
}

const outcome = (record: StopRecord) => gradeStop(record).case.outcome;

describe('STOPCARD-002 paper-fixed-stop-v1 grader', () => {
  it('STOPCARD-002 rebuilds the mixed sample response exactly from raw records', () => {
    const card = buildStopScorecard({ bookId: 'trending-control', asOf, records: sampleRecords(), limit: 50, offset: 0 });
    expect(stopScorecardSchema.parse(card)).toEqual(card);
    expect(card).toEqual(fixture('stop-scorecard'));
  });

  it('STOPCARD-002 returns the empty response for a book without fixed stops', () => {
    const card = buildStopScorecard({ bookId: 'calm-rise', asOf, records: [], limit: 50, offset: 0 });
    expect(card).toEqual(fixture('stop-scorecard-empty'));
  });

  it('STOPCARD-002 grades from raw amounts with the entry-time modeled fee for the plan and the sell fee for the exit', () => {
    const graded = gradeStop(overRecord()).case;
    expect(graded).toMatchObject({ planned_exit_fee_usd: '0.01', planned_loss_usd: '10.01' });
    expect(graded.outcome).toMatchObject({ state: 'resolved', quote_out_raw: '87000000', exit_fee_usd: '0.02',
      net_proceeds_usd: '86.98', shortfall_usd: '3.01', within_budget: false });

    // A higher fee at exit changes the observed result but never the plan made at entry.
    const higherExitFee = gradeStop(sold(overRecord(), { outRaw: '87000000', fee: '0.25', proceeds: '86.75', pnl: '-13.25' }));
    expect(higherExitFee.case).toMatchObject({ planned_exit_fee_usd: '0.01', planned_loss_usd: '10.01' });
    expect(higherExitFee.case.outcome).toMatchObject({ exit_fee_usd: '0.25', net_proceeds_usd: '86.75',
      paper_loss_usd: '13.25', shortfall_usd: '3.24', shortfall_pct_of_entry: '3.24' });
  });

  it('STOPCARD-002 grades a sub-cent overrun as over budget before rounding', () => {
    const result = gradeStop(sold(overRecord(), { outRaw: '90009999', fee: '0.02', proceeds: '89.989999', pnl: '-10.010001' }));
    expect(result.case.outcome).toMatchObject({
      state: 'resolved', net_proceeds_usd: '89.99', paper_loss_usd: '10.01', shortfall_usd: '0.00',
      shortfall_pct_of_entry: '0.00', within_budget: false,
    });
    expect(result.shortfall?.toFixed()).toBe('0.000001');
  });

  it('STOPCARD-002 grades an exit exactly at the plan as within budget', () => {
    expect(outcome(sold(overRecord(), { outRaw: '90010000', fee: '0.02', proceeds: '89.99', pnl: '-10.01' }))).toMatchObject({
      state: 'resolved', net_proceeds_usd: '89.99', paper_loss_usd: '10.01', shortfall_usd: '0.00',
      shortfall_pct_of_entry: '0.00', within_budget: true,
    });
  });

  it('STOPCARD-002 keeps six-decimal USDC output exact and rounds half up only at the end', () => {
    expect(outcome(sold(overRecord(), { outRaw: '87655000', proceeds: '87.635', pnl: '-12.365' }))).toMatchObject({
      quote_out_raw: '87655000', net_proceeds_usd: '87.64', paper_loss_usd: '12.37', shortfall_usd: '2.36',
      shortfall_pct_of_entry: '2.36', within_budget: false,
    });
    expect(outcome(sold(overRecord(), { outRaw: '87654321', proceeds: '87.634321', pnl: '-12.365679' }))).toMatchObject({
      quote_out_raw: '87654321', net_proceeds_usd: '87.63', paper_loss_usd: '12.37', shortfall_usd: '2.36',
    });
  });

  it('STOPCARD-002 reports a negative overrun as within budget', () => {
    const result = gradeStop(withinRecord());
    expect(result.case.outcome).toMatchObject({ shortfall_usd: '-0.20', shortfall_pct_of_entry: '-0.40', within_budget: true });
    expect(result.shortfall?.toFixed()).toBe('-0.2');
  });

  it('STOPCARD-002 allows the trigger and the fill to share a timestamp', () => {
    const record = overRecord();
    const coincident = { ...record, events: [{ ...record.events[0]!, at: record.fills[1]!.at }, record.events[1]!] };
    expect(outcome(coincident)).toMatchObject({ state: 'resolved', elapsed_ms: 0 });
  });

  it('STOPCARD-002 marks a zero-cost stop incomplete without a plan', () => {
    const record = overRecord();
    const graded = gradeStop({ ...record, entry_cost_usd: '0' }).case;
    expect(graded).toMatchObject({ entry_cost_usd: '0.00', planned_exit_fee_usd: null, planned_loss_usd: null,
      outcome: { state: 'incomplete' } });
  });

  it('STOPCARD-002 marks missing token decimals incomplete with unknown quantity and plan', () => {
    const graded = gradeStop({ ...overRecord(), token: { ...overRecord().token, decimals: null } }).case;
    expect(graded).toMatchObject({ qty: null, planned_exit_fee_usd: null, planned_loss_usd: null, trigger_seq: 501,
      outcome: { state: 'incomplete' } });
    const pending = gradeStop({ ...pendingRecord(), token: { ...pendingRecord().token, decimals: null } }).case;
    expect(pending).toMatchObject({ qty: null, planned_loss_usd: null, retry_count: 2, outcome: { state: 'unresolved' } });
  });

  it('STOPCARD-002 marks duplicate fills incomplete', () => {
    const record = overRecord();
    const [buy, sell] = record.fills;
    expect(gradeStop({ ...record, fills: [buy!, sell!, sell!] }).case).toMatchObject({
      planned_loss_usd: '10.01', outcome: { state: 'incomplete' },
    });
    expect(gradeStop({ ...record, fills: [buy!, buy!, sell!] }).case).toMatchObject({
      planned_exit_fee_usd: null, planned_loss_usd: null, outcome: { state: 'incomplete' },
    });
  });

  it('STOPCARD-002 marks unequal token amounts or the wrong mints incomplete', () => {
    const record = overRecord();
    const [buy, sell] = record.fills;
    for (const fills of [
      [buy!, { ...sell!, in_amount_raw: '999999999' }],
      [{ ...buy!, out_amount_raw: '1000000001' }, sell!],
      [buy!, { ...sell!, out_mint: 'other-mint' }],
      [{ ...buy!, in_mint: 'other-mint' }, sell!],
      [buy!, { ...sell!, in_mint: 'other-mint' }],
      [{ ...buy!, in_amount_raw: '99980000' }, sell!],
      [buy!, { ...sell!, out_amount_raw: '0' }],
    ]) {
      expect(outcome({ ...record, fills })).toEqual({ state: 'incomplete' });
    }
  });

  it('STOPCARD-002 marks proceeds or PnL that disagree with the paper model incomplete', () => {
    const record = overRecord();
    const [trigger, filled] = record.events;
    expect(outcome({ ...record, exit_proceeds_usd: '86.97' })).toEqual({ state: 'incomplete' });
    expect(outcome({ ...record, pnl_usd: '-13.03' })).toEqual({ state: 'incomplete' });
    expect(outcome({ ...record, exit_proceeds_usd: null })).toEqual({ state: 'incomplete' });
    expect(outcome({ ...record, events: [trigger!, { ...filled!, payload: { ...filled!.payload, proceeds_usd: '87' } }] }))
      .toEqual({ state: 'incomplete' });
  });

  it('STOPCARD-002 marks inverted timestamps, sequence or stored close incomplete', () => {
    const record = overRecord();
    const [trigger, filled] = record.events;
    const [buy, sell] = record.fills;
    const late = at('2026-12-11T00:00:26.000Z');
    for (const changed of [
      { events: [{ ...trigger!, at: late }, filled!] },
      { events: [{ ...trigger!, seq: '504' }, filled!] },
      { events: [trigger!, { ...filled!, at: late }] },
      { fills: [{ ...buy!, at: late }, sell!] },
      { closed_at: late },
      { closed_at: null },
    ]) {
      expect(outcome({ ...record, ...changed })).toEqual({ state: 'incomplete' });
    }
  });

  it('STOPCARD-002 requires one STOP trigger with a valid mark and one paper fill event', () => {
    const record = overRecord();
    const [trigger, filled] = record.events;
    const graded = (events: StopRecord['events']) => gradeStop({ ...record, events }).case;

    expect(graded([filled!])).toMatchObject({ triggered_at: null, trigger_price: null, trigger_seq: null, outcome: { state: 'incomplete' } });
    expect(graded([trigger!, { ...trigger!, seq: '502' }, filled!])).toMatchObject({
      triggered_at: null, trigger_price: null, trigger_seq: null, outcome: { state: 'incomplete' },
    });
    for (const price of ['0', '-1', 'not-a-price', undefined]) {
      expect(graded([{ ...trigger!, payload: { reason: 'STOP', price } }, filled!])).toMatchObject({
        triggered_at: '2026-12-10T23:59:52.000Z', trigger_price: null, trigger_seq: 501, outcome: { state: 'incomplete' },
      });
    }
    expect(graded([trigger!])).toMatchObject({ trigger_seq: 501, outcome: { state: 'incomplete' } });
    expect(graded([trigger!, filled!, { ...filled!, seq: '504' }]).outcome).toEqual({ state: 'incomplete' });
    expect(graded([trigger!, { ...filled!, payload: { ...filled!.payload, mode: 'auto' } }]).outcome).toEqual({ state: 'incomplete' });
    expect(graded([trigger!, { ...trigger!, seq: '502', payload: { reason: 'TRAIL', price: '0.09' } }, filled!]).outcome)
      .toEqual({ state: 'incomplete' });
  });

  it('STOPCARD-002 keeps a closing stop unresolved with its trigger, plan and retries but no result', () => {
    const graded = gradeStop(pendingRecord()).case;
    expect(graded).toEqual({
      position_id: 'pos_sample_stop_pending', token: { mint: 'sample-mint-pending', symbol: 'DEMO-PENDING' },
      qty: '50', entry_cost_usd: '100.00', stop_price: '1.8', planned_exit_fee_usd: '0.01', planned_loss_usd: '10.01',
      triggered_at: '2026-12-10T23:58:00.000Z', trigger_price: '1.79', trigger_seq: 498, retry_count: 2,
      outcome: { state: 'unresolved' },
    });
    // A sell fill on a closing record does not make it resolved.
    const record = overRecord();
    expect(outcome({ ...record, status: 'closing' })).toEqual({ state: 'unresolved' });
  });

  it('STOPCARD-002 serializes sequence numbers with the safe integer conversion', () => {
    const record = overRecord();
    const [trigger, filled] = record.events;
    expect(() => gradeStop({ ...record, events: [{ ...trigger!, seq: '9007199254740993' }, filled!] })).toThrow(RangeError);
  });
});

describe('STOPCARD-002 book summary and paging', () => {
  const page = (records: StopRecord[], limit = 50, offset = 0) =>
    buildStopScorecard({ bookId: 'trending-control', asOf, records, limit, offset });

  it('STOPCARD-002 counts every stop before paging and keeps the worst graded overrun outside the page', () => {
    const card = page(sampleRecords(), 1, 3);
    expect(card.cases).toMatchObject({ total: 4, limit: 1, offset: 3, items: [{ position_id: 'pos_sample_stop_within' }] });
    expect(card.summary).toMatchObject({ triggered: 4, closed: 3, unresolved: 1, within_budget: 1, over_budget: 1, incomplete: 1 });
    expect(card.summary.worst_over_budget?.position_id).toBe('pos_sample_stop_over');
    expect(card.first_trigger_at).toBe('2026-12-10T23:56:00.000Z');
    expect(page(sampleRecords(), 50, 10).cases).toEqual({ items: [], total: 4, limit: 50, offset: 10 });
  });

  it('STOPCARD-002 ranks the worst overrun by unrounded dollars, then by position ID', () => {
    const small = { ...sold(overRecord(), { outRaw: '90009999', proceeds: '89.989999', pnl: '-10.010001' }), position_id: 'pos_a' };
    const bigB = { ...overRecord(), position_id: 'pos_c' };
    const bigA = { ...overRecord(), position_id: 'pos_b' };
    expect(page([small, bigB, bigA]).summary.worst_over_budget?.position_id).toBe('pos_b');
    expect(page([small]).summary.worst_over_budget).toMatchObject({ position_id: 'pos_a', outcome: { shortfall_usd: '0.00' } });
    expect(page([withinRecord(), legacyRecord(), pendingRecord()]).summary.worst_over_budget).toBeNull();
  });

  it('STOPCARD-002 orders by trigger time descending with unknown triggers last, then by position ID', () => {
    const noTrigger = (id: string) => ({ ...legacyRecord(), position_id: id, events: [] });
    const same = (id: string) => ({ ...withinRecord(), position_id: id });
    const card = page([noTrigger('pos_z'), same('pos_y'), noTrigger('pos_a'), overRecord(), same('pos_b')]);
    expect(card.cases.items.map((row) => row.position_id)).toEqual([
      'pos_sample_stop_over', 'pos_b', 'pos_y', 'pos_a', 'pos_z',
    ]);
  });

  it('STOPCARD-002 takes the first trigger from every known STOP event, including ambiguous ones', () => {
    const record = overRecord();
    const early = { ...record.events[0]!, seq: '400', at: at('2026-12-09T10:00:00.000Z') };
    const card = page([{ ...record, events: [early, ...record.events] }, withinRecord()]);
    expect(card.first_trigger_at).toBe('2026-12-09T10:00:00.000Z');
    expect(card.cases.items[0]).toMatchObject({ position_id: 'pos_sample_stop_within' });
    expect(page([legacyRecord()].map((row) => ({ ...row, events: [] }))).first_trigger_at).toBeNull();
  });
});
