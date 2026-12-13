import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { Queryable } from '../db/pool.js';
import { ConfigError } from '../lib/errors.js';

export const defaultSlippageBps = 100;

const settingsSchema = z.object({
  discovery_interval_sec: z.number().default(300),
  trending_pages: z.number().default(2),
  new_pages: z.number().default(0),
  track_days: z.number().default(7),
  regime_interval_sec: z.number().default(900),
  book_interval_hours: z.number().default(4),
  book_slot_offset_min: z.number().default(5),
  positions_interval_sec: z.number().default(30),
  signal_expiry_interval_sec: z.number().default(60),
  proof_time_utc: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).default('00:05'),

  screen_min_liquidity_usd: z.number().default(100000),
  screen_min_volume_24h_usd: z.number().default(50000),
  screen_min_pool_age_days: z.number().default(3),
  screen_max_price_gap_pct: z.number().default(2),
  screen_authority_recheck_hours: z.number().default(24),
  excluded_mints: z.array(z.string()).default([
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    'So11111111111111111111111111111111111111112',
    'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
    'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
    'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
    'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v',
  ]),

  regime_breadth_min_pct: z.number().default(50),
  regime_breadth_min_count: z.number().default(10),

  paper_risk_per_trade_usd: z.number().default(50),
  paper_max_open_per_book: z.number().default(10),
  paper_pot_usd: z.number().default(5000),
  paper_daily_loss_limit_usd: z.number().default(150),
  live_risk_per_trade_usd: z.number().default(2),
  live_max_open_per_book: z.number().default(5),
  live_pot_usd: z.number().default(100),
  live_daily_loss_limit_usd: z.number().default(6),
  impact_cap_pct: z.number().default(1),
  min_notional_usd: z.number().default(5),
  stale_after_sec: z.number().default(600),
  slippage_bps: z.number().default(defaultSlippageBps),
  tx_fee_usd: z.number().default(0.01),
  signal_ttl_min: z.number().default(10),
  kill_switch: z.boolean().default(false),
  auto_min_sol_lamports: z.number().default(10000000),

  // B21: bounds on a wallet moving its own alert position's exits (04-Config §2.4).
  user_exit_step_pct: z.number().positive().default(0.5),
  user_stop_floor_pct: z.number().positive().max(100).default(50),
  user_stop_gap_pct: z.number().nonnegative().default(1),
  user_exit_gap_pct: z.number().positive().default(2),
  user_trail_trigger_max_pct: z.number().positive().default(100),
});

export type Settings = z.infer<typeof settingsSchema>;

export async function seedSettings(db: Queryable): Promise<void> {
  await db.query(`
    INSERT INTO settings (key, value)
    SELECT key, value FROM jsonb_each($1::jsonb)
    ON CONFLICT (key) DO NOTHING
  `, [JSON.stringify(settingsSchema.parse({}))]);
}

export async function getSettings(db: Queryable): Promise<Settings> {
  const { rows } = await db.query<{ key: string; value: unknown }>('SELECT key, value FROM settings');
  const values = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  const missing = Object.keys(settingsSchema.shape).filter((key) => !Object.hasOwn(values, key));
  if (missing.length) throw new ConfigError(`Missing settings: ${missing.join(', ')}`);

  const parsed = settingsSchema.safeParse(values);
  if (!parsed.success) {
    const keys = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new ConfigError(`Invalid settings: ${[...keys].join(', ')}`);
  }
  return parsed.data;
}

export async function setSetting<K extends keyof Settings>(db: Queryable, key: K, value: Settings[K], at?: Date): Promise<void> {
  const parsed = settingsSchema.shape[key].unwrap().safeParse(value);
  if (!parsed.success) throw new ConfigError(`Invalid setting: ${key}`);

  const result = await db.query(
    'UPDATE settings SET value = $2::jsonb, updated_at = COALESCE($3::timestamptz, now()) WHERE key = $1',
    [key, JSON.stringify(parsed.data), at ?? null],
  );
  if (result.rowCount === 0) throw new ConfigError(`Missing setting: ${key}`);
}

// Run inside the entry transaction so an admin write cannot overtake a new entry's commit.
export async function lockKillSwitch(tx: PoolClient, mode: 'share' | 'update' = 'share'): Promise<boolean> {
  const lock = mode === 'update' ? 'NO KEY UPDATE' : 'SHARE';
  const { rows: [row] } = await tx.query<{ value: unknown }>(
    `SELECT value FROM settings WHERE key = 'kill_switch' FOR ${lock}`,
  );
  if (typeof row?.value !== 'boolean') throw new ConfigError('Invalid or missing kill_switch setting');
  return row.value;
}
