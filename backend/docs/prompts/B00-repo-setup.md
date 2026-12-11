# B00 — Backend package inside Rahul's repo

**When:** Day 1, first · **Owner:** backend · **Depends on:** nothing · **Branch:** `feat/backend-foundation` (see [../README.md](../README.md) "Git workflow") · **Checklist:** SETUP-001

Before you start, Docker Desktop must be running.

## Prompt (paste into Codex)

```text
You are adding a backend to an existing Next.js 16 repo. Read AGENTS.md (root) and backend/AGENTS.md fully, then backend/docs/WORKING-AGREEMENT.md, then backend/docs/01-Conventions.md fully, and backend/docs/00-Overview.md §1–§2.

The root app (package.json, src/, tests/, next.config.ts, its lockfile) belongs to Rahul. Do not change it except for the four root edits listed in step 8.

Goal: a self-contained backend/ npm package where `npm --prefix backend run gates` passes, while the root checks still pass unchanged.

Build exactly:
1. backend/package.json: "type": "module", engines node >=22.17. Scripts: lint (eslint flat config + typescript-eslint, recommended), typecheck (tsc --noEmit), test:unit, test:integration, build (tsc to backend/dist), gates (bash scripts/gates.sh), db:up (docker compose -f docker-compose.yml up -d --wait), db:down. Runtime deps from backend/docs/01-Conventions.md §1: fastify, @fastify/websocket, @fastify/cors, zod@^4, pg, decimal.js, pino, @solana/kit, @solana-program/memo, tweetnacl, bs58, ulid. Dev deps: vitest, tsx, typescript, @types/pg, @types/node, eslint, typescript-eslint. Its own package-lock.json.
2. backend/tsconfig.json: strict, noUncheckedIndexedAccess, target ES2022, module NodeNext, rootDir src, outDir dist. Tests compile through vitest, not tsc build.
3. backend/vitest.config.ts with two projects: unit (test/unit/**) and integration (test/integration/**, fileParallelism false). Integration must FAIL, not skip, if DATABASE_URL_TEST is unreachable. Both write JSON reports to backend/.reports/.
4. Folder skeleton exactly as the backend/ part of backend/docs/01-Conventions.md §2, with index.ts placeholders where a folder would otherwise be empty.
5. backend/docker-compose.yml: postgres:16, host port 5434 → 5432, user/password ltl/ltl, database ltl, plus an init SQL creating database ltl_test. Healthcheck. Named volume.
6. backend/scripts/gates.sh: set -euo pipefail; runs lint, typecheck, test:unit, test:integration, build, then node scripts/check-no-skips.mjs (exits 1 if any report has skipped or todo tests). Prints one summary line per step.
7. backend/.gitignore (.env, .env.*, !.env.example, node_modules, dist, coverage, .reports, *.keypair.json). backend/.env.example with every variable from backend/docs/04-Config.md §1: empty secrets, non-secret defaults filled. backend/CONFIG.md: a copy of backend/docs/04-Config.md. backend/AGENTS.md and backend/docs/ already exist: do not overwrite them.
8. Root edits, and only these:
   a. tsconfig.json: add "backend" to "exclude".
   b. eslint.config.mjs: add "backend/**" to globalIgnores.
   c. .github/workflows/ci.yml: add a second job "backend" (ubuntu-latest, Node 22, postgres:16 service on 5434 with user/password ltl/ltl and database ltl_test, env DATABASE_URL_TEST=postgres://ltl:ltl@127.0.0.1:5434/ltl_test). Steps: checkout, setup-node with cache-dependency-path backend/package-lock.json, npm ci --prefix backend, npm --prefix backend run gates. Leave the existing "checks" job unchanged.
   d. Do not touch AGENTS.md at the root; the owner has already updated it.

TDD: SETUP-001 first. backend/test/unit/setup.test.ts runs scripts/check-no-skips.mjs against a fixture report with one skipped test (expects exit 1) and against a clean fixture (expects 0). Make it pass.

Out of scope: any business logic; any change under src/ or tests/.

Done when:
- npm ci --prefix backend && npm --prefix backend run db:up && npm --prefix backend run gates all succeed with 0 skipped tests.
- At the root, npm run lint && npm run typecheck && npm test && npm run build still pass.
Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Backend gates and root checks are both green, and `docker ps` shows Postgres on 5434.
- `git status` shows no `.env` files.
- Commit: `git add -A && git commit -m "B00 backend package"`.
