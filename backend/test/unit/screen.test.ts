import { expect, it } from 'vitest';
import { d } from '../../src/lib/money.js';
import { screenToken, type ReasonCode } from '../../src/screen/screen.js';

const day = 86_400_000;
const now = new Date('2026-01-07T12:00:00Z');
const settings = {
  excluded_mints: ['excluded-mint'],
  screen_min_liquidity_usd: 120_000,
  screen_min_volume_24h_usd: 55_000,
  screen_min_pool_age_days: 2.5,
  screen_max_price_gap_pct: 1.5,
};
const token = { mint: 'tracked-mint', authority_checked_at: now, mint_authority: null, freeze_authority: null };
const mainPool = {
  liquidity_usd: d(150_000),
  volume_24h_usd: d(75_000),
  pool_created_at: new Date(+now - 4 * day),
  price_usd: d('0.000000123456789'),
};
const input = { token, mainPool, cgPrice: mainPool.price_usd, now, settings };
const tooNew = new Date(+now - settings.screen_min_pool_age_days * day + 1);
const lowLiquidity = d('119999.999999999999');
const lowVolume = d('54999.999999999999');
const priceWithGap = mainPool.price_usd.times('0.98499999999999999');

const failures: [ReasonCode, Partial<Parameters<typeof screenToken>[0]>][] = [
  ['EXCLUDED', { token: { ...token, mint: 'excluded-mint' } }],
  ['NO_POOL', { mainPool: null }],
  ['LOW_LIQUIDITY', { mainPool: { ...mainPool, liquidity_usd: lowLiquidity } }],
  ['LOW_VOLUME', { mainPool: { ...mainPool, volume_24h_usd: lowVolume } }],
  ['TOO_NEW', { mainPool: { ...mainPool, pool_created_at: tooNew } }],
  ['AUTHORITY_UNKNOWN', { token: { ...token, authority_checked_at: null } }],
  ['MINT_AUTHORITY', { token: { ...token, mint_authority: 'mint-authority' } }],
  ['FREEZE_AUTHORITY', { token: { ...token, freeze_authority: 'freeze-authority' } }],
  ['NO_PRICE', { cgPrice: null }],
  ['PRICE_GAP', { cgPrice: priceWithGap }],
];

it.each(failures)('SCR-001 returns %s as the only failure', (reason, overrides) => {
  expect(screenToken({ ...input, ...overrides })).toEqual({ passed: false, reasons: [reason] });
});

it('SCR-002 collects all applicable failures in table order', () => {
  expect(screenToken({
    ...input,
    token: {
      mint: 'excluded-mint', authority_checked_at: null, mint_authority: 'mint-authority', freeze_authority: 'freeze-authority',
    },
    mainPool: { ...mainPool, liquidity_usd: lowLiquidity, volume_24h_usd: lowVolume, pool_created_at: tooNew },
    cgPrice: priceWithGap,
  })).toEqual({
    passed: false,
    reasons: [
      'EXCLUDED', 'LOW_LIQUIDITY', 'LOW_VOLUME', 'TOO_NEW', 'AUTHORITY_UNKNOWN',
      'MINT_AUTHORITY', 'FREEZE_AUTHORITY', 'PRICE_GAP',
    ],
  });
});

it.each([null, '0', '-0.000000001'])('SCR-003 skips PRICE_GAP when the aggregated price is %s', (price) => {
  expect(screenToken({ ...input, cgPrice: price === null ? null : d(price) }))
    .toEqual({ passed: false, reasons: ['NO_PRICE'] });
});

it('SCR-004 passes at the liquidity, volume, age, and gap limits', () => {
  expect(screenToken({
    ...input,
    mainPool: {
      ...mainPool,
      liquidity_usd: d(settings.screen_min_liquidity_usd),
      volume_24h_usd: d(settings.screen_min_volume_24h_usd),
      pool_created_at: new Date(+now - settings.screen_min_pool_age_days * day),
    },
    cgPrice: mainPool.price_usd.times('1.015'),
  })).toEqual({ passed: true, reasons: [] });
});
