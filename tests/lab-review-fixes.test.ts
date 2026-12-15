// Regression cases from the frontend judge review of 11 Dec 2026
// (docs/frontend-judge-review-2026-12-11.md, "First engineering pass" and
// walkthrough item 1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  BookDetail,
  PositionDetail,
  Proof,
  ScreenRow,
} from "@lab-contract/api";
import {
  mapBook,
  mapPosition,
  mapScreenRow,
  screenReasonLabel,
} from "../src/lib/lab/api";
import {
  blockers,
  checkResults,
  checkText,
  costBridge,
  findToken,
  heldMints,
  holding,
  impactCost,
  positionLevels,
  screenVerdict,
} from "../src/lib/lab/plan";
import {
  proofClaim,
  sampleProofs,
  sampleRowsFor,
  verifyProof,
} from "../src/lib/lab/proofs";
import { wrapTab } from "../src/lib/lab/focus";
import {
  DEMO_AT,
  books,
  positions,
  scorecard,
  tokens,
  usd,
} from "../src/lib/lab/mock-data";

const root = process.cwd();
const fixture = <T>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(root, "backend/src/contract/fixtures", `${name}.json`),
      "utf8",
    ),
  ) as T;
const source = (file: string) => readFileSync(join(root, file), "utf8");
const screener = fixture<{ run_at: string; rows: ScreenRow[] }>("screener");
const positionDetail = fixture<PositionDetail>("position-detail");
const bookDetail = fixture<BookDetail>("book-detail");

/** A screen row as the backend sends it, with the given reason codes. */
const row = (reasons: string[], over: Partial<ScreenRow> = {}): ScreenRow => ({
  ...screener.rows[0],
  passed: reasons.length === 0,
  reasons,
  ...over,
});
const blocked = (list: ReturnType<typeof mapScreenRow>[]) =>
  blockers(list).map((b) => [b.key, b.count]);

/* ------------------------------------------- UX-002 · safety verdict */

test("UX-002 keeps the backend verdict, mint and raw reason codes on each row", () => {
  const t = mapScreenRow(row(["LOW_LIQUIDITY", "PRICE_GAP"]));
  assert.equal(t.mint, screener.rows[0].mint);
  assert.equal(t.passed, false);
  assert.deepEqual(t.codes, ["LOW_LIQUIDITY", "PRICE_GAP"]);
  assert.deepEqual(t.reasons, ["Low liquidity", "Price gap over 2%"]);
  // The verdict follows the backend even when no known check explains it.
  const odd = mapScreenRow(row(["SOME_NEW_CODE"]));
  const v = screenVerdict(odd);
  assert.equal(v.passed, false);
  assert.equal(v.label, "Rejected");
  assert.match(v.summary, /Some new code/);
  assert.deepEqual(blocked([odd]), [["other", 1]]);
  assert.equal(screenVerdict(mapScreenRow(row([]))).label, "Passed");
});

test("UX-002 shows EXCLUDED as a policy exclusion, not a pass", () => {
  const t = mapScreenRow(row(["EXCLUDED"]));
  assert.equal(t.passed, false);
  const v = screenVerdict(t);
  assert.equal(v.kind, "excluded");
  assert.equal(v.label, "Excluded");
  assert.notEqual(v.tone, "positive");
  assert.match(v.summary, /exclu/i);
  assert.doesNotMatch(v.summary, /may buy|passed all/i);
  assert.deepEqual(blocked([t]), [["excluded", 1]]);
});

test("UX-002 shows AUTHORITY_UNKNOWN as unchecked authorities and a rejection", () => {
  const t = mapScreenRow(row(["AUTHORITY_UNKNOWN"]));
  const r = checkResults(t);
  assert.equal(r.mint, null);
  assert.equal(r.freeze, null);
  assert.equal(checkText(t, "mint"), "Unchecked");
  const v = screenVerdict(t);
  assert.equal(v.passed, false);
  assert.equal(v.kind, "unchecked");
  assert.equal(v.label, "Rejected");
  assert.deepEqual(v.unknown, ["mint", "freeze"]);
  assert.deepEqual(v.failed, []);
  assert.doesNotMatch(v.summary, /may buy|passed all/i);
  assert.match(v.summary, /couldn’t be checked/);
  assert.deepEqual(blocked([t]), [["unchecked", 1]]);
});

test("UX-002 never shows a price comparison as passed when NO_POOL meant none ran", () => {
  const t = mapScreenRow(
    row(["NO_POOL"], { liquidity_usd: "0", volume_24h_usd: "0", pool_age_days: "0" }),
  );
  const r = checkResults(t);
  assert.equal(r.liquidity, false);
  assert.equal(r.volume, null);
  assert.equal(r.age, null);
  assert.equal(r.price, null);
  assert.equal(checkText(t, "liquidity"), "No pool");
  assert.equal(checkText(t, "price"), "No pool to compare");
  const v = screenVerdict(t);
  assert.equal(v.kind, "failed");
  assert.equal(v.label, "Rejected");
  assert.deepEqual(blocked([t]), [["liquidity", 1]]);
});

test("UX-002 reads NO_PRICE as a missing reference price, not too far apart", () => {
  const t = mapScreenRow(row(["NO_PRICE"]));
  assert.equal(checkResults(t).price, null);
  assert.equal(checkText(t, "price"), "No reference price");
  const v = screenVerdict(t);
  assert.equal(v.kind, "unchecked");
  assert.equal(v.label, "Rejected");
  assert.deepEqual(v.unknown, ["price"]);
  // A real gap still reads as a gap.
  assert.equal(checkText(mapScreenRow(row(["PRICE_GAP"])), "price"), "Over 2% apart");
  assert.equal(checkText(mapScreenRow(row([])), "price"), "Within 2%");
});

test("UX-002 keys selection and held status by mint when two assets share a ticker", () => {
  const real = mapScreenRow(screener.rows[0]);
  const copy = mapScreenRow(
    { ...screener.rows[0], mint: "BoNKcopy1111111111111111111111111111111111" },
    undefined,
    "Not Bonk",
  );
  assert.equal(real.symbol, copy.symbol);
  const list = [copy, real];
  assert.equal(findToken(list, real.mint), real);
  assert.equal(findToken(list, copy.mint), copy);
  // An old symbol link opens a token only when the symbol is unambiguous.
  assert.equal(findToken(list, "BONK"), null);
  assert.equal(findToken([real], "BONK"), real);
  assert.equal(findToken(list, null), null);

  const open = mapPosition(positionDetail, positionDetail.fills)!;
  assert.equal(open.mint, real.mint);
  assert.equal(open.name, "Bonk");
  const held = heldMints([open, { ...open, mint: copy.mint, closedAt: DEMO_AT }]);
  assert.deepEqual([...held], [real.mint]);
  assert.deepEqual(
    list.filter((t) => t.passed && held.has(t.mint)),
    [real],
  );
});

test("UX-002 sample tokens keep their verdicts, now with mints and reason codes", () => {
  assert.equal(new Set(tokens.map((t) => t.mint)).size, tokens.length);
  for (const t of tokens) {
    assert.equal(t.passed, t.codes.length === 0, t.symbol);
    assert.deepEqual(t.reasons, t.codes.map(screenReasonLabel), t.symbol);
  }
  const nova = screenVerdict(tokens.find((t) => t.symbol === "NOVA")!);
  assert.equal(nova.kind, "failed");
  assert.deepEqual(nova.failed, ["liquidity"]);
  const mints = new Set(tokens.map((t) => t.mint));
  for (const p of positions) assert.ok(mints.has(p.mint), p.id);
  const held = heldMints(positions);
  assert.equal(tokens.filter((t) => t.passed && held.has(t.mint)).length, 4);
});

/* ---------------------------------------------- UX-003 · proof claim */

const posted = (p: Proof, status: Proof["status"] = "posted"): Proof => ({
  ...p,
  status,
  tx_signature: status === "posted" ? "5sig" : null,
  explorer_url: status === "posted" ? "https://solscan.io/tx/5sig" : null,
});

test("UX-003 leads with a matching hash and a pending Solana posting", async () => {
  const proof = sampleProofs[0];
  assert.equal(proof.status, "pending");
  const claim = proofClaim(proof, await verifyProof(proof, sampleRowsFor(proof.day)));
  assert.equal(claim.hash.matches, true);
  assert.equal(claim.hash.label, "Journal hash matches");
  assert.equal(claim.hash.tone, "positive");
  assert.equal(claim.posting.state, "pending");
  assert.equal(claim.posting.label, "Solana posting pending");
  assert.notEqual(claim.posting.tone, "positive");
  assert.equal(claim.chainChecked, false);
  const chain = claim.steps.find((s) => s.key === "chain")!;
  assert.equal(chain.state, "skipped");
  // Only checks the browser ran can carry a pass mark.
  for (const s of claim.steps.filter((s) => s.state === "ok"))
    assert.doesNotMatch(s.label, /Solana|chain/i);
});

test("UX-003 reports a hash mismatch", async () => {
  const proof = sampleProofs[0];
  const tampered = sampleRowsFor(proof.day).map((r) => ({
    ...r,
    payload: { ...r.payload, cost_usd: "99.00" },
  }));
  const claim = proofClaim(proof, await verifyProof(proof, tampered));
  assert.equal(claim.hash.matches, false);
  assert.equal(claim.hash.label, "Journal hash doesn’t match");
  assert.equal(claim.hash.tone, "negative");
  assert.equal(claim.posting.state, "pending");
  assert.equal(claim.steps.find((s) => s.key === "hash")!.state, "bad");
});

test("UX-003 reports a posted day without claiming the browser checked the chain", async () => {
  const proof = posted(sampleProofs[0]);
  const claim = proofClaim(proof, await verifyProof(proof, sampleRowsFor(proof.day)));
  assert.equal(claim.hash.matches, true);
  assert.equal(claim.posting.state, "posted");
  assert.equal(claim.posting.label, "Posted on Solana");
  assert.equal(claim.chainChecked, false);
  const chain = claim.steps.find((s) => s.key === "chain")!;
  assert.equal(chain.state, "skipped");
  assert.match(chain.label, /Solscan|terminal/);

  const failed = posted(sampleProofs[0], "failed");
  const lost = proofClaim(failed, await verifyProof(failed, sampleRowsFor(failed.day)));
  assert.equal(lost.posting.label, "Solana posting failed");
  assert.equal(lost.posting.tone, "negative");
});

/* ----------------------------------------------- UX-004 · risk promises */

test("UX-004 keeps an existing position's stop and time limit when a book setting changes", () => {
  const p = positions.find((x) => x.id === "P-001")!;
  const calm = books.find((b) => b.id === "calm-rise")!;
  const changed = { ...calm, stopPct: 20, holdDays: 2, trail: "5% after +5%" };
  assert.equal(positionLevels(p, calm).stop, p.stop);
  assert.equal(positionLevels(p, changed).stop, p.stop);
  assert.equal(holding(p, DEMO_AT).limitAt, new Date(p.closesBy).toISOString());
  assert.equal(p.closesBy, "2026-12-08T00:00:00Z");

  // Live data: the stored contract stop wins over a recomputation from the
  // fee-free display entry (0.00000999 × 0.92 would be 0.0000091908).
  const live = mapPosition(positionDetail, positionDetail.fills)!;
  assert.equal(live.stop, 0.0000092);
  assert.equal(live.closesBy, positionDetail.closes_by);
  assert.equal(live.trailStop, 0.00001056);
  const looser = mapBook({
    ...bookDetail,
    params: { ...bookDetail.params, stop_pct: 25, max_hold_hours: 24 },
  })!;
  const levels = positionLevels(live, looser);
  assert.equal(levels.stop, 0.0000092);
  assert.equal(levels.armed, true);
  assert.equal(levels.exitAt, 0.00001056);
  assert.equal(holding(live, DEMO_AT).limitAt, positionDetail.closes_by);
});

test("UX-004 sample positions store the stop and time limit their books set at entry", () => {
  for (const p of positions) {
    const book = books.find((b) => b.id === p.bookId)!;
    assert.ok(Math.abs(p.stop - p.entry * (1 - book.stopPct / 100)) < 1e-12, p.id);
    assert.equal(
      Date.parse(p.closesBy),
      Date.parse(p.openedAt) + book.holdDays * 86_400_000,
      p.id,
    );
  }
  const trailed = positions.find((p) => p.id === "P-005")!;
  assert.ok(Math.abs(trailed.trailStop! - trailed.high * 0.88) < 1e-12);
  assert.equal(positions.filter((p) => p.trailStop !== null).length, 1);
});

test("UX-004 describes risk per trade as the planned loss at the fixed stop", () => {
  const strategies = source("src/components/lab/Strategies.tsx");
  assert.match(strategies, /planned loss at the fixed stop/);
  assert.doesNotMatch(strategies, /lost if the first stop hits/);
  assert.match(strategies, /applies to buys, not exits/);
});

/* ----------------------------------------------- UX-005 · mobile access */

test("UX-005 wraps Tab inside the open navigation drawer", () => {
  const items = ["close", "overview", "guide"];
  assert.equal(wrapTab(items, "guide", false), "close");
  assert.equal(wrapTab(items, "close", true), "guide");
  assert.equal(wrapTab(items, "overview", false), null);
  assert.equal(wrapTab(items, "overview", true), null);
  assert.equal(wrapTab(items, "outside", false), "close");
  assert.equal(wrapTab(items, null, true), "guide");
  assert.equal(wrapTab([], null, false), null);
});

test("UX-005 keeps navigation in reach on every screen: a bottom dock of named links", () => {
  const shell = source("src/components/lab/LabShell.tsx");
  // No drawer to open, trap or hide: the dock is always on screen.
  assert.doesNotMatch(shell, /lt-side|navOpen/);
  assert.match(shell, /<nav className="lt-dock" aria-label="Main">/);
  assert.match(shell, /aria-current=\{active \? "page" : undefined\}/);
  // Each icon keeps its page name as real text, so it has an accessible name.
  assert.match(shell, /<span className="lt-dock-label">\{label\}<\/span>/);
  // Every link is named once; the current page also shows its name in the dock.
  assert.match(shell, /aria-label=\{soon \? `\$\{label\}, coming soon` : label\}\s+aria-current=\{active \? "page" : undefined\}/);
  assert.match(shell, /\{active && \(\s*<span className="lt-dock-name" aria-hidden>/);
  assert.match(shell, /className="lt-button ghost lt-guide-button"\s+aria-label="Guide"/);
  const css = source("src/components/lab/lab.css");
  // The dock floats over the page and comes to rest above the footer, so it never covers it.
  assert.match(css, /\.lt-dock \{[^}]*position: sticky/);
  assert.ok(shell.indexOf('<footer className="lt-foot">') > shell.indexOf("</nav>"));
});

test("UX-005 says where the data comes from once: in words in the banner, as a dot in the dock", () => {
  const shell = source("src/components/lab/LabShell.tsx");
  // No text tag in the top bar any more; the dock's dot is named on hover.
  assert.doesNotMatch(shell, /className=\{`lt-status /);
  assert.match(shell, /className=\{`lt-dock-item lt-dock-status \$\{data\.status\}`\}/);
  assert.match(shell, /<span className="lt-dock-label">\{status\.label\}<\/span>/);
  assert.match(shell, /\{errorShown && \(/);
  assert.match(shell, /\{noticeShown && \(/);
  // The Screener's subtitle no longer repeats the sample banner.
  assert.doesNotMatch(source("src/components/lab/Screener.tsx"), /Sample screen of fictional tokens/);
});

/* ------------------------------------------ UX-006 · bridge rounding */

test("UX-006 the overview cost bridge adds up to the headline after rounding", () => {
  const s = scorecard();
  const impact = impactCost(positions);
  // Rounded separately, $184.97 − $17.25 − $22.11 = $145.61: a cent off.
  assert.equal(usd(s.net), "$145.60");
  assert.equal(usd(s.net + s.fees + impact), "$184.97");
  const bridge = costBridge(s.net, [s.fees, impact]);
  assert.equal(usd(bridge.net), usd(s.net));
  assert.deepEqual(
    [bridge.before, ...bridge.costs].map((v) => usd(v)),
    ["$184.96", "$17.25", "$22.11"],
  );
  const cents = (v: number) => Math.round(v * 100);
  for (const [net, ...costs] of [
    [s.net, s.fees, impact],
    [-52.505, 2.5, 1.745],
    [10.125, 0.335, 1.115],
    [0.004, 0.004, 0.004],
  ]) {
    const b = costBridge(net, costs);
    assert.equal(usd(b.net), usd(net), `net ${net}`);
    assert.deepEqual(b.costs.map((c) => usd(c)), costs.map((c) => usd(c)));
    assert.equal(
      cents(b.before) - b.costs.reduce((n, c) => n + cents(c), 0),
      cents(b.net),
      `bridge for ${net}`,
    );
  }
});
