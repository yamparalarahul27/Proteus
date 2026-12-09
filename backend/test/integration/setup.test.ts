import { Client } from 'pg';
import { expect, it } from 'vitest';

it('SETUP-001 connects to the configured PostgreSQL test database', async () => {
  const connectionString = process.env.DATABASE_URL_TEST;
  if (!connectionString) {
    throw new Error('DATABASE_URL_TEST must specify the PostgreSQL test database.');
  }

  let client: Client | undefined;
  try {
    client = new Client({ connectionString, connectionTimeoutMillis: 2_000, query_timeout: 2_000 });
    await client.connect();
    const result = await client.query('SELECT 1');
    expect(result.rowCount).toBe(1);
  } catch {
    throw new Error('Could not connect to or query PostgreSQL using DATABASE_URL_TEST.');
  } finally {
    await client?.end();
  }
});
