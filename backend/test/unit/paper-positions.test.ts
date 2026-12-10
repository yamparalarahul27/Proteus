import { expect, it } from 'vitest';
import { buyFill, sellFill } from '../../src/execution/fill-math.js';
import { d } from '../../src/lib/money.js';
import { evaluate } from '../../src/positions/stops.js';

it('PAPER-001 prices the buy and sell from raw quantities and includes both fees in PnL', () => {
  const buy = buyFill({ notional: d('19.97'), outAmountRaw: '2500000', decimals: 6, txFeeUsd: d('0.03') });
  expect(buy).toEqual({ qtyRaw: '2500000', qtyUi: d('2.5'), entryCostUsd: d(20), entryPrice: d(8) });
  expect(sellFill({
    outAmountRaw: '18765000', qtyRaw: buy.qtyRaw, decimals: 6, entryCostUsd: buy.entryCostUsd, txFeeUsd: d('0.015'),
  })).toEqual({ proceedsUsd: d('18.75'), exitPrice: d('7.5'), pnlUsd: d('-1.25') });
});

const closesBy = new Date('2026-01-02T00:00:00Z');
const beforeClose = new Date('2026-01-01T23:59:59Z');
const open = {
  mode: 'paper', entry_price: '100', stop_price: '90', high_price: '100',
  trail_armed: false, trail_trigger_pct: '10', trail_pct: '5', trail_price: null, closes_by: closesBy,
} as const;

it('POS-001 arms at the trigger and preserves the high and trail across pullbacks', () => {
  const below = evaluate({ position: open, price: d('109.99'), now: beforeClose, killSwitch: false });
  expect(below).toEqual({ high: d('109.99'), trailArmed: false, trailPrice: null, exit: null, armedNow: false });
  const at = evaluate({ position: open, price: d(110), now: beforeClose, killSwitch: false });
  expect(at).toEqual({ high: d(110), trailArmed: true, trailPrice: d('104.5'), exit: null, armedNow: true });
  const armed = { ...open, high_price: '110', trail_armed: true, trail_price: '104.5' };
  expect(evaluate({ position: armed, price: d(120), now: beforeClose, killSwitch: false }))
    .toEqual({ high: d(120), trailArmed: true, trailPrice: d(114), exit: null, armedNow: false });
  expect(evaluate({ position: armed, price: d(106), now: beforeClose, killSwitch: false }))
    .toEqual({ high: d(110), trailArmed: true, trailPrice: d('104.5'), exit: null, armedNow: false });
  expect(evaluate({ position: { ...armed, trail_price: '109' }, price: d(110), now: beforeClose, killSwitch: false }))
    .toMatchObject({ trailPrice: d(109) });
});

it('POS-002 checks KILL for auto only, then TRAIL, STOP, and TIME at their boundaries', () => {
  const armed = { ...open, high_price: '110', trail_armed: true, trail_price: '104.5' };
  expect(evaluate({ position: { ...armed, mode: 'auto' }, price: d(90), now: closesBy, killSwitch: true }).exit).toBe('KILL');
  expect(evaluate({ position: armed, price: d(90), now: closesBy, killSwitch: true }).exit).toBe('TRAIL');
  expect(evaluate({ position: { ...armed, mode: 'alert' }, price: d('104.5'), now: closesBy, killSwitch: true }).exit).toBe('TRAIL');
  expect(evaluate({ position: open, price: d(90), now: closesBy, killSwitch: false }).exit).toBe('STOP');
  expect(evaluate({ position: open, price: d('90.01'), now: closesBy, killSwitch: false }).exit).toBe('TIME');
  expect(evaluate({ position: open, price: null, now: closesBy, killSwitch: false }).exit).toBe('TIME');
});

it('POS-003 never arms a disabled trail even as the high rises', () => {
  const result = evaluate({ position: { ...open, trail_trigger_pct: '0' }, price: d(200), now: beforeClose, killSwitch: false });
  expect(result).toEqual({ high: d(200), trailArmed: false, trailPrice: null, exit: null, armedNow: false });
});
