# Working agreement — Long-Tail Lab backend

The living status of the backend. Every agent reads this first and updates it last (rules in `backend/AGENTS.md`). People update it too. Newest information goes at the top of each section.

**Deadline:** submit on Superteam Earn by 15 Dec 2026, evening IST (hard close 23:59 UTC).
**Owners:** backend (`backend/`) — repo owner; frontend (`src/`, `tests/`) — Rahul.

## Current goal

**Goal:** Milestone 1, "Foundation": B00–B04 on branch `feat/backend-foundation`. The backend package, CI job, database and journal, core libraries, and CoinGecko, Jupiter and RPC clients work, with smoke tests run once against the real APIs.

**Done when:**
- `npm --prefix backend run gates` is green.
- The root checks are still green.
- Both smoke scripts have printed real responses and `03-Contracts.md` §4 matches them.

**Status:** in progress. B00–B03 are done. The live CoinGecko smoke run passed.

**Finished so far:**
- B03 follow-up added per-pool validation, safe smoke diagnostics, and live verification of the 30-mint price batch
- B03 typed CoinGecko client, source health, local fixtures and fake, and the CoinGecko smoke command
- B02 exact money conversion and formatting, system and fake clocks, token bucket, HTTP JSON helpers, and prefixed ULIDs
- B01 typed config, PostgreSQL migration and seeds, and append-only journal with caller-supplied timestamps
- B00 backend package and lockfile, folder skeleton, local PostgreSQL 16, backend gates and CI job, and root config excludes
- Architecture docs and prompts in `backend/docs/`
- `backend/AGENTS.md`
- Root `AGENTS.md` Long-Tail Lab section

**Left to do:**
- [x] B00 backend package, root config excludes, CI job
- [x] B01 config, migrations, seed, journal
- [x] B02 core libs and fakes
- [x] B03 CoinGecko client and smoke command
- [x] Run the live CoinGecko smoke command and check the response against §4.1 of `03-Contracts.md`
- [ ] B04 Jupiter and RPC clients, then run `smoke:jupiter`

**Next step:** run `backend/docs/prompts/B04-jupiter-rpc-clients.md` in a fresh session.

## Status by prompt

| Prompt | Status | Date | Tests passing | Notes |
|---|---|---|---|---|
| B00 Backend package | done | 2026-12-09 | SETUP-001 (3 unit, 1 integration) | Backend gates and root checks passed |
| B01 Config, DB, journal | done | 2026-12-09 | CFG-001–005, DB-001–002, JRN-001–004 | 17 new tests passed, local `ltl` migrated and seeded |
| B02 Core libs | done | 2026-12-09 | LIB-001–007 (25 unit) | All backend gates passed |
| B03 CoinGecko client | done | 2026-12-09 | CG-001–013 (26 unit) | Backend gates and live smoke passed with 30 of 30 mints priced. |
| B04 Jupiter + RPC | not started | | | Smoke test pending |
| B05 Discovery | not started | | | |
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

- 2026-12-09 — B03 follow-up verified per-pool recovery on fixtures and confirmed the live 30-mint batch.
- 2026-12-09 — B03 CoinGecko client and source health. Backend gates and a fixture-based smoke dry run passed.
- 2026-12-09 — B02 core libraries and shared fake clock. All backend gates passed.
- 2026-12-09 — B01 follow-up verified injected journal timestamps and UTC day lookup.
- 2026-12-09 — B01 typed config, migration, seeds, and append-only journal. All backend gates passed.
- 2026-12-09 — B00 backend package, PostgreSQL setup, and CI job. Backend and root checks passed locally.

## Blockers and owner actions

- [ ] Set `SOLANA_RPC_URL` and, optionally, `JUPITER_API_KEY` in `backend/.env` before the B04 smoke run. The file is ignored by Git.
- [ ] Rahul merges PR 27 (`feat/long-tail-paper-dashboard`) before B19.

## Decisions not covered by the docs

- B03 throttles each batch and retry. Pool responses require included metadata for each base token. Health returns all three sources and preserves the timestamps of the latest success and latest error independently. Missing sources start stale.
- The smoke command validates only CoinGecko config. It uses two trending pages and up to five new-pool pages to collect distinct mints. It reports a smaller request as successful when it returns prices while keeping the 30-mint target unverified.
- B02 queues token acquisitions in call order and gives fractional rates a bucket that can hold at least one token. HTTP timeouts cover each attempt through body reads and end the request. `Retry-After` seconds set a minimum delay alongside exponential backoff.
- B01 seeded the seven mint addresses specified in the B05 prompt to preserve the correct defaults on future seed runs. Missing known settings throw `ConfigError`.
- Journal `at` comes from the injected clock (JRN-004). Reads paginate after `fromSeq`, keep database sequence IDs as strings, and use UTC for daily boundaries.
- Integration setup migrates `ltl_test` once per run. Test resets preserve the migration ledger and truncate the application tables.
- Local Compose publishes port 5434 on loopback. `scripts/init-test-db.sql` creates `ltl_test` during container initialization and keeps application migrations in `migrations/` for B01.

## Session log

<!-- Newest first. Keep the latest 10; fold older ones into "Older sessions". -->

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

### 2026-12-09 · Codex · B01 config, DB, journal

- **Changed:** added `config/env.ts`, `config/settings.ts`, `lib/errors.ts`, `migrations/001_init.sql`, `db/{pool,migrate,seed}.ts`, and `journal/journal.ts`. Added PostgreSQL test support and wired the setup into Vitest.
- **Tests:** CFG-001–005, DB-001–002, and JRN-001–003 passed with 8 new unit and 8 new integration cases. JRN-002 also failed as expected when triggers were bypassed in the test session.
- **Gates:** all passed on Node 22.17.0 with 11 unit and 9 integration cases, 0 skipped or todo. Ran the compiled migration and seed twice against local `ltl` and verified 3 books in `off` mode and 34 settings.
- **Docs:** synced `CONFIG.md` and `04-Config.md` with parsed types, missing-setting behavior, and the seven mint addresses. B01 requires no new environment variables. **Next:** B02 core libraries and fakes.

### 2026-12-09 · Codex · B00 backend package

- **Changed:** added the backend npm package and lockfile, TypeScript, ESLint and Vitest configs, folder placeholders, Compose and init SQL, gate scripts, and test fixtures. The shared contract folder has a fixture placeholder for B11. Added the backend CI job and both root excludes.
- **Tests:** SETUP-001 passed with 3 unit tests and 1 PostgreSQL integration test, 0 skipped or todo. A bad `DATABASE_URL_TEST` failed the gates before build.
- **Gates:** clean backend install, `db:up`, and all gates passed on Node 22.17.0. Root lint, typecheck, all 8 tests, and build passed. The root build emitted a filesystem-tracing warning in `src/lib/ops/store.ts`.
- **Docs:** added `CONFIG.md` from `04-Config.md` and the environment example. B00 needs no owner-supplied variables. **Next:** B01 config, DB, and journal.

### 2026-12-09 · Claude (chat) · setup
- **Changed:** added `backend/docs/` (spec and prompts B00–B19), `backend/AGENTS.md`, this file, and the Long-Tail Lab section in the root `AGENTS.md`.
- **Tests:** none (docs only). **Gates:** not applicable; the backend package doesn't exist yet.
- **Next:** create the branch `feat/backend-foundation`, commit, then run B00.

### Older sessions

_(none)_
