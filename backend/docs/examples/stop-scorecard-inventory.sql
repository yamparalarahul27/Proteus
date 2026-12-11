-- Run on the deployed Lab database with a read-only connection.
-- A candidate has the basic rows needed for grading. The endpoint must also
-- reconcile the raw amounts, mints, event ordering and stored proceeds.
WITH paper AS (
  SELECT p.*, t.decimals
  FROM positions p LEFT JOIN tokens t ON t.mint = p.token_mint
  WHERE p.mode = 'paper' AND p.wallet IS NULL
), stops AS (
  SELECT * FROM paper WHERE exit_reason = 'STOP' AND status IN ('closing', 'closed')
), fill_counts AS (
  SELECT f.position_id,
    count(*) FILTER (WHERE f.side = 'buy') AS buys,
    count(*) FILTER (WHERE f.side = 'sell') AS sells
  FROM fills f JOIN stops s ON s.id = f.position_id
  GROUP BY f.position_id
), public_events AS (
  -- Joining stops limits us to paper positions, including for historical rows.
  SELECT j.* FROM journal j JOIN stops s ON s.id = j.position_id AND s.book_id = j.book_id
  WHERE j.private_wallet IS NULL AND coalesce(j.payload->>'mode', '') <> 'alert'
), event_counts AS (
  SELECT position_id,
    count(*) FILTER (WHERE kind = 'EXIT_TRIGGERED' AND payload->>'reason' = 'STOP') AS triggers,
    min(at) FILTER (WHERE kind = 'EXIT_TRIGGERED' AND payload->>'reason' = 'STOP') AS first_trigger,
    count(*) FILTER (WHERE kind = 'EXIT_FILLED' AND payload->>'mode' = 'paper') AS fills_recorded,
    count(*) FILTER (WHERE kind = 'EXIT_RETRY') AS retries
  FROM public_events GROUP BY position_id
), evidence AS (
  SELECT s.id, s.book_id, s.status, e.first_trigger, coalesce(e.retries, 0) AS retries,
    coalesce(s.status = 'closed' AND s.decimals IS NOT NULL AND s.closed_at IS NOT NULL
      AND s.exit_proceeds_usd IS NOT NULL AND s.qty_raw > 0 AND s.entry_cost_usd > 0
      AND f.buys = 1 AND f.sells = 1 AND e.triggers = 1 AND e.fills_recorded = 1, false) AS candidate
  FROM stops s
  LEFT JOIN fill_counts f ON f.position_id = s.id
  LEFT JOIN event_counts e ON e.position_id = s.id
)
SELECT b.id AS book_id, statement_timestamp() AS as_of,
  (SELECT max(r.ran_at) FROM book_runs r WHERE r.book_id = b.id) AS latest_book_run,
  (SELECT count(*) FROM paper p WHERE p.book_id = b.id) AS paper_positions,
  count(e.id) AS fixed_stops,
  count(*) FILTER (WHERE e.status = 'closing') AS still_closing,
  count(*) FILTER (WHERE e.status = 'closed') AS closed,
  count(*) FILTER (WHERE e.candidate) AS closed_with_basic_evidence,
  count(*) FILTER (WHERE e.status = 'closed' AND NOT e.candidate) AS closed_missing_basic_evidence,
  coalesce(sum(e.retries), 0) AS recorded_retries,
  min(e.first_trigger) AS first_recorded_stop_at,
  min(e.id) FILTER (WHERE e.candidate) AS example_closed_position_id,
  min(e.id) FILTER (WHERE e.status = 'closing') AS example_closing_position_id
FROM books b LEFT JOIN evidence e ON e.book_id = b.id
GROUP BY b.id ORDER BY b.id;
