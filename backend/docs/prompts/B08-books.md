# B08 — Recipes and book runner (without fills)

**When:** Day 1 · **Owner:** backend · **Depends on:** B07 · **Checklist:** BOOK-001…008

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §3, backend/docs/05-Lifecycle.md §1.3 (book slots) and §2.4, backend/docs/02-Data-Models.md §1 (books, book_runs).

Goal: the three recipes as pure functions and a book runner that produces ordered candidates per slot. Entries are added in B09/B10, so the runner takes an injected `tryEnter(candidate, ctx)` function that returns 'entered' | { reject: code }.

Build:
1. backend/src/books/helpers.ts: avgDailyRangePct, changePct, avgVolume exactly as backend/docs/06 §3.
2. backend/src/books/recipes/calm-rise.ts, steady-climber.ts, trending-control.ts: each exports { id, description (exact text from backend/docs/06 §3), run(input): Candidate[] } following backend/docs/06 §3.1–3.3 step by step.
3. backend/src/books/slots.ts: currentSlot(now, intervalHours, offsetMin) and nextSlot(...) in UTC.
4. backend/src/books/runner.ts: createBookRunner({ db, cg, clock, getSettings, journal, tryEnter }).runSlot(slot): for each enabled book in id order, follow backend/docs/05 §2.4 steps 1–5 (step 4 calls tryEnter for paper; alert/auto targets are added later, leave a clearly named hook). Stop early on reject codes NO_SLOT or LOSS_BRAKE. Write book_runs counts and BOOK_RUN.

TDD, in order: BOOK-001…005 (unit, hand-built candle arrays), BOOK-008 (unit), BOOK-006, BOOK-007 (integration with a stub tryEnter).

Out of scope: risk checks and fills.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B08`.
