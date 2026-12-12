import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  BACKDROP_COINS,
  beginCopy,
  coinLogo,
  INTRO_KEY,
  INTRO_SCRIPT,
  INTRO_STEPS,
  introFacts,
  trailWords,
} from "../src/lib/lab/intro";
import { sampleData } from "../src/lib/lab/source";

test("the tour runs welcome, buy, sell, proof, begin, with the sell step marked as the main promise", () => {
  assert.deepEqual(
    INTRO_STEPS.map((s) => s.id),
    ["welcome", "buy", "sell", "proof", "begin"],
  );
  const badged = INTRO_STEPS.filter((s) => s.badge);
  assert.deepEqual(badged.map((s) => s.id), ["sell"]);
  for (const s of INTRO_STEPS) {
    assert.ok(s.title, `${s.id} needs a title`);
    // The welcome step is the title alone; every other step names its part.
    if (s.id === "welcome") assert.equal(s.eyebrow, undefined);
    else assert.ok(s.eyebrow, `${s.id} needs an eyebrow`);
    assert.ok(!s.title.endsWith("."), `${s.id} title is a heading, so no full stop`);
  }
});

test("every place the tour points to is a real Lab page", () => {
  const pages = INTRO_STEPS.flatMap((s) => s.where ?? []);
  assert.ok(pages.length >= 4);
  for (const { label, href } of pages) {
    const file = new URL(`../src/app/(lab)${href === "/" ? "" : href}/page.tsx`, import.meta.url);
    assert.ok(existsSync(file), `${label} → ${href} has no page`);
  }
});

test("the tour quotes the same numbers the sample dashboard shows", () => {
  const facts = introFacts(sampleData());
  assert.equal(facts.screened, 8);
  assert.equal(facts.passed, 4);
  assert.equal(facts.market, "rising");
  assert.deepEqual(facts.exits, {
    book: "Calm Rise",
    stopPct: 8,
    trail: "12% after +15%",
    holdDays: 7,
  });
  assert.deepEqual(facts.bridge, { before: 184.96, fees: 17.25, impact: 22.11, net: 145.6 });
  const b = facts.bridge!;
  assert.equal(Math.round((b.before - b.fees - b.impact) * 100), Math.round(b.net * 100));
});

test("before any data arrives, the tour has nothing to quote and does not break", () => {
  const facts = introFacts({ books: [], positions: [], tokens: [], regime: { state: null } });
  assert.deepEqual(facts, { screened: 0, passed: 0, market: null, exits: null, bridge: null });
  assert.equal(introFacts({ ...sampleData(), regime: { state: "RISK_OFF" } }).market, "falling");
});

test("the last step speaks to sample and live visitors differently", () => {
  const sample = beginCopy("sample");
  const live = beginCopy("live");
  assert.match(sample.text, /sample data/);
  assert.equal(sample.explore, "Explore with sample data");
  assert.doesNotMatch(live.text, /sample/);
  assert.equal(live.explore, "Explore the Lab");
  assert.equal(sample.wallet, "I have a wallet");
  // Approval is shown as a strategy's buy waiting on you; the other two promises are chips.
  assert.equal(sample.approve, "You approve every trade");
  assert.deepEqual(sample.points, ["No sign-up", "Replay any time from Guide"]);
});

/** Runs INTRO_SCRIPT against a fake page. */
function runScript(storage: { getItem(key: string): string | null }) {
  const dataset: Record<string, string> = {};
  new Function("localStorage", "document", INTRO_SCRIPT)(storage, { documentElement: { dataset } });
  return dataset;
}

test("the pre-paint script opens the tour only for a first visit", () => {
  const unseen = runScript({ getItem: () => null });
  assert.equal(unseen.ltIntro, "open");

  const seen = runScript({ getItem: (key) => (key === INTRO_KEY ? "done" : null) });
  assert.equal(seen.ltIntro, undefined);

  const blocked = runScript({
    getItem: () => {
      throw new Error("storage disabled");
    },
  });
  assert.equal(blocked.ltIntro, undefined);
});

test("trail rules read as plain words, and unknown formats fall back", () => {
  assert.deepEqual(trailWords("12% after +15%"), { below: "12% below the high", from: "once up 15%" });
  assert.deepEqual(trailWords("8%"), { below: "8% below the high", from: null });
  assert.equal(trailWords("None"), null);
});

test("the background is a set of popular coins, each once, on screen, with a CoinGecko logo", () => {
  const symbols = BACKDROP_COINS.map((c) => c.symbol);
  assert.ok(BACKDROP_COINS.length >= 16);
  assert.equal(new Set(symbols).size, symbols.length, "no coin twice");
  assert.ok(symbols.includes("SOL") && symbols.includes("JUP") && symbols.includes("BONK"));
  for (const coin of BACKDROP_COINS) {
    const url = new URL(coin.image);
    assert.equal(url.protocol, "https:");
    assert.equal(url.host, "coin-images.coingecko.com", `${coin.symbol} logo host`);
    assert.match(url.pathname, /^\/coins\/images\/\d+\/large\//);
    assert.match(coin.color, /^#[0-9a-f]{6}$/i);
    assert.ok(coin.x >= 0 && coin.x <= 100 && coin.y >= 0 && coin.y <= 100, `${coin.symbol} is on screen`);
  }
});

test("small background coins load CoinGecko's small logo, big ones the large", () => {
  const sol = BACKDROP_COINS.find((c) => c.symbol === "SOL")!;
  assert.equal(coinLogo(sol), sol.image);
  assert.equal(
    coinLogo({ image: sol.image, size: "sm" }),
    "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
  );
});

test("every step has a short label for its dot", () => {
  assert.deepEqual(
    INTRO_STEPS.map((s) => s.label),
    ["Welcome", "When to buy", "When to sell", "The proof", "Get started"],
  );
});
