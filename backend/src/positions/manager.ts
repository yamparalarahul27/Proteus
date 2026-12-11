import type { Decimal } from 'decimal.js';
import type { Pool } from 'pg';
import type { Settings } from '../config/settings.js';
import type { CoinGecko } from '../data/coingecko/client.js';
import type { Jupiter } from '../data/jupiter/client.js';
import { withTransaction } from '../db/pool.js';
import { createPositionsRepo, type PositionRow } from '../db/repos/positions.js';
import { exitPaper } from '../execution/paper.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { d } from '../lib/money.js';
import { appendExitTriggered, publishPosition, type PositionEvents } from './events.js';
import { evaluate } from './stops.js';

type ManagerSettings = Pick<Settings, 'kill_switch' | 'stale_after_sec' | 'tx_fee_usd' | 'slippage_bps'>;

interface ManagerOptions extends PositionEvents {
  db: Pool;
  cg: Pick<CoinGecko, 'tokenPrices'>;
  jup: Pick<Jupiter, 'quote'>;
  clock: Clock;
  getSettings(): ManagerSettings | Promise<ManagerSettings>;
  journal: { append: typeof append };
  alertHook?(position: PositionRow): void | Promise<void>;
  autoHook?(position: PositionRow): void | Promise<void>;
}

// A 0.1% relative move is the minimum price-only broadcast change.
const broadcastPriceChange = d('0.001');

function marksChanged(previous: PositionRow, current: PositionRow): boolean {
  const last = d(previous.last_price);
  const move = last.minus(current.last_price).abs();
  const trailChanged = current.trail_price === null || previous.trail_price === null
    ? current.trail_price !== previous.trail_price
    : !d(current.trail_price).eq(previous.trail_price);
  return current.status !== previous.status || current.trail_armed !== previous.trail_armed || trailChanged
    || (move.gt(0) && move.gte(last.abs().times(broadcastPriceChange)));
}

export function createPositionManager(options: ManagerOptions) {
  const { db, cg, clock, getSettings, journal, alertHook, autoHook } = options;

  async function markOpen(id: string, price: Decimal | null, now: Date, settings: ManagerSettings) {
    const marked = await withTransaction(db, async (tx) => {
      const positions = createPositionsRepo(tx);
      const previous = await positions.lockActive(id, 'open');
      if (!previous) return null;

      const freshPrice = now >= previous.last_price_at ? price : null;
      const lastPrice = freshPrice ?? d(previous.last_price);
      const lastAt = freshPrice === null ? previous.last_price_at : now;
      const usablePrice = now.getTime() - lastAt.getTime() <= settings.stale_after_sec * 1_000 ? lastPrice : null;
      const result = evaluate({ position: previous, price: usablePrice, now, killSwitch: settings.kill_switch });
      const trailPrice = result.trailPrice?.toFixed() ?? null;
      const high = result.high.toFixed();
      const marked = await positions.updateMarks(id, {
        high_price: high, last_price: lastPrice.toFixed(), last_price_at: lastAt,
        trail_armed: result.trailArmed, trail_price: trailPrice,
      });
      if (!marked) return null;

      if (result.armedNow) {
        await journal.append(tx, {
          at: now, kind: 'TRAIL_ARMED', book_id: previous.book_id, position_id: id,
          ...(previous.mode === 'alert' ? { private_wallet: previous.wallet } : {}),
          payload: { high_price: high, trail_price: trailPrice },
        });
      }
      if (result.exit === null) return { previous, current: marked };
      const closing = await positions.setClosing(id, result.exit, lastPrice);
      if (!closing) throw new Error('Open position could not move to closing');
      await appendExitTriggered(tx, journal, closing, now);
      return { previous, current: closing };
    });
    if (!marked) return null;

    if (marksChanged(marked.previous, marked.current)) {
      await publishPosition(options, 'position.updated', now, marked.current);
    }
    return marked.current;
  }

  return {
    async tick(): Promise<void> {
      const settings = await getSettings();
      const positions = await createPositionsRepo(db).openAndClosing();
      if (!positions.length) return;
      const mints = [...new Set(positions.map(({ token_mint }) => token_mint))].sort();
      // The client reports source health. Without a price response, retained marks and time exits still apply.
      const prices = await cg.tokenPrices(mints).catch(() => new Map<string, Decimal | null>());
      const now = clock.now();

      let failure: Error | undefined;
      for (const position of positions) {
        try {
          const current = position.status === 'open'
            ? await markOpen(position.id, prices.get(position.token_mint) ?? null, now, settings)
            : position;
          if (current?.status !== 'closing') continue;

          if (current.mode === 'paper') await exitPaper({ ...options, settings }, current, position.decimals);
          else if (current.mode === 'alert') await alertHook?.(current);
          else await autoHook?.(current);
        } catch (error) {
          if (position.mode === 'paper') {
            failure ??= error instanceof Error ? error : new Error('Position update failed');
            continue;
          }
          await withTransaction(db, (tx) => journal.append(tx, {
            at: clock.now(), kind: 'JOB_FAILED', book_id: position.book_id, position_id: position.id,
            ...(position.mode === 'alert' ? { private_wallet: position.wallet } : {}),
            payload: { job: 'positions', error: 'Position update failed' },
          })).catch(() => undefined);
        }
      }
      if (failure) throw failure;
    },
  };
}
