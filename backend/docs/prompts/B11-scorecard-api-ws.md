# B11 — Scorecard, real REST API and WebSocket

**When:** Day 1 · **Owner:** backend · **Depends on:** B10 · **Checklist:** SCORE-001…002, API-001…005, WS-001…002

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md (§1, §2.1, §2.4, §3), backend/docs/06-Strategies-and-Risk.md §6.1, backend/docs/05-Lifecycle.md §5.

Goal: the real public read API and live WebSocket, backed by the database, returning exactly the shapes in backend/src/contract/api.ts.

Build:
1. backend/src/journal/scorecard.ts: pure computeScorecard(positions) and equityCurve(closed) per backend/docs/06 §6.1.
2. backend/src/api/server.ts: buildServer({ deps, env }) with Fastify, @fastify/cors (WEB_ORIGIN only), and an error handler mapping typed errors to backend/docs/03 §2.4 (no stack traces). Routes in api/routes/: health, regime, books (BookSummary/BookDetail with scorecard, next_run_at from books/slots.ts), positions, tokens, screener, journal, proofs (list and /:day/rows via journal.rowsForDay). Validate query params with zod. Serialize Decimals with lib/money formatters.
3. backend/src/api/ws.ts: /ws per backend/docs/03 §3 (public channel now; the wallet channel accepts subscribe and delivers nothing until B14). Export broadcast(event: WsEvent). Replace the broadcast stubs from B07–B10 with it.
4. backend/src/contract/api.ts: exactly the types in backend/docs/03-Contracts.md §1; backend/src/contract/schemas.ts: a zod 4 schema for each (the root app uses zod 4, so the backend pins the same major). Rahul's frontend imports the same files in B19, so keep them free of Node-only imports.
5. backend/src/contract/fixtures/*.json: one realistic sample per response type, each passing its schema (used by API-001 and by B19's tests).

TDD, in order: SCORE-001, SCORE-002 (unit), API-001 (validate every response with the backend/src/contract schemas), API-002…005, WS-001, WS-002 (integration via fastify.inject and a ws client, test DB seeded with positions).

Out of scope: auth, signals, scheduler.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B11`.
