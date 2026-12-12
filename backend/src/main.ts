import type { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createSolanaRpc } from '@solana/kit';
import type { Pool } from 'pg';
import pino from 'pino';
import { buildServer } from './api/server.js';
import { broadcast } from './api/ws.js';
import { createBookRunner } from './books/runner.js';
import { loadEnv, type Env } from './config/env.js';
import { getSettings } from './config/settings.js';
import { createCoinGecko, type CoinGecko } from './data/coingecko/client.js';
import { createDiscovery } from './data/discovery.js';
import { getHealth, reportError, reportOk, sanitizeSourceError } from './data/health.js';
import { createJupiter, type Jupiter } from './data/jupiter/client.js';
import { createMemo } from './data/solana/memo.js';
import { createRpc, type SolanaRpc } from './data/solana/rpc.js';
import { migrate } from './db/migrate.js';
import { createPool, withTransaction } from './db/pool.js';
import { createRegimeRepo } from './db/repos/regime.js';
import { createScreenRepo } from './db/repos/screen.js';
import { seed } from './db/seed.js';
import { createAlertExecution } from './execution/alert.js';
import { createSubmittedExecution } from './execution/alert-fill.js';
import { createAutoExecution, enabled as autoEnabled } from './execution/auto.js';
import { createReconciler } from './execution/reconcile.js';
import { createSignalService } from './execution/signals.js';
import { append } from './journal/journal.js';
import { createProofJob, type ProofRpc } from './journal/proof.js';
import { systemClock, type Clock } from './lib/clock.js';
import { ConfigError } from './lib/errors.js';
import { getJson, postJson } from './lib/http.js';
import { d, fmtPrice, fmtUsd } from './lib/money.js';
import { createLimiter } from './lib/rate-limiter.js';
import type { PositionEvents } from './positions/events.js';
import { createPositionManager } from './positions/manager.js';
import { createUserExits } from './positions/user-exits.js';
import { createRegimeJob } from './regime/run.js';
import type { EntryCheckDeps } from './risk/checks.js';
import { createPaperAdapter } from './risk/paper-adapter.js';
import { registerJobs } from './scheduler/jobs.js';
import { createScheduler } from './scheduler/scheduler.js';
import { createScreenJob } from './screen/run.js';
import { createNotifier } from './telegram/notifier.js';

type BackendOptions = {
  db: Pool;
  clock: Clock;
  cg: CoinGecko;
  discoveryCg?: CoinGecko;
  jup: Jupiter;
  rpc: SolanaRpc & ProofRpc;
  telegramHttp?: Parameters<typeof createNotifier>[0]['http'];
  env: Parameters<typeof buildServer>[0]['env'] & Pick<Env, 'PROOF_WALLET_SECRET'>
    & Partial<Pick<Env, 'AUTO_MODE_ENABLED' | 'AUTO_WALLET_SECRET' | 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID'>>;
};

export async function buildBackend({ db, clock, cg, discoveryCg = cg, jup, rpc, env,
  telegramHttp = { fetch: globalThis.fetch } }: BackendOptions) {
  const settings = () => getSettings(db);
  const timing = await settings();
  const telegram = createNotifier({ env, http: telegramHttp, clock, log: (fields, message) => { app.log.warn(fields, message); } });
  const notifyPosition: PositionEvents['notify'] = telegram.enabled ? ({ type, book, symbol, data, impactPct }) => {
    const { mode } = data;
    if (type === 'position.opened' && impactPct !== undefined) {
      telegram.notify({ type: 'buy', mode, book, symbol, cost: fmtUsd(data.entry_cost_usd),
        price: fmtPrice(data.entry_price), stop: fmtPrice(data.stop_price), impact: fmtPrice(impactPct) });
    } else if (type === 'position.closed' && data.pnl_usd !== null && data.exit_reason) {
      const cost = d(data.entry_cost_usd);
      const pnlPct = cost.gt(0) ? d(data.pnl_usd).div(cost).times(100) : d(0);
      telegram.notify({ type: 'sell', mode, book, symbol, reason: data.exit_reason, pnl: fmtUsd(data.pnl_usd), pnlPct: fmtUsd(pnlPct) });
    }
  } : undefined;
  const journal = { append };
  const jobDeps = { db, cg, clock, getSettings: settings, journal };
  const positionDeps = { db, clock, jup, journal, broadcast, notify: notifyPosition };
  const discovery = createDiscovery({ ...jobDeps, cg: discoveryCg, rpc });
  const screen = createScreenJob(jobDeps);
  const regime = createRegimeJob({ ...jobDeps, broadcast });
  const alertDeps = { ...positionDeps, getSettings: settings, health: { getHealth } };
  const signals = createSignalService(alertDeps);
  const liveDeps = { ...alertDeps, notifyPosition };
  const notifyBrake: EntryCheckDeps['notifyBrake'] = (event) => telegram.notify({ type: 'brake', ...event });
  const entryDeps = { ...alertDeps, notifyBrake: telegram.enabled ? notifyBrake : undefined };
  const execution = createSubmittedExecution(liveDeps);
  const alert = createAlertExecution(alertDeps, execution);
  const auto = await createAutoExecution({ ...entryDeps, rpc, execution }, env);
  const reconcile = createReconciler({ ...liveDeps, rpc, isExecuting: execution.isExecuting });
  const books = createBookRunner({
    ...jobDeps,
    tryEnter: createPaperAdapter(entryDeps),
    alertHook: signals.createBuySignals,
    autoHook: auto?.enterAuto,
  });
  const positions = createPositionManager({
    ...jobDeps, ...positionDeps, alertHook: signals.createSellSignal, autoHook: auto?.exitAuto,
  });
  const exits = createUserExits({ db, clock, journal: { append } });
  const app = buildServer({ deps: { db, clock }, env, walletActions: { alert, signals, exits },
    notifyKillSwitch: (on) => telegram.notify({ type: 'kill-switch', on }) });
  app.addHook('onClose', async () => telegram.stop());
  const proof = createProofJob({ db, rpc, clock, env, journal, broadcast, log: (message) => app.log.info(message),
    notify: ({ day, sha256, tx_signature: sig }) => { if (sig) telegram.notify({ type: 'proof', day, sha256, sig }); } });
  const screenRepo = createScreenRepo(db);
  const regimeRepo = createRegimeRepo(db, clock);
  const jobs = registerJobs({
    settings: timing,
    discovery: discovery.run,
    screen: screen.run,
    regime: regime.run,
    books: books.runSlot,
    positions: positions.tick,
    expireSignals: signals.expire,
    reconcile,
    proof: proof.run,
    retryProof: proof.retry,
    hasScreenRun: async () => (await screenRepo.latestRun()) !== null,
    hasRegimeSnapshot: async () => (await regimeRepo.latestSnapshot()) !== null,
    hasSubmittedSignals: async () => {
      const { rows } = await db.query<{ submitted: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM signals WHERE status = 'submitted') AS submitted",
      );
      return rows[0]?.submitted ?? false;
    },
  });

  const scheduler = createScheduler({
    clock,
    jobs,
    journal: (kind, payload) => withTransaction(db, (client) => append(client, {
      at: clock.now(), kind, payload: { ...payload, error: sanitizeSourceError(payload.error) },
    })),
    log: {
      debug: (fields, message) => app.log.debug(fields, message),
      error: ({ job }, message) => app.log.error({ job }, message),
    },
  });

  async function initialize() {
    await scheduler.runDue(clock.now(), 'discovery');
    await scheduler.runDue(clock.now(), 'regime');
  }

  return { app, scheduler, initialize, stopTelegram: telegram.stop };
}

type LifecycleComponents = {
  listen: () => Promise<unknown>;
  startScheduler: () => void | Promise<void>;
  stopScheduler: () => Promise<void>;
  closeSockets: (code: number) => void;
  closeHttp: () => Promise<void>;
};

type Lifecycle<Config, Db> = {
  configure: () => Config;
  connect: (config: Config) => Db;
  migrate: (db: Db) => Promise<void>;
  seed: (db: Db) => Promise<void>;
  assemble: (config: Config, db: Db) => LifecycleComponents | Promise<LifecycleComponents>;
  ready: (config: Config) => void;
  failure: (error: unknown) => void;
};

export async function runMain<Config, Db extends { end(): Promise<void> }>(
  lifecycle: Lifecycle<Config, Db>,
  { signals, exit }: { signals: Pick<EventEmitter, 'on' | 'off'>; exit: (code: 0 | 1) => void },
): Promise<void> {
  let db: Db | undefined;
  let runtime: LifecycleComponents | undefined;
  let preparation: Promise<void> | undefined;
  let stopping = false;

  async function prepare(config: Config) {
    const pool = lifecycle.connect(config);
    db = pool;
    await lifecycle.migrate(pool);
    if (stopping) return;
    await lifecycle.seed(pool);
    if (stopping) return;
    runtime = await lifecycle.assemble(config, pool);
    if (!stopping) await runtime.listen();
  }

  async function close() {
    const steps = [
      () => runtime?.stopScheduler(),
      () => runtime?.closeSockets(1001),
      () => runtime?.closeHttp(),
      () => db?.end(),
    ];
    for (const step of steps) {
      try {
        await step();
      } catch (error) {
        lifecycle.failure(error);
      }
    }
    signals.off('SIGTERM', onSignal);
    signals.off('SIGINT', onSignal);
  }

  async function stopAfterSignal() {
    try {
      await preparation;
    } catch (error) {
      lifecycle.failure(error);
    }
    await close();
    exit(0);
  }

  function onSignal() {
    if (stopping) return;
    stopping = true;
    void stopAfterSignal();
  }

  signals.on('SIGTERM', onSignal);
  signals.on('SIGINT', onSignal);
  try {
    const config = lifecycle.configure();
    preparation = prepare(config);
    await preparation;
    if (stopping) return;
    await runtime?.startScheduler();
    if (!stopping) lifecycle.ready(config);
  } catch (error) {
    if (stopping) return;
    stopping = true;
    lifecycle.failure(error);
    await close();
    exit(1);
  }
}

async function assemble(env: Env, db: Pool): Promise<LifecycleComponents> {
  const clock = systemClock;
  const http = { getJson, postJson };
  const cgLimiter = createLimiter({ perMinute: env.CG_RATE_PER_MIN }, clock, sleep);
  const cgOptions = { env, http, clock, limiter: cgLimiter };
  const cg = createCoinGecko({
    ...cgOptions,
    onOk: (source, at) => reportOk(db, source, at),
    onError: (source, at, message) => reportError(db, source, at, message),
  });
  // Discovery commits its health and journal together. Keep its client callbacks side-effect free.
  const discoveryCg = createCoinGecko({ ...cgOptions, onOk: () => undefined, onError: () => undefined });
  const jup = createJupiter({
    env,
    http,
    limiter: createLimiter({ perSecond: env.JUP_RATE_PER_SEC }, clock, sleep),
    onOk: (source) => reportOk(db, source, clock.now()),
    onError: (source, message) => reportError(db, source, clock.now(), message),
  });
  const solana = createSolanaRpc(env.SOLANA_RPC_URL);
  const rpc = { ...createRpc({ rpc: solana }), ...createMemo({ rpc: solana, sleep }) };
  const { app, scheduler, initialize, stopTelegram } = await buildBackend({ db, clock, cg, discoveryCg, jup, rpc, env });
  let stopping = false;
  return {
    listen: () => app.listen({ host: '0.0.0.0', port: env.PORT }),
    startScheduler: async () => {
      await initialize();
      if (!stopping) scheduler.start();
    },
    stopScheduler: () => {
      stopping = true;
      stopTelegram();
      return scheduler.stop();
    },
    closeSockets: (code) => {
      for (const socket of app.websocketServer?.clients ?? []) socket.close(code);
    },
    closeHttp: () => app.close(),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const logger = pino();
  const { version } = createRequire(import.meta.url)('../package.json') as { version: string };
  function failure(error: unknown) {
    logger.error(error instanceof ConfigError ? error.message : 'Backend lifecycle operation failed');
  }

  await runMain({
    configure: () => {
      const env = loadEnv();
      logger.level = env.LOG_LEVEL;
      return env;
    },
    connect: (env) => {
      const db = createPool(env.DATABASE_URL);
      db.on('error', failure);
      return db;
    },
    migrate,
    seed,
    assemble,
    ready: (env) => logger.info({
      version,
      auto_mode_enabled: autoEnabled(env),
      proof_enabled: Boolean(env.PROOF_WALLET_SECRET),
      telegram_enabled: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID),
    }, 'ready'),
    failure,
  }, { signals: process, exit: (code) => process.exit(code) });
}
