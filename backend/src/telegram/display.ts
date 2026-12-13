import { Decimal } from 'decimal.js';
import { d, fmtUsd } from '../lib/money.js';

export function displayPrice(value: Decimal.Value): string {
  // Keep ordinary quotes intact and break longer digit runs without a visible separator.
  return d(value).toSignificantDigits(4, Decimal.ROUND_HALF_UP).toFixed().replace(/\d{9}(?=\d)/g, '$&\u200b');
}

export function displaySignedUsd(value: Decimal.Value): string {
  const amount = d(value);
  const grouped = fmtUsd(amount.abs()).replace(/\B(?=(\d{3})+\.)/g, ',');
  return `${amount.lt(0) ? '−' : '+'}$${grouped}`;
}

export function displaySignedPct(value: Decimal, places: number): string {
  return `${value.lt(0) ? '−' : '+'}${value.abs().toFixed(places, Decimal.ROUND_HALF_UP)}%`;
}

export function displayDuration(openedAt: Date, closedAt: Date): string {
  const minutes = Math.max(0, Math.floor((closedAt.getTime() - openedAt.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours === 0 ? `${days}d` : `${days}d ${remainingHours}h`;
}
