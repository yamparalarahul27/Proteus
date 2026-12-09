# B10 — Paper fills and position manager

**When:** Day 1 · **Owner:** backend · **Depends on:** B09 · **Checklist:** PAPER-001…003, POS-001…007

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §4.3 and §5, backend/docs/05-Lifecycle.md §2.5 and §2.6, backend/docs/02-Data-Models.md §1 (positions, fills) and §3 (position states).

Goal: paper positions open on a passing risk check, are managed every tick, and close with real-cost PnL.

Build:
1. backend/src/execution/fill-math.ts: buyFill({ notional, outAmountRaw, decimals, txFeeUsd }) and sellFill({ outAmountRaw, qtyRaw, decimals, entryCostUsd, txFeeUsd }) exactly per backend/docs/06 §4.3.
2. backend/src/db/repos/positions.ts: insertPosition, insertFill, openAndClosing(), setClosing(id, reason, price), closePosition(id, fields), updateMarks(id, fields), openCost(bookId, mode, wallet), openCount(...), holding(...).
3. backend/src/execution/paper.ts: enterPaper(ctx, { book, candidate, notional, quote, token }) → inserts position (stop/trail params from candidate, closes_by = now + max_hold_hours), fill, ENTRY_FILLED in one transaction; then calls injected broadcast('position.opened') and notify. Replace the NOT_IMPLEMENTED line in risk/paper-adapter.ts so a passing check enters.
4. backend/src/positions/stops.ts: pure evaluate({ position, price, now, killSwitch }) → { high, trailArmed, trailPrice, exit: ExitReason|null, armedNow: boolean } per backend/docs/06 §5.
5. backend/src/positions/manager.ts: createPositionManager({ db, cg, jup, clock, getSettings, journal, broadcast, notify, alertHook, autoHook }).tick(): backend/docs/05 §2.6. Paper closing sells via jup.quote(token → USDC, qtyRaw). alertHook and autoHook are no-ops until B14/B15.

TDD, in order: PAPER-001, POS-001, POS-002, POS-003 (unit), PAPER-002, PAPER-003, POS-004, POS-005, POS-006, POS-007 (integration with fakes).

Out of scope: alert and auto execution.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B10`.
