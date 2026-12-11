-- The token's logo URL from CoinGecko's included token metadata. NULL when
-- CoinGecko has no usable https image. Display only: no decision reads it.
ALTER TABLE tokens ADD COLUMN image_url text;
