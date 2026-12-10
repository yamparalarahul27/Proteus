import { expect, it } from 'vitest';
import { computeScorecard, equityCurve } from '../../src/journal/scorecard.js';

const closed = (day: number, pnl_usd: string) => ({
  mode: 'paper' as const, status: 'closed' as const,
  closed_at: new Date(Date.UTC(2026, 11, day)), pnl_usd, qty_ui: '2', entry_cost_usd: '20', last_price: '10',
});

it('SCORE-001 computes paper PnL, drawdown, equity in close order, and active exposure', () => {
  const trades = [closed(5, '6'), closed(3, '15'), closed(1, '-4'), closed(4, '-20'), closed(2, '0')];
  const open = { ...closed(1, '0'), status: 'open' as const, last_price: '10.65' };
  const closing = { ...open, status: 'closing' as const, last_price: '9' };
  const alert = { ...closed(5, '1000'), mode: 'alert' as const };
  expect(computeScorecard([...trades, open, closing, alert])).toEqual({
    trades: 5, wins: 2, win_rate_pct: '40', net_pnl_usd: '-3.00', avg_pnl_usd: '-0.60',
    max_drawdown_usd: '20.00', open_count: 2, open_unrealized_usd: '-0.70', open_cost_usd: '40.00',
  });
  expect(computeScorecard([closed(1, '-4')]).max_drawdown_usd).toBe('4.00');
  expect(equityCurve(trades)).toEqual([
    { at: closed(1, '0').closed_at.toISOString(), cum_pnl_usd: '-4.00' },
    { at: closed(2, '0').closed_at.toISOString(), cum_pnl_usd: '-4.00' },
    { at: closed(3, '0').closed_at.toISOString(), cum_pnl_usd: '11.00' },
    { at: closed(4, '0').closed_at.toISOString(), cum_pnl_usd: '-9.00' },
    { at: closed(5, '0').closed_at.toISOString(), cum_pnl_usd: '-3.00' },
  ]);
});

it('SCORE-002 returns zeros with no positions or closed trades', () => {
  expect(computeScorecard([])).toEqual({
    trades: 0, wins: 0, win_rate_pct: '0', net_pnl_usd: '0.00', avg_pnl_usd: '0.00',
    max_drawdown_usd: '0.00', open_count: 0, open_unrealized_usd: '0.00', open_cost_usd: '0.00',
  });
  expect(computeScorecard([{ ...closed(1, '0'), status: 'open' }])).toMatchObject({
    trades: 0, win_rate_pct: '0', avg_pnl_usd: '0.00', open_count: 1,
  });
  expect(equityCurve([])).toEqual([]);
});
