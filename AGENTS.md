<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- Everything below is maintained by the team. The two blocks above are written by `next dev`: leave them exactly as they are. -->

# Long-Tail Lab: rules for every agent in this repo

## What lives where
- `src/`, `tests/`, root `package.json`: Rahul's Next.js app (Long-Tail Lab dashboard in `src/components/lab` and `src/lib/lab`, plus the earlier Proteus workspace). Frontend owner: Rahul.
- `backend/`: the Long-Tail Lab backend (Node + Fastify + Postgres). Its rules are in `backend/AGENTS.md`: read it before touching anything there. Owner: the backend developer.
- `backend/src/contract/`: API types and zod schemas shared by both sides. Change it only together with `backend/docs/03-Contracts.md`, and tell the other owner.
- `backend/docs/`: the backend architecture spec, the numbered build prompts (`backend/docs/prompts/`), and `backend/docs/WORKING-AGREEMENT.md`, the live status (current goal, done, next, blockers). When code and `backend/docs` disagree, follow the docs and say so.

## Rules for everyone
1. Stay in your area. A frontend task doesn't edit `backend/`; a backend task doesn't edit `src/` or `tests/` unless the prompt says so (only B00 and B19 do).
2. Never read, print or commit `.env*` files, keys, wallet secrets or tokens. Client code may read only `NEXT_PUBLIC_*` variables. CoinGecko and Jupiter keys stay on the server.
3. Show "Data by CoinGecko API" on every screen that displays CoinGecko data.
4. Test first. Backend: vitest with checklist IDs from `backend/docs/07-TDD.md`. Frontend: the existing `node --test` suite in `tests/`.
5. Working agreement: any session that works on `backend/` reads `backend/docs/WORKING-AGREEMENT.md` first and updates it before finishing. Record the goal's status, what's finished, what's left and the next step.
6. Don't commit, push or open PRs unless asked. Work goes in through short branches and PRs into `main` (see `backend/docs/README.md`, "Git workflow").

## Checks before you finish
- Root app: `npm run lint && npm run typecheck && npm test && npm run build`
- Backend (when `backend/` or `backend/src/contract/` changed): `npm --prefix backend run gates`

## Final message
Files changed (grouped by owner area), tests added, check results, anything blocked, and (for backend work) confirmation that the working agreement was updated.
