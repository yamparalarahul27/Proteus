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

**Status:** not started

**Finished so far:**
- Architecture docs and prompts in `backend/docs/`
- `backend/AGENTS.md`
- Root `AGENTS.md` Long-Tail Lab section

**Left to do:**
- [ ] B00 backend package, root config excludes, CI job
- [ ] B01 config, migrations, seed, journal
- [ ] B02 core libs and fakes
- [ ] B03 CoinGecko client, then run `smoke:coingecko`
- [ ] B04 Jupiter and RPC clients, then run `smoke:jupiter`

**Next step:** run `backend/docs/prompts/B00-repo-setup.md` in a fresh Codex session.

## Status by prompt

| Prompt | Status | Date | Tests passing | Notes |
|---|---|---|---|---|
| B00 Backend package | not started | | | |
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

_(none yet)_

## Blockers and owner actions

- [ ] Put `COINGECKO_API_KEY`, `SOLANA_RPC_URL` and, optionally, `JUPITER_API_KEY` in `backend/.env` before B03 and B04. The file is ignored by Git.
- [ ] Rahul merges PR 27 (`feat/long-tail-paper-dashboard`) before B19.

## Decisions not covered by the docs

_(none yet)_

## Session log

<!-- Newest first. Keep the latest 10; fold older ones into "Older sessions". -->

### 2026-12-09 · Claude (chat) · setup
- **Changed:** added `backend/docs/` (spec and prompts B00–B19), `backend/AGENTS.md`, this file, and the Long-Tail Lab section in the root `AGENTS.md`.
- **Tests:** none (docs only). **Gates:** not applicable; the backend package doesn't exist yet.
- **Next:** create the branch `feat/backend-foundation`, commit, then run B00.

### Older sessions

_(none)_
