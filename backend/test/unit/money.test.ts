import { expect, it } from 'vitest';
import { d, fmtPrice, fmtUsd, fromRaw, toRaw } from '../../src/lib/money.js';

it.each([
  [0, '123', '123'],
  [6, '9007199254740993.123456', '9007199254740993123456'],
  [9, '0.000000001', '1'],
])('LIB-001 converts %i decimal places exactly', (decimals, ui, raw) => {
  expect(toRaw(d(ui), decimals)).toBe(raw);
  expect(fromRaw(raw, decimals).eq(ui)).toBe(true);
});

it('LIB-001 rounds toward zero without carrying a discarded digit into raw units', () => {
  const raw = '9'.repeat(40);
  expect(toRaw(`${raw}.9`, 0)).toBe(raw);
  expect(toRaw('-1.23456789', 6)).toBe('-1234567');
  expect(toRaw('0.0000000009', 9)).toBe('0');
  expect(fromRaw(raw, 9).toFixed()).toBe(`${'9'.repeat(31)}.999999999`);
  expect(d(raw).plus(1).toFixed()).toBe(`1${'0'.repeat(40)}`);
  expect(d(raw).minus(1).toFixed()).toBe(`${'9'.repeat(39)}8`);
});

it('LIB-002 formats USD to two places using half-up rounding', () => {
  expect(fmtUsd('12')).toBe('12.00');
  expect(fmtUsd(d('1.005'))).toBe('1.01');
  expect(fmtUsd('-1.005')).toBe('-1.01');
  expect(fmtUsd('1.0049')).toBe('1.00');
});

it('LIB-002 formats prices to at most ten significant digits without exponents', () => {
  expect(fmtPrice('0')).toBe('0');
  expect(fmtPrice('0.000000012345678956')).toBe('0.00000001234567896');
  expect(fmtPrice('1234567890123456789012')).toBe('1234567890000000000000');
  expect(fmtPrice(d('9.9999999995'))).toBe('10');
});
