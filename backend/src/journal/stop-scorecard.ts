import { Decimal } from 'decimal.js';
import type { StopCase, StopScorecard } from '../contract/schemas.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { d, fmtPrice, fmtUsd, fromRaw } from '../lib/money.js';
import { sequenceNumber } from './canonical.js';

// Grades the fixed stops of one book (08-Stop-Loss-Scorecard.md, method paper-fixed-stop-v1).
// Every amount stays a Decimal until the response is formatted.

export const stopScorecardMethod = 'paper-fixed-stop-v1';

export interface StopFill {
  side: string;
  in_mint: string;
  out_mint: string;
  in_amount_raw: string;
  out_amount_raw: string;
  fee_usd: string;
  at: Date;
}

/** A public journal row for the position (EXIT_TRIGGERED and EXIT_FILLED are the ones read). */
export interface StopEvent {
  seq: string;
  at: Date;
  kind: string;
  payload: Record<string, unknown>;
}

/** One paper position closed or closing at its fixed stop, with its raw fills and public events. */
export interface StopRecord {
  position_id: string;
  status: 'closing' | 'closed';
  token: { mint: string; symbol: string; decimals: number | null };
  qty_raw: string;
  entry_cost_usd: string;
  stop_price: string;
  exit_proceeds_usd: string | null;
  pnl_usd: string | null;
  closed_at: Date | null;
  fills: StopFill[];
  events: StopEvent[];
  retry_count: number;
}

type ResolvedCase = Extract<StopCase, { outcome: { state: 'resolved' } }>;
type Outcome = ResolvedCase['outcome'];

export interface GradedStop {
  case: StopCase;
  /** Signed overrun before rounding; null unless resolved. */
  shortfall: Decimal | null;
  /** Earliest STOP trigger event for the position, ambiguous ones included. */
  firstTrigger: Date | null;
}

function decimal(value: unknown): Decimal | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  try {
    const parsed = d(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

function rawAmount(value: unknown): Decimal | null {
  const parsed = decimal(value);
  return parsed?.isInteger() && parsed.gte(0) ? parsed : null;
}

const one = <T>(items: T[]): T | null => items.length === 1 ? items[0]! : null;
const sameRaw = (left: string, right: string) => {
  const a = rawAmount(left);
  const b = rawAmount(right);
  return a !== null && b !== null && a.eq(b);
};
const stopTriggers = (events: StopEvent[]) =>
  events.filter((event) => event.kind === 'EXIT_TRIGGERED' && event.payload.reason === 'STOP');

/** Fields that do not depend on an observed exit. Unknown or ambiguous inputs stay null. */
function plan(record: StopRecord) {
  const { decimals } = record.token;
  const qtyRaw = rawAmount(record.qty_raw);
  const qty = qtyRaw !== null && decimals !== null && Number.isInteger(decimals) && decimals >= 0
    ? fromRaw(qtyRaw.toFixed(), decimals) : null;
  const cost = d(record.entry_cost_usd);
  const stop = d(record.stop_price);
  const buy = one(record.fills.filter((fill) => fill.side === 'buy'));
  const buyFee = decimal(buy?.fee_usd);
  const planned = qty?.gt(0) && cost.gt(0) && buyFee?.gte(0) ? { fee: buyFee, net: qty.times(stop).minus(buyFee) } : null;
  const trigger = one(stopTriggers(record.events));
  const mark = decimal(trigger?.payload.price);
  return { qty, cost, stop, buy, planned, trigger, mark: mark?.gt(0) ? mark : null };
}

/** The observed result, or null when the closed record cannot be reconciled with the paper model. */
function observe(record: StopRecord, { qty, cost, buy, planned, trigger, mark }: ReturnType<typeof plan>): {
  outcome: Outcome; shortfall: Decimal;
} | null {
  if (record.status !== 'closed' || !qty?.gt(0) || !cost.gt(0) || !planned || !buy || !trigger || !mark) return null;
  const triggers = record.events.filter((event) => event.kind === 'EXIT_TRIGGERED');
  const exit = one(record.events.filter((event) => event.kind === 'EXIT_FILLED'));
  const sell = one(record.fills.filter((fill) => fill.side === 'sell'));
  if (triggers.length !== 1 || exit?.payload.mode !== 'paper' || !sell) return null;

  const { mint } = record.token;
  const buyIn = rawAmount(buy.in_amount_raw);
  const out = rawAmount(sell.out_amount_raw);
  const sellFee = decimal(sell.fee_usd);
  if (buy.in_mint !== USDC_MINT || buy.out_mint !== mint || sell.in_mint !== mint || sell.out_mint !== USDC_MINT) return null;
  if (!sameRaw(buy.out_amount_raw, record.qty_raw) || !sameRaw(sell.in_amount_raw, record.qty_raw)) return null;
  if (!buyIn?.gt(0) || !fromRaw(buyIn.toFixed(), USDC_DECIMALS).plus(planned.fee).eq(cost)) return null;
  if (!out?.gt(0) || !sellFee?.gte(0)) return null;

  const triggerSeq = sequenceNumber(trigger.seq);
  const fillSeq = sequenceNumber(exit.seq);
  const filledAt = sell.at.getTime();
  if (fillSeq <= triggerSeq || buy.at > trigger.at || trigger.at.getTime() > filledAt) return null;
  if (exit.at.getTime() !== filledAt || record.closed_at?.getTime() !== filledAt) return null;

  const net = fromRaw(out.toFixed(), USDC_DECIMALS).minus(sellFee);
  const pnl = net.minus(cost);
  const stored = [[record.exit_proceeds_usd, net], [record.pnl_usd, pnl]] as const;
  if (stored.some(([value, expected]) => !decimal(value)?.eq(expected))) return null;
  const reported = [[exit.payload.proceeds_usd, net], [exit.payload.pnl_usd, pnl]] as const;
  if (reported.some(([value, expected]) => value !== undefined && !decimal(value)?.eq(expected))) return null;

  const shortfall = planned.net.minus(net);
  return {
    shortfall,
    outcome: {
      state: 'resolved',
      quote_out_raw: out.toFixed(),
      exit_fee_usd: fmtUsd(sellFee),
      net_proceeds_usd: fmtUsd(net),
      paper_loss_usd: fmtUsd(cost.minus(net)),
      shortfall_usd: fmtUsd(shortfall),
      shortfall_pct_of_entry: shortfall.times(100).div(cost).toFixed(2, Decimal.ROUND_HALF_UP),
      within_budget: shortfall.lte(0),
      recorded_at: sell.at.toISOString(),
      elapsed_ms: filledAt - trigger.at.getTime(),
      fill_seq: fillSeq,
    },
  };
}

export function gradeStop(record: StopRecord): GradedStop {
  const inputs = plan(record);
  const { qty, cost, stop, planned, trigger, mark } = inputs;
  const base = {
    position_id: record.position_id,
    token: { mint: record.token.mint, symbol: record.token.symbol },
    qty: qty?.toFixed() ?? null,
    entry_cost_usd: fmtUsd(cost),
    stop_price: fmtPrice(stop),
    planned_exit_fee_usd: planned ? fmtUsd(planned.fee) : null,
    planned_loss_usd: planned ? fmtUsd(cost.minus(planned.net)) : null,
    triggered_at: trigger?.at.toISOString() ?? null,
    trigger_price: mark ? fmtPrice(mark) : null,
    trigger_seq: trigger ? sequenceNumber(trigger.seq) : null,
    retry_count: record.retry_count,
  };
  const firstTrigger = stopTriggers(record.events)
    .reduce<Date | null>((first, { at }) => first === null || at < first ? at : first, null);
  const observed = observe(record, inputs);
  if (!observed) {
    const state = record.status === 'closing' ? 'unresolved' : 'incomplete';
    return { case: { ...base, outcome: { state } }, shortfall: null, firstTrigger };
  }
  // observe() only succeeds when every planned and trigger field above is known.
  return { case: { ...base, outcome: observed.outcome } as ResolvedCase, shortfall: observed.shortfall, firstTrigger };
}

const triggerTime = (row: StopCase) => row.triggered_at === null ? null : Date.parse(row.triggered_at);
const byId = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

/** Newest trigger first, unknown triggers last, then position ID (code point order). */
function byTrigger(left: StopCase, right: StopCase): number {
  const a = triggerTime(left);
  const b = triggerTime(right);
  if (a !== b) {
    if (a === null) return 1;
    if (b === null) return -1;
    return b - a;
  }
  return byId(left.position_id, right.position_id);
}

export function buildStopScorecard({ bookId, asOf, records, limit, offset }: {
  bookId: string; asOf: Date; records: StopRecord[]; limit: number; offset: number;
}): StopScorecard {
  const graded = records.map(gradeStop);
  const summary: Omit<StopScorecard['summary'], 'worst_over_budget'> = {
    triggered: graded.length, closed: 0, unresolved: 0, within_budget: 0, over_budget: 0, incomplete: 0,
  };
  let worst: { row: ResolvedCase; shortfall: Decimal } | null = null;
  let firstTrigger: Date | null = null;
  for (const { case: row, shortfall, firstTrigger: first } of graded) {
    if (first && (firstTrigger === null || first < firstTrigger)) firstTrigger = first;
    if (row.outcome.state === 'unresolved') {
      summary.unresolved += 1;
      continue;
    }
    summary.closed += 1;
    if (row.outcome.state !== 'resolved' || shortfall === null) {
      summary.incomplete += 1;
    } else if (row.outcome.within_budget) {
      summary.within_budget += 1;
    } else {
      summary.over_budget += 1;
      const better = worst === null || shortfall.gt(worst.shortfall)
        || (shortfall.eq(worst.shortfall) && byId(row.position_id, worst.row.position_id) < 0);
      if (better) worst = { row: row as ResolvedCase, shortfall };
    }
  }
  const cases = graded.map(({ case: row }) => row).sort(byTrigger);
  return {
    method: stopScorecardMethod,
    book_id: bookId,
    as_of: asOf.toISOString(),
    first_trigger_at: firstTrigger?.toISOString() ?? null,
    summary: { ...summary, worst_over_budget: worst?.row ?? null },
    cases: { items: cases.slice(offset, offset + limit), total: cases.length, limit, offset },
  };
}
