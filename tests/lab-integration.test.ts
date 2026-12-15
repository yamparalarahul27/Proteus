import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type {
  BookDetail,
  Health,
  Page,
  Position as ApiPosition,
  PositionDetail,
  RegimeSnapshot,
  ScreenRow,
  TokenDetail,
} from "@lab-contract/api";
import {
  EXIT_REASON_LABELS,
  LabApiError,
  SCREEN_REASON_LABELS,
  createLabApi,
  exitReasonLabel,
  mapBook,
  mapPosition,
  mapRegime,
  mapScreenRow,
  screenReasonLabel,
} from "../src/lib/lab/api";
import {
  backoffDelay,
  connectLabSocket,
  failedLabData,
  initialLabData,
  labConfig,
  loadLiveData,
  refreshesOn,
  statusLine,
} from "../src/lib/lab/source";
import {
  books,
  netPnl,
  positions,
  tokens,
  type Position,
} from "../src/lib/lab/mock-data";

const root = process.cwd();
const fixture = <T>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(root, "backend/src/contract/fixtures", `${name}.json`),
      "utf8",
    ),
  ) as T;
const bookDetail = fixture<BookDetail>("book-detail");
const positionDetail = fixture<PositionDetail>("position-detail");
const positionPage = fixture<Page<ApiPosition>>("positions");
const screener = fixture<{ run_at: string; rows: ScreenRow[] }>("screener");
const tokenDetail = fixture<TokenDetail>("token-detail");
const regime = fixture<{ latest: RegimeSnapshot; history: RegimeSnapshot[] }>(
  "regime",
);
const health = fixture<Health>("health");
const keys = (value: object) => Object.keys(value).sort();

/** A fetch that serves the contract fixtures like the backend's routes. */
function backend(overrides: Record<string, unknown> = {}, status = 200) {
  const routes: Record<string, unknown> = {
    "/api/books": fixture("books"),
    "/api/books/calm-rise": bookDetail,
    "/api/positions": positionPage,
    [`/api/positions/${positionDetail.id}`]: positionDetail,
    "/api/screener": screener,
    "/api/regime": regime,
    "/api/health": health,
    [`/api/tokens/${tokenDetail.mint}`]: tokenDetail,
    ...overrides,
  };
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if (status !== 200)
      return Response.json(
        { error: { code: "UPSTREAM_UNAVAILABLE", message: "down" } },
        { status },
      );
    const body = routes[url.pathname];
    return body === undefined
      ? Response.json(
          { error: { code: "NOT_FOUND", message: "no" } },
          { status: 404 },
        )
      : Response.json(body);
  }) as typeof fetch;
  return { api: createLabApi("http://backend.test/", fetchImpl), calls };
}

test("INT-009 keeps a live book's mode and run times, which sample books leave out", () => {
  const book = mapBook(bookDetail)!;
  assert.equal(book.liveMode, bookDetail.live_mode);
  assert.equal(book.enabled, bookDetail.enabled);
  assert.equal(book.lastRunAt, bookDetail.last_run_at);
  assert.equal(book.nextRunAt, bookDetail.next_run_at);
  assert.ok(books.every((b) => b.liveMode === undefined && b.lastRunAt === undefined));
});

test("INT-001 maps a book detail onto the existing Book type and fixture copy", () => {
  const mapped = mapBook(bookDetail);
  // Live-only fields (INT-009) aside, the seeded backend book reproduces the fixture book exactly.
  const { liveMode: _mode, enabled: _enabled, lastRunAt: _last, nextRunAt: _next, ...book } = mapped!;
  void [_mode, _enabled, _last, _next];
  assert.deepEqual(
    book,
    books.find((b) => b.id === "calm-rise"),
  );
  assert.deepEqual(keys(book), keys(books[0]));
  const changed = mapBook({
    ...bookDetail,
    params: {
      ...bookDetail.params,
      stop_pct: 9,
      trail_trigger_pct: 0,
      max_hold_hours: 48,
    },
    risk: { ...bookDetail.risk, pot_usd: "2500.00", max_open: 4 },
  })!;
  assert.equal(changed.name, "Calm Rise");
  assert.equal(changed.stopPct, 9);
  assert.equal(changed.trail, "None");
  assert.equal(changed.holdDays, 2);
  assert.equal(changed.pot, 2500);
  assert.equal(changed.maxSlots, 4);
  assert.equal(mapBook({ ...bookDetail, id: "unknown-book" }), null);
});

test("INT-001 maps open and closed positions so netPnl matches the backend PnL", () => {
  const open = mapPosition(positionDetail, positionDetail.fills)!;
  // Live data also says which wallet traded it; the sample is all paper.
  assert.equal(open.mode, "paper");
  assert.deepEqual(keys(open).filter((k) => k !== "mode"), keys(positions[0]));
  assert.equal(open.id, positionDetail.id);
  assert.equal(open.bookId, "calm-rise");
  assert.equal(open.symbol, "BONK");
  assert.equal(open.cost, 9.99);
  assert.equal(open.fees, 0.01);
  assert.equal(open.mark, 0.000012);
  assert.equal(open.high, 0.000012);
  assert.equal(open.impact, 0.12);
  assert.equal(open.openedAt, positionDetail.opened_at);
  assert.equal(open.closedAt, undefined);
  assert.ok(Math.abs(open.cost / open.entry - 1_000_000) < 1e-6);
  assert.ok(
    Math.abs(netPnl(open) - Number(positionDetail.unrealized_pnl_usd)) < 1e-9,
  );

  const closed = mapPosition(
    {
      ...positionDetail,
      status: "closed",
      exit_reason: "TRAIL",
      exit_price: "0.00001199",
      closed_at: "2026-12-11T08:00:00.000Z",
      pnl_usd: "1.99",
      unrealized_pnl_usd: null,
    },
    [
      ...positionDetail.fills,
      {
        side: "sell",
        usd_value: "12.00",
        price_impact_pct: "-0.1",
        fee_usd: "0.01",
        tx_signature: null,
        at: "2026-12-11T08:00:00.000Z",
      },
    ],
  )!;
  assert.deepEqual(keys(closed).filter((k) => k !== "mode"), keys(positions.find((p) => p.closedAt)!));
  assert.equal(closed.closedAt, "2026-12-11T08:00:00.000Z");
  assert.equal(closed.exitReason, "Trailing stop");
  assert.equal(closed.fees, 0.02);
  assert.ok(Math.abs(netPnl(closed) - 1.99) < 1e-9);
  assert.equal(mapPosition({ ...positionDetail, book_id: "other" }, []), null);
});

test("INT-001 maps screen rows and the regime snapshot", () => {
  const token = mapScreenRow(screener.rows[0], tokenDetail);
  assert.deepEqual(keys(token), keys(tokens[0]));
  assert.equal(token.symbol, "BONK");
  assert.equal(token.name, "Bonk");
  assert.equal(token.price, 0.000012);
  assert.equal(token.liquidity, 123456.79);
  assert.equal(token.volume, 76543.21);
  assert.equal(token.age, 4);
  assert.equal(token.mintRevoked, true);
  assert.equal(token.freezeRevoked, true);
  assert.deepEqual(token.reasons, []);
  // The contract has no 24-hour change or price gap; the UI shows a dash.
  assert.ok(Number.isNaN(token.change) && Number.isNaN(token.gap));
  const bare = mapScreenRow({
    ...screener.rows[0],
    passed: false,
    reasons: ["MINT_AUTHORITY"],
  });
  assert.equal(bare.name, "DezX…kpPB");
  assert.equal(bare.mintRevoked, false);
  assert.equal(bare.freezeRevoked, true);
  assert.equal(mapScreenRow(screener.rows[0], undefined, "Bonk").name, "Bonk");

  assert.deepEqual(mapRegime(regime.latest, health, "1"), {
    state: "RISK_ON",
    at: "2026-12-10T08:30:00.000Z",
    solPrice: 146.25,
    sol3dAvg: 143.61,
    breadthUp: 10,
    breadthCount: 16,
    breadthPct: 62.5,
    impactCapPct: 1,
    killSwitch: false,
  });
  assert.equal(mapRegime(null).state, null);
});

test("INT-001 validates every response with the contract schemas", async () => {
  const { api, calls } = backend();
  const data = await loadLiveData(api);
  assert.equal(data.status, "live");
  assert.deepEqual(
    data.books.map((b) => b.id),
    ["calm-rise"],
  );
  assert.equal(data.positions.length, 1);
  assert.equal(data.tokens[0].name, "Bonk");
  assert.equal(data.names.BONK, "Bonk");
  assert.equal(data.regime.killSwitch, false);
  assert.equal(data.asOf, health.server_time);
  assert.equal(data.since, positionDetail.opened_at);
  assert.ok(
    calls.includes("/api/positions?status=all&mode=paper&limit=200&offset=0"),
  );

  const bad = backend({
    "/api/screener": {
      ...screener,
      rows: [{ ...screener.rows[0], price_usd: 0.000012 }],
    },
  });
  await assert.rejects(loadLiveData(bad.api), { name: "ZodError" });
});

test("INT-002 maps exit reasons to the labels the positions table uses", () => {
  assert.deepEqual(EXIT_REASON_LABELS, {
    STOP: "Stop hit",
    TRAIL: "Trailing stop",
    TIME: "Time limit",
    KILL: "Kill switch",
    MANUAL: "Manual",
  });
  assert.equal(exitReasonLabel("TIME"), "Time limit");
  const used = new Set(
    positions.flatMap((p) => (p.exitReason ? [p.exitReason] : [])),
  );
  for (const label of used)
    assert.ok(Object.values(EXIT_REASON_LABELS).includes(label));
});

test("INT-003 maps every documented screen reason code to a screener label", () => {
  const doc = readFileSync(
    join(root, "backend/docs/06-Strategies-and-Risk.md"),
    "utf8",
  );
  const section = doc.slice(
    doc.indexOf("## §1 Screen"),
    doc.indexOf("## §2 Regime"),
  );
  const codes = [...section.matchAll(/^\| \d+ \| `([A-Z_]+)` \|/gm)].map(
    (m) => m[1],
  );
  assert.equal(codes.length, 10);
  for (const code of codes)
    assert.ok(SCREEN_REASON_LABELS[code], `${code} has a label`);
  assert.deepEqual(
    [
      "LOW_LIQUIDITY",
      "MINT_AUTHORITY",
      "FREEZE_AUTHORITY",
      "TOO_NEW",
      "LOW_VOLUME",
      "PRICE_GAP",
    ].map(screenReasonLabel),
    [
      "Low liquidity",
      "Mint authority active",
      "Freeze authority active",
      "Pool too young",
      "Low volume",
      "Price gap over 2%",
    ],
  );
  const shown = new Set(tokens.flatMap((t) => t.reasons));
  for (const label of shown)
    assert.ok(Object.values(SCREEN_REASON_LABELS).includes(label));
  assert.deepEqual(
    ["NO_PRICE", "NO_POOL", "AUTHORITY_UNKNOWN", "EXCLUDED"].map(
      screenReasonLabel,
    ),
    ["No reference price", "No pool", "Authority unchecked", "Excluded token"],
  );
  assert.equal(screenReasonLabel("SOME_NEW_CODE"), "Some new code");
  assert.deepEqual(
    mapScreenRow({
      ...screener.rows[0],
      passed: false,
      reasons: ["TOO_NEW", "PRICE_GAP"],
    }).reasons,
    ["Pool too young", "Price gap over 2%"],
  );
});

test("INT-004 uses the fixtures, labelled as sample data, when no API URL is set", () => {
  for (const config of [labConfig(undefined, undefined), labConfig("", " ")]) {
    assert.deepEqual(config, { apiUrl: null, wsUrl: null });
    const data = initialLabData(config);
    assert.equal(data.status, "sample");
    assert.equal(data.books, books);
    assert.equal(data.positions, positions);
    assert.equal(data.tokens, tokens);
    assert.deepEqual(statusLine(data), {
      label: "Sample data",
      tone: "pending",
      detail: "07 Dec 2026 · 08:30 UTC",
      at: "2026-12-07T08:30:00Z",
    });
  }
});

test("INT-004 shows live data, and an error rather than fixtures when a request fails", async () => {
  const config = labConfig("http://127.0.0.1:8080/", undefined);
  assert.deepEqual(config, {
    apiUrl: "http://127.0.0.1:8080",
    wsUrl: "ws://127.0.0.1:8080/ws",
  });
  const loading = initialLabData(config);
  assert.equal(loading.status, "loading");
  assert.deepEqual(
    [loading.books, loading.positions, loading.tokens],
    [[], [], []],
  );

  const live = await loadLiveData(backend().api);
  assert.equal(statusLine(live).label, "Live · updated 08:30 UTC");

  await assert.rejects(loadLiveData(backend({}, 503).api), (error: unknown) => {
    assert.ok(error instanceof LabApiError);
    assert.equal(error.status, 503);
    assert.equal(error.code, "UPSTREAM_UNAVAILABLE");
    return true;
  });
  const offline = createLabApi("http://backend.test", (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch);
  await assert.rejects(offline.books(), {
    name: "LabApiError",
    code: "NETWORK",
  });

  const failed = failedLabData(loading);
  assert.equal(failed.status, "error");
  assert.deepEqual(
    [failed.books, failed.positions, failed.tokens],
    [[], [], []],
  );
  assert.equal(statusLine(failed).label, "Backend unreachable");
  const stale = failedLabData(live);
  assert.equal(stale.status, "error");
  assert.equal(stale.positions, live.positions);
  assert.notEqual(stale.books, books);
  assert.equal(
    failedLabData(initialLabData(labConfig(undefined, undefined))).status,
    "sample",
  );
});

test("INT-004 refreshes on position and regime events and reconnects with backoff", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map(backoffDelay),
    [1000, 2000, 4000, 8000, 16000, 30000, 30000],
  );
  assert.equal(refreshesOn(JSON.stringify(fixture("ws-event"))), true);
  assert.equal(refreshesOn('{"type":"regime.changed"}'), true);
  assert.equal(refreshesOn('{"type":"health.changed"}'), false);
  assert.equal(refreshesOn('{"type":"ping"}'), false);
  assert.equal(refreshesOn("not json"), false);

  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      sent: string[] = [];
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      constructor(readonly url: string) {
        sockets.push(this);
      }
      send(message: string) {
        this.sent.push(message);
      }
      close() {
        this.onclose?.();
      }
    }
    let stale = 0;
    const disconnect = connectLabSocket(
      "ws://backend.test/ws",
      () => stale++,
      FakeSocket as unknown as typeof WebSocket,
    );
    sockets[0].onopen!();
    assert.deepEqual(sockets[0].sent, ['{"subscribe":["public"]}']);
    sockets[0].onmessage!({ data: '{"type":"position.closed"}' });
    sockets[0].onmessage!({ data: '{"type":"ping"}' });
    assert.equal(stale, 1);
    sockets[0].onclose!();
    mock.timers.tick(999);
    assert.equal(sockets.length, 1);
    mock.timers.tick(1);
    assert.equal(sockets.length, 2);
    sockets[1].onclose!();
    mock.timers.tick(2000);
    assert.equal(sockets.length, 3);
    sockets[2].onopen!(); // a reconnect refreshes once for missed events
    assert.equal(stale, 2);
    disconnect();
    mock.timers.tick(60_000);
    assert.equal(sockets.length, 3);
  } finally {
    mock.timers.reset();
  }
});

test("INT-005 client code reads only the Lab's public variables", () => {
  const files = [
    ...readdirSync(join(root, "src/lib/lab")).map((f) => `src/lib/lab/${f}`),
    ...readdirSync(join(root, "src/components/lab")).map(
      (f) => `src/components/lab/${f}`,
    ),
    ...readdirSync(join(root, "backend/src/contract")).map(
      (f) => `backend/src/contract/${f}`,
    ),
  ].filter((f) => /\.tsx?$/.test(f));
  assert.ok(files.includes("src/lib/lab/source.ts"));
  const read = new Set<string>();
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(
      source,
      /process\.env\s*\[|=\s*process\.env\s*[;,)]/,
      `${file} reads env dynamically`,
    );
    for (const m of source.matchAll(/process\.env\.([A-Z0-9_]+)/g))
      read.add(m[1]);
    assert.doesNotMatch(
      source,
      /COINGECKO_API_KEY|JUPITER_API_KEY|ADMIN_TOKEN|_SECRET|DATABASE_URL|TELEGRAM_BOT_TOKEN|SOLANA_RPC_URL/,
      `${file} names a server secret`,
    );
    // The browser bundle may import only the shared contract from backend/.
    for (const m of source.matchAll(/from\s+["']([^"']+)["']/g))
      assert.ok(!m[1].includes("backend/"), `${file} imports ${m[1]}`);
  }
  assert.deepEqual([...read].sort(), [
    "NEXT_PUBLIC_LAB_API_URL",
    // Switches on moving a real position's exits once backend B21 is live.
    "NEXT_PUBLIC_LAB_USER_STOPS",
    "NEXT_PUBLIC_LAB_WS_URL",
  ]);
});

// Compile-time check: the mappers return the existing frontend types.
const _typed: (Position | null)[] = [mapPosition(positionDetail, [])];
void _typed;

test("INT-007 passes a token's https image_url to the token mark and drops anything else", () => {
  const image =
    "https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg?1696527587";
  const row = (image_url: string | null) => ({ ...screener.rows[0], image_url });
  const position = (image_url: string | null) => ({
    ...positionDetail,
    token: { ...positionDetail.token, image_url },
  });
  assert.equal(mapScreenRow(row(image)).image, image);
  assert.equal(mapPosition(position(image), [])?.image, image);
  for (const bad of [
    null,
    "",
    "missing.png",
    "http://coin-images.coingecko.com/coins/images/1/large/a.png",
    "javascript:alert(1)",
    `https://coin-images.coingecko.com/${"a".repeat(2048)}.png`,
  ]) {
    const label = String(bad).slice(0, 40);
    assert.equal("image" in mapScreenRow(row(bad)), false, label);
    assert.equal("image" in mapPosition(position(bad), [])!, false, label);
  }
});
