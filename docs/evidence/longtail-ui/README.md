# Long-Tail Lab frontend review

Verified against the production build on 7 December 2026. Every displayed token,
fill, screening check, price and market-regime value is a fictional fixture.

## Checks

- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm test`: all 8 existing tests passed.
- `npm run build`: passed. The existing SQLite store produces a Turbopack dynamic
  filesystem tracing warning; this frontend does not change that store.
- Chromium: Overview, Books, Positions and Screener loaded at 375, 768 and 1280px
  with no document overflow. Wide tables and the phone equity chart scroll within
  their own containers.
- All three book detail routes loaded with recipes, risk limits and sample equity.
- No page errors or `/api/` requests during the production paper-route checks.
- Manually exercised book navigation, open/history toggles, book filtering,
  token search, no-match recovery, expandable fill details, rejected-token
  filtering, and individual screening checks. Check details receive focus, and
  closing them returns focus to the triggering button.

## Boundaries

This is a local mock frontend, not a running paper-trading engine. There are no
wallet, signing, provider, proof or live execution integrations in the new pages.
Net PnL includes modeled fees; open marks exclude future exit costs. The equity
series is sampled at closed fills plus a final mark, so its drawdown is explicitly
labeled sampled. Browser checks are Chromium only; screen-reader behavior has not
been formally audited.

## Screenshots

[Desktop overview](overview-desktop.png) · [Phone overview](overview-mobile.png) ·
[Desktop screener](screener-desktop.png)
