import { z } from 'zod';
import { ApiRequestError } from '../api/errors.js';
import type { Settings } from '../config/settings.js';
import type { PreparedSignal } from '../contract/api.js';
import type { Jupiter, QuoteResult } from '../data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { inspectSwapTransaction } from '../data/solana/signature.js';
import { withTransaction } from '../db/pool.js';
import { createPositionReads } from '../db/repos/position-reads.js';
import { readSignal, serializeSignal, type SignalRow } from '../db/repos/signals.js';
import { RiskRejectError } from '../lib/errors.js';
import { d, fmtPrice, fmtUsd, fromRaw, toRaw } from '../lib/money.js';
import { serializePosition } from '../positions/view.js';
import { checkEntryEligibility, entryRejection, quoteEntry, type EntryCheckDeps } from '../risk/checks.js';
import { completeAlert, failAlert, positiveRaw } from './alert-fill.js';
import { assertTransition, journalSignal, ownedSignal, publishSignal, signalConflict, transitionSignal, type SignalDeps } from './signals.js';

interface AlertDeps extends SignalDeps, Pick<EntryCheckDeps, 'health'> {
  jup: Jupiter;
  getSettings(): Settings | Promise<Settings>;
}

const submission = z.strictObject({
  request_id: z.string().min(1).max(256),
  signed_transaction: z.base64().max(4 * 1024),
});

function canPrepare(row: SignalRow, now: Date) {
  return (row.status === 'pending' || row.status === 'prepared') && row.expires_at > now;
}

function samePreparation(before: SignalRow, current: SignalRow) {
  return before.status === current.status && before.request_id === current.request_id &&
    before.prepared_message_hash === current.prepared_message_hash && before.updated_at.getTime() === current.updated_at.getTime();
}

function inspectQuote(quote: QuoteResult, wallet: string, amountRaw: string) {
  if (quote.transactionBase64 && quote.inAmountRaw === amountRaw && positiveRaw(quote.outAmountRaw)) {
    try {
      const transaction = inspectSwapTransaction(quote.transactionBase64);
      if (transaction.feePayer === wallet) return { messageHash: transaction.messageHash, base64: quote.transactionBase64 };
    } catch {
      // The upstream order did not contain a valid wire transaction.
    }
  }
  throw new RiskRejectError('QUOTE_FAILED');
}

export function createAlertExecution(deps: AlertDeps) {
  const { db, clock, jup, getSettings } = deps;
  const executing = new Set<string>();

  async function priceOrder(row: SignalRow, settings: Settings) {
    if (row.decimals === null) throw new RiskRejectError('QUOTE_FAILED');
    if (row.side === 'buy') {
      if (!row.entry_params || row.notional_usd === null) throw signalConflict();
      const target = { book: { id: row.book_id }, mode: 'alert' as const, wallet: row.wallet,
        candidate: { ...row.entry_params, token_mint: row.token_mint }, tokenDecimals: row.decimals };
      const ctx = { ...deps, settings };
      const eligibility = await checkEntryEligibility(ctx, target);
      if (!eligibility.ok) throw new RiskRejectError(eligibility.code);
      const notional = d(row.notional_usd);
      if (notional.gt(eligibility.notional)) {
        await entryRejection(ctx, target)('POT_FULL', 'Signal notional exceeds current live sizing');
        throw new RiskRejectError('POT_FULL');
      }
      const result = await quoteEntry(ctx, target, notional, row.wallet);
      if (!result.ok) throw new RiskRejectError(result.code);
      return { quote: result.quote, amountRaw: toRaw(notional, USDC_DECIMALS), inUsd: notional };
    }

    const position = row.position_id && await createPositionReads(db).byId(row.position_id);
    if (!position || position.wallet !== row.wallet || position.mode !== 'alert' || position.status !== 'closing' ||
        position.book_id !== row.book_id || position.token_mint !== row.token_mint) throw signalConflict();
    let quote: QuoteResult;
    try {
      quote = await jup.quote({ inputMint: row.token_mint, outputMint: USDC_MINT,
        amountRaw: position.qty_raw, taker: row.wallet, slippageBps: settings.slippage_bps });
    } catch {
      throw new RiskRejectError('QUOTE_FAILED');
    }
    return { quote, amountRaw: position.qty_raw, inUsd: fromRaw(position.qty_raw, row.decimals).times(position.last_price) };
  }

  async function prepare(id: string, wallet: string): Promise<PreparedSignal> {
    const row = ownedSignal(await readSignal(db, id), wallet);
    if (!canPrepare(row, clock.now())) throw signalConflict();
    const settings = await getSettings();

    let order: Awaited<ReturnType<typeof priceOrder>>;
    let wire: ReturnType<typeof inspectQuote>;
    try {
      order = await priceOrder(row, settings);
      wire = inspectQuote(order.quote, wallet, order.amountRaw);
    } catch (error) {
      if (row.status === 'prepared' && error instanceof RiskRejectError) {
        const rejected = await withTransaction(db, async (tx) => {
          const current = ownedSignal(await readSignal(tx, id, true), wallet);
          const now = clock.now();
          if (!canPrepare(current, now) || !samePreparation(row, current)) throw signalConflict();
          return transitionSignal(tx, deps, current, 'rejected', now, 'SIGNAL_REJECTED', error.code);
        });
        await publishSignal(deps, rejected, 'signal.updated');
      }
      throw error;
    }

    const { quote, inUsd } = order;
    const prepared = await withTransaction(db, async (tx) => {
      const current = ownedSignal(await readSignal(tx, id, true), wallet);
      const now = clock.now();
      if (!canPrepare(current, now) || !samePreparation(row, current)) throw signalConflict();
      if (current.status === 'pending') assertTransition(current.status, 'prepared');
      await tx.query(`
        UPDATE signals SET status = 'prepared', updated_at = $2, request_id = $3,
          quote_in_raw = $4, quote_out_raw = $5, quote_impact_pct = $6,
          prepared_message_hash = $7, prepared_decimals = $8, prepared_fee_usd = $9
        WHERE id = $1
      `, [id, now, quote.requestId, quote.inAmountRaw, quote.outAmountRaw, quote.priceImpactPct.toFixed(),
        wire.messageHash, row.decimals, d(settings.tx_fee_usd).toFixed()]);
      const updated = { ...current, status: 'prepared' as const, updated_at: now };
      await journalSignal(tx, deps, updated, now, 'SIGNAL_PREPARED');
      return updated;
    });
    await publishSignal(deps, prepared, 'signal.updated');
    return {
      signal_id: id, request_id: quote.requestId, transaction: wire.base64, expires_at: prepared.expires_at.toISOString(),
      quote: { in_usd: fmtUsd(inUsd), out_amount: quote.outAmountRaw, price_impact_pct: fmtPrice(quote.priceImpactPct) },
    };
  }

  async function submit(id: string, wallet: string, input: unknown) {
    const row = ownedSignal(await readSignal(db, id), wallet);
    const parsed = submission.safeParse(input);
    if (!parsed.success) throw new ApiRequestError('BAD_REQUEST', 'Invalid swap submission');
    const { request_id, signed_transaction } = parsed.data;
    if (row.status !== 'prepared' || row.request_id !== request_id || row.expires_at <= clock.now()) throw signalConflict();

    let wire: ReturnType<typeof inspectSwapTransaction>;
    try {
      wire = inspectSwapTransaction(signed_transaction);
    } catch {
      throw new ApiRequestError('BAD_REQUEST', 'Invalid signed transaction');
    }
    if (wire.feePayer !== wallet) throw new ApiRequestError('FORBIDDEN', 'Transaction fee payer must be the signal wallet');
    if (wire.messageHash !== row.prepared_message_hash) throw signalConflict();
    const signature = wire.signedByFeePayer();
    if (!signature) throw new ApiRequestError('BAD_REQUEST', 'Invalid wallet transaction signature');

    let submitted: SignalRow;
    try {
      submitted = await withTransaction(db, async (tx) => {
        const current = ownedSignal(await readSignal(tx, id, true), wallet);
        const now = clock.now();
        if (current.status !== 'prepared' || !samePreparation(row, current) || current.expires_at <= now) throw signalConflict();
        await tx.query('UPDATE signals SET tx_signature = $2 WHERE id = $1', [id, signature]);
        return transitionSignal(tx, deps, { ...current, tx_signature: signature }, 'submitted', now, 'SIGNAL_SUBMITTED');
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'constraint' in error &&
          error.constraint === 'signals_one_per_signature') throw signalConflict();
      throw error;
    }

    executing.add(id);
    const pending = { signal: serializeSignal(submitted) };
    try {
      await publishSignal(deps, submitted, 'signal.updated');
      let result: Awaited<ReturnType<Jupiter['execute']>>;
      try {
        result = await jup.execute({ requestId: request_id, signedTransactionBase64: signed_transaction });
      } catch {
        return pending;
      }
      if (result?.status === 'Failed') {
        await failAlert(deps, submitted, 'EXECUTE_FAILED');
        throw new ApiRequestError('EXECUTE_FAILED', 'Jupiter reported that the swap failed');
      }
      if (result?.status !== 'Success' || result.signature !== signature ||
          !positiveRaw(result.inputAmountRaw) || !positiveRaw(result.outputAmountRaw)) return pending;

      const filled = await completeAlert(deps, submitted, { inRaw: result.inputAmountRaw, outRaw: result.outputAmountRaw });
      if (filled) {
        return { signal: serializeSignal(filled.signal), position: serializePosition({
          ...filled.position, token: { mint: row.token_mint, symbol: row.symbol,
            name: row.name, decimals: row.prepared_decimals },
        }) };
      }
      const current = await readSignal(db, id);
      const position = current?.status === 'filled' && current.position_id
        ? await createPositionReads(db).byId(current.position_id) : null;
      return current && position ? { signal: serializeSignal(current), position: serializePosition(position) } : pending;
    } catch (error) {
      if (error instanceof ApiRequestError) throw error;
      // A confirmed swap can outlive a transient database write failure.
      return pending;
    } finally {
      executing.delete(id);
    }
  }

  return { prepare, submit, isExecuting: (id: string) => executing.has(id) };
}
