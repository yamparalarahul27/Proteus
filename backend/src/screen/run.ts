import type { Pool } from 'pg';
import type { Settings } from '../config/settings.js';
import type { CoinGecko } from '../data/coingecko/client.js';
import { withTransaction } from '../db/pool.js';
import { createScreenRepo } from '../db/repos/screen.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { screenToken, type ScreenSettings } from './screen.js';

type ScreenJobSettings = ScreenSettings & Pick<Settings, 'track_days'>;

interface ScreenJobOptions {
  db: Pool;
  cg: Pick<CoinGecko, 'tokenPrices'>;
  clock: Clock;
  getSettings(): ScreenJobSettings | Promise<ScreenJobSettings>;
  journal: { append: typeof append };
}

export function createScreenJob({ db, cg, clock, getSettings, journal }: ScreenJobOptions) {
  const screen = createScreenRepo(db);

  return {
    async run(): Promise<void> {
      const settings = await getSettings();
      const now = clock.now();
      const tracked = await screen.trackedTokens(now, settings.track_days);
      const prices = await cg.tokenPrices(tracked.map(({ token }) => token.mint));
      const results = tracked.map(({ token, mainPool }) => ({
        token_mint: token.mint,
        ...screenToken({ token, mainPool, cgPrice: prices.get(token.mint) ?? null, now, settings }),
      }));
      const passed = results.filter((result) => result.passed).length;

      await withTransaction(db, async (tx) => {
        const txScreen = createScreenRepo(tx);
        const run = await txScreen.createRun(now);
        await txScreen.insertResults(run.id, results);
        await journal.append(tx, {
          at: now,
          kind: 'SCREEN_RUN',
          payload: { run_id: run.id, passed, failed: results.length - passed },
        });
      });
    },
  };
}
