# B05 — Discovery job

**When:** Day 1 · **Owner:** backend · **Depends on:** B04 · **Checklist:** DISC-001…007

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/05-Lifecycle.md §2.1, backend/docs/02-Data-Models.md §1 (tokens, pools, source_health, journal), backend/docs/04-Config.md §2.1–2.2.

Goal: the discovery job that fills tokens and pools from CoinGecko and reads mint authorities.

Build:
1. backend/src/db/repos/market.ts: upsertTokens, upsertPools, clearTrendingExcept(addresses), trackedTokens(now, trackDays), setMainPools(), tokensNeedingAuthority(now, recheckHours), setAuthority(mint, info, at).
2. backend/src/data/discovery.ts: createDiscovery({ db, cg, rpc, clock, getSettings, journal }) with run(): follow backend/docs/05 §2.1 steps 1–7 exactly. Excluded mints come from settings.excluded_mints. Trending rank is 1-based across pages in page order.
3. Set the default excluded_mints setting (in the seed, ON CONFLICT DO NOTHING; also update backend/docs/04-Config.md §2.2 and backend/CONFIG.md with the exact list): USDC EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v, USDT Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB, SOL So11111111111111111111111111111111111111112, mSOL mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So, jitoSOL J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn, bSOL bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1, JupSOL jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v.
4. Journal DISCOVERY_RUN { trending, new, refreshed, tokens_total } in the same transaction as the upserts.

TDD, in order: DISC-001 … DISC-007 (integration, using FakeCoinGecko, FakeRpc, FakeClock and the test DB).

Out of scope: screen (B06), scheduling (B12).

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Commit `B05`.
