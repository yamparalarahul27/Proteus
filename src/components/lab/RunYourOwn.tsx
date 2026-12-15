"use client";

import { GITHUB_URL, repoFile } from "@/lib/lab/wallets";
import { CopyButton, Page, Panel } from "./ui";
import { GithubLink } from "./Wallets";
import { ArrowUpRightIcon, BookOpenIcon, CodeIcon, ShieldWarningIcon, StrategyIcon, TerminalIcon } from "./icons";

type Step = { title: string; text: string; code: string; label: string };

/** README "Run locally", step by step. No key is named or shown here: they live in backend/.env. */
const STEPS: Step[] = [
  {
    title: "Clone the repository",
    text: "You need Node.js 22.17 or later, npm and Docker Compose.",
    code: `git clone ${GITHUB_URL}.git\ncd Proteus`,
    label: "clone commands",
  },
  {
    title: "Set up the backend",
    text: "Install it and copy the template. Then put your own keys in backend/.env: the template names each one.",
    code: "cd backend\nnpm ci\ncp .env.example .env",
    label: "backend setup commands",
  },
  {
    title: "Start it",
    text: "Postgres runs in Docker. The gates run lint, types, tests and the build. Startup migrates the database and seeds the three strategies.",
    code: "npm run db:up\nnpm run gates\nnpm start",
    label: "start commands",
  },
  {
    title: "Open the Lab",
    text: "From the repository root, point the frontend at your backend in .env.local, then run it and open localhost:3001.",
    code: "npm ci\necho 'NEXT_PUBLIC_LAB_API_URL=http://localhost:8080' >> .env.local\necho 'NEXT_PUBLIC_LAB_WS_URL=ws://localhost:8080/ws' >> .env.local\nnpm run dev",
    label: "frontend commands",
  },
];

/** What goes in backend/.env, in words; the template has the exact names. */
const KEYS: { name: string; what: string; when: "Needed" | "Optional" | "Live only" }[] = [
  { name: "CoinGecko API key", what: "Trending tokens, prices and pools", when: "Needed" },
  { name: "Jupiter API key", what: "Swap quotes, so fills carry real costs", when: "Needed" },
  { name: "Solana RPC address", what: "Token safety checks and proofs", when: "Needed" },
  { name: "Database address", what: "Postgres: the local Docker container by default", when: "Optional" },
  { name: "Telegram bot", what: "Trade alerts in a Telegram chat", when: "Optional" },
  { name: "Proof wallet", what: "Posts each day’s proof hash on Solana", when: "Live only" },
  { name: "Trading wallet", what: "The wallet that trades live, once you switch auto mode on", when: "Live only" },
];

/** Each strategy's rules, as code. */
const RECIPES = [
  { name: "Calm Rise", path: "backend/src/books/recipes/calm-rise.ts" },
  { name: "Steady Climber", path: "backend/src/books/recipes/steady-climber.ts" },
  { name: "Trending Control", path: "backend/src/books/recipes/trending-control.ts" },
];

/** The defaults in settings.ts: paper limits, and the live wallet's smaller ones. */
const LIMITS: { label: string; paper: string; live: string }[] = [
  { label: "Risk per trade", paper: "$50", live: "$2" },
  { label: "Open per strategy", paper: "10", live: "5" },
  { label: "Capital", paper: "$5,000", live: "$100" },
  { label: "Daily loss limit", paper: "$150", live: "$6" },
];

const DOCS = [
  { label: "README", href: repoFile("README.md") },
  { label: "Deploying", href: repoFile("backend/DEPLOY.md") },
  { label: "Backend docs", href: repoFile("backend/docs", "tree") },
];

/** How to run your own Proteus: the open-source bot, its config, and how to stay safe. */
export function RunYourOwn() {
  return (
    <Page
      title="Run your own bot"
      sub="Proteus is open source. Clone it, set your own keys and limits, and run every strategy on paper first."
      actions={<GithubLink label="View on GitHub" />}
    >
      <div className="lt-grid detail">
        <Panel title="Set it up" icon={TerminalIcon}>
          <ol className="lt-run-steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="lt-run-index lt-num" aria-hidden>
                  {i + 1}
                </span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                  <div className="lt-run-code">
                    <pre>
                      <code>{step.code}</code>
                    </pre>
                    <CopyButton value={step.code} label={step.label} />
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <div className="lt-run-side">
          <Panel
            title="Your keys"
            icon={CodeIcon}
            hint="They go in backend/.env, which stays on your machine and is never committed."
            action={
              <a className="lt-text-link" href={repoFile("backend/.env.example")} target="_blank" rel="noreferrer">
                .env.example <ArrowUpRightIcon size={13} aria-hidden />
              </a>
            }
          >
            <ul className="lt-run-keys">
              {KEYS.map((k) => (
                <li key={k.name}>
                  <strong>{k.name}</strong>
                  <span>{k.what}</span>
                  <small className={k.when === "Needed" ? "needed" : k.when === "Live only" ? "live" : ""}>{k.when}</small>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Strategy config" icon={StrategyIcon}>
            <ul className="lt-run-files">
              {RECIPES.map((r) => (
                <li key={r.path}>
                  <a className="lt-text-link" href={repoFile(r.path)} target="_blank" rel="noreferrer">
                    {r.name} <ArrowUpRightIcon size={13} aria-hidden />
                  </a>
                  <code>{r.path.split("/").pop()}</code>
                </li>
              ))}
            </ul>
            <table className="lt-table lt-run-limits">
              <thead>
                <tr>
                  <th scope="col">
                    <a className="lt-text-link" href={repoFile("backend/src/config/settings.ts")} target="_blank" rel="noreferrer">
                      settings.ts <ArrowUpRightIcon size={13} aria-hidden />
                    </a>
                  </th>
                  <th scope="col">Paper</th>
                  <th scope="col">Live</th>
                </tr>
              </thead>
              <tbody>
                {LIMITS.map((l) => (
                  <tr key={l.label}>
                    <th scope="row">{l.label}</th>
                    <td className="lt-num">{l.paper}</td>
                    <td className="lt-num">{l.live}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          <Panel title="Before you trade live" icon={ShieldWarningIcon} className="lt-run-caution">
            <ul>
              <li>Run on paper first. Live mode stays off until you turn it on.</li>
              <li>Live trades real money from a wallet you fund. Keep its capital small.</li>
              <li>The daily loss limit and the kill switch stop every strategy at once.</li>
              <li>Never commit a wallet secret or an API key. They live only in backend/.env.</li>
            </ul>
          </Panel>

          <Panel title="Read more" icon={BookOpenIcon}>
            <div className="lt-run-docs">
              {DOCS.map((d) => (
                <a key={d.label} className="lt-text-link" href={d.href} target="_blank" rel="noreferrer">
                  {d.label} <ArrowUpRightIcon size={13} aria-hidden />
                </a>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
