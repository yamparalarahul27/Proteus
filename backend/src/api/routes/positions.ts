import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Page, Position, PositionDetail } from '../../contract/api.js';
import { modeSchema } from '../../contract/schemas.js';
import { createPositionReads } from '../../db/repos/position-reads.js';
import { NotFoundError } from '../../lib/errors.js';
import { fmtPrice, fmtUsd } from '../../lib/money.js';
import { serializePosition } from '../../positions/view.js';
import { ApiRequestError } from '../errors.js';
import { serializeJournal, type ReadDeps } from '../readers.js';
import { pagination, parseInput } from './query.js';

const query = z.strictObject({
  book: z.string().min(1).optional(),
  status: z.enum(['open', 'closed', 'all']).default('open'),
  mode: modeSchema.default('paper'),
  ...pagination,
});

export function registerPositionRoutes(app: FastifyInstance, { db }: ReadDeps) {
  const positions = createPositionReads(db);
  app.get('/positions', async (request): Promise<Page<Position>> => {
    const filters = parseInput(query, request.query);
    if (filters.mode === 'alert') throw new ApiRequestError('FORBIDDEN', 'Use the wallet positions endpoint');
    const { items, total } = await positions.list(filters);
    return { items: items.map(serializePosition), total, limit: filters.limit, offset: filters.offset };
  });

  app.get<{ Params: { id: string } }>('/positions/:id', async ({ params }): Promise<PositionDetail> => {
    const row = await positions.byId(params.id);
    if (!row) throw new NotFoundError('Position not found');
    if (row.mode === 'alert') throw new ApiRequestError('FORBIDDEN', 'Use the wallet positions endpoint');
    const [fills, events] = await Promise.all([positions.fills(row.id), positions.publicEvents(row.id)]);
    return {
      ...serializePosition(row),
      fills: fills.map(({ side, usd_value, price_impact_pct, fee_usd, tx_signature, at }) => ({
        side, usd_value: fmtUsd(usd_value), price_impact_pct: fmtPrice(price_impact_pct),
        fee_usd: fmtUsd(fee_usd), tx_signature, at: at.toISOString(),
      })),
      events: events.map(serializeJournal),
    };
  });
}
