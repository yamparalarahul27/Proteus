import type { RegimeSnapshot } from '../contract/api.js';
import { fmtPrice } from '../lib/money.js';
import type { RegimeFields } from './regime.js';

export function serializeRegime(row: RegimeFields & { at: Date }): RegimeSnapshot {
  return {
    at: row.at.toISOString(), sol_price: fmtPrice(row.sol_price), sol_3d_avg: fmtPrice(row.sol_3d_avg),
    breadth_up_pct: fmtPrice(row.breadth_up_pct), breadth_count: row.breadth_count, state: row.state,
  };
}
