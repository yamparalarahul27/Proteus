import type { Pool, PoolClient } from 'pg';
import { ApiRequestError } from '../api/errors.js';
import { broadcast as broadcastWs } from '../api/ws.js';
import type { Candidate, EntryParams } from '../books/recipes/index.js';
import type { PaperEntryContext } from '../books/runner.js';
import { lockKillSwitch, type Settings } from '../config/settings.js';
import type { Signal, SignalStatus, WsEvent } from '../contract/api.js';
import { withTransaction } from '../db/pool.js';
import type { Book } from '../db/repos/books.js';
import { createPositionsRepo, type PositionRow } from '../db/repos/positions.js';
import { readSignal, serializeSignal, type SignalRow } from '../db/repos/signals.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { NotFoundError } from '../lib/errors.js';
import { newId } from '../lib/id.js';
import { appendEntryRejection, checkEntryEligibility, killSwitchRejection, type EntryCheckDeps } from '../risk/checks.js';


const transitions: Record<SignalStatus, readonly SignalStatus[]> = {
  pending: ['prepared', 'skipped', 'expired'],
  prepared: ['submitted', 'rejected', 'expired'],
  submitted: ['filled', 'failed'],
  filled: [], expired: [], skipped: [], rejected: [], failed: [],
};

export function assertTransition(from: SignalStatus, to: SignalStatus): void {
  if (!transitions[from].includes(to)) throw new Error(`Invalid signal transition: ${from} → ${to}`);
}

export function ownedSignal(row: SignalRow | null, wallet: string): SignalRow {
  if (!row || row.mode !== 'alert') throw new NotFoundError('Signal not found');
  if (row.wallet !== wallet) throw new ApiRequestError('FORBIDDEN', 'Signal belongs to a different wallet');
  return row;
}

export const signalConflict = () => new ApiRequestError('SIGNAL_NOT_PENDING', 'Signal is no longer actionable');

export interface SignalDeps {
  db: Pool;
  clock: Clock;
  journal: { append: typeof append };
  broadcast?(event: Extract<WsEvent, { data: Signal }>): void | Promise<void>;
  notifySignal?(signal: Signal): void | Promise<void>;
}

type SignalEventKind = 'SIGNAL_CREATED' | 'SIGNAL_PREPARED' | 'SIGNAL_SUBMITTED' | 'SIGNAL_FILLED'
  | 'SIGNAL_EXPIRED' | 'SIGNAL_SKIPPED' | 'SIGNAL_REJECTED' | 'SIGNAL_FAILED';

export async function journalSignal(
  tx: PoolClient, { journal }: SignalDeps, row: SignalRow, at: Date, kind: SignalEventKind,
) {
  await journal.append(tx, {
    at, kind, book_id: row.book_id, position_id: row.position_id ?? undefined,
    ...(row.mode === 'alert' ? { private_wallet: row.wallet } : {}),
    payload: { signal_id: row.id, wallet: row.wallet, side: row.side, token_mint: row.token_mint,
      ...(row.mode === 'auto' ? { mode: row.mode, tx_signature: row.tx_signature,
        ...(row.reject_reason ? { reason: row.reject_reason } : {}) } : {}) },
  });
}

export async function publishSignal(
  { broadcast = broadcastWs, notifySignal }: SignalDeps, row: SignalRow, type: 'signal.created' | 'signal.updated',
) {
  if (row.mode !== 'alert') return;
  const signal = serializeSignal(row);
  await Promise.allSettled([
    Promise.resolve().then(() => broadcast({ type, at: row.updated_at.toISOString(), data: signal })),
    Promise.resolve().then(() => (type === 'signal.created' || row.status === 'filled') && notifySignal?.(signal)),
  ]);
}

export async function reportSignalFailure(
  { db, clock, journal }: SignalDeps, job: string, scope: { wallet: string; book_id: string; mode?: SignalRow['mode'] }, error: string,
) {
  await withTransaction(db, (tx) => journal.append(tx, {
    at: clock.now(), kind: 'JOB_FAILED', book_id: scope.book_id,
    ...(scope.mode === 'auto' ? {} : { private_wallet: scope.wallet }),
    payload: { job, error, ...(scope.mode === 'auto' ? { mode: scope.mode } : {}) },
  })).catch(() => undefined);
}

export async function transitionSignal(
  tx: PoolClient, deps: SignalDeps, row: SignalRow, to: SignalStatus, at: Date, kind: SignalEventKind,
  rejectReason: string | null = null,
) {
  assertTransition(row.status, to);
  await tx.query('UPDATE signals SET status = $2, updated_at = $3, reject_reason = $4 WHERE id = $1',
    [row.id, to, at, rejectReason]);
  const updated = { ...row, status: to, updated_at: at, reject_reason: rejectReason };
  await journalSignal(tx, deps, updated, at, kind);
  return updated;
}

interface SignalServiceDeps extends SignalDeps, Pick<EntryCheckDeps, 'health'> {
  getSettings(): Settings | Promise<Settings>;
}

type BuyCandidate = Pick<Candidate, 'token_mint'> & EntryParams;
type NewSignal = {
  book_id: string; wallet: string; token_mint: string; side: Signal['side']; reason: string;
  notional?: string; position_id?: string; entry_params?: EntryParams;
};

export function createSignalService(deps: SignalServiceDeps) {
  const { db, clock } = deps;

  async function insert(tx: PoolClient, fields: NewSignal, ttlMin: number) {
    const at = clock.now();
    const id = newId('sig', at);
    const expires = new Date(at.getTime() + ttlMin * 60_000);
    const result = await tx.query(`
      INSERT INTO signals (id, book_id, wallet, side, token_mint, position_id, notional_usd, reason,
        status, created_at, expires_at, updated_at, entry_params)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10, $9, $11)
      ON CONFLICT (mode, wallet, book_id, token_mint, side) WHERE status IN ('pending', 'prepared', 'submitted') DO NOTHING
    `, [id, fields.book_id, fields.wallet, fields.side, fields.token_mint, fields.position_id ?? null,
      fields.notional ?? null, fields.reason, at, expires, fields.entry_params ?? null]);
    if (!result.rowCount) return null;
    const row = await readSignal(tx, id);
    if (!row) throw new Error('Could not load inserted signal');
    await journalSignal(tx, deps, row, at, 'SIGNAL_CREATED');
    return row;
  }

  return {
    async createBuySignals(book: Book, candidate: BuyCandidate, ctx: Pick<PaperEntryContext, 'settings' | 'tokenDecimals' | 'dataTimes'>) {
      if (book.live_mode !== 'alert' || ctx.tokenDecimals === null) return;
      const { rows } = await db.query<{ wallet: string }>(
        'SELECT wallet FROM subscriptions WHERE book_id = $1 ORDER BY wallet', [book.id],
      );
      const { token_mint, stop_pct, trail_trigger_pct, trail_pct, max_hold_hours } = candidate;
      for (const { wallet } of rows) {
        try {
          const target = {
            book, candidate, tokenDecimals: ctx.tokenDecimals, dataTimes: ctx.dataTimes, mode: 'alert' as const, wallet,
          };
          const result = await checkEntryEligibility({ ...deps, settings: ctx.settings }, target);
          if (!result.ok) continue;
          const signal = await withTransaction(db, async (tx) => {
            if (await lockKillSwitch(tx)) {
              await appendEntryRejection(tx, deps.journal, target, killSwitchRejection, clock.now());
              return null;
            }
            return insert(tx, {
              book_id: book.id, wallet, side: 'buy', token_mint, reason: book.recipe,
              notional: result.notional.toFixed(), entry_params: { stop_pct, trail_trigger_pct, trail_pct, max_hold_hours },
            }, ctx.settings.signal_ttl_min);
          });
          if (signal) await publishSignal(deps, signal, 'signal.created');
        } catch {
          await reportSignalFailure(deps, 'books', { wallet, book_id: book.id }, 'Buy signal creation failed');
        }
      }
    },

    async createSellSignal(position: PositionRow) {
      if (position.mode !== 'alert' || !position.wallet || !position.exit_reason) return;
      const { signal_ttl_min } = await deps.getSettings();
      const row = await withTransaction(db, async (tx) => {
        const current = await createPositionsRepo(tx).lockActive(position.id, 'closing');
        if (!current?.wallet || current.mode !== 'alert' || !current.exit_reason) return null;
        return insert(tx, {
          book_id: current.book_id, wallet: current.wallet, side: 'sell', token_mint: current.token_mint,
          reason: current.exit_reason, position_id: current.id,
        }, signal_ttl_min);
      });
      if (row) await publishSignal(deps, row, 'signal.created');
    },

    async skip(id: string, wallet: string) {
      const row = await withTransaction(db, async (tx) => {
        const current = ownedSignal(await readSignal(tx, id, true), wallet);
        const now = clock.now();
        if (current.status !== 'pending' || current.expires_at <= now) throw signalConflict();
        return transitionSignal(tx, deps, current, 'skipped', now, 'SIGNAL_SKIPPED');
      });
      await publishSignal(deps, row, 'signal.updated');
      return serializeSignal(row);
    },

    async expire() {
      const { rows } = await db.query<Pick<SignalRow, 'id' | 'wallet' | 'book_id'>>(`
        SELECT id, wallet, book_id FROM signals WHERE status IN ('pending', 'prepared') AND expires_at <= $1 ORDER BY id
      `, [clock.now()]);
      for (const candidate of rows) {
        try {
          const row = await withTransaction(db, async (tx) => {
            const current = await readSignal(tx, candidate.id, true);
            const now = clock.now();
            if (!current || (current.status !== 'pending' && current.status !== 'prepared') || current.expires_at > now) return null;
            return transitionSignal(tx, deps, current, 'expired', now, 'SIGNAL_EXPIRED');
          });
          if (row) await publishSignal(deps, row, 'signal.updated');
        } catch {
          await reportSignalFailure(deps, 'signal-expiry', candidate, 'Signal expiry failed');
        }
      }
    },
  };
}
