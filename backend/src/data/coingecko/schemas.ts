import { z } from 'zod';
import { d } from '../../lib/money.js';

const decimal = z.union([z.number(), z.string().trim().regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i)])
  .transform(d)
  .refine((value) => value.isFinite());
const natural = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
const identifier = z.string().trim().min(1);
const relationship = z.object({ data: z.object({ id: identifier.refine((id) => id !== 'solana_') }) });
const optionalValue = z.unknown().optional();

function epochDate(msPerUnit: number) {
  return natural.transform((time) => new Date(time * msPerUnit)).refine((date) => Number.isFinite(date.getTime()));
}

export const poolItemSchema = z.object({
  id: optionalValue,
  attributes: z.object({
    address: identifier,
    name: optionalValue,
    pool_created_at: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    reserve_in_usd: decimal.refine((value) => value.gte(0)),
    base_token_price_usd: decimal.refine((value) => value.gt(0)),
    volume_usd: optionalValue,
    price_change_percentage: optionalValue,
  }),
  relationships: z.object({ base_token: relationship, quote_token: optionalValue, dex: optionalValue }),
});

export const includedResourceSchema = z.object({ type: z.string() });

export const includedTokenSchema = z.object({
  type: z.literal('token'),
  attributes: z.object({
    address: identifier,
    symbol: z.string(),
    name: z.string(),
    decimals: optionalValue,
    image_url: optionalValue,
  }),
});

const MAX_IMAGE_URL_LENGTH = 2048;

/** A token logo is kept only as a well-formed https URL; anything else is no image. */
export function tokenImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > MAX_IMAGE_URL_LENGTH) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export const poolNameSchema = z.string().nullish();
export const poolMetricSchema = z.object({ h24: decimal.nullish() }).nullish();
export const optionalRelationshipSchema = relationship.nullish();
export const tokenDecimalsSchema = natural.nullish();

export const poolsEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
  included: z.array(z.unknown()).default([]),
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
