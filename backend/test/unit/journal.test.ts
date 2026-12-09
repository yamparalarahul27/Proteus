import type { PoolClient } from 'pg';
import { expect, it, vi } from 'vitest';
import { append, sanitizePayload } from '../../src/journal/journal.js';
import { FakeClock } from '../fakes/fake-clock.js';

const clock = new FakeClock(new Date('2026-01-02T00:00:00Z'));

it.each(['secret', 'token', 'signed_transaction', 'private_key'])(
  'JRN-003 rejects %s before a query, including inside nested arrays',
  async (key) => {
    const query = vi.fn();
    const client = { query } as unknown as PoolClient;
    const payload = { nested: [{ metadata: { [key]: 'fixture-value' } }] };

    expect(() => sanitizePayload({ [key]: 'fixture-value' })).toThrow(`Forbidden journal payload key: ${key}`);
    await expect(append(client, { at: clock.now(), kind: 'JOB_FAILED', payload }))
      .rejects.toThrow(`Forbidden journal payload key: ${key}`);
    expect(query).not.toHaveBeenCalled();
  },
);

it('JRN-003 checks the serialized payload and preserves public transaction fields', () => {
  const publicFields = { token_mint: 'fixture-mint', tx_signature: 'fixture-signature', nested: [{ value: 2 }] };
  expect(JSON.parse(sanitizePayload(publicFields))).toEqual(publicFields);
  const serializedSecret = { toJSON: () => ({ PRIVATE_KEY: 'fixture-value' }) };
  expect(() => sanitizePayload({ nested: serializedSecret })).toThrow('Forbidden journal payload key: private_key');
});
