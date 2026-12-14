# Working agreement — Long-Tail Lab backend

The living status of the backend. Every agent reads this first and updates it last (rules in `backend/AGENTS.md`). People update it too. Newest information goes at the top of each section.

**Deadline:** submit on Superteam Earn by 15 Dec 2026, evening IST (hard close 23:59 UTC).
**Owners:** backend (`backend/`) — repo owner; frontend (`src/`, `tests/`) — Rahul.

## Current goal

**Goal** — B17 Production deployment.

**Status** — Done. The production Compose stack runs private PostgreSQL 16, the non-root backend, and Caddy. DEP-001 and the local Compose cutover rehearsal passed.

**Next step** — B18 — secret scan (tree and history), judges' README, demo video, make the repo public after a clean scan, submit on Superteam Earn.

**Token logo backfill (2026-12-14)** — Done. Discovery fills null token images
from the existing tracked-pool response in the same market transaction.
DISC-013 verifies that the refresh preserves existing images, token names,
symbols and tracking timestamps. The live diagnostic is recorded in
[CoinGecko API findings](../../docs/coingecko-api-findings.md#solana-token-logos--14-december-2026-follow-up).

**B16 Telegram polish (2026-12-13)** — Done. The public buy, sell, brake, proof and kill-switch notices use the revised copy. Only committed kill-switch changes enqueue notices. Next in the run order is B18 final handoff after the completed B17 deployment work.

**B20 scorecard handoff** — Code complete, awaiting review. Branch `feat/stop-scorecard-api` adds `GET /api/books/:id/stop-scorecard` (STOPCARD-003), the pure `paper-fixed-stop-v1` grader (STOPCARD-002) and the public filter on `GET /api/positions/:id` events (STOPCARD-004). The response matches the shared contract unchanged. The dashboard panel (STOPCARD-005, on `main`) calls the route in live mode and shows its error state until a backend with the route is deployed.
- [x] STOPCARD-002–004 pass in CI (unit 271, integration 150, zero skips).
- [ ] Repo owner reviews `feat/stop-scorecard-api` and opens its PR.
- [ ] Backend owner runs the inventory on the deployed database (see Blockers).
- [ ] After deploy, share the verified API URL, one real card and its matching position detail for the demo.

**Next step (B20)** — Review and merge `feat/stop-scorecard-api`, deploy it, then call `/api/books/trending-control/stop-scorecard` on the deployed API.

**Judge review round 1 (2026-12-12)** — Code complete, awaiting Rahul's review. Three branches answer `docs/frontend-judge-review-2026-12-11.md` and `docs/wallet-ux-round-2.md`: `feat/stop-scorecard-api` (B20 backend), `feat/judge-ui-fixes` (UX-002–006) and `feat/review-round-1` (prepared quote units and skip, watch on this device, Follow intent, shared stop-case links; it already contains the other two).
- [x] Backend unit 276 of 276 and root checks (80 tests) pass on the combined branch.
- [ ] ALERT-008–009 integration tests pass in the PR's CI (first run there).
- [ ] Backend owner reviews the `PreparedSignal` contract change and the prepared-skip rule (see Blockers).
- [ ] The review agent rechecks both review docs' "Recheck after the build" lists.

**B21 moving alert exits (2026-12-12)** — Code complete and committed on `feat/welcome-tour`. Rahul asked for its PR to merge once CI is green, and for the backend owner to review it after the merge. `POST /api/me/positions/:id/exits` lets the wallet that holds an open alert position move its stop and trail start within five new `user_*` settings (03-Contracts §2.2). It journals `EXITS_MOVED` wallet-scoped. `Position` gains `trail_trigger_pct`. The dashboard's Exits panel calls the route only when `NEXT_PUBLIC_LAB_USER_STOPS=on`.
- [x] EXITS-B2 and EXITS-B5 unit tests pass (10). Backend unit 286 of 286, lint, typecheck and build pass. Root checks pass (134 tests).
- [ ] EXITS-B1–B5 integration tests (5, in `test/integration/user-exits.test.ts`) and the extended CFG-004 first run in the PR's CI; the merge waits for them. They were written first but not run here: no PostgreSQL on this machine.
- [ ] Backend owner reviews the contract change and the new error code (see Blockers).
- [ ] After deploy, Rahul sets `NEXT_PUBLIC_LAB_USER_STOPS=on` on the frontend host and rebuilds.

**Next step (B21)** — The backend owner reviews the merged change, starting with the contract (see Blockers).

## Status by prompt

| Prompt | Status | Date | Tests passing | Notes |
|---|---|---|---|---|
| Token logo backfill | done | 2026-12-14 | DISC-013 (1 integration) | The existing tracked-pool refresh fills null images. Backend gates passed. |
| B00 Backend package | done | 2026-12-09 | SETUP-001 (3 unit, 1 integration) | Backend gates and root checks passed |
| B01 Config, DB, journal | done | 2026-12-09 | CFG-001–005, DB-001–002, JRN-001–004 | 17 new tests passed, local `ltl` migrated and seeded |
| B02 Core libs | done | 2026-12-09 | LIB-001–007 (25 unit) | All backend gates passed |
| B03 CoinGecko client | done | 2026-12-09 | CG-001–013 (26 unit) | Backend gates and live smoke passed with 30 of 30 mints priced. |
| B04 Jupiter + RPC | done | 2026-12-09 | JUP-001–006, RPC-001–007 (53 unit) | Backend gates passed. Two live quotes and the BONK mint read verified. |
| B05 Discovery | done | 2026-12-09 | DISC-001–010 (16 integration) | Fetches and RPC reads run outside transactions. The market commit and authority results have separate journal events. |
| B06 Screen | done | 2026-12-09 | SCR-001–004 (15 unit), SCR-005–006 (5 integration) | A batched price fetch precedes the atomic run write. |
| B07 Regime + candles | done | 2026-12-09 | REG-001–002 (7 unit), REG-003–004 and CAN-001–003 (7 integration) | Committed regime transitions and complete UTC day candles with a six-hour refresh window for quiet pools. |
| B08 Books | done | 2026-12-09 | BOOK-001–005 and BOOK-008 (18 unit), BOOK-006–007 and BOOK-009–010 (12 integration) | Ranked recipes, UTC slots, transactional counts and journal, and isolated candle and book failures. |
| B09 Risk | done | 2026-12-09 | RISK-001–011 (37 unit, 19 integration) | Eight ordered checks, decision input freshness, scoped daily brake journaling, and paper runner wiring. |
| B10 Paper + positions | done | 2026-12-10 | PAPER-001–003, POS-001–007 (4 unit, 9 integration) | Atomic fills and journal events, batched marks, stop and trail handling, and paper exit retries |
| B11 Scorecard, API, WS, contract | done | 2026-12-10 | SCORE-001–002 (2 unit), API-001–005 and WS-001–002 (9 integration) | All 11 public routes, 24 fixtures, and backend and root checks passed |
| B12 Scheduler, main, E2E | done | 2026-12-10 | SCHED-001–004 (7 unit), MAIN-001 (4 unit), E2E-001 (1 integration) | Merged. First live paper entries on 2026-12-10 (3 Trending Control fills, 2 `IMPACT_TOO_HIGH` rejects) |
| B17 Deploy | done | 2026-12-10 | DEP-001 (1 Docker integration) | Local Compose HTTPS, admin block, WebSocket and PostgreSQL dump/restore passed |
| B19 Wire the dashboard | done | 2026-12-14 | INT-001–009, WATCH-001–004, UX-002–006, STOPCARD-005–006 (80 root tests) | Live pages checked against the real backend by Rahul on 2026-12-14; Rahul's B19 on main supersedes feat/lab-live-data (closed) |
| B13 Daily proof | done | 2026-12-10 | PROOF-001–003 and PROOF-006 (12 unit), PROOF-004–005 (10 integration) | Completed UTC days, missed-proof backfill, signature recovery, verification against public Solana RPC |
| B14 Auth + alert mode | done | 2026-12-12 | SIG-001, AUTH-002, ALERT-008 (7 unit), AUTH-001/003/004 and ALERT-001–009 (25 integration) | Auth migration is 004. Added 005 for alert persistence and privacy. 2026-12-12 follow-up: prepared quotes state their output units (ALERT-008) and a prepared signal can be skipped (ALERT-009). No migration. |
| B15 Auto mode + kill switch | done | 2026-12-10 | AUTO-001–007 and KILL-001–002 (1 unit, 15 integration) | Shared blockhash-based reconciliation, public auto proofs, admin controls and green gates |
| B16 Telegram | done | 2026-12-13 | TG-001–008 (13 unit), TG-009–010 (2 integration) | Public copy polished, post-commit switch notices only for changes, and green gates |
| B18 Final handoff | not started | | | |
| B21 Move alert exits | in progress | 2026-12-12 | EXITS-B2, EXITS-B5 (10 unit) | Route, settings, contract and docs done. EXITS-B1–B5 integration (5) written, to run in CI. |
| B20 Fixed-stop scorecard | in progress | 2026-12-12 | STOPCARD-001–005 | Contract, samples, inventory and dashboard panel on `main`. Reader, grader and public detail filter (STOPCARD-002–004: 21 unit, 8 integration) on `feat/stop-scorecard-api`, awaiting review. The deployed inventory is still open. |

## Completed goals

- 2026-12-14 — Discovery began filling null token logos from its tracked-pool refresh.
- 2026-12-14 — B19 wired the dashboard to the live backend and Rahul verified the live pages.
- 2026-12-13 — B16 follow-up polished public Telegram messages and suppressed duplicate kill-switch notices.
- 2026-12-10 — B17 added the production Docker image, Compose stack, Caddy TLS and admin isolation, and the VM cutover and backups runbook.
- 2026-12-10 — B16 added asynchronous public Telegram messages for paper and auto buys, sells and brakes, admin kill toggles, and proofs.
- 2026-12-10 — B15 added burner execution, public journal and proof coverage, and an admin switch that pauses new entries across all modes.
- 2026-12-10 — B14 shipped wallet-scoped subscriptions and signals, signed alert swaps with replay protection, and on-chain recovery.
- 2026-12-10 — B13 verifier now requires agreement between the journal, the API proof, and the Memo in a successful confirmed Solana transaction.
- 2026-12-10 — B13 follow-up backfills proofs missed during downtime within the last three completed UTC days, starting at the earliest journal day.
- 2026-12-10 — B13 added daily Solana Memo proofs for completed UTC days, signature-preserving retries, and public verification.
- 2026-12-10 — Pre-deploy fixes: trending-only discovery by default, regime fields on `BOOK_RUN`, and health status that ignores idle on-demand sources.
- 2026-12-10 — B12 added process startup and shutdown and the paper E2E; merged after the owner verified live paper trades.
- 2026-12-10 — B11 added the PostgreSQL-backed public read API, paper scorecards and equity, live WebSocket, and shared Zod 4 contracts.
- 2026-12-10 — B10 wired paper entry to risk approval and added tick-based position management with fee-inclusive PnL.
- 2026-12-09 — B09 review fixed entry freshness and scoped `LOSS_BRAKE_TRIPPED` by book, mode, and wallet each UTC day.
- 2026-12-09 — B09 added Decimal sizing, mode limits, ordered entry checks, and a journaled UTC loss brake wired into the paper runner.
- 2026-12-09 — B08 review isolated candle failures per token and recipe and entry failures per book, with partial counts and sanitized errors in the journal.
- 2026-12-09 — B08 added the three recipes, UTC slot calculation, and idempotent book runs with an injected paper entry handler.
- 2026-12-09 — B07 follow-up avoided repeated CoinGecko requests for quiet pools whose newest stored day candle was fetched less than six hours ago.
- 2026-12-09 — B07 added regime calculation, transactional snapshots and change events, and a UTC daily candle cache.
- 2026-12-09 — B06 review moved tracked-token reads and CoinGecko price fetching before the screen transaction.
- 2026-12-09 — B06 added the safety screen, transactional screen job, and repository reads for the latest run, passed tokens, and all results.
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

- [ ] B21 contract review (2026-12-12): `Position` gains `trail_trigger_pct` (decimal string, `"0"` = no trail; read as `null` from an older backend), the new `ExitsRequest`, the route `POST /api/me/positions/:id/exits`, the error code `POSITION_NOT_OPEN` (409) and the `EXITS_MOVED` journal kind. Five new settings with defaults (`user_exit_step_pct` 0.5, `user_stop_floor_pct` 50, `user_stop_gap_pct` 1, `user_exit_gap_pct` 2, `user_trail_trigger_max_pct` 100) are seeded at startup. No migration and no new backend environment variables. The frontend switch is `NEXT_PUBLIC_LAB_USER_STOPS=on`.
- [ ] Prepared quote units and skip (2026-12-12, on `feat/review-round-1`): review the contract change. `PreparedSignal.quote` gains `out_mint`, `out_symbol`, `out_decimals` and `out_ui_amount` (nullable, default null, so older responses still parse), and `out_amount` must now be an integer string. `POST /api/wallet/signals/:id/skip` now also accepts a prepared, unexpired signal. No migration and no new environment variables.
- [ ] Token icons: review the contract change (`image_url` on positions, screen rows, token details and signals). Migration 007 runs with the normal startup migration. DISC-012 and API-007 passed in PR #39's CI.
- [ ] B20 backend owner runs the [inventory SQL](examples/stop-scorecard-inventory.sql) against the deployed database and returns per-book counts, the verified API base URL and an example public stop if available. See the [handoff](08-Stop-Loss-Scorecard.md) for the command and delivery order.

- [ ] B17 VM cutover and public certificate check. Configure `.env.prod` with `API_DOMAIN`, the generated `POSTGRES_PASSWORD` and `ADMIN_TOKEN`, the production API credentials and `WEB_ORIGIN`. Keep auto mode off. Stop the laptop backend, restore its dump, and verify public `/api/health` before handing the API URL to Rahul.
- [ ] B16 owner live check. Add the bot as a channel admin, configure the existing `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, and confirm the next paper fill appears. No new environment variables.
- B15 has no new environment variables. Keep `AUTO_MODE_ENABLED=false` on the public server. Configure the existing `ADMIN_TOKEN` to use the admin routes. An operator-run auto environment also needs the existing `AUTO_WALLET_SECRET` and a funded burner.
- B14 dashboard sign-in and signing UI remain with Rahul under B19. The wallet route and WS contract is in `03-Contracts.md` §2.2 and §3. Enable an alert book when testing the client. Existing Jupiter and Solana configuration covers live execution.
- [ ] B13 owner live check. Configure the existing `PROOF_WALLET_SECRET` with a funded proof wallet, run `npm --prefix backend run proof:now` for yesterday, and use the Solscan link and `verify:proof` to confirm the result.
- B11 added `src/contract/api.ts`, `schemas.ts`, and 24 JSON fixtures for Rahul to consume in B19. The wire types match `03-Contracts.md` §1.
- [x] Rahul merges PR 27 (`feat/long-tail-paper-dashboard`) before B19. Merged 2026-12-11.
- [x] B19 Rahul reviews `feat/lab-live-data`. After the B17 cutover, set `NEXT_PUBLIC_LAB_API_URL` (and `NEXT_PUBLIC_LAB_WS_URL` if the WebSocket is not at the API URL's `/ws`) on the frontend host and rebuild, since Next.js inlines them at build time. Add the frontend origin to `WEB_ORIGIN`. Then check the live pages against the real backend. Done 2026-12-14.

## Notes

- API responses are compressed by Caddy (encode zstd gzip) since 2026-12-14; /api/screener was ~3.7 MB uncompressed with ~13,700 tracked tokens.
- Telegram channel is public: https://t.me/longtaillab.
- Mint 7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump (symbol NIO) is in the production excluded_mints setting because its name contains a slur. Set via SQL on the VM, not in code defaults.
- /api/health shows jupiter and rpc stale: true when idle (used only at book runs, exits and proofs). By design; it never gates entries (rule 3). The frontend should label them idle, not stale.

## Decisions not covered by the docs

- B16 serializes the admin kill-switch read and write with the existing settings row lock. Repeated requests retain their journal row and apply the existing auto-position handling when ON.
- B21 moves are percent points from `entry_price`, the unit the dashboard drags in. "At least 1 point under the price now" compares the stop's move with the price's move from entry. `trail_trigger_pct: null` keeps the stored trail start, so a stop-only move never touches it. An armed or absent trail accepts only `null`.
- B21 answers another wallet's position, or a paper or auto one, with 403, as signal actions do, and a closing or closed one with the new 409 `POSITION_NOT_OPEN`. A price older than `stale_after_sec` gives 503 `UPSTREAM_UNAVAILABLE`: the backend fails closed rather than check a stop against an old price.
- B21 takes the same row lock as the position check (`SELECT … FOR UPDATE`), so a move and a tick never interleave. The route lives with the wallet actions, which hold the pool. After the commit it publishes `position.updated` to the wallet channel, best effort, like the manager. The fixed-stop scorecard grades public paper positions only, so a moved alert stop never reaches it.
- Prepared quote units: the backend names the output asset from the trade direction (a buy pays out the signal's token, a sell pays out USDC) and formats `out_ui_amount` from the raw amount with decimal.js. Unknown token decimals reject prepare with `QUOTE_FAILED` rather than return an amount the wallet can't read. The dashboard shows the amount only when the mint matches the direction and the formatted amount equals the raw amount at the stated decimals; otherwise it says it can't show the quote safely and keeps Sign disabled.
- Prepared skip: a prepared signal can be skipped until it expires. Skip and submit both lock the signal row, so exactly one of them wins: a skipped signal's submit gets 409 without executing, and a submitted signal can't be skipped. An expired prepared signal can't be skipped.
- Watch on this device (frontend only): the watched strategy and its last-seen snapshot live in the browser under `lab:watch:v1:<sample|live>`. Nothing is sent to the backend, so no account or wallet is needed and the backend stores no visitor state.
- B20 reader: one SQL statement returns every public paper STOP case of the book, and the grader computes totals, the worst overrun and the page in memory. This keeps one snapshot without a transaction. A book's stop count is small. Ties on trigger time sort by `position_id` in code-point order, not database collation. `as_of` is read from the clock just before the statement. `limit` above 200 returns 400, as on the other paged routes.
- B20 grader: a closed stop is `resolved` only if all of these hold. Exactly one public `EXIT_TRIGGERED` event exists, its reason is STOP and its mark is positive. Exactly one public `EXIT_FILLED` exists, with `mode = paper` and a higher `seq`. There is one buy fill (USDC → token, output = `qty_raw`) and one sell fill (token → USDC, input = `qty_raw`, output > 0). The buy's USDC input plus its fee equals `entry_cost_usd`. Buy time ≤ trigger time ≤ sell time = `EXIT_FILLED` time = `closed_at`. Stored proceeds and PnL equal the paper model, and so do the event's `proceeds_usd` and `pnl_usd` when present. Otherwise the stop is `incomplete`.
- B20 grader: the plan fields (`planned_exit_fee_usd`, `planned_loss_usd`) need known decimals, a positive quantity and cost, and exactly one buy fill; otherwise both are null (a zero-cost stop has no plan). A missing or duplicated STOP trigger nulls `triggered_at`, `trigger_price` and `trigger_seq`; an invalid mark nulls only `trigger_price`. `first_trigger_at` is the earliest of all public STOP trigger events, duplicates included. `retry_count` counts all public `EXIT_RETRY` rows of the position. A sub-cent negative overrun formats as `-0.00` (from `fmtUsd`) with `within_budget: true`.
- B20 position detail: `publicEvents()` in `position-reads.ts` applies `publicJournalRows` for `GET /api/positions/:id`. The unfiltered `events()` read stays for internal use (WS-001 reads an alert position's private rows with it). Wallet routes are unchanged.
- B20 CI: `ci.yml` runs only for pull requests and `main`. To run the gates before a PR existed, the branch had a temporary push trigger, reverted in its last commit. The branch's net diff does not touch CI.
- B20 dashboard shows the backend's grades and amounts as sent and recomputes nothing. Its walkthrough chart derives display prices only: entry as `entry_cost_usd ÷ qty` and net exit as `net_proceeds_usd ÷ qty`. Evidence links go to the Proofs page; a link that opens one UTC day is not built yet.
- B20 uses the buy fill’s recorded modeled fee to estimate the exit fee known at entry. The actual paper exit uses the recorded sell fee. The backend grades against the position’s stored fixed stop before rounding.
- ALERT-003 failed intermittently in CI with `[202, 409]`. The two concurrent submits race: the fake `execute` checked for any open transaction in the database, and the losing request's short claim transaction was sometimes still open, so the check threw and the route answered 202. `expectNoOpenTransaction` now waits up to 2 s for such transactions to finish. A transaction held across the external call can never finish while the call waits, so the guarantee is unchanged. No product code changed.
- Token icons: the contract's `image_url` schemas read a missing field as `null` (`.nullable().default(null)`), so a newer dashboard still parses an older backend; the backend always sends it. Only `https:` URLs up to 2048 characters are kept, and a bad value never skips a pool. A token upsert keeps the stored URL when a response has none. INT-001 says the mappers keep the frontend types; INT-007 adds an optional `image` to `Position` and `ScreenToken`, present only with a usable URL, so INT-001's key checks still hold.
- B19 maps positions with fees outside entry capital. The backend folds each fill's fee into `entry_price`, `entry_cost_usd` and `exit_price`, while the dashboard's `netPnl` subtracts `fees` itself. `api.ts` uses entry capital `entry_cost_usd − buy fee`, entry `cost ÷ qty` and a closed mark of `exit_price + sell fee ÷ qty`, so the dashboard PnL equals `pnl_usd` and `unrealized_pnl_usd` exactly.
- B19 shows a dash for the screener's 24-hour change and price gap, which `ScreenRow` does not carry. The gap check passes or fails from the `PRICE_GAP` and `NO_PRICE` reasons. Token details are fetched only for passed rows (for names). Rejected rows show a shortened mint when no position names the token.
- B19 reads the kill switch from `GET /api/health` and the impact cap from the first book's `risk`. With only `NEXT_PUBLIC_LAB_API_URL` set, the WebSocket URL defaults to that URL with `ws(s)://` and `/ws`.
- B17 uses Ubuntu 24.04 in the runbook. The backend binds VM port 8080 on loopback for SSH forwarding. Caddy has a separate network from Postgres and returns 404 on admin paths over HTTP and HTTPS.
- B16 uses a 12-character proof digest prefix and book display names. A zero-balance auto close journals `EXIT_FAILED` and keeps its position broadcast. Telegram SELL requires an executed fill.
- B15 preserves B14 signal rows as alert rows in migration 006. Reconcile polls legacy submitted signals for a status. If they have no saved blockhash and RPC still finds no signature, they stay submitted for operator review.
- B15 latches a kill request on submitted auto buys. A buy that confirms after the switch is turned off still enters closing with reason `KILL`. An auto position with zero tokens closes with zero proceeds and a public `EXIT_FAILED` event.
- B14 uses `004_auth.sql` because the owner's database has applied migration 003. Its SQL matches `02-Data-Models.md` §2 exactly. `005_alert_execution.sql` adds transactional bindings and indexes for live-signal and signature uniqueness and a wallet privacy marker for journal rows.
- B14 keeps private wallet activity out of public proof inputs and row exports. Submit matches the message hash of the prepared Jupiter order and verifies the wallet's signature before claiming a submission.
- B13 exposes a post-commit notification callback. Telegram delivery belongs to B16. The verifier defaults to `http://localhost:8080`.
- Pre-deploy: `new_pages` now defaults to 0. Live discovery added about 20 new-pool tokens every 5 minutes, all tracked and refreshed through `poolsMulti` for `track_days` (about 40,000 tokens and 1,300 requests per run after a week). New pools cannot pass `screen_min_pool_age_days` anyway, so trending is the only feed by default. Discovery tests set `new_pages` to 1 to keep covering the feed.
- Pre-deploy: `Health.status` is `degraded` only when CoinGecko is stale or a source's latest call failed. Jupiter and RPC are on demand, so unused or idle no longer degrades the status. Entry gating is unchanged (it never used Jupiter or RPC staleness).
- Pre-deploy: `BOOK_RUN` records `regime` and `regime_at`, so a book with zero candidates shows whether `RISK_OFF` came from a snapshot or from a missing one.
- B12 runs discovery and screen, then regime, before arming normal scheduler timing. Discovery shares the CoinGecko limiter and uses no-op client health callbacks so its own transaction can commit source health and the journal together.
- B10 uses a retained mark for STOP and TRAIL only while it is fresh. Missing prices and CoinGecko request failures preserve the mark timestamp and allow TIME and auto KILL to apply. Closing positions keep their trigger while awaiting a fill.
- Paper sells with zero quote output or missing token decimals stay closing and journal `EXIT_RETRY`. A missing decimal count also blocks paper entry. The guarded closing update lets concurrent paper quotes commit at most one sell fill.
- Position broadcasts serialize the persisted row to the shared contract after commit. Open and close notifications still receive the persisted row. Both callbacks are best-effort.
- B09 spec change. Entry freshness checks the CoinGecko success and screen run against `stale_after_sec` and the regime snapshot against `2 × regime_interval_sec`. The runner passes the screen and regime timestamps it actually used. Jupiter liveness comes from the quote, and RPC authority data comes from the token screen.
- B09 spec change. The first brake rejection in each `(book, mode, wallet)` scope per UTC day appends `LOSS_BRAKE_TRIPPED` in the same transaction as `RISK_REJECT`. An advisory lock serializes writes for that scope and day. Scoped deduplication uses events that carry the mode and wallet.
- Sizing returns `TOO_SMALL` for a nonpositive or nonfinite stop. A parsed Jupiter quote with zero token output returns `QUOTE_FAILED`.
- The slot's CoinGecko health report uses the last candle error. If that health write fails, each candle-based book still records `candle_failures` in its journal event.
- Book claims commit before candle fetches and entry attempts. A later failure preserves the claim to prevent replaying a paper attempt. The final counts and `BOOK_RUN` commit together.
- The runner shares one set of recipe inputs per slot invocation. Missing regime data uses `RISK_OFF`, rank ties retain screen mint order, and a zero candle denominator returns null.
- The regime job uses the first snapshot as its baseline and serializes transition writes with a PostgreSQL advisory lock. An empty SOL chart raises `ExternalDataError`.
- Regime history uses a rolling window from the injected clock, ordered oldest first. Snapshot IDs resolve timestamp ties. Candle upserts preserve rows written by newer refresh requests.
- Latest screen run timestamp ties use the higher run ID. Passed-token reads join the token's current main pool.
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
- Journal `at` comes from the injected clock (JRN-004). Reads paginate after `fromSeq` and use UTC for daily boundaries. Repository sequence IDs stay strings. The API converts them to safe JSON integers.
- Integration setup migrates `ltl_test` once per run. Test resets preserve the migration ledger and truncate the application tables.
- Local Compose publishes port 5434 on loopback. `scripts/init-test-db.sql` creates `ltl_test` during container initialization and keeps application migrations in `migrations/` for B01.

## Session log

<!-- Newest first. Keep the latest 10; fold older ones into "Older sessions". -->

### 2026-12-14 · Codex · Token logo backfill diagnostic and fix

- **Findings** Live pool, multi-token and token-info responses returned identical logos for Fartcoin, $WIF and Punch. The deployed token API returned null for Fartcoin and $WIF. The broader probe returned pool and multi-token logos for all seven additional sampled mints with null stored images. The earlier refresh wrote pool metrics only. The raw results are in `docs/coingecko-api-findings.md`.
- **Changed** `src/db/repos/market.ts` fills null images with one set-based update. `src/data/discovery.ts` calls it after refreshing pool metrics in the existing transaction, using the same CoinGecko response.
- **Tests** Added DISC-013 to `07-TDD.md` and `test/integration/discovery.test.ts`. It reproduced the missing logo and passed after the fix, covering all three image cases in one batch and verifying the other token fields.
- **Gates** Backend lint, typecheck, 291 unit and 161 Docker PostgreSQL integration tests, build and zero skips passed.

### 2026-12-14 · Codex · Caddy compression and B19 closeout

- **Changed** `deploy/Caddyfile` enables zstd and gzip for HTTPS. `DEPLOY.md` documents the Caddy restart and screener size check. This file records Rahul's B19 verification, the production notes and B18 as the next step.
- **Checks** Backend `npm run lint` passed. A file comparison verified the one-line addition. No tests added.

### 2026-12-13 · Codex · B16 public Telegram polish

- **Changed** `src/telegram/{display,messages}.ts`, `src/main.ts`, `src/risk/brake.ts`, `src/config/settings.ts`, and `src/api/routes/admin.ts`.
- **Tests** Updated TG-001–003 and TG-009 expectations in `test/unit/telegram.test.ts` and `test/integration/auto.test.ts`. Added five TG-001 formatting cases and TG-010 for repeat and concurrent switch requests. All 13 Telegram unit cases and both Telegram integration cases passed.
- **Gates** Docker PostgreSQL healthy. Lint, typecheck, 291 unit tests, 160 integration tests, build, and zero skips passed.
- **Docs** Updated `03-Contracts.md` §4.4, `07-TDD.md` and this file.

### 2026-12-12 · Claude (Code) · B21 move an alert position's exits

- **Changed** Backend: `src/positions/user-exits.ts` (new: `planExits` and the locked move), `src/api/routes/wallet.ts` (route), `src/api/errors.ts` (`POSITION_NOT_OPEN`), `src/main.ts` (wiring), `src/config/settings.ts` (five `user_*` settings), `src/positions/view.ts` (`trail_trigger_pct`), contract `api.ts`, `schemas.ts` and five position fixtures. Root (same worktree): the dashboard's drag ladder, `src/lib/lab/exits.ts`, `wallet.ts` (`setExits`), `Trade.tsx`, `Practice.tsx` and `docs/b21-user-stops.md`.
- **Tests** EXITS-B2 and EXITS-B5 (10 unit). EXITS-B1–B5 (5 integration) written first. CFG-004 extended with the five settings. Root EXITS-001–008.
- **Gates** Backend lint, typecheck, unit 286 of 286 and build passed. Integration runs only in CI (no PostgreSQL here). Root lint, typecheck, 134 of 134 tests and build passed.
- **Docs** `02-Data-Models.md` (`EXITS_MOVED`), `03-Contracts.md` (§1, §2.2, §2.4), `04-Config.md` and `CONFIG.md` (settings), `06-Strategies-and-Risk.md` §5, `07-TDD.md` (B21), `08-Stop-Loss-Scorecard.md` and this file.

### 2026-12-12 · Claude (Code) · Judge review round 1: quote units, prepared skip, watch and Follow

- **Changed** Backend: `src/execution/quote-output.ts` (new), `src/execution/alert.ts` (prepare returns output units), `src/execution/signals.ts` (skip a prepared signal), contract `api.ts`, `schemas.ts` and `fixtures/prepared-signal.json`. Root: `src/lib/lab/quote.ts` and `watch.ts` (new), `src/components/lab/Watch.tsx` (new), `Trade.tsx`, `Wallet.tsx`, `StopOutcomes.tsx`, `Overview.tsx`, `Strategies.tsx`, `LabShell.tsx`, `context.tsx`, `api.ts`, `mock-data.ts`, `lab.css`. Branch `feat/review-round-1`, which also merges `feat/judge-ui-fixes` and `feat/stop-scorecard-api`.
- **Tests** ALERT-008 (5 unit, 1 integration) and ALERT-009 (3 integration: skip then submit, a skip/submit race, expired). Root INT-008, INT-009, WATCH-001–004 and STOPCARD-006. SIG-001 updated for the new transition.
- **Gates** Backend lint, typecheck and unit 276 of 276 passed on the combined branch. Integration runs only in CI (no PostgreSQL here). Root lint, typecheck and 80 of 80 tests passed; build in the PR.
- **Docs** `03-Contracts.md` (PreparedSignal units, skip rule), `05-Lifecycle.md` §3.4, `07-TDD.md` (ALERT-008–009, INT-008–009, WATCH, UX and STOPCARD-006) and this file.

### 2026-12-12 · Claude (Code) · B20 backend reader and grader (STOPCARD-002–004)

- **Changed** `src/journal/stop-scorecard.ts` (new: pure grader and response builder), `src/db/repos/stop-reads.ts` (new: one-statement read), `src/api/routes/books.ts` (route), `src/db/repos/position-reads.ts` and `src/api/routes/positions.ts` (public detail events). Tests: `test/unit/stop-scorecard.test.ts`, `test/integration/stop-scorecard.test.ts`, `test/support/stops.ts`. Branch `feat/stop-scorecard-api`, no PR yet. Contract and fixtures unchanged.
- **Tests** STOPCARD-002 passed 21 unit tests, including an exact rebuild of `stop-scorecard.json` and `stop-scorecard-empty.json` from raw records. STOPCARD-003 (6) and STOPCARD-004 (2) passed in integration, including a stop recorded by the real paper engine and a close committed during reads. The integration tests failed first in CI with "Route not found".
- **Gates** GitHub Actions run 48847861352: lint, typecheck, unit 271 of 271, integration 150 of 150, build and zero skips passed, and root checks passed. No PostgreSQL on this machine, so integration ran only in CI.
- **Docs** `03-Contracts.md` §2.1 (route live, paging, ordering, null trigger fields, public detail events), `07-TDD.md` (STOPCARD-002–004 delivered), `08-Stop-Loss-Scorecard.md` status line, and this file. The deployed inventory is still an owner action.

### 2026-12-11 · Claude (Code) · B20 dashboard panel (STOPCARD-005)

- **Changed** Root only: `src/lib/lab/stops.ts` (new: sample cards, grade text, evidence rows, a loader that cancels superseded requests and keeps the last card on a failed refresh), `src/lib/lab/api.ts` (`stopScorecard`, cancellable requests), `src/components/lab/StopOutcomes.tsx` and `stop-charts.tsx` (new), `Strategies.tsx`, `charts.tsx`, `lab.css`. No backend code changed.
- **Tests** STOPCARD-005 passed 11 tests in `tests/lab-stops.test.ts`; root total 53 of 53.
- **Gates** Root lint, typecheck, tests and build passed. Backend gates not rerun: `backend/` code is unchanged since the handoff. Live mode was checked against a local stand-in serving the contract fixtures, including a failed first load and a failed refresh.
- **Docs** This file only.

### 2026-12-11 · Claude (Code) · Token icons (contract change at Rahul's request)

- **Changed** `migrations/007_token_image.sql` (new), `src/data/coingecko/{schemas,pools}.ts`, `src/db/repos/{market,market-reads,position-reads,signals}.ts`, `src/api/routes/market.ts`, `src/positions/view.ts`, `src/execution/alert.ts`, `src/contract/{api,schemas}.ts` and 8 contract fixtures. Root: `src/lib/lab/{api,mock-data}.ts` and the Lab components. A cross-area change made at Rahul's request, for the backend owner to review.
- **Tests** CG-014 (9 unit) passed; backend unit 246 of 246. INT-007 passed; root 43 of 43. DISC-012 and API-007 (3 integration tests) passed in PR #39's CI.
- **Gates** Backend lint, typecheck, unit and build passed. Integration not run: no PostgreSQL on this machine, so the PR's CI `backend` job runs it. Root lint, typecheck, tests and build passed.
- **Docs** 03-Contracts §1 and §4.1, 02-Data-Models (tokens table, migration 007), 07-TDD (CG-014, DISC-012, API-007, INT-007), 01-Conventions §2 migration list.

### 2026-12-11 · Codex · B20 fixed-stop scorecard handoff

- Added the architecture, owner requests and frontend integration plan in `08-Stop-Loss-Scorecard.md`, the read-only inventory in `docs/examples/`, and shared response schema and JSON fixtures. Updated the contracts, test checklist and docs index.
- STOPCARD-001 passed four fixture tests and one PostgreSQL inventory test. Lint, typechecking, 241 backend unit tests, 139 integration tests, 42 root tests and both builds passed with zero skips in an isolated checkout. The root build reported its existing filesystem tracing warning in `src/lib/ops/store.ts`.
- The deployed inventory, new HTTP route and frontend integration are pending. The frontend can use the shared samples immediately. No new environment variables.


### 2026-12-11 · Claude (Code) · B19 wire the dashboard to the backend

- **Changed** Root `tsconfig.json` (`@lab-contract/*` alias), `.env.example`, `src/lib/lab/api.ts` and `source.ts` (new), `src/lib/lab/mock-data.ts` (helpers take the data arrays) and `src/components/lab/PaperDashboard.tsx`. No backend code changed.
- **Tests** INT-001–005 passed in `tests/lab-integration.test.ts` (10 tests, contract fixtures). Root total 18 of 18.
- **Gates** Root lint, typecheck, tests and build passed (INT-006). Backend gates not rerun: `backend/` code and the contract are unchanged.
- **Docs** This file only. No Docker or PostgreSQL on the machine, so live mode was checked against a stand-in that serves schema-validated fixtures over REST and `/ws`.

### Older sessions

- 2026-12-10 · Codex · B17 added the production Compose stack, Caddy restrictions and deployment runbook. Local HTTPS, admin isolation, WebSocket and dump/restore passed, along with DEP-001, 237 unit and 138 integration tests, zero skips and root gates. The live VM cutover remained an owner action at that point.
- 2026-12-10 · Codex · B16 added Telegram notices and documented the live channel check. TG-001–009 passed with 237 unit and 138 PostgreSQL integration tests, zero skips and green backend and root checks.
- 2026-12-10 · Codex · B15 added auto execution, recovery and the journaled admin kill switch. AUTO-001–007 and KILL-001–002 passed with 229 unit and 137 integration tests and green root checks.
- 2026-12-10 · Codex · B14 added wallet sign-in, wallet-scoped routes and WebSocket, and signed alert execution. SIG-001, AUTH-001–004 and ALERT-001–007 passed with 228 unit and 122 integration tests and green root checks.
- 2026-12-10 · Codex · B13 verified proofs against public Solana RPC (`verify:proof` compares the Memo, journal and API proof). PROOF-005–006 passed with 225 unit and 101 integration tests.
- 2026-12-10 · Codex · B13 backfilled missed daily proofs from the earliest journal day within the retry window. PROOF-004 and PROOF-005 passed with 217 unit and 101 integration tests.
- 2026-12-10 · Codex · B13 added the daily proof, its scheduler and the proof CLIs. PROOF-001–005 passed with 217 unit and 99 integration tests.
- 2026-12-10 · Claude (chat) · Pre-deploy fixes after the first live paper trades: health status, `BOOK_RUN` regime fields and `new_pages` default 0. API-006, BOOK-011 and DISC-011 added; the owner's gates passed.
- 2026-12-10 · Codex · B12 added the scheduler and paper E2E. MAIN-001, E2E-001, lint, typecheck and 210 unit tests passed. That session’s integration gate stopped during PostgreSQL setup before the build.

- 2026-12-10 · Codex · B11 added scorecards, the public read API, WebSocket and the shared contract. SCORE-001–002, API-001–005 and WS-001–002 passed with 199 unit and 87 integration tests and green root checks.
- 2026-12-10 · Codex · B10 added paper fills and exits, passed PAPER-001–003 and POS-001–007, and passed backend and root gates with 197 unit and 78 integration tests.
- 2026-12-09 · Codex · B09 review added entry freshness and scoped brake coverage. RISK-005/009–011 passed with 193 unit and 69 integration tests and green build gates.
- 2026-12-09 · Codex · B09 added Decimal sizing, scoped exposure and PnL, ordered checks and paper runner wiring. RISK-001–008 and gates passed with 188 unit and 67 integration tests.
- 2026-12-09 · Codex · B08 isolated candle failures and book errors, passed BOOK-009–010, and passed gates with 156 unit and 50 integration tests.
- 2026-12-09 · Codex · B08 built the three recipes and transactional UTC slots. BOOK-001–008 and backend gates passed with 156 unit and 45 integration tests.
- 2026-12-09 · Codex · B07 quiet-pool follow-up reused complete day candles within six hours. CAN-003 and backend gates passed with 138 unit and 38 integration tests.
- 2026-12-09 · Codex · B07 added transactional regime snapshots and UTC daily candle caching. REG-001–004, CAN-001–002, and backend gates passed with 138 unit and 37 integration tests.
- 2026-12-09 · Codex · B06 review moved price fetching before the screen transaction, added SCR-006, and passed backend gates with 131 unit and 31 integration tests.
- 2026-12-09 · Codex · B06 added screen evaluation and transactional persistence, passed SCR-001–005 and backend gates with 131 unit and 30 integration tests, and updated this agreement.
- 2026-12-09 · Codex · B05 review passed DISC-008–010 (6 integration cases), moved discovery fetches outside transactions, and documented health and journal phases.
- 2026-12-09 · Codex · B05 added the market repository and discovery job, passed DISC-001–007 and backend gates with 116 unit and 20 integration tests, and documented discovery settings and contracts.
- 2026-12-09 · Owner + Claude (chat) · Verified the foundation with the BONK mint read and two live $25 USDC → BONK quotes (signed impact −0.158 and +0.132, `feeBps` 10).
- 2026-12-09 · Codex · B04 specified signed Jupiter impact and the adverse cap, added two live quote fixtures, and passed JUP-006 (7) plus backend gates with 115 unit and 10 integration tests.
- 2026-12-09 · Codex · B04 added JUP-006 impact coverage and RPC-007 HTTP Memo polling with signature preservation. Backend gates passed with 112 unit and 10 integration tests.
- 2026-12-09 · Codex · B04 added Jupiter and Solana RPC clients, verification, Memo helpers, and an offline smoke command. JUP-001–005 and RPC-001–006 passed with 102 unit and 10 integration tests across the backend gates.
- 2026-12-09 · Codex · B03 follow-up added partial pool validation. CG-012–013 passed with 62 unit and 10 integration cases across the backend gates. Live smoke priced 30 of 30 mints.
- 2026-12-09 · Codex · B03 added the CoinGecko client, health tracking, and fixture-based smoke command. CG-001–011 passed with 58 unit and 10 integration cases across the backend gates.
- 2026-12-09 · Codex · B02 added core libraries and the shared fake clock. LIB-001–007 and backend gates passed with 36 unit and 10 integration cases.
- 2026-12-09 · Codex · B01 verified injected journal timestamps and UTC day lookup with JRN-004. Backend gates passed with 11 unit and 10 integration cases.
- 2026-12-09 · Codex · B01 added typed config, migrations, idempotent seeds, and the append-only journal. CFG-001–005, DB-001–002, JRN-001–003, and backend gates passed.
- 2026-12-09 · Codex · B00 added the backend package, CI, PostgreSQL setup, and root excludes. SETUP-001 and both sets of gates passed.
- 2026-12-09 · Claude (chat) · Added the architecture, prompts B00–B19, and agent instructions.
