// Polish round: market rules, panels that fill their rows, the strategy rail,
// copy buttons, no dashes in the interface, the purple band and compact top
// bar, the triangle loader, one family of Kubai icons, the strategy cards'
// corner mosaic and the team's two illustrations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("src/components/lab/lab.css");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("the interface has no em or en dashes: missing values read n/a, ranges read to", () => {
  const root = new URL("../src", import.meta.url).pathname;
  const found: string[] = [];
  for (const file of sources(root)) {
    // Comments may use dashes; only code and its strings reach the screen.
    const code = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/.*$/gm, "");
    code.split("\n").forEach((line, i) => {
      if (/[\u2013\u2014]/.test(line)) found.push(`${file.slice(root.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
  assert.match(read("src/components/lab/Overview.tsx"), /return `\$\{f\(start\)\} to \$\{f\(end\)\}`;/);
  assert.match(read("src/components/lab/ui.tsx"), />n\/a<\/span>/);
});

test("the market panel shows both of its rules, each with a small chart", () => {
  const overview = read("src/components/lab/Overview.tsx");
  assert.match(overview, /<span>SOL above its 3-day average<\/span>/);
  assert.match(overview, /<SolGauge gap=\{solGap\} \/>/);
  assert.match(overview, /<span>More than half of eligible tokens up<\/span>/);
  assert.match(overview, /<BreadthBar up=\{r\.breadthUp\} count=\{r\.breadthCount\} pct=\{r\.breadthPct\} \/>/);
  // Risk off with both rules met is the backend's minimum-count rule; say so.
  assert.match(overview, /r\.state === "RISK_OFF" && solOk && breadthOk/);
  assert.match(overview, /Last reading \{utcStamp\(r\.at\)\} UTC · every 15 minutes/);
});

test("overview rows share their height: a total equity curve, rows that fill, wider sparklines", () => {
  const overview = read("src/components/lab/Overview.tsx");
  assert.match(overview, /<CurveArea\s+points=\{equityPoints\(\)\}/);
  assert.match(overview, /<FluidSparkline points=\{equityPoints\(b\.id\)\}/);
  assert.match(css, /\.lt-grid\.overview > \.lt-panel \{\s*display: flex;\s*flex-direction: column;/);
  assert.match(css, /\.lt-grid\.overview \.lt-race,\s*\.lt-grid\.overview \.lt-screen-list \{[^}]*grid-auto-rows: 1fr;/);
  assert.match(css, /\.lt-race-row \{[^}]*minmax\(120px, 170px\) minmax\(100px, 1fr\) 92px 104px/);
  // Panel links read as small outline buttons.
  assert.match(css, /\.lt-panel-head > \.lt-text-link \{[^}]*border: 1px solid var\(--line\);[^}]*border-radius: 999px;/);
});

test("strategy cards sit on a rail that slides once they no longer fit, with arrows only then", () => {
  const watch = read("src/components/lab/Watch.tsx");
  assert.match(watch, /const sliding = !\(edge\.start && edge\.end\);/);
  assert.match(watch, /\{sliding && \(\s*<div className="lt-follow-nav">/);
  assert.match(watch, /aria-label="Previous strategies" disabled=\{edge\.start\}/);
  assert.match(watch, /aria-label="Next strategies" disabled=\{edge\.end\}/);
  assert.match(css, /\.lt-follow-cards \{[^}]*grid-auto-flow: column;[^}]*scroll-snap-type: x mandatory;/);
});

test("addresses, hashes and commands have a copy button that turns into a green check", () => {
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /export function CopyButton\(/);
  assert.match(ui, /className=\{`lt-copy \$\{copied \? "done" : ""\}/);
  assert.match(ui, /aria-live="polite"/);
  assert.match(css, /\.lt-copy\.done,\s*\.lt-copy\.done:hover \{[^}]*background: var\(--pos\);[^}]*color: #fff;/);
  assert.match(read("src/components/lab/Wallet.tsx"), /<CopyButton value=\{w\.account\.address\} label="wallet address" \/>/);
  assert.match(read("src/components/lab/Screener.tsx"), /<CopyButton value=\{t\.mint\}/);
  assert.equal(read("src/components/lab/Proofs.tsx").match(/<CopyButton /g)?.length, 5);
  assert.match(read("src/components/lab/Overview.tsx"), /<CopyButton value=\{source\.proofs\[0\]\.sha256\}/);
});

test("the purple band sits behind the bar and title, and the bar shrinks once the page scrolls", () => {
  // Proteus purple from the team's illustrations, not DeFi Triangle's navy frost.
  assert.match(css, /--band: linear-gradient\(180deg, #0d0424 0%, #2a0e74 40%, #5b2bd6 80%, #8b6aea 108%\);/);
  assert.doesNotMatch(css, /#143f79|#000036|#10284f|#0c1f40|rgba\(0, 0, 40,/);
  assert.match(css, /--brand: #5b2bd6;/);
  assert.match(css, /--s1: #5b2bd6;/);
  assert.doesNotMatch(css, /#2453c8|#2f5fe0/);
  // Primary buttons share the violet, as a gradient.
  assert.match(css, /--cta: linear-gradient\(180deg, #7a4ef0 0%, #5b2bd6 100%\);/);
  assert.match(css, /\.lt-button\.primary \{\s*background: var\(--cta\);/);
  assert.match(css, /\.lt-dock \{[^}]*background: linear-gradient\(180deg, #34178a 0%, #26106a 100%\);/);
  assert.match(css, /\.lt-band \{[^}]*height: var\(--lt-band, 168px\);[^}]*background: var\(--band\);/);
  // Not inside a card.
  assert.doesNotMatch(css, /\.lt-panel\.lt-hero \{[^}]*--band/);
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /body\.style\.setProperty\(\s*"--lt-band"/);
  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(shell, /<div className="lt-band" aria-hidden \/>/);
  assert.match(shell, /el\.toggleAttribute\("data-compact", window\.scrollY > 16\)/);
  assert.match(css, /\.lt-top\[data-compact\] \.lt-top-brand span,\s*\.lt-top\[data-compact\] \.lt-guide-button span \{\s*max-width: 0;/);
});

test("the triangle loader is the logo itself, between pages and on a pending dock link", () => {
  const loader = read("src/components/lab/TriangleLoader.tsx");
  const logo = read("public/brand/tokenedge.svg").match(/<path d="([^"]+)"/)?.[1];
  assert.ok(logo);
  assert.ok(loader.includes(`"${logo}"`), "the loader traces the logo's own path");
  assert.match(loader, /className="trace" strokeWidth=\{stroke\} pathLength=\{1\}/);
  assert.match(read("src/app/(lab)/loading.tsx"), /return <PageLoader \/>;/);
  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(shell, /const \{ pending \} = useLinkStatus\(\);/);
  assert.match(shell, /<DockIcon icon=\{NavIcon\} active=\{active\} \/>/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.lt-tri \.trace \{\s*stroke-dasharray: none;/);
});

test("every Lab icon is a Kubai line icon; only the Telegram mark stays Phosphor", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies["kubai-icons-react"], "0.23.1");
  assert.match(read("node_modules/kubai-icons/LICENSE"), /^MIT License/);
  const icons = read("src/components/lab/icons.tsx");
  // One file per icon from the line set, so a page loads only what it shows.
  assert.match(icons, /import Gauge from "kubai-icons-react\/line\/icons\/gauge";/);
  assert.match(icons, /trigger="auto"/);
  assert.match(icons, /variant=\{weight === "fill" \? "fill"/);
  assert.equal(icons.match(/@phosphor-icons/g)?.length, 1);
  assert.match(icons, /import \{ TelegramLogoIcon \} from "@phosphor-icons\/react\/dist\/csr\/TelegramLogo";/);
  assert.match(icons, /export \{ TelegramLogoIcon \};/);
  // Components take their icons from ./icons, never from Phosphor directly.
  const files = readdirSync(new URL("../src/components/lab", import.meta.url)).filter((f) => f.endsWith(".tsx") && f !== "icons.tsx");
  for (const file of files) {
    assert.doesNotMatch(read(`src/components/lab/${file}`), /@phosphor-icons|motion-icons/, file);
  }
  const shell = read("src/components/lab/LabShell.tsx");
  for (const icon of ["HouseIcon", "StrategyIcon", "CoinsIcon", "ShieldCheckIcon", "SealCheckIcon", "SwapIcon"]) {
    assert.match(shell, new RegExp(`icon: ${icon} \\}`));
  }
  // Rows of links hold their icons still, so a pass down a list plays nothing.
  for (const [file, list] of [
    ["Overview.tsx", '<ul className="lt-screen-list" data-kubai-still>'],
    ["Positions.tsx", '<ul className="lt-rows" data-kubai-still>'],
    ["Screener.tsx", '<ul className="lt-rows" data-kubai-still>'],
    ["Watch.tsx", '<ul className="lt-watch-cases" data-kubai-still>'],
    ["StopOutcomes.tsx", 'aria-label="Stops, newest first" data-kubai-still>'],
  ]) {
    assert.ok(read(`src/components/lab/${file}`).includes(list), file);
  }
  // The CSS no longer nudges panel-link arrows itself.
  assert.doesNotMatch(css, /\.lt-text-link:hover svg \{\s*translate/);
});

test("icon swaps blur, fade and scale both icons at once, with no bounce", () => {
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /export function IconSwap\(/);
  assert.match(ui, /data-shown=\{key === show \? "" : undefined\}/);
  // Waiting icons: a quarter size, faded, 4px blur. Shown: sharp and whole.
  assert.match(css, /\.lt-swap-item \{[^}]*opacity: 0;\s*scale: 0\.25;\s*filter: blur\(4px\);[^}]*transition-duration: 0\.3s;\s*transition-timing-function: cubic-bezier\(0\.2, 0, 0, 1\);/);
  assert.match(css, /\.lt-swap-item\[data-shown\] \{\s*opacity: 1;\s*scale: 1;\s*filter: none;/);
  assert.match(css, /\.lt-swap-item:not\(\[data-shown\]\) \* \{\s*animation-play-state: paused;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.lt-swap-item \{\s*scale: 1;\s*filter: none;\s*transition: opacity 0\.2s ease-out;/);
  // The old springy pop on the copy check is gone.
  assert.doesNotMatch(css, /lt-copy-pop/);
  const swaps: [string, string][] = [
    ["ui.tsx", 'show={copied ? "done" : "copy"}'],
    ["Alerts.tsx", 'show={copied ? "done" : "copy"}'],
    ["StopOutcomes.tsx", 'show={copied ? "done" : "link"}'],
    ["Watch.tsx", 'show={on ? "on" : "off"}'],
    ["Trade.tsx", 'show={stage.name === "quoting" ? "wait" : "go"}'],
    ["Trade.tsx", 'show={stage.name === "signing" || stage.name === "sending" ? "wait" : "go"}'],
    ["LabShell.tsx", 'show={pending ? "wait" : active ? "on" : "off"}'],
    ["LabShell.tsx", 'show={data.status === "loading" ? "wait" : "dot"}'],
    ["Wallet.tsx", 'show={s.done ? "done" : "step"}'],
    ["Practice.tsx", 'show={done(i) ? "done" : "step"}'],
  ];
  for (const [file, swap] of swaps) assert.ok(read(`src/components/lab/${file}`).includes(swap), `${file}: ${swap}`);
});

test("dock: a home icon for Overview, a lift that stays inside, a ring around the data dot", () => {
  assert.match(read("src/components/lab/LabShell.tsx"), /\{ href: "\/", label: "Overview", icon: HouseIcon \}/);
  assert.match(read("src/components/lab/icons.tsx"), /import Home from "kubai-icons-react\/line\/icons\/home";/);
  // Even padding, so the first tile and the ring sit centred in the round ends.
  assert.match(css, /\.lt-dock \{[^}]*gap: 10px;\s*padding: 6px;/);
  // Hover lifts the icon, never the tile, so nothing crosses the dock's edge.
  assert.match(css, /:hover \.lt-dock-tile > \.lt-swap \{\s*scale: 1\.18;\s*translate: 0 -3px;/);
  assert.doesNotMatch(css, /:hover \.lt-dock-tile \{\s*scale:/);
  assert.match(css, /\.lt-dock-status \.lt-dock-tile \{\s*box-shadow: inset 0 0 0 1px rgba\(255, 255, 255, 0\.16\);/);
  assert.doesNotMatch(css, /\.lt-dock-status \{\s*padding-left/);
});

test("Telegram shows in its own blue, and watching a strategy is a bell", () => {
  const icons = read("src/components/lab/icons.tsx");
  assert.match(icons, /export function TelegramMark\(/);
  assert.match(css, /\.lt-tg-mark \{[^}]*background: linear-gradient\(180deg, #2aabee 0%, #229ed9 100%\);\s*color: #fff;/);
  assert.match(css, /\.lt-button\.telegram \{\s*background: #229ed9;/);
  const watch = read("src/components/lab/Watch.tsx");
  assert.match(watch, /className="lt-button small icon telegram"/);
  assert.match(watch, /<TelegramMark size=\{16\} \/> Telegram alerts/);
  assert.match(watch, /off: <BellIcon size=\{15\} \/>, on: <BellRingingIcon size=\{15\} weight="fill" \/>/);
  assert.doesNotMatch(watch, /EyeIcon|EyeSlashIcon/);
  const alerts = read("src/components/lab/Alerts.tsx");
  assert.match(alerts, /icon=\{TelegramMark\}/);
  assert.match(alerts, /<TelegramMark size=\{18\} \/> Open @\{TELEGRAM_CHANNEL\}/);
});

test("alignment: one filter-bar height, actions on the title line, no orphan stat, aligned proof lines", () => {
  // Switch (3 + 26 + 3), chips and search are all 32px pills.
  assert.match(css, /\.lt-segmented \{\s*display: inline-flex;\s*padding: 3px;\s*border-radius: 999px;/);
  assert.match(css, /\.lt-segmented button \{[^}]*height: 26px;/);
  assert.match(css, /\.lt-chip \{\s*height: 32px;/);
  assert.match(css, /\.lt-search \{[^}]*height: 32px;[^}]*border-radius: 999px;/);
  assert.match(css, /\.lt-page-actions \{[^}]*align-self: flex-start;\s*min-height: 32px;/);
  assert.match(css, /\.lt-stat-row > :last-child:nth-child\(odd\) \{\s*grid-column: 1 \/ -1;/);
  assert.match(css, /\.lt-proof-row \.lt-hash-copy \{\s*margin-left: 30px;/);
});

test("no hourglass: time limits use the timer, pending days a clock, empty days a calendar", () => {
  const lab = new URL("../src/components/lab", import.meta.url);
  for (const name of readdirSync(lab).filter((n) => n.endsWith(".tsx"))) {
    assert.doesNotMatch(read(`src/components/lab/${name}`), /Hourglass/, `${name} still uses the hourglass`);
  }
  assert.match(read("src/components/lab/Strategies.tsx"), /<ClockCountdownIcon size=\{15\} aria-hidden \/> Closes after/);
  assert.match(read("src/components/lab/Positions.tsx"), /"Time limit": \{ icon: ClockCountdownIcon,/);
  const proofs = read("src/components/lab/Proofs.tsx");
  assert.equal(proofs.match(/pending: ClockIcon,/g)?.length, 2);
  assert.match(proofs, /<EmptyState icon=\{CalendarBlankIcon\} title="No day has closed yet">/);
  assert.match(read("src/components/lab/Overview.tsx"), /<EmptyState icon=\{CalendarBlankIcon\} title=\{source\.status/);
});

test("phone dock: on the page gutter, both ends concentric, icons sharing the rest evenly", () => {
  const phone = css.slice(css.indexOf("@media (max-width: 760px) {\n  .lt-body {\n    padding-bottom: 84px;"));
  assert.match(phone, /\.lt-dock \{\s*left: 16px;\s*right: 16px;[^}]*gap: 0;\s*padding: 5px;/);
  assert.match(phone, /\.lt-dock-item \{\s*flex: 1 1 0;\s*min-width: 0;/);
  assert.match(phone, /\.lt-dock-item\[aria-current="page"\],\s*\.lt-dock-status \{\s*flex: none;/);
  assert.match(phone, /\.lt-dock-status \.lt-dock-tile \{\s*width: 40px;\s*\}/);
  assert.doesNotMatch(phone, /justify-content: space-between;\s*gap: 2px;/);
  assert.match(css, /@media \(max-width: 359px\) \{[^@]*\.lt-dock-item\[aria-current="page"\] \.lt-dock-tile \{\s*width: 40px;/);
});

test("strategy cards: no coloured top border, a mosaic fading out of the corner instead", () => {
  assert.doesNotMatch(css, /border-top: 3px solid/);
  assert.doesNotMatch(css, /\.lt-card\.s[123] \{ border-top-color/);
  assert.match(css, /\.lt-card > \.lt-mosaic \{\s*position: absolute;\s*top: 0;\s*right: 0;\s*z-index: -1;/);
  assert.match(css, /\.lt-card\.s1 > \.lt-mosaic \{ color: var\(--s1\); \}/);
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /export function CornerMosaic\(/);
  // Integer hashing, not Math.random or Math.sin: the server and every browser draw the same squares.
  assert.match(ui, /Math\.imul\(col \+ 1, 374761393\)/);
  const mosaic = ui.slice(ui.indexOf("function squareNoise"), ui.indexOf("export function CopyButton"));
  assert.doesNotMatch(mosaic, /Math\.(random|sin|hypot|pow)|\w \*\* \w/);
  // Reaches about two thirds across a card, fading slower than squared.
  assert.match(mosaic, /cols = 21,\s*rows = 13,/);
  assert.match(mosaic, /reach \* Math\.sqrt\(reach\)/);
  assert.match(read("src/components/lab/Strategies.tsx"), /<CornerMosaic seed=\{SERIES_SEED\[book\.id\]\} \/>/);
});

test("the team's illustrations: hands on the tour's last step, the coin hand on Trade", () => {
  for (const file of [
    "public/art/hands-meet.png",
    "public/art/hand-coins.png",
    "public/art/checklist.png",
    "public/art/pointing-hand.png",
    "public/art/computer-send.png",
  ]) {
    const png = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), "PNG", file);
    assert.ok(png.length < 600_000, `${file} is ${png.length} bytes`);
  }
  const intro = read("src/components/lab/Intro.tsx");
  assert.match(intro, /className="lt-intro-art"\s*src="\/art\/hands-meet\.png"[^>]*alt=""/);
  const trade = read("src/components/lab/Trade.tsx");
  assert.match(trade, /<Image className="lt-trade-art" src="\/art\/hand-coins\.png" [^>]*alt="" \/>/);
  assert.match(css, /\.lt-trade-art \{\s*display: none;/);
  assert.match(css, /\.lt-intro-card\[data-step="begin"\] \.lt-intro-visual \{\s*overflow: hidden;/);
  // The vector seesaw stays an SVG: no scripts, no outside links.
  const seesaw = read("public/art/seesaw.svg");
  assert.match(seesaw, /^<svg width="183" height="126" viewBox="0 0 183 126"/);
  assert.doesNotMatch(seesaw, /<script|\son\w+=|href="http|foreignObject/i);
  assert.match(read("src/components/lab/Alerts.tsx"), /<Image className="lt-alert-art" src="\/art\/computer-send\.png" [^>]*alt="" \/>/);
});

test("tour deck: white cards with an illustration and the corner mosaic, no colour fill or icon tile", () => {
  const intro = read("src/components/lab/Intro.tsx");
  assert.match(intro, /tone: "buy", art: \{ src: "\/art\/checklist\.png"/);
  assert.match(intro, /tone: "sell", art: \{ src: "\/art\/pointing-hand\.png"/);
  assert.match(intro, /tone: "proof", art: \{ src: "\/art\/seesaw\.svg"/);
  assert.match(intro, /<CornerMosaic seed=\{step\} cols=\{18\} rows=\{12\} \/>/);
  assert.match(intro, /<Image className="lt-deck-illo" src=\{art\.src\}/);
  assert.doesNotMatch(intro, /lt-deck-icon/);
  assert.doesNotMatch(css, /--tone-bg|\.lt-deck-icon/);
  assert.match(css, /\.lt-deck-card button \{[^}]*border: 1px solid var\(--line\);[^}]*background: var\(--surface\);/);
  assert.match(css, /\.lt-deck-card button > \.lt-mosaic \{[^}]*color: var\(--tone-solid\);/);
});

test("panel heads: a title never squeezes onto several lines; its action wraps below", () => {
  assert.match(css, /\.lt-panel-head \{\s*display: flex;\s*flex-wrap: wrap;/);
  assert.match(css, /\.lt \.lt-panel-head h2 \{\s*min-width: min\(100%, max-content\);/);
});

test("the app is called Proteus wherever it names itself", () => {
  assert.match(read("src/app/layout.tsx"), /title: "Proteus",/);
  assert.match(read("src/components/lab/LabShell.tsx"), /aria-label="Proteus overview"[\s\S]*?<span>Proteus<\/span>/);
  assert.match(read("src/components/lab/Guide.tsx"), /title="How Proteus works"/);
  assert.match(read("src/components/lab/Intro.tsx"), /alt="" \/>\s*Proteus\s*<\/span>/);
  // What may still say Long-Tail Lab: the wallet sign-in message the backend
  // checks, and the Telegram channel's own name beside its @longtaillab handle.
  const root = new URL("../src", import.meta.url).pathname;
  const left: string[] = [];
  for (const file of sources(root)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (!line.includes("Long-Tail Lab") || /^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (line.includes('"Long-Tail Lab sign-in"') || line.includes('lt-tg-channel">Long-Tail Lab<')) return;
        left.push(`${file.slice(root.length)}:${i + 1}`);
      });
  }
  assert.deepEqual(left, []);
});

test("phones: Skip tour sits at the bottom, under the way forward", () => {
  const intro = read("src/components/lab/Intro.tsx");
  assert.match(intro, /<button type="button" className="lt-intro-skip foot" onClick=\{\(\) => onDone\("explore"\)\}>/);
  assert.match(css, /\.lt-intro-skip\.foot \{\s*display: none;/);
  assert.match(css, /\.lt-intro-top \.lt-intro-skip \{\s*display: none;\s*\}\s*\.lt-intro-skip\.foot \{\s*display: block;/);
});

test("sentences carry their marks: Solana's logo, a green up arrow for buy, a red down arrow for sell", () => {
  const ui = read("src/components/lab/ui.tsx");
  assert.match(ui, /export function SolanaMark\(/);
  assert.match(ui, /export function RichText\(\{ text \}: \{ text: string \}\)/);
  assert.match(ui, /text\.split\(\/\\b\(Solana\|buys\?\|sells\?\)\\b\/\)/);
  // The gradient id is safe in url(#…) whatever React's useId returns.
  assert.match(ui, /`lt-sol-\$\{useId\(\)\.replace\(\/\[\^\\w-\]\/g, ""\)\}`/);
  assert.match(css, /\.lt-trade-word\.buy \{\s*color: var\(--pos\);/);
  assert.match(css, /\.lt-trade-word\.sell \{\s*color: var\(--neg\);/);
  // Icon-tile rules reach only a list's own icons, never a mark inside its text.
  assert.match(css, /\.lt-flow li > svg \{/);
  assert.doesNotMatch(css, /\.lt-flow svg \{/);
  // The workspace's global h2 is flex; the tour title has to be a sentence.
  assert.match(css, /\.lt-intro-copy h2 \{[^}]*display: block;/);
  const intro = read("src/components/lab/Intro.tsx");
  assert.match(intro, /<RichText text=\{current\.title\} \/>/);
  assert.match(read("src/components/lab/Guide.tsx"), /<RichText text=\{current\.text\} \/>/);
  const counts: Record<string, number> = { Overview: 3, Proofs: 4, Screener: 1, Trade: 2, Wallet: 2, Intro: 2 };
  for (const [name, n] of Object.entries(counts)) {
    assert.equal(read(`src/components/lab/${name}.tsx`).match(/<Solana \/>/g)?.length, n, name);
  }
});

test("tour deck: landscape cards, the illustration large in the corner; the seesaw's coins are white, not black", () => {
  assert.match(css, /\.lt-deck \{\s*position: relative;\s*height: 232px;/);
  assert.match(css, /\.lt-deck-head \{\s*position: absolute;[^}]*width: 150px;\s*height: 132px;/);
  assert.match(css, /\.lt-deck-art \{[^}]*margin-top: auto;/);
  const seesaw = read("public/art/seesaw.svg");
  assert.doesNotMatch(seesaw, /#181D23/i);
  assert.equal(seesaw.match(/fill="#FFFFFF"/g)?.length, 3);
});

test("data notice: a strip along the bottom edge, under the dock, not a banner at the top", () => {
  const shell = read("src/components/lab/LabShell.tsx");
  // It comes after the dock, so keyboard and screen readers reach it last too.
  const dock = shell.indexOf('<nav className="lt-dock" aria-label="Main">');
  const notice = shell.indexOf("{noticeShown && (");
  assert.ok(dock > 0 && notice > dock);
  assert.ok(notice < shell.indexOf("<GuidePanel"));
  assert.match(shell, /className=\{`lt-banner lt-notice \$\{banner === "sample" \? "warning" : "brand"\}`\}/);
  assert.match(shell, /<div className=\{`lt\$\{noticeShown \? " has-notice" : ""\}`\} inert=\{introOpen\}>/);
  // The backend-down alert stays at the top.
  assert.ok(shell.indexOf("{errorShown && (") < shell.indexOf('<main id="lt-main"'));
  // Fixed to the bottom; the dock and the page's end move up by its height.
  assert.match(css, /\.lt-banner\.lt-notice \{\s*position: fixed;\s*right: 0;\s*bottom: 0;\s*left: 0;/);
  assert.match(css, /\.lt\.has-notice \{\s*--notice-h: 40px;/);
  assert.match(css, /\.lt-dock \{[^}]*bottom: calc\(16px \+ var\(--notice-h\) \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(css, /\.lt-dock \{[^}]*bottom: calc\(10px \+ var\(--notice-h\) \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(css, /\.lt\.has-notice \.lt-body \{\s*padding-bottom: calc\(88px \+ var\(--notice-h\)\);/);
  // Phones get the short line, so the strip stays one row.
  assert.match(shell, /<span className="lt-notice-short">Fictional fills\.<\/span>/);
});
