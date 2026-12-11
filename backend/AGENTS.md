# backend/AGENTS.md — Long-Tail Lab backend

These rules apply to everything under `backend/`. Read the root `AGENTS.md` first, then this file. The stack is Node 22 + TypeScript, Fastify, PostgreSQL, vitest and zod 4.

## Where things are

- `backend/docs/`: the architecture spec. It is the source of truth.
  - `00-Overview.md`: what we build
  - `01-Conventions.md`: stack, layout, coding and TDD rules
  - `02`–`06`: data models, API contract, config, lifecycle, strategy and risk rules
  - `07-TDD.md`: the test checklist IDs
- `backend/docs/prompts/B00…B19`: the numbered build steps. Each prompt names the docs sections to read.
- `backend/docs/WORKING-AGREEMENT.md`: the current goal, what's done, what's next. **Read it at the start of every session, and update it at the end** (see below).
- `backend/docs/README.md`: run order and git workflow for humans.
- `backend/src/contract/`: API types and zod schemas shared with Rahul's frontend. Change it only together with `backend/docs/03-Contracts.md`, and flag the change in the working agreement.

If code and `backend/docs` disagree, follow the docs and say so. If a doc is wrong, fix the doc in the same change and note it in the working agreement.

## Start of every session

1. Read `backend/docs/WORKING-AGREEMENT.md`: the current goal, its status, open blockers and the next steps.
2. Read `backend/docs/01-Conventions.md`, then only the doc sections your prompt or task names.
3. If your task differs from the working agreement's "Next steps", say so before you start.

## Hard rules

1. **TDD.** Write the test first (RED), then the code (GREEN), then refactor. Test names start with the checklist ID from `backend/docs/07-TDD.md`, e.g. `it('RISK-004 rejects when impact > cap', …)`.
2. **No secrets.** Never read, print or commit `.env` files or any secret. Never put a key in code, fixtures, logs, the working agreement, or `backend/src/contract/` (the frontend imports it).
3. **No real APIs in tests.** Use `test/fakes`. Only the smoke scripts call real APIs, and only the owner runs them.
4. **No hard-coded trading numbers.** Add a setting in config and in `backend/CONFIG.md`.
5. **Money, prices and amounts use decimal.js**, never `number`.
6. **Journal in the same transaction.** Every state change that matters writes a journal row in the same transaction.
7. **Stay inside `backend/`.** Touch root files only when the prompt names them (B00 and B19). Never edit `src/`, `tests/` or Rahul's config otherwise.
8. **No commits, pushes or PRs.** The owner commits.
9. **Postgres runs on host port 5434** for this backend. Never use 5432 or 5433.
10. Never call an external API (CoinGecko, Jupiter, RPC, Telegram) while a database transaction is open: fetch first, then write in one short transaction.

## Gates (run at the end of every session that changed code)

```bash
npm --prefix backend run gates   # lint + typecheck + unit + integration (0 skipped) + build
```

If you touched root files or `backend/src/contract/`, also run at the root: `npm run lint && npm run typecheck && npm test && npm run build`.

Before B00 has created the backend package, there are no gates to run; say so.

## End of every session: update the working agreement

Before your final message, edit `backend/docs/WORKING-AGREEMENT.md`. This is how the next agent (or person) knows where things stand, so do it even when the session failed or stopped early.

1. **Status table:** set the prompt's status to `done`, `in progress`, or `blocked`. Fill in the date (YYYY-MM-DD, IST) and the test IDs passing.
2. **If the goal is finished:** mark it done under "Current goal", write one line in "Completed goals", and set the next goal from the run order in `backend/docs/README.md`.
3. **If the goal isn't finished:** under "Current goal", record what's finished, what's left (as a checklist), and the exact next step to resume from. Name files and test IDs, not vague summaries.
4. **Session log:** add one entry at the top. Include the date, the agent (Codex, Claude, or a person), the prompt or task, what changed (files), tests (IDs, pass counts), gate results, and any doc changes.
5. **Blockers and decisions:** add anything the owner must do (set an env var, run a smoke script, ask Rahul) and any decision you made that the docs didn't cover.
6. **Keep it short.** Keep the newest 10 session-log entries and fold older ones into one line each under "Older sessions". Never paste secrets, keys, tokens or full logs.

## Final message

- Files changed
- Tests added (IDs) with pass counts
- Gate results
- Anything blocked
- Any new env var the owner must set
- A confirmation that `WORKING-AGREEMENT.md` was updated
