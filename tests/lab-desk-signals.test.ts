import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const parts = read("src/components/lab/SignalParts.tsx");
const paper = read("src/components/lab/Paper.tsx");
const trade = read("src/components/lab/Trade.tsx");
const css = read("src/components/lab/lab.css");
const fn = (source: string, name: string) => {
  const from = source.indexOf(`function ${name}(`);
  assert.ok(from >= 0, `${name} exists`);
  return source.slice(from, source.indexOf("\n}\n", from));
};

test("SIGNAL-001 a buy shows the six checks it passed, each an icon, and hovering or focusing one says what it checks", () => {
  const checks = fn(parts, "PassedChecks");
  assert.match(checks, /SCREEN_CHECKS\.map\(\(c\) => \{\s*const CheckIcon = CHECK_ICONS\[c\.key\];/);
  // Each check can take focus, so the explanation isn't for mouse users only.
  assert.match(checks, /<li key=\{c\.key\} tabIndex=\{0\} aria-label=\{`\$\{c\.label\}: passed\. \$\{c\.rule\}`\}>/);
  assert.match(checks, /<span className="lt-passed-tip" aria-hidden>\s*<strong>\{c\.label\}<\/strong>\s*\{c\.rule\}/);
  // Each with its label; the desk row stacks the icons in a square instead.
  assert.match(checks, /<CheckIcon size=\{15\} aria-hidden \/>\s*<span>\{c\.label\}<\/span>/);
  assert.doesNotMatch(checks, /compact/);
  assert.doesNotMatch(css, /\.lt-passed\.compact/);
  // A tap focuses a check on a touch screen, so focus opens its tip too.
  assert.match(css, /\.lt-passed li:is\(:hover, :focus\) \.lt-passed-tip \{[^}]*opacity: 1;/);
  // On a phone the row puts Skip and Review on their own line, so the checks fit beside the timer.
  assert.match(css, /\.lt-signal-row \{\s*grid-template-areas:\s*"token side"\s*"what time"\s*"acts acts";/);
  // The found token's card shows them under why it passed.
  assert.match(fn(paper, "FoundToken"), /<span>\{signal\.reason\}<\/span>\s*<\/p>\s*<PassedChecks \/>/);
});

test("SIGNAL-002 a signal's time left is a ring that fills as its window runs out, turning amber near the end", () => {
  const timer = fn(parts, "SignalTimer");
  assert.match(timer, /const share = now \? \(now - start\) \/ Math\.max\(1, end - start\) : 0;/);
  assert.match(timer, /<TimeRing share=\{share\}>/);
  assert.match(timer, /\{note && <small>\{note\}<\/small>\}/);
  assert.match(timer, /className=\{`lt-countdown\$\{share > 0\.8 \? " late" : ""\}`\}/);
  // The ring moves smoothly between the once-a-second ticks.
  assert.match(css, /\.lt-countdown \.lt-ring \.fill \{[^}]*transition: stroke-dasharray 1s linear;/);
  // The desk row and the found token's card use the same timer.
  assert.match(trade, /<SignalTimer signal=\{s\} now=\{now\} \/>/);
  assert.match(fn(paper, "FoundToken"), /<SignalTimer signal=\{signal\} now=\{now\} note=\{null\} \/>/);
});

test("SIGNAL-003 the desk row: the strategy in its colour, the amount with the checks, the timer, then Skip and Review", () => {
  assert.match(trade, /sub=\{\s*<>\s*<i className=\{`swatch \$\{SERIES_CLASS\[s\.book_id as BookId\] \?\? ""\}`\} aria-hidden \/>\s*\{bookName\(s\.book_id\)\}/);
  // A buy: its checks in a square, then the amount to spend. A sell: the amount and why.
  assert.match(trade, /<span className="lt-signal-what">\s*\{s\.side === "buy" && \(\s*<ChecksSquare/);
  assert.match(trade, /<span className="lt-num-cell" title=\{s\.reason\}>\s*<Num>[\s\S]*?<\/Num>\s*<small>\{s\.side === "buy" \? "to spend" : s\.reason\}<\/small>/);
  assert.match(css, /\.lt-signal-row \{\s*grid-template-columns: 78px minmax\(130px, 1fr\) minmax\(164px, 1fr\) 124px auto;/);
});

test("SIGNAL-004 each strategy you can follow has its own icon, in its colour", () => {
  const strategies = read("src/components/lab/Strategies.tsx");
  assert.match(strategies, /export const BOOK_ICONS: Record<BookId, Icon> = \{\s*"calm-rise": GaugeIcon,\s*"steady-climber": TrendUpIcon,\s*"trending-control": FlaskIcon,\s*\};/);
  assert.match(trade, /<span className=\{`lt-follow-book \$\{SERIES_CLASS\[b\.id as BookId\] \?\? ""\}`\}>\s*<span className="lt-follow-icon" aria-hidden>\s*<BookIcon size=\{18\} \/>/);
  assert.match(css, /\.lt-follow-icon \{[^}]*background: color-mix\(in srgb, var\(--tone\) 12%, #fff\);[^}]*color: var\(--tone\);/);
  assert.doesNotMatch(css, /\.lt-follow-(book|icon)[^{]*\{[^}]*border-(left|top)/);
});

test("SIGNAL-005 a signal's side is a badge: an arrow in a tinted chip, the side, and whether it opens or closes a position", () => {
  const badge = fn(parts, "SideBadge");
  assert.match(badge, /<span className=\{`lt-side \$\{side\}`\}>/);
  // A buy points up and right, a sell down and right, on the row and on the recent cards.
  assert.match(badge, /<span className="lt-side-icon" aria-hidden>\s*\{side === "buy" \? <ArrowUpRightIcon size=\{17\} weight="bold" \/> : <ArrowDownRightIcon size=\{17\} weight="bold" \/>\}/);
  assert.match(trade, /\{s\.side === "buy" \? <ArrowUpRightIcon size=\{13\} weight="bold" \/> : <ArrowDownRightIcon size=\{13\} weight="bold" \/>\}/);
  assert.doesNotMatch(trade + badge, /ArrowDownLeftIcon/);
  // On hover the arrow nudges the way it points.
  assert.match(css, /\.lt-signal-row:hover \.lt-side\.buy \.lt-side-icon svg \{\s*translate: 2px -2px;/);
  assert.match(css, /\.lt-signal-row:hover \.lt-side\.sell \.lt-side-icon svg \{\s*translate: 2px 2px;/);
  assert.match(badge, /<strong>\{side === "buy" \? "Buy" : "Sell"\}<\/strong>\s*<small>\{side === "buy" \? "Entry" : "Exit"\}<\/small>/);
  assert.match(trade, /aria-current=\{review\?\.id === s\.id \? "true" : undefined\}\s+onMouseMove=\{unseen\(s\.id\) \? \(\) => setSeen\(s\.id\) : undefined\}\s+onFocus=\{unseen\(s\.id\) \? \(\) => setSeen\(s\.id\) : undefined\}\s*>\s*<i className="lt-ticket-tear" aria-hidden \/>\s*<SideBadge side=\{s\.side\} \/>/);
  assert.doesNotMatch(trade, /<Tag tone=\{s\.side === "buy" \? "positive" : "warning"\}/);
  assert.match(css, /\.lt-side-icon \{[^}]*background: color-mix\(in srgb, var\(--side\) 14%, #fff\);[^}]*color: var\(--side\);/);
  assert.match(css, /\.lt-side\.sell \{\s*--side: var\(--warn\);/);
  // The arrow holds still with reduced motion.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lt-side-icon svg \{\s*transition: none;/);
});

test("SIGNAL-006 each waiting signal is its own bordered card, lit in violet while its review is open", () => {
  assert.match(trade, /<ul className="lt-rows lt-signal-list">/);
  assert.match(css, /\.lt-panel\.flush-body > \.lt-rows\.lt-signal-list \{[^}]*display: grid;[^}]*gap: 10px;[^}]*margin: 0;[^}]*padding-bottom: 18px;/);
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row \{[^}]*border: 1px solid var\(--line\);[^}]*border-radius: 12px;/);
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row:hover \{[^}]*border-color: color-mix\(in srgb, var\(--brand\) 35%, var\(--line\)\);/);
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row\.is-reviewing \{[^}]*border-color: var\(--brand\);/);
  assert.doesNotMatch(css, /\.lt-signal-(row|list)[^{]*\{[^}]*border-(left|top):/);
});

test("SIGNAL-007 on a wide desk the row uses its width: a bigger coin, and the token's price with its 30-day move", () => {
  const facts = read("src/components/lab/TokenFacts.tsx");
  assert.match(trade, /<TokenName\s+symbol=\{s\.token\.symbol\}\s+image=\{tokenImage\(s\.token\.image_url\)\}\s+size=\{40\}/);
  // Only where there's room: from 1181px the row takes a sixth column.
  assert.match(trade, /const wide = useMedia\("\(min-width: 1181px\)"\);/);
  assert.match(trade, /\{wide && <SignalMarket mint=\{s\.token\.mint\} \/>\}/);
  assert.match(css, /\.lt-signal-row:has\(> \.lt-signal-market\) \{\s*grid-template-columns: 78px minmax\(170px, 1\.2fr\) minmax\(170px, 1fr\) minmax\(170px, 1fr\) 124px auto;/);
  // The cell: the price, then its 30-day move as a tinted pill with a trend arrow. No chart.
  const market = fn(facts, "SignalMarket");
  assert.match(market, /const \{ price: now, closes \} = useTokenMarket\(mint\);/);
  assert.match(market, /const move = closes \? moveOver\(closes\) : null;/);
  // Like the row's other cells: the figure on top, a small line under it. Here the
  // line is the 30-day move in its colour, led by onboarding's filled arrow badge.
  assert.match(market, /<span className="lt-num-cell lt-signal-market" title=\{isSampleMint\(mint\) \? "Sample prices, not market data" : undefined\}>\s*<Num>/);
  assert.match(market, /<small className=\{`lt-signal-move \$\{move < 0 \? "down" : "up"\}`\}>\s*<TradeArrow side=\{move < 0 \? "sell" : "buy"\} \/>\s*<Change value=\{move\} percent \/> in \{closes\.length\} days\s*<\/small>/);
  assert.match(market, /: \(\s*<small>price<\/small>\s*\)/);
  assert.doesNotMatch(market, /Sparkline|Price<|Trend(Up|Down)Icon/);
  assert.match(css, /\.lt-signal-move \.lt-trade-arrow \{\s*width: 13px;\s*height: 13px;\s*margin: 0;/);
  assert.match(css, /\.lt-num-cell small\.lt-signal-move \{[^}]*color: var\(--pos\);/);
  assert.match(css, /\.lt-num-cell small\.lt-signal-move\.down \{\s*color: var\(--neg\);/);
});

test("SIGNAL-008 a buy's checks stack in a tile on its row; a click opens the review, a hover says what passed", () => {
  const square = fn(parts, "ChecksSquare");
  assert.match(square, /<button\s+type="button"\s+className="lt-checks-square"\s+onClick=\{onOpen\}\s+aria-expanded=\{open\}\s+aria-label=\{`\$\{reason\}\. Open the review to see each check\.`\}\s+onMouseEnter=\{\(e\) => float\.show\(e\.currentTarget\)\}\s+onMouseLeave=\{float\.hide\}\s+onFocus=\{\(e\) => float\.show\(e\.currentTarget\)\}\s+onBlur=\{float\.hide\}\s*>/);
  assert.match(square, /SCREEN_CHECKS\.map\(\(c, i\) => \{\s*const CheckIcon = CHECK_ICONS\[c\.key\];\s*return \(\s*<i key=\{c\.key\} style=\{\{ "--i": i \} as CSSProperties\}>\s*<CheckIcon size=\{11\} aria-hidden \/>\s*<\/i>\s*\);/);
  // The tip floats against the window, so the panel can't clip it.
  assert.match(square, /const float = useFloat\(\);/);
  assert.match(square, /\{float\.at && \(\s*<FloatLayer>\s*<span className="lt-checks-tip" aria-hidden style=\{float\.at\}>\s*<strong>\{reason\}<\/strong>\s*\{SCREEN_CHECKS\.map\(\(c\) => c\.label\)\.join\(" · "\)\}\s*<\/span>\s*<\/FloatLayer>\s*\)\}/);
  assert.match(css, /\.lt-checks-tip \{\s*position: fixed;[^}]*transform: translate\(-50%, calc\(-100% - 8px\)\);[^}]*pointer-events: none;/);
  assert.doesNotMatch(css, /\.lt-checks-square:is\(:hover, :focus-visible\) \.lt-checks-tip/);
  // The same toggle as the row's Review button.
  assert.match(trade, /<ChecksSquare\s+reason=\{s\.reason\}\s+open=\{inline \? review\?\.id === s\.id : undefined\}\s+onOpen=\{\(\) => \(review\?\.id === s\.id && inline \? closeReview\(\) : openReview\(s\)\)\}\s*\/>/);
  // Three by two on a white tile with no border, with room around the circles
  // for the hover fill; each check a filled green circle with a white icon.
  const square_css = css.match(/\.lt-checks-square \{[^}]*\}/)?.[0] ?? "";
  assert.match(square_css, /grid-template-columns: repeat\(3, 16px\);[^}]*gap: 5px 4px;[^}]*padding: 9px 11px;[^}]*background: var\(--surface\);/);
  assert.doesNotMatch(square_css, /box-shadow|border: 1px/);
  assert.doesNotMatch(css, /\.lt-checks-square:hover \{[^}]*box-shadow/);
  assert.match(css, /\.lt-checks-square > i \{[^}]*width: 16px;[^}]*height: 16px;[^}]*border-radius: 50%;[^}]*background: var\(--pos\);[^}]*color: #fff;[^}]*animation: lt-check-pop 0\.32s var\(--ease\) both;[^}]*animation-delay: calc\(var\(--i\) \* 60ms\);/);
  assert.match(css, /\.lt-checks-square\[aria-expanded="true"\] \{\s*background: var\(--pos-soft\);/);
});

test("SIGNAL-009 a strategy you can follow says what it does; only one that sends no signals gets a tag", () => {
  // Sending signals is the norm, so it isn't repeated on every row.
  assert.doesNotMatch(trade, /Sends signals/);
  assert.match(trade, /const QUIET_MODE: Partial<Record<BookSummary\["live_mode"\], string>> = \{\s*auto: "Trades its own wallet",\s*off: "Paper only",\s*\};/);
  assert.match(trade, /const quiet = QUIET_MODE\[b\.live_mode\];/);
  assert.match(trade, /<span className="lt-follow-name">\s*<strong>\{b\.name\}<\/strong>\s*\{quiet && <Tag tone="neutral">\{quiet\}<\/Tag>\}\s*<\/span>\s*<small title=\{b\.description\}>\{b\.description\}<\/small>/);
  // Two lines at most beside the switch.
  assert.match(css, /\.lt-follow-book > span:last-child small \{[^}]*-webkit-line-clamp: 2;/);
  assert.match(css, /\.lt-follow-list \.lt-follow-book \{[^}]*flex: 1;[^}]*min-width: 0;/);
});

test("SIGNAL-010 on desktop a signal row is a ticket: the side is its stub, torn off along a dashed line with a notch cut at each end", () => {
  assert.match(trade, /onFocus=\{unseen\(s\.id\) \? \(\) => setSeen\(s\.id\) : undefined\}\s*>\s*<i className="lt-ticket-tear" aria-hidden \/>\s*<SideBadge side=\{s\.side\} \/>/);
  assert.match(css, /\.lt-rows\.lt-signal-list > li\.lt-signal-row \{[^}]*position: relative;[^}]*isolation: isolate;/);
  // The tear runs beside the row's first line, edge to edge, in the row's own
  // border colour: placed in that grid area, it follows the line's height.
  assert.match(css, /\.lt-ticket-tear \{[^}]*position: absolute;[^}]*grid-row: 1 \/ 2;[^}]*grid-column: 1 \/ 2;[^}]*top: -13px;[^}]*bottom: -13px;[^}]*left: 88px;[^}]*border-left: 1\.5px dashed;[^}]*border-color: inherit;/);
  // Each notch is a half circle in the panel's white, edged like the row.
  assert.match(css, /\.lt-ticket-tear::before,\s*\.lt-ticket-tear::after \{[^}]*width: 16px;[^}]*height: 16px;[^}]*border: 1px solid;[^}]*border-color: inherit;[^}]*border-radius: 50%;[^}]*background: var\(--surface\);/);
  assert.match(css, /\.lt-ticket-tear::before \{\s*top: -8px;\s*clip-path: inset\(50% 0 0 0\);/);
  assert.match(css, /\.lt-ticket-tear::after \{\s*bottom: -8px;\s*clip-path: inset\(0 0 50% 0\);/);
  // A little room after the tear before the token.
  assert.match(css, /\.lt-signal-row > \.lt-token \{\s*margin-left: 8px;/);
  // With the review open below, the review takes the full width and the tear
  // stops at its divider: only the top notch is cut.
  assert.match(css, /\.lt-signal-review \{\s*grid-column: 1 \/ -1;/);
  assert.match(css, /\.lt-signal-row:has\(> \.lt-signal-review\) > \.lt-ticket-tear \{\s*bottom: -14px;\s*\}\s*\.lt-signal-row:has\(> \.lt-signal-review\) > \.lt-ticket-tear::after \{\s*display: none;/);
  // A phone stacks the row differently: no stub there.
  assert.match(css, /@media \(max-width: 900px\) \{[^@]*\.lt-signal-row > \.lt-ticket-tear \{\s*display: none;\s*\}\s*\.lt-signal-row > \.lt-token \{\s*margin-left: 0;/);
});

