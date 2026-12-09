# B06 — Screen

**When:** Day 1 · **Owner:** backend · **Depends on:** B05 · **Checklist:** SCR-001…005

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §1, backend/docs/05-Lifecycle.md §2.2, backend/docs/02-Data-Models.md §1 (screen_runs, screen_results).

Goal: the safety screen as a pure function plus the job that stores a run.

Build:
1. backend/src/screen/screen.ts: screenToken({ token, mainPool|null, cgPrice: Decimal|null, now, settings }) → { passed, reasons: ReasonCode[] }. Exactly the 10 checks and order in backend/docs/06 §1. Export the ReasonCode union.
2. backend/src/screen/run.ts: createScreenJob({ db, cg, clock, getSettings, journal }).run(): backend/docs/05 §2.2 steps 1–4. One batched tokenPrices call set for all tracked tokens. Insert all results and the journal row in one transaction.
3. backend/src/db/repos/screen.ts: latestRun(), passedTokens(runId) (joined with main pool), resultsForRun(runId).

TDD, in order: SCR-001 (one test per reason code), SCR-002, SCR-003, SCR-004 (unit), SCR-005 (integration).

Out of scope: regime.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B06`.
