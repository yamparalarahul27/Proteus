/**
 * Where Tab should move inside an open modal drawer: from the last item back
 * to the first (Shift+Tab: first to last), and into the drawer when focus is
 * outside it. Null means the browser's own Tab order is fine.
 */
export function wrapTab<T>(
  items: readonly T[],
  current: T | null,
  backwards: boolean,
): T | null {
  if (!items.length) return null;
  const first = items[0];
  const last = items[items.length - 1];
  const at = current === null ? -1 : items.indexOf(current);
  if (at === -1) return backwards ? last : first;
  if (backwards && at === 0) return last;
  if (!backwards && at === items.length - 1) return first;
  return null;
}
