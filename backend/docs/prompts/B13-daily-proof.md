# B13 — Daily proof on Solana

**When:** Day 2 (11 Dec) · **Owner:** backend · **Depends on:** B12 · **Checklist:** PROOF-001…006

Create a fresh wallet for proofs only, fund it with about 0.02 SOL, and put its secret (a JSON array) in `.env` as `PROOF_WALLET_SECRET`. Never reuse a personal wallet.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/06-Strategies-and-Risk.md §6.2, backend/docs/05-Lifecycle.md §2.7, backend/docs/02-Data-Models.md §1 (daily_proofs), backend/docs/03-Contracts.md §1 (Proof) and §2.1 (proofs routes).

Goal: every UTC day's journal is hashed and the hash is posted as a Solana Memo, verifiable by anyone through the API.

Build:
1. backend/src/journal/canonical.ts: canonical(row) — recursive key sort, no whitespace, `at` as ISO with milliseconds; seq as a number.
2. backend/src/journal/proof.ts: hashDay(rows) → { sha256, rowCount, firstSeq, lastSeq }; memoText(day, hash) exactly per backend/docs/06 §6.2; createProofJob({ db, rpc, clock, env, journal, broadcast, notify }).run(): backend/docs/05 §2.7 including the hourly retry of missing, failed, or pending proofs from the last three completed UTC days, starting at the first journal day or later.
3. Replace the proof placeholder in scheduler/jobs.ts: daily at proof_time_utc plus an hourly retry.
4. Proof explorer_url in the API = https://solscan.io/tx/{sig} when posted.
5. backend/scripts/verify-proof.ts (npm script verify:proof -- <day> [baseUrl] [rpcUrl]): recomputes the journal hash, checks the API proof, and reads the confirmed transaction through public Solana RPC. Prints MATCH when all three agree, MISMATCH when they differ, or NOT POSTED when no signature exists. Judges can run it without project credentials.
6. backend/scripts/proof-now.ts (npm script proof:now -- [day]): runs the proof job once for a completed UTC day (default: yesterday) against the configured DB and RPC. For the owner's manual check only.

TDD, in order: PROOF-001, PROOF-002 (hard-code the expected hex for a 3-row fixture computed once by hand with node:crypto in the test file comment), PROOF-003 (unit), PROOF-004, PROOF-005 (integration with FakeRpc), and PROOF-006 (unit with recorded transaction fixtures and fake requests).

Out of scope: anything else.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- With the server running, run the proof for yesterday by hand with `npm run proof:now --prefix backend`. Open the Solscan link and run `npm run verify:proof --prefix backend -- <yesterday-UTC>`.
- The verifier defaults to the API at `http://localhost:8080` and Solana RPC at `https://api.mainnet-beta.solana.com`. Use `npm --prefix backend run verify:proof -- <day> <baseUrl> <rpcUrl>` to provide both endpoints.
- Commit `B13`.
