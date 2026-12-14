import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const trade = read("src/components/lab/Trade.tsx");
const css = read("src/components/lab/lab.css");
const ui = read("src/components/lab/ui.tsx");
const fn = (source: string, name: string) => {
  const from = source.indexOf(`function ${name}(`);
  assert.ok(from >= 0, `${name} exists`);
  return source.slice(from, source.indexOf("\n}\n", from));
};

test("DESK-001 on desktop the signals take the full width, then positions beside the strategies, then recent signals", () => {
  const order = [
    '<Panel title="Signals waiting" icon={BellRingingIcon} className="span-all flush-body">',
    '<Panel title="Your positions" icon={CoinsIcon} className="span-2 flush-body">',
    '<Panel title="Strategies you follow" icon={StrategyIcon} className="lt-follow-panel"',
    '<Panel title="Recent signals" icon={ClockCounterClockwiseIcon} className="span-all">',
  ].map((panel) => trade.indexOf(panel));
  assert.ok(order.every((at) => at > 0), "every panel is there");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in this order");
  assert.match(css, /\.lt-grid > \.span-all \{\s*grid-column: 1 \/ -1;/);
  // With two columns the strategies would sit alone at half width, so they take the row.
  assert.match(css, /\.lt-grid\.desk > \.lt-follow-panel \{\s*grid-column: 1 \/ -1;/);
});

test("DESK-002 recent signals run as a horizontal strip of slim one-line cards, with the rest behind an info tip", () => {
  assert.match(trade, /<ul className="lt-recent-strip" data-kubai-still>/);
  assert.match(trade, /<li key=\{s\.id\} className=\{`lt-recent-card \$\{s\.side\}`\}>/);
  assert.match(css, /\.lt-recent-strip \{[^}]*display: flex;[^}]*overflow-x: auto;[^}]*scroll-snap-type: x proximity;/);
  // One line: the side, the token and its status. The strategy and the time are
  // behind the "i", in a tip placed against the window so the strip can't clip it.
  assert.match(trade, /<li key=\{s\.id\} className=\{`lt-recent-card \$\{s\.side\}`\}>\s*<span className="lt-side-icon" aria-hidden>[\s\S]*?<\/span>\s*<strong>[\s\S]*?<\/strong>\s*<Tag tone=\{st\.tone\}>\{st\.label\}<\/Tag>\s*<InfoTip floating label=\{`More about this \$\{s\.side\} of \$\{s\.token\.symbol\}`\}>\s*\{bookName\(s\.book_id\)\}, <span className="lt-num">\{timestamp\(s\.created_at\)\} UTC<\/span>\s*<\/InfoTip>\s*<\/li>/);
  assert.match(css, /\.lt-recent-card \{[^}]*display: flex;[^}]*align-items: center;[^}]*flex: none;[^}]*padding: 5px 4px 5px 6px;[^}]*border: 1px solid var\(--line\);[^}]*border-radius: 10px;/);
  assert.doesNotMatch(css, /\.lt-recent-card > small|grid-template-areas:\s*"icon what state"/);
  assert.doesNotMatch(css, /\.lt-recent-(head|foot)/);
});

test("DESK-003 on desktop Review opens the review inside the row; a phone keeps the bottom sheet", () => {
  assert.match(ui, /export function useMedia\(query: string\) \{\s*return useSyncExternalStore\(/);
  assert.match(trade, /const inline = useMedia\("\(min-width: 901px\)"\);/);
  // The row's Review button opens and closes it, and says which.
  assert.match(trade, /aria-expanded=\{inline \? review\?\.id === s\.id : undefined\}/);
  assert.match(trade, /onClick=\{\(\) => \(review\?\.id === s\.id && inline \? closeReview\(\) : openReview\(s\)\)\}/);
  assert.match(trade, /\{inline && review\?\.id === s\.id && \(\s*<RowReview>\s*<Review signal=\{s\} inline onDone=\{refresh\} onBack=\{closeReview\} \/>/);
  assert.match(trade, /<SidePanel\s+open=\{!!review && !inline\}/);
  // Opened from the paper setup, the row is brought into view, gently unless motion is reduced.
  assert.match(trade, /el\.parentElement\?\.scrollIntoView\(\{ block: "nearest", behavior: still \? "auto" : "smooth" \}\);/);
  // Inline, the row already names the token: the review drops its hero and sets the token beside the quote.
  assert.match(trade, /\{!inline && \(\s*<div className="lt-detail-hero">/);
  assert.match(trade, /<div className="lt-review-main">/);
  assert.match(css, /\.lt-review\.inline \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  assert.match(css, /\.lt-signal-review \{[^}]*grid-column: 1 \/ -1;/);
});

test("DESK-004 open in its row, a signal is lit softly until the pointer or focus reaches it", () => {
  // Every review starts unseen, from the row or from the paper setup.
  assert.match(trade, /const \[seen, setSeen\] = useState<string \| null>\(null\);/);
  assert.match(trade, /const openReview = \(s: Signal\) => \{\s*setSeen\(null\);\s*setReview\(s\);\s*\};/);
  assert.match(trade, /<PaperSetup onReview=\{openReview\}/);
  // The first pointer move over the row, or focus inside it, marks it seen.
  assert.match(trade, /const unseen = \(id: string\) => inline && review\?\.id === id && seen !== id;/);
  assert.match(trade, /onMouseMove=\{unseen\(s\.id\) \? \(\) => setSeen\(s\.id\) : undefined\}/);
  assert.match(trade, /onFocus=\{unseen\(s\.id\) \? \(\) => setSeen\(s\.id\) : undefined\}/);
  // Unseen: a soft tint, a half-strength border and a faint halo that breathes.
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row\.is-reviewing:has\(> \.lt-signal-review\) \{[^}]*border-color: color-mix\(in srgb, var\(--brand\) 45%, var\(--line\)\);/);
  assert.match(css, /\.lt-signal-row\.is-reviewing:has\(> \.lt-signal-review\)::after \{[^}]*animation: lt-reviewing-soft 2\.4s ease-in-out infinite;/);
  // Seen: back to a plain card, the halo faded out.
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row\.is-reviewing\.is-seen \{[^}]*border-color: var\(--line\);[^}]*background: var\(--surface\);/);
  assert.match(css, /\.lt-signal-row\.is-reviewing\.is-seen::after \{[^}]*opacity: 0;[^}]*animation: none;/);
  // Reduced motion: the halo holds still.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lt-signal-row\.is-reviewing:has\(> \.lt-signal-review\)::after \{\s*animation: none;/);
});

test("DESK-005 the review opens by growing out of its row, its parts rising in after", () => {
  assert.match(trade, /function RowReview\(\{ children \}: \{ children: ReactNode \}\) \{/);
  // Measured at full height, then grown from nothing; clipped only while it grows.
  assert.match(trade, /const grow = el\.animate\(\s*\[\{ height: "0px", opacity: 0 \}, \{ height: `\$\{el\.offsetHeight\}px`, opacity: 1 \}\],/);
  assert.match(trade, /el\.style\.overflow = "hidden";/);
  assert.match(trade, /grow\.onfinish = settle;/);
  assert.match(trade, /if \(still\) return;/);
  // The row's gap sits inside the review, so it opens from nothing.
  assert.match(css, /\.lt-signal-review \{[^}]*display: grid;[^}]*margin-top: -14px;/);
  assert.match(css, /\.lt-signal-review > \.lt-review \{[^}]*margin-top: 14px;/);
  assert.match(css, /\.lt-signal-review \.lt-review-main,\s*\.lt-signal-review \.lt-token-facts \{[^}]*animation: lt-review-part-in 0\.5s var\(--ease\) both;/);
  assert.match(css, /\.lt-signal-review \.lt-token-facts \{\s*animation-delay: 0\.08s;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lt-signal-review \.lt-review-main,\s*\.lt-signal-review \.lt-token-facts \{\s*animation: none;/);
});

test("DESK-006 in its row the review has no Back or Skip of its own, and the row stays until it is closed", () => {
  // The paper note reads as text alone: no icon.
  assert.match(trade, /<p className="lt-callout brand">\s*<span>\s*A paper swap/);
  // The row already has Skip and Close.
  assert.match(trade, /\{!inline && \(\s*<div className="lt-review-back">/);
  assert.match(trade, /title="Skipped"\s*action=\{\s*inline \? undefined : \(/);
  assert.match(trade, /title=\{w\.paper \? "Filled on paper" : "Filled"\}\s*action=\{\s*inline \? undefined : \(/);
  // Signed, skipped or expired while open, the row stays so its review can say so.
  assert.match(trade, /const rows = \(desk\.signals \?\? \[\]\)\.filter\(\(s\) => waiting\.includes\(s\) \|\| \(inline && s\.id === review\?\.id\)\);/);
  assert.match(trade, /const recent = \(desk\.signals \?\? \[\]\)\.filter\(\(s\) => !rows\.includes\(s\)\)\.slice\(0, 12\);/);
  assert.match(trade, /\{waiting\.includes\(s\) \? \(\s*<SignalTimer signal=\{s\} now=\{now\} \/>\s*\) : \(\s*<span className="lt-signal-state">/);
  assert.match(trade, /disabled=\{!waiting\.includes\(s\)\}/);
  // Skipped from the row while open, the review closes rather than offer to sign a skipped signal.
  assert.match(trade, /async function skip\(signal: Signal\) \{\s*if \(!w\.api \|\| !w\.session\) return;[^}]*if \(review\?\.id === signal\.id\) setReview\(null\);/);
});

test("DESK-007 the row's buttons are longer, with icons: Skip, and Review that turns to Close", () => {
  assert.match(trade, /<SkipForwardIcon size=\{15\} aria-hidden \/> Skip/);
  assert.match(trade, /\{inline && <CaretDownIcon size=\{15\} className="lt-caret" aria-hidden \/>\}/);
  assert.match(css, /\.lt-signal-row \.lt-row-actions \.lt-button \{[^}]*min-width: 96px;[^}]*justify-content: center;/);
  assert.match(css, /\.lt-signal-row \.lt-row-actions \[aria-expanded="true"\] \.lt-caret \{\s*rotate: 180deg;/);
});

test("DESK-008 a tip can float against the window, for one inside a box that scrolls or clips", () => {
  // One hook places it: centred over its anchor, kept clear of the window's
  // edges, and gone when anything scrolls, so it never floats away.
  const float = fn(ui, "useFloat");
  assert.match(float, /const box = el\.getBoundingClientRect\(\);\s*setAt\(\{ left: Math\.min\(Math\.max\(box\.left \+ box\.width \/ 2, 133\), window\.innerWidth - 133\), top: box\.top \}\);/);
  assert.match(float, /window\.addEventListener\("scroll", hide, true\);/);
  // The info tip floats when asked (the recent signals strip).
  const tip = fn(ui, "InfoTip");
  assert.match(tip, /floating = false,/);
  assert.match(tip, /const shown = floating \? float\.at !== null : open;/);
  assert.match(tip, /className=\{`lt-tip-body\$\{floating \? " floating" : ""\}`\} style=\{floating \? \(float\.at \?\? undefined\) : undefined\}/);
  // Drawn on the page itself, so a row's transform or a panel's clipping can't move or cut it.
  assert.match(tip, /\{shown && \(floating \? <FloatLayer>\{body\}<\/FloatLayer> : body\)\}/);
  // The layer keeps the lab's colours and type: it's one of the stylesheet's roots.
  assert.match(fn(ui, "FloatLayer"), /return createPortal\(<div className="lt-float-root">\{children\}<\/div>, document\.body\);/);
  assert.match(css, /^\.lt,\n\.lt-sheet-root,\n\.lt-intro,\n\.lt-paper-prompt-root,\n\.lt-float-root \{/m);
  assert.match(css, /\.lt-tip-body\.floating \{\s*position: fixed;\s*bottom: auto;\s*transform: translate\(-50%, calc\(-100% - 6px\)\);/);
});

