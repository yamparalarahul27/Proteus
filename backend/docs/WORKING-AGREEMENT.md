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

**Status:** in progress. B00 is done.

**Finished so far:**
- B00 backend package and lockfile, folder skeleton, local PostgreSQL 16, backend gates and CI job, and root config excludes
- Architecture docs and prompts in `backend/docs/`
- `backend/AGENTS.md`
- Root `AGENTS.md` Long-Tail Lab section

**Left to do:**
- [x] B00 backend package, root config excludes, CI job
- [ ] B01 config, migrations, seed, journal
- [ ] B02 core libs and fakes
- [ ] B03 CoinGecko client, then run `smoke:coingecko`
- [ ] B04 Jupiter and RPC clients, then run `smoke:jupiter`

**Next step:** run `backend/docs/prompts/B01-config-db-journal.md` in a fresh Codex session.

## Status by prompt

| Prompt | Status | Date | Tests passing | Notes |
|---|---|---|---|---|
| B00 Backend package | done | 2026-12-09 | SETUP-001 (3 unit, 1 integration) | Backend gates and root checks passed |
| B01 Config, DB, journal | not started | | | |
| B02 Core libs | not started | | | |
| B03 CoinGecko client | not started | | | Smoke test pending |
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

- 2026-12-09 — B00 backend package, PostgreSQL setup, and CI job. Backend and root checks passed locally.

## Blockers and owner actions

- [ ] Put `COINGECKO_API_KEY`, `SOLANA_RPC_URL` and, optionally, `JUPITER_API_KEY` in `backend/.env` before B03 and B04. The file is ignored by Git.
- [ ] Rahul merges PR 27 (`feat/long-tail-paper-dashboard`) before B19.

## Decisions not covered by the docs

- Local Compose publishes port 5434 on loopback. `scripts/init-test-db.sql` creates `ltl_test` during container initialization and keeps application migrations in `migrations/` for B01.

## Session log

<!-- Newest first. Keep the latest 10; fold older ones into "Older sessions". -->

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
