import { z } from 'zod';
import { avgVolume, changePct } from '../helpers.js';
import { entryParamsSchema, toCandidate, type Candidate, type RecipeInput } from './index.js';

export const id = 'steady-climber';
export const description = 'In a rising market, buys safe tokens up over 1 and 7 days with rising volume, with a 10% stop, a 15% trailing stop after a 20% gain, and a 3-day hold limit.';

export const paramsSchema = entryParamsSchema.extend({
  lookback_days: z.int().positive(),
});

export function run({ tokens, regime, params }: RecipeInput<z.infer<typeof paramsSchema>>): Candidate[] {
  if (regime !== 'RISK_ON') return [];

  return tokens.flatMap((token) => {
    const { pool, candles } = token;
    if (candles.length <= params.lookback_days || !pool.price_change_24h_pct?.gt(0)) return [];
    const change = changePct(candles, params.lookback_days);
    const volume = avgVolume(candles, params.lookback_days);
    if (change === null || !change.gt(0) || volume === null || !pool.volume_24h_usd.gt(volume)) return [];
    return [toCandidate(token, params, change)];
  }).sort((a, b) => b.rank_value.cmp(a.rank_value));
}
