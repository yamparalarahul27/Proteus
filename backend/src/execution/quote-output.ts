import { USDC_DECIMALS, USDC_MINT } from '../data/solana/constants.js';
import { fromRaw } from '../lib/money.js';

export interface QuoteOutput {
  out_mint: string;
  out_symbol: string;
  out_decimals: number;
  /** `out_amount` in whole units, as an exact decimal string. */
  out_ui_amount: string;
}

interface Token { mint: string; symbol: string; decimals: number | null }

/**
 * The asset a prepared swap pays out. A buy receives the signal's token and a
 * sell receives USDC, so the raw output is scaled with that asset's decimals.
 * Unknown decimals or a malformed raw amount throw rather than guess a unit.
 */
export function quoteOutput(side: 'buy' | 'sell', token: Token, outRaw: string): QuoteOutput {
  const asset = side === 'buy' ? token : { mint: USDC_MINT, symbol: 'USDC', decimals: USDC_DECIMALS };
  const { decimals } = asset;
  if (decimals === null || !Number.isInteger(decimals) || decimals < 0) throw new Error('Quote output has unknown decimals');
  if (!/^\d+$/.test(outRaw)) throw new Error('Quote output is not a raw integer amount');
  return {
    out_mint: asset.mint, out_symbol: asset.symbol, out_decimals: decimals,
    out_ui_amount: fromRaw(outRaw, decimals).toFixed(),
  };
}
