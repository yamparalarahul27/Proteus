interface TradeFields {
  book: string;
  symbol: string;
  mode: string;
}

type BuyFields = TradeFields & { cost: string; price: string; stop: string; impact: string };
type SellFields = TradeFields & { reason: string; pnl: string; pnlPct: string };

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, (character) => entities[character]!);

export function buyMessage({ book, symbol, cost, price, stop, impact, mode }: BuyFields) {
  return `🟢 <b>${escape(book)}</b> BUY ${escape(symbol)} · $${escape(cost)} at ${escape(price)} · stop ${escape(stop)} · impact ${escape(impact)}%  [${escape(mode)}]`;
}

export function sellMessage({ book, symbol, reason, pnl, pnlPct, mode }: SellFields) {
  return `🔴 <b>${escape(book)}</b> SELL ${escape(symbol)} · ${escape(reason)} · PnL $${escape(pnl)} (${escape(pnlPct)}%)  [${escape(mode)}]`;
}

export function brakeMessage({ book, realized, limit }: { book: string; realized: string; limit: string }) {
  return `⛔ <b>${escape(book)}</b> daily loss brake: $${escape(realized)} today, limit $${escape(limit)}`;
}

export function killSwitchMessage({ on }: { on: boolean }) {
  return `🛑 Kill switch ${on ? 'ON' : 'OFF'}`;
}

export function proofMessage({ day, sha256, sig }: { day: string; sha256: string; sig: string }) {
  return `🧾 Proof for ${escape(day)}: ${escape(sha256.slice(0, 12))} · https://solscan.io/tx/${escape(sig)}`;
}
