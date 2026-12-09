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
  tx_signature text,                          -- null until confirmed
  status       text NOT NULL CHECK (status IN ('pending','posted','failed')),
  created_at   timestamptz NOT NULL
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
