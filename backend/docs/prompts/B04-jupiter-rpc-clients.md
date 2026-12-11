# B04 — Jupiter and Solana RPC clients

**When:** Day 1 · **Owner:** backend · **Depends on:** B03 · **Checklist:** JUP-001…005, RPC-001…004

Put `SOLANA_RPC_URL` and, if you have one, `JUPITER_API_KEY` in `backend/.env`.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md §4.2 and §4.3, backend/docs/05-Lifecycle.md §3.2 (submit steps only).

Goal: typed clients for Jupiter Swap API v2 (/order, /execute) and Solana RPC.

Build:
1. backend/src/data/jupiter/client.ts: createJupiter({ env, http, limiter, onOk, onError }) with
   quote({ inputMint, outputMint, amountRaw, taker?, slippageBps }) → { requestId, inAmountRaw, outAmountRaw, priceImpactPct: Decimal (percent), transactionBase64: string|null }
   execute({ requestId, signedTransactionBase64 }) → { status: 'Success'|'Failed', signature: string|null, inputAmountRaw|null, outputAmountRaw|null, error|null }.
   Read price impact from priceImpactPct or priceImpact (see backend/docs/03 §4.2) and normalize to percent with one documented function normalizeImpact(raw, fieldName). execute uses postJson with no retries; an abort/timeout throws ExecuteTimeoutError. Zod-validate responses.
2. backend/src/data/solana/rpc.ts using @solana/kit: getMintInfo(mint) → { decimals, mintAuthority|null, freezeAuthority|null } (jsonParsed; works for Token and Token-2022), getSignatureStatus(sig) → 'confirmed'|'finalized'|'failed'|'not_found', getBalances(owner) → { lamports: bigint, usdcRaw: bigint }.
3. backend/src/data/solana/signature.ts: signatureOf(signedTxBase64) → base58 first signature; feePayerOf(txBase64) → address. Pure functions.
4. backend/src/data/solana/memo.ts: sendMemo(text, signer) → signature (build, sign, send, confirm at 'confirmed'); keypairFromSecret(jsonArrayString). Unit-test only the transaction building with a fake RPC transport.
5. Constants USDC_MINT and SOL_MINT in data/solana/constants.ts.
6. Fixtures in test/fixtures/jupiter/ and test/fixtures/solana/, plus fakes test/fakes/fake-jupiter.ts and fake-rpc.ts (configurable quotes, impacts, execute outcomes including timeout, mint infos, statuses, balances).
7. backend/scripts/smoke-jupiter.ts (npm script smoke:jupiter): gets a real quote for $25 USDC → BONK (DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263) without a taker and prints the raw JSON, then reads the BONK mint info through RPC and prints it. No swap, no signing.

TDD, in order: JUP-001…005, RPC-001…004 (unit, fake fetch and fake transport). Build the signed-transaction fixture for RPC-002/003 in the test with a generated test keypair; never commit a real key.

Out of scope: any business logic.

Done when: IDs pass and gates are green; then tell me to run `npm run smoke:jupiter --prefix backend`. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Run `npm run smoke:jupiter --prefix backend`. Look at the price impact field: its name, and whether `0.12` means 0.12% or 12%. If it differs from what Codex assumed, tell Codex: "Real /order output is below. Fix normalizeImpact, the fixture and backend/docs/03 §4.2 to match; keep tests green."
- Commit `B04`.
