import { Decimal } from 'decimal.js';
import { d, fmtUsd } from '../lib/money.js';
import type { ExitReason } from '../positions/stops.js';
import { brakeResetTime } from '../risk/brake.js';
import { displayDuration, displayPrice, displaySignedPct, displaySignedUsd } from './display.js';

interface TradeFields {
  book: string;
  symbol: string;
  mode: string;
}

type BuyFields = TradeFields & { cost: string; price: string; stop: string; impact: string };
type SellFields = TradeFields & { reason: ExitReason; pnl: string; pnlPct: Decimal.Value; openedAt: Date; closedAt: Date };

const reasonLabels: Record<ExitReason, string> = {
  STOP: 'stop-loss', TRAIL: 'trailing stop', TIME: 'time limit', KILL: 'kill switch', MANUAL: 'closed by hand',
};

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, (character) => entities[character]!);

export function buyMessage({ book, symbol, cost, price, stop, impact, mode }: BuyFields) {
  const stopPct = d(stop).div(price).minus(1).times(100);
  const adverseImpact = Decimal.max(0, d(impact).negated()).toFixed(2, Decimal.ROUND_HALF_UP);
  return `🟢 <b>${escape(book)}</b> · bought ${escape(symbol)} · $${fmtUsd(cost)} at ${displayPrice(price)} · stop ${displayPrice(stop)} (${displaySignedPct(stopPct, 0)}) · cost ${adverseImpact}% · ${escape(mode)}`;
}

export function sellMessage({ book, symbol, reason, pnl, pnlPct, openedAt, closedAt, mode }: SellFields) {
  const icon = d(pnl).gte(0) ? '📈' : '📉';
  return `${icon} <b>${escape(book)}</b> · sold ${escape(symbol)} · ${reasonLabels[reason]} · ${displaySignedUsd(pnl)} (${displaySignedPct(d(pnlPct), 1)}) · held ${displayDuration(openedAt, closedAt)} · ${escape(mode)}`;
}

export function brakeMessage({ book, realized, limit }: { book: string; realized: string; limit: string }) {
  return `⛔ <b>${escape(book)}</b> paused: ${displaySignedUsd(realized)} today, limit $${fmtUsd(limit)}. No new entries until ${brakeResetTime}.`;
}

export function killSwitchMessage({ on }: { on: boolean }) {
  return on ? '🛑 Kill switch ON — no new entries' : '✅ Kill switch OFF';
}

export function proofMessage({ day, sha256, sig }: { day: string; sha256: string; sig: string }) {
  return `🧾 Daily proof · ${escape(day)} (UTC) · hash ${escape(sha256.slice(0, 12))} · <a href="https://solscan.io/tx/${escape(sig)}">View on Solscan</a>`;
}
