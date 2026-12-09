import { Pool, type PoolClient, type PoolConfig } from 'pg';

export type Queryable = Pick<Pool, 'query'>;

export function createPool(connectionString: string, options: Omit<PoolConfig, 'connectionString'> = {}): Pool {
  return new Pool({ ...options, connectionString });
}

export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard = false;

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    const { command } = await client.query('COMMIT');
    if (command !== 'COMMIT') throw new Error('Transaction rolled back instead of committing');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
