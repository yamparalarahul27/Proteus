import type { PreparedSignal, Signal } from "@lab-contract/api";

/** USDC on Solana mainnet. A sell signal always pays out USDC. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const RAW = /^\d+$/;
const DECIMAL = /^\d+(?:\.\d+)?$/;

/** A raw integer token amount in whole units, as an exact decimal string. No floating point. */
export function rawToUnits(raw: string, decimals: number): string {
  if (!RAW.test(raw) || !Number.isInteger(decimals) || decimals < 0) throw new Error("Invalid raw amount");
  const digits = raw.replace(/^0+(?=\d)/, "").padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Thousands separators on a decimal string, keeping every fraction digit. */
export function groupDecimal(value: string): string {
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

function sameDecimal(a: string, b: string) {
  const norm = (v: string) => {
    const [whole, fraction = ""] = v.split(".");
    const f = fraction.replace(/0+$/, "");
    const w = whole.replace(/^0+(?=\d)/, "");
    return f ? `${w}.${f}` : w;
  };
  return norm(a) === norm(b);
}

export type QuoteReceive =
  | { ok: true; amount: string; symbol: string }
  | { ok: false; reason: string };

const UNKNOWN =
  "This quote doesn’t say which token it pays out or in what units, so the amount can’t be shown safely. Get a new quote, or skip this signal.";
const MISMATCH =
  "This quote’s payout doesn’t match the trade, so the amount can’t be shown safely. Get a new quote, or skip this signal.";

/**
 * What the wallet receives from a prepared swap, formatted for approval.
 * A buy must pay out the signal's token and a sell must pay out USDC, and the
 * stated whole-unit amount must equal the raw amount at the stated decimals.
 * Anything else returns a reason instead of a plausible-looking number.
 */
export function quoteReceive(signal: Pick<Signal, "side" | "token">, prepared: PreparedSignal): QuoteReceive {
  const { out_amount, out_mint, out_symbol, out_decimals, out_ui_amount } = prepared.quote;
  if (out_mint === null || out_symbol === null || out_decimals === null || out_ui_amount === null) {
    return { ok: false, reason: UNKNOWN };
  }
  const expected = signal.side === "buy" ? signal.token.mint : USDC_MINT;
  if (out_mint !== expected || !RAW.test(out_amount) || !DECIMAL.test(out_ui_amount)) return { ok: false, reason: MISMATCH };
  let units: string;
  try {
    units = rawToUnits(out_amount, out_decimals);
  } catch {
    return { ok: false, reason: MISMATCH };
  }
  if (!sameDecimal(units, out_ui_amount)) return { ok: false, reason: MISMATCH };
  return { ok: true, amount: groupDecimal(units), symbol: out_symbol };
}
