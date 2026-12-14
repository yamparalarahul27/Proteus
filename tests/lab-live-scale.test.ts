/**
 * Live data at its real size. The production screen holds over 13,000 tokens,
 * of which a few dozen pass. Drawing every row put over a million elements on
 * the Screener, so it draws one page at a time, tokens that passed first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCREEN_PAGE, screenRows } from "../src/lib/lab/plan";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const token = (symbol: string, passed: boolean, name = symbol) => ({ symbol, name, passed });

test("LIVE-001 the screener lists tokens that passed first, otherwise in the screen's order", () => {
  const tokens = [token("A", false), token("B", true), token("C", false), token("D", true)];
  assert.deepEqual(screenRows(tokens, "all", "").map((t) => t.symbol), ["B", "D", "A", "C"]);
  assert.deepEqual(screenRows(tokens, "passed", "").map((t) => t.symbol), ["B", "D"]);
  assert.deepEqual(screenRows(tokens, "rejected", "").map((t) => t.symbol), ["A", "C"]);
  // Search matches symbol or name, in any case, across every token, not just a page.
  const many = Array.from({ length: 500 }, (_, i) => token(`T${i}`, false, `Token ${i}`));
  assert.deepEqual(screenRows([...many, token("BONK", false, "Bonk")], "all", "bonk").map((t) => t.symbol), ["BONK"]);
  assert.equal(screenRows(many, "all", "token 49").length, 11);
  // The input keeps its order.
  assert.deepEqual(tokens.map((t) => t.symbol), ["A", "B", "C", "D"]);
});

test("LIVE-002 the screener draws one page of rows, with the stops list's pager", () => {
  assert.equal(SCREEN_PAGE, 50);
  const screener = read("src/components/lab/Screener.tsx");
  assert.match(screener, /const rows = screenRows\(tokens, result, q\);/);
  assert.match(screener, /rows\.slice\(start, start \+ SCREEN_PAGE\)\.map\(/);
  assert.doesNotMatch(screener, /\{rows\.map\(/);
  // A new filter or search starts again from the first page; a shorter list keeps the page inside it.
  assert.match(screener, /const start = Math\.min\(page\.view === view \? page\.start : 0, last\);/);
  assert.match(screener, /aria-label="Previous tokens"/);
  assert.match(screener, /aria-label="Next tokens"/);
  assert.match(screener, /className="lt-stops-pager lt-rows-pager"/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-panel\.flush > \.lt-rows-pager \{/);
});

test("LIVE-003 counts in the thousands read with a comma", () => {
  const screener = read("src/components/lab/Screener.tsx");
  assert.match(screener, /<Num className="lg">\{grouped\(f\.count\)\}<\/Num>/);
  assert.match(screener, /<Num>\{grouped\(b\.count\)\}<\/Num>/);
  assert.match(read("src/components/lab/ui.tsx"), /<span className="lt-num">\{o\.count\.toLocaleString\("en-US"\)\}<\/span>/);
  assert.match(read("src/components/lab/Overview.tsx"), /of \{tokens\.length\.toLocaleString\("en-US"\)\} trending tokens/);
  assert.match(read("src/components/lab/Intro.tsx"), /\{facts\.passed\} of \{facts\.screened\.toLocaleString\("en-US"\)\}/);
});

test("LIVE-004 count columns grow to the widest count instead of a fixed width", () => {
  const css = read("src/components/lab/lab.css");
  // One shared column per list (a subgrid), so short and long counts line up.
  assert.match(css, /\.lt-funnel \{\s*display: grid;\s*grid-template-columns: minmax\(52px, max-content\) minmax\(0, 1fr\);/);
  assert.match(css, /\.lt-funnel li \{[^}]*grid-column: 1 \/ -1;[^}]*grid-template-columns: subgrid;/);
  assert.match(css, /\.lt-blockers \{\s*display: grid;\s*grid-template-columns: 18px minmax\(96px, 130px\) minmax\(0, 1fr\) minmax\(22px, max-content\);/);
  assert.match(css, /\.lt-blockers li \{[^}]*grid-template-columns: subgrid;/);
  assert.doesNotMatch(css, /grid-template-columns: 52px minmax\(0, 1fr\);/);
  // The Screener's list has a class of its own; lt-screen-list is the Overview's.
  assert.match(read("src/components/lab/Screener.tsx"), /className="lt-panel flush lt-screen-table"/);
});
