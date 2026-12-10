import { lockKillSwitch } from '../config/settings.js';
import type { Jupiter, QuoteResult } from '../data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { inspectSwapTransaction } from '../data/solana/signature.js';
import { withTransaction } from '../db/pool.js';
import { createPositionsRepo, type PositionRow } from '../db/repos/positions.js';
import { readSignal, type SignalRow } from '../db/repos/signals.js';
import { RiskRejectError } from '../lib/errors.js';
import { newId } from '../lib/id.js';
import { d, fromRaw } from '../lib/money.js';
import { appendExitTriggered, publishPosition, type PositionEvents } from '../positions/events.js';
import { buyFill, sellFill } from './fill-math.js';
import { publishSignal, transitionSignal, type SignalDeps } from './signals.js';

interface Amounts {
  inRaw: string;
  outRaw: string;
}

export type LiveSettlementDeps = SignalDeps & { notifyPosition?: PositionEvents['notify'] };

function positiveRaw(amount: unknown): amount is string {
  return typeof amount === 'string' && /^\d{1,40}$/.test(amount) && d(amount).gt(0);
}

export function inspectQuote(quote: QuoteResult, wallet: string, amountRaw: string) {
  if (quote.transactionBase64 && quote.inAmountRaw === amountRaw && positiveRaw(quote.outAmountRaw)) {
    try {
      const transaction = inspectSwapTransaction(quote.transactionBase64);
      if (transaction.feePayer === wallet) return { ...transaction, base64: quote.transactionBase64 };
    } catch {
      // The upstream order did not contain a valid wire transaction.
    }
  }
  throw new RiskRejectError('QUOTE_FAILED');
}

export async function completeLive(deps: LiveSettlementDeps, submitted: SignalRow, amounts: Amounts) {
  const { db, clock, journal } = deps;
  const settled = await withTransaction(db, async (tx) => {
    const autoBuy = submitted.mode === 'auto' && submitted.side === 'buy';
    const killSwitchOn = autoBuy && await lockKillSwitch(tx);
    const row = await readSignal(tx, submitted.id, true);
    if (!row || row.status !== 'submitted' || row.tx_signature !== submitted.tx_signature) return null;
    const { mode, prepared_decimals: decimals, prepared_fee_usd: fee, quote_impact_pct: impact, tx_signature: signature } = row;
    if (decimals === null || fee === null || impact === null || !signature ||
        !positiveRaw(amounts.inRaw) || !positiveRaw(amounts.outRaw)) {
      throw new Error('Submitted signal lacks fill data');
    }

    const at = clock.now();
    const positions = createPositionsRepo(tx);
    const privacy = mode === 'alert' ? { private_wallet: row.wallet } : {};
    const buying = row.side === 'buy';
    const usdValue = fromRaw(buying ? amounts.inRaw : amounts.outRaw, USDC_DECIMALS);
    let position: PositionRow;
    if (buying) {
      const params = row.entry_params;
      if (!params) throw new Error('Buy signal lacks entry parameters');
      const { qtyRaw, entryCostUsd, entryPrice } = buyFill({
        notional: usdValue, outAmountRaw: amounts.outRaw, decimals, txFeeUsd: fee,
      });
      const stopPrice = entryPrice.times(d(1).minus(d(params.stop_pct).div(100)));
      position = await positions.insertPosition({
        id: newId('pos', at), book_id: row.book_id, wallet: row.wallet, mode, token_mint: row.token_mint,
        qty_raw: qtyRaw, entry_cost_usd: entryCostUsd.toFixed(), entry_price: entryPrice.toFixed(),
        stop_price: stopPrice.toFixed(), trail_trigger_pct: d(params.trail_trigger_pct).toFixed(),
        trail_pct: d(params.trail_pct).toFixed(), opened_at: at,
        closes_by: new Date(at.getTime() + params.max_hold_hours * 3_600_000),
      });
      await journal.append(tx, {
        at, kind: 'ENTRY_FILLED', book_id: row.book_id, position_id: position.id, ...privacy,
        payload: { mode, token_mint: row.token_mint, qty_raw: qtyRaw, cost_usd: position.entry_cost_usd,
          price: position.entry_price, impact_pct: impact, tx_signature: signature },
      });
      if (autoBuy && (killSwitchOn || row.kill_requested)) {
        const closing = await positions.setClosing(position.id, 'KILL', position.last_price);
        if (!closing) throw new Error('Could not close killed auto entry');
        position = closing;
        await appendExitTriggered(tx, journal, position, at);
      }
    } else {
      const current = row.position_id ? await positions.lockActive(row.position_id, 'closing') : null;
      if (!current || current.mode !== mode || current.wallet !== row.wallet ||
          current.book_id !== row.book_id || current.token_mint !== row.token_mint) {
        throw new Error('Sell signal lacks a matching closing position');
      }
      const { proceedsUsd, exitPrice, pnlUsd } = sellFill({
        outAmountRaw: amounts.outRaw, qtyRaw: amounts.inRaw, decimals, txFeeUsd: fee, entryCostUsd: current.entry_cost_usd,
      });
      const closed = await positions.closePosition(current.id, {
        exit_proceeds_usd: proceedsUsd.toFixed(), exit_price: exitPrice.toFixed(), closed_at: at, pnl_usd: pnlUsd.toFixed(),
      });
      if (!closed) throw new Error('Could not close live position');
      position = closed;
      await journal.append(tx, {
        at, kind: 'EXIT_FILLED', book_id: row.book_id, position_id: position.id, ...privacy,
        payload: { mode, proceeds_usd: position.exit_proceeds_usd, price: position.exit_price,
          pnl_usd: position.pnl_usd, tx_signature: signature },
      });
    }

    await positions.insertFill({
      position_id: position.id, side: row.side, in_mint: buying ? USDC_MINT : row.token_mint,
      out_mint: buying ? row.token_mint : USDC_MINT, in_amount_raw: amounts.inRaw, out_amount_raw: amounts.outRaw,
      usd_value: usdValue.toFixed(), price_impact_pct: impact, fee_usd: fee, tx_signature: signature, at,
    });
    if (buying) await tx.query('UPDATE signals SET position_id = $2 WHERE id = $1', [row.id, position.id]);
    const signal = await transitionSignal(tx, deps, { ...row, position_id: position.id }, 'filled', at, 'SIGNAL_FILLED');
    return { signal, position, at, buying, impact };
  });
  if (!settled) return null;

  await publishSignal(deps, settled.signal, 'signal.updated');
  await publishPosition({ db, notify: deps.notifyPosition }, settled.buying ? 'position.opened' : 'position.closed',
    settled.at, settled.position, settled.impact);
  return settled;
}

export async function failLive(deps: SignalDeps, submitted: SignalRow, reason: string) {
  const failed = await withTransaction(deps.db, async (tx) => {
    const row = await readSignal(tx, submitted.id, true);
    if (!row || row.status !== 'submitted' || row.tx_signature !== submitted.tx_signature) return null;
    return transitionSignal(tx, deps, row, 'failed', deps.clock.now(), 'SIGNAL_FAILED', reason);
  });
  if (failed) await publishSignal(deps, failed, 'signal.updated');
  return failed;
}

export function createSubmittedExecution(deps: LiveSettlementDeps & { jup: Pick<Jupiter, 'execute'> }) {
  const executing = new Map<string, number>();

  return {
    isExecuting: (id: string) => executing.has(id),
    async submit(id: string, signedTransactionBase64: string, claim: () => Promise<SignalRow | null>) {
      executing.set(id, (executing.get(id) ?? 0) + 1);
      try {
        const row = await claim();
        if (!row) return null;
        const pending = { status: 'submitted' as const, signal: row };
        try {
          await publishSignal(deps, row, 'signal.updated');
          if (!row.request_id) throw new Error('Submitted signal lacks a request ID');
          const result = await deps.jup.execute({ requestId: row.request_id, signedTransactionBase64 });
          if (result?.status === 'Failed') {
            const failed = await failLive(deps, row, 'EXECUTE_FAILED');
            return failed ? { status: 'failed' as const, signal: failed } : pending;
          }
          if (result?.status !== 'Success' || result.signature !== row.tx_signature ||
              !positiveRaw(result.inputAmountRaw) || !positiveRaw(result.outputAmountRaw)) return pending;
          const filled = await completeLive(deps, row, { inRaw: result.inputAmountRaw, outRaw: result.outputAmountRaw });
          return filled ? { ...filled, status: 'filled' as const } : pending;
        } catch {
          // Reconciliation can settle an ambiguous swap or recover a confirmed swap after a database failure.
          return pending;
        }
      } finally {
        const remaining = (executing.get(id) ?? 1) - 1;
        if (remaining) executing.set(id, remaining);
        else executing.delete(id);
      }
    },
  };
}
