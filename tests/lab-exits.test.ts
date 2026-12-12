import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ARM_CEILING,
  STOP_FLOOR,
  atMove,
  exitBounds,
  exitsBody,
  exitsChanged,
  ladderWindow,
  moveExit,
  moveOf,
  movePct,
  trailFloor,
  trailStart,
} from "../src/lib/lab/exits";
import { price } from "../src/lib/lab/mock-data";
import { PRACTICE_EXITS, practiceEntry, practiceQuote, practiceSignal } from "../src/lib/lab/practice";
import { createWalletApi } from "../src/lib/lab/wallet";
import { exitsRequestSchema, positionSchema } from "@lab-contract/schemas";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const start = { stop: -8, arm: 15 };

test("EXITS-001 the stop stays under the price now, under the trail line, and no lower than half the entry", () => {
  // Just bought: the price is the entry, so the stop sits at least 1% under it.
  assert.deepEqual(moveExit(start, "stop", 3, 0), { stop: -1, arm: 15 });
  assert.deepEqual(moveExit(start, "stop", -80, 0), { stop: STOP_FLOOR, arm: 15 });
  // Up 20%: the stop may rise past entry to keep a gain, never within 1% of the price,
  // and never within 2% of the trail line.
  assert.deepEqual(moveExit({ stop: -8, arm: 30 }, "stop", 25, 20), { stop: 19, arm: 30 });
  assert.deepEqual(moveExit({ stop: -8, arm: 10 }, "stop", 25, 20), { stop: 8, arm: 10 });
});

test("EXITS-002 the trail line stays above entry and the stop, and at most double the entry", () => {
  assert.deepEqual(moveExit(start, "arm", -5, 0), { stop: -8, arm: 2 });
  assert.deepEqual(moveExit({ stop: 4, arm: 15 }, "arm", 3, 10), { stop: 4, arm: 6 });
  assert.deepEqual(moveExit(start, "arm", 500, 0), { stop: -8, arm: ARM_CEILING });
  const bounds = exitBounds(start, 0);
  assert.deepEqual(bounds, { stop: { min: -50, max: -1 }, arm: { min: 2, max: 100 } });
});

test("EXITS-003 drags snap to half a percent, and tiny drifts don't count as a change", () => {
  assert.equal(moveExit(start, "stop", -9.26, 0).stop, -9.5);
  assert.equal(moveExit(start, "arm", 17.74, 0).arm, 17.5);
  // A stored stop that isn't on the grid is unchanged until someone moves it.
  assert.equal(exitsChanged({ stop: -8.0001, arm: 15 }, start), false);
  assert.equal(exitsChanged({ stop: -8.5, arm: 15 }, start), true);
  assert.equal(exitsChanged({ stop: -8, arm: null }, start), true);
});

test("EXITS-004 each line's dollars, and the least a trade keeps once the trail starts", () => {
  assert.deepEqual(atMove(0.000012, 25, -8), { price: 0.000012 * 0.92, usd: -2 });
  // Calm Rise: trail 12% under the high once it is 15% up keeps at least +1.2%.
  assert.equal(trailFloor(15, 12).toFixed(1), "1.2");
  assert.ok(trailFloor(8.5, 12) < 0);
  assert.equal(moveOf(10, 9.2).toFixed(1), "-8.0");
  assert.deepEqual([movePct(-8), movePct(15), movePct(0.01)], ["−8.0%", "+15.0%", "0.0%"]);
});

test("EXITS-005 the ladder's window holds every line with room to drag", () => {
  assert.deepEqual(ladderWindow([-8, 0, 15]), { lo: -13.75, hi: 20.75 });
  assert.deepEqual(ladderWindow([-2, 0, 1]), { lo: -6, hi: 5 });
});

test("EXITS-006 practice starts from Calm Rise's exits on its fictional fill", () => {
  assert.deepEqual(PRACTICE_EXITS, { stop: -8, arm: 15, trailPct: 12, holdDays: 7 });
  const entry = practiceEntry(practiceQuote(practiceSignal(0)));
  assert.equal(price(entry), "$0.000012");
  const practice = read("src/components/lab/Practice.tsx");
  assert.match(practice, /<StopLadder[\s\S]*?onChange=\{setExits\}/);
  assert.match(practice, /\{ stage: "approved", label: "Exits" \}/);
  // Practice and the ladder stay off the network.
  for (const file of ["src/components/lab/StopLadder.tsx", "src/lib/lab/exits.ts"]) {
    for (const call of ["useWallet", "fetch(", ".setExits("]) assert.ok(!read(file).includes(call), `${file}: ${call}`);
  }
});

test("EXITS-007 real exits move only through B21, and only when it is switched on", async () => {
  const trade = read("src/components/lab/Trade.tsx");
  assert.match(trade, /onChange=\{USER_STOPS_LIVE \? setExits : undefined\}/);
  assert.match(trade, /w\.api\.setExits\(w\.session\.token, p\.id, exitsBody\(exits, set\)\)/);
  assert.match(trade, /arm: trailStart\(p\.trail_trigger_pct, p\.trail_armed, plan\?\.armPct \?\? null\)/);
  assert.match(read("src/lib/lab/exits.ts"), /USER_STOPS_LIVE = process\.env\.NEXT_PUBLIC_LAB_USER_STOPS === "on"/);
  assert.match(read("docs/b21-user-stops.md"), /POST \/api\/me\/positions\/:id\/exits/);

  // The trail start goes only when it moved; null keeps the stored one.
  assert.deepEqual(exitsBody({ stop: -8.26, arm: 15 }, start), { stop_move_pct: "-8.5", trail_trigger_pct: null });
  assert.deepEqual(exitsBody({ stop: -8, arm: 20 }, start), { stop_move_pct: "-8.0", trail_trigger_pct: "20.0" });
  assert.deepEqual(exitsBody({ stop: 4, arm: null }, { stop: 4, arm: null }), { stop_move_pct: "4.0", trail_trigger_pct: null });
  // The position's own trail start wins; an older backend falls back to the strategy's rule.
  assert.deepEqual(
    [trailStart("20", false, 15), trailStart("0", false, 15), trailStart("20", true, 15), trailStart(null, false, 15)],
    [20, null, null, 15],
  );

  // Every body the dashboard can send is one the backend's schema accepts.
  for (const [exits, saved] of [
    [{ stop: -8.26, arm: 15 }, start], [{ stop: -8, arm: 20 }, start], [{ stop: 4, arm: null }, { stop: 4, arm: null }],
  ] as const) exitsRequestSchema.parse(exitsBody(exits, saved));
  const position = JSON.parse(read("backend/src/contract/fixtures/position.json"));
  assert.equal(positionSchema.parse(position).trail_trigger_pct, "15");
  const calls: { method: string; url: string; auth: string | null; body: unknown }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({
      method: String(init.method),
      url,
      auth: new Headers(init.headers).get("authorization"),
      body: JSON.parse(String(init.body)),
    });
    return new Response(JSON.stringify(position), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const saved = await createWalletApi("https://api.test", impl).setExits("tok", "pos 1", exitsBody({ stop: -8, arm: 20 }, start));
  assert.equal(saved.id, position.id);
  assert.deepEqual(calls, [
    {
      method: "POST",
      url: "https://api.test/api/me/positions/pos%201/exits",
      auth: "Bearer tok",
      body: { stop_move_pct: "-8.0", trail_trigger_pct: "20.0" },
    },
  ]);
});

test("EXITS-008 the ladder's lines are sliders a keyboard can move", () => {
  const ladder = read("src/components/lab/StopLadder.tsx");
  assert.match(ladder, /role: "slider"/);
  assert.match(ladder, /"aria-orientation": "vertical"/);
  assert.match(ladder, /"aria-valuetext": valueText\(r\)/);
  assert.match(ladder, /ArrowUp: 0\.5[^}]*PageUp: 5/);
  assert.match(ladder, /setPointerCapture/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-exit\.drag \{\s*cursor: ns-resize;\s*touch-action: none;/);
});

test("tiny token prices keep four significant digits", () => {
  assert.equal(price(0.000012), "$0.000012");
  assert.equal(price(0.00001104), "$0.00001104");
  assert.equal(price(0.0000123456), "$0.00001235");
  assert.equal(price(0.05), "$0.05000");
  assert.equal(price(1.5), "$1.5000");
  assert.equal(price(0), "$0.00000");
});
