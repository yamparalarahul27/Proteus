# B19 — Wire Rahul's dashboard to the live backend

**When:** after B12 runs locally (and ideally after B17 is deployed) · **Owner:** backend, **with Rahul reviewing** (this is the only prompt that edits his app) · **Branch:** `feat/lab-live-data` · **Checklist:** INT-001…006

Agree with Rahul before you run this. He may prefer to run it himself or to adjust his components after it.

## Prompt

```text
Read AGENTS.md (root, including the Next.js rules block: read the relevant guide in node_modules/next/dist/docs/ before writing Next.js code), backend/AGENTS.md, backend/docs/03-Contracts.md §1–§3, backend/docs/07-TDD.md §17. Then read src/lib/lab/mock-data.ts and src/components/lab/PaperDashboard.tsx fully before changing anything.

Goal: the Long-Tail Lab pages show live backend data with no visual change, while still working on fixtures when no backend URL is set.

Rules:
- Keep the existing frontend types (Book, Position, ScreenToken, BookId) and every formatter and helper in mock-data.ts. Rahul's components keep their props; only their data source changes.
- No new UI libraries. Follow the root AGENTS.md and the existing styles.
- Client code reads only NEXT_PUBLIC_LAB_API_URL and NEXT_PUBLIC_LAB_WS_URL.

Build:
1. tsconfig.json (root): add the path alias "@lab-contract/*": ["./backend/src/contract/*"]. Confirm the root typecheck and build resolve zod for those files from the root node_modules.
2. src/lib/lab/api.ts: fetch functions for /api/books, /api/books/:id, /api/positions (open and closed), /api/screener and /api/regime. Validate each response with the @lab-contract schemas, then map to the existing frontend types:
   - Book: id and recipe from the API; name, number, kind, description, entry and exit copy stay from the existing fixture books (they are product copy); risk, pot, maxSlots and dailyBrake from BookDetail.risk; stopPct and holdDays from params.
   - Position: entry=entry_price, mark=last_price (or exit_price when closed), cost=entry_cost_usd, fees from fills, high=high_price, impact from the buy fill, exitReason per INT-002.
   - ScreenToken: reasons per INT-003; age from pool_age_days; mintRevoked/freezeRevoked from TokenDetail when present, else derived from the reason codes.
   - Regime: SOL price, 3-day average and breadth for the regime panel.
   Convert decimal strings to numbers only at this boundary.
3. src/lib/lab/source.ts: useLabData() (client hook) returning { status: 'sample'|'loading'|'live'|'error', books, positions, tokens, regime, asOf }. With NEXT_PUBLIC_LAB_API_URL unset → fixtures with status 'sample'. Set → live data, refreshed every 30 s and on WebSocket position.* and regime.changed events (reconnect with backoff 1, 2, 4 … 30 s). A failed request → status 'error', never fixtures silently.
4. PaperDashboard.tsx: replace direct fixture imports with useLabData(). Scorecard, equity and drawdown helpers take the arrays as arguments instead of reading module-level fixtures (keep their maths and signatures otherwise). Show a small status line: "Sample data" | "Live · updated hh:mm UTC" | "Backend unreachable". In live mode, replace the footer note "Preview uses local fixtures; CoinGecko is not queried." with "Market data from CoinGecko, quotes from Jupiter." Keep "Data by CoinGecko API".
5. .env.example (root): add NEXT_PUBLIC_LAB_API_URL= and NEXT_PUBLIC_LAB_WS_URL= with a comment.
6. Tests under tests/ using the repo's existing node --test runner: INT-001…INT-005, using fixtures from backend/src/contract/fixtures.

Out of scope: wallet sign-in and the signing UI (Rahul builds these later against backend/docs/03-Contracts.md §2.2), Proteus pages.

Done when: INT-001…005 pass, and INT-006 holds (npm run lint, npm run typecheck, npm test, npm run build at the root). The backend gates are still green. Final message: files changed in Rahul's app, listed separately so he can review them.
```

## You check
- `NEXT_PUBLIC_LAB_API_URL=http://127.0.0.1:8080 npm run dev`: pages show live books and screener, with the status line "Live".
- With the variable unset, the pages show "Sample data" and look exactly like PR 27.
- Open the PR and ask Rahul to review.
