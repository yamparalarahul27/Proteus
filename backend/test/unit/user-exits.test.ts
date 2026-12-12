import { describe, expect, it } from 'vitest';
import { exitsRequestSchema } from '../../src/contract/schemas.js';
import { planExits, type ExitSettings } from '../../src/positions/user-exits.js';

const now = new Date('2026-12-10T08:30:00.000Z');
const settings: ExitSettings = {
  user_exit_step_pct: 0.5, user_stop_floor_pct: 50, user_stop_gap_pct: 1, user_exit_gap_pct: 2,
  user_trail_trigger_max_pct: 100, stale_after_sec: 600,
};
// Entry 0.00001, price now 0.000012 (+20%), trail from +15% following 12% under the high.
const position = {
  entry_price: '0.00001', last_price: '0.000012', last_price_at: now,
  trail_armed: false, trail_trigger_pct: '15', trail_pct: '12',
};
const plan = (stop: string, trail: string | null, overrides: Partial<typeof position> = {}, at = now) =>
  planExits({ ...position, ...overrides }, { stop_move_pct: stop, trail_trigger_pct: trail }, settings, at);
const rejected = (result: ReturnType<typeof planExits>) => (result.ok ? 'ok' : result.reason);

describe('EXITS-B2 a moved exit stays inside its bounds', () => {
  it('EXITS-B2 sets the stop from the entry price and keeps the trail start when none is sent', () => {
    const result = plan('-8', null);
    expect(result.ok && [result.stop_price.toFixed(), result.trail_trigger_pct.toFixed()]).toEqual(['0.0000092', '15']);
  });

  it('EXITS-B2 the stop goes no lower than the floor', () => {
    expect(rejected(plan('-50', null))).toBe('ok');
    expect(rejected(plan('-50.5', null))).toBe('STOP_TOO_LOW');
  });

  it('EXITS-B2 the stop stays the gap under the price now and may rise past entry', () => {
    expect(rejected(plan('19', '30'))).toBe('ok');
    expect(rejected(plan('19.5', '30'))).toBe('STOP_TOO_HIGH');
    const kept = plan('10', '30');
    expect(kept.ok && kept.stop_price.toFixed()).toBe('0.000011');
  });

  it('EXITS-B2 the stop stays the line gap under the trail start, sent or stored', () => {
    expect(rejected(plan('13', null))).toBe('ok');
    expect(rejected(plan('13.5', null))).toBe('STOP_ABOVE_TRAIL');
    expect(rejected(plan('8', '10'))).toBe('ok');
    expect(rejected(plan('8.5', '10'))).toBe('STOP_ABOVE_TRAIL');
  });

  it('EXITS-B2 the trail start stays between the line gap and its ceiling', () => {
    expect(rejected(plan('-8', '2'))).toBe('ok');
    expect(rejected(plan('-8', '1.5'))).toBe('TRAIL_TOO_LOW');
    expect(rejected(plan('-8', '100'))).toBe('ok');
    expect(rejected(plan('-8', '100.5'))).toBe('TRAIL_TOO_HIGH');
  });

  it('EXITS-B2 moves come in whole steps', () => {
    expect(rejected(plan('-8.25', null))).toBe('BAD_STEP');
    expect(rejected(plan('-8', '15.2'))).toBe('BAD_STEP');
    expect(rejected(plan('-8.0', '15.0'))).toBe('ok');
  });

  it('EXITS-B2 refuses to check against a stale price', () => {
    expect(rejected(plan('-8', null, {}, new Date(now.getTime() + 600_000)))).toBe('ok');
    expect(rejected(plan('-8', null, {}, new Date(now.getTime() + 601_000)))).toBe('STALE_PRICE');
  });

  it('EXITS-B2 a position without a trail takes no trail start, and its stop is bounded by the price alone', () => {
    const noTrail = { trail_trigger_pct: '0', trail_pct: '0' };
    expect(rejected(plan('-8', '10', noTrail))).toBe('NO_TRAIL');
    const result = plan('19', null, noTrail);
    expect(result.ok && [result.stop_price.toFixed(), result.trail_trigger_pct.toFixed()]).toEqual(['0.0000119', '0']);
  });

  it('EXITS-B2 the request is two decimal strings and nothing else', () => {
    expect(exitsRequestSchema.safeParse({ stop_move_pct: '-8.5', trail_trigger_pct: null }).success).toBe(true);
    for (const body of [
      { stop_move_pct: -8, trail_trigger_pct: null }, { stop_move_pct: '-8' }, { stop_move_pct: '1e2', trail_trigger_pct: null },
      { stop_move_pct: '-8', trail_trigger_pct: '15', closes_by: '2026-12-20T00:00:00Z' },
    ]) expect(exitsRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('EXITS-B5 an armed trail keeps its start', () => {
  it('EXITS-B5 refuses a new trail start once the trail is armed, and lets the stop move', () => {
    const armed = { trail_armed: true };
    expect(rejected(plan('-8', '20', armed))).toBe('TRAIL_ARMED');
    // Armed, the trail start no longer bounds the stop; the price still does.
    const result = plan('18', null, armed);
    expect(result.ok && [result.stop_price.toFixed(), result.trail_trigger_pct.toFixed()]).toEqual(['0.0000118', '15']);
  });
});
