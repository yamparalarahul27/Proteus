# B09 — Risk: sizing and entry checks

**When:** Day 1 · **Owner:** backend · **Depends on:** B08 · **Checklist:** RISK-001…008

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §4, backend/docs/04-Config.md §2.4, backend/docs/05-Lifecycle.md §5.

Goal: one function that decides whether an entry may happen and returns the size and quote, or a reject code.

Build:
1. backend/src/risk/sizing.ts: size({ riskUsd, stopPct, minNotional, potUsd, openCostUsd, live: boolean }) → { notional } | { reject: 'TOO_SMALL'|'POT_FULL' } (backend/docs/06 §4.1).
2. backend/src/risk/limits.ts: limitsFor(mode: 'paper'|'alert'|'auto', settings) → { riskUsd, maxOpen, potUsd, dailyLossLimitUsd } (alert and auto use live_* settings).
3. backend/src/risk/brake.ts: realizedToday(db, { bookId, mode, wallet|null, now }) and brakeTripped(...).
4. backend/src/risk/checks.ts: checkEntry({ db, jup, clock, settings, health, journal }, { book, candidate, mode, wallet|null, tokenDecimals }) → { ok: true, notional, quote } | { ok: false, code, detail }. Runs the 8 checks in the exact order of backend/docs/06 §4.2. Quote = jup.quote(USDC → token, toRaw(notional, 6)). Every reject journals RISK_REJECT; the first LOSS_BRAKE in a UTC day also journals LOSS_BRAKE_TRIPPED.
5. Wire it into the runner as tryEnter for paper in a small adapter (risk/paper-adapter.ts) that returns the reject or passes { notional, quote } on. The fill itself comes in B10; for now the adapter returns { reject: 'NOT_IMPLEMENTED' } after a passing check, and B10 replaces that line.

TDD, in order: RISK-001, RISK-002, RISK-003, RISK-004, RISK-005, RISK-007 (unit with fakes), RISK-006, RISK-008 (integration).

Out of scope: writing positions.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B09`.
