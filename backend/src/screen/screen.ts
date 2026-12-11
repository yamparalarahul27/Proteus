import type { Decimal } from 'decimal.js';
import type { Settings } from '../config/settings.js';

export type ReasonCode =
  | 'EXCLUDED'
  | 'NO_POOL'
  | 'LOW_LIQUIDITY'
  | 'LOW_VOLUME'
  | 'TOO_NEW'
  | 'AUTHORITY_UNKNOWN'
  | 'MINT_AUTHORITY'
  | 'FREEZE_AUTHORITY'
  | 'NO_PRICE'
  | 'PRICE_GAP';

export type ScreenSettings = Pick<Settings,
  'excluded_mints' | 'screen_min_liquidity_usd' | 'screen_min_volume_24h_usd' |
  'screen_min_pool_age_days' | 'screen_max_price_gap_pct'>;

interface ScreenInput {
  token: {
    mint: string;
    authority_checked_at: Date | null;
    mint_authority: string | null;
    freeze_authority: string | null;
  };
  mainPool: {
    liquidity_usd: Decimal;
    volume_24h_usd: Decimal;
    pool_created_at: Date;
    price_usd: Decimal;
  } | null;
  cgPrice: Decimal | null;
  now: Date;
  settings: ScreenSettings;
}

const dayMs = 86_400_000;

export function screenToken({ token, mainPool, cgPrice, now, settings }: ScreenInput): { passed: boolean; reasons: ReasonCode[] } {
  const reasons: ReasonCode[] = [];
  if (settings.excluded_mints.includes(token.mint)) reasons.push('EXCLUDED');
  if (mainPool === null) {
    reasons.push('NO_POOL');
  } else {
    if (mainPool.liquidity_usd.lt(settings.screen_min_liquidity_usd)) reasons.push('LOW_LIQUIDITY');
    if (mainPool.volume_24h_usd.lt(settings.screen_min_volume_24h_usd)) reasons.push('LOW_VOLUME');
    if (now.getTime() - mainPool.pool_created_at.getTime() < settings.screen_min_pool_age_days * dayMs) {
      reasons.push('TOO_NEW');
    }
  }
  if (token.authority_checked_at === null) reasons.push('AUTHORITY_UNKNOWN');
  if (token.mint_authority !== null) reasons.push('MINT_AUTHORITY');
  if (token.freeze_authority !== null) reasons.push('FREEZE_AUTHORITY');

  if (cgPrice === null || cgPrice.lte(0)) {
    reasons.push('NO_PRICE');
  } else if (mainPool !== null) {
    const gapPct = cgPrice.minus(mainPool.price_usd).abs().div(mainPool.price_usd).times(100);
    if (gapPct.gt(settings.screen_max_price_gap_pct)) reasons.push('PRICE_GAP');
  }

  return { passed: reasons.length === 0, reasons };
}
