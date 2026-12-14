import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCREEN_CHECKS, SCREEN_LIMITS, checkLine, checkReach, checkResultsWith, dayLabel, moveOver, priceTicks, shortUsd, tickLabel } from "../src/lib/lab/plan";
import { sampleCloses, tokens as sampleTokens, type ScreenToken } from "../src/lib/lab/mock-data";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const token = (over: Partial<ScreenToken> = {}): ScreenToken => ({
  mint: "Mint111",
  symbol: "TEST",
  name: "Test",
  price: 0.42,
  change: Number.NaN,
  liquidity: 3_570_000,
  volume: 272_400,
  age: 787,
  mintRevoked: true,
  freezeRevoked: true,
  gap: Number.NaN,
  passed: true,
  codes: [],
  reasons: [],
  ...over,
});

test("TOKEN-001 money reads short: three figures, K, M and B", () => {
  assert.equal(shortUsd(3_570_000), "$3.57M");
  assert.equal(shortUsd(272_400), "$272K");
  assert.equal(shortUsd(100_000), "$100K");
  assert.equal(shortUsd(50_000), "$50K");
  assert.equal(shortUsd(1_234_000_000), "$1.23B");
  assert.equal(shortUsd(950), "$950");
  assert.equal(dayLabel("2024-10-18T09:00:00.000Z"), "18 Oct 2024");
});

test("TOKEN-002 each check reads as its value against the threshold the screen uses", () => {
  const t = token();
  assert.equal(checkLine(t, "liquidity"), "$3.57M · needs ≥ $100K");
  assert.equal(checkLine(t, "volume"), "$272K · needs ≥ $50K");
  assert.equal(checkLine(t, "age", { poolCreatedAt: "2024-10-18T09:00:00.000Z" }), "787 days · needs ≥ 3 · created 18 Oct 2024");
  assert.equal(checkLine(token({ age: 1 }), "age"), "1 day · needs ≥ 3");
  // Without a pool the pool checks never ran.
  assert.equal(checkLine(token({ codes: ["NO_POOL"] }), "liquidity"), "No pool · needs ≥ $100K");
});

test("TOKEN-003 authorities say what Solana showed: revoked, active or unknown", () => {
  assert.equal(checkLine(token(), "mint"), "Revoked (checked on Solana)");
  assert.equal(checkLine(token({ freezeRevoked: false, codes: ["FREEZE_AUTHORITY"] }), "freeze"), "Active");
  assert.equal(checkLine(token({ codes: ["AUTHORITY_UNKNOWN"] }), "mint"), "Unknown");
  // The token's own detail, when loaded, is the latest word.
  assert.equal(checkLine(token(), "freeze", { freezeRevoked: null }), "Unknown");
  assert.equal(checkLine(token(), "mint", { mintRevoked: false }), "Active");
  // A sample token is fictional, so it claims no check on Solana.
  assert.equal(checkLine(token({ mint: "sample-kite" }), "mint"), "Revoked");
});

test("TOKEN-004 price agreement is pass or fail only: the API has no gap figure to show", () => {
  assert.equal(checkLine(token(), "price"), "Pool price within 2% of CoinGecko’s price");
  assert.equal(checkLine(token({ passed: false, codes: ["PRICE_GAP"] }), "price"), "Pool price more than 2% from CoinGecko’s price");
  assert.equal(checkLine(token({ codes: ["NO_PRICE"] }), "price"), "No CoinGecko price to compare");
  assert.equal(checkLine(token({ codes: ["NO_POOL"] }), "price"), "No pool to compare");
  // Even a token that carries a gap (the sample ones) shows pass or fail, not a number.
  assert.doesNotMatch(checkLine(token({ gap: 0.4 }), "price"), /0\.4/);
});

test("TOKEN-005 the legend's rules come from the same limits as the values", () => {
  assert.deepEqual(SCREEN_LIMITS, { liquidityUsd: 100_000, volumeUsd: 50_000, poolAgeDays: 3, priceGapPct: 2 });
  const rule = (key: string) => SCREEN_CHECKS.find((c) => c.key === key)?.rule;
  assert.equal(rule("liquidity"), "At least $100K in the pool");
  assert.equal(rule("volume"), "At least $50K traded in 24h");
  assert.equal(rule("age"), "At least 3 days old");
  assert.equal(rule("price"), "Pool and CoinGecko within 2%");
});

test("TOKEN-006 the token's detail loads when asked, once per token, and never for a sample token", () => {
  const detail = read("src/lib/lab/token-detail.ts");
  assert.match(detail, /const resolved = new Map<string, ApiTokenDetail \| null>\(\);/);
  assert.match(detail, /if \(resolved\.has\(mint\) \|\| pending\.has\(mint\)\) return;/);
  assert.match(detail, /export const isSampleMint = \(mint: string\) => mint\.startsWith\("sample-"\);/);
  assert.match(detail, /createLabApi\(apiUrl\)\s*\.token\(mint\)/);
});

test("TOKEN-007 the review sheet shows the token: its checks, its pool, a 30-day chart and where to look further", () => {
  const facts = read("src/components/lab/TokenFacts.tsx");
  const trade = read("src/components/lab/Trade.tsx");
  assert.match(trade, /<TokenFacts mint=\{signal\.token\.mint\} symbol=\{signal\.token\.symbol\} \/>/);
  assert.match(facts, /const detail = useTokenDetail\(mint\);/);
  assert.match(facts, /<CheckFacts token=\{token\} extra=\{extra\} \/>/);
  assert.match(facts, /<small>\{checkLine\(token, c\.key, extra\)\}<\/small>/);
  assert.match(facts, /\.slice\(-30\)\s*\.map\(\(c\) => \(\{ at: c\.ts, value: Number\(c\.close\) \}\)\)/);
  assert.match(facts, /href=\{`https:\/\/www\.geckoterminal\.com\/solana\/pools\/\$\{encodeURIComponent\(pool\.address\)\}`\}\s*target="_blank"\s*rel="noreferrer"/);
  assert.match(facts, /Data by CoinGecko API/);
  // A small loading state while the detail is on its way.
  assert.match(facts, /detail === undefined \? \(\s*<p className="lt-token-pool-wait" role="status">/);
});

test("TOKEN-008 a check's result takes the token's latest authority read, when it has one", () => {
  const t = token({ codes: ["AUTHORITY_UNKNOWN"], passed: false });
  assert.equal(checkResultsWith(t, {}).mint, null);
  assert.equal(checkResultsWith(t, { mintRevoked: true }).mint, true);
  assert.equal(checkResultsWith(t, { freezeRevoked: false }).freeze, false);
  // The pool checks stay the screen's.
  assert.equal(checkResultsWith(token({ codes: ["LOW_LIQUIDITY"], passed: false }), { mintRevoked: true }).liquidity, false);
});

test("TOKEN-009 the screener's token panel loads the detail on open and shows each value, the pool, a chart and the credit", () => {
  const screener = read("src/components/lab/Screener.tsx");
  const panel = screener.slice(screener.indexOf("function TokenDetail("), screener.indexOf("\n}\n", screener.indexOf("function TokenDetail(")));
  // Any row, passed or rejected, loads its detail when the panel opens.
  assert.match(panel, /const detail = useTokenDetail\(t\.mint\);\s*const extra = tokenExtra\(detail\);/);
  assert.match(panel, /<CheckFacts token=\{t\} extra=\{extra\} \/>/);
  assert.match(panel, /<PoolFacts mint=\{t\.mint\} symbol=\{t\.symbol\} detail=\{detail\} \/>/);
  assert.match(panel, /\{live && <CoinGeckoCredit \/>\}/);
  // The old value column is gone: one line holds the value and the limit.
  assert.doesNotMatch(screener, /checkText\(/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-check-list li \{[^}]*grid-template-columns: 36px minmax\(0, 1fr\) 26px;/);
  // The review sheet uses the same list.
  const facts = read("src/components/lab/TokenFacts.tsx");
  assert.match(facts, /<ul className="lt-check-list">/);
  assert.match(facts, /const results = checkResultsWith\(token, extra\);/);
});

test("TOKEN-010 a check with a figure shows how far past its limit the token is, on a log scale", () => {
  const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 0.001, `${a} ≈ ${b}`);
  // The limit sits a third of the way along; ten times it, two thirds; a hundred times, full.
  near(checkReach(token({ liquidity: 100_000 }), "liquidity"), 1 / 3);
  near(checkReach(token({ volume: 500_000 }), "volume"), 2 / 3);
  near(checkReach(token({ age: 300 }), "age"), 1);
  near(checkReach(token({ liquidity: 1e12 }), "liquidity"), 1);
  near(checkReach(token({ volume: 0 }), "volume"), 0);
  near(checkReach(token({ age: 2 }), "age"), (Math.log10(2 / 3) + 1) / 3);
  // Yes-or-no checks have no bar; nor does a token with no pool.
  assert.equal(checkReach(token(), "mint"), null);
  assert.equal(checkReach(token(), "price"), null);
  assert.equal(checkReach(token({ codes: ["NO_POOL"] }), "liquidity"), null);
});

test("TOKEN-011 a sample token has sample daily closes: thirty, repeatable, ending at its price", () => {
  const kite = sampleTokens.find((x) => x.symbol === "KITE")!;
  const closes = sampleCloses(kite);
  assert.equal(closes.length, 30);
  assert.deepEqual(sampleCloses(kite), closes, "the same every time");
  assert.equal(closes[29].value, kite.price);
  assert.ok(closes[0].value < kite.price, "a rising token climbed to its price");
  assert.ok(closes.every((c) => c.value > 0));
  assert.equal(Date.parse(closes[29].at) - Date.parse(closes[28].at), 86_400_000, "a day apart");
});

test("TOKEN-012 the About card is a plain white card, each figure has its bar, and there is always a chart", () => {
  const facts = read("src/components/lab/TokenFacts.tsx");
  const css = read("src/components/lab/lab.css");
  // A plain white card ringed in the checks' colour: no mosaic.
  assert.match(facts, /<section className=\{`lt-token-facts \$\{allPass \? "pass" : "warn"\}`\} aria-label=\{`About \$\{symbol\}`\}>/);
  assert.doesNotMatch(facts, /CornerMosaic/);
  assert.doesNotMatch(css, /\.lt-token-facts > \.lt-mosaic/);
  assert.match(css, /\.lt-token-facts \{[^}]*background: var\(--surface\);[^}]*box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--tone\) 16%, var\(--line\)\);/);
  // The bar: filled to the value, a tick at the limit.
  assert.match(facts, /const reach = checkReach\(token, c\.key\);/);
  assert.match(facts, /<span className="lt-check-bar" aria-hidden style=\{\{ "--reach": `\$\{reach \* 100\}%` \} as CSSProperties\}>/);
  assert.match(css, /\.lt-check-bar > i \{[^}]*width: var\(--reach\);/);
  assert.match(css, /\.lt-check-bar::after \{[^}]*left: 33\.33%;/);
  // The chart comes first and spans the card; a sample token gets a labelled sample chart.
  assert.match(facts, /<PriceChart points=\{closes\} label=\{`\$\{token\.symbol\}: sample daily close`\} \/>/);
  assert.match(facts, /if \(isSampleMint\(mint\)\) \{\s*const sample = sampleTokens\.find\(\(t\) => t\.mint === mint\);\s*return sample \? <SamplePrice token=\{sample\} \/> : null;/);
  assert.match(facts, /Sample prices, not market data/);
  assert.ok(facts.indexOf("<PoolFacts mint={mint}") < facts.indexOf("<CheckFacts token={token}"), "the chart before the checks");
  // In the row, the checks take two columns.
  assert.match(css, /\.lt-review\.inline \.lt-check-list \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});

test("TOKEN-013 a series' move is its last value against its first, in percent; none without two points or a start", () => {
  assert.equal(moveOver([{ value: 2 }, { value: 2.5 }, { value: 3 }]), 50);
  assert.equal(moveOver([{ value: 4 }, { value: 3 }]), -25);
  assert.equal(moveOver([{ value: 1 }]), null);
  assert.equal(moveOver([]), null);
  assert.equal(moveOver([{ value: 0 }, { value: 1 }]), null);
});

test("TOKEN-014 a passed check isn't all green: a soft violet tile and a violet bar, with the round tick the one green mark", () => {
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-check-list \.pass \.lt-check-icon \{ background: color-mix\(in srgb, var\(--brand\) 8%, #fff\); color: var\(--brand\); \}/);
  assert.match(css, /\.lt-check-bar > i \{[^}]*background: var\(--brand\);/);
  assert.match(css, /\.lt-check-list \.pass \.lt-check-state \{ background: var\(--pos\); color: #fff; \}/);
  assert.doesNotMatch(css, /\.lt-check-list \.pass \.lt-check-icon \{[^}]*pos-soft/);
  // A failed or unchecked one keeps its red or grey.
  assert.match(css, /\.lt-check-list \.fail \.lt-check-bar > i \{ background: var\(--neg\); \}/);
  // The tile stands the height of its check: name, value and bar.
  assert.match(css, /\.lt-check-icon \{\s*width: 36px;\s*min-height: 44px;\s*align-self: stretch;/);
});

test("TOKEN-015 the price chart's scale steps in clean numbers that hold every close", () => {
  // Cents for a token near twenty cents: three lines, a nickel apart.
  assert.deepEqual(priceTicks(0.12, 0.19), { ticks: [0.1, 0.15, 0.2], decimals: 2 });
  // Thousands for a big one, labelled short past ten thousand.
  const big = priceTicks(62_000, 66_500);
  assert.deepEqual(big.ticks, [62_000, 64_000, 66_000, 68_000]);
  assert.equal(tickLabel(64_000, big.decimals), "$64K");
  assert.equal(tickLabel(1_500, 0), "$1,500");
  assert.equal(tickLabel(0.15, 2), "$0.15");
  // A tiny price keeps the digits that tell its lines apart.
  const tiny = priceTicks(0.000012, 0.000019);
  assert.deepEqual(tiny.ticks, [0.00001, 0.000015, 0.00002]);
  assert.equal(tickLabel(0.000015, tiny.decimals), "$0.000015");
  // Whatever the range, the lines bracket it, two to five of them, evenly spaced.
  for (const [lo, hi] of [[0.12, 0.19], [1, 1], [0, 0], [3.2, 3.21], [98, 1_040], [0.000012, 0.000019]]) {
    const { ticks } = priceTicks(lo, hi);
    assert.ok(ticks.length >= 2 && ticks.length <= 5, `${lo}–${hi}: ${ticks}`);
    assert.ok(ticks[0] <= lo && ticks[ticks.length - 1] >= hi, `${lo}–${hi} inside ${ticks}`);
    const step = ticks[1] - ticks[0];
    assert.ok(step > 0 && ticks.every((t, i) => !i || Math.abs(t - ticks[i - 1] - step) < step * 1e-6));
  }
  // The KITE sample sits inside its own scale.
  const kite = sampleCloses(sampleTokens.find((x) => x.symbol === "KITE")!).map((c) => c.value);
  const k = priceTicks(Math.min(...kite), Math.max(...kite));
  assert.ok(k.ticks[0] <= Math.min(...kite) && k.ticks[k.ticks.length - 1] >= Math.max(...kite));
});

test("TOKEN-016 the price chart: a violet line and wash, hairline price lines, dates below, and a crosshair by pointer or keys", () => {
  const charts = read("src/components/lab/charts.tsx");
  const facts = read("src/components/lab/TokenFacts.tsx");
  const css = read("src/components/lab/lab.css");
  const chart = charts.slice(charts.indexOf("export function PriceChart("), charts.indexOf("/* ------------------------------------------------------------ line chart */"));
  assert.ok(chart.length > 100, "PriceChart sits before the line chart");
  // Both the sample and the live card draw it; the equity sparkline stays on the overview.
  assert.equal(facts.match(/<PriceChart points=\{closes\}/g)?.length, 2);
  assert.doesNotMatch(facts, /FluidSparkline/);
  // The scale, the smooth line, the dates.
  assert.match(chart, /const \{ ticks, decimals \} = priceTicks\(Math\.min\(\.\.\.values\), Math\.max\(\.\.\.values\)\);/);
  assert.match(chart, /const line = monotonePath\(xy\);/);
  assert.match(chart, /<text key=\{t\} x=\{right \+ 8\} y=\{y\(t\) \+ 4\}>\s*\{tickLabel\(t, decimals\)\}/);
  assert.match(chart, /utcDay\(Date\.parse\(points\[0\]\.at\)\)/);
  assert.match(charts, /const utcDay = \(t: number\) =>\s*new Intl\.DateTimeFormat\("en-GB", \{\s*day: "numeric",/, "8 Nov, not 08 Nov");
  assert.match(chart, /utcDay\(Date\.parse\(points\[points\.length - 1\]\.at\)\)/);
  // The crosshair snaps to the nearest close, by pointer or arrow keys.
  assert.match(chart, /onPointerMove=\{\(e\) => setAt\(nearest\(e\)\)\}/);
  assert.match(chart, /onPointerLeave=\{\(\) => setAt\(null\)\}/);
  assert.match(chart, /tabIndex=\{0\}/);
  assert.match(chart, /e\.key === "ArrowLeft"/);
  assert.match(chart, /e\.key === "ArrowRight"/);
  assert.match(chart, /<div\s+className=\{`lt-price-tip\$\{px > right \/ 2 \? " flip" : ""\}`\}/);
  assert.match(chart, /<strong className="lt-num">\{price\(hit\.value\)\}<\/strong>/);
  // The line and wash in violet, not the move's green or red; hairline grid, solid.
  assert.match(css, /\.lt-price-chart \.line \{[^}]*stroke: var\(--brand\);[^}]*stroke-width: 2;/);
  assert.match(css, /\.lt-price-chart stop \{\s*stop-color: var\(--brand\);/);
  assert.match(css, /\.lt-price-chart \.grid \{[^}]*stroke: var\(--line-2\);[^}]*stroke-width: 1;/);
  assert.doesNotMatch(css.slice(css.indexOf(".lt-price-chart")), /\.lt-price-chart \.grid \{[^}]*dasharray/);
  // It draws in once, and holds still with less motion.
  assert.match(css, /\.lt-price-chart \.line \{[^}]*animation: lt-price-draw 0\.9s var\(--ease\) both;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lt-price-chart \.line,\s*\.lt-price-chart \.area \{\s*animation: none;/);
  // Touch: a sideways drag scrubs, an up-down one still scrolls.
  assert.match(css, /\.lt-price-chart svg \{[^}]*touch-action: pan-y;/);
});

