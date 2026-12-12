import { z } from 'zod';
import type {
  ApiError, BookDetail, BookSummary, Candle, ExitReason, ExitsRequest, Fill, Health, Iso, JournalEvent, Mode, Page,
  Position, PositionDetail, PreparedSignal, Price, Proof, RegimeSnapshot, RegimeState, Scorecard, ScreenRow,
  Signal, SignalStatus, SourceHealth, TokenDetail, Usd, WsEvent,
} from './api.js';

const decimalSchema = z.string().regex(/^-?\d+(?:\.\d+)?$/);
export const usdSchema = decimalSchema satisfies z.ZodType<Usd>;
export const priceSchema = decimalSchema satisfies z.ZodType<Price>;
export const isoSchema = z.iso.datetime() satisfies z.ZodType<Iso>;
export const modeSchema = z.enum(['paper', 'alert', 'auto']) satisfies z.ZodType<Mode>;
export const regimeStateSchema = z.enum(['RISK_ON', 'RISK_OFF']) satisfies z.ZodType<RegimeState>;
export const exitReasonSchema = z.enum(['STOP', 'TRAIL', 'TIME', 'KILL', 'MANUAL']) satisfies z.ZodType<ExitReason>;
export const signalStatusSchema = z.enum([
  'pending', 'prepared', 'submitted', 'filled', 'expired', 'skipped', 'rejected', 'failed',
]) satisfies z.ZodType<SignalStatus>;

const count = z.int().nonnegative();
const side = z.enum(['buy', 'sell']);
// Token logo URL (03-Contracts §1). Added after the first release, so a reply
// from an older backend without the field reads as null instead of failing.
const imageUrlSchema = z.string().nullable().default(null);

export const sourceHealthSchema = z.strictObject({
  last_ok_at: isoSchema.nullable(), stale: z.boolean(), last_error: z.string().nullable(),
}) satisfies z.ZodType<SourceHealth>;

export const healthSchema = z.strictObject({
  status: z.enum(['ok', 'degraded']),
  sources: z.strictObject({ coingecko: sourceHealthSchema, jupiter: sourceHealthSchema, rpc: sourceHealthSchema }),
  regime: regimeStateSchema.nullable(), kill_switch: z.boolean(), server_time: isoSchema,
}) satisfies z.ZodType<Health>;

export const regimeSnapshotSchema = z.strictObject({
  at: isoSchema, sol_price: priceSchema, sol_3d_avg: priceSchema, breadth_up_pct: decimalSchema,
  breadth_count: count, state: regimeStateSchema,
}) satisfies z.ZodType<RegimeSnapshot>;

export const scorecardSchema = z.strictObject({
  trades: count, wins: count, win_rate_pct: decimalSchema, net_pnl_usd: usdSchema, avg_pnl_usd: usdSchema,
  max_drawdown_usd: usdSchema, open_count: count, open_unrealized_usd: usdSchema, open_cost_usd: usdSchema,
}) satisfies z.ZodType<Scorecard>;

export const bookSummarySchema = z.strictObject({
  id: z.string(), name: z.string(), recipe: z.string(), live_mode: z.enum(['off', 'alert', 'auto']), enabled: z.boolean(),
  description: z.string(), scorecard: scorecardSchema, last_run_at: isoSchema.nullable(), next_run_at: isoSchema,
}) satisfies z.ZodType<BookSummary>;

export const bookDetailSchema = bookSummarySchema.extend({
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  risk: z.strictObject({
    risk_per_trade_usd: usdSchema, max_open: count, pot_usd: usdSchema, daily_loss_limit_usd: usdSchema,
    impact_cap_pct: decimalSchema,
  }),
  equity: z.array(z.strictObject({ at: isoSchema, cum_pnl_usd: usdSchema })),
  brake_tripped_today: z.boolean(),
}) satisfies z.ZodType<BookDetail>;

export const positionSchema = z.strictObject({
  id: z.string(), book_id: z.string(), mode: modeSchema, wallet: z.string().nullable(),
  token: z.strictObject({ mint: z.string(), symbol: z.string(), name: z.string(), image_url: imageUrlSchema }),
  status: z.enum(['open', 'closing', 'closed']), qty: decimalSchema, entry_cost_usd: usdSchema,
  entry_price: priceSchema, stop_price: priceSchema, trail_armed: z.boolean(), trail_price: priceSchema.nullable(),
  // Added with B21, so a reply from an older backend reads as null instead of failing.
  trail_trigger_pct: decimalSchema.nullable().default(null),
  high_price: priceSchema, last_price: priceSchema, last_price_at: isoSchema, unrealized_pnl_usd: usdSchema.nullable(),
  opened_at: isoSchema, closes_by: isoSchema, exit_reason: exitReasonSchema.nullable(), exit_price: priceSchema.nullable(),
  closed_at: isoSchema.nullable(), pnl_usd: usdSchema.nullable(),
}) satisfies z.ZodType<Position>;

/** B21: move an open alert position's stop and trail start (03-Contracts §2.2). */
export const exitsRequestSchema = z.strictObject({
  stop_move_pct: decimalSchema, trail_trigger_pct: decimalSchema.nullable(),
}) satisfies z.ZodType<ExitsRequest>;

export const fillSchema = z.strictObject({
  side, usd_value: usdSchema, price_impact_pct: decimalSchema, fee_usd: usdSchema, tx_signature: z.string().nullable(), at: isoSchema,
}) satisfies z.ZodType<Fill>;

export const journalEventSchema = z.strictObject({
  seq: count, at: isoSchema, kind: z.string(), book_id: z.string().nullable(), position_id: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
}) satisfies z.ZodType<JournalEvent>;

export const positionDetailSchema = positionSchema.extend({
  fills: z.array(fillSchema), events: z.array(journalEventSchema),
}) satisfies z.ZodType<PositionDetail>;

export const screenRowSchema = z.strictObject({
  mint: z.string(), symbol: z.string(), image_url: imageUrlSchema, passed: z.boolean(), reasons: z.array(z.string()),
  liquidity_usd: usdSchema, volume_24h_usd: usdSchema, pool_age_days: decimalSchema, price_usd: priceSchema,
}) satisfies z.ZodType<ScreenRow>;

export const candleSchema = z.strictObject({
  ts: isoSchema, open: priceSchema, high: priceSchema, low: priceSchema, close: priceSchema, volume_usd: usdSchema,
}) satisfies z.ZodType<Candle>;

export const tokenDetailSchema = z.strictObject({
  mint: z.string(), symbol: z.string(), name: z.string(), image_url: imageUrlSchema, decimals: count.nullable(),
  mint_authority_revoked: z.boolean().nullable(), freeze_authority_revoked: z.boolean().nullable(),
  pools: z.array(z.strictObject({
    address: z.string(), dex: z.string(), liquidity_usd: usdSchema, volume_24h_usd: usdSchema,
    price_usd: priceSchema, created_at: isoSchema,
  })),
  screen: z.strictObject({ run_at: isoSchema, passed: z.boolean(), reasons: z.array(z.string()) }).nullable(),
  candles_day: z.array(candleSchema),
}) satisfies z.ZodType<TokenDetail>;

export const signalSchema = z.strictObject({
  id: z.string(), book_id: z.string(), wallet: z.string(), side,
  token: z.strictObject({ mint: z.string(), symbol: z.string(), image_url: imageUrlSchema }), position_id: z.string().nullable(),
  notional_usd: usdSchema.nullable(), reason: z.string(), status: signalStatusSchema, reject_reason: z.string().nullable(),
  created_at: isoSchema, expires_at: isoSchema,
}) satisfies z.ZodType<Signal>;

export const preparedSignalSchema = z.strictObject({
  signal_id: z.string(), request_id: z.string(), transaction: z.base64(),
  quote: z.strictObject({
    in_usd: usdSchema, out_amount: z.string().regex(/^\d+$/), price_impact_pct: decimalSchema,
    // Older backends omit the output asset; the units then stay unknown (null) and the dashboard refuses to show an amount.
    out_mint: z.string().nullable().default(null), out_symbol: z.string().nullable().default(null),
    out_decimals: z.number().int().min(0).nullable().default(null), out_ui_amount: decimalSchema.nullable().default(null),
  }),
  expires_at: isoSchema,
}) satisfies z.ZodType<PreparedSignal>;

export const proofSchema = z.strictObject({
  day: z.iso.date(), row_count: count, first_seq: count.nullable(), last_seq: count.nullable(),
  sha256: z.string().regex(/^[a-f\d]{64}$/), memo: z.string(), tx_signature: z.string().nullable(),
  status: z.enum(['pending', 'posted', 'failed']), explorer_url: z.url().nullable(),
}) satisfies z.ZodType<Proof>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.strictObject({ items: z.array(item), total: count, limit: count, offset: count });
}

export const apiErrorSchema = z.strictObject({
  error: z.strictObject({ code: z.string(), message: z.string() }),
}) satisfies z.ZodType<ApiError>;

export const wsEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('signal.created'), at: isoSchema, data: signalSchema }),
  z.strictObject({ type: z.literal('signal.updated'), at: isoSchema, data: signalSchema }),
  z.strictObject({ type: z.literal('position.opened'), at: isoSchema, data: positionSchema }),
  z.strictObject({ type: z.literal('position.updated'), at: isoSchema, data: positionSchema }),
  z.strictObject({ type: z.literal('position.closed'), at: isoSchema, data: positionSchema }),
  z.strictObject({ type: z.literal('regime.changed'), at: isoSchema, data: regimeSnapshotSchema }),
  z.strictObject({ type: z.literal('health.changed'), at: isoSchema, data: healthSchema }),
  z.strictObject({ type: z.literal('proof.posted'), at: isoSchema, data: proofSchema }),
]) satisfies z.ZodType<WsEvent>;

export const regimeResponseSchema = z.strictObject({ latest: regimeSnapshotSchema.nullable(), history: z.array(regimeSnapshotSchema) });
export const booksResponseSchema = z.array(bookSummarySchema);
export const positionsResponseSchema = pageSchema(positionSchema) satisfies z.ZodType<Page<Position>>;
export const screenerResponseSchema = z.strictObject({ run_at: isoSchema.nullable(), rows: z.array(screenRowSchema) });
export const journalResponseSchema = z.array(journalEventSchema);
export const proofsResponseSchema = z.array(proofSchema);

const stopCaseBase = z.strictObject({
  position_id: z.string(),
  token: z.strictObject({ mint: z.string(), symbol: z.string() }),
  entry_cost_usd: usdSchema,
  stop_price: priceSchema,
  retry_count: count,
});

const stopEvidence = z.strictObject({
  qty: z.string().regex(/^\d+(?:\.\d+)?$/),
  planned_exit_fee_usd: usdSchema,
  planned_loss_usd: usdSchema,
  triggered_at: isoSchema,
  trigger_price: priceSchema,
  trigger_seq: z.int().positive(),
});

const resolvedStop = stopCaseBase.extend({
  ...stopEvidence.shape,
  outcome: z.strictObject({
    state: z.literal('resolved'),
    quote_out_raw: z.string().regex(/^\d+$/),
    exit_fee_usd: usdSchema,
    net_proceeds_usd: usdSchema,
    paper_loss_usd: usdSchema,
    shortfall_usd: usdSchema,
    shortfall_pct_of_entry: decimalSchema,
    within_budget: z.boolean(),
    recorded_at: isoSchema,
    elapsed_ms: count,
    fill_seq: z.int().positive(),
  }),
});

const stopCaseSchema = z.union([
  resolvedStop,
  stopCaseBase.extend({
    qty: stopEvidence.shape.qty.nullable(),
    planned_exit_fee_usd: usdSchema.nullable(),
    planned_loss_usd: usdSchema.nullable(),
    triggered_at: isoSchema.nullable(),
    trigger_price: priceSchema.nullable(),
    trigger_seq: stopEvidence.shape.trigger_seq.nullable(),
    outcome: z.strictObject({ state: z.enum(['unresolved', 'incomplete']) }),
  }),
]);

/** Planned response for GET /api/books/:id/stop-scorecard. */
export const stopScorecardSchema = z.strictObject({
  method: z.literal('paper-fixed-stop-v1'),
  book_id: z.string(),
  as_of: isoSchema,
  first_trigger_at: isoSchema.nullable(),
  summary: z.strictObject({
    triggered: count,
    closed: count,
    unresolved: count,
    within_budget: count,
    over_budget: count,
    incomplete: count,
    worst_over_budget: resolvedStop.refine(row => !row.outcome.within_budget).nullable(),
  }),
  cases: pageSchema(stopCaseSchema),
});

export type StopScorecard = z.infer<typeof stopScorecardSchema>;
export type StopCase = StopScorecard['cases']['items'][number];
