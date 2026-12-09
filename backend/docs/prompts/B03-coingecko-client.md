# B03 — CoinGecko client and source health

**When:** Day 1 · **Owner:** backend · **Depends on:** B02 · **Checklist:** CG-001…009

Before you run it, put your CoinGecko key in `backend/.env` as `COINGECKO_API_KEY=` (never in Git).

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md §4.1, backend/docs/05-Lifecycle.md §5, backend/docs/04-Config.md §1.

Goal: a typed CoinGecko client that every job uses, plus source health tracking.

Build:
1. backend/src/data/health.ts: reportOk(db, source, at), reportError(db, source, at, message) (upsert source_health; message max 300 chars, no URLs with keys), getHealth(db, now, staleAfterSec) → per-source { last_ok_at, stale, last_error }.
2. backend/src/data/coingecko/schemas.ts: zod schemas for the exact fields listed in backend/docs/03 §4.1 (numbers may be string or number; nullable where the doc says).
3. backend/src/data/coingecko/client.ts: createCoinGecko({ env, http, limiter, clock, onOk, onError }) with methods trendingPools(page), newPools(page), poolsMulti(addresses), poolOhlcv(pool, timeframe, limit), tokenPrices(mints), solMarketChart3d(). Returns domain types (PoolRecord { address, tokenMint, tokenSymbol, tokenName, tokenDecimals|null, quoteMint, dex, name, liquidityUsd, volume24hUsd, priceUsd, priceChange24hPct|null, poolCreatedAt }, Candle, Map<mint, Decimal|null>, [Date, Decimal][]). Strip the "solana_" prefix from relationship ids. Sort OHLCV oldest first. Batch poolsMulti by 30 and tokenPrices by CG_PRICE_BATCH. Every call goes through the limiter. A zod failure throws ExternalDataError and calls onError('coingecko'); success calls onOk('coingecko').
4. test/fixtures/coingecko/*.json: realistic fixtures for each endpoint following backend/docs/03 §4.1 (2–3 pools, include block with tokens, a null price change, string and number numerics, OHLCV newest first).
5. test/fakes/fake-coingecko.ts: an in-memory implementation of the same interface, with setters, for later prompts.
6. backend/scripts/smoke-coingecko.ts (npm script smoke:coingecko): loads .env, calls each method once against the real API for Solana, prints counts and the first record of each, and prints whether pools/multi and a 30-mint token_price batch worked. Not part of the tests.

TDD, in order: CG-001 … CG-009 (unit, fake fetch serving the fixtures).

Out of scope: storing pools (B05).

Done when: IDs pass and gates are green. Then tell me to run `npm run smoke:coingecko --prefix backend`. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Run `npm run smoke:coingecko --prefix backend`. If a path or field differs from backend/docs/03 §4.1, paste the output back to Codex with: "Update backend/docs/03-Contracts.md §4.1, the fixtures and the schemas to match this real output; keep tests green."
- Commit `B03`.
