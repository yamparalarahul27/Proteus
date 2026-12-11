import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { preparedSignalSchema } from '../../src/contract/schemas.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { quoteOutput } from '../../src/execution/quote-output.js';

const bonk = { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6Jmikd5NopM1kpPB', symbol: 'BONK', decimals: 5 };

it('ALERT-008 names the token a buy receives and converts its raw amount with that token’s decimals', () => {
  expect(quoteOutput('buy', bonk, '208333333333')).toEqual({
    out_mint: bonk.mint, out_symbol: 'BONK', out_decimals: 5, out_ui_amount: '2083333.33333',
  });
});

it('ALERT-008 names USDC for a sell, whatever token is sold', () => {
  expect(quoteOutput('sell', bonk, '25000000')).toEqual({
    out_mint: USDC_MINT, out_symbol: 'USDC', out_decimals: 6, out_ui_amount: '25',
  });
});

it('ALERT-008 keeps every digit for zero decimals, large amounts and amounts under one unit', () => {
  expect(quoteOutput('buy', { ...bonk, decimals: 0 }, '208333333333').out_ui_amount).toBe('208333333333');
  expect(quoteOutput('buy', { ...bonk, decimals: 9 }, '18446744073709551615').out_ui_amount).toBe('18446744073.709551615');
  expect(quoteOutput('buy', { ...bonk, decimals: 9 }, '1').out_ui_amount).toBe('0.000000001');
  expect(quoteOutput('buy', bonk, '0').out_ui_amount).toBe('0');
});

it('ALERT-008 refuses unknown decimals or a non-integer raw amount instead of guessing', () => {
  expect(() => quoteOutput('buy', { ...bonk, decimals: null }, '208333333333')).toThrow();
  expect(() => quoteOutput('buy', { ...bonk, decimals: -1 }, '1')).toThrow();
  expect(() => quoteOutput('buy', bonk, '2.5')).toThrow();
  expect(() => quoteOutput('buy', bonk, '-1')).toThrow();
});

it('ALERT-008 the prepared-signal fixture states its output asset, and an older response still parses with unknown units', () => {
  const file = new URL('../../src/contract/fixtures/prepared-signal.json', import.meta.url);
  const fixture = JSON.parse(readFileSync(file, 'utf8'));
  const parsed = preparedSignalSchema.parse(fixture);
  expect(parsed.quote).toMatchObject({ out_amount: '208333333333', out_mint: bonk.mint, out_symbol: 'BONK',
    out_decimals: 5, out_ui_amount: '2083333.33333' });

  const older = { in_usd: fixture.quote.in_usd, out_amount: fixture.quote.out_amount, price_impact_pct: fixture.quote.price_impact_pct };
  expect(preparedSignalSchema.parse({ ...fixture, quote: older }).quote).toMatchObject({
    out_mint: null, out_symbol: null, out_decimals: null, out_ui_amount: null,
  });
});
