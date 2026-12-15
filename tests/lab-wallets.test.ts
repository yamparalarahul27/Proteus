import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Position as ApiPosition, PositionDetail } from "@lab-contract/api";
import { createLabApi, mapPosition } from "../src/lib/lab/api";
import { loadLiveData, sampleData } from "../src/lib/lab/source";
import { drawdown, netPnl, scorecard } from "../src/lib/lab/mock-data";
import { GITHUB_URL, LIVE_WALLET, forView, repoFile, solscanAccount, solscanTx } from "../src/lib/lab/wallets";
import { JOURNEY } from "../src/lib/lab/journey";
import { beginCopy, INTRO_STEPS } from "../src/lib/lab/intro";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const fixture = <T>(name: string): T =>
  JSON.parse(read(`backend/src/contract/fixtures/${name}.json`)) as T;

const BUY = "foPSBLLGazR1fhLFg9L9Q4aqmSq1A5javWQ5UnLH9eRpZnWYsgxA4LAFZNqeG4rVeoKznEzDRhFpyzhhMEVPqgi";
const SELL = "5RsBzJcYeHMnuXRSs6XSRxSLF4htUxJ3kx7MrqhFq8oHDMGxjfQTDb6ZBVnqojqj4Bsmr3iTYpbDQdnJYnaCydvg";

/** The closed live TWO trade, shaped like pos_01M9WGKBZEA2GNPF1PT2YM38DY. */
function liveTrade(): PositionDetail {
  const paper = fixture<PositionDetail>("position-detail");
  return {
    ...paper,
    id: "pos_01M9WGKBZEA2GNPF1PT2YM38DY",
    book_id: "calm-rise",
    mode: "auto",
    wallet: LIVE_WALLET,
    status: "closed",
    closed_at: "2026-12-15T09:46:30.141Z",
    exit_reason: "KILL",
    exit_price: paper.last_price,
    fills: [
      { ...paper.fills[0], side: "buy", tx_signature: BUY },
      { ...paper.fills[0], side: "sell", tx_signature: SELL, at: "2026-12-15T09:46:30.141Z" },
    ],
  };
}

test("WALLETS-001 the bot's live wallet, Solscan and the GitHub repo are each one link", () => {
  assert.equal(LIVE_WALLET, "5LSKBasm5h9p6GiHpQJDM9CPBEbYkwDSVcGkqFSBoFCs");
  assert.equal(solscanTx(BUY), `https://solscan.io/tx/${BUY}`);
  assert.equal(solscanAccount(LIVE_WALLET), `https://solscan.io/account/${LIVE_WALLET}`);
  assert.equal(GITHUB_URL, "https://github.com/yamparalarahul27/Proteus");
  assert.equal(repoFile("backend/src/books/recipes/calm-rise.ts"), `${GITHUB_URL}/blob/main/backend/src/books/recipes/calm-rise.ts`);
  assert.equal(repoFile("backend/docs", "tree"), `${GITHUB_URL}/tree/main/backend/docs`);
});

test("WALLETS-002 live trades load beside paper ones, with their wallet and both swap signatures", async () => {
  const paperPage = fixture<Page<ApiPosition>>("positions");
  const paperDetail = fixture<PositionDetail>("position-detail");
  const live = liveTrade();
  // The list row: the detail without its fills and events.
  const liveRow = Object.fromEntries(
    Object.entries(live).filter(([key]) => key !== "fills" && key !== "events"),
  ) as unknown as ApiPosition;
  const calls: string[] = [];
  const routes: Record<string, unknown> = {
    "/api/books": fixture("books"),
    "/api/books/calm-rise": fixture("book-detail"),
    [`/api/positions/${paperDetail.id}`]: paperDetail,
    [`/api/positions/${live.id}`]: live,
    "/api/screener": fixture("screener"),
    "/api/regime": fixture("regime"),
    "/api/health": fixture("health"),
  };
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    const body =
      url.pathname === "/api/positions"
        ? url.searchParams.get("mode") === "auto"
          ? { items: [liveRow], total: 1, limit: 200, offset: 0 }
          : paperPage
        : routes[url.pathname];
    return body === undefined
      ? Response.json({ error: { code: "NOT_FOUND", message: "no" } }, { status: 404 })
      : Response.json(body);
  }) as typeof fetch;
  const data = await loadLiveData(createLabApi("http://backend.test/", fetchImpl));
  assert.ok(calls.includes("/api/positions?status=all&mode=auto&limit=200&offset=0"));
  assert.equal(data.positions.length, 1);
  assert.equal(data.positions[0].mode, "paper");
  assert.equal(data.livePositions.length, 1);
  const two = data.livePositions[0];
  assert.equal(two.mode, "live");
  assert.equal(two.wallet, LIVE_WALLET);
  assert.equal(two.buyTx, BUY);
  assert.equal(two.sellTx, SELL);
  assert.equal(two.exitReason, "Kill switch");
  // A backend that ignores the mode filter can't put a paper trade in the live wallet.
  const leaky = mapPosition({ ...liveRow, mode: "paper", wallet: null }, live.fills);
  assert.equal(leaky?.mode, "paper");
  assert.deepEqual(sampleData().livePositions, [], "sample data has no live wallet");
});

test("WALLETS-003 the Live view counts only live trades, against the capital they put in", () => {
  const data = sampleData();
  const [first, second] = data.positions;
  const live = { ...data, livePositions: [{ ...first, mode: "live" as const }, { ...second, mode: "live" as const }] };
  const paper = forView(live, "paper");
  assert.equal(paper.view, "paper");
  assert.equal(paper.positions, data.positions);
  assert.equal(paper.books, data.books);
  const view = forView(live, "live");
  assert.equal(view.view, "live");
  assert.deepEqual(view.positions.map((p) => p.id), [first.id, second.id]);
  const s = scorecard(undefined, view.positions, view.books);
  assert.equal(s.net, netPnl(first) + netPnl(second));
  assert.equal(s.pot, first.cost + second.cost, "the pot is the capital traded live");
  // A strategy with no live trades has nothing in, and no drawdown to divide by zero.
  const idle = view.books.find((b) => b.id !== first.bookId && b.id !== second.bookId);
  if (idle) {
    assert.equal(idle.pot, 0);
    assert.equal(drawdown(idle.id, view.positions, view.books), 0);
  }
});

test("WALLETS-004 the header switches Paper and Live for the whole app, with GitHub beside it", () => {
  const shell = read("src/components/lab/LabShell.tsx");
  const wallets = read("src/components/lab/Wallets.tsx");
  assert.match(shell, /const \[storedView, setView\] = useStored\("lab:view"\);/);
  assert.match(shell, /const view: WalletView = storedView === "live" \? "live" : "paper";/);
  assert.match(shell, /<LabDataContext\.Provider value=\{shown\}>/);
  assert.match(shell, /const shown = useMemo\(\(\) => forView\(data, view\), \[data, view\]\);/);
  assert.match(shell, /<WalletSwitch view=\{view\} onChange=\{setView\} \/>/);
  assert.match(shell, /<GithubLink \/>/);
  assert.doesNotMatch(shell, /<WalletButton /, "no Connect wallet: that comes later");
  assert.match(wallets, /data-tour="wallet"/);
  assert.match(wallets, /aria-pressed=\{view === v\}/);
  assert.match(wallets, /href=\{solscanAccount\(LIVE_WALLET\)\}/);
  assert.match(wallets, /href=\{GITHUB_URL\}\s+target="_blank"\s+rel="noreferrer"/);
  // The banner speaks for the wallet in view.
  assert.match(shell, /const banner = data\.status === "sample" \? "sample" : view;/);
  assert.match(shell, /Strategies trade on paper; one also trades live from the bot’s wallet\. Every live trade links to Solscan\./);
  assert.match(shell, /<strong>Live wallet\.<\/strong>/);
  assert.doesNotMatch(shell, /Real swaps happen only when you approve/);
});

test("WALLETS-005 Positions: every row says Paper or Live, and a live trade links its swaps and wallet on Solscan", () => {
  const positions = read("src/components/lab/Positions.tsx");
  assert.match(positions, /<ModeTag mode=\{p\.mode\} \/>/);
  assert.match(positions, /<a className="lt-text-link" href=\{solscanTx\(p\.buyTx\)\} target="_blank" rel="noreferrer">\s*Buy tx <ArrowUpRightIcon/);
  assert.match(positions, /<a className="lt-text-link" href=\{solscanTx\(p\.sellTx\)\} target="_blank" rel="noreferrer">\s*Sell tx <ArrowUpRightIcon/);
  assert.match(positions, /href=\{solscanAccount\(p\.wallet\)\}/);
  assert.match(positions, /"Live swap on Solana"/);
  assert.match(positions, /"Paper fill priced from a live Jupiter quote\. No transaction was sent\."/);
  // The cards say which wallet they count.
  assert.match(positions, /const scope = view === "live" \? "live" : "paper";/);
});

test("WALLETS-006 Trade is coming soon: what you can do now, next and later", () => {
  const route = read("src/app/(lab)/trade/page.tsx");
  const soon = read("src/components/lab/TradeSoon.tsx");
  const shell = read("src/components/lab/LabShell.tsx");
  const strategies = read("src/components/lab/Strategies.tsx");
  assert.match(route, /return <TradeSoon \/>;/);
  for (const stage of ["Now", "Next", "Later"]) assert.match(soon, new RegExp(`stage: "${stage}"`));
  assert.match(soon, /Sign in with your wallet/);
  assert.match(soon, /hands-off/);
  assert.match(shell, /\{ href: "\/trade", label: "Trade", icon: SwapIcon, soon: true \}/);
  // Follow waits for the wallet too: it says so and leads to the Trade page.
  assert.doesNotMatch(strategies, /<FollowButton /);
  assert.match(strategies, /<FollowSoon \/>/);
});

test("WALLETS-007 Run your own: clone, set your keys from the template, start it, and the strategy files", () => {
  const route = read("src/app/(lab)/run/page.tsx");
  const run = read("src/components/lab/RunYourOwn.tsx");
  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(route, /return <RunYourOwn \/>;/);
  assert.match(shell, /\{ href: "\/run", label: "Run your own", icon: CodeIcon \}/);
  assert.match(run, /`git clone \$\{GITHUB_URL\}\.git\\ncd Proteus`/);
  for (const cmd of ["npm run db:up", "npm run gates", "npm start", "npm run dev"]) assert.ok(run.includes(cmd), cmd);
  // The keys in words, with the template that names them: no server key name in client code (INT-005).
  assert.match(run, /href=\{repoFile\("backend\/\.env\.example"\)\}/);
  for (const name of ["CoinGecko API key", "Jupiter API key", "Solana RPC address"]) assert.ok(run.includes(name), name);
  for (const id of ["calm-rise", "steady-climber", "trending-control"]) assert.ok(run.includes(`backend/src/books/recipes/${id}.ts`), id);
  assert.match(run, /repoFile\("backend\/src\/config\/settings\.ts"\)/);
  assert.doesNotMatch(run, /API_KEY|SECRET|TOKEN/);
});

test("WALLETS-008 the intro, guide and tour tell the new story: paper, live and open source", () => {
  const begin = INTRO_STEPS.at(-1)!;
  assert.equal(begin.title, "Open source: run your own");
  const live = beginCopy("live");
  assert.equal(live.explore, "Explore the Lab");
  assert.equal(live.github, "GitHub");
  assert.match(live.text, /paper and from a live wallet/);
  assert.deepEqual(live.points, ["Paper and live, side by side", "Open source"]);
  assert.match(beginCopy("sample").text, /sample data/);
  const guide = read("src/components/lab/Guide.tsx");
  assert.match(guide, /title: "Run your own bot",[^}]*href: "\/run",/);
  assert.doesNotMatch(guide, /Trade with your wallet/);
  const wallet = JOURNEY.find((s) => s.id === "wallet")!;
  assert.match(wallet.hint, /Live wallet/);
  assert.doesNotMatch(wallet.hint, /Connect your own wallet/);
  const intro = read("src/components/lab/Intro.tsx");
  assert.doesNotMatch(intro, /onDone\("wallet"\)/);
  assert.match(intro, /href=\{GITHUB_URL\}/);
});

test("WALLETS-009 Overview and Strategies say which wallet they count, and link each strategy's config", () => {
  const overview = read("src/components/lab/Overview.tsx");
  const strategies = read("src/components/lab/Strategies.tsx");
  assert.match(overview, /\$\{view === "live" \? "live wallet" : "paper"\}/);
  assert.match(overview, /capital traded live/);
  assert.match(strategies, /href=\{repoFile\(`backend\/src\/books\/recipes\/\$\{book\.id\}\.ts`\)\}/);
  assert.match(strategies, /book\.liveMode === "auto" \? "Trades live" : "Paper only"/);
});
