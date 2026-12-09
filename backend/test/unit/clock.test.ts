import { expect, it, vi } from 'vitest';
import { systemClock } from '../../src/lib/clock.js';
import { FakeClock } from '../fakes/fake-clock.js';

it('LIB-006 advances by milliseconds and can reset to an earlier time', () => {
  const start = new Date('2026-01-02T00:00:00.000Z');
  const clock = new FakeClock(start);
  expect(clock.now()).toEqual(start);

  clock.advance(1_250);
  expect(clock.now().toISOString()).toBe('2026-01-02T00:00:01.250Z');

  clock.set(new Date('2026-01-01T23:59:59.500Z'));
  clock.advance(500);
  expect(clock.now()).toEqual(start);
});

it('LIB-006 protects its time from Date mutations by callers', () => {
  const date = new Date('2026-01-02T00:00:00.000Z');
  const clock = new FakeClock(date);
  date.setUTCDate(3);
  expect(clock.now().getUTCDate()).toBe(2);

  clock.set(date);
  date.setUTCDate(4);
  clock.now().setUTCDate(5);
  expect(clock.now().getUTCDate()).toBe(3);
});

it('LIB-006 reads the current time on each system clock call', () => {
  vi.useFakeTimers();
  try {
    const start = new Date('2026-01-02T00:00:00.000Z');
    vi.setSystemTime(start);
    expect(systemClock.now()).toEqual(start);
    vi.advanceTimersByTime(250);
    expect(systemClock.now().getTime()).toBe(start.getTime() + 250);
  } finally {
    vi.useRealTimers();
  }
});
