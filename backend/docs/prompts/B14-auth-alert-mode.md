# B14 — Wallet sign-in and alert mode

**When:** Day 2 · **Owner:** backend · **Depends on:** B13 · **Checklist:** AUTH-001…004, SIG-001, ALERT-001…007

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md §2.2 and §3, backend/docs/05-Lifecycle.md §3, backend/docs/02-Data-Models.md §2 and §3 (signal states).

Goal: a user signs in with their wallet, subscribes to a book, gets buy and sell signals, and signs real Jupiter swaps from the dashboard.

Build:
1. backend/migrations/004_auth.sql exactly from backend/docs/02 §2. Migration 003 already exists.
2. backend/src/auth/: nonce.ts (create: random 16 bytes hex, message exactly per backend/docs/03 §2.2, 5 min expiry; consume once), verify.ts (tweetnacl detached verify, bs58 decode), session.ts (token = 32 random bytes base64url, store sha256 only, 24 h expiry), and a Fastify preHandler requireWallet.
3. backend/src/execution/signals.ts: state machine guard assertTransition(from, to) per backend/docs/02 §3; createBuySignals(book, candidate, ctx) for every subscribed wallet passing checks 1–6 with live limits scoped to that wallet; createSellSignal(position); no duplicate live signal per (wallet, book, token, side).
4. backend/src/execution/alert.ts: prepare(signalId, wallet) and submit(signalId, wallet, { request_id, signed_transaction }) exactly per backend/docs/05 §3.2 (store tx_signature before execute; 403 if feePayerOf ≠ wallet; on Success open or close the alert position with fill math from B10; on ExecuteTimeoutError or ANY other execute error (network, HTTP, schema mismatch, unknown status) return 202 and leave it submitted, because the swap may have landed; reconcile decides from the on-chain signature).
5. backend/src/execution/reconcile.ts: per backend/docs/05 §3.3 using quote_in_raw / quote_out_raw saved at prepare.
6. Routes for every endpoint in backend/docs/03 §2.2; WS wallet channel now delivers signal.* and that wallet's alert position.* events.
7. Wire: the book runner's alert hook (B08) calls createBuySignals when live_mode='alert'; the position manager's alertHook (B10) calls createSellSignal for closing alert positions without a live sell signal; the scheduler runs signal-expiry and reconcile per backend/docs/05 §1.3.

TDD, in order: SIG-001, AUTH-002 (unit), AUTH-001, AUTH-003, AUTH-004, ALERT-001…007 (integration with FakeJupiter/FakeRpc; build signed test transactions with a generated keypair).

Out of scope: auto mode.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Set one book to alert: `curl -X POST localhost:8080/api/admin/books/calm-rise -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"live_mode":"alert"}'`. (If the admin route isn't there yet, use SQL: `UPDATE books SET live_mode='alert' WHERE id='calm-rise'`.)
- Wallet sign-in and signing UI aren't in Rahul's dashboard yet (its README lists them as out of scope). Until that UI exists, alert mode is covered by the integration tests; see B19 for the frontend side.
- Commit `B14`.
