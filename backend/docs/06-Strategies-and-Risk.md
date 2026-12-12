# Strategies and Risk — exact rules

Everything here is a pure function of its inputs (no I/O), so it is unit-tested with plain objects. All numbers are `Decimal`. "Now" is the job's `clock.now()`.

## §1 Screen (B06)
<a id="s1"></a>

Input: a token, its main pool (highest `liquidity_usd` among its pools), the CoinGecko aggregated price (`tokenPrices`) and settings. Output: `{ passed: boolean, reasons: ReasonCode[] }`.

Every check runs, and all reasons are collected, not just the first. The order of `reasons` is the order below.

| # | Reason code | Fails when |
|---|---|---|
| 1 | `EXCLUDED` | the mint is in `excluded_mints` |
| 2 | `NO_POOL` | the token has no pool |
| 3 | `LOW_LIQUIDITY` | `liquidity_usd < screen_min_liquidity_usd` |
| 4 | `LOW_VOLUME` | `volume_24h_usd < screen_min_volume_24h_usd` |
| 5 | `TOO_NEW` | `(now − pool_created_at) < screen_min_pool_age_days` days |
| 6 | `AUTHORITY_UNKNOWN` | `authority_checked_at` is null |
| 7 | `MINT_AUTHORITY` | `mint_authority` is not null |
| 8 | `FREEZE_AUTHORITY` | `freeze_authority` is not null |
| 9 | `NO_PRICE` | the CoinGecko aggregated price is null or ≤ 0 |
| 10 | `PRICE_GAP` | `abs(cg_price − pool.price_usd) / pool.price_usd × 100 > screen_max_price_gap_pct` (skipped if `NO_PRICE`) |

`passed = reasons.length === 0`.

## §2 Regime (B07)
<a id="s2"></a>

Inputs:

- `sol_prices`: the `solMarketChart3d` prices.
- `screened`: the latest screen run's passed tokens, with their main pool's `price_change_24h_pct`.

Steps:

1. `sol_price` = the last price in the series. `sol_3d_avg` = the mean of all prices in the series.
2. `breadth_count` = the number of passed tokens with a non-null `price_change_24h_pct`. `breadth_up_pct` = 100 × (the number of those with a change > 0) ÷ `breadth_count`, or 0 when the count is 0.
3. `state` = `RISK_ON` if `sol_price > sol_3d_avg` **and** `breadth_count ≥ regime_breadth_min_count` **and** `breadth_up_pct > regime_breadth_min_pct`. Otherwise `RISK_OFF`.

A snapshot is saved every run. `REGIME_CHANGED` is journalled only when the state differs from the previous snapshot.

## §3 Recipes (B08)
<a id="s3"></a>

A recipe is `(input: RecipeInput) => Candidate[]`. Candidates are sorted best first. The runner takes them in order until the book's free slots are used ([05 §2.4](05-Lifecycle.md#s2_4)).

`RecipeInput` contains:

- the passed tokens, each with its main pool, its day candles (oldest first, complete days only; today's partial candle is dropped), `price_usd` and `trending_rank`
- the regime state
- the book params

A candidate is `{ token_mint, pool, stop_pct, trail_trigger_pct, trail_pct, max_hold_hours, rank_value }`.

Shared helpers (unit-tested on their own):

- `avgDailyRangePct(candles, n)` = mean over the last `n` candles of `(high − low) / close × 100`. Returns null if there are fewer than `n` candles.
- `changePct(candles, n)` = `(last.close − candles[len−1−n].close) / candles[len−1−n].close × 100`. Returns null if there aren't enough candles.
- `avgVolume(candles, n)` = the mean `volume_usd` of the last `n` candles. Returns null if there are fewer than `n` candles.

### §3.1 Calm Rise — `calm-rise`
<a id="s3_1"></a>

Params: `{ stop_pct: 8, trail_trigger_pct: 15, trail_pct: 12, max_hold_hours: 168, calm_days: 14, avg_days: 3, calm_fraction: 0.3333 }`.

1. If regime ≠ `RISK_ON`, return `[]`.
2. Keep tokens with at least `calm_days` complete day candles.
3. For each, `range = avgDailyRangePct(candles, calm_days)`.
4. Sort by `range` ascending. Keep the first `ceil(count × calm_fraction)`: the calmest third.
5. Of those, keep tokens where `price_usd > mean(close of the last avg_days candles)`.
6. Rank by `range` ascending (calmest first). `rank_value = range`.

### §3.2 Steady Climber — `steady-climber`
<a id="s3_2"></a>

Params: `{ stop_pct: 10, trail_trigger_pct: 20, trail_pct: 15, max_hold_hours: 72, lookback_days: 7 }`.

1. If regime ≠ `RISK_ON`, return `[]`.
2. Keep tokens with at least `lookback_days + 1` complete day candles.
3. Keep tokens where `price_change_24h_pct > 0` **and** `changePct(candles, lookback_days) > 0` **and** `pool.volume_24h_usd > avgVolume(candles, lookback_days)`.
4. Rank by `changePct(candles, lookback_days)` descending. `rank_value` = that change.

### §3.3 Trending Control — `trending-control`
<a id="s3_3"></a>

Params: `{ stop_pct: 10, trail_trigger_pct: 0, trail_pct: 0, max_hold_hours: 72, top_n: 5 }`. A `trail_trigger_pct` of 0 means no trailing stop.

1. No regime filter.
2. Keep passed tokens with a non-null `trending_rank`.
3. Sort by `trending_rank` ascending and take the first `top_n`. `rank_value = trending_rank`.

Book descriptions (shown in the UI, stored in code next to each recipe):

- **Calm Rise**: "In a rising market, buys the calmest third of safe tokens trading above their 3-day average, with an 8% stop, a 12% trailing stop after a 15% gain, and a 7-day hold limit."
- **Steady Climber**: "In a rising market, buys safe tokens up over 1 and 7 days with rising volume, with a 10% stop, a 15% trailing stop after a 20% gain, and a 3-day hold limit."
- **Trending Control**: "Buys the top 5 trending safe tokens with no market filter, using a 10% stop and a 3-day hold limit."

## §4 Risk (B09)
<a id="s4"></a>

### §4.1 Sizing
<a id="s4_1"></a>

`notional_usd = risk_per_trade_usd ÷ (stop_pct ÷ 100)`, rounded down to cents.

- Paper: skip with `TOO_SMALL` if `notional < min_notional_usd`.
- Live: raise to `min_notional_usd` if smaller.

Then cap it at `pot_usd − open_cost_usd` (the sum of `entry_cost_usd` over the book's open and closing positions). If the cap brings it below `min_notional_usd`, reject with `POT_FULL`.

Example: paper, $50 risk, 8% stop → $625. Live, $2 risk, 8% stop → $25.

### §4.2 Entry checks (in this exact order; the first failure is the reject code)
<a id="s4_2"></a>

| # | Code | Rejects when |
|---|---|---|
| 1 | `KILL_SWITCH` | the `kill_switch` setting is true |
| 2 | `STALE_DATA` | CoinGecko `last_ok_at` or the latest screen run's `run_at` is older than `stale_after_sec`, the latest regime snapshot's `at` is older than `2 × regime_interval_sec`, or any of these inputs is missing. The detail names each stale or missing input. |
| 3 | `LOSS_BRAKE` | the book's realized PnL today (UTC, positions closed today in this mode) ≤ −`daily_loss_limit_usd` |
| 4 | `NO_SLOT` | the open + closing count ≥ `max_open` |
| 5 | `ALREADY_HOLDING` | the book (and wallet, for alert) already has a non-closed position in this token |
| 6 | `POT_FULL` / `TOO_SMALL` | from sizing (§4.1) |
| 7 | `QUOTE_FAILED` | the Jupiter quote errors or parses badly |
| 8 | `IMPACT_TOO_HIGH` | the quote's `adverseImpactPct` > `impact_cap_pct` |

`adverseImpactPct` is `max(0, −priceImpactPct)`. `fills.price_impact_pct` stores the signed `priceImpactPct` in percentage points.

The book runner checks the screen run and regime snapshot it loaded for the slot. Check 7 verifies Jupiter liveness through the quote. RPC authority data is checked per token through `authority_checked_at` in the screen (`AUTHORITY_UNKNOWN`, §1).

Each reject writes `RISK_REJECT` with `{ token_mint, code, detail }`. `NO_SLOT` and `LOSS_BRAKE` end the book run early, since later candidates would fail too. The first brake rejection per `(book, mode, wallet)` each UTC day also writes `LOSS_BRAKE_TRIPPED` in the same transaction.

### §4.3 Fill maths (paper, alert and auto alike)
<a id="s4_3"></a>

Buy (USDC → token): `in = notional × 10^6` raw USDC.

- `qty_raw = outAmount`
- `qty_ui = qty_raw ÷ 10^decimals`
- `entry_cost_usd = notional + tx_fee_usd`
- `entry_price = entry_cost_usd ÷ qty_ui`

Initial stops:

- `stop_price = entry_price × (1 − stop_pct/100)`
- `high_price = entry_price`
- `closes_by = opened_at + max_hold_hours`

Sell (token → USDC): `in = qty_raw`.

- `proceeds_usd = outAmount ÷ 10^6 − tx_fee_usd`
- `exit_price = proceeds_usd ÷ qty_ui`
- `pnl_usd = proceeds_usd − entry_cost_usd`

## §5 Exits (B10)
<a id="s5"></a>

Every `positions_interval_sec`, for each open position, with `p` = the latest CoinGecko aggregated price:

1. `last_price = p`. If `p > high_price`, then `high_price = p`.
2. If `trail_trigger_pct > 0` and not `trail_armed` and `high_price ≥ entry_price × (1 + trail_trigger_pct/100)`: set `trail_armed = true` and journal `TRAIL_ARMED`.
3. If `trail_armed`: `trail_price = max(trail_price ?? 0, high_price × (1 − trail_pct/100))`. The trail only moves up.
4. `effective_stop = max(stop_price, trail_price ?? 0)`.
5. Exit reason, the first that matches:
   - `KILL` if the kill switch is on and mode is `auto`
   - `TRAIL` if `trail_armed` and `p ≤ trail_price`
   - `STOP` if `p ≤ stop_price`
   - `TIME` if `now ≥ closes_by`
6. On an exit: set status `closing` and journal `EXIT_TRIGGERED`. Then:
   - paper and auto sell now (paper uses a quote; auto uses a swap)
   - alert creates a sell signal

   A failed paper or auto sell journals `EXIT_RETRY`, stays `closing`, and retries next tick.

A position whose price is missing from the CoinGecko price response keeps its last price. If that price is older than `stale_after_sec`, the position is still checked against `TIME`.

The `stop_price` and `trail_trigger_pct` above are the position's stored values. They are copied from the book at entry. For an open alert position, the wallet that holds it may move both (B21, [03 §2.2](03-Contracts.md#s2_2)); the next check uses the moved values. Paper and auto positions keep their entry values.

## §6 Scorecard and proof
<a id="s6"></a>

### §6.1 Scorecard (B11)

Computed per book from `mode='paper'` positions.

- **Closed:**
  - `trades` = the count
  - `wins` = the count with `pnl_usd > 0`
  - `win_rate_pct` = 100 × wins ÷ trades, or 0 when there are no trades
  - `net_pnl_usd` = the sum of `pnl_usd`
  - `avg_pnl_usd` = net ÷ trades
- **`max_drawdown_usd`**: walk the closed trades in `closed_at` order, tracking cumulative PnL. Start at zero before the first trade and report the largest peak − trough as a nonnegative USD amount.
- **Open** (includes positions waiting for their closing fill):
  - `open_count`
  - `open_cost_usd` = the sum of `entry_cost_usd`
  - `open_unrealized_usd` = Σ (`last_price × qty_ui − entry_cost_usd`)
- **Equity**: one point per closed trade, `{ at: closed_at, cum_pnl_usd }`.

### §6.2 Daily proof (B13)

For UTC day D:

1. Rows = public journal rows with `at` in [D 00:00, D+1 00:00), ordered by `seq`.
2. `canonical(row)` = JSON of `{ seq, at, kind, book_id, position_id, payload }`, with object keys sorted recursively in lexicographic order (including numeric-looking keys), no extra whitespace, numeric `seq`, and `at` as an ISO string with milliseconds. Array order is preserved.
3. `sha256` = hex SHA-256 of the canonical rows joined with `\n`. With no rows, it is the SHA-256 of the empty string.
4. `memo` = `LTL proof v1 {D} sha256={sha256} rows={n} seq={first}-{last}` (with `seq=none` when empty).
5. Post the memo with the proof wallet and save the signature with status `posted`. The public verifier reads `/api/proofs` and `/api/proofs/:day/rows`, then fetches the saved signature with Solana RPC `getTransaction` at `confirmed` commitment with maximum transaction version `0`. `verify:proof` prints `MATCH` only when the recomputed hash and memo agree with the API proof and the Memo instruction in the successful on-chain transaction. A proof with no signature prints `NOT POSTED` and exits `1`.
