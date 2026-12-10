import type { JournalRow } from './journal.js';

export type CanonicalRow = Omit<JournalRow, 'seq' | 'at'> & { seq: string | number; at: Date | string };

export function sequenceNumber(value: string | number): number {
  const seq = Number(value);
  if (!Number.isSafeInteger(seq)) throw new RangeError('Journal sequence exceeds the API integer range');
  return seq;
}

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    // Joining serialized keys keeps numeric-looking keys in lexical order, too.
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${sortedJson(object[key])}`).join(',')}}`;
  }
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError('Expected a JSON value in journal row');
  return json;
}

export function canonical({ seq, at, kind, book_id, position_id, payload }: CanonicalRow): string {
  return sortedJson({ seq: sequenceNumber(seq), at: new Date(at).toISOString(), kind, book_id, position_id, payload });
}
