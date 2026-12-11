import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preparedSignalSchema, signalSchema } from "@lab-contract/schemas";
import {
  PRACTICE_MINT,
  PRACTICE_WINDOW_MS,
  practiceQuote,
  practiceSignal,
  walletWouldShow,
} from "../src/lib/lab/practice";
import { quoteReceive } from "../src/lib/lab/quote";

const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const START = Date.parse("2026-12-12T10:00:00.000Z");

test("PRACTICE-001 the practice signal reviews like a live one, in the token's own units", () => {
  const signal = practiceSignal(START);
  const prepared = practiceQuote(signal);
  // The same shapes a live signal and prepare return.
  assert.deepEqual(signalSchema.parse(signal), signal);
  assert.equal(preparedSignalSchema.parse(prepared).quote.out_decimals, 5);
  assert.equal(signal.side, "buy");
  assert.equal(signal.token.mint, PRACTICE_MINT);
  assert.equal(Date.parse(signal.expires_at) - START, PRACTICE_WINDOW_MS);
  assert.equal(prepared.expires_at, signal.expires_at);

  const receive = quoteReceive(signal, prepared);
  assert.deepEqual(receive, { ok: true, amount: "2,083,333.33333", symbol: "DEMO" });
  if (!receive.ok) return;
  assert.deepEqual(walletWouldShow(prepared, receive), [
    "Send 25.00 USDC from your wallet",
    "Receive about 2,083,333.33333 DEMO, routed by Jupiter",
    "One Solana transaction with a small network fee, signed only by you",
  ]);
  // Nothing to sign: the practice carries no transaction.
  assert.equal(prepared.transaction, "");
});

test("PRACTICE-002 the practice makes no wallet, prepare, submit or skip call", () => {
  for (const file of ["src/lib/lab/practice.ts", "src/components/lab/Practice.tsx", "src/components/lab/QuoteFacts.tsx"]) {
    const text = source(file);
    for (const call of ["useWallet", "fetch(", ".prepare(", ".submit(", ".skip(", "signTransaction", "signIn("]) {
      assert.ok(!text.includes(call), `${file} must not use ${call}`);
    }
    // Types only from the wallet module, never its runtime.
    for (const line of text.split("\n").filter((l) => l.includes("lib/lab/wallet"))) {
      assert.match(line, /^import type /, `${file}: ${line}`);
    }
  }
  // Offered where there is no wallet or no backend to sign against.
  assert.equal(source("src/components/lab/Trade.tsx").split("<Practice />").length - 1, 2);
});
