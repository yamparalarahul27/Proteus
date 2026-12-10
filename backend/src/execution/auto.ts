import { createKeyPairSignerFromBytes } from '@solana/kit';
import { Decimal } from 'decimal.js';
import type { PoolClient } from 'pg';
import type { Candidate, EntryParams } from '../books/recipes/index.js';
import type { PaperEntryContext } from '../books/runner.js';
import type { Env } from '../config/env.js';
import { lockKillSwitch, type Settings } from '../config/settings.js';
import type { Jupiter, QuoteResult } from '../data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import type { SolanaRpc } from '../data/solana/rpc.js';
import { signSwapTransaction, signatureOf } from '../data/solana/signature.js';
import { withTransaction } from '../db/pool.js';
import { createPositionReads } from '../db/repos/position-reads.js';
import { createPositionsRepo, type PositionRow } from '../db/repos/positions.js';
import { hasSubmittedAutoSell, readSignal } from '../db/repos/signals.js';
import { ConfigError } from '../lib/errors.js';
import { newId } from '../lib/id.js';
import { d, toRaw } from '../lib/money.js';
import { publishPosition } from '../positions/events.js';
import {
  appendEntryRejection, checkEntryEligibility, checkEntryExposure, entryRejection, killSwitchRejection,
  quoteEntry, type EntryCheckDeps,
} from '../risk/checks.js';
import { createSubmittedExecution, inspectQuote } from './alert-fill.js';
import { journalSignal, type SignalDeps } from './signals.js';

type AutoEnv = Partial<Pick<Env, 'AUTO_MODE_ENABLED' | 'AUTO_WALLET_SECRET'>>;

export function enabled(env: AutoEnv): boolean {
  return env.AUTO_MODE_ENABLED === true && env.AUTO_WALLET_SECRET !== undefined;
}

export async function burnerSigner(env: AutoEnv) {
  if (!enabled(env) || !env.AUTO_WALLET_SECRET) return null;
  try {
    return await createKeyPairSignerFromBytes(env.AUTO_WALLET_SECRET);
  } catch {
    throw new ConfigError('Invalid burner wallet keypair');
  }
}

interface AutoDeps extends SignalDeps, Pick<EntryCheckDeps, 'health' | 'notifyBrake'> {
  jup: Pick<Jupiter, 'quote'>;
  rpc: Pick<SolanaRpc, 'getBalances' | 'getTokenBalance'>;
  getSettings(): Settings | Promise<Settings>;
  execution: ReturnType<typeof createSubmittedExecution>;
}

type Swap = { bookId: string; mint: string; reason: string } & (
  { side: 'buy'; notional: Decimal; params: EntryParams } |
  { side: 'sell'; positionId: string }
);

export async function createAutoExecution(deps: AutoDeps, env: AutoEnv) {
  const signer = await burnerSigner(env);
  if (!signer) return undefined;
  const { db, clock, journal, rpc, jup, execution } = deps;
  const wallet = signer.address;

  const signOrder = async (quote: QuoteResult, amountRaw: string) => {
    const order = inspectQuote(quote, wallet, amountRaw);
    const signed = await signSwapTransaction(order.base64, signer);
    return { signed, signature: signatureOf(signed), blockhash: order.recentBlockhash };
  };

  async function submit(
    order: Awaited<ReturnType<typeof signOrder>>, quote: QuoteResult, decimals: number, settings: Settings,
    swap: Swap, guard: (tx: PoolClient, at: Date) => Promise<boolean>,
  ) {
    const at = clock.now();
    const id = newId('sig', at);
    await execution.submit(id, order.signed, () => withTransaction(db, async (tx) => {
      if (!await guard(tx, at)) return null;
      const expiresAt = new Date(at.getTime() + settings.signal_ttl_min * 60_000);
      const result = await tx.query(`
        INSERT INTO signals (id, book_id, wallet, mode, side, token_mint, position_id, notional_usd, reason,
          status, created_at, expires_at, updated_at, entry_params, request_id, quote_in_raw, quote_out_raw,
          quote_impact_pct, tx_signature, recent_blockhash, prepared_decimals, prepared_fee_usd)
        VALUES ($1, $2, $3, 'auto', $4, $5, $6, $7, $8, 'submitted', $9, $10, $9, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        ON CONFLICT DO NOTHING
      `, [id, swap.bookId, wallet, swap.side, swap.mint, swap.side === 'sell' ? swap.positionId : null,
        swap.side === 'buy' ? swap.notional.toFixed() : null, swap.reason, at, expiresAt,
        swap.side === 'buy' ? swap.params : null, quote.requestId, quote.inAmountRaw, quote.outAmountRaw,
        quote.priceImpactPct.toFixed(), order.signature, order.blockhash, decimals, d(settings.tx_fee_usd).toFixed()]);
      if (!result.rowCount) return null;
      const row = await readSignal(tx, id);
      if (!row) throw new Error('Could not read submitted auto signal');
      await journalSignal(tx, deps, row, at, 'SIGNAL_SUBMITTED');
      return row;
    }));
  }

  async function enterAuto(candidate: Candidate, { book, settings, tokenDecimals, dataTimes }: Omit<PaperEntryContext, 'mode'>) {
    if (book.live_mode !== 'auto') return;
    const ctx = { ...deps, settings };
    const target = { book, candidate, mode: 'auto' as const, wallet, tokenDecimals, dataTimes };
    const eligibility = await checkEntryEligibility(ctx, target);
    if (!eligibility.ok) return;
    const reject = entryRejection(ctx, target);
    if (tokenDecimals === null) {
      await reject('QUOTE_FAILED', 'Token decimals are unavailable');
      return;
    }

    const { notional } = eligibility;
    const amountRaw = toRaw(notional, USDC_DECIMALS);
    const { lamports, usdcRaw } = await rpc.getBalances(wallet);
    if (d(lamports).lt(settings.auto_min_sol_lamports) || d(usdcRaw).lt(amountRaw)) {
      await reject('INSUFFICIENT_BALANCE', 'Burner SOL fee reserve or USDC balance is insufficient');
      return;
    }
    const priced = await quoteEntry(ctx, target, notional, wallet);
    if (!priced.ok) return;

    let signed: Awaited<ReturnType<typeof signOrder>>;
    try {
      signed = await signOrder(priced.quote, amountRaw);
    } catch {
      await reject('QUOTE_FAILED', 'Could not sign the burner buy order');
      return;
    }
    const { token_mint, stop_pct, trail_pct, trail_trigger_pct, max_hold_hours } = candidate;
    await submit(signed, priced.quote, tokenDecimals, settings, {
      bookId: book.id, mint: token_mint, side: 'buy', notional, reason: book.recipe,
      params: { stop_pct, trail_pct, trail_trigger_pct, max_hold_hours },
    }, async (tx, at) => {
      if (await lockKillSwitch(tx)) {
        await appendEntryRejection(tx, journal, target, killSwitchRejection, at);
        return false;
      }
      const active = await tx.query("SELECT id FROM books WHERE id = $1 AND enabled AND live_mode = 'auto' FOR NO KEY UPDATE", [book.id]);
      if (!active.rowCount) return false;
      const exposure = await checkEntryExposure(tx, settings, target);
      if (!exposure.ok) {
        await appendEntryRejection(tx, journal, target, exposure, at);
        return false;
      }
      if (notional.gt(exposure.notional)) {
        await appendEntryRejection(tx, journal, target,
          { code: 'POT_FULL', detail: 'Auto order exceeds current live sizing' }, at);
        return false;
      }
      return true;
    });
  }

  async function lockUnsubmittedExit(tx: PoolClient, id: string) {
    const current = await createPositionsRepo(tx).lockActive(id, 'closing');
    if (!current || current.mode !== 'auto' || current.wallet !== wallet || await hasSubmittedAutoSell(tx, id)) return null;
    return current;
  }

  async function exitAuto(position: PositionRow) {
    const { id, book_id, token_mint, qty_raw, exit_reason } = position;
    if (position.mode !== 'auto' || position.wallet !== wallet || position.status !== 'closing' ||
        !exit_reason || await hasSubmittedAutoSell(db, id)) return;

    const recordRetry = (error: string) => withTransaction(db, async (tx) => {
      if (await lockUnsubmittedExit(tx, id)) {
        await journal.append(tx, { at: clock.now(), kind: 'EXIT_RETRY', book_id, position_id: id, payload: { mode: 'auto', error } });
      }
    });
    let amount: Decimal;
    try {
      amount = Decimal.min(qty_raw, d(await rpc.getTokenBalance(wallet, token_mint)));
    } catch {
      await recordRetry('Could not read burner token balance');
      return;
    }
    if (amount.isZero()) {
      const at = clock.now();
      const closed = await withTransaction(db, async (tx) => {
        const current = await lockUnsubmittedExit(tx, id);
        if (!current) return null;
        const row = await createPositionsRepo(tx).closePosition(id, {
          exit_proceeds_usd: '0', exit_price: '0', closed_at: at, pnl_usd: d(current.entry_cost_usd).negated().toFixed(),
        });
        if (!row) throw new Error('Could not close auto position with no tokens');
        await journal.append(tx, { at, kind: 'EXIT_FAILED', book_id, position_id: id,
          payload: { mode: 'auto', reason: 'ZERO_TOKEN_BALANCE' } });
        return row;
      });
      if (closed) await publishPosition({ db }, 'position.closed', at, closed);
      return;
    }

    const settings = await deps.getSettings();
    const token = await createPositionReads(db).token(token_mint);
    if (token?.decimals == null) {
      await recordRetry('Token decimals are unavailable');
      return;
    }
    const amountRaw = amount.toFixed();
    let order: QuoteResult;
    let signed: Awaited<ReturnType<typeof signOrder>>;
    try {
      order = await jup.quote({ inputMint: token_mint, outputMint: USDC_MINT, taker: wallet,
        amountRaw, slippageBps: settings.slippage_bps });
      signed = await signOrder(order, amountRaw);
    } catch {
      await recordRetry('Could not quote or sign the burner sell order');
      return;
    }
    await submit(signed, order, token.decimals, settings, {
      bookId: book_id, mint: token_mint, side: 'sell', positionId: id, reason: exit_reason,
    }, async (tx) => Boolean(await lockUnsubmittedExit(tx, id)));
  }

  return { enterAuto, exitAuto };
}
