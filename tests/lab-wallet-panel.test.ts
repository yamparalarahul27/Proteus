import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const wallet = read("src/components/lab/Wallet.tsx");
const css = read("src/components/lab/lab.css");
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, selector);
  return css.slice(at, css.indexOf("}", at));
};

test("WALLET-001 connecting offers two groups: the paper wallet to try first, then the visitor's own", () => {
  assert.match(wallet, /const paperWallet = w\.wallets\.find\(\(x\) => x\.name === PAPER_WALLET\);/);
  assert.match(wallet, /const own = w\.wallets\.filter\(\(x\) => x\.name !== PAPER_WALLET\);/);
  assert.match(wallet, /<h3 className="lt-wallet-section">Try it first<\/h3>/);
  assert.match(wallet, /<h3 className="lt-wallet-section">Your wallet<\/h3>/);
  assert.ok(wallet.indexOf(">Try it first</h3>") < wallet.indexOf(">Your wallet</h3>"));
  // Each row is the same button as before, in its own group.
  assert.match(wallet, /\{paperWallet && \(\s*<section className="lt-wallet-group">[\s\S]{0,200}<ul className="lt-wallet-list">\{walletRow\(paperWallet\)\}<\/ul>/);
  assert.match(wallet, /<ul className="lt-wallet-list">\{own\.map\(walletRow\)\}<\/ul>/);
});

test("WALLET-002 without a wallet of their own, the three to install are rows like the wallet rows, then a reload", () => {
  assert.match(wallet, /\{own\.length > 0 \? \(/);
  assert.match(wallet, /<div className="lt-wallet-none">/);
  assert.match(wallet, /No <Solana \/> wallet in this browser\. Install one to connect it here\./);
  // Each wallet's own logo, saved with the app, and its own site.
  assert.match(wallet, /\{ name: "Phantom", href: "https:\/\/phantom\.com", logo: "\/brand\/wallets\/phantom\.svg", color: "#ab9ff2" \}/);
  assert.match(wallet, /\{ name: "Solflare", href: "https:\/\/solflare\.com", logo: "\/brand\/wallets\/solflare\.svg", color: "#ffef46" \}/);
  assert.match(wallet, /\{ name: "Backpack", href: "https:\/\/backpack\.app", logo: "\/brand\/wallets\/backpack\.svg", color: "#e33e3f" \}/);
  // The same row as a wallet to connect, with Install where Connect would be.
  assert.match(wallet, /<a className="lt-wallet-install" href=\{get\.href\} target="_blank" rel="noreferrer">\s*<WalletLogo get=\{get\} \/>\s*<span>\{get\.name\}<\/span>\s*<span className="lt-wallet-go">\s*Install <ArrowUpRightIcon size=\{13\} aria-hidden \/>/);
  assert.match(css, /\.lt-wallet-list :is\(button, a\) \{/);
  // A logo that fails to load leaves a tile in the wallet's colour with its initial.
  assert.match(wallet, /if \(failed\) \{\s*return \(\s*<span className="lt-wallet-initial" style=\{\{ background: get\.color \}\} aria-hidden>\s*\{get\.name\[0\]\}/);
  // Reload is its own step: a strip that says why, and a button that shows it's working.
  assert.match(wallet, /<div className="lt-wallet-reload">\s*<span>Installed one\?<\/span>/);
  assert.match(wallet, /setReloading\(true\);\s*window\.location\.reload\(\);/);
  assert.match(wallet, /<ArrowClockwiseIcon size=\{15\} aria-hidden className=\{reloading \? "lt-spin" : undefined\} \/>\s*\{reloading \? "Reloading…" : "Reload page"\}/);
  // A full-coloured card, no accent border down its side or across its top.
  assert.match(rule(".lt-wallet-none"), /background: var\(--bg\);/);
  assert.doesNotMatch(rule(".lt-wallet-none"), /border-(left|top)/);
  assert.match(rule(".lt-wallet-reload"), /background: var\(--surface\);/);
});

test("WALLET-003 what keeps the wallet safe is a green card at the foot of the panel", () => {
  assert.match(wallet, /<section className="lt-wallet-safe" aria-labelledby=\{safeId\}>/);
  assert.match(wallet, /<ShieldCheckIcon size=\{18\} aria-hidden \/> Safe by design/);
  assert.match(wallet, /<span className="lt-wallet-safe-icon">\s*<SafetyIcon size=\{16\} aria-hidden \/>/);
  assert.match(rule(".lt-wallet-safe"), /margin-top: auto;/);
  assert.match(rule(".lt-wallet-safe"), /background: var\(--pos-soft\);/);
  assert.doesNotMatch(rule(".lt-wallet-safe"), /border-(left|top)/);
  // Only this view turns the panel body into a column, so the card can sit at its foot.
  assert.match(css, /\.lt-sheet-body:has\(> \.lt-wallet-connect\) \{\s*display: flex;\s*flex-direction: column;\s*\}/);
  assert.match(rule(".lt-wallet-connect"), /flex: 1 0 auto;/);
});

test("WALLET-004 the wallet logos are saved with the app: drawing only, scalable, and dark on light", () => {
  for (const name of ["phantom", "solflare", "backpack"]) {
    const svg = read(`public/brand/wallets/${name}.svg`);
    assert.match(svg, /^<svg[^>]*viewBox="[^"]+"/, name);
    // Nothing that runs or reaches out: no scripts, handlers, links or embedded pages.
    assert.doesNotMatch(svg, /<script|\son[a-z]+=|href=|<image|<foreignObject|url\(/i, name);
    // The app is always light, so no logo turns white for a device in dark mode.
    assert.doesNotMatch(svg, /prefers-color-scheme: dark/, name);
  }
});
