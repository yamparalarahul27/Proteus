import type { Decimal } from 'decimal.js';
import type { Pool } from 'pg';
import type { Candidate } from '../books/recipes/index.js';
import type { Settings } from '../config/settings.js';
import type { Source, SourceHealth } from '../data/health.js';
import type { Jupiter, QuoteResult } from '../data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { type Queryable, withTransaction } from '../db/pool.js';
import type { Book } from '../db/repos/books.js';
import { createPositionsRepo } from '../db/repos/positions.js';
import { createRegimeRepo } from '../db/repos/regime.js';
import { createScreenRepo } from '../db/repos/screen.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { d, toRaw } from '../lib/money.js';
import { appendBrakeTrip, brakeTripped, realizedToday, type PositionScope } from './brake.js';
import { limitsFor } from './limits.js';
import { size, type SizingReject } from './sizing.js';

export interface EntryCheckDeps {
  db: Pool;
  jup: Pick<Jupiter, 'quote'>;
  clock: Clock;
  settings: Parameters<typeof limitsFor>[1] & Pick<Settings,
    'kill_switch' | 'stale_after_sec' | 'regime_interval_sec' | 'min_notional_usd' | 'slippage_bps' | 'impact_cap_pct'>;
  health: { getHealth(db: Queryable, now: Date, staleAfterSec: number): Promise<Partial<Record<Source, SourceHealth>>> };
  journal: { append: typeof append };
}

export interface EntryDataTimes {
  screenRunAt: Date | null;
  regimeSnapshotAt: Date | null;
}

interface EntryTarget extends Pick<PositionScope, 'mode' | 'wallet'> {
  book: Pick<Book, 'id'>;
  candidate: Pick<Candidate, 'token_mint' | 'stop_pct'>;
  tokenDecimals: number | null;
  dataTimes?: EntryDataTimes;
}

type RejectCode = 'KILL_SWITCH' | 'STALE_DATA' | 'LOSS_BRAKE' | 'NO_SLOT' | 'ALREADY_HOLDING'
  | SizingReject | 'QUOTE_FAILED' | 'IMPACT_TOO_HIGH';
type Rejected = { ok: false; code: RejectCode; detail: string };
type EntryCheckResult = { ok: true; notional: Decimal; quote: QuoteResult } | Rejected;

async function latestEntryDataTimes(db: Queryable, clock: Clock): Promise<EntryDataTimes> {
  const [screen, regime] = await Promise.all([
    createScreenRepo(db).latestRun(), createRegimeRepo(db, clock).latestSnapshot(),
  ]);
  return { screenRunAt: screen?.run_at ?? null, regimeSnapshotAt: regime?.at ?? null };
}

function isFresh(at: string | Date | null | undefined, now: Date, maxAgeSec: number): boolean {
  return at != null && new Date(at).getTime() >= now.getTime() - maxAgeSec * 1_000;
}

export function entryRejection(
  { db, clock, journal }: Pick<EntryCheckDeps, 'db' | 'clock' | 'journal'>,
  { book, candidate, mode, wallet }: EntryTarget,
  now = clock.now(),
) {
  return async (code: RejectCode, detail: string, brake?: { pnl: Decimal; limit: Decimal }): Promise<Rejected> => {
    await withTransaction(db, async (tx) => {
      await journal.append(tx, {
        at: now, kind: 'RISK_REJECT', book_id: book.id,
        ...(mode === 'alert' ? { private_wallet: wallet } : {}),
        payload: { token_mint: candidate.token_mint, code, detail },
      });
      if (brake) await appendBrakeTrip(tx, journal.append, { bookId: book.id, mode, wallet, now, ...brake });
    });
    return { ok: false, code, detail };
  };
}

export async function checkEntryEligibility(
  deps: Omit<EntryCheckDeps, 'jup'>, target: EntryTarget,
): Promise<{ ok: true; notional: Decimal } | Rejected> {
  const { db, clock, settings, health } = deps;
  const { book, candidate, mode, wallet, dataTimes } = target;
  const now = clock.now();
  const tokenMint = candidate.token_mint;
  const scope = { bookId: book.id, mode, wallet };
  const reject = entryRejection(deps, target, now);

  if (settings.kill_switch) return reject('KILL_SWITCH', 'The kill switch is on');

  const [{ coingecko }, { screenRunAt, regimeSnapshotAt }] = await Promise.all([
    health.getHealth(db, now, settings.stale_after_sec), dataTimes ?? latestEntryDataTimes(db, clock),
  ]);
  const freshnessInputs = [
    ['CoinGecko', coingecko?.last_ok_at, settings.stale_after_sec],
    ['screen run', screenRunAt, settings.stale_after_sec],
    ['regime snapshot', regimeSnapshotAt, 2 * settings.regime_interval_sec],
  ] as const;
  const stale = freshnessInputs.filter(([, at, maxAgeSec]) => !isFresh(at, now, maxAgeSec)).map(([name]) => name);
  if (stale.length) return reject('STALE_DATA', `Entry inputs are stale or missing (${stale.join(', ')})`);

  const limits = limitsFor(mode, settings);
  const pnl = await realizedToday(db, { ...scope, now });
  const limit = limits.dailyLossLimitUsd;
  if (brakeTripped(pnl, limit)) {
    const detail = `Realized PnL ${pnl.toFixed()} USD reached the daily loss limit of ${limit.toFixed()} USD`;
    return reject('LOSS_BRAKE', detail, { pnl, limit });
  }

  const exposure = await createPositionsRepo(db).openExposure(book.id, mode, wallet, tokenMint);
  if (exposure.open_count >= limits.maxOpen) return reject('NO_SLOT', `The limit is ${limits.maxOpen} open or closing positions`);
  if (exposure.holding) return reject('ALREADY_HOLDING', 'This token already has an open or closing position');

  const sized = size({
    riskUsd: limits.riskUsd, stopPct: candidate.stop_pct, minNotional: settings.min_notional_usd,
    potUsd: limits.potUsd, openCostUsd: exposure.open_cost_usd, live: mode !== 'paper',
  });
  if ('reject' in sized) {
    const detail = sized.reject === 'POT_FULL' ? 'The remaining pot is below the minimum notional'
      : 'Risk sizing could not meet the minimum notional';
    return reject(sized.reject, detail);
  }

  return { ok: true, notional: sized.notional };
}

export async function quoteEntry(
  deps: EntryCheckDeps, target: EntryTarget, notional: Decimal, taker?: string,
): Promise<EntryCheckResult> {
  const { jup, settings } = deps;
  const reject = entryRejection(deps, target);
  let quote: QuoteResult;
  try {
    quote = await jup.quote({
      inputMint: USDC_MINT, outputMint: target.candidate.token_mint, amountRaw: toRaw(notional, USDC_DECIMALS),
      slippageBps: settings.slippage_bps, ...(taker === undefined ? {} : { taker }),
    });
  } catch {
    return reject('QUOTE_FAILED', 'Jupiter quote failed');
  }
  if (!d(quote.outAmountRaw).gt(0)) return reject('QUOTE_FAILED', 'Jupiter quote has no output amount');
  if (quote.adverseImpactPct.gt(settings.impact_cap_pct)) {
    return reject('IMPACT_TOO_HIGH', `Adverse impact ${quote.adverseImpactPct.toFixed()}% exceeds the ${settings.impact_cap_pct}% cap`);
  }
  return { ok: true, notional, quote };
}

export async function checkEntry(deps: EntryCheckDeps, target: EntryTarget): Promise<EntryCheckResult> {
  const eligibility = await checkEntryEligibility(deps, target);
  return eligibility.ok ? quoteEntry(deps, target, eligibility.notional) : eligibility;
}
