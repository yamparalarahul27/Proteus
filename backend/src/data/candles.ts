import type { Queryable } from '../db/pool.js';
import type { Clock } from '../lib/clock.js';
import { d } from '../lib/money.js';
import type { Candle, CoinGecko } from './coingecko/client.js';

const quietPoolRefreshMs = 6 * 60 * 60 * 1000;

interface CandleCacheOptions {
  db: Queryable;
  cg: Pick<CoinGecko, 'poolOhlcv'>;
  clock: Clock;
}

interface CandleRow {
  ts: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume_usd: string;
  fetched_at: Date;
}

async function readDayCandles(db: Queryable, poolAddress: string, today: Date, limit: number) {
  const { rows } = await db.query<CandleRow>(`
    SELECT ts, open, high, low, close, volume_usd, fetched_at FROM candles
    WHERE pool_address = $1 AND timeframe = 'day' AND ts < $2
    ORDER BY ts DESC LIMIT $3
  `, [poolAddress, today, limit]);
  const newest = rows[0];
  const candles = rows.reverse().map(({ ts, open, high, low, close, volume_usd }) => ({
    ts, open: d(open), high: d(high), low: d(low), close: d(close), volumeUsd: d(volume_usd),
  }));
  return { candles, newest };
}

export async function getDayCandles({ db, cg, clock }: CandleCacheOptions, poolAddress: string, limit = 30): Promise<Candle[]> {
  if (limit === 0) return [];
  const now = clock.now();
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  const { candles: cached, newest } = await readDayCandles(db, poolAddress, today, limit);
  const refreshCutoff = new Date(now.getTime() - quietPoolRefreshMs);
  const recentlyFetched = newest && newest.fetched_at > refreshCutoff && newest.fetched_at <= now;
  if (recentlyFetched || (newest && newest.ts >= yesterday)) return cached;

  const fetched = await cg.poolOhlcv(poolAddress, 'day', limit);
  const complete = fetched.filter(({ ts }) => ts < today);
  if (complete.length) {
    const rows = complete.map(({ ts, open, high, low, close, volumeUsd }) => ({
      ts, open: open.toFixed(), high: high.toFixed(), low: low.toFixed(), close: close.toFixed(), volume_usd: volumeUsd.toFixed(),
    }));
    await db.query(`
      INSERT INTO candles (pool_address, timeframe, ts, open, high, low, close, volume_usd, fetched_at)
      SELECT $1, 'day', ts, open, high, low, close, volume_usd, $2
      FROM jsonb_to_recordset($3::jsonb) AS candle(
        ts timestamptz, open numeric, high numeric, low numeric, close numeric, volume_usd numeric
      )
      ON CONFLICT (pool_address, timeframe, ts) DO UPDATE SET
        open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close,
        volume_usd = EXCLUDED.volume_usd, fetched_at = EXCLUDED.fetched_at
      WHERE candles.fetched_at <= EXCLUDED.fetched_at
    `, [poolAddress, now, JSON.stringify(rows)]);
  }
  return (await readDayCandles(db, poolAddress, today, limit)).candles;
}
