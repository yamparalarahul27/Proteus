# Working agreement — Long-Tail Lab backend

The living status of the backend. Every agent reads this first and updates it last (rules in `backend/AGENTS.md`). People update it too. Newest information goes at the top of each section.

**Deadline:** submit on Superteam Earn by 15 Dec 2026, evening IST (hard close 23:59 UTC).
**Owners:** backend (`backend/`) — repo owner; frontend (`src/`, `tests/`) — Rahul.

## Current goal

**Goal** — B05 Discovery on `feat/backend-engine`.

**Status** — Done, including review fixes. Discovery fetches market data before the market transaction and checks tracked mint authorities after commit. DISC-001–010 and all backend gates passed.

**Next goal** — [B06 Screen](prompts/B06-screen.md). Apply the pass and fail rules to the discovered tokens and their main pools.

## Status by prompt

| Prompt | Status | Date | Tests passing | Notes |
|---|---|---|---|---|
| B00 Backend package | done | 2026-12-09 | SETUP-001 (3 unit, 1 integration) | Backend gates and root checks passed |
| B01 Config, DB, journal | done | 2026-12-09 | CFG-001–005, DB-001–002, JRN-001–004 | 17 new tests passed, local `ltl` migrated and seeded |
| B02 Core libs | done | 2026-12-09 | LIB-001–007 (25 unit) | All backend gates passed |
| B03 CoinGecko client | done | 2026-12-09 | CG-001–013 (26 unit) | Backend gates and live smoke passed with 30 of 30 mints priced. |
| B04 Jupiter + RPC | done | 2026-12-09 | JUP-001–006, RPC-001–007 (53 unit) | Backend gates passed. Two live quotes and the BONK mint read verified. |
| B05 Discovery | done | 2026-12-09 | DISC-001–010 (16 integration) | Fetches and RPC reads run outside transactions. The market commit and authority results have separate journal events. |
| B06 Screen | not started | | | |
| B07 Regime + candles | not started | | | |
| B08 Books | not started | | | |
| B09 Risk | not started | | | |
| B10 Paper + positions | not started | | | |
| B11 Scorecard, API, WS, contract | not started | | | |
| B12 Scheduler, main, E2E | not started | | | Backend ready after this |
| B17 Deploy | not started | | | |
| B19 Wire the dashboard | not started | | | Needs PR 27 merged; Rahul reviews |
| B13 Daily proof | not started | | | |
| B14 Auth + alert mode | not started | | | |
| B15 Auto mode + kill switch | not started | | | |
| B16 Telegram | not started | | | |
| B18 Final handoff | not started | | | |

## Completed goals

- 2026-12-09 — B05 review restricted authority reads to tracked tokens, moved network calls outside transactions, and added RPC health and authority outcome journaling.
- 2026-12-09 — B05 market repository and discovery job with tracked-pool refresh, mint authority checks, and transactional journaling.
- 2026-12-09 — B04 refined JUP-006 to preserve signed impact and apply the risk cap to adverse impact.
- 2026-12-09 — B04 follow-up added JUP-006 coverage and HTTP-only Memo confirmation.
- 2026-12-09 — B04 Jupiter and Solana RPC clients, transaction and Memo helpers, and fixture-verified smoke command.
- 2026-12-09 — B03 follow-up verified per-pool recovery on fixtures and confirmed the live 30-mint batch.
- 2026-12-09 — B03 CoinGecko client and source health. Backend gates and a fixture-based smoke dry run passed.
- 2026-12-09 — B02 core libraries and shared fake clock. All backend gates passed.
- 2026-12-09 — B01 follow-up verified injected journal timestamps and UTC day lookup.
- 2026-12-09 — B01 typed config, migration, seeds, and append-only journal. All backend gates passed.
- 2026-12-09 — B00 backend package, PostgreSQL setup, and CI job. Backend and root checks passed locally.

## Blockers and owner actions

- [ ] Rahul merges PR 27 (`feat/long-tail-paper-dashboard`) before B19.

## Decisions not covered by the docs

- Discovery counts distinct accepted pool addresses in each feed and counts only tracked pools actually updated. Trending keeps the first source rank when an address repeats. Main-pool liquidity ties use address order.
- Discovery stores zero for missing volume. Missing pool text keeps the previous value when available and starts empty otherwise. RPC supplies stored token decimals.
- Discovery serializes the market transaction with a PostgreSQL advisory lock. B12 can check `error.journaled === true` after a CoinGecko failure to avoid a duplicate `JOB_FAILED`.
- Authority writes use the read-start timestamp and preserve any newer recorded result. `DISCOVERY_RUN` records zero authority outcomes at the market commit. `AUTHORITY_CHECK` records the final counts.
- Memo checks status immediately after submission and sleeps between pending polls. The deadline also bounds in-flight HTTP requests.
- B04 uses the existing `slippage_bps` default for the standalone smoke command. Valid Jupiter `Failed` execution responses count as healthy API responses. Health callback timestamps are supplied by callers.
- B03 throttles each batch and retry. Pool responses require included metadata for each base token. Health returns all three sources and preserves the timestamps of the latest success and latest error independently. Missing sources start stale.
- The smoke command validates only CoinGecko config. It uses two trending pages and up to five new-pool pages to collect distinct mints. It reports a smaller request as successful when it returns prices while keeping the 30-mint target unverified.
- B02 queues token acquisitions in call order and gives fractional rates a bucket that can hold at least one token. HTTP timeouts cover each attempt through body reads and end the request. `Retry-After` seconds set a minimum delay alongside exponential backoff.
- B01 seeded the seven mint addresses specified in the B05 prompt to preserve the correct defaults on future seed runs. Missing known settings throw `ConfigError`.
- Journal `at` comes from the injected clock (JRN-004). Reads paginate after `fromSeq`, keep database sequence IDs as strings, and use UTC for daily boundaries.
- Integration setup migrates `ltl_test` once per run. Test resets preserve the migration ledger and truncate the application tables.
- Local Compose publishes port 5434 on loopback. `scripts/init-test-db.sql` creates `ltl_test` during container initialization and keeps application migrations in `migrations/` for B01.

## Session log

<!-- Newest first. Keep the latest 10; fold older ones into "Older sessions". -->

### 2026-12-09 · Codex · B05 review fixes

- **Changed** `src/data/discovery.ts` and `src/db/repos/market.ts`. CoinGecko fetches finish before the market transaction. Tracked mint reads and individual authority writes follow the commit. The final authority event records outcomes with the RPC health update.
- **Tests** Added six passing DISC-008–010 cases in `test/integration/discovery-review.test.ts`, shared fixtures in `test/support/discovery.ts`, and checked the phase and health changes in `test/integration/discovery.test.ts`. All 16 discovery integration cases passed.
- **Gates** Backend lint, typecheck, 116 unit tests, 26 integration tests, build, and zero skips or todos passed. Strict TypeScript checks passed for the discovery tests.
- **Docs** Added IDs to `07-TDD.md` before writing tests. `05-Lifecycle.md` §2.1 and `02-Data-Models.md` §4 document the phases and journal payloads. No new environment variables or B05 blockers. B06 Screen is next.

### 2026-12-09 · Codex · B05 Discovery

- **Changed** `src/db/repos/market.ts`, `src/data/discovery.ts`, `src/data/coingecko/{client,pools,schemas}.ts`, and `src/data/health.ts`.
- **Tests** DISC-001–007 passed 10 cases in `test/integration/discovery.test.ts`. Added a CG-012 case for foreign pools and checked raw page positions in `test/unit/coingecko.test.ts`.
- **Gates** Backend lint, typecheck, 116 unit tests, 20 integration tests, build, and zero skips or todos passed on Node 24.2.0. The changed test files passed strict TypeScript checks.
- **Docs** Updated `03-Contracts.md`, `04-Config.md`, and `CONFIG.md`. The existing seed already has the exact seven mints and reseeding preserves overrides. B05 has no blockers or new environment variables. B06 Screen is next.

### 2026-12-09 · Owner + Claude (chat) · Foundation verification

- **Live:** `smoke:jupiter` against Alchemy mainnet RPC printed BONK mint info (decimals 5, `mintAuthority` null, `freezeAuthority` null). Two live `/order` quotes ($25 USDC → BONK) gave `priceImpact` −0.158 and +0.132 with `feeBps` 10.
- **Result:** Milestone 1 (Foundation) verified. Next: merge the PR and start B05 on `feat/backend-engine`.

### 2026-12-09 · Codex · B04 signed and adverse Jupiter impact

- **Changed** `src/data/jupiter/{client,schemas}.ts`, `test/fakes/fake-jupiter.ts`, and `test/unit/jupiter.test.ts`. Added both live quote excerpts as `test/fixtures/jupiter/order-smoke-usdc-bonk-{1,2}.json`.
- **Tests** JUP-006 passed 7 cases, including both live fixtures and their legacy ratio fields. JUP-002's two fixture assertions now check the signed value. Backend gates passed with 115 unit and 10 integration tests, zero skips or todos.
- **Docs** `03-Contracts.md` §4.2, `06-Strategies-and-Risk.md` §4.2 check 8, and `07-TDD.md` §4 now specify the adverse cap and signed fill storage. No new environment variables. B05 Discovery is next. The BONK mint output still awaits confirmation.

### 2026-12-09 · Codex · B04 impact magnitude and Memo polling

- **Changed** `src/data/jupiter/schemas.ts`, `src/data/solana/{memo,rpc}.ts`, `src/lib/errors.ts`, and `test/unit/{jupiter,solana}.test.ts`. Memo uses the existing HTTP RPC and preserves the signature on expiry and deadline.
- **Tests** JUP-006 (4) and RPC-007 (6) passed. Updated the two JUP-002 fixture assertions for the new magnitude contract. Backend gates passed with 112 unit and 10 integration tests, zero skips or todos.
- **Docs** Added the IDs to `07-TDD.md` before writing tests. Updated `03-Contracts.md` §4.2–4.3. No new environment variables. The owner runs the live smoke before B05 Discovery.

### 2026-12-09 · Codex · B04 Jupiter and Solana RPC clients

- **Changed** `src/data/jupiter/{client,schemas}.ts`, `src/data/solana/{rpc,signature,memo,constants}.ts`, `src/config/{env,settings}.ts`, `scripts/smoke-jupiter.ts`, and `package.json`. Added `test/unit/{jupiter,solana}.test.ts`, `test/fakes/fake-{jupiter,rpc}.ts`, and fixtures under `test/fixtures/{jupiter,solana}/`.
- **Tests** JUP-001 (3), JUP-002 (6), JUP-003 (2), JUP-004 (7), JUP-005 (2), RPC-001 (4), RPC-002 (4), RPC-003 (3), RPC-004 (6), RPC-005 (2), RPC-006 (1). The signed fixtures use generated keypairs. The offline smoke printed fixture order JSON and mint info after exactly one quote and one mint read.
- **Gates** Backend lint, typecheck, 102 unit and 10 integration tests, build, and zero skips or todos passed. The smoke script and new tests also passed strict TypeScript checks.
- **Docs** `03-Contracts.md` records Jupiter's field units and RPC behavior. `07-TDD.md` records the normalization rule, balance tests and Memo builder test. `04-Config.md` and `CONFIG.md` note the default Jupiter endpoint's key requirement. No new environment variables. Live smoke is the owner's next step before B05 Discovery.

### 2026-12-09 · Codex · B03 pool validation and live smoke

- **Changed** CoinGecko `client.ts`, `schemas.ts`, and new `pools.ts` and `diagnostics.ts`, plus `scripts/smoke-coingecko.ts` and `test/fakes/fake-coingecko.ts`. Pool lists now return `{ pools, skipped }`. CoinGecko stays healthy when the envelope parses.
- **Tests** CG-012 (2) and CG-013 (2) passed using `new-pools-partial.json` and malformed-envelope inputs. Offline smoke verified both 30-mint and 24-mint reporting.
- **Gates and live** Backend gates passed with 62 unit and 10 integration tests, 0 skipped or todo. Diagnostic probes found no schema issues across new-pool pages 1–5. The final live run accepted 20 new pools with 0 skips, returned 30 pools from `pools/multi`, and priced 30 of 30 mints in one request.
- **Docs** Updated `03-Contracts.md` §4.1 and `07-TDD.md` §3. The earlier live schema mismatch did not reproduce and its cause remains unknown. No new environment variables or B03 blockers. B04 is next.

### 2026-12-09 · Codex · B03 CoinGecko client and source health

- **Changed** `src/data/coingecko/{client,schemas}.ts`, `src/data/health.ts`, `src/lib/http.ts`, `src/config/env.ts`, `scripts/smoke-coingecko.ts`, and `package.json`. Added six endpoint fixtures under `test/fixtures/coingecko/` and `test/fakes/fake-coingecko.ts`.
- **Tests** `test/unit/{coingecko,health,fake-coingecko}.test.ts` added 22 passing cases. CG-001 (2), CG-002 (2), CG-003 (5), CG-004–007 (1 each), CG-008 (3), CG-009 (1), CG-010 (3), CG-011 (2). The smoke script exercised all six methods with fake fetch in a local dry run.
- **Gates** `npm --prefix backend run gates` passed with 58 unit and 10 integration tests, 0 skipped or todo. Typechecked the smoke script separately.
- **Docs** `03-Contracts.md`, `04-Config.md` and `CONFIG.md` clarify the smoke check for 30 mints. `07-TDD.md` adds health and fake coverage. No new environment variables. The owner runs live smoke with the existing `COINGECKO_API_KEY`. B04 is next.

### 2026-12-09 · Codex · B02 core libraries and fakes

- **Changed** `src/lib/{money,clock,rate-limiter,http,id,errors}.ts` and moved the shared clock to `test/fakes/fake-clock.ts`. Updated the existing journal test imports.
- **Tests** `test/unit/{money,clock,rate-limiter,http,id}.test.ts` added 25 passing cases. LIB-001 (4), LIB-002 (2), LIB-006 (3), LIB-003 (3), LIB-004 (8), LIB-005 (4), LIB-007 (1). HTTP tests used fake fetch, sleep, and timers.
- **Gates** `npm --prefix backend run gates` passed with 36 unit and 10 integration tests, 0 skipped or todo, after running with access to PostgreSQL on port 5434.
- **Docs** Added LIB-007 for `newId` to `07-TDD.md`. B02 requires no new environment variables and has no blockers. B03 is next.

### 2026-12-09 · Codex · B01 journal timestamps

- `src/journal/journal.ts` now inserts the caller's `at` value. The journal tests pass timestamps from `test/fakes/clock.ts`.
- JRN-004 was added to `07-TDD.md` and `test/integration/foundation.test.ts`. It failed with PostgreSQL statement time and passed with the exact fake-clock instant and UTC day lookup.
- All backend gates passed on Node 22.17.0 with 11 unit and 10 integration cases, 0 skipped or todo. B02 is next. No new environment variables are required.

### Older sessions

- 2026-12-09 · Codex · B01 added typed config, migrations, idempotent seeds, and the append-only journal. CFG-001–005, DB-001–002, JRN-001–003, and backend gates passed.
- 2026-12-09 · Codex · B00 added the backend package, CI, PostgreSQL setup, and root excludes. SETUP-001 and both sets of gates passed.
- 2026-12-09 · Claude (chat) · Added the architecture, prompts B00–B19, and agent instructions.
