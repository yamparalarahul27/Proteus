ALTER TABLE signals
  ADD COLUMN mode text NOT NULL DEFAULT 'alert' CHECK (mode IN ('alert', 'auto')),
  ADD COLUMN recent_blockhash text,
  ADD COLUMN kill_requested boolean NOT NULL DEFAULT false;

DROP INDEX signals_one_live_per_side;
CREATE UNIQUE INDEX signals_one_live_per_side ON signals (mode, wallet, book_id, token_mint, side)
  WHERE status IN ('pending', 'prepared', 'submitted');

CREATE UNIQUE INDEX signals_one_submitted_auto_sell ON signals (position_id)
  WHERE mode = 'auto' AND side = 'sell' AND status = 'submitted';
