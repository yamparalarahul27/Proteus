# B18 — Final hardening and judge handoff

**When:** Day 5 (14 Dec) · **Owner:** backend + frontend together · **Depends on:** everything · **Checklist:** DEP-002, HAND-001

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/00-Overview.md (all), backend/docs/07-TDD.md.

Goal: the repo is safe to make public and a judge understands and verifies the project in five minutes.

Do:
1. Run every checklist ID in backend/docs/07-TDD.md and list any ID without a test. Write the missing tests (TDD) or explain clearly why an ID is not covered.
2. Secret scan: run `npx gitleaks detect --no-banner` (or secretlint if gitleaks is unavailable) over the working tree and the git history. Report the findings. If any real secret is found, stop and tell me; do not try to rewrite history yourself.
3. DEP-002: add backend/scripts/check-bundle.mjs (npm --prefix backend run check:bundle), which runs the root `npm run build` and fails if `.next/static` contains COINGECKO_API_KEY, JUPITER_API_KEY, SECRET or RPC_URL text or any value from backend/.env. Run it once and report. Don't add it to the backend gates (it needs the root build).
4. Root README.md belongs to Rahul. Add a "Long-Tail Lab" section at the very top (above his existing Lab and Proteus sections; keep all of his text) for judges:
   - what it is, in 2 sentences
   - the live demo link and API link (placeholders I will fill in)
   - a 3-step "try it" (open the dashboard, compare books, open the screener); add wallet steps only if Rahul's signing UI is merged
   - how the three books work, with a link to backend/docs/06
   - why long-only (one paragraph from backend/docs/00 §7 terms)
   - how to verify a daily proof (`npm --prefix backend run verify:proof -- <day> <api>`) with a Solscan example link placeholder
   - how to run locally (frontend alone on sample data in 3 commands; full stack in 6)
   - architecture diagram (copy the mermaid from backend/docs/00 §1)
   - "Data by CoinGecko API" attribution and the tech list
   - honest limits: paper track record length, alert-mode stops need a signature, auto mode is self-host only
5. Make sure backend/CONFIG.md matches backend/docs/04-Config.md exactly.
6. Run `npm --prefix backend run gates` and paste the summary.

Final message: missing IDs (if any), secret scan result, gate summary, README sections written.
```

## You check
- Fill in the links in README. Record the demo video (2–3 min): screener → book scorecard → a live alert trade signed in Phantom → Telegram → a proof on Solscan.
- Make the repo public **only after** the secret scan is clean. Submit on Superteam Earn.
