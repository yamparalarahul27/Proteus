// Polish round: market rules, panels that fill their rows, the strategy rail,
// copy buttons, no dashes in the interface, the frost band and compact top
// bar, and the triangle loader.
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

test("the frost band sits behind the bar and title, and the bar shrinks once the page scrolls", () => {
  // DeFi Triangle's hero gradient, stop for stop.
  assert.match(css, /--frost: linear-gradient\(180deg, #000003 0%, #000036 37\.9%, #143f79 81\.7%, #496d93 110%\);/);
  assert.match(css, /\.lt-band \{[^}]*height: var\(--lt-band, 168px\);[^}]*background: var\(--frost\);/);
  // Not inside a card.
  assert.doesNotMatch(css, /\.lt-panel\.lt-hero \{[^}]*--frost/);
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

test("controls use Kubai's moving line icons, played by their own button or link", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies["kubai-icons-react"], "0.23.1");
  assert.match(read("node_modules/kubai-icons/LICENSE"), /^MIT License/);
  const icons = read("src/components/lab/motion-icons.tsx");
  // One file per icon, from the line set, so a page loads only what it shows.
  assert.match(icons, /import Gauge from "kubai-icons-react\/line\/icons\/gauge";/);
  assert.match(icons, /trigger="auto"/);
  assert.match(icons, /variant=\{weight === "fill" \? "fill"/);
  const shell = read("src/components/lab/LabShell.tsx");
  for (const icon of ["GaugeMotion", "TargetMotion", "CoinsMotion", "ShieldCheckMotion", "BadgeVerifiedMotion", "ArrowLeftRightMotion"]) {
    assert.match(shell, new RegExp(`icon: ${icon} \\}`));
  }
  assert.match(shell, /<CompassMotion size=\{18\} \/>/);
  assert.match(read("src/components/lab/Wallet.tsx"), /<WalletMotion size=\{18\} \/>/);
  assert.match(read("src/components/lab/ui.tsx"), /<CopyMotion size=\{14\} \/>/);
  assert.equal(read("src/components/lab/Overview.tsx").match(/<ArrowRightMotion size=\{14\} \/>/g)?.length, 4);
  // The CSS no longer nudges these arrows itself.
  assert.doesNotMatch(css, /\.lt-text-link:hover svg \{\s*translate/);
});
