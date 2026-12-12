import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  booksResponseSchema,
  exitsRequestSchema,
  positionSchema,
  positionsResponseSchema,
  preparedSignalSchema,
  signalSchema,
} from "@lab-contract/schemas";
import { books, tokens } from "../src/lib/lab/mock-data";
import { exitsBody } from "../src/lib/lab/exits";
import {
  AGAIN_MS,
  ARRIVE_MS,
  FEE_RATE,
  REPLAY_STEPS,
  SIGNAL_WINDOW_MS,
  createPaperApi,
  freshPaper,
  paperAddress,
  paperNotional,
  paperResult,
  paperToken,
  readPaperSwap,
  replayPath,
  replayTrail,
  advance,
  type PaperState,
  type PaperStore,
} from "../src/lib/lab/paper";
import { answerPaperRequest, createPaperWallet, currentPaperRequest } from "../src/lib/lab/paper-wallet";
import { USDC_MINT, quoteReceive } from "../src/lib/lab/quote";
import { WalletApiError, fromBase64, signIn, toBase64, walletErrorText } from "../src/lib/lab/wallet";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const START = Date.parse("2026-12-12T10:00:00.000Z");
const ADDRESS = paperAddress(() => new Uint8Array(39).fill(7));

/** A paper backend on an in-memory store with a clock the test moves. */
function desk(setup?: (s: PaperState) => PaperState) {
  const clock = { now: START };
  let state = setup ? setup(freshPaper(ADDRESS)) : freshPaper(ADDRESS);
  const store: PaperStore = { read: () => state, write: (next) => (state = next), now: () => clock.now };
  const api = createPaperApi({ store, latency: 0 });
  return { api, clock, state: () => state, store, token: "paper-session" };
}
/** The paper wallet's signature on a prepared swap: the swap itself, as the wallet hands it back. */
const signed = (transaction: string) => toBase64(fromBase64(transaction));

/** Follow a strategy, take its buy and fill it. */
async function bought(bookId = "calm-rise") {
  const d = desk();
  await d.api.follow(d.token, bookId);
  d.clock.now += ARRIVE_MS;
  const [buy] = await d.api.signals(d.token);
  const prepared = await d.api.prepare(d.token, buy.id);
  const { position } = await d.api.submit(d.token, buy.id, prepared.request_id, signed(prepared.transaction));
  return { ...d, buy, prepared, position: position! };
}
/** Run the fast-forward until an exit fires. */
function playOut(d: ReturnType<typeof desk>, positionId: string) {
  for (let i = 0; i < REPLAY_STEPS; i++) {
    const next = advance(d.state(), positionId, d.clock.now);
    d.store.write(next);
    if (next.positions.find((p) => p.id === positionId)?.status !== "open") break;
  }
  return d.state().positions.find((p) => p.id === positionId)!;
}

test("PAPER-001 the paper address looks like a Solana address and says it is paper", () => {
  assert.match(ADDRESS, /^Paper[1-9A-HJ-NP-Za-km-z]{39}$/);
  assert.equal(ADDRESS.length, 44);
  assert.notEqual(paperAddress(), paperAddress());
});

test("PAPER-002 sign-in uses the documented four-line message, checked by the same code as a real wallet", async () => {
  const d = desk();
  const challenge = await d.api.challenge(ADDRESS);
  const lines = challenge.message.split("\n");
  assert.deepEqual(lines.slice(0, 3), ["Long-Tail Lab sign-in", `Wallet: ${ADDRESS}`, `Nonce: ${challenge.nonce}`]);
  assert.match(lines[3], /^Issued: 2026-12-12T10:00:00\.000Z$/);
  const session = await signIn(d.api, ADDRESS, async (message) => message);
  assert.match(session.token, /^paper-session-/);
});

test("PAPER-003 a followed strategy sends its first buy a few seconds later, sized like a real one", async () => {
  const d = desk();
  assert.deepEqual(await d.api.follow(d.token, "calm-rise"), { book_ids: ["calm-rise"] });
  // Not sent yet: it arrives as a real signal would, a moment later.
  assert.deepEqual(await d.api.signals(d.token), []);
  d.clock.now += ARRIVE_MS;
  const [buy] = await d.api.signals(d.token);
  assert.deepEqual(signalSchema.parse(buy), buy);
  assert.equal(buy.side, "buy");
  assert.equal(buy.wallet, ADDRESS);
  assert.equal(buy.status, "pending");
  // Risk $50 over an 8% stop: $625, as backend/docs/06 §4.1 sizes it.
  assert.equal(buy.notional_usd, "625.00");
  assert.equal(Date.parse(buy.expires_at) - Date.parse(buy.created_at), SIGNAL_WINDOW_MS);
  // A sample token that passed the screen.
  assert.ok(tokens.find((t) => t.mint === buy.token.mint)?.passed);
  assert.deepEqual(
    books.map((b) => paperNotional(b)),
    [625, 500, 500],
  );
  // The strategies list as the backend lists them, all sending signals.
  const list = await d.api.books();
  assert.deepEqual(booksResponseSchema.parse(list), list);
  assert.ok(list.every((b) => b.live_mode === "alert" && b.enabled));
  // A strategy that isn't a sample one can't be followed on paper.
  await assert.rejects(d.api.follow(d.token, "not-a-book"), (e: unknown) => e instanceof WalletApiError && e.status === 404);
});

test("PAPER-004 the paper quote passes the same checks a Jupiter quote does, and the wallet can read it", async () => {
  const { prepared, buy } = await bought();
  assert.deepEqual(preparedSignalSchema.parse(prepared), prepared);
  const receive = quoteReceive(buy, prepared);
  assert.ok(receive.ok, JSON.stringify(receive));
  assert.equal(prepared.quote.out_mint, buy.token.mint);
  assert.ok(Number(prepared.quote.price_impact_pct) < 0);
  assert.deepEqual(readPaperSwap(fromBase64(prepared.transaction)), {
    paper: true,
    send: "625.00 USDC",
    receive: `${receive.ok ? receive.amount : ""} ${buy.token.symbol}`,
  });
});

test("PAPER-005 a filled buy opens a position with the strategy's exits", async () => {
  const { position, state, buy } = await bought();
  assert.deepEqual(positionSchema.parse(position), position);
  const entry = Number(position.entry_price);
  assert.equal(position.status, "open");
  assert.equal(position.mode, "alert");
  assert.equal(position.wallet, ADDRESS);
  assert.equal(position.book_id, "calm-rise");
  // Paid a little over the quoted price: that's the price impact.
  assert.ok(entry > tokens.find((t) => t.mint === buy.token.mint)!.price);
  assert.ok(Math.abs(Number(position.stop_price) / entry - 0.92) < 1e-6);
  assert.equal(position.trail_trigger_pct, "15.0");
  assert.equal(Date.parse(position.closes_by) - Date.parse(position.opened_at), 7 * 86_400_000);
  assert.equal(state().signals.find((s) => s.id === buy.id)?.status, "filled");
  const page = { items: state().positions, total: 1, limit: 200, offset: 0 };
  assert.deepEqual(positionsResponseSchema.parse(page), page);
});

test("PAPER-006 a fill needs the paper swap for this quote: anything else is refused", async () => {
  const d = desk();
  await d.api.follow(d.token, "calm-rise");
  d.clock.now += ARRIVE_MS;
  const [buy] = await d.api.signals(d.token);
  const prepared = await d.api.prepare(d.token, buy.id);
  const stale = (e: unknown) => e instanceof WalletApiError && e.code === "STALE_QUOTE";
  await assert.rejects(d.api.submit(d.token, buy.id, "another-request", signed(prepared.transaction)), stale);
  await assert.rejects(d.api.submit(d.token, buy.id, prepared.request_id, toBase64(new Uint8Array([1, 2, 3]))), stale);
  // Past its deadline the signal has expired and can't be filled.
  d.clock.now += SIGNAL_WINDOW_MS;
  await assert.rejects(d.api.submit(d.token, buy.id, prepared.request_id, signed(prepared.transaction)), (e: unknown) =>
    e instanceof WalletApiError && e.code === "SIGNAL_NOT_PENDING",
  );
  assert.equal((await d.api.signals(d.token)).find((s) => s.id === buy.id)?.status, "expired");
});

test("PAPER-007 a skipped signal is followed by the next one, as the strategy keeps running", async () => {
  const d = desk();
  await d.api.follow(d.token, "steady-climber");
  d.clock.now += ARRIVE_MS;
  const [buy] = await d.api.signals(d.token);
  assert.equal(buy.notional_usd, "500.00");
  assert.equal((await d.api.skip(d.token, buy.id)).status, "skipped");
  assert.equal((await d.api.signals(d.token)).length, 1);
  d.clock.now += AGAIN_MS;
  const [next, old] = await d.api.signals(d.token);
  assert.equal(next.status, "pending");
  assert.notEqual(next.id, old.id);
  // Unfollowing withdraws a buy that hasn't been answered.
  await d.api.unfollow(d.token, "steady-climber");
  assert.equal((await d.api.signals(d.token)).filter((s) => s.status === "pending").length, 0);
});

test("PAPER-008 the fast-forward: the trail follows the high and fires on the way down", async () => {
  const d = await bought("calm-rise");
  const path = replayPath(d.position.id);
  assert.equal(path.length, REPLAY_STEPS + 1);
  assert.equal(path[0], 0);
  assert.ok(Math.max(...path) > 20, "rises past the trail start");
  assert.ok(path[REPLAY_STEPS] < -10, "slides well under entry by the end");
  const trail = replayTrail(path, 15, 12);
  assert.ok(trail.every((v, i) => i === 0 || v === null || trail[i - 1] === null || v >= trail[i - 1]!), "only rises");

  const p = playOut(d, d.position.id);
  assert.equal(p.status, "closing");
  assert.equal(p.trail_armed, true);
  const exit = d.state().exits[p.id];
  assert.equal(exit.reason, "TRAIL");
  assert.ok(exit.price > Number(p.entry_price), "the trail kept a gain");
  assert.deepEqual(positionSchema.parse(p), p);
  // The exit arrives as a sell signal for the whole position.
  const [sell] = await d.api.signals(d.token);
  assert.deepEqual(signalSchema.parse(sell), sell);
  assert.equal(sell.side, "sell");
  assert.equal(sell.position_id, p.id);
  assert.equal(sell.notional_usd, null);
  assert.match(sell.reason, /^Trailing stop hit: 12% under the high$/);
});

test("PAPER-009 with no trail the stop-loss fires; exits moved out of reach end at the time limit", async () => {
  const stopped = await bought("trending-control");
  assert.equal(stopped.position.trail_trigger_pct, "0");
  const p = playOut(stopped, stopped.position.id);
  assert.equal(stopped.state().exits[p.id].reason, "STOP");
  assert.ok(Math.abs(Number(p.last_price) / Number(p.entry_price) - 0.9) < 1e-6);

  const held = await bought("calm-rise");
  const body = exitsBody({ stop: -50, arm: 100 }, { stop: -8, arm: 15 });
  assert.deepEqual(exitsRequestSchema.parse(body), body);
  const moved = await held.api.setExits(held.token, held.position.id, body);
  assert.ok(Math.abs(Number(moved.stop_price) / Number(moved.entry_price) - 0.5) < 1e-6);
  assert.equal(moved.trail_trigger_pct, "100.0");
  assert.equal(held.state().exitsSet, true);
  const timed = playOut(held, held.position.id);
  assert.equal(held.state().exits[timed.id].reason, "TIME");
  assert.equal(held.state().steps[timed.id], REPLAY_STEPS);
  // A position that isn't open keeps its exits.
  await assert.rejects(held.api.setExits(held.token, timed.id, body), (e: unknown) => e instanceof WalletApiError && e.status === 409);
});

test("PAPER-010 the sale closes the position, and its result adds up after fees and price impact", async () => {
  const d = await bought("calm-rise");
  playOut(d, d.position.id);
  const [sell] = await d.api.signals(d.token);
  const prepared = await d.api.prepare(d.token, sell.id);
  assert.deepEqual(preparedSignalSchema.parse(prepared), prepared);
  assert.equal(prepared.quote.out_mint, USDC_MINT);
  assert.ok(quoteReceive(sell, prepared).ok);
  const { position } = await d.api.submit(d.token, sell.id, prepared.request_id, signed(prepared.transaction));
  assert.deepEqual(positionSchema.parse(position), position);
  assert.equal(position!.status, "closed");
  assert.equal(position!.exit_reason, "TRAIL");
  assert.equal(position!.unrealized_pnl_usd, null);

  const result = paperResult(d.state(), position!);
  assert.ok(result);
  assert.equal(result.net, Number(position!.pnl_usd));
  assert.ok(Math.abs(result.before - result.fees - result.impact - result.net) < 0.011);
  // Fees: 0.2% of each fill plus Solana's network fee twice.
  const out = Number(prepared.quote.out_ui_amount);
  assert.ok(Math.abs(result.fees - (625 * FEE_RATE + out * FEE_RATE + 0.02)) < 0.011);
  assert.ok(result.impact > 0 && result.net > 0);
  // The strategy keeps running: its next buy comes a few seconds after the sale.
  assert.equal((await d.api.signals(d.token))[0].side, "sell");
  d.clock.now += AGAIN_MS;
  assert.equal((await d.api.signals(d.token))[0].side, "buy");
});

test("PAPER-011 each strategy's paper trade uses a different sample token that passed the screen", () => {
  const picked = books.map((b) => paperToken(b.id));
  assert.equal(new Set(picked.map((t) => t.mint)).size, books.length);
  assert.ok(picked.every((t) => t.passed));
});

test("PAPER-012 the paper wallet asks before it signs, signs paper swaps only, and a refusal reads as one", async () => {
  const wallet = createPaperWallet();
  assert.equal(wallet.name, "Paper wallet");
  assert.match(wallet.icon, /^data:image\/svg\+xml,/);
  const signTx = wallet.features["solana:signTransaction"] as {
    signTransaction: (input: { account: unknown; transaction: Uint8Array }) => Promise<{ signedTransaction: Uint8Array }[]>;
  };
  await assert.rejects(signTx.signTransaction({ account: null, transaction: new Uint8Array([1, 2]) }), /paper swaps only/);

  const swap = new TextEncoder().encode(JSON.stringify({ paper: true, send: "625.00 USDC", receive: "25,163.86 MOSS" }));
  const approved = signTx.signTransaction({ account: null, transaction: swap });
  assert.deepEqual(currentPaperRequest(), { kind: "swap", send: "625.00 USDC", receive: "25,163.86 MOSS" });
  answerPaperRequest(true);
  assert.deepEqual((await approved)[0].signedTransaction, swap);
  assert.equal(currentPaperRequest(), null);

  const declined = signTx.signTransaction({ account: null, transaction: swap });
  answerPaperRequest(false);
  const error = await declined.catch((e: unknown) => e);
  assert.equal(walletErrorText(error), "You declined the request in your wallet.");
});

test("PAPER-013 the paper wallet runs through the real screens, always labelled, and stays off the network", () => {
  const ctx = read("src/components/lab/wallet-context.tsx");
  assert.match(ctx, /const wallets = useMemo\(\(\) => \[paperWallet, \.\.\.found\.filter\(canTrade\)\]/);
  assert.match(ctx, /const api = paper \? paperApi : backend;/);

  const wallet = read("src/components/lab/Wallet.tsx");
  assert.match(wallet, /\{paper \? <span>Paper wallet<\/span> :/);
  assert.match(wallet, /<small>Paper money: try every step, nothing is sent<\/small>/);

  const trade = read("src/components/lab/Trade.tsx");
  assert.match(trade, /\{w\.paper && <PaperSetup onReview=\{setReview\} onExits=\{setExitsOf\} \/>\}/);
  assert.match(trade, /A paper swap: the quote and price are simulated and nothing is sent\./);
  assert.match(trade, /title=\{w\.paper \? "Filled on paper" : "Filled"\}/);
  assert.match(trade, /const editable = USER_STOPS_LIVE \|\| w\.paper;/);

  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(shell, /else if \(choice === "paper"\) setPromise\(true\);/);
  assert.match(shell, /<strong>Paper wallet\.<\/strong>/);
  assert.match(read("src/components/lab/Intro.tsx"), /onClick=\{\(\) => onDone\("paper"\)\}/);

  const paper = read("src/components/lab/Paper.tsx");
  assert.match(paper, /Everything works the way it will with your wallet\. <strong>The money is paper\.<\/strong>/);
  assert.match(paper, /const STEP_NAMES = \["Connect", "Sign in", "Follow", "First buy", "Exits", "The sale"\] as const;/);
  assert.match(paper, /That’s the whole loop/);
  assert.match(paper, /Connect my wallet/);
  assert.match(paper, /Start over/);

  // Nothing paper goes over the network, and the one-off practice signal it replaces is gone.
  for (const file of ["src/lib/lab/paper.ts", "src/lib/lab/paper-wallet.ts", "src/components/lab/Paper.tsx"])
    for (const call of ["fetch(", "XMLHttpRequest", "WebSocket"]) assert.ok(!read(file).includes(call), `${file}: ${call}`);
  assert.doesNotMatch(trade, /Practice/);
});

test("PAPER-014 during the setup each step shows once: the card leads, the wallet picker closes after connecting", () => {
  const trade = read("src/components/lab/Trade.tsx");
  // Step 1: no second "Connect wallet" panel beside the card.
  assert.match(trade, /\{!setup && \(\s*<Panel className="lt-trade-intro">/);
  // Step 2: no second "Sign in with your wallet" block under the card.
  assert.match(trade, /\{!\(w\.paper && setup\) && \(\s*<EmptyState\s+icon=\{SignInIcon\}/);
  // The card's own "Choose a wallet" opens the picker: starting the setup doesn't open it beside the card.
  const shell = read("src/components/lab/LabShell.tsx");
  const from = shell.indexOf("startPaper: () => {");
  assert.ok(from > 0);
  const start = shell.slice(from, shell.indexOf("\n    },", from));
  assert.match(start, /updateJourney\(startJourney\);/);
  assert.match(start, /router\.push\("\/trade"\);\s*$/);
  assert.doesNotMatch(start, /setWallet\(/);
  // The picker closes once the paper wallet connects during the setup, and
  // only then: opened later, or for a follow, it stays open. It leaves in the
  // render the wallet connects in, so it never shows the connected view on its way out.
  const wallet = read("src/components/lab/Wallet.tsx");
  assert.match(wallet, /const setup = !!usePaper\(\)\?\.setup;/);
  assert.match(wallet, /if \(open && w\.account && w\.paper && setup && !intent\) setLeaving\(true\);/);
  assert.match(wallet, /if \(leaving && !open\) setLeaving\(false\);/);
  assert.match(wallet, /open=\{open && !leaving\}/);
  // The paper row keeps its label: the wallet asks in the panel itself, so nothing shifts under it.
  assert.match(wallet, /w\.busy === "connecting" && wallet\.name !== PAPER_WALLET \? "Check your wallet…" : "Connect"/);
  assert.match(read("src/components/lab/lab.css"), /\.lt-wallet-go \{[^}]*white-space: nowrap;/);
});

test("PAPER-015 the paper wallet asks in the open panel, never in a second window on top of it", () => {
  const ui = read("src/components/lab/ui.tsx");
  // An open panel offers a layer over its own content; the newest open panel's is used.
  assert.match(ui, /export function useSheetSlot\(\): HTMLElement \| null \{/);
  assert.match(ui, /export function useSheetHold\(slot: HTMLElement \| null\) \{/);
  assert.match(ui, /<div className="lt-sheet-over" ref=\{setSlot\} \/>/);
  // While a request is in it, the panel's own content can't be used and the panel can't be closed from under it.
  assert.match(ui, /<div className="lt-sheet-body" inert=\{taken\}>/);
  assert.match(ui, /<header className="lt-sheet-head" inert=\{taken\}>/);
  assert.match(ui, /className="lt-sheet-backdrop" onClick=\{taken \? undefined : onClose\}/);
  assert.match(ui, /const close = useEffectEvent\(\(\) => \{\s*if \(!taken\) onClose\(\);\s*\}\);/);

  const paper = read("src/components/lab/Paper.tsx");
  // One surface: in the open panel when there is one, a popup of its own when there isn't.
  assert.match(paper, /const sheet = useSheetSlot\(\);/);
  assert.match(paper, /if \(request && shown\?\.request !== request\) setShown\(\{ request, home: sheet, approved: false \}\);/);
  assert.match(paper, /return home \? createPortal\(card, home\) : <div className="lt-paper-prompt-root">\{card\}<\/div>;/);
  assert.match(paper, /useSheetHold\(shown && !lost \? shown\.home : null\);/);
  // A panel that goes away under an open request is a "no", as closing a wallet's window is.
  assert.match(paper, /const lost = !!shown && !shown\.approved && shown\.home !== null && sheet !== shown\.home;/);
  assert.match(paper, /if \(lost\) answerPaperRequest\(false\);/);
  // After "yes" the answer shows for a moment, and can't be pressed twice.
  assert.match(paper, /setShown\(\{ \.\.\.shown, approved: true \}\);\s*answerPaperRequest\(true\);/);
  assert.match(paper, /<footer inert=\{approved\}>/);
  assert.match(paper, /go: "Connect", done: "Connected"/);
  assert.match(paper, /go: "Sign", done: "Signed"/);
  assert.match(paper, /go: "Approve", done: "Approved"/);

  const css = read("src/components/lab/lab.css");
  assert.match(css, /\.lt-sheet-over \{\s*position: absolute;\s*inset: 0;\s*z-index: 2;/);
  assert.match(css, /\.lt-sheet-over:empty \{\s*display: none;/);
  assert.match(css, /\.lt-paper-prompt\.in-sheet \{[^}]*border-radius: 0;\s*box-shadow: none;/);
  // A bottom sheet on a phone is as tall as its content: room is kept for the request.
  assert.match(css, /\.lt-sheet:has\(> \.lt-sheet-over:not\(:empty\)\) \{\s*min-height: min\(440px, 90dvh\);/);
});

test("PAPER-016 a panel is drawn above the dock, and keeps what it showed while it slides out", () => {
  const ui = read("src/components/lab/ui.tsx");
  // At the top of the document, wherever it is declared: one opened from inside a page sat under the dock.
  assert.match(ui, /return createPortal\(\s*<div className="lt-sheet-root"/);
  assert.match(ui, /<\/div>,\s*document\.body,\s*\);/);
  // Closing, its content is no longer re-rendered: it leaves as it was.
  assert.match(ui, /<Hold hold=\{!open\}>/);
  assert.match(ui, /\(_, next\) => next\.hold,/);
  // Focus comes back to where it was in the panel when a request leaves it.
  assert.match(ui, /if \(within\.current\?\.isConnected\) within\.current\.focus\(\);/);
});
