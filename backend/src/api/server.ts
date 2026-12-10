import cors from '@fastify/cors';
import Fastify, { LogController } from 'fastify';
import type { Env } from '../config/env.js';
import { registerErrorHandlers } from './errors.js';
import type { ReadDeps } from './readers.js';
import { registerReadRoutes } from './routes/index.js';
import { registerWebSocket } from './ws.js';

interface ServerOptions {
  deps: ReadDeps;
  env: { WEB_ORIGIN: readonly string[]; LOG_LEVEL?: Env['LOG_LEVEL'] };
}

export function buildServer({ deps, env }: ServerOptions) {
  const app = Fastify({
    logger: { level: env.LOG_LEVEL ?? 'info' },
    logController: new LogController({ disableRequestLogging: true }),
  });
  registerErrorHandlers(app);
  app.register(cors, { origin: [...env.WEB_ORIGIN] });
  registerWebSocket(app, deps);
  app.register(registerReadRoutes, { prefix: '/api', ...deps });
  return app;
}
