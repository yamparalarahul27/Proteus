import type { Decimal } from 'decimal.js';
import type { Pool } from 'pg';
import type { Candidate, EntryParams } from '../books/recipes/index.js';
import { lockKillSwitch, type Settings } from '../config/settings.js';
import { sanitizeSourceError } from '../data/health.js';
import type { Jupiter, QuoteResult } from '../data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { withTransaction } from '../db/pool.js';
import type { Book } from '../db/repos/books.js';
import { createPositionsRepo, type PositionRow } from '../db/repos/positions.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { ConfigError, ExternalDataError, RiskRejectError } from '../lib/errors.js';
import { newId } from '../lib/id.js';
import { d, fromRaw } from '../lib/money.js';
import { publishPosition, type PositionEvents } from '../positions/events.js';
import { appendEntryRejection, killSwitchRejection } from '../risk/checks.js';
import { buyFill, sellFill } from './fill-math.js';

interface PaperContext extends PositionEvents {
  db: Pool;
  clock: Clock;
  settings: Pick<Settings, 'tx_fee_usd'>;
  journal: { append: typeof append };
}

const hourMs = 3_600_000;

export async function enterPaper(ctx: PaperContext, { book, candidate, notional, quote, token }: {
  book: Pick<Book, 'id'>;
  candidate: Pick<Candidate, 'token_mint'> & EntryParams;
  notional: Decimal;
  quote: QuoteResult;
  token: { decimals: number | null };
}) {
  if (token.decimals === null) throw new ConfigError('Token decimals are unavailable for paper entry');

  const at = ctx.clock.now();
  const { token_mint, stop_pct, trail_trigger_pct, trail_pct, max_hold_hours } = candidate;
  const txFeeUsd = d(ctx.settings.tx_fee_usd);
  const { qtyRaw, entryCostUsd, entryPrice } = buyFill({
    notional, outAmountRaw: quote.outAmountRaw, decimals: token.decimals, txFeeUsd,
  });
  const stopPrice = entryPrice.times(d(1).minus(d(stop_pct).div(100)));
  const id = newId('pos', at);
  const impactPct = quote.priceImpactPct.toFixed();
  const position = await withTransaction(ctx.db, async (tx) => {
    if (await lockKillSwitch(tx)) {
      await appendEntryRejection(tx, ctx.journal, { book, candidate, mode: 'paper', wallet: null }, killSwitchRejection, at);
      return null;
    }
    const positions = createPositionsRepo(tx);
    const row = await positions.insertPosition({
      id, book_id: book.id, mode: 'paper', wallet: null, token_mint, qty_raw: qtyRaw,
      entry_cost_usd: entryCostUsd.toFixed(), entry_price: entryPrice.toFixed(), stop_price: stopPrice.toFixed(),
      trail_trigger_pct: d(trail_trigger_pct).toFixed(), trail_pct: d(trail_pct).toFixed(),
      opened_at: at, closes_by: new Date(at.getTime() + max_hold_hours * hourMs),
    });
    await positions.insertFill({
      position_id: id, side: 'buy', in_mint: USDC_MINT, out_mint: token_mint, in_amount_raw: quote.inAmountRaw,
      out_amount_raw: qtyRaw, usd_value: fromRaw(quote.inAmountRaw, USDC_DECIMALS).toFixed(), price_impact_pct: impactPct,
      fee_usd: txFeeUsd.toFixed(), tx_signature: null, at,
    });
    await ctx.journal.append(tx, {
      at, kind: 'ENTRY_FILLED', book_id: book.id, position_id: id,
      payload: { mode: 'paper', token_mint, qty_raw: qtyRaw, cost_usd: row.entry_cost_usd,
        price: row.entry_price, impact_pct: impactPct, tx_signature: null },
    });
    return row;
  });

  if (!position) throw new RiskRejectError('KILL_SWITCH');
  await publishPosition(ctx, 'position.opened', at, position, impactPct);
  return position;
}

export async function exitPaper(
  ctx: PaperContext & { jup: Pick<Jupiter, 'quote'>; settings: Pick<Settings, 'tx_fee_usd' | 'slippage_bps'> },
  position: PositionRow, decimals: number | null,
): Promise<void> {
  const { id, book_id, token_mint, qty_raw, entry_cost_usd } = position;
  let quote: QuoteResult;
  try {
    if (decimals === null) throw new ConfigError('Token decimals are unavailable for paper exit');
    quote = await ctx.jup.quote({
      inputMint: token_mint, outputMint: USDC_MINT, amountRaw: qty_raw, slippageBps: ctx.settings.slippage_bps,
    });
    if (!d(quote.outAmountRaw).gt(0)) throw new ExternalDataError('Jupiter sell quote has no output amount');
  } catch (error) {
    const detail = error instanceof Error && error.message ? error.message : 'Jupiter sell quote failed';
    const at = ctx.clock.now();
    await withTransaction(ctx.db, async (tx) => {
      if (!await createPositionsRepo(tx).lockActive(id, 'closing')) return;
      await ctx.journal.append(tx, {
        at, kind: 'EXIT_RETRY', book_id, position_id: id, payload: { error: sanitizeSourceError(detail) },
      });
    });
    return;
  }

  const at = ctx.clock.now();
  const txFeeUsd = d(ctx.settings.tx_fee_usd);
  const { proceedsUsd, exitPrice, pnlUsd } = sellFill({
    outAmountRaw: quote.outAmountRaw, qtyRaw: qty_raw, decimals, entryCostUsd: entry_cost_usd, txFeeUsd,
  });
  const closed = await withTransaction(ctx.db, async (tx) => {
    const positions = createPositionsRepo(tx);
    const row = await positions.closePosition(id, {
      exit_proceeds_usd: proceedsUsd.toFixed(), exit_price: exitPrice.toFixed(), closed_at: at, pnl_usd: pnlUsd.toFixed(),
    });
    if (!row) return null;

    await positions.insertFill({
      position_id: id, side: 'sell', in_mint: token_mint, out_mint: USDC_MINT, in_amount_raw: qty_raw,
      out_amount_raw: quote.outAmountRaw, usd_value: fromRaw(quote.outAmountRaw, USDC_DECIMALS).toFixed(),
      price_impact_pct: quote.priceImpactPct.toFixed(), fee_usd: txFeeUsd.toFixed(), tx_signature: null, at,
    });
    await ctx.journal.append(tx, {
      at, kind: 'EXIT_FILLED', book_id, position_id: id,
      payload: { mode: 'paper', proceeds_usd: row.exit_proceeds_usd, price: row.exit_price,
        pnl_usd: row.pnl_usd, tx_signature: null },
    });
    return row;
  });

  if (closed) await publishPosition(ctx, 'position.closed', at, closed);
}
