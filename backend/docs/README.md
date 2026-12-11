# Long-Tail Lab — backend build kit

This folder (`backend/docs/`) is the backend spec, one Codex prompt per build step, and the live status in [WORKING-AGREEMENT.md](WORKING-AGREEMENT.md). Every agent reads the working agreement first and updates it last. Rahul's dashboard on `feat/long-tail-paper-dashboard` (PR 27) is the frontend. The backend goes into a new `backend/` folder, and B19 connects the two.

## Folder map

| Path | What it is |
|---|---|
| `00-Overview.md` | Repo context, diagram, components (each linked to its spec and prompt), life of a trade, modes, hackathon rules |
| `01-Conventions.md` | Stack, repo layout, coding rules, TDD rules, `backend/AGENTS.md` text, gates, CI, git |
| `02-Data-Models.md` | Exact SQL, state machines, journal kinds |
| `03-Contracts.md` | Shared TypeScript types, REST, WebSocket, and the external APIs (CoinGecko, Jupiter, RPC, Telegram) |
| `04-Config.md` | Every env var and setting, with defaults |
| `05-Lifecycle.md` | Startup, scheduler, every job step by step, alert and auto flows |
| `06-Strategies-and-Risk.md` | Screen, regime, three recipes, sizing, risk checks, exits, scorecard, proof hash (same rules Rahul's dashboard describes) |
| `07-TDD.md` | Test checklist: every ID a prompt must make pass |
| [08-Stop-Loss-Scorecard.md](08-Stop-Loss-Scorecard.md) | B20 backend and frontend handoff, deployed-data inventory, scoring method and sample responses |
| `prompts/B00…B19` | One Codex session each, in the order below |
| `WORKING-AGREEMENT.md` | Current goal, what's done, what's next, blockers, session log. Updated by every agent at the end of every session. |

## Git workflow

**Recommendation: short milestone branches off `main`, each merged by PR when CI is green.** Don't commit straight to `main`, and don't keep one big `backend` branch until the end.

- Committing straight to `main` skips CI and review. Two people pushing to the same branch also step on each other.
- One long backend branch merged at the end means a huge PR to review on the last day. The dashboard also can't use real data until then, and any surprise lands when there's no time left.
- Small merges keep `main` always working. Rahul sees progress every day, and his branches pick up your work with a `git pull`.

Your backend lives in `backend/` and `backend/docs/`, so it almost never conflicts with Rahul's frontend files. Only B00 (four small root config edits) and B19 (his dashboard) touch shared files.

### Step 0: get PR 27 into main

Ask Rahul to merge PR 27 (`feat/long-tail-paper-dashboard`) into `main` once its CI is green. If he isn't ready, start anyway: B00–B18 don't need his dashboard code. Only B19 needs PR 27 merged first.

I couldn't open GitHub from here, so confirm that PR 27 is that branch.

### Milestones

| Branch | Prompts | Merge when |
|---|---|---|
| `feat/backend-foundation` | B00–B04 | Today: backend package, CI job, DB, clients |
| `feat/backend-engine` | B05–B12 | Tomorrow: **backend ready**, paper trading runs |
| `feat/backend-deploy` | B17 | Right after the engine, so paper trades pile up on a server |
| `feat/backend-live` | B13–B16 | Proof, alert mode, auto mode, Telegram |
| `feat/lab-live-data` | B19 | After PR 27 is merged; Rahul reviews |
| `feat/lab-handoff` | B18 | 14 Dec |

### Each milestone

```bash
git switch main && git pull
git switch -c feat/backend-engine
# run the prompts; after each one passes its checks:
git add -A && git commit -m "B05 discovery"
git push -u origin feat/backend-engine
# open a PR into main; merge when CI is green (Rahul reviews if he's around)
```

If you want to start the next milestone before the last PR is merged, branch from your previous branch instead of `main`. When the earlier PR merges, GitHub retargets the next one automatically if you merge with a merge commit. Use merge commits rather than squash, so each prompt's commit stays visible.

## One-time setup

1. Install Node 22.17+, Docker Desktop and Codex CLI. Have your CoinGecko key, a Solana RPC URL (Helius or QuickNode) and, ideally, a Jupiter API key ready.
2. In the repo: `git switch main && git pull && git switch -c feat/backend-foundation`.
3. Commit the kit first: `git add AGENTS.md backend && git commit -m "Add Long-Tail Lab backend docs and agent rules"`.
4. Create `backend/.env` only when a prompt asks for it. It's ignored by Git.

## How to run a prompt

1. Copy the text inside the prompt's `text` block.
2. Paste it into a **fresh** Codex session at the repo root.
3. Do the "You check" steps under the block.
4. Commit when the gates are green.
5. If a gate fails, say this in the same session: "Gate X fails with the output below. Fix it with TDD (failing test first) and rerun the gates."

## Run order

| # | Prompt | Target | Result |
|---|---|---|---|
| 1 | [B00 Backend package](prompts/B00-repo-setup.md) | 9–10 Dec | `backend/`, CI job, gates |
| 2 | [B01 Config, DB, journal](prompts/B01-config-db-journal.md) | 10 Dec | Migrated, seeded DB |
| 3 | [B02 Core libs](prompts/B02-core-libs.md) | 10 Dec | Money, clock, limiter, HTTP |
| 4 | [B03 CoinGecko client](prompts/B03-coingecko-client.md) | 10 Dec | Client + smoke test |
| 5 | [B04 Jupiter + RPC clients](prompts/B04-jupiter-rpc-clients.md) | 10 Dec | Clients + smoke test |
| 6 | [B05 Discovery](prompts/B05-discovery.md) | 10 Dec | Tokens and pools stored |
| 7 | [B06 Screen](prompts/B06-screen.md) | 10 Dec | Pass/fail with reasons |
| 8 | [B07 Regime + candles](prompts/B07-regime-candles.md) | 10 Dec | RISK_ON/OFF |
| 9 | [B08 Books](prompts/B08-books.md) | 10 Dec | Three recipes, slot runner |
| 10 | [B09 Risk](prompts/B09-risk.md) | 10 Dec | Sizing + 8 checks |
| 11 | [B10 Paper + positions](prompts/B10-paper-execution-positions.md) | 10 Dec | Paper trades open and close |
| 12 | [B11 Scorecard, API, WS, contract](prompts/B11-scorecard-api-ws.md) | 10 Dec | Real API + shared types |
| 13 | [B12 Scheduler, main, E2E](prompts/B12-scheduler-main-e2e.md) | 10 Dec | **Backend ready** |
| 14 | [B17 Deploy](prompts/B17-deploy.md) | 11 Dec | Public API |
| 15 | [B19 Wire the dashboard](prompts/B19-frontend-integration.md) | 11 Dec | Dashboard shows live data |
| 16 | [B13 Daily proof](prompts/B13-daily-proof.md) | 11 Dec | Memo on Solana |
| 17 | [B14 Auth + alert mode](prompts/B14-auth-alert-mode.md) | 12 Dec | Backend for user-signed swaps |
| 18 | [B15 Auto mode + kill switch](prompts/B15-auto-mode.md) | 12 Dec | Burner trades, admin |
| 19 | [B16 Telegram](prompts/B16-telegram.md) | 12 Dec | Channel alerts |
| 20 | [B18 Final handoff](prompts/B18-final-handoff.md) | 14 Dec | Secret scan, README, video |

For Rahul: wallet sign-in and the signing UI are not in his dashboard yet. If he has time after B14, the endpoints are in `03-Contracts.md` §2.2 and the flow is in `05-Lifecycle.md` §3. Without that UI, the demo shows paper trading, the proofs and (locally) auto mode.

Submit on Superteam Earn by **15 Dec, evening IST**. The hard close is 23:59 UTC.
