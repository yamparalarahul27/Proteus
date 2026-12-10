import { z } from 'zod';
import { d } from '../../lib/money.js';
import { avgDailyRangePct, meanLast } from '../helpers.js';
import { entryParamsSchema, toCandidate, type Candidate, type RecipeInput } from './index.js';

export const id = 'calm-rise';
export const description = 'In a rising market, buys the calmest third of safe tokens trading above their 3-day average, with an 8% stop, a 12% trailing stop after a 15% gain, and a 7-day hold limit.';

export const paramsSchema = entryParamsSchema.extend({
  calm_days: z.int().positive(),
  avg_days: z.int().positive(),
  calm_fraction: z.number().min(0).max(1),
});

export function run({ tokens, regime, params }: RecipeInput<z.infer<typeof paramsSchema>>): Candidate[] {
  if (regime !== 'RISK_ON') return [];

  const ranked = tokens.flatMap((token) => {
    const range = avgDailyRangePct(token.candles, params.calm_days);
    return range === null ? [] : [{ token, range }];
  }).sort((a, b) => a.range.cmp(b.range));

  const calmCount = d(params.calm_fraction).times(ranked.length).ceil().toNumber();
  return ranked.slice(0, calmCount).flatMap(({ token, range }) => {
    const meanClose = meanLast(token.candles, params.avg_days, ({ close }) => close);
    return meanClose !== null && token.pool.price_usd.gt(meanClose) ? [toCandidate(token, params, range)] : [];
  });
}
