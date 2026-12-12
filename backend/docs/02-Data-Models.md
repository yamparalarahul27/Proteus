# Data Models — PostgreSQL

All tables live in the default schema. Money and prices are `NUMERIC`, raw token amounts `NUMERIC(40,0)`, times `timestamptz` (UTC). Migrations are plain SQL files applied in order by `db/migrate.ts`, which records them in `schema_migrations`.

## §1 Migration 001_init.sql (built by B01)
<a id="s1"></a>

```sql
CREATE TABLE schema_migrations (
  name        text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tokens (
  mint              text PRIMARY KEY,
  symbol            text NOT NULL,
  name              text NOT NULL,
  image_url         text,                      -- https logo from CoinGecko; null = none (migration 007)
  decimals          int,                       -- null until RPC mint read
  mint_authority    text,                      -- null = revoked
  freeze_authority  text,                      -- null = revoked
  authority_checked_at timestamptz,
  first_seen_at     timestamptz NOT NULL,
  last_seen_at      timestamptz NOT NULL,      -- last time it appeared in trending/new
  main_pool         text                       -- pool with highest liquidity_usd
);

CREATE TABLE pools (
  address           text PRIMARY KEY,
  token_mint        text NOT NULL REFERENCES tokens(mint),
  quote_mint        text NOT NULL,
  dex               text NOT NULL,
  name              text NOT NULL,
  liquidity_usd     numeric NOT NULL,
  volume_24h_usd    numeric NOT NULL,
  price_usd         numeric NOT NULL,          -- base token price in USD
  price_change_24h_pct numeric,
  pool_created_at   timestamptz NOT NULL,
  trending_rank     int,                       -- 1-based, null if not trending this run
  updated_at        timestamptz NOT NULL
);
CREATE INDEX pools_token_idx ON pools(token_mint);

CREATE TABLE candles (
  pool_address  text NOT NULL REFERENCES pools(address),
  timeframe     text NOT NULL CHECK (timeframe IN ('day','hour')),
  ts            timestamptz NOT NULL,          -- candle open time
  open numeric NOT NULL, high numeric NOT NULL, low numeric NOT NULL, close numeric NOT NULL,
  volume_usd    numeric NOT NULL,
  fetched_at    timestamptz NOT NULL,
  PRIMARY KEY (pool_address, timeframe, ts)
);

CREATE TABLE screen_runs (
  id          bigserial PRIMARY KEY,
  run_at      timestamptz NOT NULL
);
CREATE TABLE screen_results (
  run_id      bigint NOT NULL REFERENCES screen_runs(id),
  token_mint  text NOT NULL REFERENCES tokens(mint),
  passed      boolean NOT NULL,
  reasons     text[] NOT NULL,                 -- empty when passed
  PRIMARY KEY (run_id, token_mint)
);

CREATE TABLE regime_snapshots (
  id              bigserial PRIMARY KEY,
  at              timestamptz NOT NULL,
  sol_price       numeric NOT NULL,
  sol_3d_avg      numeric NOT NULL,
  breadth_up_pct  numeric NOT NULL,            -- 0..100
  breadth_count   int NOT NULL,
  state           text NOT NULL CHECK (state IN ('RISK_ON','RISK_OFF'))
);

CREATE TABLE books (
  id          text PRIMARY KEY,                -- 'calm-rise' | 'steady-climber' | 'trending-control'
  name        text NOT NULL,
  recipe      text NOT NULL,
  live_mode   text NOT NULL DEFAULT 'off' CHECK (live_mode IN ('off','alert','auto')),
  enabled     boolean NOT NULL DEFAULT true,
  params      jsonb NOT NULL                   -- recipe params, see 06 §3
);

CREATE TABLE book_runs (
  book_id     text NOT NULL REFERENCES books(id),
  slot        timestamptz NOT NULL,            -- scheduled slot start (UTC), idempotency key
  ran_at      timestamptz NOT NULL,
  candidates  int NOT NULL,
  entries     int NOT NULL,
  rejects     int NOT NULL,
  PRIMARY KEY (book_id, slot)
);

CREATE TABLE positions (
  id              text PRIMARY KEY,            -- 'pos_' + ulid
  book_id         text NOT NULL REFERENCES books(id),
  mode            text NOT NULL CHECK (mode IN ('paper','alert','auto')),
  wallet          text,                        -- null for paper
  token_mint      text NOT NULL REFERENCES tokens(mint),
  status          text NOT NULL CHECK (status IN ('open','closing','closed')),
  qty_raw         numeric(40,0) NOT NULL,
  entry_cost_usd  numeric NOT NULL,            -- USDC spent incl. fees
  entry_price     numeric NOT NULL,            -- entry_cost_usd / qty_ui
  stop_price      numeric NOT NULL,
  trail_trigger_pct numeric NOT NULL,          -- copied from the candidate at entry; 0 = no trailing
  trail_pct       numeric NOT NULL,
  trail_armed     boolean NOT NULL DEFAULT false,
  trail_price     numeric,
  high_price      numeric NOT NULL,
  last_price      numeric NOT NULL,
  last_price_at   timestamptz NOT NULL,
  opened_at       timestamptz NOT NULL,
  closes_by       timestamptz NOT NULL,
  exit_reason     text CHECK (exit_reason IN ('STOP','TRAIL','TIME','KILL','MANUAL')),
  exit_proceeds_usd numeric,
  exit_price      numeric,
  closed_at       timestamptz,
  pnl_usd         numeric
);
CREATE INDEX positions_open_idx ON positions(status) WHERE status <> 'closed';
CREATE UNIQUE INDEX one_open_per_token ON positions(book_id, mode, coalesce(wallet,''), token_mint) WHERE status <> 'closed';

CREATE TABLE fills (
  id              bigserial PRIMARY KEY,
  position_id     text NOT NULL REFERENCES positions(id),
  side            text NOT NULL CHECK (side IN ('buy','sell')),
  in_mint         text NOT NULL,
  out_mint        text NOT NULL,
  in_amount_raw   numeric(40,0) NOT NULL,
  out_amount_raw  numeric(40,0) NOT NULL,
  usd_value       numeric NOT NULL,            -- USDC side of the trade
  price_impact_pct numeric NOT NULL,
  fee_usd         numeric NOT NULL,            -- TX_FEE_USD setting
  tx_signature    text,                        -- null for paper
  at              timestamptz NOT NULL
);

CREATE TABLE signals (
  id              text PRIMARY KEY,            -- 'sig_' + ulid
  book_id         text NOT NULL REFERENCES books(id),
  wallet          text NOT NULL,
  side            text NOT NULL CHECK (side IN ('buy','sell')),
  token_mint      text NOT NULL REFERENCES tokens(mint),
  position_id     text REFERENCES positions(id), -- set for sell signals
  notional_usd    numeric,                     -- buy signals
  reason          text NOT NULL,               -- recipe name or exit reason
  status          text NOT NULL CHECK (status IN ('pending','prepared','submitted','filled','expired','skipped','rejected','failed')),
  request_id      text,                        -- Jupiter requestId after prepare
  quote_in_raw    numeric(40,0),               -- saved at prepare; used by reconcile
  quote_out_raw   numeric(40,0),
  quote_impact_pct numeric,
  tx_signature    text,                        -- derived before submit
  reject_reason   text,
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);
CREATE INDEX signals_wallet_idx ON signals(wallet, status);

CREATE TABLE journal (
  seq         bigserial PRIMARY KEY,
  at          timestamptz NOT NULL,
  kind        text NOT NULL,
  book_id     text,
  position_id text,
  payload     jsonb NOT NULL
);
CREATE INDEX journal_at_idx ON journal(at);

CREATE TABLE daily_proofs (
  day          date PRIMARY KEY,
  first_seq    bigint,
  last_seq     bigint,
  row_count    int NOT NULL,
  sha256       text NOT NULL,
  memo         text NOT NULL,
  tx_signature text,                          -- saved before sending the signed memo
  status       text NOT NULL CHECK (status IN ('pending','posted','failed')),
  created_at   timestamptz NOT NULL,
  last_valid_block_height bigint              -- signed attempt lifetime for safe retries, added in migration 003
);

CREATE TABLE source_health (
  source      text PRIMARY KEY CHECK (source IN ('coingecko','jupiter','rpc')),
  last_ok_at  timestamptz,
  last_error_at timestamptz,
  last_error  text
);

-- journal is append-only
CREATE FUNCTION journal_no_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'journal is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER journal_append_only BEFORE UPDATE OR DELETE ON journal
  FOR EACH ROW EXECUTE FUNCTION journal_no_change();
```

Seed rows: `books` inserts the three books with `live_mode='off'` and the params in [06 §3](06-Strategies-and-Risk.md#s3). `settings` inserts the defaults in [04-Config §2](04-Config.md#s2). A seed never overwrites an existing row (`ON CONFLICT DO NOTHING`).

The test helper truncates the journal with `TRUNCATE ... RESTART IDENTITY CASCADE`; the trigger blocks only `UPDATE` and `DELETE`, not `TRUNCATE`.

## §2 Migration 004_auth.sql (built by B14)
<a id="s2"></a>

```sql
CREATE TABLE auth_nonces (
  nonce       text PRIMARY KEY,
  wallet      text NOT NULL,
  message     text NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,               -- sha256 of the bearer token; token itself never stored
  wallet      text NOT NULL,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);

CREATE TABLE subscriptions (
  wallet      text NOT NULL,
  book_id     text NOT NULL REFERENCES books(id),
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (wallet, book_id)
);
```

Migration `005_alert_execution.sql` adds internal entry parameters and prepared transaction metadata to `signals`. The metadata stores a hash of the Solana transaction message, token decimals, and the USD fee used for fill accounting. Partial unique indexes enforce one live signal per (wallet, book, token, side) and one signal per transaction signature. The migration also indexes nonce and session expiry and adds `journal.private_wallet` for wallet-scoped rows.

Migration `007_token_image.sql` adds `tokens.image_url`, the logo URL from CoinGecko's included token metadata. Discovery writes it on each token upsert; a response without a usable image keeps the stored URL. No decision reads it.

Migration `006_auto_execution.sql` adds `signals.mode` (defaults to `alert`), `recent_blockhash` and `kill_requested`. New submissions store their decoded blockhash. The live-signal uniqueness key includes mode, and each position can have one submitted auto sell. The kill switch marks submitted auto buys for exit if they fill. Auto journal rows are public.

## §3 State machines
<a id="s3"></a>

**Position**

```text
open ──exit triggered──▶ closing ──sell filled──▶ closed
  paper/auto: a failed quote leaves the position closing for retry
  auto: a submitted sell is reconciled before retry; a zero token balance closes with EXIT_FAILED
  alert: closing until the user signs the sell signal; a new sell signal is issued every SIGNAL_TTL_MIN while closing
```

**Signal**

```text
pending ──prepare──▶ prepared ──submit──▶ submitted ──confirmed──▶ filled
   │                    │                     └──failed on-chain──▶ failed
   │                    └──quote/risk fails──▶ rejected
   ├──user skip──▶ skipped
   └──expires_at passed (pending|prepared)──▶ expired
```

Only the transitions above are allowed. Refreshing a prepared order replaces its quote without changing its state. A failed first prepare leaves a pending signal available to retry. A quote or risk failure when refreshing a prepared order invalidates that order and moves the signal to rejected.

Auto execution inserts an already-signed signal directly in `submitted`, then follows the submitted transitions above.

## §4 Journal kinds
<a id="s4"></a>

| kind | payload (all have `book_id`/`position_id` columns where relevant) |
|---|---|
| `DISCOVERY_RUN` | `{ trending, new, refreshed, tokens_total, authority_checked, authority_failed }` |
| `AUTHORITY_CHECK` | `{ checked, failed }` |
| `SCREEN_RUN` | `{ run_id, passed, failed }` |
| `REGIME_CHANGED` | `{ from, to, sol_price, sol_3d_avg, breadth_up_pct }` |
| `BOOK_RUN` | `{ slot, candidates, entries, rejects, candle_failures, regime, regime_at, error? }` |
| `RISK_REJECT` | `{ token_mint, code, detail }` |
| `ENTRY_FILLED` | `{ mode, token_mint, qty_raw, cost_usd, price, impact_pct, tx_signature }` |
| `TRAIL_ARMED` | `{ high_price, trail_price }` |
| `EXITS_MOVED` | `{ wallet, from: { stop_price, trail_trigger_pct }, to: { stop_price, trail_trigger_pct } }`. B21, alert only, so it is always wallet-scoped. |
| `EXIT_TRIGGERED` | `{ reason, price }` |
| `EXIT_FILLED` | `{ mode, proceeds_usd, price, pnl_usd, tx_signature }` |
| `EXIT_RETRY` | `{ error }` |
| `EXIT_FAILED` | `{ mode: 'auto', reason: 'ZERO_TOKEN_BALANCE' }` |
| `SIGNAL_CREATED` / `SIGNAL_PREPARED` / `SIGNAL_SUBMITTED` / `SIGNAL_FILLED` / `SIGNAL_EXPIRED` / `SIGNAL_SKIPPED` / `SIGNAL_REJECTED` / `SIGNAL_FAILED` | `{ signal_id, wallet, side, token_mint }`. Auto signal events also include `mode`, `tx_signature` and a `reason` on failure. |
| `LOSS_BRAKE_TRIPPED` | `{ day, mode, wallet, realized_pnl_usd, limit_usd }` |
| `KILL_SWITCH` | `{ on: boolean, by }` |
| `BOOK_UPDATED` | `{ enabled, live_mode, by }` |
| `JOB_FAILED` | `{ job, error }` |
| `PROOF_POSTED` | `{ day, sha256, tx_signature }` |

`DISCOVERY_RUN` records zero authority results at the market commit. `AUTHORITY_CHECK` records the final numbers of successful and failed mint reads after the authority phase, including zero counts when no reads were due.

`BOOK_RUN.regime` is the state the recipes used and `regime_at` is that snapshot's time. With no snapshot, `regime` is `RISK_OFF` and `regime_at` is null. Both are null if the book failed before its inputs loaded.

`BOOK_RUN.candle_failures` counts failed token candle loads for the book's recipe. Candle-based recipes share the slot's loads. Trending Control records zero. If book processing fails, `error` contains the sanitized message and the counts reflect results returned before the failure.

Wallet-scoped entries are retained internally for audit. The public journal and the daily proof use public rows. No secret, signed transaction or bearer token appears in a payload.
