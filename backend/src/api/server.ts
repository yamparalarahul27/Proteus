import cors from '@fastify/cors';
import Fastify, { LogController } from 'fastify';
import type { Pool } from 'pg';
import type { Env } from '../config/env.js';
import { registerErrorHandlers } from './errors.js';
import type { ReadDeps } from './readers.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerWalletRoutes, type WalletActions } from './routes/wallet.js';
import { registerReadRoutes } from './routes/index.js';
import { registerWebSocket } from './ws.js';

interface ServerOptions {
  deps: ReadDeps & { db: Pool };
  walletActions?: WalletActions;
  notifyKillSwitch?(on: boolean): void;
  env: { WEB_ORIGIN: readonly string[]; LOG_LEVEL?: Env['LOG_LEVEL']; ADMIN_TOKEN?: string };
}

export function buildServer({ deps, env, walletActions, notifyKillSwitch }: ServerOptions) {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL ?? 'info',
      redact: ['path', 'req.url', 'req.headers.authorization', 'headers.authorization'],
    },
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.decorateRequest('wallet', '');
  registerErrorHandlers(app);
  app.register(cors, {
    origin: [...env.WEB_ORIGIN], methods: ['GET', 'HEAD', 'POST', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });
  registerWebSocket(app, deps);
  app.register(registerReadRoutes, { prefix: '/api', ...deps });
  app.register(async (api) => {
    registerAuthRoutes(api, deps);
    registerWalletRoutes(api, deps, walletActions);
    registerAdminRoutes(api, deps, env.ADMIN_TOKEN, notifyKillSwitch);
  }, { prefix: '/api' });
  return app;
}
