import type { FastifyInstance } from 'fastify';
import type { ReadDeps } from '../readers.js';
import { registerBookRoutes } from './books.js';
import { registerHealthRoutes } from './health.js';
import { registerJournalRoutes } from './journal.js';
import { registerMarketRoutes } from './market.js';
import { registerPositionRoutes } from './positions.js';

export async function registerReadRoutes(app: FastifyInstance, deps: ReadDeps) {
  registerHealthRoutes(app, deps);
  registerBookRoutes(app, deps);
  registerPositionRoutes(app, deps);
  registerMarketRoutes(app, deps);
  registerJournalRoutes(app, deps);
}
