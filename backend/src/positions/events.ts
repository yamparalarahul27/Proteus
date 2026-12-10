import type { PositionRow } from '../db/repos/positions.js';

interface PositionEvent {
  type: 'position.opened' | 'position.updated' | 'position.closed';
  at: string;
  data: PositionRow;
}

export interface PositionEvents {
  broadcast?(event: PositionEvent): void | Promise<void>;
  notify?(event: PositionEvent): void | Promise<void>;
}

export async function publishPosition(
  { broadcast, notify }: PositionEvents, type: PositionEvent['type'], at: Date, data: PositionRow,
): Promise<void> {
  const event = { type, at: at.toISOString(), data };
  // Delivery happens after commit. A sink failure must not fail a committed fill or block the other sink.
  await Promise.allSettled([
    Promise.resolve().then(() => broadcast?.(event)),
    Promise.resolve().then(() => type !== 'position.updated' && notify?.(event)),
  ]);
}
