import { USDC_MINT } from '../../src/data/solana/constants.js';
import { withTransaction } from '../../src/db/pool.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { db } from './db.js';

export const opened = new Date('2026-12-10T22:00:00.000Z');
export const trigger = new Date('2026-12-10T23:59:52.000Z');
export const fill = new Date('2026-12-11T00:00:25.000Z');

interface StopSeed {
  id: string;
  book?: string;
  mode?: 'paper' | 'alert' | 'auto';
  wallet?: string | null;
  reason?: 'STOP' | 'TRAIL' | 'TIME';
  /** null: no trigger event. */
  triggeredAt?: Date | null;
  /** null: the position is still closing. */
  closedAt?: Date | null;
  /** Sell quote output in raw USDC. null: closed without a sell fill or EXIT_FILLED event. */
  outRaw?: string | null;
  retries?: number;
}

/**
 * Seeds one position as the paper engine records it: 1000 tokens (6 decimals) bought for $100 including a $0.01
 * modeled fee, a $0.09 stop, and a full-size sell with a $0.02 fee. The default 87 USDC quote is $3.01 over budget.
 */
export async function seedStop({
  id, book = 'trending-control', mode = 'paper', wallet = null, reason = 'STOP',
  triggeredAt = trigger, closedAt = fill, outRaw = '87000000', retries = 0,
}: StopSeed) {
  const mint = `mint-${id}`;
  const qtyRaw = '1000000000';
  const net = closedAt && outRaw ? d(outRaw).div(1_000_000).minus('0.02') : null;
  const proceeds = closedAt ? net ?? d(88) : null;
  await db.query(`
    INSERT INTO tokens (mint, symbol, name, decimals, first_seen_at, last_seen_at) VALUES ($1, $2, $2, 6, $3, $3)
  `, [mint, id.toUpperCase(), opened]);
  await db.query(`
    INSERT INTO positions (id, book_id, mode, wallet, token_mint, status, qty_raw, entry_cost_usd, entry_price,
      stop_price, trail_trigger_pct, trail_pct, high_price, last_price, last_price_at, opened_at, closes_by,
      exit_reason, exit_proceeds_usd, exit_price, closed_at, pnl_usd)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 100, 0.1, 0.09, 15, 12, 0.1, 0.088, $8, $9, $10, $11, $12, $13, $14, $15)
  `, [id, book, mode, wallet, mint, closedAt ? 'closed' : 'closing', qtyRaw, triggeredAt ?? opened, opened,
    new Date(opened.getTime() + 48 * 3_600_000), reason, proceeds?.toFixed() ?? null,
    proceeds?.div(1000).toFixed() ?? null, closedAt, proceeds?.minus(100).toFixed() ?? null]);

  const fillRow = `INSERT INTO fills (position_id, side, in_mint, out_mint, in_amount_raw, out_amount_raw, usd_value,
    price_impact_pct, fee_usd, at) VALUES ($1, $2, $3, $4, $5, $6, $7, -0.4, $8, $9)`;
  await db.query(fillRow, [id, 'buy', USDC_MINT, mint, '99990000', qtyRaw, '99.99', '0.01', opened]);
  if (net && closedAt) {
    await db.query(fillRow, [id, 'sell', mint, USDC_MINT, qtyRaw, outRaw, d(outRaw!).div(1_000_000).toFixed(), '0.02', closedAt]);
  }

  const scope = { book_id: book, position_id: id, private_wallet: mode === 'alert' ? wallet : null };
  const modeTag = mode === 'paper' ? {} : { mode };
  const rows = await withTransaction(db, async (tx) => {
    const seqs: Record<string, number> = {};
    const add = async (kind: string, at: Date, payload: Record<string, unknown>) => {
      seqs[kind] = Number((await append(tx, { ...scope, at, kind, payload })).seq);
    };
    await add('ENTRY_FILLED', opened, { mode, token_mint: mint, qty_raw: qtyRaw, cost_usd: '100', price: '0.1' });
    if (triggeredAt) await add('EXIT_TRIGGERED', triggeredAt, { reason, price: '0.088', ...modeTag });
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      await add('EXIT_RETRY', new Date((triggeredAt ?? opened).getTime() + attempt * 1000), { error: 'Quote request timed out' });
    }
    if (net && closedAt) {
      await add('EXIT_FILLED', closedAt, { mode, proceeds_usd: net.toFixed(), price: net.div(1000).toFixed(),
        pnl_usd: net.minus(100).toFixed(), tx_signature: null });
    }
    return seqs;
  });
  return { id, mint, triggerSeq: rows.EXIT_TRIGGERED, fillSeq: rows.EXIT_FILLED };
}
