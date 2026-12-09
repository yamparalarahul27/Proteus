# B07 — Regime and candle cache

**When:** Day 1 · **Owner:** backend · **Depends on:** B06 · **Checklist:** REG-001…004, CAN-001…002

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §2, backend/docs/05-Lifecycle.md §2.3 and §2.4 step 2, backend/docs/02-Data-Models.md §1 (regime_snapshots, candles).

Goal: the market regime and a candle cache the books will use.

Build:
1. backend/src/regime/regime.ts: computeRegime({ solPrices, passed: { priceChange24hPct|null }[], settings }) → snapshot fields (pure).
2. backend/src/regime/run.ts: createRegimeJob({ db, cg, clock, getSettings, journal, broadcast }).run(): backend/docs/05 §2.3. broadcast is an injected function (B11 wires it to WebSocket); here, test it with a spy.
3. backend/src/data/candles.ts: getDayCandles({ db, cg, clock }, poolAddress, limit=30): read from candles; if there is no stored candle for yesterday (UTC), fetch poolOhlcv(pool,'day',limit), drop the candle whose day is today (UTC, partial), upsert, return oldest first.
4. backend/src/db/repos/regime.ts: insertSnapshot, latestSnapshot, history(days).

TDD, in order: REG-001, REG-002 (unit), REG-003, REG-004, CAN-001, CAN-002 (integration).

Out of scope: recipes.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B07`.
