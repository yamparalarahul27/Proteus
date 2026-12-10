import { expect, it } from 'vitest';
import { canonical } from '../../src/journal/canonical.js';
import { hashDay, memoText } from '../../src/journal/proof.js';

it('PROOF-001 sorts keys recursively and normalizes repository and API rows', () => {
  const row = {
    seq: '7', at: new Date('2026-12-09T05:30:00+05:30'), kind: 'TEST',
    book_id: null, position_id: null,
    payload: { z: [{ b: 2, a: 1 }, 'two words'], 2: false, 10: true },
  };
  const expected = '{"at":"2026-12-09T00:00:00.000Z","book_id":null,"kind":"TEST",'
    + '"payload":{"10":true,"2":false,"z":[{"a":1,"b":2},"two words"]},"position_id":null,"seq":7}';
  expect(canonical(row)).toBe(expected);
  expect(canonical({ ...row, seq: 7, at: '2026-12-09T00:00:00Z' })).toBe(expected);
});

it('PROOF-002 hashes a three-row fixture in sequence order', () => {
  const rows = [
    { seq: '9', at: '2026-12-09T23:59:59.999Z', book_id: null, position_id: null, kind: 'C', payload: { a: [true, null] } },
    { seq: '2', at: '2026-12-09T00:00:00.000Z', book_id: null, position_id: null, kind: 'A', payload: {} },
    { seq: '5', at: '2026-12-09T12:00:00.125Z', book_id: 'calm-rise', position_id: 'p1', kind: 'B', payload: { z: 2, a: 1 } },
  ];
  // Computed once with node:crypto createHash('sha256').update(lines.join('\n')).digest('hex'),
  // using these hand-written lines:
  // {"at":"2026-12-09T00:00:00.000Z","book_id":null,"kind":"A","payload":{},"position_id":null,"seq":2}
  // {"at":"2026-12-09T12:00:00.125Z","book_id":"calm-rise","kind":"B","payload":{"a":1,"z":2},"position_id":"p1","seq":5}
  // {"at":"2026-12-09T23:59:59.999Z","book_id":null,"kind":"C","payload":{"a":[true,null]},"position_id":null,"seq":9}
  expect(hashDay(rows)).toEqual({
    sha256: 'e7f0f7e1d8115a87c242241a943cf274d2c3e9cc67b323a54fde640a32e4d8ad',
    rowCount: 3, firstSeq: 2, lastSeq: 9,
  });
});

it('PROOF-002 hashes an empty day as SHA-256 of the empty string', () => {
  expect(hashDay([])).toEqual({
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    rowCount: 0, firstSeq: null, lastSeq: null,
  });
});

it('PROOF-003 formats populated and empty memos exactly', () => {
  const sha256 = 'a'.repeat(64);
  const day = '2026-12-09';
  expect(memoText(day, { sha256, rowCount: 3, firstSeq: 2, lastSeq: 9 }))
    .toBe(`LTL proof v1 ${day} sha256=${sha256} rows=3 seq=2-9`);
  expect(memoText(day, { sha256, rowCount: 0, firstSeq: null, lastSeq: null }))
    .toBe(`LTL proof v1 ${day} sha256=${sha256} rows=0 seq=none`);
});
