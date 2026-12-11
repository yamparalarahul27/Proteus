# Conventions — stack, layout, rules, TDD

Every prompt tells Codex to read this file first. The backend is a new, self-contained `backend/` folder inside Rahul's existing Next.js repo; nothing in his app changes until [B19](prompts/B19-frontend-integration.md). `backend/AGENTS.md` holds the backend rules and `backend/docs/WORKING-AGREEMENT.md` holds the live status (§6).

## §1 Stack (exact)
<a id="s1"></a>

| Concern | Choice |
|---|---|
| Runtime | Node.js 22.17+ (same as the root app), ESM (`"type": "module"`) |
| Language | TypeScript 5.x, `strict: true`, `noUncheckedIndexedAccess: true` |
| Packaging | `backend/` is its own npm package (own `package.json`, lockfile, tsconfig, tests). **No npm workspaces**: the root Next.js app, its lockfile, CI steps and Vercel build stay as they are. The shared contract lives in `backend/src/contract/` (plain TypeScript + zod, no Node-only imports). The Next.js app imports it through a path alias added in B19. |
| HTTP server | Fastify 5 + `@fastify/websocket` + `@fastify/cors` |
| Validation | `zod` **4** (same major as the root app, so the contract schemas work on both sides) |
| Database | PostgreSQL 16 via `pg`; plain SQL migrations in `backend/migrations/NNN_name.sql`, applied by our own runner |
| Decimal math | `decimal.js`. Never JS `number` for money, prices or token amounts. |
| Solana | `@solana/kit`, `@solana-program/memo` |
| Signature verify | `tweetnacl` + `bs58` |
| Logging | `pino` (JSON). Never log secrets, signed transactions or auth tokens. |
| Tests | `vitest`; `supertest`-style requests via `fastify.inject` |
| Frontend | Rahul's existing app: Next.js 16, React 19, Tailwind 4, Phosphor icons, `node --test`. Its rules are in the root `AGENTS.md`. The backend never changes it except in B19. |

Don't add other runtime dependencies without saying why in the final message.

## §2 Repo layout
<a id="s2"></a>

New paths are marked `+`. Everything else is Rahul's and is left alone.

```text
LongTail-Coingecko/
  AGENTS.md                      root rules: Rahul's Next.js blocks + Long-Tail Lab section (given, not generated)
  package.json, src/, tests/     Rahul's Next.js app (frontend + Proteus). Untouched until B19.
  .github/workflows/ci.yml       + gets a second job "backend" (B00)
+ backend/
+   AGENTS.md                    backend rules (already in the repo; see §6)
+   docs/                        this architecture folder, prompts/ and WORKING-AGREEMENT.md
+   CONFIG.md                    every env var + setting (kept in sync with backend/docs/04-Config.md)
+   package.json, package-lock.json, tsconfig.json, vitest.config.ts, eslint.config.mjs
+   docker-compose.yml           postgres for dev + test (host port 5434)
+   docker-compose.prod.yml      postgres + backend + caddy (B17)
+   .env.example                 every env var, empty values
+   scripts/gates.sh             runs all backend gates
+   migrations/                  001_init.sql, 003_proof_attempt_lifetime.sql, 004_auth.sql, 005_alert_execution.sql, 006_auto_execution.sql, 007_token_image.sql
+   src/
+     main.ts                    startup + shutdown
+     config/                    env.ts, settings.ts
+     db/                        pool.ts, migrate.ts, seed.ts, repos/*.ts
+     lib/                       money.ts, clock.ts, rate-limiter.ts, http.ts, errors.ts, ids.ts
+     data/
+       coingecko/               client.ts, schemas.ts
+       jupiter/                 client.ts, schemas.ts
+       solana/                  rpc.ts, memo.ts, signature.ts, constants.ts
+       discovery.ts, candles.ts, health.ts
+     screen/                    screen.ts, run.ts
+     regime/                    regime.ts, run.ts
+     books/                     helpers.ts, slots.ts, runner.ts, recipes/*.ts
+     risk/                      sizing.ts, limits.ts, checks.ts, brake.ts, paper-adapter.ts
+     execution/                 fill-math.ts, paper.ts, signals.ts, alert.ts, auto.ts, reconcile.ts
+     positions/                 manager.ts, stops.ts
+     journal/                   journal.ts, scorecard.ts, proof.ts, canonical.ts
+     auth/                      nonce.ts, verify.ts, session.ts
+     api/                       server.ts, routes/*.ts, ws.ts
+     contract/                  api.ts (every REST/WS type), schemas.ts (zod 4), fixtures/*.json — shared with the frontend (B11)
+     telegram/                  notifier.ts, messages.ts
+     scheduler/                 scheduler.ts, jobs.ts
+   test/
+     unit/  integration/  support/  fakes/  fixtures/
+   scripts/                     smoke-coingecko.ts, smoke-jupiter.ts, proof-now.ts, verify-proof.ts
```

Root config must ignore the new folders so Rahul's checks don't change: root `tsconfig.json` `exclude` gets `backend` and `eslint.config.mjs` ignores `backend/**`. Files under `backend/src/contract/` are still type-checked by the root app once B19 imports them (an explicit import is checked even when its folder is excluded).

## §3 Coding rules
<a id="s3"></a>

1. **No hard-coded trading numbers.** Every threshold, limit and interval comes from [04-Config](04-Config.md).
2. **Injected dependencies.** Each module takes its clients, clock and repos as arguments (`createX({ cg, jup, rpc, clock, db, settings })`). No module imports a client singleton.
3. **Time** comes from `clock.now()` only. Store `timestamptz` in UTC and send ISO strings.
4. **Money and amounts:** `Decimal` in code, `NUMERIC` in the database, strings in the API. Token amounts in raw integer units are `string` / `NUMERIC(40,0)`.
5. **External responses are parsed with zod.** A parse failure is a typed `ExternalDataError`. It marks that source unhealthy and is never ignored.
6. **Fail closed.** Missing or stale data blocks new entries. Exits keep running.
7. **Journal first.** Every decision (entry, reject, exit, expiry, brake, kill switch) writes a journal row in the same DB transaction as the state change.
8. **Idempotency.** A job that runs twice for the same slot does nothing the second time (unique keys in §2 of [02-Data-Models](02-Data-Models.md)).
9. Errors: throw typed errors from `lib/errors.ts` (`ConfigError`, `ExternalDataError`, `RiskRejectError`, `NotFoundError`, `AuthError`). The API maps them to [03-Contracts §2.4](03-Contracts.md#s2_4).
10. Files stay under about 300 lines; split by responsibility.

## §4 Core library contracts
<a id="s4"></a>

- `lib/money.ts`:
  - `d(x)` makes a Decimal.
  - `toRaw(ui, decimals)` and `fromRaw(raw, decimals)` convert between display amounts and raw units.
  - `fmtUsd(x)` gives a string with 2 decimal places.
  - `fmtPrice(x)` gives a string with up to 10 significant digits.
- `lib/clock.ts`: `Clock { now(): Date }`, `systemClock`, and `FakeClock` with `advance(ms)` and `set(date)`.
- `lib/rate-limiter.ts`: token bucket `createLimiter({ perMinute })` with `await limiter.take()`. Tests use a fake clock.
- `lib/http.ts`: `getJson(url, { headers, timeoutMs, retries })`.
  - It retries only on network errors, 429 and 5xx, with backoff 500 ms × 2^n.
  - It honors `Retry-After`.
  - It never retries a POST unless the caller passes `retryPost: true`.

## §5 TDD rules (mandatory)
<a id="s5"></a>

For every behavior in a prompt:

1. **RED**: write the test first, using the checklist ID from [07-TDD](07-TDD.md) in the test name: `it('RISK-004 rejects when impact > cap', …)`. Run it and see it fail for the right reason.
2. **GREEN**: write the least code that makes it pass.
3. **REFACTOR**: clean up with the tests still green.

Test rules:

- Unit tests: no database, no network, no real clock. Use `test/fakes/*`.
- Integration tests use `DATABASE_URL_TEST` (port 5434, database `ltl_test`). Each test file truncates its tables in `beforeEach`.
- Tests never call real CoinGecko, Jupiter, Solana or Telegram. The smoke scripts in `backend/scripts/` are the only real calls, and the owner runs them by hand.
- Fixtures in `test/fixtures/` follow the response shapes in [03-Contracts §4](03-Contracts.md#s4).
- Don't change an existing test's expectation unless the prompt says so. If you think one is wrong, say so in the final message.
- Bugs: write the failing test first, then fix.

## §6 backend/AGENTS.md and the working agreement
<a id="s6"></a>

- `backend/AGENTS.md` is already in the repo. It holds the backend rules: TDD, no secrets, no real APIs in tests, decimal money, journal in the same transaction, stay inside `backend/`, port 5434, and the gates. Codex reads the root `AGENTS.md` first, then this nested file. Edit the file itself; there is no copy here to keep in sync.
- `backend/docs/WORKING-AGREEMENT.md` is the living status: the current goal, its status, status by prompt, blockers, decisions and the session log. Every agent session reads it first and updates it last, as `backend/AGENTS.md` describes. People update it too.

## §7 Environments and gates
<a id="s7"></a>

- Dev DB: `postgres://ltl:ltl@127.0.0.1:5434/ltl`. Test DB: `postgres://ltl:ltl@127.0.0.1:5434/ltl_test`. Both come from `backend/docker-compose.yml`.
- `npm --prefix backend run gates` runs `backend/scripts/gates.sh`: `npm run lint && npm run typecheck && npm run test:unit && npm run test:integration && npm run build`. It must print a summary and exit non-zero on any failure or any skipped test.
- `DOCKER_IMAGE_TEST=1 npm --prefix backend run gates` also runs DEP-001 against a production image and a throwaway PostgreSQL 16 container.
- Production runs Postgres, the backend and Caddy for HTTPS on one VM. Use the [deployment runbook](../DEPLOY.md) for the laptop cutover and operations. The frontend reaches the backend through `NEXT_PUBLIC_LAB_API_URL` (B19).
- CI: B00 adds a `backend` job to `.github/workflows/ci.yml` with a Postgres 16 service on 5434 that runs the backend gates. Rahul's existing `checks` job is unchanged.

## §8 Git, branches and secrets
<a id="s8"></a>

- `backend/.gitignore` includes `.env`, `.env.*`, `!.env.example`, `!.env.prod.example`, `node_modules`, `dist`, `coverage`, `.reports` and `*.keypair.json`. The root `.gitignore` already ignores Rahul's env files.
- Branches: one short branch per milestone off an up-to-date `main`, merged by PR when CI is green. See `backend/docs/README.md` "Git workflow".
- Before the repo goes public, `gitleaks detect` (or `npx secretlint`) must report nothing ([B18](prompts/B18-final-handoff.md)).
- The owner commits after each prompt passes its gates: `git add -A && git commit -m "B05 discovery"`.
