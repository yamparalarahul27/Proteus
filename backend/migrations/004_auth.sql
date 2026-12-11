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
