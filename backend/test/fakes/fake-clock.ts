import type { Clock } from '../../src/lib/clock.js';

export class FakeClock implements Clock {
  private timeMs: number;

  constructor(date: Date) {
    this.timeMs = date.getTime();
  }

  now(): Date {
    return new Date(this.timeMs);
  }

  set(date: Date): void {
    this.timeMs = date.getTime();
  }

  advance(ms: number): void {
    this.timeMs += ms;
  }
}
