import { Decimal } from 'decimal.js';

Decimal.set({ precision: 40 });

export function d(value: Decimal.Value): Decimal {
  return new Decimal(value);
}

function shift(value: Decimal.Value, places: number): Decimal {
  const amount = d(value);
  if (!amount.isFinite()) return amount;

  // Adjust the exponent exactly so precision rounding can't change a raw unit.
  const [coefficient, exponent] = amount.toExponential().split('e');
  return d(`${coefficient}e${Number(exponent) + places}`);
}

export function toRaw(ui: Decimal | string, decimals: number): string {
  return shift(ui, decimals).toDecimalPlaces(0, Decimal.ROUND_DOWN).toFixed();
}

export function fromRaw(raw: string, decimals: number): Decimal {
  return shift(raw, -decimals);
}

export function fmtUsd(value: Decimal.Value): string {
  return d(value).toFixed(2, Decimal.ROUND_HALF_UP);
}

export function fmtPrice(value: Decimal.Value): string {
  return d(value).toSignificantDigits(10, Decimal.ROUND_HALF_UP).toFixed();
}
