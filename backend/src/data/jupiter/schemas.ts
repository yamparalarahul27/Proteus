import { z } from 'zod';
import { d } from '../../lib/money.js';

type ImpactField = 'priceImpact' | 'priceImpactPct';

/** Returns the signed impact in percentage points. Negative values are adverse.
 * Swap v2 priceImpact and explicit percent strings already use percentage points.
 * The legacy priceImpactPct ratio is multiplied by 100.
 */
export function normalizeImpact(raw: string | number, fieldName: ImpactField) {
  const value = typeof raw === 'string' ? raw.trim() : String(raw);
  if (value.endsWith('%')) return d(value.slice(0, -1));
  const impact = d(value);
  return fieldName === 'priceImpactPct' ? impact.times(100) : impact;
}

const amount = z.string().regex(/^\d+$/);
const impact = z.union([
  z.number(),
  z.string().trim().regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i)
    .refine((value) => d(value.replace(/%$/, '')).isFinite()),
]);

export const orderSchema = z.object({
  requestId: z.string().min(1),
  inAmount: amount,
  outAmount: amount,
  priceImpact: impact.optional(),
  priceImpactPct: impact.optional(),
  transaction: z.base64().nullish(),
}).transform(({ priceImpact, priceImpactPct, ...order }, ctx) => {
  if (priceImpact !== undefined) return { ...order, priceImpactPct: normalizeImpact(priceImpact, 'priceImpact') };
  if (priceImpactPct !== undefined) return { ...order, priceImpactPct: normalizeImpact(priceImpactPct, 'priceImpactPct') };
  ctx.addIssue({ code: 'custom', message: 'Missing price impact' });
  return z.NEVER;
});

export const executeSchema = z.object({
  status: z.enum(['Success', 'Failed']),
  signature: z.string().nullish(),
  inputAmountResult: amount.nullish(),
  outputAmountResult: amount.nullish(),
  error: z.string().nullish(),
});
