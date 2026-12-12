/**
 * Telegram alerts. The backend's notifier (B16) posts to one public channel,
 * the one set as TELEGRAM_CHAT_ID: every strategy's paper and auto buys and
 * sells, daily loss brakes and each day's proof. There is no per-person or
 * per-strategy subscription, so every strategy's alert option opens the same
 * channel, and its posts name the strategy.
 */
import type { Book, Position } from "./mock-data";

export const TELEGRAM_CHANNEL = "longtaillab";
export const TELEGRAM_URL = `https://t.me/${TELEGRAM_CHANNEL}`;

/** A strategy's exits in plain words, for its card. */
export function exitChips(book: Pick<Book, "stopPct" | "trail" | "holdDays">): string[] {
  const chips = [`Sells at −${book.stopPct}%`];
  if (book.trail && book.trail !== "None") chips.push("Trails the high");
  chips.push(`Out in ${book.holdDays} ${book.holdDays === 1 ? "day" : "days"}`);
  return chips;
}

/** The strategy's most recent buy, open or closed. */
export function latestBuy(positions: readonly Position[], bookId: string): Position | null {
  let latest: Position | null = null;
  for (const p of positions)
    if (p.bookId === bookId && (!latest || Date.parse(p.openedAt) > Date.parse(latest.openedAt)))
      latest = p;
  return latest;
}

// The notifier's number formats (backend/src/lib/money.ts): dollars to two
// places, prices to ten significant digits without an exponent.
const usd = (n: number) => n.toFixed(2);
const plain = (n: number) =>
  n.toLocaleString("en-US", { useGrouping: false, maximumSignificantDigits: 10 });

/**
 * A buy as the channel writes it (backend/src/telegram/messages.ts, buyMessage),
 * split so the strategy name can be bold. The dashboard keeps price impact as
 * a cost; the post shows Jupiter's signed impact, so the sign flips back.
 */
export function buyPost(
  bookName: string,
  p: Pick<Position, "symbol" | "cost" | "entry" | "stop" | "impact">,
  mode: "paper" | "auto" = "paper",
) {
  return {
    lead: "🟢",
    book: bookName,
    text: `BUY ${p.symbol} · $${usd(p.cost)} at ${plain(p.entry)} · stop ${plain(p.stop)} · impact ${plain(-p.impact || 0)}%  [${mode}]`,
  };
}
