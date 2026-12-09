import { afterAll, beforeEach } from 'vitest';
import { createTestPool } from './db-setup.js';

export const db = createTestPool(process.env.DATABASE_URL_TEST);

beforeEach(async () => {
  const { rows } = await db.query<{ name: string }>(`
    SELECT format('%I.%I', schemaname, tablename) AS name
    FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> 'schema_migrations'
  `);
  const tables = rows.map((row) => row.name).join(', ');
  await db.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
});

afterAll(async () => {
  await db.end();
});
