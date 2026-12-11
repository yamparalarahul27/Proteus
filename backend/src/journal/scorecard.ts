import type { BookDetail, Mode, Scorecard } from '../contract/api.js';
import { d, fmtPrice, fmtUsd } from '../lib/money.js';

interface ClosedTrade {
  closed_at: Date;
  pnl_usd: string;
}

interface ScorecardPosition {
  mode: Mode;
  status: 'open' | 'closing' | 'closed';
  closed_at: Date | null;
  pnl_usd: string | null;
  qty_ui: string;
  entry_cost_usd: string;
  last_price: string;
}

function* cumulativeTrades(closed: readonly ClosedTrade[]) {
  const ordered = [...closed].sort((left, right) => left.closed_at.getTime() - right.closed_at.getTime());
  let total = d(0);
  for (const trade of ordered) {
    const pnl = d(trade.pnl_usd);
    total = total.plus(pnl);
    yield { at: trade.closed_at, pnl, total };
  }
}

export function equityCurve(closed: readonly ClosedTrade[]): BookDetail['equity'] {
  return Array.from(cumulativeTrades(closed), ({ at, total }) => ({
    at: at.toISOString(), cum_pnl_usd: fmtUsd(total),
  }));
}

export function closedPaperTrades(positions: readonly ScorecardPosition[]): ClosedTrade[] {
  return positions.flatMap(({ mode, status, closed_at, pnl_usd }) =>
    mode === 'paper' && status === 'closed' && closed_at !== null && pnl_usd !== null
      ? [{ closed_at, pnl_usd }] : [],
  );
}

export function computeScorecard(positions: readonly ScorecardPosition[]): Scorecard {
  const closed = closedPaperTrades(positions);
  const trades = closed.length;
  let wins = 0;
  let net = d(0);
  let peak = d(0);
  let drawdown = d(0);
  for (const { pnl, total } of cumulativeTrades(closed)) {
    if (pnl.gt(0)) wins++;
    net = total;
    if (total.gt(peak)) peak = total;
    const decline = peak.minus(total);
    if (decline.gt(drawdown)) drawdown = decline;
  }

  let openCount = 0;
  let openCost = d(0);
  let openUnrealized = d(0);
  for (const position of positions) {
    if (position.mode !== 'paper' || position.status === 'closed') continue;
    openCount++;
    openCost = openCost.plus(position.entry_cost_usd);
    openUnrealized = openUnrealized.plus(unrealizedPnl(position));
  }

  return {
    trades, wins, win_rate_pct: fmtPrice(trades ? d(wins).times(100).div(trades) : 0),
    net_pnl_usd: fmtUsd(net), avg_pnl_usd: fmtUsd(trades ? net.div(trades) : 0),
    max_drawdown_usd: fmtUsd(drawdown), open_count: openCount,
    open_unrealized_usd: fmtUsd(openUnrealized), open_cost_usd: fmtUsd(openCost),
  };
}

export function unrealizedPnl({ last_price, qty_ui, entry_cost_usd }:
  Pick<ScorecardPosition, 'last_price' | 'qty_ui' | 'entry_cost_usd'>) {
  return d(last_price).times(qty_ui).minus(entry_cost_usd);
}
