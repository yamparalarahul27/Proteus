import type { PreparedSignal, Signal } from "@lab-contract/api";

/**
 * A practice signal for visitors without a wallet. Everything here is
 * fictional and built in the browser: no wallet, prepare, submit or skip
 * call is made, and the token, mint and transaction don't exist.
 */
export const PRACTICE_MINT = "practice-token-not-a-real-mint";
export const PRACTICE_SYMBOL = "DEMO";
/** As long as a real signal stays open, so the countdown feels the same. */
export const PRACTICE_WINDOW_MS = 5 * 60_000;

export function practiceSignal(startedAt: number): Signal {
  return {
    id: "practice",
    book_id: "practice",
    wallet: "",
    side: "buy",
    token: { mint: PRACTICE_MINT, symbol: PRACTICE_SYMBOL, image_url: null },
    position_id: null,
    notional_usd: "25.00",
    reason: "Practice · a fictional token passed every check and is trending up",
    status: "pending",
    reject_reason: null,
    created_at: new Date(startedAt).toISOString(),
    expires_at: new Date(startedAt + PRACTICE_WINDOW_MS).toISOString(),
  };
}

/**
 * The quote a live prepare would return, in the same shape: raw integer
 * output plus the units that make it readable (5 decimals, as many Solana
 * tokens use). There is no transaction to sign.
 */
export function practiceQuote(signal: Signal): PreparedSignal {
  return {
    signal_id: signal.id,
    request_id: "practice",
    transaction: "",
    quote: {
      in_usd: "25.00",
      out_amount: "208333333333",
      out_mint: PRACTICE_MINT,
      out_symbol: PRACTICE_SYMBOL,
      out_decimals: 5,
      out_ui_amount: "2083333.33333",
      price_impact_pct: "-0.17",
    },
    expires_at: signal.expires_at,
  };
}

/** What a wallet would ask you to approve for this quote in live mode. */
export function walletWouldShow(prepared: PreparedSignal, receive: { amount: string; symbol: string }) {
  return [
    `Send ${prepared.quote.in_usd} USDC from your wallet`,
    `Receive about ${receive.amount} ${receive.symbol}, routed by Jupiter`,
    "One Solana transaction with a small network fee, signed only by you",
  ];
}
