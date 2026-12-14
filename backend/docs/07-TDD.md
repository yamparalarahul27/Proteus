# TDD Checklist

Every ID is one or more tests, named `'<ID> <short behavior>'`. Write each test first (RED), then the code (GREEN). U = unit test, I = integration test (test DB). A prompt is done only when all its IDs pass and the gates are green.

## §1 Setup and config — B00, B01
<a id="s1"></a>
- SETUP-001 (U): `npm run gates` script exists and fails when any step fails or any test is skipped — [01 §7](01-Conventions.md#s7)
- CFG-001 (U): env parse fails with `ConfigError` naming a missing required variable and never printing its value — [04 §1](04-Config.md#s1)
- CFG-002 (U): `WEB_ORIGIN` parses a comma-separated list; `AUTO_MODE_ENABLED` accepts only `true`/`false`
- CFG-003 (U): `AUTO_MODE_ENABLED=true` without `AUTO_WALLET_SECRET` fails startup
- CFG-004 (I): settings seed inserts every default in [04 §2](04-Config.md#s2) and doesn't overwrite existing rows
- CFG-005 (I): `getSettings` returns typed values; a wrong JSON type throws `ConfigError`
- DB-001 (I): migrations apply in order, are recorded in `schema_migrations`, and a second run is a no-op — [02 §1](02-Data-Models.md#s1)
- DB-002 (I): the three books are seeded with the params in [06 §3](06-Strategies-and-Risk.md#s3)
- JRN-001 (I): `journal.append(tx, kind, …)` inserts inside the caller's transaction; a rollback removes it
- JRN-002 (I): UPDATE and DELETE on `journal` raise an error
- JRN-003 (U): payload sanitizer rejects keys named `secret`, `token`, `signed_transaction` and `private_key`
- JRN-004 (I): `journal.at` equals the injected clock time to the millisecond, and `rowsForDay` finds the row on that UTC day

## §2 Core libs — B02
<a id="s2"></a>
- LIB-001 (U): `toRaw` / `fromRaw` round-trip for decimals 0, 6 and 9 with no float error
- LIB-002 (U): `fmtUsd` gives 2 dp; `fmtPrice` gives ≤ 10 significant digits with no exponent notation
- LIB-003 (U): limiter allows N per minute and waits after that (fake clock)
- LIB-004 (U): `getJson` retries 429 and 5xx with backoff, honors `Retry-After`, doesn't retry 4xx, and times out
- LIB-005 (U): POST isn't retried unless `retryPost: true`
- LIB-006 (U): `FakeClock.advance` and `set` work
- LIB-007 (U): `newId` joins its prefix and a valid ULID with an underscore

## §3 CoinGecko client — B03
<a id="s3"></a>
- CG-001 (U): sends `x-cg-pro-api-key` and the base URL from config — [03 §4.1](03-Contracts.md#s4_1)
- CG-002 (U): `trendingPools` returns `{ pools, skipped }` with token symbol, name and decimals from `included`, and strips `solana_` prefixes
- CG-003 (U): numbers as strings or numbers both parse to Decimal; a null `price_change_percentage.h24` becomes null
- CG-004 (U): `poolsMulti` splits more than 30 addresses into batches
- CG-005 (U): `poolOhlcv` returns candles sorted oldest first
- CG-006 (U): `tokenPrices` batches by `CG_PRICE_BATCH` and maps a missing or null price to null
- CG-007 (U): `solMarketChart3d` returns `[Date, Decimal][]`
- CG-008 (U): a response envelope mismatch throws `ExternalDataError` and reports the failure to health
- CG-009 (U): every call goes through the limiter
- CG-010 (U): source health writes both timestamps, redacts errors, and marks missing or old successes stale
- CG-011 (U): the in-memory CoinGecko fake implements the client interface with configurable data and failures
- CG-012 (U): newPools skips invalid items and keeps valid ones
- CG-013 (U): envelope mismatch still throws ExternalDataError
- CG-014 (U): pools keep the base token's https `image_url` from the included token metadata; a missing, null, non-https, unparsable or over-long value becomes null and never skips the pool — [03 §4.1](03-Contracts.md#s4_1)

## §4 Jupiter and Solana clients — B04
<a id="s4"></a>
- JUP-001 (U): `quote` builds the `/order` URL with mints, amount, `slippageBps` and an optional `taker`; adds `x-api-key` when set — [03 §4.2](03-Contracts.md#s4_2)
- JUP-002 (U): prefer `priceImpact` in percentage points, or multiply the legacy `priceImpactPct` ratio by 100. Accept explicit percent strings.
- JUP-003 (U): `transaction` is present only when a taker is given
- JUP-004 (U): `execute` posts `{signedTransaction, requestId}`, is never retried, and maps `Success` / `Failed`
- JUP-005 (U): an `execute` timeout throws `ExecuteTimeoutError` (distinct from `Failed`)
- JUP-006 (U): the quote preserves signed `priceImpactPct` and exposes `adverseImpactPct = max(0, -priceImpactPct)` for the risk cap. Cover both signs with live smoke fixtures.
- RPC-001 (U): `getMintInfo` parses decimals and authorities; null means revoked — [03 §4.3](03-Contracts.md#s4_3)
- RPC-002 (U): `signatureOf` returns the base58 first signature of a signed transaction (fixture made with a test keypair)
- RPC-003 (U): `feePayerOf` returns the transaction's fee payer
- RPC-004 (U): `getSignatureStatus` maps confirmed, finalized, error and not found
- RPC-005 (U): `getBalances` sums USDC token accounts and preserves exact raw amounts
- RPC-006 (U): the Memo builder uses the payer, a confirmed blockhash, and one UTF-8 Memo instruction
- RPC-007 (U): `sendMemo` confirms by polling HTTP RPC every 2 seconds, throws on transaction failure, and throws a typed timeout carrying the signature on blockhash expiry or after 60 seconds

## §5 Discovery — B05
<a id="s5"></a>
- DISC-001 (I): trending plus new pools upsert tokens and pools; `trending_rank` is set across pages and cleared for pools no longer trending — [05 §2.1](05-Lifecycle.md#s2_1)
- DISC-002 (I): excluded mints are not stored
- DISC-003 (I): tracked tokens (`last_seen_at` within `track_days`) are refreshed through `poolsMulti`; older ones aren't
- DISC-004 (I): `main_pool` is the highest-liquidity pool
- DISC-005 (I): mint info is read when unchecked or stale; a per-token RPC failure leaves the old values
- DISC-006 (I): a CoinGecko failure journals `JOB_FAILED`, records `source_health`, and keeps earlier data
- DISC-007 (I): `DISCOVERY_RUN` is journalled with counts
- DISC-008 (I): authority recheck covers tracked tokens only, including tokens at the tracking cutoff
- DISC-009 (I): no network calls inside the database transaction, and CoinGecko errors are marked as journaled after `JOB_FAILED` commits
- DISC-010 (I): RPC failures are recorded when every attempted mint read fails, any success marks RPC healthy, and `AUTHORITY_CHECK` records the final counts
- DISC-011 (I): with the default `new_pages` of 0, discovery makes no new-pools request and stores only trending tokens
- DISC-012 (I): discovery stores a token's image URL, and a later response without one keeps the stored URL — [02 §2](02-Data-Models.md)
- DISC-013 (I): a tracked-pool refresh fills a null token image, preserves an existing image and leaves a null image when the refresh has none. The refresh preserves the token's name, symbol and tracking timestamps.

## §6 Screen — B06
<a id="s6"></a>
- SCR-001 (U): each of the 10 reason codes fails alone with the matching input — [06 §1](06-Strategies-and-Risk.md#s1)
- SCR-002 (U): several failures return all reasons in table order
- SCR-003 (U): `PRICE_GAP` is skipped when `NO_PRICE`
- SCR-004 (U): boundary values (exactly at a minimum) pass
- SCR-005 (I): a screen run stores results for every tracked token and journals `SCREEN_RUN`
- SCR-006 (I): no network call inside the screen transaction

## §7 Regime and candles — B07
<a id="s7"></a>
- REG-001 (U): `RISK_ON` only when SOL is above its 3-day average, breadth count ≥ min, and breadth > min pct — [06 §2](06-Strategies-and-Risk.md#s2)
- REG-002 (U): breadth exactly 50% is `RISK_OFF`; a count below the minimum is `RISK_OFF`
- REG-003 (I): a snapshot is saved every run; `REGIME_CHANGED` is journalled and broadcast only on a change
- REG-004 (I): no screen run yet gives `RISK_OFF` with a count of 0
- CAN-001 (I): candles are fetched when missing or stale, upserted, and the partial current day is dropped
- CAN-002 (I): fresh candles aren't refetched
- CAN-003 (I): a pool fetched within 6 h is not refetched even if yesterday's candle is missing

## §8 Books — B08
<a id="s8"></a>
- BOOK-001 (U): `avgDailyRangePct`, `changePct` and `avgVolume` return correct values and null when data is short
- BOOK-002 (U): Calm Rise returns `[]` in `RISK_OFF`; keeps the calmest third (ceil); requires price > 3-day mean; ranks calmest first — [06 §3.1](06-Strategies-and-Risk.md#s3_1)
- BOOK-003 (U): Steady Climber keeps only tokens up over 1 day and 7 days with volume above average; ranks by 7-day change — [06 §3.2](06-Strategies-and-Risk.md#s3_2)
- BOOK-004 (U): Trending Control ignores the regime and returns the top N by rank — [06 §3.3](06-Strategies-and-Risk.md#s3_3)
- BOOK-005 (U): candidates carry the stop and trail params from the book params
- BOOK-006 (I): a book run is idempotent per slot (second call does nothing) — [05 §2.4](05-Lifecycle.md#s2_4)
- BOOK-007 (I): the runner stops at free slots and writes `book_runs` counts and `BOOK_RUN`
- BOOK-008 (U): slot calculation for `book_interval_hours` 4 and 1, offset 5 minutes, across midnight UTC
- BOOK-009 (I): a candle fetch error for one token skips that token and the slot completes for all books
- BOOK-010 (I): an error inside one book still writes `BOOK_RUN` with its counts and the next book runs
- BOOK-011 (I): `BOOK_RUN` records the regime state and snapshot time the recipes used; with no snapshot it records `RISK_OFF` and a null time

## §9 Risk — B09
<a id="s9"></a>
- RISK-001 (U): sizing gives $625 for paper at 8% and $25 for live at 8%; rounds down to cents — [06 §4.1](06-Strategies-and-Risk.md#s4_1)
- RISK-002 (U): paper below the minimum is `TOO_SMALL`; live is raised to the minimum
- RISK-003 (U): a pot cap below the minimum is `POT_FULL`; otherwise the size is capped
- RISK-004 (U): checks run in the exact order; the first failure is the code returned — [06 §4.2](06-Strategies-and-Risk.md#s4_2)
- RISK-005 (U): `STALE_DATA` names CoinGecko when its latest success is missing, null, or older than `stale_after_sec`; the exact cutoff passes
- RISK-006 (I): `LOSS_BRAKE` uses realized PnL of positions closed today (UTC) in that book and mode (and wallet for alert)
- RISK-007 (U): `IMPACT_TOO_HIGH` above the cap; exactly at the cap passes
- RISK-008 (I): every reject journals `RISK_REJECT` with the code; `NO_SLOT` and `LOSS_BRAKE` end the run
- RISK-009 (U): Jupiter and RPC staleness alone never block an entry
- RISK-010 (U/I): a stale screen run or regime snapshot blocks with `STALE_DATA` naming it
- RISK-011 (I): `LOSS_BRAKE_TRIPPED` is journaled once per book/mode/wallet per UTC day

## §10 Paper execution and positions — B10
<a id="s10"></a>
- PAPER-001 (U): buy maths gives qty, cost (with fee) and entry price; sell maths gives proceeds (minus fee), exit price and PnL — [06 §4.3](06-Strategies-and-Risk.md#s4_3)
- PAPER-002 (I): a paper entry inserts the position, the fill and `ENTRY_FILLED` in one transaction; a failure inserts nothing
- PAPER-003 (I): the unique index blocks a second open position in the same token, book, mode and wallet
- POS-001 (U): the high price only rises; the trail arms at the trigger and only moves up — [06 §5](06-Strategies-and-Risk.md#s5)
- POS-002 (U): exit priority is KILL (auto), then TRAIL, then STOP, then TIME
- POS-003 (U): `trail_trigger_pct=0` never arms
- POS-004 (I): a stop hit makes the position `closing`, then the paper sell closes it with the fill, PnL and `EXIT_FILLED`
- POS-005 (I): a sell-quote failure journals `EXIT_RETRY` and keeps `closing`; the next tick closes it
- POS-006 (I): a missing price keeps the last price; `TIME` still applies
- POS-007 (I): prices for all open mints come from one batched call per tick (≤ batch size)

## §11 Scorecard, API, WebSocket — B11
<a id="s11"></a>
- SCORE-001 (U): trades, wins, win rate, net, average, drawdown (peak − trough) and the equity curve from fixed positions — [06 §6.1](06-Strategies-and-Risk.md#s6)
- SCORE-002 (U): no trades gives zeros, not NaN
- API-001 (I): every §2.1 endpoint returns the exact `api.ts` shape (zod schema in the test) — [03 §2.1](03-Contracts.md#s2_1)
- API-002 (I): pagination defaults and the 200 cap; bad query parameters give 400 `BAD_REQUEST`
- API-003 (I): unknown id gives 404 `NOT_FOUND`; an internal error gives 500 with no stack trace
- API-004 (I): CORS allows only `WEB_ORIGIN`
- API-005 (I): `/api/proofs/:day/rows` returns rows whose recomputed hash equals the stored hash
- API-006 (U, I): `Health.status` is `degraded` only when CoinGecko is stale or a source's latest call failed; unused or idle Jupiter and RPC keep it `ok` — [05 §5](05-Lifecycle.md#s5)
- API-007 (I): screener rows, token details, positions and wallet signals carry the token's `image_url`, or null when none is stored — [03 §1](03-Contracts.md#s1)
- WS-001 (I): `public` subscribers get paper position and regime events; they don't get wallet events — [03 §3](03-Contracts.md#s3)
- WS-002 (I): ping every 25 s; bad JSON closes with 1003

## §12 Scheduler and main — B12
<a id="s12"></a>
- SCHED-001 (U): jobs don't overlap; an overlapping tick is skipped — [05 §1.3](05-Lifecycle.md#s1_3)
- SCHED-002 (U): a job error journals `JOB_FAILED` and the scheduler keeps running
- SCHED-003 (U): book slots fire at the right UTC times; a slot missed by less than 30 minutes runs once at startup
- SCHED-004 (U): books don't run before the first screen and regime finish
- MAIN-001 (I): startup order migrate, seed, API, scheduler; shutdown closes cleanly within 20 s
- E2E-001 (I): with fakes and a fake clock, a full day: discovery → screen → regime `RISK_ON` → Calm Rise opens a paper position → price drops → `STOP` → closed with PnL; the journal has the expected kinds in order and `/api/books` shows the scorecard

## §13 Daily proof — B13
<a id="s13"></a>
- PROOF-001 (U): `canonical()` sorts keys recursively and is stable — [06 §6.2](06-Strategies-and-Risk.md#s6)
- PROOF-002 (U): the hash of a known fixture equals a hard-coded expected hex; the empty day equals SHA-256 of ""
- PROOF-003 (U): memo text format exact
- PROOF-004 (I): only completed UTC days can be proved. The default is yesterday, posted days are skipped, and failed or pending proofs from the last three completed days are retried.
- PROOF-005 (I): save the signature before sending, preserve it on timeout, recover a confirmed signature without resending, and wait for finalized expiry before replacing it. Concurrent runners send once. Retry also proves days with no proof row within the window, starting at the first journal row's UTC day. An absent `PROOF_WALLET_SECRET` is a no-op with one log line.
- PROOF-006 (U): extract the Memo from recorded Solana transaction fixtures, including a transaction without a Memo. With fake API and RPC responses, require agreement between the journal, the API proof, and a successful chain transaction, and report unsigned proofs as `NOT POSTED`.

## §14 Auth and alert mode — B14
<a id="s14"></a>
- AUTH-001 (I): a nonce expires after 5 min, is consumed once under concurrent verification, and is bound to the signed wallet message. Malformed input gives 401 and new challenges clear expired ones — [03 §2.2](03-Contracts.md#s2_2)
- AUTH-002 (U): signature verification against the exact message (valid, wrong wallet, wrong message)
- AUTH-003 (I): sessions store only `sha256(token)`. Expired tokens give 401 and are cleaned up on session creation. CORS permits bearer authorization and unsubscribe from `WEB_ORIGIN`.
- AUTH-004 (I): wallet REST and WebSocket delivery isolate signals and positions. Another wallet gets 403 for signal actions. Public journal and proof rows exclude wallet activity.
- SIG-001 (U): only the transitions in [02 §3](02-Data-Models.md#s3) are allowed
- ALERT-001 (I): a book with `live_mode='alert'` creates one buy signal per subscribed wallet that passes checks 1–6 — [05 §3.1](05-Lifecycle.md#s3_1)
- ALERT-002 (I): prepare re-runs the checks, saves the request id and quote, and returns a base64 transaction
- ALERT-003 (I): submit commits the signature before `execute`. A different payer gives 403, an unrelated transaction is rejected, and a concurrent submit executes once.
- ALERT-004 (I): `Success` opens an alert position with the fill and tx signature; `Failed` sets the signal to `failed`
- ALERT-005 (I): ambiguous execute errors leave the signal `submitted` with HTTP 202. Reconciliation uses saved quote amounts on confirmation, fails on an on-chain error or a still-missing signature after blockhash expiry, and isolates RPC failures.
- ALERT-006 (I): expiry and skip work; a closing alert position gets a fresh sell signal next tick
- ALERT-007 (I): no duplicate live signal per (wallet, book, token, side)
- ALERT-008 (U, I): prepare names the output asset (`out_mint`, `out_symbol`, `out_decimals`) and gives `out_ui_amount` exactly: the token for a buy, USDC for a sell. Zero decimals, amounts past 2^53 and sub-unit amounts keep every digit; unknown decimals refuse to prepare. An older response without these fields still parses, as `null`
- ALERT-009 (I): a prepared signal can be skipped and its submit then gets 409 without executing; a skip racing a submit lets exactly one win; an expired prepared signal can't be skipped

## §15 Auto mode and kill switch — B15
<a id="s15"></a>
- AUTO-001 (U): every auto path is a no-op unless the flag and the key are both set — [05 §4](05-Lifecycle.md#s4)
- AUTO-002 (I): an insufficient SOL or USDC balance rejects with `INSUFFICIENT_BALANCE`
- AUTO-003 (I): an entry signs with the burner, commits the submitted signal before execute, and opens a position on success. A failed balance read leaves other book runs eligible.
- AUTO-004 (I): an exit sells the full `qty_raw` when the balance covers it. A submitted sell blocks duplicate orders and can settle through reconciliation.
- KILL-001 (I): the switch blocks paper, alert and auto entries, including in-flight quotes and prepared alert buys. It marks open auto positions and late auto buy fills `KILL`/`closing`, keeps exits running and journals both toggles.
- KILL-002 (I): both admin routes require the configured bearer token. Book changes validate fields and journal the update.
- AUTO-005 (I): auto entry and exit events appear in the public journal, proof rows and daily proof hash. Alert activity stays private.
- AUTO-006 (I): a missing signature with a valid blockhash stays submitted. A signature found on the second lookup after blockhash expiry still settles.
- AUTO-007 (I): an auto exit caps quantity at the RPC balance. Zero balance closes with `EXIT_FAILED`, and a failed balance read leaves the rest of the tick running.

## §16 Telegram — B16
<a id="s16"></a>
- TG-001 (U): each template renders exactly as in [03 §4.4](03-Contracts.md#s4_4), including plain-decimal prices, signed gains and losses, elapsed holding time, and escaped text and link attributes
- TG-002 (U): the limiter allows 20/min, queues the rest, caps the queue at 200 and drops the oldest
- TG-003 (U): a send failure never throws to the caller
- TG-004 (U): disabled (no token) means a no-op notifier
- TG-005 (U): failed transport logging redacts the bot URL and plain or URL-encoded token
- TG-006 (U): public delivery excludes alert signals, fills, exits and brakes, and omits wallet addresses
- TG-007 (U): HTTP 429 waits for `parameters.retry_after` before retrying or sending any later message
- TG-008 (U): shutdown immediately aborts an in-flight send and discards queued messages even if the transport never settles
- TG-009 (I): paper and auto fills (including reconciliation), brakes, kill toggles and proofs reach the fake Telegram transport after commit, and a stuck send leaves trading free to finish
- TG-010 (I): each committed kill-switch change sends one notice, including concurrent requests for the same value. Unchanged requests still journal and send no notice.

## §17 Frontend integration — B19 (Rahul's Next.js app; `node --test`, as the repo already uses)
<a id="s17"></a>
- INT-001 (U): `src/lib/lab/api.ts` maps every backend response (validated with the `backend/src/contract` schemas) into the existing frontend types `Book`, `Position`, `ScreenToken` without changing those types — [03 §1](03-Contracts.md#s1)
- INT-002 (U): exit reasons map STOP → "Stop hit", TRAIL → "Trailing stop", TIME → "Time limit", KILL → "Kill switch", MANUAL → "Manual"
- INT-003 (U): screen reason codes map to the labels the screener already shows ("Low liquidity", "Mint authority active", "Freeze authority active", "Pool too young", "Low volume", "Price gap over 2%", …)
- INT-004 (U): with `NEXT_PUBLIC_LAB_API_URL` unset, the app uses the existing fixtures and labels them as sample data; with it set, live data, and a failed request shows an error state, never fixtures silently
- INT-005 (U): no CoinGecko key or backend secret is read by client code; only `NEXT_PUBLIC_LAB_API_URL` and `NEXT_PUBLIC_LAB_WS_URL`
- INT-006: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass at the repo root
- INT-007 (U): the mappers pass a token's https `image_url` to the dashboard's token mark as an optional `image` on `Position` and `ScreenToken`, and drop any other value
- INT-008 (U): the Trade review formats a prepared quote with string math in the output asset's units (raw `208333333333` BONK at 5 decimals is 2,083,333.33333 BONK; raw `25000000` on a sell is 25 USDC), and shows no amount and no signing when the units are missing, the payout asset doesn't match the trade, or the stated amount disagrees with the raw amount
- INT-009 (U): a live book keeps its `live_mode`, `enabled`, `last_run_at` and `next_run_at` as optional `liveMode`, `enabled`, `lastRunAt` and `nextRunAt`; sample books leave them out, and INT-001's fixture match ignores them

### §17.1 Return visits and Follow — frontend, judge review round 1
- WATCH-001 (U): a strategy watched on this device is stored per data mode (`lab:watch:v1:sample` and `…:live`), so a sample event can never mark live activity as seen. A malformed, older-version or unknown-book watch reads as none
- WATCH-002 (U): compared with the saved snapshot, the return card reports new stops, newly recorded exits, changed over-budget and within-budget counts (whole book) and the new or changed cases on the newest page only
- WATCH-003 (U): a completed run with no stop change is a quiet run; with no new run there is no change; sample data invents no runs
- WATCH-004 (U): a strategy states whether following it can deliver wallet signals (sample, paused, alert, auto, paper only, unknown) before any wallet step
- UX-002 (U): the screener verdict comes from the backend's `passed`; policy exclusions and unknown checks are never shown as passes; `NO_POOL` and `NO_PRICE` don't show a price comparison that never ran; tokens are keyed by mint, so two assets sharing a ticker stay apart
- UX-003 (U): a proof says separately whether the journal hash matches and whether the Memo is posted (pending, posted or failed), and claims no chain check the browser didn't run
- UX-004 (U): a position shows its own stored stop and time limit, not one recomputed from the book's current settings, and the copy says "planned loss at the fixed stop"
- UX-005 (U): the closed mobile drawer is inert, Tab stays inside the open drawer, Escape closes it and returns focus to the menu button, and the compact Guide button has an accessible name
- UX-006 (U): the overview cost bridge's displayed parts add up to the displayed net result
- PRACTICE-001 (U): the no-wallet practice signal and quote have the live contract's shapes, expire like a real signal, and show the output in the token's own units (`2,083,333.33333 DEMO` from raw `208333333333` at 5 decimals) with what the wallet would ask to approve
- PRACTICE-002 (U): the practice makes no wallet, prepare, submit or skip call, and the Trade page offers it where there is no wallet or no backend

## §18 Deploy and handoff — B17, B18
<a id="s18"></a>
- DEP-001 (I): the production Docker image starts with throwaway PostgreSQL 16, returns HTTP 200 from `/api/health`, and records every SQL migration in `schema_migrations`. Run with `DOCKER_IMAGE_TEST=1 npm --prefix backend run gates`.
- DEP-002 (U): the frontend bundle has no `COINGECKO`, `JUPITER_API_KEY`, `SECRET` or `RPC_URL` strings (script check)
- HAND-001: secret scan clean; README covers judges' steps; all gates green

## B21 moving an alert position's exits

<a id="user-exits-tests"></a>

- EXITS-B1 (I): only the signed-in wallet's own open alert position moves. No session gives 401, an unknown position 404, another wallet's or a paper position 403, a closing or closed one 409 `POSITION_NOT_OPEN`. The response and `GET /api/me/positions` carry the new values.
- EXITS-B2 (U, I): each bound at its edge and one step past it: the stop floor, the gap under the price now, the gap under an unarmed trail start, the lowest and highest trail start, whole steps, a stale price (503) and a trail start on a position without a trail. A refused move changes nothing and journals nothing.
- EXITS-B3 (I): the move journals `EXITS_MOVED` with the old and new values, wallet-scoped, in the same transaction; the public journal leaves it out.
- EXITS-B4 (I): the next position check uses the moved stop and trail start.
- EXITS-B5 (U, I): an armed trail refuses a new trail start, and its stop still moves.

## B20 fixed-stop scorecard

<a id="stop-scorecard-tests"></a>

- **STOPCARD-001, delivered.** Validate the empty, mixed and matching detail fixtures. Reconcile both directions of overrun, differing fee assumptions, the cross-midnight event links and time to fill. Reject a fabricated fill on an unresolved case. Exercise the SQL inventory with empty, incomplete and closing cases and excluded private events.
- **STOPCARD-002, backend grader, delivered.** Use raw amounts and entry-time modeled fees. Test sub-cent overrun, exact equality, fees changing between entry and exit, six-decimal USDC output, negative overrun, zero cost, missing decimals, duplicate fills, unequal token input, inconsistent proceeds and inverted timestamps. In `test/unit/stop-scorecard.test.ts`.
- **STOPCARD-003, backend read, delivered.** Cover all three books, known empty book, unknown book, invalid and out-of-range pagination, stable ordering, worst case outside the page and a coherent snapshot under concurrent close. Keep unresolved and incomplete in totals. Exclude non-STOP, wallet and auto records. Include a retry without a status change. In `test/integration/stop-scorecard.test.ts`, which also grades a stop recorded by the paper engine.
- **STOPCARD-004, public evidence, delivered.** Test a private event attached to a public paper ID and an old alert event with missing wallet marker. Both scorecard and public position detail must enforce public visibility. Test absent and cross-day proof coverage and identify events by sequence. In `test/integration/stop-scorecard.test.ts`.
- **STOPCARD-005, frontend.** Verify the sample arithmetic and counts, live empty, still closing, incomplete, loading, initial error and stale-refresh states. Verify out-of-page worst-case navigation, switching books during a request, cross-midnight evidence dates, a sub-cent overrun, and correct Follow behavior with the existing wallet flow. A failed live request must remain visible.
- **STOPCARD-006, frontend.** A shared link `/books/:id?case=<position_id>#stops` opens that stop case: from the loaded page, as the worst case, or by reading older pages. A link to a case the book doesn't have says so. Opening and closing a case keeps the URL in step, and the anchor lands below the sticky header.
