import type { Decimal } from 'decimal.js';
import type { z } from 'zod';
import { schemaIssues, type SchemaIssue } from './diagnostics.js';
import {
  includedResourceSchema, includedTokenSchema, optionalRelationshipSchema, poolItemSchema,
  poolMetricSchema, poolNameSchema, tokenDecimalsSchema, tokenImageUrl, type poolsEnvelopeSchema,
} from './schemas.js';

export interface PoolRecord {
  address: string;
  network?: string;
  pagePosition?: number;
  tokenMint: string;
  tokenSymbol: string;
  tokenName: string;
  tokenDecimals: number | null;
  tokenImageUrl: string | null;
  quoteMint: string | null;
  dex: string | null;
  name: string | null;
  liquidityUsd: Decimal;
  volume24hUsd: Decimal | null;
  priceUsd: Decimal;
  priceChange24hPct: Decimal | null;
  poolCreatedAt: Date;
}

export interface PoolList {
  pools: PoolRecord[];
  skipped: number;
}

function stripNetwork(id: string): string {
  return id.replace(/^solana_/, '');
}

function isSolanaId(id: string): boolean {
  return !id.includes('_') || id.startsWith('solana_');
}

export function parsePoolList(
  { data, included }: z.output<typeof poolsEnvelopeSchema>,
  onIssue?: (issue: SchemaIssue) => void,
): PoolList {
  function parse<T>(schema: z.ZodType<T>, value: unknown, path: PropertyKey[]): T | undefined {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    if (onIssue) {
      for (const issue of schemaIssues(result.error.issues, value, path)) onIssue(issue);
    }
  }

  const tokens = new Map<string, { symbol: string; name: string; decimals: number | null; imageUrl: string | null }>();
  for (const [index, item] of included.entries()) {
    const path = ['included', index];
    if (parse(includedResourceSchema, item, path)?.type !== 'token') continue;
    const token = parse(includedTokenSchema, item, path);
    if (!token) continue;

    const { address, symbol, name, decimals, image_url: imageUrl } = token.attributes;
    tokens.set(address, {
      symbol, name, decimals: parse(tokenDecimalsSchema, decimals, [...path, 'attributes', 'decimals']) ?? null,
      imageUrl: tokenImageUrl(imageUrl),
    });
  }

  const pools: PoolRecord[] = [];
  for (const [index, item] of data.entries()) {
    const path = ['data', index];
    const pool = parse(poolItemSchema, item, path);
    if (!pool) continue;

    const { attributes, relationships } = pool;
    const baseId = relationships.base_token.data.id;
    if (!isSolanaId(baseId) || (typeof pool.id === 'string' && !isSolanaId(pool.id))) continue;
    const tokenMint = stripNetwork(baseId);
    const token = tokens.get(tokenMint);
    if (!token) {
      onIssue?.({ path: [...path, 'relationships', 'base_token', 'data', 'id'], value: baseId });
      continue;
    }

    const attr = [...path, 'attributes'];
    const rel = [...path, 'relationships'];
    const quote = parse(optionalRelationshipSchema, relationships.quote_token, [...rel, 'quote_token']);
    const dex = parse(optionalRelationshipSchema, relationships.dex, [...rel, 'dex']);
    pools.push({
      address: attributes.address,
      pagePosition: index + 1,
      tokenMint,
      tokenSymbol: token.symbol,
      tokenName: token.name,
      tokenDecimals: token.decimals,
      tokenImageUrl: token.imageUrl,
      quoteMint: quote ? stripNetwork(quote.data.id) : null,
      dex: dex ? stripNetwork(dex.data.id) : null,
      name: parse(poolNameSchema, attributes.name, [...attr, 'name']) ?? null,
      liquidityUsd: attributes.reserve_in_usd,
      volume24hUsd: parse(poolMetricSchema, attributes.volume_usd, [...attr, 'volume_usd'])?.h24 ?? null,
      priceUsd: attributes.base_token_price_usd,
      priceChange24hPct: parse(poolMetricSchema, attributes.price_change_percentage, [...attr, 'price_change_percentage'])?.h24 ?? null,
      poolCreatedAt: attributes.pool_created_at,
    });
  }
  return { pools, skipped: data.length - pools.length };
}
