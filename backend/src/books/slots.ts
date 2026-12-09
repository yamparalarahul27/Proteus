export function currentSlot(now: Date, intervalHours: number, offsetMin: number): Date {
  if (!Number.isInteger(intervalHours) || intervalHours < 1) {
    throw new RangeError('Book interval must be a positive whole number of hours');
  }
  if (!Number.isInteger(offsetMin) || offsetMin < 0 || offsetMin >= 60) {
    throw new RangeError('Book slot offset must be a whole minute within the hour');
  }

  // Subtract the offset first so times before the first slot round into the previous UTC day.
  const slot = new Date(now.getTime() - offsetMin * 60_000);
  const hour = Math.floor(slot.getUTCHours() / intervalHours) * intervalHours;
  slot.setUTCHours(hour, offsetMin, 0, 0);
  return slot;
}

export function nextSlot(now: Date, intervalHours: number, offsetMin: number): Date {
  const slot = currentSlot(now, intervalHours, offsetMin);
  // At midnight the hour schedule starts again, even if the interval does not divide 24.
  slot.setUTCHours(Math.min(24, slot.getUTCHours() + intervalHours), offsetMin, 0, 0);
  return slot;
}
