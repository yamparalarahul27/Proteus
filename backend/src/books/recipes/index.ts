import type { Decimal } from 'decimal.js';
import { z } from 'zod';
import type { Candle } from '../../data/coingecko/client.js';
import type { MainPool } from '../../db/repos/screen.js';
import type { RegimeState } from '../../regime/regime.js';

export const entryParamsSchema = z.object({
  stop_pct: z.number(),
  trail_trigger_pct: z.number(),
  trail_pct: z.number(),
  max_hold_hours: z.number(),
});

export type EntryParams = z.infer<typeof entryParamsSchema>;

export interface RecipeToken {
  token_mint: string;
  pool: MainPool;
  candles: readonly Candle[];
}

export interface RecipeInput<Params extends EntryParams> {
  tokens: readonly RecipeToken[];
  regime: RegimeState;
  params: Params;
}

export interface Candidate extends EntryParams {
  token_mint: string;
  pool: MainPool;
  rank_value: Decimal;
}

export function toCandidate(
  { token_mint, pool }: RecipeToken,
  { stop_pct, trail_trigger_pct, trail_pct, max_hold_hours }: EntryParams,
  rank_value: Decimal,
): Candidate {
  return { token_mint, pool, stop_pct, trail_trigger_pct, trail_pct, max_hold_hours, rank_value };
}
