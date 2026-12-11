import { publicJournalRows } from '../../journal/journal.js';
import type { StopEvent, StopFill, StopRecord } from '../../journal/stop-scorecard.js';
import type { Queryable } from '../pool.js';

// Timestamps travel as whole epoch milliseconds so the position, its fills and its events compare exactly.
type Millis<T> = Omit<T, 'at'> & { at_ms: number };

interface StopRow {
  id: string | null;
  status: StopRecord['status'];
  token_mint: string;
  symbol: string;
  decimals: number | null;
  qty_raw: string;
  entry_cost_usd: string;
  stop_price: string;
  exit_proceeds_usd: string | null;
  pnl_usd: string | null;
  closed_at_ms: number | null;
  fills: Millis<StopFill>[];
  events: Millis<StopEvent>[];
  retry_count: number;
}

const epochMs = (column: string) => `floor(extract(epoch FROM ${column}) * 1000)::float8`;

// One statement, so the cases and the book totals come from one snapshot. Fills and public journal rows are
// aggregated per position before the join. The books row makes an unknown book return no rows at all.
const stopCases = `
  WITH stops AS (
    SELECT p.id, p.status, p.token_mint, t.symbol, t.decimals, p.qty_raw, p.entry_cost_usd, p.stop_price,
      p.exit_proceeds_usd, p.pnl_usd, ${epochMs('p.closed_at')} AS closed_at_ms
    FROM positions p JOIN tokens t ON t.mint = p.token_mint
    WHERE p.book_id = $1 AND p.mode = 'paper' AND p.wallet IS NULL
      AND p.exit_reason = 'STOP' AND p.status IN ('closing', 'closed')
  ), stop_fills AS (
    SELECT position_id, jsonb_agg(jsonb_build_object(
        'side', side, 'in_mint', in_mint, 'out_mint', out_mint, 'in_amount_raw', in_amount_raw::text,
        'out_amount_raw', out_amount_raw::text, 'fee_usd', fee_usd::text, 'at_ms', ${epochMs('at')}
      ) ORDER BY at, id) AS fills
    FROM fills WHERE position_id IN (SELECT id FROM stops)
    GROUP BY position_id
  ), stop_events AS (
    SELECT position_id,
      COALESCE(jsonb_agg(jsonb_build_object('seq', seq::text, 'at_ms', ${epochMs('at')}, 'kind', kind, 'payload', payload)
        ORDER BY seq) FILTER (WHERE kind IN ('EXIT_TRIGGERED', 'EXIT_FILLED')), '[]'::jsonb) AS events,
      (count(*) FILTER (WHERE kind = 'EXIT_RETRY'))::int AS retry_count
    FROM journal
    WHERE book_id = $1 AND position_id IN (SELECT id FROM stops) AND ${publicJournalRows}
    GROUP BY position_id
  ), cases AS (
    SELECT s.*, COALESCE(f.fills, '[]'::jsonb) AS fills, COALESCE(e.events, '[]'::jsonb) AS events,
      COALESCE(e.retry_count, 0) AS retry_count
    FROM stops s
    LEFT JOIN stop_fills f ON f.position_id = s.id
    LEFT JOIN stop_events e ON e.position_id = s.id
  )
  SELECT c.* FROM books b LEFT JOIN cases c ON true WHERE b.id = $1
`;

const withDate = <T>({ at_ms, ...rest }: Millis<T>) => ({ ...rest, at: new Date(at_ms) }) as T;

/** Every public paper fixed stop of a book, or null when the book does not exist. */
export async function readStopRecords(db: Queryable, bookId: string): Promise<StopRecord[] | null> {
  const { rows } = await db.query<StopRow>(stopCases, [bookId]);
  if (!rows.length) return null;
  return rows.flatMap(({ id, token_mint, symbol, decimals, closed_at_ms, fills, events, ...row }) => id === null ? [] : [{
    position_id: id,
    status: row.status,
    token: { mint: token_mint, symbol, decimals },
    qty_raw: row.qty_raw,
    entry_cost_usd: row.entry_cost_usd,
    stop_price: row.stop_price,
    exit_proceeds_usd: row.exit_proceeds_usd,
    pnl_usd: row.pnl_usd,
    closed_at: closed_at_ms === null ? null : new Date(closed_at_ms),
    fills: fills.map((fill) => withDate<StopFill>(fill)),
    events: events.map((event) => withDate<StopEvent>(event)),
    retry_count: row.retry_count,
  }]);
}
