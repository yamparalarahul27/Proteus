import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { StopScorecard } from "@lab-contract/schemas";
import { createLabApi } from "../src/lib/lab/api";
import {
  caseState,
  createStopCardStore,
  elapsedText,
  evidenceDays,
  overrunText,
  sampleStopDetail,
  sampleStopScorecard,
  stopCardStatus,
  stopEvidence,
  stopSummary,
  type StopCardState,
} from "../src/lib/lab/stops";

const fixture = <T>(name: string): T =>
  JSON.parse(
    readFileSync(join(process.cwd(), "backend/src/contract/fixtures", `${name}.json`), "utf8"),
  ) as T;
const mixed = fixture<StopScorecard>("stop-scorecard");
const empty = fixture<StopScorecard>("stop-scorecard-empty");

/** A load the test settles by hand, recording the signal it was given. */
function deferredLoads() {
  const calls: {
    bookId: string;
    offset: number;
    signal: AbortSignal;
    resolve: (card: StopScorecard) => void;
    reject: (error: Error) => void;
  }[] = [];
  const load = (bookId: string, offset: number, signal: AbortSignal) =>
    new Promise<StopScorecard>((resolve, reject) => calls.push({ bookId, offset, signal, resolve, reject }));
  return { calls, load };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("STOPCARD-005 the sample card reads 4 stops, 3 closed, 1 still closing, 1 incomplete and 1 of 2 graded within budget", () => {
  const card = sampleStopScorecard("trending-control");
  assert.deepEqual(card, mixed);
  const s = stopSummary(card);
  assert.equal(s.triggered, 4);
  assert.equal(s.closed, 3);
  assert.equal(s.stillClosing, 1);
  assert.equal(s.incomplete, 1);
  assert.equal(s.graded, 2);
  assert.equal(s.gradedLine, "1 of 2 graded exits within budget");
  assert.equal(s.withinPct, 50);
  assert.equal(s.worst?.position_id, "pos_sample_stop_over");
  // triggered = closed + still closing; closed = within + over + incomplete
  assert.equal(s.triggered, s.closed + s.stillClosing);
  assert.equal(s.closed, s.within + s.over + s.incomplete);
});

test("STOPCARD-005 the worst sample case reads $3.01 over budget, one retry and a fill 33 s after the trigger", () => {
  const worst = stopSummary(sampleStopScorecard("trending-control")).worst!;
  assert.equal(worst.planned_loss_usd, "10.01");
  assert.equal(worst.outcome.paper_loss_usd, "13.02");
  assert.equal(overrunText(worst.outcome), "$3.01 over budget");
  assert.equal(elapsedText(worst.outcome.elapsed_ms), "33s");
  assert.equal(worst.retry_count, 1);
  const within = mixed.cases.items.find((c) => c.position_id === "pos_sample_stop_within")!;
  assert.equal(within.outcome.state, "resolved");
  if (within.outcome.state === "resolved") assert.equal(overrunText(within.outcome), "$0.20 under budget");
  assert.equal(elapsedText(65_000), "1m 05s");
  assert.equal(elapsedText(7_380_000), "2h 03m");
});

test("STOPCARD-005 each case reads as within, over, still closing or incomplete", () => {
  assert.deepEqual(
    mixed.cases.items.map((c) => [c.position_id, caseState(c)]),
    [
      ["pos_sample_stop_over", "over"],
      ["pos_sample_stop_pending", "closing"],
      ["pos_sample_stop_legacy", "incomplete"],
      ["pos_sample_stop_within", "within"],
    ],
  );
});

test("STOPCARD-005 a sub-cent overrun still reads as over budget, and an exact match as on budget", () => {
  assert.equal(overrunText({ shortfall_usd: "0.00", within_budget: false }), "Under $0.01 over budget");
  assert.equal(overrunText({ shortfall_usd: "0.00", within_budget: true }), "On budget");
  assert.equal(overrunText({ shortfall_usd: "1234.50", within_budget: false }), "$1,234.50 over budget");
});

test("STOPCARD-005 other sample books get an empty card with their own id", () => {
  for (const id of ["calm-rise", "steady-climber"]) {
    const card = sampleStopScorecard(id);
    assert.equal(card.book_id, id);
    assert.deepEqual(card.summary, empty.summary);
    assert.deepEqual(card.cases.items, []);
    const s = stopSummary(card);
    assert.equal(s.gradedLine, "No graded exits yet");
    assert.equal(s.withinPct, null);
    assert.equal(s.worst, null);
  }
});

test("STOPCARD-005 the worst case's evidence spans two UTC days, in sequence order", () => {
  const worst = stopSummary(mixed).worst!;
  const detail = sampleStopDetail(worst.position_id);
  assert.ok(detail);
  const steps = stopEvidence(detail, worst);
  assert.deepEqual(
    steps.map((s) => [s.seq, s.kind, s.day]),
    [
      [455, "ENTRY_FILLED", "2026-12-10"],
      [501, "EXIT_TRIGGERED", "2026-12-10"],
      [502, "EXIT_RETRY", "2026-12-10"],
      [503, "EXIT_FILLED", "2026-12-11"],
    ],
  );
  assert.deepEqual(evidenceDays(steps), ["2026-12-10", "2026-12-11"]);
  assert.equal(steps[2]!.note, "Quote request timed out");
  assert.equal(sampleStopDetail("pos_sample_stop_pending"), null);
});

test("STOPCARD-005 a live card loads, and a known book with no stops is ready rather than an error", async () => {
  const { calls, load } = deferredLoads();
  const seen: StopCardState[] = [];
  const store = createStopCardStore({ load, onChange: (s) => seen.push(s) });
  store.select("calm-rise");
  assert.equal(stopCardStatus(store.get()), "loading");
  calls[0]!.resolve(empty);
  await settle();
  assert.equal(stopCardStatus(store.get()), "ready");
  assert.equal(store.get().card?.summary.triggered, 0);
  assert.equal(store.get().readAt, empty.as_of);
  assert.ok(seen.length >= 2);
  store.dispose();
});

test("STOPCARD-005 a failed first request shows an error, and a failed refresh keeps the last card and its time", async () => {
  const { calls, load } = deferredLoads();
  const store = createStopCardStore({ load, onChange: () => {} });
  store.select("trending-control");
  calls[0]!.reject(new Error("offline"));
  await settle();
  assert.equal(stopCardStatus(store.get()), "error");
  assert.equal(store.get().card, null);

  store.refresh();
  calls[1]!.resolve(mixed);
  await settle();
  assert.equal(stopCardStatus(store.get()), "ready");

  store.refresh();
  calls[2]!.reject(new Error("offline"));
  await settle();
  assert.equal(stopCardStatus(store.get()), "stale");
  assert.equal(store.get().card, mixed);
  assert.equal(store.get().readAt, mixed.as_of);
  assert.ok(store.get().error);
  store.dispose();
});

test("STOPCARD-005 switching books cancels the earlier request and ignores its late answer", async () => {
  const { calls, load } = deferredLoads();
  const store = createStopCardStore({ load, onChange: () => {} });
  store.select("trending-control");
  store.select("calm-rise");
  assert.equal(calls[0]!.signal.aborted, true);
  assert.equal(calls[1]!.signal.aborted, false);
  assert.equal(store.get().card, null, "the new book does not show the old book's card");
  calls[1]!.resolve(empty);
  calls[0]!.resolve(mixed);
  await settle();
  assert.equal(store.get().bookId, "calm-rise");
  assert.equal(store.get().card, empty);
  store.dispose();
});

test("STOPCARD-005 the worst case comes from the summary even when it is outside the current page", async () => {
  const pageTwo: StopScorecard = { ...mixed, cases: { ...mixed.cases, items: [], offset: 50 } };
  assert.equal(stopSummary(pageTwo).worst?.position_id, "pos_sample_stop_over");

  const urls: string[] = [];
  const api = createLabApi("https://lab.example/", (async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response(JSON.stringify(pageTwo), { status: 200 });
  }) as typeof fetch);
  const card = await api.stopScorecard("trending-control", 50);
  assert.deepEqual(urls, ["https://lab.example/api/books/trending-control/stop-scorecard?limit=50&offset=50"]);
  assert.equal(card.summary.worst_over_budget?.position_id, "pos_sample_stop_over");

  const broken = createLabApi("https://lab.example", (async () =>
    new Response(JSON.stringify({ ...mixed, method: "other" }), { status: 200 })) as typeof fetch);
  await assert.rejects(broken.stopScorecard("trending-control"));
});

test("STOPCARD-005 a closed page keeps the card while the next page loads", async () => {
  const { calls, load } = deferredLoads();
  const store = createStopCardStore({ load, onChange: () => {} });
  store.select("trending-control");
  calls[0]!.resolve(mixed);
  await settle();
  store.select("trending-control", 50);
  assert.equal(calls[1]!.offset, 50);
  assert.equal(store.get().card, mixed);
  assert.equal(store.get().pending, true);
  store.dispose();
});
