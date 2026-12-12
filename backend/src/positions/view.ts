import type { Position } from '../contract/api.js';
import type { PositionWithToken } from '../db/repos/position-reads.js';
import { unrealizedPnl } from '../journal/scorecard.js';
import { ConfigError } from '../lib/errors.js';
import { d, fmtPrice, fmtUsd, fromRaw } from '../lib/money.js';

export function positionQuantity(row: PositionWithToken): string {
  if (row.token.decimals === null) throw new ConfigError('Token decimals are unavailable for the position');
  return fromRaw(row.qty_raw, row.token.decimals).toFixed();
}

export function serializePosition(row: PositionWithToken): Position {
  const { mint, name, symbol, image_url } = row.token;
  const qty = positionQuantity(row);
  return {
    id: row.id, book_id: row.book_id, mode: row.mode, wallet: row.wallet, token: { mint, symbol, name, image_url }, status: row.status,
    qty, entry_cost_usd: fmtUsd(row.entry_cost_usd), entry_price: fmtPrice(row.entry_price),
    stop_price: fmtPrice(row.stop_price), trail_armed: row.trail_armed,
    trail_trigger_pct: d(row.trail_trigger_pct).toFixed(),
    trail_price: row.trail_price === null ? null : fmtPrice(row.trail_price), high_price: fmtPrice(row.high_price),
    last_price: fmtPrice(row.last_price), last_price_at: row.last_price_at.toISOString(),
    unrealized_pnl_usd: row.status === 'closed' ? null : fmtUsd(unrealizedPnl({ ...row, qty_ui: qty })),
    opened_at: row.opened_at.toISOString(), closes_by: row.closes_by.toISOString(), exit_reason: row.exit_reason,
    exit_price: row.exit_price === null ? null : fmtPrice(row.exit_price), closed_at: row.closed_at?.toISOString() ?? null,
    pnl_usd: row.pnl_usd === null ? null : fmtUsd(row.pnl_usd),
  };
}
