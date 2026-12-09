import { z } from 'zod';
import { d } from '../../lib/money.js';
import { entryParamsSchema, toCandidate, type Candidate, type RecipeInput } from './index.js';

export const id = 'trending-control';
export const description = 'Buys the top 5 trending safe tokens with no market filter. 10% stop, 3 days max. The yardstick the other books must beat.';

export const paramsSchema = entryParamsSchema.extend({
  top_n: z.int().nonnegative(),
});

export function run({ tokens, params }: RecipeInput<z.infer<typeof paramsSchema>>): Candidate[] {
  return tokens.flatMap((token) => {
    const rank = token.pool.trending_rank;
    return rank === null ? [] : [toCandidate(token, params, d(rank))];
  }).sort((a, b) => a.rank_value.cmp(b.rank_value)).slice(0, params.top_n);
}
