import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { impactBar } from "../src/lib/lab/quote";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const facts = read("src/components/lab/QuoteFacts.tsx");
const css = read("src/components/lab/lab.css");

test("QUOTE-001 price impact reads as a bar against the buy cap, the cap a fixed tick", () => {
  // With a cap, the bar runs to a quarter past it: the cap sits at 80%.
  assert.deepEqual(impactBar(0.5, 1), { at: 0.4, cap: 0.8 });
  assert.deepEqual(impactBar(2, 1), { at: 1, cap: 0.8 });
  // No quote yet: an empty bar.
  assert.deepEqual(impactBar(null, 1), { at: 0, cap: 0.8 });
  // An exit has no cap: the bar runs to 1%, or a quarter past a larger impact.
  assert.deepEqual(impactBar(0.5, null), { at: 0.5, cap: null });
  assert.deepEqual(impactBar(4, null), { at: 0.8, cap: null });
});

test("QUOTE-002 the quote is a swap: spend, an arrow, receive; then impact as a bar and the time left as a ring", () => {
  assert.match(facts, /<div className=\{`lt-quote \$\{isBuy \? "buy" : "sell"\}`\}>/);
  assert.match(facts, /<div className="lt-quote-swap">/);
  assert.match(facts, /<span className="lt-quote-arrow" aria-hidden>\s*<ArrowRightIcon size=\{16\} \/>/);
  // The token's coin sits on the side it moves: received in a buy, spent in an exit.
  assert.match(facts, /<TokenMark symbol=\{signal\.token\.symbol\} image=\{tokenImage\(signal\.token\.image_url\)\} size=\{22\} \/>/);
  assert.match(facts, /const bar = impactBar\(adverse, isBuy \? regime\.impactCapPct : null\);/);
  assert.match(facts, /<span className=\{`lt-quote-bar\$\{over \? " over" : ""\}`\} aria-hidden>/);
  assert.match(facts, /\{bar\.cap !== null && <i className="cap" style=\{\{ left: `\$\{bar\.cap \* 100\}%` \}\} \/>\}/);
  assert.match(facts, /<TimeRing share=\{share\}>/);
  // A soft violet fill, no heavy table lines.
  assert.match(css, /\.lt-quote \{[^}]*background: linear-gradient\(160deg, color-mix\(in srgb, var\(--brand\) 7%, #fff\), #fff 60%\);/);
  assert.match(css, /\.lt-quote-swap \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\);/);
  assert.doesNotMatch(css, /\.lt-quote[^{]*\{[^}]*border-(left|top)/);
});
