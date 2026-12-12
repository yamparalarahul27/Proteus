import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import book from "../backend/src/contract/fixtures/book-detail.json";
import books from "../backend/src/contract/fixtures/books.json";
import health from "../backend/src/contract/fixtures/health.json";
import position from "../backend/src/contract/fixtures/position-detail.json";
import positions from "../backend/src/contract/fixtures/positions.json";
import proof from "../backend/src/contract/fixtures/proof.json";
import regime from "../backend/src/contract/fixtures/regime.json";
import screener from "../backend/src/contract/fixtures/screener.json";
import token from "../backend/src/contract/fixtures/token-detail.json";
import wsEvent from "../backend/src/contract/fixtures/ws-event.json";
import { positionDetailSchema } from "@lab-contract/schemas";
import { createLabApi, mapPosition, mapScreenToken } from "../src/lib/lab/api";
import {
  books as sampleBooks,
  positions as samplePositions,
  tokens as sampleTokens,
} from "../src/lib/lab/mock-data";
import {
  initialLabData,
  subscribeLabData,
  type LabData,
} from "../src/lib/lab/source";

const url = "https://lab.example";
const positionPage = (
  items = positions.items,
  total = items.length,
  offset = 0,
) => ({ ...positions, items, total, offset });
const liveBook = {
  ...book,
  params: { ...book.params, stop_pct: "6.5", max_hold_hours: 60 },
  risk: {
    ...book.risk,
    risk_per_trade_usd: "45.50",
    max_open: 7,
    pot_usd: "2000.00",
    daily_loss_limit_usd: "90.00",
  },
};
const idleHealth = {
  ...health,
  sources: {
    ...health.sources,
    jupiter: { last_ok_at: null, stale: true, last_error: null },
    rpc: { last_ok_at: null, stale: true, last_error: null },
  },
};
const secondPosition = { ...positions.items[0], id: "second" };
const defaults = {
  "/api/books": books,
  "/api/books/calm-rise": liveBook,
  "/api/positions?status=open&mode=paper&limit=200&offset=0": positionPage(
    positions.items,
    2,
  ),
  "/api/positions?status=open&mode=paper&limit=200&offset=1": positionPage(
    [secondPosition],
    2,
    1,
  ),
  "/api/positions?status=closed&mode=paper&limit=200&offset=0": positionPage(
    [],
  ),
  [`/api/positions/${position.id}`]: position,
  "/api/positions/second": { ...position, id: secondPosition.id },
  "/api/screener": screener,
  "/api/regime": regime,
  "/api/health": idleHealth,
  "/api/proofs": [proof],
};

function mockApi(overrides: Record<string, unknown> = {}) {
  const routes: Record<string, unknown> = { ...defaults, ...overrides };
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const request = new URL(String(input));
    assert.equal(request.origin, url);
    assert.equal(init?.cache, "no-store");
    const path = request.pathname + request.search;
    assert.ok(Object.hasOwn(routes, path), `Unexpected route ${path}`);
    calls.push(path);
    return routes[path] instanceof Response
      ? routes[path]
      : Response.json(routes[path]);
  };
  return { routes, calls, fetcher, api: createLabApi(`${url}/`, { fetcher }) };
}

test("INT-001 validates public reads and maps books, paginated positions, tokens and regime", async () => {
  const { api, calls, routes } = mockApi();
  const [mappedBooks, open, closed, screen, market, status] = await Promise.all(
    [
      api.books(),
      api.positions("open"),
      api.positions("closed"),
      api.screener(),
      api.regime(),
      api.health(),
    ],
  );
  assert.equal(calls.length, 10);
  assert.deepEqual(mappedBooks, [
    {
      ...sampleBooks[0],
      recipe: "calm-rise",
      stopPct: 6.5,
      holdDays: 2.5,
      risk: 45.5,
      maxSlots: 7,
      pot: 2000,
      dailyBrake: 90,
      impactCapPct: 1,
    },
  ]);
  assert.equal(open.length, 2);
  assert.deepEqual(closed, []);
  assert.deepEqual(
    {
      entry: open[0].entry,
      mark: open[0].mark,
      high: open[0].high,
      cost: open[0].cost,
      fees: open[0].fees,
      impact: open[0].impact,
    },
    {
      entry: 0.00001,
      mark: 0.000012,
      high: 0.000012,
      cost: 10,
      fees: 0.01,
      impact: -0.12,
    },
  );
  assert.equal(screen.runAt, screener.run_at);
  assert.deepEqual(
    {
      name: screen.tokens[0].name,
      age: screen.tokens[0].age,
      price: screen.tokens[0].price,
      liquidity: screen.tokens[0].liquidity,
      volume: screen.tokens[0].volume,
    },
    {
      name: token.symbol,
      age: 4,
      price: 0.000012,
      liquidity: 123456.79,
      volume: 76543.21,
    },
  );
  assert.deepEqual(market, {
    state: "RISK_ON",
    solPrice: 146.25,
    solAverage: 143.61,
    breadthPct: 62.5,
    breadthCount: 16,
  });
  assert.deepEqual(status, idleHealth);

  for (const [path, read] of [
    ["/api/books", api.books],
    ["/api/books/calm-rise", api.books],
    [
      "/api/positions?status=open&mode=paper&limit=200&offset=0",
      () => api.positions("open"),
    ],
    [`/api/positions/${position.id}`, () => api.positions("open")],
    ["/api/screener", api.screener],
    ["/api/regime", api.regime],
    ["/api/health", api.health],
    ["/api/proofs", api.proofs],
  ] as const) {
    const original = routes[path];
    routes[path] = { invalid: true };
    await assert.rejects(read, { name: "ZodError" });
    routes[path] = original;
  }
});

test("INT-001 reuses closed position details on the next refresh and still fetches open and newly closed positions", async (t) => {
  const closed = {
    ...positions.items[0],
    id: "closed",
    status: "closed",
    exit_reason: "TIME",
    exit_price: position.last_price,
    closed_at: position.last_price_at,
    unrealized_pnl_usd: null,
    pnl_usd: "2.00",
  };
  const newlyClosed = { ...closed, id: "newly-closed" };
  const detail = {
    ...closed,
    fills: position.fills,
    events: position.events,
  };
  const closedList =
    "/api/positions?status=closed&mode=paper&limit=200&offset=0";
  const cachedDetail = "/api/positions/closed";
  const newDetail = "/api/positions/newly-closed";
  const { routes, calls, fetcher } = mockApi({
    [closedList]: { ...positions, items: [closed], total: 1 },
    [cachedDetail]: detail,
    [newDetail]: { ...detail, id: newlyClosed.id },
  });
  t.mock.timers.enable({ apis: ["setInterval"] });
  t.mock.method(globalThis, "fetch", fetcher);
  const updates: LabData[] = [];
  t.after(subscribeLabData(url, "", (data) => updates.push(data)));
  await setImmediate();
  assert.equal(updates.at(-1)?.status, "live");
  assert.equal(calls.filter((path) => path === cachedDetail).length, 1);

  calls.length = 0;
  routes[closedList] = { ...positions, items: [newlyClosed, closed], total: 2 };
  t.mock.timers.tick(30_000);
  await setImmediate();
  assert.equal(updates.at(-1)?.status, "live");
  assert.ok(calls.includes(closedList));
  assert.ok(calls.includes(newDetail));
  assert.ok(calls.includes(`/api/positions/${position.id}`));
  assert.ok(!calls.includes(cachedDetail));
  assert.deepEqual(
    updates
      .at(-1)
      ?.positions.filter((p) => p.closedAt)
      .map(({ id, exitReason }) => ({ id, exitReason })),
    [
      { id: newlyClosed.id, exitReason: "Time limit" },
      { id: closed.id, exitReason: "Time limit" },
    ],
  );
});

test("INT-002 maps every exit reason and uses the exit price and both fill fees", () => {
  const detail = positionDetailSchema.parse(position);
  const sell = {
    ...detail.fills[0],
    side: "sell" as const,
    fee_usd: "0.02",
    price_impact_pct: "0.5",
  };
  for (const [exit_reason, label] of [
    ["STOP", "Stop hit"],
    ["TRAIL", "Trailing stop"],
    ["TIME", "Time limit"],
    ["KILL", "Kill switch"],
    ["MANUAL", "Manual"],
  ] as const) {
    const closed = mapPosition({
      ...detail,
      status: "closed",
      exit_reason,
      exit_price: "0.000009",
      closed_at: detail.last_price_at,
      fills: [detail.fills[0], sell],
    });
    assert.equal(closed.exitReason, label);
    assert.equal(closed.mark, 0.000009);
    assert.equal(closed.fees, 0.03);
    assert.equal(closed.impact, -0.12);
  }
  assert.equal(
    mapPosition({ ...detail, status: "closing" }).closedAt,
    undefined,
  );
});

test("INT-003 maps screener labels and prefers known token authority values", () => {
  const row = {
    ...screener.rows[0],
    passed: false,
    reasons: [
      "LOW_LIQUIDITY",
      "MINT_AUTHORITY",
      "FREEZE_AUTHORITY",
      "TOO_NEW",
      "LOW_VOLUME",
      "PRICE_GAP",
      "AUTHORITY_UNKNOWN",
      "EXCLUDED",
      "NO_POOL",
      "NO_PRICE",
    ],
  };
  const mapped = mapScreenToken(row);
  assert.deepEqual(mapped.reasons, [
    "Low liquidity",
    "Mint authority active",
    "Freeze authority active",
    "Pool too young",
    "Low volume",
    "Price gap over 2%",
    "Authority status unknown",
    "Excluded token",
    "No liquidity pool",
    "No reference price",
  ]);
  assert.equal(mapped.mintRevoked, false);
  assert.equal(mapped.freezeRevoked, false);
  assert.equal(mapScreenToken(row, token).mintRevoked, true);
  assert.equal(mapScreenToken(row, token).freezeRevoked, true);
  assert.equal(
    mapScreenToken(screener.rows[0], {
      ...token,
      mint_authority_revoked: false,
    }).mintRevoked,
    false,
  );
  assert.equal(
    mapScreenToken({ ...row, reasons: ["AUTHORITY_UNKNOWN"] }).freezeRevoked,
    false,
  );
});

test("INT-003 makes exactly one screener request at any row count", async () => {
  for (const count of [0, 1, 2_100]) {
    const rows = Array.from({ length: count }, (_, i) => ({
      ...screener.rows[0],
      mint: `${token.mint}-${i}`,
    }));
    const { api, calls } = mockApi({ "/api/screener": { ...screener, rows } });
    const screen = await api.screener();
    assert.deepEqual(calls, ["/api/screener"]);
    assert.equal(screen.tokens.length, count);
    if (count) {
      assert.equal(screen.tokens.at(-1)?.name, token.symbol);
      assert.equal(screen.tokens.at(-1)?.mintRevoked, true);
      assert.equal(screen.tokens.at(-1)?.freezeRevoked, true);
    }
  }
});

test("INT-004 uses fixtures with no URL and recovers from failed live requests on the 30s poll", async (t) => {
  const sample = initialLabData("");
  assert.equal(sample.status, "sample");
  assert.equal(sample.books, sampleBooks);
  assert.equal(sample.positions, samplePositions);
  assert.equal(sample.tokens, sampleTokens);
  assert.equal(sample.proofs.length, 1);
  assert.deepEqual(initialLabData(url).positions, []);
  assert.equal(initialLabData(url).status, "loading");

  t.mock.timers.enable({ apis: ["setInterval"] });
  const { routes, calls, fetcher } = mockApi({
    "/api/health": new Response(null, { status: 503 }),
  });
  t.mock.method(globalThis, "fetch", fetcher);
  const updates: LabData[] = [];
  t.after(
    subscribeLabData("", "wss://unused.example", (data) => updates.push(data)),
  );
  assert.deepEqual(calls, []);
  t.after(subscribeLabData(url, "", (data) => updates.push(data)));
  await setImmediate();
  assert.equal(updates.at(-1)?.status, "error");
  assert.deepEqual(updates.at(-1)?.books, []);
  routes["/api/health"] = idleHealth;
  t.mock.timers.tick(29_999);
  await setImmediate();
  assert.equal(updates.at(-1)?.status, "error");
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(updates.at(-1)?.status, "live");
  assert.equal(updates.at(-1)?.asOf, idleHealth.server_time);
  assert.equal(updates.at(-1)?.positions[0].symbol, token.symbol);
});

test("INT-004 refreshes for public WebSocket events and reconnects with capped backoff", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const sockets: FakeSocket[] = [];
  class FakeSocket extends EventTarget {
    sent: string[] = [];
    constructor(readonly url: string) {
      super();
      sockets.push(this);
    }
    send(data: string) {
      this.sent.push(data);
    }
    close() {
      this.dispatchEvent(new Event("close"));
    }
    message(data: object) {
      this.dispatchEvent(
        new MessageEvent("message", { data: JSON.stringify(data) }),
      );
    }
  }
  const originalSocket = Object.getOwnPropertyDescriptor(
    globalThis,
    "WebSocket",
  )!;
  Object.defineProperty(globalThis, "WebSocket", {
    configurable: true,
    value: FakeSocket,
  });
  t.after(() => Object.defineProperty(globalThis, "WebSocket", originalSocket));
  const { calls, fetcher } = mockApi();
  t.mock.method(globalThis, "fetch", fetcher);
  const updates: LabData[] = [];
  const stop = subscribeLabData(url, "wss://lab.example/ws", (data) =>
    updates.push(data),
  );
  t.after(stop);
  await setImmediate();
  assert.equal(sockets[0].url, "wss://lab.example/ws");
  sockets[0].dispatchEvent(new Event("open"));
  assert.deepEqual(sockets[0].sent, ['{"subscribe":["public"]}']);
  sockets[0].message({ type: "ping" });
  sockets[0].message({
    type: "health.changed",
    at: health.server_time,
    data: health,
  });
  await setImmediate();
  assert.equal(updates.length, 1);
  for (const event of [
    wsEvent,
    { type: "regime.changed", at: health.server_time, data: regime.latest },
    { type: "proof.posted", at: health.server_time, data: proof },
  ]) {
    const previous: number = updates.length;
    sockets[0].message(event);
    await setImmediate();
    assert.equal(updates.length, previous + 1);
  }
  for (const wait of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
    const previous = sockets.length;
    sockets.at(-1)?.close();
    t.mock.timers.tick(wait - 1);
    assert.equal(sockets.length, previous);
    t.mock.timers.tick(1);
    assert.equal(sockets.length, previous + 1);
  }
  stop();
  await setImmediate();
  const count = calls.length;
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, count);
});

test("INT-005 client modules reference only the public Lab URLs", () => {
  const modules = [
    "../src/lib/lab/api.ts",
    "../src/lib/lab/source.ts",
    "../src/lib/lab/mock-data.ts",
    "../src/components/lab/PaperDashboard.tsx",
  ]
    .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
    .join("\n");
  const permitted =
    /process\.env\.(NEXT_PUBLIC_LAB_API_URL|NEXT_PUBLIC_LAB_WS_URL)\b/g;
  assert.deepEqual(
    [
      ...new Set([...modules.matchAll(permitted)].map((match) => match[1])),
    ].sort(),
    ["NEXT_PUBLIC_LAB_API_URL", "NEXT_PUBLIC_LAB_WS_URL"],
  );
  assert.doesNotMatch(
    modules.replace(permitted, ""),
    /\bprocess\s*(?:\.|\[)|\bCOINGECKO_API_KEY\b/,
  );
  assert.doesNotMatch(modules, /\/api\/(?:me\/|signals|auth\/|admin\/)/);
});

test("INT-007 shows newest UTC proofs first with short hashes, Solscan links and pending rows", async () => {
  const signature = "test-signature";
  const { api } = mockApi({
    "/api/proofs": [
      proof,
      { ...proof, day: "2026-12-11", tx_signature: signature },
    ],
  });
  assert.deepEqual(await api.proofs(), [
    {
      day: "2026-12-11",
      shortHash: "695dd17f33fc",
      solscanUrl: `https://solscan.io/tx/${signature}`,
    },
    { day: "2026-12-10", shortHash: "695dd17f33fc", solscanUrl: null },
  ]);
});
