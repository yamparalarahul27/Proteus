import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  canonicalRow,
  fetchProofRows,
  fetchProofs,
  hashDay,
  memoText,
  proofSummary,
  sampleProofs,
  sampleRowsFor,
  seqRange,
  sortProofs,
  verifyProof,
  type JournalEvent,
  type Proof,
} from "../src/lib/lab/proofs";

const row = (seq: number, payload: Record<string, unknown> = {}): JournalEvent => ({
  seq,
  at: "2026-12-10T08:06:00Z",
  kind: "ENTRY_FILLED",
  book_id: "calm-rise",
  position_id: null,
  payload,
});

const proof = (day: string, status: Proof["status"], rows = 1): Proof => ({
  day,
  row_count: rows,
  first_seq: rows ? 1 : null,
  last_seq: rows ? rows : null,
  sha256: "0".repeat(64),
  memo: "",
  tx_signature: status === "posted" ? "sig" : null,
  status,
  explorer_url: status === "posted" ? "https://solscan.io/tx/sig" : null,
});

test("the backend's fixture rows reproduce the fixture proof's hash and Memo", async () => {
  const fixture = sampleProofs[0];
  const result = await verifyProof(fixture, sampleRowsFor(fixture.day));
  assert.equal(result.ok, true, result.differences.join("; "));
  assert.equal(result.recomputed.sha256, fixture.sha256);
  assert.equal(result.expectedMemo, fixture.memo);
});

test("canonical rows sort keys at every depth and normalise timestamps", () => {
  assert.equal(
    canonicalRow(row(7, { b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } })),
    '{"at":"2026-12-10T08:06:00.000Z","book_id":"calm-rise","kind":"ENTRY_FILLED",' +
      '"payload":{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1},"position_id":null,"seq":7}',
  );
});

test("the browser hash equals Node's SHA-256 of the seq-ordered canonical rows", async () => {
  const rows = [row(3, { x: "c" }), row(1, { x: "a" }), row(2, { x: "b" })];
  const ordered = [rows[1], rows[2], rows[0]].map(canonicalRow).join("\n");
  const hash = await hashDay(rows);
  assert.equal(hash.sha256, createHash("sha256").update(ordered).digest("hex"));
  assert.deepEqual([hash.rowCount, hash.firstSeq, hash.lastSeq], [3, 1, 3]);
});

test("a changed row fails verification", async () => {
  const fixture = sampleProofs[0];
  const tampered = sampleRowsFor(fixture.day).map((r) => ({
    ...r,
    payload: { ...r.payload, cost_usd: "99.00" },
  }));
  const result = await verifyProof(fixture, tampered);
  assert.equal(result.ok, false);
  assert.ok(result.differences.some((d) => d.includes("SHA-256")));
});

test("a missing row is reported as a row-count and range difference", async () => {
  const result = await verifyProof(sampleProofs[0], []);
  assert.equal(result.ok, false);
  assert.ok(result.differences.some((d) => d.includes("0 public rows")));
  assert.ok(result.differences.some((d) => d.includes("sequence range")));
  assert.match(result.expectedMemo, /rows=0 seq=none$/);
});

test("an empty day's Memo uses seq=none, like the backend", () => {
  assert.equal(
    memoText("2026-12-11", { sha256: "ab", rowCount: 0, firstSeq: null, lastSeq: null }),
    "LTL proof v1 2026-12-11 sha256=ab rows=0 seq=none",
  );
});

test("the summary counts only posted days, newest first", () => {
  const proofs = [
    proof("2026-12-08", "posted", 4),
    proof("2026-12-10", "pending", 2),
    proof("2026-12-09", "posted", 3),
    proof("2026-12-07", "failed", 1),
  ];
  assert.deepEqual(
    sortProofs(proofs).map((p) => p.day),
    ["2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07"],
  );
  assert.deepEqual(proofSummary(proofs), {
    posted: 2,
    open: 2,
    rows: 7,
    latest: "2026-12-09",
    first: "2026-12-08",
  });
  assert.equal(seqRange(proof("2026-12-09", "posted", 3)), "#1 to #3");
  assert.equal(seqRange(proof("2026-12-09", "posted", 0)), "No rows");
});

test("API fetches validate responses and turn failures into plain messages", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const respond = (body: unknown, status = 200) => {
    globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
  };

  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    requested.push(String(input));
    return new Response(JSON.stringify(sampleProofs));
  };
  assert.deepEqual(await fetchProofs("https://api.test"), sampleProofs);
  respond(sampleRowsFor("2026-12-10"));
  assert.equal((await fetchProofRows("https://api.test", "2026-12-10")).length, 1);
  assert.deepEqual(requested, ["https://api.test/api/proofs"]);

  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(fetchProofs("https://api.test"), /Could not reach the Long-Tail Lab API/);
  respond({ error: "down" }, 503);
  await assert.rejects(fetchProofs("https://api.test"), /answered HTTP 503/);
  respond([{ day: "2026-12-10" }]);
  await assert.rejects(fetchProofs("https://api.test"), /unexpected shape/);
});

test("proof client code reads only NEXT_PUBLIC_ environment variables", async () => {
  for (const file of ["src/lib/lab/proofs.ts", "src/components/lab/Proofs.tsx", "src/lib/lab/wallet.ts", "src/components/lab/Trade.tsx"]) {
    const source = await readFile(file, "utf8");
    for (const [, name] of source.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      assert.match(name, /^NEXT_PUBLIC_/, `${file} reads ${name}`);
    }
  }
});
