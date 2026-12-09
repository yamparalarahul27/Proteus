import { expect, it, vi } from 'vitest';
import { createLimiter } from '../../src/lib/rate-limiter.js';
import { FakeClock } from '../fakes/fake-clock.js';

it('LIB-003 allows the full minute burst, refills gradually, and caps the bucket', async () => {
  const clock = new FakeClock(new Date(0));
  const sleep = vi.fn(async (ms: number) => clock.advance(ms));
  const limiter = createLimiter({ perMinute: 3 }, clock, sleep);

  await Promise.all([limiter.take(), limiter.take(), limiter.take()]);
  expect(sleep).not.toHaveBeenCalled();

  clock.advance(5_000);
  await limiter.take();
  expect(sleep).toHaveBeenCalledExactlyOnceWith(15_000);
  expect(clock.now().getTime()).toBe(20_000);

  clock.advance(120_000);
  sleep.mockClear();
  await Promise.all([limiter.take(), limiter.take(), limiter.take()]);
  expect(sleep).not.toHaveBeenCalled();
  await limiter.take();
  expect(sleep).toHaveBeenCalledExactlyOnceWith(20_000);
});

it('LIB-003 spaces queued callers at a fractional per-second rate', async () => {
  const clock = new FakeClock(new Date(0));
  const sleep = vi.fn(async (ms: number) => clock.advance(ms));
  const limiter = createLimiter({ perSecond: 0.5 }, clock, sleep);

  const startTimes = await Promise.all(Array.from({ length: 3 }, async () => {
    await limiter.take();
    return clock.now().getTime();
  }));

  expect(startTimes).toEqual([0, 2_000, 4_000]);
  expect(sleep.mock.calls).toEqual([[2_000], [2_000]]);
});

it('LIB-003 rejects a rate that cannot refill the bucket', () => {
  const clock = new FakeClock(new Date(0));
  const sleep = vi.fn();
  expect(() => createLimiter({ perMinute: 0 }, clock, sleep)).toThrow(RangeError);
  expect(() => createLimiter({ perSecond: Infinity }, clock, sleep)).toThrow(RangeError);
});
