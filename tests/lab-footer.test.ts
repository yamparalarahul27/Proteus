import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Health } from "@lab-contract/api";
import { mapSources } from "../src/lib/lab/api";
import { initialLabData, sampleData, sourceAge } from "../src/lib/lab/source";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const shell = read("src/components/lab/LabShell.tsx");
const css = read("src/components/lab/lab.css");
const footer = shell.slice(shell.indexOf('<footer className="lt-foot">'), shell.indexOf("</footer>"));

test("FOOT-001 the footer's notes sit centred, each line of them", () => {
  assert.match(css, /\.lt-foot \{[^}]*justify-content: center;[^}]*\}/);
  assert.match(css, /\.lt-foot \{[^}]*text-align: center;[^}]*\}/);
});

test("FOOT-002 Jupiter's logo stands beside the words that name it", () => {
  assert.match(footer, /<span>\s*<JupiterMark \/>\s*<span className="lt-foot-long">Swaps quoted by Jupiter<\/span>\s*<SourceAge /);
  // The JUP token's logo, from the same CoinGecko image host as every token logo.
  assert.match(shell, /const JUPITER_LOGO = "https:\/\/coin-images\.coingecko\.com\/coins\/images\/34188\/small\/jup\.png";/);
  // It names nothing on its own, and a failed load leaves the words alone.
  assert.match(shell, /src=\{JUPITER_LOGO\}[\s\S]{0,160}alt=""[\s\S]{0,160}onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(css, /\.lt-foot > span \{[^}]*display: inline-flex;[^}]*align-items: center;/);
});

test("FOOT-003 the footer tells the UTC time now, once the page runs in the browser", () => {
  assert.match(footer, /<UtcClock \/>/);
  assert.doesNotMatch(footer, /<span>Times in UTC<\/span>/);
  // Hours, minutes and seconds in UTC, 24-hour.
  assert.match(shell, /new Intl\.DateTimeFormat\("en-GB", \{\s*timeZone: "UTC",\s*hour: "2-digit",\s*minute: "2-digit",\s*second: "2-digit",\s*hour12: false,?\s*\}\)/);
  // The server has no clock to show, so the time appears after hydration (useNow is 0 before).
  assert.match(shell, /const now = useNow\(\);[\s\S]{0,400}\{now > 0 && \(/);
  // A machine-readable second, without the milliseconds the clock never shows.
  assert.match(shell, /<time dateTime=\{new Date\(now - \(now % 1000\)\)\.toISOString\(\)\}>/);
  // In the footer's own type, with even-width digits so the line keeps still as the seconds tick.
  assert.match(css, /\.lt-foot time \{\s*font-variant-numeric: tabular-nums;\s*\}/);
});

test("FOOT-004 the footer has no link to the older operations workspace", () => {
  assert.doesNotMatch(footer, /\/operations|Proteus workspace/);
});

const health = JSON.parse(read("backend/src/contract/fixtures/health.json")) as Health;

test("FOOT-005 a source's age reads in minutes, hours and days, never ahead of now", () => {
  const now = Date.parse("2026-12-14T06:57:06Z");
  assert.equal(sourceAge("2026-12-14T06:56:59Z", now), "just now");
  assert.equal(sourceAge("2026-12-14T06:47:55Z", now), "9m ago");
  assert.equal(sourceAge("2026-12-14T04:05:16Z", now), "2h 51m ago");
  assert.equal(sourceAge("2026-12-14T04:57:06Z", now), "2h ago");
  assert.equal(sourceAge("2026-12-11T02:57:06Z", now), "3d 4h ago");
  assert.equal(sourceAge("2026-12-12T06:57:06Z", now), "2d ago");
  // A browser clock a little behind the server's never says "in 1m".
  assert.equal(sourceAge("2026-12-14T06:58:30Z", now), "just now");
});

test("FOOT-006 the live data carries when each source last answered, without its error text", () => {
  assert.deepEqual(mapSources(health), {
    coingecko: { lastOkAt: health.sources.coingecko.last_ok_at, stale: health.sources.coingecko.stale },
    jupiter: { lastOkAt: health.sources.jupiter.last_ok_at, stale: health.sources.jupiter.stale },
    rpc: { lastOkAt: null, stale: true },
  });
  assert.doesNotMatch(JSON.stringify(mapSources(health)), /timed out|last_error/);
  // Sample data and a first live load have no backend to ask.
  assert.equal(sampleData().sources, null);
  assert.equal(initialLabData({ apiUrl: "https://api.example", wsUrl: null }).sources, null);
  assert.match(read("src/lib/lab/source.ts"), /sources: mapSources\(health\),/);
});

test("FOOT-007 the footer says how long ago CoinGecko, Jupiter and the Solana RPC last answered", () => {
  assert.match(footer, /Data by CoinGecko API <ArrowUpRightIcon size=\{13\} \/>\s*<\/a>\s*<SourceAge source=\{data\.sources\?\.coingecko\} \/>/);
  assert.match(footer, /<SourceAge source=\{data\.sources\?\.jupiter\} label="last quote" \/>/);
  // The RPC line appears only with a backend, as sample data has no RPC.
  assert.match(footer, /\{data\.sources && \(\s*<span>\s*<SolanaMark size=\{13\} \/>\s*<span className="lt-foot-long">Solana RPC<\/span>\s*<SourceAge source=\{data\.sources\.rpc\} \/>/);
  // Nothing before the page runs in the browser, and nothing without a backend.
  assert.match(shell, /if \(!source \|\| !now\) return null;/);
  // A source that never answered says so, without a label in front.
  assert.match(shell, /source\.lastOkAt \? \([\s\S]{0,400}\) : \(\s*"no reply yet"\s*\)/);
  // Stale, as the backend judges it: an amber dot in place of the dot separator, and words for screen readers.
  assert.match(shell, /data-stale=\{source\.stale \? "" : undefined\}/);
  assert.match(shell, /source\.stale \? <i className="lt-foot-dot" aria-hidden \/> : <span className="lt-foot-sep">·<\/span>/);
  assert.match(shell, /\{source\.stale && <span className="lt-sr">, stale<\/span>\}/);
  assert.match(css, /\.lt-foot-age\[data-stale\] \{[^}]*color: var\(--warn\);/);
  assert.match(css, /\.lt-foot-dot \{[^}]*background: var\(--warn\);/);
});

test("FOOT-008 the footer sits at the very bottom, under the dock, which floats until the page ends", () => {
  // The footer follows the dock, outside the page body, so the dock settles above it.
  const nav = shell.indexOf("</nav>");
  assert.ok(nav > 0 && shell.indexOf('<footer className="lt-foot">') > nav);
  assert.ok(shell.indexOf('<footer className="lt-foot">') > shell.lastIndexOf("</main>"));
  // The page is a column: body, then dock, then footer, filling at least the screen.
  assert.match(css, /\.lt \{\s*min-height: 100dvh;\s*display: flex;\s*flex-direction: column;/);
  assert.match(css, /\.lt-body \{[^}]*flex: 1 0 auto;/);
  assert.doesNotMatch(css, /padding-bottom: (88|84)px|padding-bottom: calc\((88|84)px/);
  // Sticky, not fixed: it floats while there's more page, then rests in its place.
  const dock = css.slice(css.indexOf(".lt-dock {\n  position:"));
  assert.match(dock, /^\.lt-dock \{\s*position: sticky;\s*bottom: calc\(16px \+ var\(--notice-h\) \+ env\(safe-area-inset-bottom\)\);\s*z-index: 60;\s*align-self: center;/);
  assert.doesNotMatch(dock.slice(0, dock.indexOf("}")), /left: 50%|translate: -50% 0/);
  // The notice strip never covers the footer's last line.
  assert.match(css, /\.lt-foot \{[^}]*padding: 12px 28px calc\(16px \+ var\(--notice-h\) \+ env\(safe-area-inset-bottom\)\);/);
});

test("FOOT-009 a source's age eases to its new width, so the centred line glides instead of jumping", () => {
  assert.match(shell, /function SmoothWidth\(\{ children \}: \{ children: ReactNode \}\)/);
  assert.match(shell, /new ResizeObserver\(\(\[entry\]\) => setWidth\(Math\.ceil\(entry\.borderBoxSize\[0\]\.inlineSize\)\)\)/);
  // No width until it's measured, so the first one never animates from nothing.
  assert.match(shell, /style=\{width === null \? undefined : \{ width \}\}/);
  assert.match(shell, /<SmoothWidth>\s*\{source\.lastOkAt \? \(/);
  assert.match(css, /\.lt-smooth-width \{[^}]*overflow: hidden;[^}]*white-space: nowrap;[^}]*transition: width 0\.4s var\(--ease\);/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lt-smooth-width \{\s*transition: none;/);
});

test("FOOT-010 on phones the footer is logos and icons with times; the long words stay for screen readers", () => {
  // CoinGecko's attribution keeps its words everywhere, as the repo's rules require.
  assert.match(footer, /<CoinGeckoMark size=\{14\} \/> Data by CoinGecko API <ArrowUpRightIcon/);
  assert.doesNotMatch(footer, /lt-foot-long">Data by CoinGecko/);
  // The rest says less on phones: a logo or icon, then the time.
  assert.match(shell, /\{label \? <span className="lt-foot-long">\{label\} <\/span> : ""\}/);
  // The results note is words alone, no icon, and speaks for the wallet in view.
  assert.match(footer, /<span className="lt-foot-long">\s*\{view === "live"\s*\? "Live results are small real trades, not a performance claim"\s*: "Paper results are simulated, not a performance claim"\}\s*<\/span>\s*<span className="lt-foot-short" aria-hidden>\s*\{view === "live" \? "Real trades" : "Simulated"\}\s*<\/span>/);
  assert.doesNotMatch(shell, /NotebookIcon/);
  assert.match(shell, /<ClockIcon size=\{14\} aria-hidden \/>\s*<span className="lt-foot-long">Times in UTC<\/span>/);
  assert.match(shell, /<span className="lt-foot-short" aria-hidden>\s*UTC\s*<\/span>/);
  // Short words only on phones; long words hidden there but still read out.
  assert.match(css, /\.lt-foot-short \{\s*display: none;\s*\}/);
  const phone = css.slice(css.indexOf("/* Phones: the footer in logos and icons."));
  assert.match(phone, /^\/\* Phones: the footer in logos and icons\.[^*]*\*\/\s*@media \(max-width: 760px\) \{/);
  assert.match(phone, /\.lt-foot-long \{\s*position: absolute;\s*width: 1px;\s*height: 1px;\s*overflow: hidden;\s*clip: rect\(0 0 0 0\);\s*white-space: nowrap;\s*\}/);
  assert.match(phone, /\.lt-foot-short \{\s*display: inline;\s*\}/);
  assert.match(phone, /\.lt-foot-sep \{\s*display: none;\s*\}/);
});
