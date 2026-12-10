ALTER TABLE signals
  ADD COLUMN entry_params jsonb,
  ADD COLUMN prepared_message_hash text,
  ADD COLUMN prepared_decimals int,
  ADD COLUMN prepared_fee_usd numeric;
CREATE UNIQUE INDEX signals_one_live_per_side ON signals (wallet, book_id, token_mint, side)
  WHERE status IN ('pending', 'prepared', 'submitted');
CREATE UNIQUE INDEX signals_one_per_signature ON signals (tx_signature) WHERE tx_signature IS NOT NULL;

ALTER TABLE journal ADD COLUMN private_wallet text;
CREATE INDEX auth_nonces_expires_idx ON auth_nonces (expires_at);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
