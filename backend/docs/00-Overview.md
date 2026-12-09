# Long-Tail Lab — System Overview

Long-Tail Lab tests trading strategies on Solana long-tail tokens with realistic costs and safety checks. Then it trades them for real with small size and enforced stops. It is our entry for the **Trading and financial markets** track of the Superteam × CoinGecko Long Tail hackathon. The deadline is **15 Dec 2026, 23:59 UTC**.

This folder (`backend/docs/`) is the source of truth for the backend. If anything here disagrees with the earlier Claude Doc, this folder wins.

**Repo context.** The repo is Rahul's Next.js 16 app: the Long-Tail Lab paper dashboard (branch `feat/long-tail-paper-dashboard`, running on fixtures in `src/lib/lab/mock-data.ts`) plus his earlier Proteus workspace. The backend is a new, self-contained `backend/` folder. The shared API types live in `backend/src/contract/`. B19 swaps the dashboard's fixtures for the real API.

## §1 Architecture at a glance
<a id="s1"></a>

```mermaid
flowchart TB
  subgraph External
    CG[CoinGecko API\non-chain + coins]
    JUP[Jupiter Swap API v2\n/order + /execute]
    RPC[Solana RPC\nmint reads, tx status, Memo]
    TG[Telegram Bot API]
  end

  subgraph Backend["backend (one Node.js process)"]
    DATA[data: clients + pollers]
    SCR[screen]
    REG[regime]
    BOOKS[books: recipes]
    RISK[risk]
    EXE[execution: paper / alert / auto]
    POS[positions: stops, trail, time]
    JRN[journal + scorecard + proof]
    API[api: REST + WebSocket]
    SCHED[scheduler]
    DB[(PostgreSQL)]
  end

  subgraph Frontend["Next.js app (Rahul)"]
    WEB[Lab dashboard\nsrc/components/lab]
    ADP[src/lib/lab/api.ts\nadapter, B19]
  end

  CG --> DATA
  DATA --> SCR --> BOOKS
  DATA --> REG --> BOOKS
  BOOKS --> RISK --> EXE
  RISK -- quote --> JUP
  EXE -- order/execute --> JUP
  EXE --> POS
  POS -- exit --> EXE
  EXE --> JRN
  JRN -- daily Memo --> RPC
  SCR -- mint/freeze --> RPC
  EXE -- tx status --> RPC
  EXE --> TG
  SCHED --> DATA & REG & BOOKS & POS & JRN
  DATA & SCR & REG & EXE & POS & JRN <--> DB
  API <--> DB
  WEB --> ADP
  ADP <-- REST/WS --> API
```

The backend is one process. The scheduler drives every job. Every module reads and writes PostgreSQL through its own repository functions. The dashboard talks only to our API through one adapter file, never to CoinGecko for Lab data, so the key stays on the server.

## §2 Components
<a id="s2"></a>

| Component | Folder (`backend/src/…` unless noted) | What it owns | Spec | Built by |
|---|---|---|---|---|
| Config | `config/` | Env parsing, settings table | [04-Config](04-Config.md) | [B01](prompts/B01-config-db-journal.md) |
| DB + journal | `db/`, `journal/` | Migrations, pool, append-only journal | [02-Data-Models](02-Data-Models.md) | [B01](prompts/B01-config-db-journal.md) |
| Core libs | `lib/` | Decimal money, clock, rate limiter, HTTP wrapper | [01-Conventions §4](01-Conventions.md#s4) | [B02](prompts/B02-core-libs.md) |
| CoinGecko client | `data/coingecko/` | Every CoinGecko call we make | [03-Contracts §4.1](03-Contracts.md#s4_1) | [B03](prompts/B03-coingecko-client.md) |
| Jupiter + RPC clients | `data/jupiter/`, `data/solana/` | Quotes, swaps, mint reads, tx status | [03-Contracts §4.2–4.3](03-Contracts.md#s4_2) | [B04](prompts/B04-jupiter-rpc-clients.md) |
| Discovery | `data/discovery.ts` | Tokens, pools, source health | [05-Lifecycle §2.1](05-Lifecycle.md#s2_1) | [B05](prompts/B05-discovery.md) |
| Screen | `screen/` | Token safety pass/fail | [06-Strategies §1](06-Strategies-and-Risk.md#s1) | [B06](prompts/B06-screen.md) |
| Regime + candles | `regime/`, `data/candles.ts` | RISK_ON / RISK_OFF, candle cache | [06-Strategies §2](06-Strategies-and-Risk.md#s2) | [B07](prompts/B07-regime-candles.md) |
| Books | `books/` | Recipes, book runner | [06-Strategies §3](06-Strategies-and-Risk.md#s3) | [B08](prompts/B08-books.md) |
| Risk | `risk/` | Sizing, entry checks, loss brake, kill switch | [06-Strategies §4](06-Strategies-and-Risk.md#s4) | [B09](prompts/B09-risk.md) |
| Execution + positions | `execution/`, `positions/` | Paper fills, exits, stops | [05-Lifecycle §2.5–2.6](05-Lifecycle.md#s2_5) | [B10](prompts/B10-paper-execution-positions.md) |
| Shared contract | `contract/` (inside `backend/src`) | API types, zod schemas, fixtures | [03-Contracts §1](03-Contracts.md#s1) | [B11](prompts/B11-scorecard-api-ws.md) |
| Scorecard + API | `journal/scorecard.ts`, `api/` | REST, WebSocket | [03-Contracts §2–3](03-Contracts.md#s2) | [B11](prompts/B11-scorecard-api-ws.md) |
| Scheduler + main | `scheduler/`, `main.ts` | Job timing, startup, shutdown | [05-Lifecycle §1](05-Lifecycle.md#s1) | [B12](prompts/B12-scheduler-main-e2e.md) |
| Daily proof | `journal/proof.ts` | Hash + Memo transaction | [06-Strategies §6](06-Strategies-and-Risk.md#s6) | [B13](prompts/B13-daily-proof.md) |
| Auth + alert mode | `auth/`, `execution/alert.ts` | Wallet sign-in, signals, user-signed swaps | [05-Lifecycle §3](05-Lifecycle.md#s3) | [B14](prompts/B14-auth-alert-mode.md) |
| Auto mode | `execution/auto.ts` | Burner-wallet swaps, kill switch sell-all | [05-Lifecycle §4](05-Lifecycle.md#s4) | [B15](prompts/B15-auto-mode.md) |
| Telegram | `telegram/` | Channel alerts | [03-Contracts §4.4](03-Contracts.md#s4_4) | [B16](prompts/B16-telegram.md) |
| Deploy | `Dockerfile`, `docker-compose.prod.yml` | VM deploy | [01-Conventions §7](01-Conventions.md#s7) | [B17](prompts/B17-deploy.md) |
| Dashboard wiring | `src/lib/lab/api.ts` (Rahul's app) | Replaces fixtures with live data | [07-TDD §17](07-TDD.md#s17) | [B19](prompts/B19-frontend-integration.md) |

## §3 Life of a trade
<a id="s3"></a>

Every trade goes through the same steps, paper or live. Only step 7 changes between modes. Full algorithms are in [05-Lifecycle](05-Lifecycle.md).

1. **Discover** (every 5 min): pull trending and new Solana pools, then refresh tracked pools.
2. **Screen**: pass or fail each tracked token, with reason codes.
3. **Regime** (every 15 min): `RISK_ON` or `RISK_OFF`. Under `RISK_OFF`, only Trending Control may enter.
4. **Signal** (each book every 4 h): the recipe ranks candidates among tokens that passed the screen.
5. **Size**: notional = risk per trade ÷ stop distance.
6. **Risk check**: Jupiter quote at that size, then checks in a fixed order. The first failure is the reject reason.
7. **Execute**: paper fill at the quoted out-amount, a user-signed swap (alert), or a burner-wallet swap (auto).
8. **Manage** (every 30 s): update the price, the highest price and the trailing stop. Exit on stop, trail or time limit.
9. **Record**: every event goes into the append-only journal, and the scorecard updates.
10. **Prove** (00:05 UTC daily): hash the previous UTC day's journal and post it as a Solana Memo.

## §4 Modes
<a id="s4"></a>

| Mode | Who signs | Where it runs | Size | Stops enforced by |
|---|---|---|---|---|
| `paper` | Nobody (no transaction) | Public demo server, always on for every book | Paper risk settings | Backend |
| `alert` | User's wallet (signing UI not built yet; see B19) | Public demo server | Live risk settings | Backend raises a sell signal; the user must sign it |
| `auto` | Burner key in server env | **Self-hosted only**, `AUTO_MODE_ENABLED=true` | Live risk settings | Backend sells by itself |

## §5 Scope
<a id="s5"></a>

In scope for v1: everything in §2.

Out of scope for v1: shorts, perps, leverage, user-written strategies, holding other users' keys, multi-chain, accounts beyond a wallet sign-in.

## §6 Hackathon rules we must meet
<a id="s6"></a>

- Working product that uses Solana: Jupiter swaps and the daily Memo proof.
- The text "Data by CoinGecko API" appears on every screen that shows data. Rahul's dashboard footer already has it; B19 removes the "CoinGecko is not queried" note once data is live.
- No API key or private key in Git, the frontend bundle, logs, or the demo video. A leaked key disqualifies the entry.
- Built during the hackathon: new repo, no code copied from the private Binance bot.
- Submitted on Superteam Earn before 15 Dec, 23:59 UTC.

## §7 Glossary
<a id="s7"></a>

- **Long**: buy the token with USDC, sell it later. No leverage.
- **Long-tail token**: a token that trades mainly in a few DEX pools with thin liquidity, not on major exchanges.
- **Book**: one strategy with its own rules, risk limits, money pot and positions.
- **Pot**: the most USD a book may have in open positions at once.
- **Price impact**: how much worse the quoted fill is than the market price, caused by our own trade size.
- **Regime**: whether the market is good for longs (`RISK_ON`) or not (`RISK_OFF`).
- **Journal**: an append-only log of every decision and fill. It is never updated or deleted.
