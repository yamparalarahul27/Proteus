import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { description as calmRise } from '../../books/recipes/calm-rise.js';
import { description as steadyClimber } from '../../books/recipes/steady-climber.js';
import { description as trendingControl } from '../../books/recipes/trending-control.js';
import { nextSlot } from '../../books/slots.js';
import { getSettings } from '../../config/settings.js';
import type { BookDetail, BookSummary } from '../../contract/api.js';
import { bookDetailSchema, type StopScorecard } from '../../contract/schemas.js';
import type { Book } from '../../db/repos/books.js';
import { createPositionReads } from '../../db/repos/position-reads.js';
import { readStopRecords } from '../../db/repos/stop-reads.js';
import { closedPaperTrades, computeScorecard, equityCurve } from '../../journal/scorecard.js';
import { buildStopScorecard } from '../../journal/stop-scorecard.js';
import { NotFoundError } from '../../lib/errors.js';
import { fmtPrice, fmtUsd } from '../../lib/money.js';
import { positionQuantity } from '../../positions/view.js';
import { brakeTripped, realizedToday } from '../../risk/brake.js';
import { limitsFor } from '../../risk/limits.js';
import type { ReadDeps } from '../readers.js';
import { pagination, parseInput } from './query.js';

interface BookRow extends Book {
  enabled: boolean;
  last_run_at: Date | null;
}

const descriptions = new Map([
  ['calm-rise', calmRise], ['steady-climber', steadyClimber], ['trending-control', trendingControl],
]);
const stopScorecardQuery = z.strictObject(pagination);
const booksSelect = 'SELECT b.*, (SELECT MAX(r.ran_at) FROM book_runs r WHERE r.book_id = b.id) AS last_run_at FROM books b';

function summarize(
  { id, name, recipe, live_mode, enabled, last_run_at }: BookRow, nextRun: Date, scorecard: BookSummary['scorecard'],
): BookSummary {
  return {
    id, name, recipe, live_mode, enabled, description: descriptions.get(recipe) ?? name, scorecard,
    last_run_at: last_run_at?.toISOString() ?? null, next_run_at: nextRun.toISOString(),
  };
}

export function registerBookRoutes(app: FastifyInstance, { db, clock }: ReadDeps) {
  const positions = createPositionReads(db);
  app.get('/books', async (): Promise<BookSummary[]> => {
    const [books, rows, settings] = await Promise.all([
      db.query<BookRow>(`${booksSelect} ORDER BY b.id`), positions.byBook(), getSettings(db),
    ]);
    const grouped = new Map<string, typeof rows>();
    for (const position of rows) {
      const group = grouped.get(position.book_id);
      if (group) group.push(position);
      else grouped.set(position.book_id, [position]);
    }
    const nextRun = nextSlot(clock.now(), settings.book_interval_hours, settings.book_slot_offset_min);
    return books.rows.map((book) => {
      const inputs = (grouped.get(book.id) ?? []).map((row) => ({ ...row, qty_ui: positionQuantity(row) }));
      return summarize(book, nextRun, computeScorecard(inputs));
    });
  });

  app.get<{ Params: { id: string } }>('/books/:id', async ({ params }): Promise<BookDetail> => {
    const { rows: [book] } = await db.query<BookRow>(`${booksSelect} WHERE b.id = $1`, [params.id]);
    if (!book) throw new NotFoundError('Book not found');
    const now = clock.now();
    const [rows, settings, pnlToday] = await Promise.all([
      positions.byBook(book.id), getSettings(db), realizedToday(db, { bookId: book.id, mode: 'paper', wallet: null, now }),
    ]);
    const inputs = rows.map((row) => ({ ...row, qty_ui: positionQuantity(row) }));
    const limits = limitsFor('paper', settings);
    return {
      ...summarize(book, nextSlot(now, settings.book_interval_hours, settings.book_slot_offset_min), computeScorecard(inputs)),
      params: bookDetailSchema.shape.params.parse(book.params),
      risk: {
        risk_per_trade_usd: fmtUsd(limits.riskUsd), max_open: limits.maxOpen, pot_usd: fmtUsd(limits.potUsd),
        daily_loss_limit_usd: fmtUsd(limits.dailyLossLimitUsd), impact_cap_pct: fmtPrice(settings.impact_cap_pct),
      },
      equity: equityCurve(closedPaperTrades(inputs)),
      brake_tripped_today: brakeTripped(pnlToday, limits.dailyLossLimitUsd),
    };
  });

  // All-time fixed-stop outcomes for the book's public paper positions (08-Stop-Loss-Scorecard.md).
  app.get<{ Params: { id: string } }>('/books/:id/stop-scorecard', async ({ params, query }): Promise<StopScorecard> => {
    const page = parseInput(stopScorecardQuery, query);
    const asOf = clock.now();
    const records = await readStopRecords(db, params.id);
    if (!records) throw new NotFoundError('Book not found');
    return buildStopScorecard({ bookId: params.id, asOf, records, ...page });
  });
}
