import { expect, it } from 'vitest';
import { currentSlot, nextSlot } from '../../src/books/slots.js';

it.each([
  [4, '2025-12-31T23:59:59.999Z', '2025-12-31T20:05:00Z', '2026-01-01T00:05:00Z'],
  [4, '2026-01-01T00:04:59.999Z', '2025-12-31T20:05:00Z', '2026-01-01T00:05:00Z'],
  [4, '2026-01-01T00:05:00.000Z', '2026-01-01T00:05:00Z', '2026-01-01T04:05:00Z'],
  [1, '2026-01-01T00:04:59.999Z', '2025-12-31T23:05:00Z', '2026-01-01T00:05:00Z'],
  [1, '2026-01-01T05:35:00+05:30', '2026-01-01T00:05:00Z', '2026-01-01T01:05:00Z'],
  [5, '2026-01-01T00:00:00Z', '2025-12-31T20:05:00Z', '2026-01-01T00:05:00Z'],
  [5, '2026-01-01T23:59:00Z', '2026-01-01T20:05:00Z', '2026-01-02T00:05:00Z'],
])('BOOK-008 finds UTC slots every %d hour(s) from %s', (interval, iso, current, next) => {
  const now = new Date(iso);
  expect(currentSlot(now, interval, 5)).toEqual(new Date(current));
  expect(nextSlot(now, interval, 5)).toEqual(new Date(next));
  expect(now).toEqual(new Date(iso));
});

it('BOOK-008 rejects intervals and offsets that cannot describe UTC hour and minute slots', () => {
  const now = new Date('2026-01-01T00:05:00Z');
  expect(() => currentSlot(now, 0, 5)).toThrow(RangeError);
  expect(() => nextSlot(now, 1.5, 5)).toThrow(RangeError);
  expect(() => nextSlot(now, 4, 60)).toThrow(RangeError);
});
