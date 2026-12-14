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

// The channel's number formats (backend/docs/03-Contracts.md, message templates).
// Each number is formatted from its shortest decimal form, as the backend's
// decimals are, so a half rounds up the same way.
const decimals = (digits: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat("en-US", { useGrouping: false, roundingMode: "halfExpand", ...digits });
const FOUR_SIGNIFICANT = decimals({ maximumSignificantDigits: 4 });
const TWO_PLACES = decimals({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = decimals({ maximumFractionDigits: 0 });
const exact = (n: number) => String(n) as `${number}`;

/** A price: four significant digits, plain; a zero-width space breaks a long run of digits. */
const price = (n: number) => FOUR_SIGNIFICANT.format(exact(n)).replace(/\d{9}(?=\d)/g, "$&​");
const twoPlaces = (n: number) => TWO_PLACES.format(exact(n));

/** The stop's move from entry, signed, to a whole percent. */
function stopMove(entry: number, stop: number) {
  // Twelve significant digits drop the division's float noise, so a 7.5% move stays a half.
  const pct = Number(((stop / entry - 1) * 100).toPrecision(12));
  return `${pct < 0 ? "−" : "+"}${WHOLE.format(exact(Math.abs(pct)))}%`;
}

/**
 * A buy as the channel writes it (backend/src/telegram/messages.ts, buyMessage),
 * split so the strategy name can be bold. The dashboard keeps price impact as a
 * cost, which is what the post shows: only an adverse impact, never below zero.
 */
export function buyPost(
  bookName: string,
  p: Pick<Position, "symbol" | "cost" | "entry" | "stop" | "impact">,
  mode: "paper" | "auto" = "paper",
) {
  return {
    lead: "🟢",
    book: bookName,
    text: `· bought ${p.symbol} · $${twoPlaces(p.cost)} at ${price(p.entry)} · stop ${price(p.stop)} (${stopMove(p.entry, p.stop)}) · cost ${twoPlaces(Math.max(0, p.impact || 0))}% · ${mode}`,
  };
}
