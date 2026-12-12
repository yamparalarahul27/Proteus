import type { Decimal } from 'decimal.js';
import type { Pool } from 'pg';
import { ApiRequestError } from '../api/errors.js';
import type { Settings } from '../config/settings.js';
import type { ExitsRequest } from '../contract/api.js';
import { withTransaction } from '../db/pool.js';
import type { PositionRow } from '../db/repos/positions.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { NotFoundError } from '../lib/errors.js';
import { d } from '../lib/money.js';
import { publishPosition } from './events.js';

/**
 * B21: a wallet moves its own open alert position's stop and the price where
 * its trailing stop starts (03-Contracts §2.2). Moves are percent points from
 * the entry price; the dashboard applies the same bounds (src/lib/lab/exits.ts).
 */
export type ExitSettings = Pick<Settings,
  'user_exit_step_pct' | 'user_stop_floor_pct' | 'user_stop_gap_pct' | 'user_exit_gap_pct'
  | 'user_trail_trigger_max_pct' | 'stale_after_sec'>;

export type ExitsRejection =
  | 'BAD_STEP' | 'STALE_PRICE' | 'NO_TRAIL' | 'TRAIL_ARMED' | 'STOP_TOO_LOW' | 'STOP_TOO_HIGH'
  | 'STOP_ABOVE_TRAIL' | 'TRAIL_TOO_LOW' | 'TRAIL_TOO_HIGH';

type ExitsPlan =
  | { ok: true; stop_price: Decimal; trail_trigger_pct: Decimal }
  | { ok: false; reason: ExitsRejection; message: string };

type PlannedPosition = Pick<PositionRow, 'entry_price' | 'last_price' | 'last_price_at' | 'trail_armed'
  | 'trail_trigger_pct' | 'trail_pct'>;

const refuse = (reason: ExitsRejection, message: string): ExitsPlan => ({ ok: false, reason, message });

/** Checks a move against the position and the settings. Pure: no database, no clock. */
export function planExits(position: PlannedPosition, request: ExitsRequest, settings: ExitSettings, now: Date): ExitsPlan {
  const step = d(settings.user_exit_step_pct);
  const stop = d(request.stop_move_pct);
  const trigger = request.trail_trigger_pct === null ? null : d(request.trail_trigger_pct);
  if (!stop.mod(step).isZero() || (trigger !== null && !trigger.mod(step).isZero())) {
    return refuse('BAD_STEP', `Moves go in steps of ${step.toFixed()} points`);
  }
  if (now.getTime() - position.last_price_at.getTime() > settings.stale_after_sec * 1_000) {
    return refuse('STALE_PRICE', 'No fresh price to check the stop against');
  }

  const entry = d(position.entry_price);
  const priceNow = d(position.last_price).div(entry).minus(1).times(100);
  const hasTrail = d(position.trail_trigger_pct).gt(0) && d(position.trail_pct).gt(0);
  if (trigger !== null && !hasTrail) return refuse('NO_TRAIL', 'This position has no trailing stop');
  if (trigger !== null && position.trail_armed) {
    return refuse('TRAIL_ARMED', 'The trailing stop is already following the price');
  }
  const trailStart = trigger ?? d(position.trail_trigger_pct);
  const gap = d(settings.user_exit_gap_pct);

  if (stop.lt(-settings.user_stop_floor_pct)) {
    return refuse('STOP_TOO_LOW', `The stop can sit at most ${settings.user_stop_floor_pct}% under entry`);
  }
  if (stop.gt(priceNow.minus(settings.user_stop_gap_pct))) {
    return refuse('STOP_TOO_HIGH', `The stop must sit at least ${settings.user_stop_gap_pct} points under the price now`);
  }
  if (hasTrail && !position.trail_armed && stop.gt(trailStart.minus(gap))) {
    return refuse('STOP_ABOVE_TRAIL', `The stop must sit at least ${gap.toFixed()} points under the trail start`);
  }
  if (trigger !== null && trigger.lt(gap)) {
    return refuse('TRAIL_TOO_LOW', `The trail can start no lower than +${gap.toFixed()}%`);
  }
  if (trigger !== null && trigger.gt(settings.user_trail_trigger_max_pct)) {
    return refuse('TRAIL_TOO_HIGH', `The trail can start no higher than +${settings.user_trail_trigger_max_pct}%`);
  }
  return { ok: true, stop_price: entry.times(stop.div(100).plus(1)), trail_trigger_pct: trailStart };
}

interface UserExitsDeps {
  db: Pool;
  clock: Clock;
  journal: { append: typeof append };
}

export function createUserExits({ db, clock, journal }: UserExitsDeps) {
  return {
    /** Moves the exits under a row lock, journals the move privately in the same transaction, then publishes it. */
    async move(id: string, wallet: string, request: ExitsRequest, settings: ExitSettings): Promise<PositionRow> {
      const now = clock.now();
      const updated = await withTransaction(db, async (tx) => {
        const { rows: [row] } = await tx.query<PositionRow>('SELECT * FROM positions WHERE id = $1 FOR UPDATE', [id]);
        if (!row) throw new NotFoundError('Position not found');
        if (row.mode !== 'alert' || row.wallet !== wallet) {
          throw new ApiRequestError('FORBIDDEN', 'Only the wallet that holds this position can move its exits');
        }
        if (row.status !== 'open') throw new ApiRequestError('POSITION_NOT_OPEN', 'Only an open position’s exits can move');

        const plan = planExits(row, request, settings, now);
        if (!plan.ok) {
          throw new ApiRequestError(plan.reason === 'STALE_PRICE' ? 'UPSTREAM_UNAVAILABLE' : 'BAD_REQUEST', plan.message);
        }
        const to = { stop_price: plan.stop_price.toFixed(), trail_trigger_pct: plan.trail_trigger_pct.toFixed() };
        const { rows: [next] } = await tx.query<PositionRow>(
          "UPDATE positions SET stop_price = $2, trail_trigger_pct = $3 WHERE id = $1 AND status = 'open' RETURNING *",
          [id, to.stop_price, to.trail_trigger_pct],
        );
        if (!next) throw new Error('Open position could not be updated');
        await journal.append(tx, {
          at: now, kind: 'EXITS_MOVED', book_id: row.book_id, position_id: id, private_wallet: wallet,
          payload: {
            wallet,
            from: { stop_price: d(row.stop_price).toFixed(), trail_trigger_pct: d(row.trail_trigger_pct).toFixed() },
            to,
          },
        });
        return next;
      });
      await publishPosition({ db }, 'position.updated', now, updated);
      return updated;
    },
  };
}
