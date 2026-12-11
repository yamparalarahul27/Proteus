import { z } from 'zod';
import { ConfigError } from '../lib/errors.js';

export const DEFAULT_DATABASE_URL_TEST = 'postgres://ltl:ltl@127.0.0.1:5434/ltl_test';

const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/ });
const httpUrl = z.url({ protocol: /^https?$/ });
const requiredString = z.string().trim().min(1);
const positiveInteger = z.coerce.number().int().positive();
export const walletSecretSchema = z.string().transform((value, ctx) => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Expected a JSON byte array' });
    return z.NEVER;
  }
}).pipe(z.array(z.int().min(0).max(255)).length(64)).transform((bytes) => Uint8Array.from(bytes));

function optionalBlank<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => value === '' ? undefined : value, schema.optional());
}

const coinGeckoEnvSchema = z.object({
  COINGECKO_API_KEY: requiredString,
  COINGECKO_BASE_URL: httpUrl.default('https://pro-api.coingecko.com/api/v3'),
  CG_RATE_PER_MIN: positiveInteger.default(300),
  CG_PRICE_BATCH: positiveInteger.default(100),
});

const jupiterDefaultRate = 0.5;
const proofEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  SOLANA_RPC_URL: httpUrl,
  PROOF_WALLET_SECRET: optionalBlank(walletSecretSchema),
});
const jupiterRpcEnvSchema = z.object({
  JUPITER_API_KEY: optionalBlank(requiredString),
  JUPITER_BASE_URL: httpUrl.default('https://api.jup.ag/swap/v2'),
  JUP_RATE_PER_SEC: z.coerce.number().positive().default(jupiterDefaultRate),
  SOLANA_RPC_URL: proofEnvSchema.shape.SOLANA_RPC_URL,
});

function withJupiterRate<T extends z.output<typeof jupiterRpcEnvSchema>>(env: T): T {
  return env.JUPITER_API_KEY ? env : { ...env, JUP_RATE_PER_SEC: jupiterDefaultRate };
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: positiveInteger.max(65535).default(8080),
  DATABASE_URL: proofEnvSchema.shape.DATABASE_URL,
  DATABASE_URL_TEST: postgresUrl.default(DEFAULT_DATABASE_URL_TEST),
  WEB_ORIGIN: z.string()
    .transform((value) => value.split(',').map((origin) => origin.trim()))
    .pipe(z.array(httpUrl))
    .prefault('http://localhost:3001,http://127.0.0.1:3001'),
  ...coinGeckoEnvSchema.shape,
  ...jupiterRpcEnvSchema.shape,
  PROOF_WALLET_SECRET: proofEnvSchema.shape.PROOF_WALLET_SECRET,
  AUTO_MODE_ENABLED: z.enum(['true', 'false']).transform((value) => value === 'true').default(false),
  AUTO_WALLET_SECRET: optionalBlank(walletSecretSchema),
  ADMIN_TOKEN: optionalBlank(z.string().min(32)),
  TELEGRAM_BOT_TOKEN: optionalBlank(requiredString),
  TELEGRAM_CHAT_ID: optionalBlank(requiredString),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
}).refine((env) => !env.AUTO_MODE_ENABLED || env.AUTO_WALLET_SECRET !== undefined, {
  path: ['AUTO_WALLET_SECRET'],
}).refine((env) => env.NODE_ENV !== 'production' || env.ADMIN_TOKEN !== undefined, {
  path: ['ADMIN_TOKEN'],
}).overwrite(withJupiterRate);

export type Env = z.infer<typeof envSchema>;

function parseEnv<T extends z.ZodType>(schema: T, source: Record<string, string | undefined>): z.output<T> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const variables = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new ConfigError(`Invalid or missing environment variables: ${[...variables].join(', ')}`);
  }
  return parsed.data;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadCoinGeckoEnv(source: Record<string, string | undefined> = process.env) {
  return parseEnv(coinGeckoEnvSchema, source);
}

export function loadJupiterRpcEnv(source: Record<string, string | undefined> = process.env) {
  return parseEnv(jupiterRpcEnvSchema.overwrite(withJupiterRate), source);
}

export function loadProofEnv(source: Record<string, string | undefined> = process.env) {
  return parseEnv(proofEnvSchema, source);
}
