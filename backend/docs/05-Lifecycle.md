# Lifecycle — startup, jobs, flows

## §1 Process and scheduler
<a id="s1"></a>

### §1.1 Startup (`main.ts`, B12)
<a id="s1_1"></a>

1. Parse env ([04 §1](04-Config.md#s1)). On error, exit 1 with the variable name.
2. Connect to Postgres, run migrations, and seed (`ON CONFLICT DO NOTHING`).
3. Build the clients (CoinGecko, Jupiter, RPC, Telegram or a no-op), the repositories and the modules, all injected.
4. Start the API (REST + WS) on `PORT`.
5. Start the scheduler. It runs `discovery` once right away, then `regime`, then normal timing. Books never run before the first screen and regime have finished.
6. Log `{"msg":"ready"}` with the version and mode flags (`auto_mode_enabled`, `proof_enabled`, `telegram_enabled`). Never log secrets.

### §1.2 Shutdown
<a id="s1_2"></a>

On SIGTERM or SIGINT: stop scheduling new job runs, wait up to 20 s for running jobs, close WS clients (code 1001), close the HTTP server, end the DB pool, exit 0.

### §1.3 Scheduler rules (`scheduler/scheduler.ts`)
<a id="s1_3"></a>

| Job | Timing | Module |
|---|---|---|
| `discovery` (then `screen`) | every `discovery_interval_sec` | §2.1–2.2 |
| `regime` | every `regime_interval_sec` | §2.3 |
| `books` | slots at `HH:{offset}` UTC where `HH % book_interval_hours == 0` | §2.4 |
| `positions` | every `positions_interval_sec` | §2.6 |
| `signal-expiry` | every `signal_expiry_interval_sec` | §3.4 |
| `reconcile` | every 15 s while any signal is `submitted` | §3.3 |
| `proof` | daily at `proof_time_utc` for the previous UTC day | §2.7 |
| `proof-retry` | at startup and every hour for missing, pending, or failed proofs | §2.7 |

Rules:

- **One run at a time per job.** If a run is still going when the next is due, skip the new one and log at debug level.
- **Errors never crash the process.** Catch them, journal `JOB_FAILED { job, error: message }`, and continue.
- **Book slots are idempotent.** `book_runs (book_id, slot)` is unique. After a restart, a slot that already ran is skipped. A slot missed by less than 30 minutes is run once on startup; older missed slots are skipped.
- **Testability:** the scheduler uses the injected clock. `runDue(now)` is exported so tests step time with `FakeClock`.

## §2 Jobs
<a id="s2"></a>

### §2.1 Discovery (B05)
<a id="s2_1"></a>

1. **Fetch market data.** Read the current main pools for tokens with `last_seen_at ≥ now − track_days`. Fetch `trending_pages` pages of trending pools and `new_pages` pages of new pools (0 by default, see [04](04-Config.md)), preserving 1-based trending ranks across pages. Keep Solana pools whose base mint is outside `excluded_mints`. Fetch the tracked main pools with `poolsMulti` in batches of 30. All fetches run outside a database transaction. If CoinGecko fails, abort before the market writes, record `source_health.coingecko` and `JOB_FAILED` together, then rethrow with `journaled = true` once that transaction commits.
2. **Commit market data.** In one short transaction under the discovery advisory lock, upsert observed tokens and pools, set `last_seen_at` for observed tokens, and clear departed trending ranks. Apply the fetched liquidity, volume, price, change, and `updated_at` to tracked pools. Select the highest-liquidity main pool for each token, mark `coingecko` healthy, and append `DISCOVERY_RUN`. Its authority counts are zero because the authority phase starts after commit.
3. **Check mint authorities.** After the market commit, select tokens within the same tracking cutoff whose `authority_checked_at` is null or older than `screen_authority_recheck_hours`. Call `getMintInfo` outside a transaction and save each successful result in its own write. A failed read preserves the stored decimals and authorities. Mark `rpc` healthy if any read succeeded, or report the last RPC error if every attempted read failed. Keep RPC health as recorded if no read was due. Append `AUTHORITY_CHECK` with the final successful and failed read counts, committing the health update with it.

### §2.2 Screen (B06)
<a id="s2_2"></a>

Runs right after a successful discovery.

1. Read all tracked tokens and their main pools outside a transaction.
2. Fetch aggregated prices for those mints (`tokenPrices`, batched). A price-fetch failure aborts the screen job before any writes.
3. Apply [06 §1](06-Strategies-and-Risk.md#s1) to each tracked token.
4. In one short transaction, create the `screen_runs` row, insert all `screen_results`, and append `SCREEN_RUN`.

### §2.3 Regime (B07)
<a id="s2_3"></a>

1. Fetch `solMarketChart3d`.
2. Take the latest screen run's passed tokens.
3. Apply [06 §2](06-Strategies-and-Risk.md#s2), insert the snapshot, and journal `REGIME_CHANGED` if the state changed. Broadcast `regime.changed` on a change.

If there is no screen run yet, the regime is `RISK_OFF` with a breadth count of 0.

### §2.4 Book run (B08 + B09 + B10)
<a id="s2_4"></a>

For each enabled book, in id order:

1. Insert `book_runs(book_id, slot)`. On a conflict, skip this book and continue to the next enabled book.
2. **Load candles.** For each passed token's main pool, load day candles (`limit = 30`) from the `candles` table. Use the cache if it contains yesterday's UTC candle or its newest day candle was fetched less than six hours ago. Otherwise fetch from CoinGecko and upsert only complete candles. Skip failed candle loads and report one CoinGecko source error for the slot if any failed. Skip all candle loading for `trending-control`.
3. Build the `RecipeInput` and run the recipe ([06 §3](06-Strategies-and-Risk.md#s3)).
4. Go through the candidates in order, for each target, until the book is out of slots or the list ends:
   - **Paper** (always): run the entry checks ([06 §4.2](06-Strategies-and-Risk.md#s4_2)) with paper risk, then a paper fill (§2.5).
   - **Alert** (if `live_mode='alert'`): for each wallet subscribed to the book, run the checks with live risk scoped to that wallet (steps 1–6 only; the quote happens at prepare). If they pass, create a buy signal (§3.1).
   - **Auto** (if `live_mode='auto'` and `AUTO_MODE_ENABLED`): run the checks with live risk, then an auto fill (§4).
5. Update `book_runs` counts and journal `BOOK_RUN` in the same transaction, including the regime state and snapshot time the recipes used. If the recipe or entry processing threw, record the counts so far and the sanitized error, then continue to the next enabled book.

### §2.5 Paper fill (B10)
<a id="s2_5"></a>

1. Quote USDC → token at the notional (already done in check 7, so reuse that quote).
2. Apply the buy maths ([06 §4.3](06-Strategies-and-Risk.md#s4_3)).
3. In one transaction: insert the position (`mode='paper'`, `status='open'`, with the stop and trail params copied from the candidate), insert the fill (`tx_signature` null), and journal `ENTRY_FILLED`.
4. Broadcast `position.opened` and notify Telegram.

### §2.6 Position manager (B10)
<a id="s2_6"></a>

1. Load all `open` and `closing` positions. Fetch prices for their mints in one batched `tokenPrices` call.
2. For `open` positions, apply [06 §5](06-Strategies-and-Risk.md#s5). Save the price, high and trail updates. Broadcast `position.updated` only when the price moved by ≥ 0.1% or the trail or status changed.
3. For `closing` positions, by mode:
   - **Paper:** quote token → USDC for `qty_raw`. Apply the sell maths. In one transaction: close the position, insert the fill, and journal `EXIT_FILLED`. Broadcast `position.closed` and notify. On a quote failure, journal `EXIT_RETRY`.
   - **Auto:** §4.2.
   - **Alert:** if there is no live sell signal for this position, create one (§3.1).

### §2.7 Daily proof (B13)
<a id="s2_7"></a>

1. Prove only completed UTC days. The daily run at `proof_time_utc` and `proof:now` without a date pick yesterday from the injected clock. The job, retry, and manual command refuse a day if its next midnight UTC is after that clock's current time.
2. If `PROOF_WALLET_SECRET` is absent, log `proof disabled` once per job instance and stop. Parse it once from the environment and keep its bytes out of errors, logs, the journal, and API responses. If D is already `posted`, stop.
3. For a day without a signed attempt, compute the hash of public journal rows ([06 §6.2](06-Strategies-and-Risk.md#s6)) and commit the pending row. Build and sign the Memo outside any database transaction. Commit the signed transaction's signature and final valid block height before sending. A conditional update lets only one runner send each attempt.
4. Send and confirm outside any database transaction. If the RPC operation fails or times out, mark the attempt `failed` and retain any saved signature. Check any saved signature with `getSignatureStatus`. If it is confirmed or finalized, record it as posted. Replace an unconfirmed attempt only when the finalized block height exceeds its saved lifetime and a fresh signature check still finds no confirmation.
5. At startup and every hour, retry each completed UTC day in `[today − 3, today)` that has no posted proof, including days with no `daily_proofs` row after downtime. Start at the UTC day of the earliest public journal timestamp or later. An empty journal gives the retry no eligible days. An explicit `proof:now` date can be any completed UTC day.
6. In one short transaction, mark the confirmed signature `posted` and append `PROOF_POSTED`. Broadcast and notify after commit. Public proof rows link to Solscan once posted.

## §3 Alert mode (B14)
<a id="s3"></a>

### §3.1 Signal creation
<a id="s3_1"></a>

- **Buy signal:** `notional_usd` from live sizing, `reason` = recipe id, `expires_at = now + signal_ttl_min`.
- **Sell signal:** `position_id` set, `reason` = exit reason.

Both journal `SIGNAL_CREATED` in the insert transaction and broadcast `signal.created` to that wallet after commit. B16 attaches Telegram delivery to the post-commit notification hook. A wallet has at most one live (`pending`, `prepared` or `submitted`) signal per (book, token, side).

### §3.2 Prepare and submit
<a id="s3_2"></a>

**Prepare** (`POST /api/signals/:id/prepare`, by the signal's wallet only):

1. The signal must be `pending` or `prepared` and not expired.
2. For a buy, re-run entry checks 1–8 with live risk for that wallet. For a sell, skip the checks.
3. Call `quote(…, taker = wallet)`. A buy uses `notional_usd` in USDC; a sell uses the position's `qty_raw`.
4. Request and validate the quote outside a database transaction. Cap only adverse buy impact with `max(0, −priceImpact)`. Save `request_id`, `quote_in_raw`, `quote_out_raw`, `quote_impact_pct`, and a hash of the prepared transaction message in one short transaction. Set the status to `prepared` and return `PreparedSignal`.

**Submit** (`POST /api/signals/:id/submit`):

1. The signal must be unexpired and `prepared`, and its `request_id` must match.
2. Check that the transaction's fee payer is the signal's wallet and return 403 for a different payer. Match the prepared message hash and verify the fee payer's signature. Use that signature as the transaction ID.
3. Save `tx_signature = sig` and set the status to `submitted`. Commit this **before** calling Jupiter.
4. Call `execute`.
   - `Success`: apply the fill maths with the result amounts and open or close the position (`mode='alert'`, `wallet` set) with a fill carrying `tx_signature`. Set the signal to `filled`, journal, broadcast and notify.
   - `Failed`: set the signal to `failed` (journal `SIGNAL_FAILED`). A sell's position stays `closing`, so a new sell signal is issued.
   - **Timeout, network error, HTTP error, unparseable response or incomplete success data:** leave it `submitted` and return 202 `{ signal }`. The swap may have landed; reconcile decides from the signature.

### §3.3 Reconcile
<a id="s3_3"></a>

For each `submitted` signal, call `getSignatureStatus(tx_signature)`:

- `confirmed` or `finalized` with no error: treat it as `Success`, using `quote_in_raw`, `quote_out_raw` and `quote_impact_pct` saved on the signal at prepare.
- An error: `failed`.
- Not found after 90 s from `updated_at`: `failed` with `reject_reason='NOT_LANDED'`.
- A processed status or an RPC failure leaves the signal submitted for another poll. The local reconciler waits for in-flight execute requests to finish before applying the fallback amounts. Each signal settles at most once.

### §3.4 Expiry and skip
<a id="s3_4"></a>

- `pending` or `prepared` signals past `expires_at` become `expired` (journal it and broadcast `signal.updated`).
- Skip sets an unexpired pending signal to `skipped`.
- For a sell, the position stays `closing`, and §2.6 issues a fresh sell signal on the next tick.

## §4 Auto mode (B15)
<a id="s4"></a>

Auto mode is only active when `AUTO_MODE_ENABLED=true` and `AUTO_WALLET_SECRET` is set. Otherwise every auto path is a no-op, logged once.

### §4.1 Entry
<a id="s4_1"></a>

1. Run the entry checks with live risk (book-scoped, `wallet = burner address`).
2. Check balances: SOL ≥ `auto_min_sol_lamports` and USDC ≥ notional. Otherwise reject with `INSUFFICIENT_BALANCE`.
3. `quote(…, taker = burner)`, sign the transaction with the burner signer, `sig = signatureOf`. Persist a `submitted` signal row (side `buy`, wallet = burner) for crash safety, then call `execute`.
4. Apply the same outcomes and reconcile rules as §3.2–3.3. The position has `mode='auto'`.

### §4.2 Exit
<a id="s4_2"></a>

A `closing` auto position sells `qty_raw` with the same quote, sign and execute flow. If a submitted sell signal already exists for the position, don't create another one; reconcile handles it.

### §4.3 Kill switch
<a id="s4_3"></a>

`POST /api/admin/kill-switch {on:true}`:

1. Set the setting and journal `KILL_SWITCH`.
2. Every open auto position gets `exit_reason='KILL'` and is set to `closing` immediately.
3. The position manager sells them on its next tick.

New entries in every mode are blocked by check 1.

## §5 Source health
<a id="s5"></a>

- Every client call reports success or failure to `data/health.ts`, which upserts `source_health`.
- `stale` = `last_ok_at` is null or older than `stale_after_sec`.
- `Health.status` = `degraded` when CoinGecko is stale, or when any source's latest call failed (`last_error_at` is newer than `last_ok_at`, or there is an error and no success). Otherwise `ok`. Jupiter and RPC are called on demand, so being unused or idle is normal and keeps the status `ok`; their per-source `stale` flag is still reported.
- Source health feeds `/api/health` and the dashboard. Entry gating checks the last CoinGecko success, latest screen run, and latest regime snapshot under [06 §4.2](06-Strategies-and-Risk.md#s4_2).
- Entry quotes check Jupiter liveness, and the screen checks RPC authority data per token via `authority_checked_at`.
- Broadcast `health.changed` when `status` or any source's `stale` value flips. While public WebSocket clients are subscribed, the server samples persisted health once a second so that expiring freshness can trigger an event.
