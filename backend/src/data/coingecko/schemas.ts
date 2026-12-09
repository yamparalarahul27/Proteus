import { z } from 'zod';
import { d } from '../../lib/money.js';

const decimal = z.union([z.number(), z.string().trim().regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i)])
  .transform(d)
  .refine((value) => value.isFinite());
const natural = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
const relationship = z.object({ data: z.object({ id: z.string().min(1) }) });

function epochDate(msPerUnit: number) {
  return natural.transform((time) => new Date(time * msPerUnit)).refine((date) => Number.isFinite(date.getTime()));
}

const pool = z.object({
  attributes: z.object({
    address: z.string().min(1),
    name: z.string(),
    pool_created_at: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    reserve_in_usd: decimal,
    base_token_price_usd: decimal,
    volume_usd: z.object({ h24: decimal }),
    price_change_percentage: z.object({ h24: decimal.nullable() }),
  }),
  relationships: z.object({ base_token: relationship, quote_token: relationship, dex: relationship }),
});

const includedToken = z.object({
  type: z.literal('token'),
  attributes: z.object({
    address: z.string().min(1),
    symbol: z.string(),
    name: z.string(),
    decimals: natural.nullable(),
  }),
});

const otherResource = z.object({ type: z.string().refine((type) => type !== 'token') });

export const poolsSchema = z.object({
  data: z.array(pool),
  included: z.array(z.union([includedToken, otherResource])).default([]),
});

export const poolOhlcvSchema = z.object({
  data: z.object({
    attributes: z.object({ ohlcv_list: z.array(z.tuple([epochDate(1_000), decimal, decimal, decimal, decimal, decimal])) }),
  }),
});

export const tokenPricesSchema = z.object({
  data: z.object({ attributes: z.object({ token_prices: z.record(z.string(), decimal.nullable()) }) }),
});

export const solMarketChartSchema = z.object({ prices: z.array(z.tuple([epochDate(1), decimal])) });
