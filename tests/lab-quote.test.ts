import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preparedSignalSchema, signalSchema } from "@lab-contract/schemas";
import type { PreparedSignal, Signal } from "@lab-contract/api";
import { groupDecimal, quoteReceive, rawToUnits, USDC_MINT } from "../src/lib/lab/quote";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../backend/src/contract/fixtures/${name}.json`, import.meta.url), "utf8"));

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6Jmikd5NopM1kpPB";
const prepared = preparedSignalSchema.parse(fixture("prepared-signal"));
const buy: Signal = { ...signalSchema.parse(fixture("signal")), side: "buy", token: { mint: BONK, symbol: "BONK", image_url: null } };
const sell: Signal = { ...buy, side: "sell" };

function withQuote(quote: Partial<PreparedSignal["quote"]>): PreparedSignal {
  return { ...prepared, quote: { ...prepared.quote, ...quote } };
}

test("INT-008 shows the buy fixture's raw 208333333333 as 2,083,333.33333 BONK, never 208,333,333,333", () => {
  assert.deepEqual(quoteReceive(buy, prepared), { ok: true, amount: "2,083,333.33333", symbol: "BONK" });
});

test("INT-008 shows a sell's raw 25000000 as 25 USDC", () => {
  const quote = withQuote({ out_amount: "25000000", out_mint: USDC_MINT, out_symbol: "USDC", out_decimals: 6, out_ui_amount: "25" });
  assert.deepEqual(quoteReceive(sell, quote), { ok: true, amount: "25", symbol: "USDC" });
});

test("INT-008 converts and groups amounts with string math, for zero decimals and integers past 2^53", () => {
  assert.equal(rawToUnits("208333333333", 0), "208333333333");
  assert.equal(rawToUnits("18446744073709551615", 9), "18446744073.709551615");
  assert.equal(rawToUnits("1", 9), "0.000000001");
  assert.equal(rawToUnits("2500", 2), "25");
  assert.equal(rawToUnits("0", 6), "0");
  assert.equal(groupDecimal("18446744073709551615"), "18,446,744,073,709,551,615");
  assert.equal(groupDecimal("1234.5000"), "1,234.5000");
  const zero = withQuote({ out_decimals: 0, out_ui_amount: "208333333333" });
  assert.deepEqual(quoteReceive(buy, zero), { ok: true, amount: "208,333,333,333", symbol: "BONK" });
});

test("INT-008 refuses to show an amount when the units are unknown or disagree with the trade", () => {
  const older = preparedSignalSchema.parse({ ...prepared, quote: { in_usd: "25.00", out_amount: "208333333333", price_impact_pct: "-0.17" } });
  assert.equal(quoteReceive(buy, older).ok, false);
  // A buy must pay out the signal's token, and a sell must pay out USDC.
  assert.equal(quoteReceive(sell, prepared).ok, false);
  assert.equal(quoteReceive({ ...buy, token: { ...buy.token, mint: "other-mint" } }, prepared).ok, false);
  // The stated whole-unit amount must equal the raw amount at the stated decimals.
  assert.equal(quoteReceive(buy, withQuote({ out_ui_amount: "208333333333" })).ok, false);
  assert.equal(quoteReceive(buy, withQuote({ out_ui_amount: "2083333.333330" })).ok, true);
  const refused = quoteReceive(buy, older);
  assert.ok(!refused.ok && refused.reason.length > 20);
});
