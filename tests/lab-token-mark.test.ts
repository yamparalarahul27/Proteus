/**
 * Token icons: a token without a logo of its own (sample tokens are
 * fictional, and live logos can be missing or fail to load) shows the shared
 * coin shape with the symbol's first letter on it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markLetter } from "../src/lib/lab/token-mark";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

test("the fallback mark shows the symbol's first letter or digit", () => {
  assert.equal(markLetter("MOSS"), "M");
  assert.equal(markLetter("kite"), "K");
  assert.equal(markLetter("$WIF"), "W");
  assert.equal(markLetter("1INCH"), "1");
  assert.equal(markLetter(""), "");
  assert.equal(markLetter("$$$"), "");
});

test("the fallback coin ships as a light 24×24 SVG", () => {
  const svg = read("public/tokens/fallback.svg");
  assert.match(svg, /^<svg[^>]*viewBox="0 0 24 24"/);
  assert.match(svg, /<\/svg>\s*$/);
  // The light version: no dark grey body.
  assert.doesNotMatch(svg, /#717171|#3E3E3E/);
});

test("token marks fall back to the lettered coin, never a two-letter monogram", () => {
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /<FallbackMark\s+symbol=\{symbol\}/);
  assert.match(ui, /\{markLetter\(symbol\)\}/);
  const intro = read("src/components/lab/Intro.tsx");
  assert.match(intro, /if \(failed\) return <FallbackMark symbol=\{coin\.symbol\}/);
  assert.doesNotMatch(ui + intro, /symbol\.slice\(0, 2\)/);
  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-mark\.lt-fallback-mark,[^{]*\{[^}]*url\("\/tokens\/fallback\.svg"\)/);
});
