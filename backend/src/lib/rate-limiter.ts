import type { Clock } from './clock.js';

type Rate = { perMinute: number; perSecond?: never } | { perSecond: number; perMinute?: never };

export function createLimiter(rate: Rate, clock: Clock, sleep: (ms: number) => Promise<void>) {
  const perPeriod = rate.perMinute ?? rate.perSecond;
  if (!Number.isFinite(perPeriod) || perPeriod <= 0) {
    throw new RangeError('Rate must be finite and positive');
  }

  const periodMs = rate.perMinute === undefined ? 1_000 : 60_000;
  // A token costs periodMs credits, which lets fractional rates refill the bucket.
  const capacity = Math.max(1, perPeriod) * periodMs;
  let credits = capacity;
  let lastRefill = clock.now().getTime();
  let queue = Promise.resolve();

  async function acquire(): Promise<void> {
    for (;;) {
      const now = Math.max(lastRefill, clock.now().getTime());
      credits = Math.min(capacity, credits + (now - lastRefill) * perPeriod);
      lastRefill = now;

      if (credits >= periodMs) {
        credits -= periodMs;
        return;
      }
      await sleep(Math.ceil((periodMs - credits) / perPeriod));
    }
  }

  return {
    take(): Promise<void> {
      const next = queue.then(acquire);
      // A failed sleep rejects this caller while leaving the queue available.
      queue = next.catch(() => {});
      return next;
    },
  };
}
