import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stopScorecardSchema, type StopScorecard } from "@lab-contract/schemas";
import {
  diffWatch,
  findStopCase,
  markSeen,
  parseWatch,
  signalAvailability,
  snapshotOf,
  startWatch,
  watchKey,
} from "../src/lib/lab/watch";

const BOOKS = ["calm-rise", "steady-climber", "trending-control"] as const;
const mixed = stopScorecardSchema.parse(
  JSON.parse(readFileSync(new URL("../backend/src/contract/fixtures/stop-scorecard.json", import.meta.url), "utf8")),
);
const empty = stopScorecardSchema.parse(
  JSON.parse(readFileSync(new URL("../backend/src/contract/fixtures/stop-scorecard-empty.json", import.meta.url), "utf8")),
);
const T0 = "2026-12-11T09:00:00.000Z";
const T1 = "2026-12-12T09:00:00.000Z";

/** The mixed card after one more stop triggered and the still-closing one resolved over budget. */
function later(): StopScorecard {
  const closing = mixed.cases.items.find((c) => c.outcome.state === "unresolved")!;
  const worst = mixed.summary.worst_over_budget!;
  const resolved = { ...worst, position_id: closing.position_id, token: closing.token };
  const fresh = { ...closing, position_id: "pos_new_stop" };
  return {
    ...mixed,
    as_of: T1,
    summary: {
      ...mixed.summary,
      triggered: mixed.summary.triggered + 1,
      closed: mixed.summary.closed + 1,
      over_budget: mixed.summary.over_budget + 1,
    },
    cases: {
      ...mixed.cases,
      total: mixed.cases.total + 1,
      items: [fresh, ...mixed.cases.items.map((c) => (c.position_id === closing.position_id ? resolved : c))],
    },
  };
}

test("WATCH-001 keeps sample and live watches apart and reads back only a valid watch of a known book", () => {
  assert.notEqual(watchKey("sample"), watchKey("live"));
  const watch = startWatch("trending-control", T0);
  assert.deepEqual(parseWatch(JSON.stringify(watch), BOOKS), watch);
  assert.equal(parseWatch(null, BOOKS), null);
  assert.equal(parseWatch("{not json", BOOKS), null);
  assert.equal(parseWatch(JSON.stringify({ ...watch, bookId: "gone-book" }), BOOKS), null);
  assert.equal(parseWatch(JSON.stringify({ ...watch, v: 2 }), BOOKS), null);
  const seen = markSeen(watch, snapshotOf(mixed, "2026-12-11T08:00:00.000Z", T0));
  assert.deepEqual(parseWatch(JSON.stringify(seen), BOOKS), seen);
  assert.equal(parseWatch(JSON.stringify({ ...seen, seen: { ...seen.seen, stops: "x" } }), BOOKS), null);
});

test("WATCH-002 reports new stops, newly closed stops, a changed over-budget count and the changed cases", () => {
  const seen = snapshotOf(mixed, "2026-12-11T08:00:00.000Z", T0);
  const now = snapshotOf(later(), "2026-12-12T08:00:00.000Z", T1);
  const diff = diffWatch(seen, now, later());
  assert.equal(diff.newStops, 1);
  assert.equal(diff.newlyClosed, 1);
  assert.deepEqual(diff.over, { from: 1, to: 2 });
  assert.equal(diff.within, null);
  assert.equal(diff.ranAt, "2026-12-12T08:00:00.000Z");
  assert.equal(diff.quiet, false);
  assert.equal(diff.changed, true);
  assert.deepEqual(
    diff.cases.map((c) => [c.positionId, c.from, c.to]),
    [
      ["pos_new_stop", null, "unresolved"],
      [mixed.cases.items.find((c) => c.outcome.state === "unresolved")!.position_id, "unresolved", "resolved"],
    ],
  );
});

test("WATCH-003 calls a completed run with no stop changes a quiet run, and no run no change at all", () => {
  const seen = snapshotOf(mixed, "2026-12-11T08:00:00.000Z", T0);
  const quiet = diffWatch(seen, snapshotOf(mixed, "2026-12-11T20:00:00.000Z", T1), mixed);
  assert.equal(quiet.quiet, true);
  assert.equal(quiet.changed, false);
  assert.equal(quiet.ranAt, "2026-12-11T20:00:00.000Z");
  const still = diffWatch(seen, snapshotOf(mixed, "2026-12-11T08:00:00.000Z", T1), mixed);
  assert.deepEqual([still.quiet, still.changed, still.ranAt], [false, false, null]);
  // Sample data has no runs: nothing is invented.
  const sample = diffWatch(snapshotOf(empty, null, T0), snapshotOf(empty, null, T1), empty);
  assert.deepEqual([sample.quiet, sample.changed, sample.ranAt, sample.cases.length], [false, false, null, 0]);
});

test("WATCH-004 states signal availability before any wallet step", () => {
  assert.equal(signalAvailability({ sample: true }).tone, "neutral");
  assert.match(signalAvailability({ sample: true }).label, /sample/i);
  assert.match(signalAvailability({ sample: false, liveMode: "alert", enabled: true }).label, /wallet signals/i);
  assert.equal(signalAvailability({ sample: false, liveMode: "alert", enabled: true }).signals, true);
  assert.equal(signalAvailability({ sample: false, liveMode: "off", enabled: true }).signals, false);
  assert.match(signalAvailability({ sample: false, liveMode: "off", enabled: true }).label, /paper only/i);
  assert.match(signalAvailability({ sample: false, liveMode: "alert", enabled: false }).label, /paused/i);
  assert.equal(signalAvailability({ sample: false, liveMode: "auto", enabled: true }).signals, false);
});

test("STOPCARD-006 finds a linked case on the loaded page, as the worst case, or on an older page", async () => {
  const pages: number[] = [];
  const load = async (offset: number) => {
    pages.push(offset);
    const items = offset === 0 ? mixed.cases.items : [{ ...mixed.cases.items[0], position_id: "pos_old" }];
    return { ...mixed, cases: { ...mixed.cases, total: 51, limit: 50, offset, items } };
  };
  const first = { ...mixed, cases: { ...mixed.cases, total: 51, limit: 50 } };
  const onPage = mixed.cases.items[1].position_id;
  assert.equal((await findStopCase(first, onPage, load))?.position_id, onPage);
  assert.equal((await findStopCase(first, mixed.summary.worst_over_budget!.position_id, load))?.position_id,
    mixed.summary.worst_over_budget!.position_id);
  assert.deepEqual(pages, []);
  assert.equal((await findStopCase(first, "pos_old", load))?.position_id, "pos_old");
  assert.deepEqual(pages, [50]);
  assert.equal(await findStopCase(first, "pos_missing", load), null);
});
