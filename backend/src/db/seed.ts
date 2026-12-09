import type { Pool } from 'pg';
import { seedSettings } from '../config/settings.js';
import { withTransaction } from './pool.js';

const books = [
  {
    id: 'calm-rise',
    name: 'Calm Rise',
    params: {
      stop_pct: 8,
      trail_trigger_pct: 15,
      trail_pct: 12,
      max_hold_hours: 168,
      calm_days: 14,
      avg_days: 3,
      calm_fraction: 0.3333,
    },
  },
  {
    id: 'steady-climber',
    name: 'Steady Climber',
    params: {
      stop_pct: 10,
      trail_trigger_pct: 20,
      trail_pct: 15,
      max_hold_hours: 72,
      lookback_days: 7,
    },
  },
  {
    id: 'trending-control',
    name: 'Trending Control',
    params: {
      stop_pct: 10,
      trail_trigger_pct: 0,
      trail_pct: 0,
      max_hold_hours: 72,
      top_n: 5,
    },
  },
];

export async function seed(pool: Pool): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query(`
      INSERT INTO books (id, name, recipe, live_mode, params)
      SELECT id, name, id, 'off', params
      FROM jsonb_to_recordset($1::jsonb) AS book(id text, name text, params jsonb)
      ON CONFLICT (id) DO NOTHING
    `, [JSON.stringify(books)]);
    await seedSettings(client);
  });
}
