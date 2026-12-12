export type Usd = string;          // "12.34"
export type Price = string;        // "0.000184213"
export type Iso = string;          // "2026-12-10T08:30:00.000Z"
export type Mode = 'paper' | 'alert' | 'auto';
export type RegimeState = 'RISK_ON' | 'RISK_OFF';
export type ExitReason = 'STOP' | 'TRAIL' | 'TIME' | 'KILL' | 'MANUAL';
export type SignalStatus = 'pending'|'prepared'|'submitted'|'filled'|'expired'|'skipped'|'rejected'|'failed';

export interface SourceHealth { last_ok_at: Iso | null; stale: boolean; last_error: string | null }
export interface Health {
  status: 'ok' | 'degraded';
  sources: { coingecko: SourceHealth; jupiter: SourceHealth; rpc: SourceHealth };
  regime: RegimeState | null;
  kill_switch: boolean;
  server_time: Iso;
}

export interface RegimeSnapshot { at: Iso; sol_price: Price; sol_3d_avg: Price; breadth_up_pct: string; breadth_count: number; state: RegimeState }

export interface Scorecard {
  trades: number; wins: number; win_rate_pct: string;   // closed paper trades only
  net_pnl_usd: Usd; avg_pnl_usd: Usd; max_drawdown_usd: Usd;
  open_count: number; open_unrealized_usd: Usd; open_cost_usd: Usd;
}
export interface BookSummary {
  id: string; name: string; recipe: string; live_mode: 'off'|'alert'|'auto'; enabled: boolean;
  description: string;                                   // one plain sentence of the rules
  scorecard: Scorecard;
  last_run_at: Iso | null; next_run_at: Iso;
}
export interface BookDetail extends BookSummary {
  params: Record<string, string | number | boolean>;
  risk: { risk_per_trade_usd: Usd; max_open: number; pot_usd: Usd; daily_loss_limit_usd: Usd; impact_cap_pct: string };
  equity: { at: Iso; cum_pnl_usd: Usd }[];               // one point per closed trade, in close order
  brake_tripped_today: boolean;
}

export interface Position {
  id: string; book_id: string; mode: Mode; wallet: string | null;
  token: { mint: string; symbol: string; name: string; image_url: string | null };   // image_url: https logo or null
  status: 'open'|'closing'|'closed';
  qty: string;                                           // UI units
  entry_cost_usd: Usd; entry_price: Price;
  stop_price: Price; trail_armed: boolean; trail_price: Price | null; high_price: Price;
  trail_trigger_pct: string | null;                      // % over entry where the trail starts; "0" = no trail; null from an older backend
  last_price: Price; last_price_at: Iso;
  unrealized_pnl_usd: Usd | null;                        // null when closed
  opened_at: Iso; closes_by: Iso;
  exit_reason: ExitReason | null; exit_price: Price | null; closed_at: Iso | null; pnl_usd: Usd | null;
}
export interface Fill { side: 'buy'|'sell'; usd_value: Usd; price_impact_pct: string; fee_usd: Usd; tx_signature: string | null; at: Iso }
export interface JournalEvent { seq: number; at: Iso; kind: string; book_id: string | null; position_id: string | null; payload: Record<string, unknown> }
export interface PositionDetail extends Position { fills: Fill[]; events: JournalEvent[] }
/** POST /api/me/positions/:id/exits: % moves from entry; a null trail start keeps the stored one. */
export interface ExitsRequest { stop_move_pct: string; trail_trigger_pct: string | null }

export interface ScreenRow { mint: string; symbol: string; image_url: string | null; passed: boolean; reasons: string[]; liquidity_usd: Usd; volume_24h_usd: Usd; pool_age_days: string; price_usd: Price }
export interface Candle { ts: Iso; open: Price; high: Price; low: Price; close: Price; volume_usd: Usd }
export interface TokenDetail {
  mint: string; symbol: string; name: string; image_url: string | null; decimals: number | null;
  mint_authority_revoked: boolean | null; freeze_authority_revoked: boolean | null;
  pools: { address: string; dex: string; liquidity_usd: Usd; volume_24h_usd: Usd; price_usd: Price; created_at: Iso }[];
  screen: { run_at: Iso; passed: boolean; reasons: string[] } | null;
  candles_day: Candle[];
}

export interface Signal {
  id: string; book_id: string; wallet: string; side: 'buy'|'sell';
  token: { mint: string; symbol: string; image_url: string | null }; position_id: string | null;
  notional_usd: Usd | null; reason: string; status: SignalStatus; reject_reason: string | null;
  created_at: Iso; expires_at: Iso;
}
export interface PreparedSignal { signal_id: string; request_id: string; transaction: string /* base64, unsigned */; quote: { in_usd: Usd; out_amount: string /* raw integer */; out_mint: string | null; out_symbol: string | null; out_decimals: number | null; out_ui_amount: string | null /* out_amount in whole units */; price_impact_pct: string }; expires_at: Iso }

export interface Proof { day: string; row_count: number; first_seq: number | null; last_seq: number | null; sha256: string; memo: string; tx_signature: string | null; status: 'pending'|'posted'|'failed'; explorer_url: string | null }

export interface Page<T> { items: T[]; total: number; limit: number; offset: number }
export interface ApiError { error: { code: string; message: string } }

export type WsEvent =
  | { type: 'signal.created'; at: Iso; data: Signal }
  | { type: 'signal.updated'; at: Iso; data: Signal }
  | { type: 'position.opened'; at: Iso; data: Position }
  | { type: 'position.updated'; at: Iso; data: Position }
  | { type: 'position.closed'; at: Iso; data: Position }
  | { type: 'regime.changed'; at: Iso; data: RegimeSnapshot }
  | { type: 'health.changed'; at: Iso; data: Health }
  | { type: 'proof.posted'; at: Iso; data: Proof };
