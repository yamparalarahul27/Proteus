# B02 — Core libraries and test fakes

**When:** Day 1 · **Owner:** backend · **Depends on:** B01 · **Checklist:** LIB-001…006

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/01-Conventions.md §3–§5.

Goal: money maths, clock, rate limiter, HTTP wrapper and the fake clock that every later prompt uses.

Build (backend/src/lib/):
1. money.ts: d(x), toRaw(ui: Decimal|string, decimals): string (round down), fromRaw(raw: string, decimals): Decimal, fmtUsd(x): string (2 dp, round half up), fmtPrice(x): string (≤10 significant digits, never exponent notation). Configure decimal.js precision 40.
2. clock.ts: interface Clock { now(): Date }, systemClock. test/fakes/fake-clock.ts: FakeClock with set(date) and advance(ms).
3. rate-limiter.ts: createLimiter({ perMinute } | { perSecond }, clock, sleep) → { take(): Promise<void> }. Token bucket; injected sleep so tests don't wait.
4. http.ts: getJson(url, opts) and postJson(url, body, opts) using global fetch with AbortController timeout (default 10 s). Retries only network errors, 429 and 5xx, up to opts.retries (default 2), backoff 500 ms × 2^n, honors Retry-After seconds. postJson never retries unless retryPost: true. Non-2xx after retries throws HttpError { status, body (first 500 chars) }. Inject fetch and sleep for tests.
5. ulid helper: newId(prefix) → `${prefix}_${ulid()}`.

TDD, in order: LIB-001, LIB-002, LIB-006, LIB-003, LIB-004, LIB-005. Unit tests only, no network (inject a fake fetch).

Out of scope: API clients.

Done when: IDs pass and `npm --prefix backend run gates` is green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B02`.
