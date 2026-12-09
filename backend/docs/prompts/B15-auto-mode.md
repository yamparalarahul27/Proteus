# B15 — Auto mode, admin API and kill switch

**When:** Day 2 · **Owner:** backend · **Depends on:** B14 · **Checklist:** AUTO-001…004, KILL-001…002

Auto mode is for self-hosting and the demo video only. **Never set `AUTO_MODE_ENABLED=true` on the public server.**

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/05-Lifecycle.md §4, backend/docs/03-Contracts.md §2.3, backend/docs/04-Config.md (AUTO_*, ADMIN_TOKEN, kill_switch, auto_min_sol_lamports).

Goal: the bot trades a burner wallet by itself with the same checks and stops, and the operator has a kill switch.

Build:
1. backend/src/execution/auto.ts: enabled(env) (flag AND key); burnerSigner from AUTO_WALLET_SECRET; enterAuto(...) and exitAuto(position) per backend/docs/05 §4.1–4.2: balance check (INSUFFICIENT_BALANCE), quote with taker = burner, sign locally with @solana/kit, persist a submitted signal row (wallet = burner address) before execute, then the same success, failure and reconcile handling as alert mode (reuse alert.ts helpers; don't duplicate).
2. Wire: the book runner's auto hook when live_mode='auto' and enabled; the position manager's autoHook for closing auto positions (no new sell while one is submitted).
3. backend/src/api/routes/admin.ts: Bearer ADMIN_TOKEN (constant-time compare); POST /api/admin/kill-switch and POST /api/admin/books/:id per backend/docs/03 §2.3. Kill switch on: set the setting, journal KILL_SWITCH, mark open auto positions closing with exit_reason KILL.
4. Log once at startup whether auto mode is enabled; never log the key.

TDD, in order: AUTO-001 (unit), AUTO-002, AUTO-003, AUTO-004, KILL-001, KILL-002 (integration with fakes and a generated test keypair).

Out of scope: Telegram.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check (optional, for the demo video)
- Locally only: make a burner wallet, fund it with about $15 USDC and 0.02 SOL, set `AUTO_MODE_ENABLED=true`, `AUTO_WALLET_SECRET=[…]`, and `live_mode='auto'` on one book. Record one real buy and sell. Then turn it off.
- Commit `B15`.
