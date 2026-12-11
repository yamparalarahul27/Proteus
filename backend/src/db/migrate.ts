import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { withTransaction } from './pool.js';

const defaultDirectory = fileURLToPath(new URL('../../migrations/', import.meta.url));

export async function migrate(pool: Pool, directory = defaultDirectory): Promise<void> {
  const files = await readdir(directory, { withFileTypes: true });
  const names = files.filter((file) => file.isFile() && file.name.endsWith('.sql'))
    .map((file) => file.name).sort();

  for (const name of names) {
    await withTransaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('long-tail-lab:schema_migrations'))");
      // The initial migration creates the ledger in its own transaction.
      const ledger = await client.query<{ present: boolean }>(
        "SELECT to_regclass('schema_migrations') IS NOT NULL AS present",
      );
      if (ledger.rows[0]?.present) {
        const existing = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
        if (existing.rowCount) return;
      }

      await client.query(await readFile(join(directory, name), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
  }
}
