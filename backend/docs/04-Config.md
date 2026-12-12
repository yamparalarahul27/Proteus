# Config — environment variables and settings

There are two kinds of configuration:

- **Environment variables** (§1): secrets and deployment facts. They are read once at startup by `config/env.ts` with zod. A missing required variable stops startup with `ConfigError` naming the variable, never its value.
- **Settings** (§2): trading numbers in the `settings` table. They are seeded with these defaults and read fresh at the start of every job by `config/settings.ts`. `getSettings(db)` ignores unknown keys and throws `ConfigError` when a known setting is missing or has the wrong type. Change settings with SQL or the admin API.

`backend/CONFIG.md` in the repo mirrors this file. Every prompt that adds a variable or setting updates both.

## §1 Environment variables
<a id="s1"></a>

| Name | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development` \| `test` \| `production` |
| `PORT` | no | `8080` | API port |
| `DATABASE_URL` | yes | — | Postgres URL |
| `DATABASE_URL_TEST` | tests | `postgres://ltl:ltl@127.0.0.1:5434/ltl_test` | Integration tests |
| `WEB_ORIGIN` | no | `http://localhost:3001,http://127.0.0.1:3001` | CORS allowed origin (comma-separated list allowed) |
| `COINGECKO_API_KEY` | yes | — | Secret |
| `COINGECKO_BASE_URL` | no | `https://pro-api.coingecko.com/api/v3` | |
| `CG_RATE_PER_MIN` | no | `300` | Client limiter |
| `CG_PRICE_BATCH` | no | `100` | Max mints per `token_price` call. The B03 smoke command checks a 30-mint batch. |
| `JUPITER_API_KEY` | default Jupiter endpoint | — | Secret |
| `JUPITER_BASE_URL` | no | `https://api.jup.ag/swap/v2` | |
| `JUP_RATE_PER_SEC` | no | `0.5` | Raise only with a key |
| `SOLANA_RPC_URL` | yes | — | Paid RPC (Helius/QuickNode). Secret if the key is in the URL. |
| `PROOF_WALLET_SECRET` | no | — | JSON array of 64 bytes; pays for daily Memos. Proof job is skipped if absent. |
| `AUTO_MODE_ENABLED` | no | `false` | Enables auto trades when the burner key is configured. **Keep this false on the public server.** |
| `AUTO_WALLET_SECRET` | if auto | — | JSON array of 64 bytes, burner wallet |
| `ADMIN_TOKEN` | yes in production | — | ≥ 32 random chars. Send as a Bearer credential in the Authorization header. Admin requests return 401 when unset. |
| `TELEGRAM_BOT_TOKEN` | no | — | Notifier disabled if absent |
| `TELEGRAM_CHAT_ID` | no | — | Channel id, e.g. `@longtaillab` |
| `LOG_LEVEL` | no | `info` | |

`WEB_ORIGIN` loads as a list of origins. `AUTO_MODE_ENABLED` accepts the literal strings `true` and `false` and loads as a boolean. The wallet variables load as `Uint8Array` values after validation of the 64 JSON bytes.

Production Compose loads two additional variables from `.env.prod`. `API_DOMAIN` is the public Caddy hostname, and `POSTGRES_PASSWORD` initializes the PostgreSQL `ltl` role. Both are required. Set `DATABASE_URL` to use the same password and the `postgres` service as its host. The [deployment runbook](../DEPLOY.md) sets up the production file from the example.

## §2 Settings (table `settings`, seeded by B01)
<a id="s2"></a>

### §2.1 Schedules
<a id="s2_1"></a>

| Key | Default | Meaning |
|---|---|---|
| `discovery_interval_sec` | `300` | Discovery job |
| `trending_pages` | `2` | Pages of trending pools per run |
| `new_pages` | `0` | Pages of new pools per run. Off by default: brand-new pools cannot pass `screen_min_pool_age_days`, and each page adds about 20 tokens per run that stay tracked (and refreshed) for `track_days`. |
| `track_days` | `7` | Keep refreshing a token this many days after `last_seen_at` |
| `regime_interval_sec` | `900` | Regime job |
| `book_interval_hours` | `4` | Book slots at 00:05, 04:05, … UTC. For a demo, set `1`. |
| `book_slot_offset_min` | `5` | Minutes past the slot hour |
| `positions_interval_sec` | `30` | Position manager |
| `signal_expiry_interval_sec` | `60` | Signal expiry job |
| `proof_time_utc` | `"00:05"` | Daily proof job time |

### §2.2 Screen
<a id="s2_2"></a>

| Key | Default |
|---|---|
| `screen_min_liquidity_usd` | `100000` |
| `screen_min_volume_24h_usd` | `50000` |
| `screen_min_pool_age_days` | `3` |
| `screen_max_price_gap_pct` | `2` |
| `screen_authority_recheck_hours` | `24` |
| `excluded_mints` | USDC, USDT, SOL, mSOL, jitoSOL, bSOL, JupSOL mints listed below |

Discovery excludes pools when their base mint appears in `excluded_mints`. The seed inserts the following array if the setting is missing and preserves any existing value.

| Token | Mint |
|---|---|
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| USDT | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` |
| SOL | `So11111111111111111111111111111111111111112` |
| mSOL | `mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So` |
| jitoSOL | `J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn` |
| bSOL | `bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1` |
| JupSOL | `jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v` |

### §2.3 Regime
<a id="s2_3"></a>

| Key | Default |
|---|---|
| `regime_breadth_min_pct` | `50` (strictly greater than) |
| `regime_breadth_min_count` | `10` (fewer passed tokens → `RISK_OFF`) |

### §2.4 Risk
<a id="s2_4"></a>

| Key | Default | Meaning |
|---|---|---|
| `paper_risk_per_trade_usd` | `50` | Loss if the stop is hit |
| `paper_max_open_per_book` | `10` | |
| `paper_pot_usd` | `5000` | Max total `entry_cost_usd` open per book |
| `paper_daily_loss_limit_usd` | `150` | Brake after this realized loss in a UTC day |
| `live_risk_per_trade_usd` | `2` | |
| `live_max_open_per_book` | `5` | Per wallet (alert) or per book (auto) |
| `live_pot_usd` | `100` | |
| `live_daily_loss_limit_usd` | `6` | |
| `impact_cap_pct` | `1` | Entry quote impact must be ≤ this |
| `min_notional_usd` | `5` | Paper: skip smaller. Live: raise to this if the risk-based size is smaller. |
| `stale_after_sec` | `600` | Maximum age of CoinGecko success and screen runs for entry. Also sets the dashboard source health threshold. |
| `slippage_bps` | `100` | Sent to Jupiter |
| `tx_fee_usd` | `0.01` | Added to costs per fill (paper and live) |
| `signal_ttl_min` | `10` | Alert signal lifetime |
| `kill_switch` | `false` | Blocks new entries in paper, alert and auto. Auto positions are queued for exit when the switch is turned on. |
| `auto_min_sol_lamports` | `10000000` | 0.01 SOL kept for fees |
| `user_exit_step_pct` | `0.5` | B21: a moved stop or trail start is a whole number of these steps from entry |
| `user_stop_floor_pct` | `50` | B21: a moved stop sits at most this far under entry |
| `user_stop_gap_pct` | `1` | B21: a moved stop sits at least this many points under the price now, so it can't fire at once |
| `user_exit_gap_pct` | `2` | B21: points kept between a moved stop and an unarmed trail start; also the lowest trail start |
| `user_trail_trigger_max_pct` | `100` | B21: the highest trail start |

### §2.5 Book params (in `books.params`, see [06 §3](06-Strategies-and-Risk.md#s3))
<a id="s2_5"></a>

Recipe params are per book, not in `settings`, so each book can differ.
