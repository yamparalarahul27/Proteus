import type { Clock } from '../../lib/clock.js';
import { d } from '../../lib/money.js';
import type { RegimeFields } from '../../regime/regime.js';
import type { Queryable } from '../pool.js';

interface NewSnapshot extends RegimeFields {
  at: Date;
}

interface RegimeSnapshot extends NewSnapshot {
  id: string;
}

interface SnapshotRow extends Omit<RegimeSnapshot, 'sol_price' | 'sol_3d_avg' | 'breadth_up_pct'> {
  sol_price: string;
  sol_3d_avg: string;
  breadth_up_pct: string;
}

function readSnapshot(row: SnapshotRow): RegimeSnapshot {
  return { ...row, sol_price: d(row.sol_price), sol_3d_avg: d(row.sol_3d_avg), breadth_up_pct: d(row.breadth_up_pct) };
}

export function createRegimeRepo(db: Queryable, clock: Clock) {
  return {
    async insertSnapshot(snapshot: NewSnapshot): Promise<RegimeSnapshot> {
      const { at, sol_price, sol_3d_avg, breadth_up_pct, breadth_count, state } = snapshot;
      const { rows: [row] } = await db.query<SnapshotRow>(`
        INSERT INTO regime_snapshots (at, sol_price, sol_3d_avg, breadth_up_pct, breadth_count, state)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
      `, [at, sol_price.toFixed(), sol_3d_avg.toFixed(), breadth_up_pct.toFixed(), breadth_count, state]);
      if (!row) throw new Error('Regime snapshot insert returned no row');
      return readSnapshot(row);
    },

    async latestSnapshot(): Promise<RegimeSnapshot | null> {
      const { rows: [row] } = await db.query<SnapshotRow>(`
        SELECT * FROM regime_snapshots ORDER BY at DESC, id DESC LIMIT 1
      `);
      return row ? readSnapshot(row) : null;
    },

    async history(days: number): Promise<RegimeSnapshot[]> {
      const now = clock.now();
      const since = new Date(now.getTime() - days * 86_400_000);
      const { rows } = await db.query<SnapshotRow>(`
        SELECT * FROM regime_snapshots WHERE at >= $1 AND at <= $2 ORDER BY at, id
      `, [since, now]);
      return rows.map(readSnapshot);
    },
  };
}
