import type { Decimal } from 'decimal.js';
import { USDC_DECIMALS } from '../data/solana/constants.js';
import { d, fromRaw } from '../lib/money.js';

interface FillInput {
  outAmountRaw: string;
  decimals: number;
  txFeeUsd: Decimal.Value;
}

export function buyFill({ notional, outAmountRaw, decimals, txFeeUsd }: FillInput & { notional: Decimal.Value }) {
  const qtyUi = fromRaw(outAmountRaw, decimals);
  const entryCostUsd = d(notional).plus(txFeeUsd);
  const entryPrice = entryCostUsd.div(qtyUi);
  return { qtyRaw: outAmountRaw, qtyUi, entryCostUsd, entryPrice };
}

export function sellFill({ outAmountRaw, qtyRaw, decimals, entryCostUsd, txFeeUsd }: FillInput & {
  qtyRaw: string;
  entryCostUsd: Decimal.Value;
}) {
  const proceedsUsd = fromRaw(outAmountRaw, USDC_DECIMALS).minus(txFeeUsd);
  const exitPrice = proceedsUsd.div(fromRaw(qtyRaw, decimals));
  const pnlUsd = proceedsUsd.minus(entryCostUsd);
  return { proceedsUsd, exitPrice, pnlUsd };
}
