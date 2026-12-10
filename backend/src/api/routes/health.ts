import type { FastifyInstance } from 'fastify';
import { createRegimeRepo } from '../../db/repos/regime.js';
import { serializeRegime } from '../../regime/view.js';
import { readHealth, type ReadDeps } from '../readers.js';

export function registerHealthRoutes(app: FastifyInstance, deps: ReadDeps) {
  const regime = createRegimeRepo(deps.db, deps.clock);
  app.get('/health', () => readHealth(deps));
  app.get('/regime', async () => {
    const [latest, history] = await Promise.all([regime.latestSnapshot(), regime.history(7)]);
    return { latest: latest ? serializeRegime(latest) : null, history: history.map(serializeRegime) };
  });
}
