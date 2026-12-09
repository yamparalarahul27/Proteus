import { decodeTime } from 'ulid';
import { expect, it, vi } from 'vitest';
import { newId } from '../../src/lib/id.js';

it('LIB-007 prefixes a valid ULID', () => {
  vi.useFakeTimers();
  try {
    const now = new Date('2026-01-02T00:00:00.000Z');
    vi.setSystemTime(now);
    const id = newId('pos');

    expect(id).toMatch(/^pos_[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(decodeTime(id.slice('pos_'.length))).toBe(now.getTime());
  } finally {
    vi.useRealTimers();
  }
});
