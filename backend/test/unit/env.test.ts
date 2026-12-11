import { expect, it } from 'vitest';
import { loadEnv, loadProofEnv } from '../../src/config/env.js';
import { ConfigError } from '../../src/lib/errors.js';

const requiredEnv = {
  DATABASE_URL: 'postgresql://localhost:5434/ltl',
  COINGECKO_API_KEY: 'fixture-only',
  SOLANA_RPC_URL: 'https://rpc.example.invalid',
};

it('CFG-001 reports a missing variable and redacts a malformed secret value', () => {
  expect(() => loadEnv({ ...requiredEnv, COINGECKO_API_KEY: undefined })).toThrow(ConfigError);
  expect(() => loadEnv({ ...requiredEnv, COINGECKO_API_KEY: undefined })).toThrow(/COINGECKO_API_KEY/);

  const invalidUrl = 'invalid-rpc-fixture';
  expect(() => loadEnv({ ...requiredEnv, SOLANA_RPC_URL: invalidUrl })).toThrow(/SOLANA_RPC_URL/);
  expect(() => loadEnv({ ...requiredEnv, SOLANA_RPC_URL: invalidUrl })).not.toThrow(invalidUrl);
});

it('CFG-002 parses origin lists, defaults, and only literal boolean values', () => {
  expect(loadEnv(requiredEnv)).toMatchObject({
    NODE_ENV: 'development',
    PORT: 8080,
    DATABASE_URL_TEST: 'postgres://ltl:ltl@127.0.0.1:5434/ltl_test',
    WEB_ORIGIN: ['http://localhost:3001', 'http://127.0.0.1:3001'],
    COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3',
    CG_RATE_PER_MIN: 300,
    CG_PRICE_BATCH: 100,
    JUPITER_BASE_URL: 'https://api.jup.ag/swap/v2',
    JUP_RATE_PER_SEC: 0.5,
    AUTO_MODE_ENABLED: false,
    LOG_LEVEL: 'info',
  });
  expect(loadEnv({ ...requiredEnv, WEB_ORIGIN: 'https://one.example, https://two.example' }).WEB_ORIGIN)
    .toEqual(['https://one.example', 'https://two.example']);
  expect(loadEnv({ ...requiredEnv, AUTO_MODE_ENABLED: 'false' }).AUTO_MODE_ENABLED).toBe(false);

  for (const value of ['True', 'yes', '0', '']) {
    expect(() => loadEnv({ ...requiredEnv, AUTO_MODE_ENABLED: value })).toThrow(/AUTO_MODE_ENABLED/);
  }
});

it('CFG-003 requires the auto wallet in auto mode and the admin token in production', () => {
  const autoEnv = { ...requiredEnv, AUTO_MODE_ENABLED: 'true' };
  expect(() => loadEnv(autoEnv)).toThrow(/AUTO_WALLET_SECRET/);
  expect(() => loadEnv({ ...autoEnv, AUTO_WALLET_SECRET: '' })).toThrow(/AUTO_WALLET_SECRET/);

  const nonKeyBytes = Array.from({ length: 64 }, () => 0);
  const parsed = loadEnv({ ...autoEnv, AUTO_WALLET_SECRET: JSON.stringify(nonKeyBytes) });
  expect(parsed.AUTO_MODE_ENABLED).toBe(true);
  expect(parsed.AUTO_WALLET_SECRET).toEqual(Uint8Array.from(nonKeyBytes));
  expect(() => loadEnv({ ...requiredEnv, PROOF_WALLET_SECRET: '[999]' })).toThrow(/PROOF_WALLET_SECRET/);

  const productionEnv = { ...requiredEnv, NODE_ENV: 'production' };
  expect(() => loadEnv(productionEnv)).toThrow(/ADMIN_TOKEN/);
  expect(() => loadEnv({ ...productionEnv, ADMIN_TOKEN: 'too-short' })).toThrow(/ADMIN_TOKEN/);
  expect(loadEnv({ ...productionEnv, ADMIN_TOKEN: 'x'.repeat(32) }).NODE_ENV).toBe('production');
  expect(loadEnv({ ...requiredEnv, JUPITER_API_KEY: '', PROOF_WALLET_SECRET: '' }))
    .toMatchObject({ JUPITER_API_KEY: undefined, PROOF_WALLET_SECRET: undefined });
});

it('CFG-003 loads only manual proof configuration and redacts malformed wallet input', () => {
  const source = { DATABASE_URL: requiredEnv.DATABASE_URL, SOLANA_RPC_URL: requiredEnv.SOLANA_RPC_URL };
  expect(loadProofEnv(source)).toEqual(source);
  expect(() => loadProofEnv({ ...source, PROOF_WALLET_SECRET: 'invalid-fixture-json' }))
    .toThrow(/^Invalid or missing environment variables: PROOF_WALLET_SECRET$/);
});
