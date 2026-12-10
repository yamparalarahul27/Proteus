import type { Pool } from 'pg';
import { broadcast as broadcastWs } from '../api/ws.js';
import type { WsEvent } from '../contract/api.js';
import type { CoinGecko } from '../data/coingecko/client.js';
import { withTransaction } from '../db/pool.js';
import { createRegimeRepo } from '../db/repos/regime.js';
import { createScreenRepo } from '../db/repos/screen.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { computeRegime, type RegimeSettings } from './regime.js';
import { serializeRegime } from './view.js';

export type RegimeChangedEvent = Extract<WsEvent, { type: 'regime.changed' }>;

interface RegimeJobOptions {
  db: Pool;
  cg: Pick<CoinGecko, 'solMarketChart3d'>;
  clock: Clock;
  getSettings(): RegimeSettings | Promise<RegimeSettings>;
  journal: { append: typeof append };
  broadcast?(event: RegimeChangedEvent): void | Promise<void>;
}

export function createRegimeJob({ db, cg, clock, getSettings, journal, broadcast = broadcastWs }: RegimeJobOptions) {
  const screen = createScreenRepo(db);

  return {
    async run(): Promise<void> {
      const settings = await getSettings();
      const solPrices = await cg.solMarketChart3d();
      const screenRun = await screen.latestRun();
      const passed = screenRun ? await screen.passedTokens(screenRun.id) : [];
      const fields = computeRegime({
        solPrices, settings, passed: passed.map(({ mainPool }) => ({ priceChange24hPct: mainPool.price_change_24h_pct })),
      });
      if (!screenRun) fields.state = 'RISK_OFF';

      const event = await withTransaction(db, async (tx): Promise<RegimeChangedEvent | null> => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('long-tail-lab:regime'))");
        const repo = createRegimeRepo(tx, clock);
        const previous = await repo.latestSnapshot();
        const snapshot = await repo.insertSnapshot({ ...fields, at: clock.now() });
        if (!previous || previous.state === snapshot.state) return null;

        const at = snapshot.at.toISOString();
        const metrics = {
          sol_price: snapshot.sol_price.toFixed(),
          sol_3d_avg: snapshot.sol_3d_avg.toFixed(),
          breadth_up_pct: snapshot.breadth_up_pct.toFixed(),
        };
        await journal.append(tx, {
          at: snapshot.at, kind: 'REGIME_CHANGED', payload: { from: previous.state, to: snapshot.state, ...metrics },
        });
        return {
          type: 'regime.changed', at,
          data: serializeRegime(snapshot),
        };
      });

      if (event) await broadcast(event);
    },
  };
}
