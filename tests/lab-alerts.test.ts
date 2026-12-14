/**
 * Follow a strategy: the overview's strategy cards and their Telegram alerts.
 * The backend posts every strategy's trades to one public channel, so each
 * card's alert option opens that channel, and the sheet previews a buy in the
 * channel's own format.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TELEGRAM_URL, buyPost, exitChips, latestBuy } from "../src/lib/lab/alerts";
import { books, positions } from "../src/lib/lab/mock-data";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const book = (id: string) => books.find((b) => b.id === id)!;

// The channel's exact buy template, from the backend contract. Read from the doc,
// not the notifier's code: that imports backend-only packages (pg, decimal.js)
// the app doesn't install, and the doc changes with every change to the post.
const buyTemplate = () => {
  const line = read("backend/docs/03-Contracts.md")
    .split("\n")
    .find((l) => l.startsWith("🟢 <b>{book}</b>"));
  assert.ok(line, "backend/docs/03-Contracts.md has a buy template");
  return line;
};
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => {
    assert.ok(key in values, `a value for {${key}}`);
    return values[key];
  });

test("alerts open the Lab's public Telegram channel", () => {
  assert.equal(TELEGRAM_URL, "https://t.me/longtaillab");
});

test("a card says how its strategy sells, in plain words", () => {
  assert.deepEqual(exitChips(book("calm-rise")), ["Sells at −8%", "Trails the high", "Out in 7 days"]);
  assert.deepEqual(exitChips(book("steady-climber")), ["Sells at −10%", "Trails the high", "Out in 3 days"]);
  // No trailing stop: no chip for one.
  assert.deepEqual(exitChips(book("trending-control")), ["Sells at −10%", "Out in 3 days"]);
  assert.deepEqual(exitChips({ stopPct: 5, trail: "None", holdDays: 1 }), ["Sells at −5%", "Out in 1 day"]);
});

test("the preview uses the strategy's most recent buy", () => {
  const latest = latestBuy(positions, "calm-rise");
  assert.ok(latest);
  const times = positions.filter((p) => p.bookId === "calm-rise").map((p) => Date.parse(p.openedAt));
  assert.equal(Date.parse(latest.openedAt), Math.max(...times));
  assert.equal(latestBuy(positions, "no-such-book"), null);
  assert.equal(latestBuy([], "calm-rise"), null);
});

test("the preview matches the channel's buy post, as the backend contract writes it", () => {
  const post = buyPost("Calm Rise", { symbol: "ABC", cost: 25, entry: 0.0012, stop: 0.00108, impact: 0.12 });
  const expected = fill(buyTemplate(), {
    book: "Calm Rise",
    symbol: "ABC",
    cost: "25.00",
    price: "0.0012",
    stop: "0.00108",
    stop_pct: "−10%",
    adverse_impact: "0.12",
    mode: "paper",
  });
  assert.equal(`${post.lead} <b>${post.book}</b> ${post.text}`, expected);
  // The backend's buyMessage wrote exactly this for the same fill on 13 Dec 2026.
  assert.equal(expected, "🟢 <b>Calm Rise</b> · bought ABC · $25.00 at 0.0012 · stop 0.00108 (−10%) · cost 0.12% · paper");
  assert.match(buyPost("X", { symbol: "T", cost: 1, entry: 1, stop: 0.9, impact: 0 }, "auto").text, / · auto$/);
});

test("the preview writes numbers by the contract's rules", () => {
  const text = (p: { entry: number; stop: number; impact?: number; cost?: number }) =>
    buyPost("X", { symbol: "T", cost: 1, impact: 0, ...p }).text;
  // Prices round to four significant digits and stay plain decimals.
  assert.match(text({ entry: 0.00123456, stop: 0.00111111 }), /at 0\.001235 · stop 0\.001111 \(−10%\)/);
  assert.match(text({ entry: 1.23e-7, stop: 1e-7 }), /at 0\.000000123 · stop 0\.0000001 \(−19%\)/);
  // A zero-width space breaks a long run of digits.
  assert.match(text({ entry: 1.234e-12, stop: 1e-12 }), /at 0\.000000000​001234 · stop 0\.000000000​001 /);
  // Halves round up, as the backend's decimals do: 1.0005 is just under a half as a float.
  assert.match(text({ entry: 1.0005, stop: 0.925 }), /at 1\.001 · stop 0\.925 /);
  assert.match(text({ entry: 1, stop: 0.925 }), /\(−8%\)/);
  assert.match(text({ entry: 1, stop: 0.9, impact: 0.145, cost: 10.005 }), /^· bought T · \$10\.01 at .* · cost 0\.15% · paper$/);
  // Only an adverse impact is a cost: a better fill than quoted costs nothing.
  assert.match(text({ entry: 1, stop: 0.9, impact: -0.05 }), / · cost 0\.00% · /);
  // A stop at entry reads as no move.
  assert.match(text({ entry: 2, stop: 2 }), /\(\+0%\)/);
});

test("the strategy cards replace the watch strip, and every follow path reaches the alerts sheet", () => {
  const watch = read("src/components/lab/Watch.tsx");
  assert.match(watch, /if \(!watch \|\| !book\) return <StrategyCards books=\{books\} \/>;/);
  assert.doesNotMatch(watch, /WatchPrompt/);
  // Cards and the watching card both open the sheet.
  assert.equal(watch.match(/onClick=\{\(\) => openAlerts\(/g)?.length, 2);
  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(shell, /openAlerts: \(bookId: string\) => setAlerts\(\{ open: true, bookId \}\)/);
  assert.match(shell, /<AlertsPanel open=\{alerts\.open\} bookId=\{alerts\.bookId\}/);
  const panel = read("src/components/lab/Alerts.tsx");
  assert.match(panel, /href=\{TELEGRAM_URL\} target="_blank" rel="noreferrer"/);
});

test("strategy cards are black and white, pictured by the strategy's own equity curve", () => {
  const watch = read("src/components/lab/Watch.tsx");
  assert.match(watch, /<CurveArea\s+points=\{equityPoints\(b\.id\)\}/);
  // No decorative icon tiles.
  assert.doesNotMatch(watch, /WavesIcon|MountainsIcon|FireIcon|lt-follow-icon/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-follow-card \{[^}]*background: var\(--surface\)/);
  assert.match(css, /\.lt-curve \.line \{[^}]*stroke: var\(--ink\)/);
  assert.doesNotMatch(css, /lt-tg-button/);
});

test("cards stay small: tags drift in one line, and Watch and Alerts are named icon buttons", () => {
  const watch = read("src/components/lab/Watch.tsx");
  assert.match(watch, /<ExitTicker chips=\{exitChips\(b\)\} \/>/);
  // The second copy only completes the loop, so screen readers skip it.
  assert.match(watch, /<ul className="lt-ticker-track" aria-hidden>/);
  assert.match(watch, /<WatchButton book=\{b\} iconOnly \/>/);
  assert.match(watch, /aria-label=\{iconOnly \? `Watch \$\{book\.name\} on this device` : undefined\}/);
  assert.match(watch, /aria-label=\{`Telegram alerts for \$\{b\.name\}`\}/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-follow-card:hover \.lt-ticker-track,[^{]*\{\s*animation-play-state: paused/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.lt-ticker \{[\s\S]*?\.lt-ticker-track \{[^}]*animation: none/);
});
