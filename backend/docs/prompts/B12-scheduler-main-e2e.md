# B12 — Scheduler, main, end-to-end test, first real paper run

**When:** Day 1, last · **Owner:** backend · **Depends on:** B11 · **Checklist:** SCHED-001…004, MAIN-001, E2E-001

After this prompt **the backend is ready**: it runs paper books on live data.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/05-Lifecycle.md §1 (all) and §2, backend/docs/00-Overview.md §3.

Goal: one process that starts, schedules every job, survives errors, and shuts down cleanly; plus a full-day end-to-end test.

Build:
1. backend/src/scheduler/scheduler.ts: createScheduler({ clock, jobs, journal, log }) with interval jobs and slot jobs; runDue(now) exported for tests; per-job no-overlap guard; errors journal JOB_FAILED and never throw out — except errors a job already journaled itself (discovery journals its own CoinGecko failures since B05): mark those errors (e.g. a `journaled: true` property) and don't write a second JOB_FAILED; start()/stop() with a 20 s drain.
2. backend/src/scheduler/jobs.ts: registers discovery→screen (screen runs only after a successful discovery), regime, books (slots from settings, missed-slot rule from backend/docs/05 §1.3), positions, and placeholders for signal-expiry, reconcile and proof (no-ops until B13–B14). Books wait until at least one screen run and one regime snapshot exist.
3. backend/src/main.ts: startup and shutdown exactly as backend/docs/05 §1.1–1.2, wiring every module with real clients and broadcast from api/ws.ts. Log "ready" with the mode flags.
4. backend/test/integration/e2e.test.ts (E2E-001): FakeCoinGecko, FakeJupiter, FakeRpc, FakeClock and the test DB. Script a day: discovery finds 12 safe tokens (revoked authorities, enough liquidity and age, 20 day candles), regime RISK_ON, the 04:05 slot runs, Calm Rise opens at least one paper position, the fake price drops below its stop, the position manager closes it with PnL < 0. Assert the journal kinds in order and GET /api/books shows trades=1 for calm-rise.

TDD, in order: SCHED-001…004 (unit, FakeClock), MAIN-001, E2E-001 (integration).

Out of scope: proof, alert, auto, Telegram.

Done when: IDs pass and gates are green. Then tell me the exact commands to run it for real. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check (real run)
1. `backend/.env` has `DATABASE_URL=postgres://ltl:ltl@127.0.0.1:5434/ltl`, `COINGECKO_API_KEY`, `SOLANA_RPC_URL`, and optionally `JUPITER_API_KEY`.
2. For a quick demo, set the book interval to 1 hour: `psql … -c "UPDATE settings SET value='1' WHERE key='book_interval_hours'"`.
3. `npm run dev --prefix backend`, then after about 5 minutes: `curl localhost:8080/api/screener | head`, `curl localhost:8080/api/regime`, `curl localhost:8080/api/health`.
4. After the next slot, `curl 'localhost:8080/api/positions?status=open'`.
5. Commit `B12`. **The backend is ready.** Leave it running, or deploy early with B17.
