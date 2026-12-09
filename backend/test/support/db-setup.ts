import type { PoolConfig } from 'pg';
import type { TestProject } from 'vitest/node';
import { migrate } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';

export function createTestPool(connectionString: string | undefined, options: Pick<PoolConfig, 'options'> = {}) {
  if (!connectionString) throw new Error('DATABASE_URL_TEST is required for integration tests.');
  return createPool(connectionString, { connectionTimeoutMillis: 2_000, ...options });
}

export async function setup(project: TestProject): Promise<void> {
  const pool = createTestPool(project.config.env?.DATABASE_URL_TEST);
  try {
    const { rows } = await pool.query<{ name: string }>('SELECT current_database() AS name').catch(() => {
      throw new Error('Could not connect to PostgreSQL using DATABASE_URL_TEST.');
    });
    if (rows[0]?.name !== 'ltl_test') {
      throw new Error('DATABASE_URL_TEST must point to the dedicated ltl_test database.');
    }
    await migrate(pool);
  } finally {
    await pool.end();
  }
}
