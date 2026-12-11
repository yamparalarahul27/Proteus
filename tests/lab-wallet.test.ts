import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base58,
  canTrade,
  createWalletApi,
  fromBase64,
  signAndSubmit,
  signIn,
  toBase64,
  walletErrorText,
  watchWallets,
  WalletApiError,
  type StandardWallet,
} from "../src/lib/lab/wallet";
import {
  blockers,
  checkResults,
  exitPlan,
  holding,
  impactCost,
  positionLevels,
} from "../src/lib/lab/plan";
import { books, positions, tokens, type Position } from "../src/lib/lab/mock-data";

const WALLET = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const text = (s: string) => new TextEncoder().encode(s);

/* --------------------------------------------------------------- encoding */

test("base58 matches the Bitcoin alphabet vectors, leading zeros included", () => {
  assert.equal(base58(new Uint8Array()), "");
  assert.equal(base58(text("a")), "2g");
  assert.equal(base58(text("bbb")), "a3gV");
  assert.equal(base58(Uint8Array.from([0, 0, 0, 0x28, 0x7f, 0xb4, 0xcd])), "111233QC4");
  assert.equal(base58(text("simply a long string")), "2cFupjhnEsSn59qHXstmK2ffpLv2");
});

test("base64 round-trips transaction bytes", () => {
  const bytes = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) % 256);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  assert.equal(toBase64(text("Lab")), "TGFi");
});

/* ---------------------------------------------------------- wallet standard */

const fakeWallet = (features: string[], chains = ["solana:mainnet"]): StandardWallet => ({
  name: "Test Wallet",
  icon: "data:image/svg+xml,<svg/>",
  version: "1.0.0",
  chains,
  accounts: [],
  features: Object.fromEntries(features.map((f) => [f, {}])),
});

test("canTrade needs a Solana chain plus connect, signMessage and signTransaction", () => {
  const full = ["standard:connect", "solana:signMessage", "solana:signTransaction"];
  assert.equal(canTrade(fakeWallet(full)), true);
  assert.equal(canTrade(fakeWallet(full.slice(0, 2))), false);
  assert.equal(canTrade(fakeWallet(full, ["ethereum:1"])), false);
});

test("watchWallets finds wallets that loaded before and after the app", () => {
  const target = new EventTarget();
  const early = fakeWallet([]);
  const late = { ...fakeWallet([]), name: "Late Wallet" };
  // A wallet already on the page answers app-ready.
  target.addEventListener("wallet-standard:app-ready", (e) =>
    (e as CustomEvent).detail.register(early),
  );
  const seen: string[][] = [];
  const stop = watchWallets((ws) => seen.push(ws.map((w) => w.name)), target);
  assert.deepEqual(seen.at(-1), ["Test Wallet"]);

  // A wallet that loads later sends register-wallet with a callback.
  let unregister: () => void = () => {};
  target.dispatchEvent(
    new CustomEvent("wallet-standard:register-wallet", {
      detail: (api: { register: (w: StandardWallet) => () => void }) => {
        unregister = api.register(late);
      },
    }),
  );
  assert.deepEqual(seen.at(-1), ["Test Wallet", "Late Wallet"]);
  unregister();
  assert.deepEqual(seen.at(-1), ["Test Wallet"]);

  stop();
  const count = seen.length;
  target.dispatchEvent(
    new CustomEvent("wallet-standard:register-wallet", {
      detail: (api: { register: (w: StandardWallet) => void }) => api.register(late),
    }),
  );
  assert.equal(seen.length, count, "no updates after stop()");
});

/* -------------------------------------------------------------- backend API */

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };

function mockFetch(routes: Record<string, (call: Call) => [number, unknown]>) {
  const calls: Call[] = [];
  const impl = (async (input: string, init: RequestInit = {}) => {
    const call: Call = {
      url: input,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    };
    calls.push(call);
    const key = `${call.method} ${new URL(input).pathname}`;
    const route = routes[key];
    if (!route) throw new TypeError("fetch failed");
    const [status, body] = route(call);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { impl, calls };
}

const challenge = (message?: string) => ({
  nonce: "n-123",
  message:
    message ??
    `Long-Tail Lab sign-in\nWallet: ${WALLET}\nNonce: n-123\nIssued: 2026-12-11T08:00:00Z`,
  expires_at: "2026-12-11T08:05:00Z",
});

test("signIn signs the documented message and returns a session", async () => {
  const { impl, calls } = mockFetch({
    "GET /api/auth/nonce": () => [200, challenge()],
    "POST /api/auth/verify": () => [200, { token: "tok", expires_at: "2026-12-12T08:00:00Z" }],
  });
  const api = createWalletApi("https://api.test/", impl);
  let signed = "";
  const session = await signIn(api, WALLET, async (m) => {
    signed = new TextDecoder().decode(m);
    return text("sig");
  });
  assert.deepEqual(session, { token: "tok", expiresAt: "2026-12-12T08:00:00Z" });
  assert.equal(signed, challenge().message);
  assert.equal(calls[0].url, `https://api.test/api/auth/nonce?wallet=${WALLET}`);
  assert.deepEqual(calls[1].body, { wallet: WALLET, nonce: "n-123", signature: base58(text("sig")) });
});

test("signIn refuses to sign any other message", async () => {
  for (const message of [
    `Long-Tail Lab sign-in\nWallet: SomeoneElse\nNonce: n-123\nIssued: x`,
    `Long-Tail Lab sign-in\nWallet: ${WALLET}\nNonce: other\nIssued: x`,
    `Approve transfer\nWallet: ${WALLET}\nNonce: n-123\nIssued: x`,
    `${challenge().message}\nAlso approve: everything`,
  ]) {
    const { impl } = mockFetch({ "GET /api/auth/nonce": () => [200, challenge(message)] });
    let asked = false;
    await assert.rejects(
      signIn(createWalletApi("https://api.test", impl), WALLET, async () => {
        asked = true;
        return text("sig");
      }),
      (e: unknown) => e instanceof WalletApiError && e.code === "BAD_CHALLENGE",
    );
    assert.equal(asked, false, "the wallet was never asked to sign");
  }
});

test("API calls send the bearer token and map failures to WalletApiError", async () => {
  const { impl, calls } = mockFetch({
    "GET /api/subscriptions": () => [200, { book_ids: ["calm-rise"] }],
    "DELETE /api/subscriptions/calm-rise": () => [401, { error: { code: "AUTH_FAILED", message: "expired" } }],
    "GET /api/signals": () => [200, { not: "an array" }],
    "POST /api/signals/s%2F1/skip": () => [502, "upstream"],
  });
  const api = createWalletApi("https://api.test", impl);
  assert.deepEqual(await api.subscriptions("tok"), { book_ids: ["calm-rise"] });
  assert.equal(calls[0].headers.authorization, "Bearer tok");

  const expect = async (p: Promise<unknown>, status: number, code: string) =>
    assert.rejects(p, (e: unknown) => e instanceof WalletApiError && e.status === status && e.code === code);
  await expect(api.unfollow("tok", "calm-rise"), 401, "AUTH_FAILED");
  await expect(api.signals("tok"), 200, "BAD_SHAPE");
  await expect(api.skip("tok", "s/1"), 502, "HTTP_ERROR");
  await expect(api.books(), 0, "NETWORK");
});

test("signAndSubmit sends the wallet's signed bytes back as base64", async () => {
  const { impl, calls } = mockFetch({
    "POST /api/signals/sig-1/submit": () => [202, { signal: undefined }],
  });
  const api = createWalletApi("https://api.test", impl);
  const unsigned = Uint8Array.from([1, 2, 3]);
  let seen: Uint8Array | null = null;
  await assert.rejects(
    signAndSubmit(
      api,
      "tok",
      {
        signal_id: "sig-1",
        request_id: "req-1",
        transaction: toBase64(unsigned),
        quote: { in_usd: "100.00", out_amount: "5", out_mint: null, out_symbol: null, out_decimals: null, out_ui_amount: null, price_impact_pct: "0.4" },
        expires_at: "2026-12-11T08:01:00Z",
      },
      async (tx) => {
        seen = tx;
        return Uint8Array.from([9, 9, 9]);
      },
    ),
    // The mock answers without a signal, so the shape check fails; the
    // request that went out is what this test is about.
    (e: unknown) => e instanceof WalletApiError && e.code === "BAD_SHAPE",
  );
  assert.deepEqual(seen, unsigned);
  assert.deepEqual(calls[0].body, {
    request_id: "req-1",
    signed_transaction: toBase64(Uint8Array.from([9, 9, 9])),
  });
});

test("walletErrorText explains errors in plain words", () => {
  assert.match(walletErrorText(new WalletApiError(401, "AUTH_FAILED", "x")), /Sign in again/);
  assert.match(walletErrorText(new WalletApiError(409, "SIGNAL_NOT_PENDING", "x")), /no longer open/);
  assert.match(walletErrorText(new WalletApiError(422, "RISK_REJECT", "impact cap")), /impact cap/);
  assert.match(walletErrorText(new Error("User rejected the request.")), /declined/);
  assert.match(walletErrorText(Object.assign(new Error("x"), { code: 4001 })), /declined/);
});

/* -------------------------------------------------------------------- plan */

const calm = books.find((b) => b.id === "calm-rise")!;
const control = books.find((b) => b.id === "trending-control")!;

test("exitPlan reads the trailing rule, or none", () => {
  assert.deepEqual(exitPlan(calm), { stopPct: calm.stopPct, trailPct: 12, armPct: 15, holdDays: calm.holdDays });
  assert.equal(exitPlan(control).trailPct, null);
  assert.equal(exitPlan(control).armPct, null);
});

test("positionLevels reads the stored stop and trailing stop, with the book's arm level", () => {
  const base = positions.find((p) => p.bookId === "calm-rise")!;
  const p = (trailStop: number | null): Position => ({ ...base, entry: 1, stop: 0.92, high: 1.3, mark: 1.3, trailStop });
  const waiting = positionLevels(p(null), calm);
  assert.equal(waiting.armed, false);
  assert.equal(waiting.trailStop, null);
  assert.equal(waiting.stop, 0.92);
  assert.ok(Math.abs(waiting.arm! - 1.15) < 1e-9);
  const armed = positionLevels(p(1.144), calm);
  assert.equal(armed.armed, true);
  assert.equal(armed.trailStop, 1.144);
  assert.equal(armed.exitAt, armed.trailStop);
});

test("impactCost counts only adverse entry impact", () => {
  const base = positions[0];
  const list = [
    { ...base, cost: 500, impact: 0.4 },
    { ...base, cost: 1000, impact: -0.2 },
  ];
  assert.ok(Math.abs(impactCost(list) - 2) < 1e-9);
});

test("holding measures time used against the position's own limit", () => {
  const p = { ...positions[0], openedAt: "2026-12-01T00:00:00Z", closesBy: "2026-12-08T00:00:00Z", closedAt: undefined };
  const h = holding(p, "2026-12-02T00:00:00Z");
  assert.ok(Math.abs(h.share - 1 / calm.holdDays) < 1e-9);
  assert.equal(h.heldMs, 86_400_000);
});

test("checkResults passes, fails or leaves unknown each of the six checks", () => {
  const token = tokens[0];
  const clean = checkResults({ ...token, codes: [] });
  assert.ok(Object.values(clean).every((v) => v === true));

  // Without a pool, volume, age and the price comparison never ran.
  const noPool = checkResults({ ...token, codes: ["NO_POOL"] });
  assert.equal(noPool.liquidity, false);
  assert.equal(noPool.volume, null);
  assert.equal(noPool.age, null);
  assert.equal(noPool.price, null);
  assert.equal(noPool.mint, true);

  const unknown = checkResults({ ...token, codes: ["AUTHORITY_UNKNOWN"] });
  assert.equal(unknown.mint, null);
  assert.equal(unknown.freeze, null);
  assert.equal(unknown.liquidity, true);

  const mint = checkResults({ ...token, codes: ["MINT_AUTHORITY", "AUTHORITY_UNKNOWN"] });
  assert.equal(mint.mint, false);
  assert.equal(mint.freeze, null);
});

test("blockers ranks the checks that rejected the most tokens", () => {
  const token = tokens[0];
  const ranked = blockers([
    { ...token, passed: false, codes: ["LOW_LIQUIDITY"] },
    { ...token, passed: false, codes: ["LOW_LIQUIDITY", "PRICE_GAP"] },
    { ...token, passed: true, codes: [] },
  ]);
  assert.deepEqual(
    ranked.map((b) => [b.key, b.count]),
    [["liquidity", 2], ["price", 1]],
  );
});
