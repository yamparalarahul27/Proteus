# Proteus: a Long-Tail Lab for Solana

Test a trading strategy on long-tail Solana tokens with rug screening, real
Jupiter quotes for trading costs, and enforced exit rules. Follow the bot's paper
trades and its live wallet, where every swap links to Solscan, then clone this
open-source repository to run your own bot. Proteus hashes each completed UTC
day's public journal and posts the hash on Solana.

## Problem

- Long-tail Solana tokens move fast, and many of them are rugs or sit in thin pools.
- Backtests and screenshots hide what trading them really costs: price impact,
  fees, and stops that gap through.
- Trading bots ask you to trust their record, and you have no way to check it later.

## Solution

- Screen every trending token with CoinGecko data and on-chain checks before any trade.
- Price every entry and exit with a real Jupiter quote, and set the stop before the buy.
- Run strategies on paper in public, then small real trades from the bot's own
  wallet, with a kill switch that sells everything at once.
- Hash each UTC day's journal and post the hash on Solana, so anyone can detect
  later changes by comparing the journal with the on-chain hash.

## Live links

- [Proteus dashboard](https://proteus.defitriangle.xyz)
- [API health](https://api.proteus.defitriangle.xyz/api/health)
- [Telegram channel](https://t.me/longtaillab)
- [Proofs page](https://proteus.defitriangle.xyz/proofs)
- [Live wallet on Solscan](https://solscan.io/account/5LSKBasm5h9p6GiHpQJDM9CPBEbYkwDSVcGkqFSBoFCs)
- [Watch the 1:41 demo on X](https://x.com/yamparalarahul1/status/2132901788097691680)

## Dashboard screenshots

The live wallet closed three trades with a combined loss of $0.64 after costs.
The second screenshot shows a separate check of the December 14 journal.

| [Live results](https://proteus.defitriangle.xyz) | [Journal verification](https://proteus.defitriangle.xyz/proofs) |
| --- | --- |
| ![Live wallet showing three closed trades and the cost breakdown](docs/demo/live.png) | ![Browser verification of the 538 journal rows for December 14](docs/demo/proof.png) |

Data by [CoinGecko API](https://www.coingecko.com/en/api).

## On-chain record

Every link below opens the transaction on Solscan.

### Live trades (bot wallet)

Trending Control in auto mode, $15 per trade, from
[5LSK…oFCs](https://solscan.io/account/5LSKBasm5h9p6GiHpQJDM9CPBEbYkwDSVcGkqFSBoFCs).
Each position was closed with the kill switch for the demo.

| Opened | Token | Bought | Sold for | Result after fees | Transactions |
| --- | --- | --- | --- | --- | --- |
| 15 Dec, 09:30 UTC | TWO | $14.99 | $15.14 | +$0.13 | [Buy](https://solscan.io/tx/foPSBLLGazR1fhLFg9L9Q4aqmSq1A5javWQ5UnLH9eRpZnWYsgxA4LAFZNqeG4rVeoKznEzDRhFpyzhhMEVPqgi) · [Sell](https://solscan.io/tx/5RsBzJcYeHMnuXRSs6XSRxSLF4htUxJ3kx7MrqhFq8oHDMGxjfQTDb6ZBVnqojqj4Bsmr3iTYpbDQdnJYnaCydvg) |
| 15 Dec, 13:45 UTC | TWO | $14.99 | $14.50 | −$0.50 | [Buy](https://solscan.io/tx/3rdJCGnpTUz6toJDdBDak5JqMzmuRyhXekUryC8ndpSaa2n3cpi84FRmC3omrehGt8ruQq1BQdBevz4NAdoKbkFc) · [Sell](https://solscan.io/tx/3X49ABcoJEC2Qux5yvsbfXL6sqgb9WgHPFtRyXj4PSxyzLyHiiBkGhNwynqxNQvHMobLuBGaeos5fPkmUNjLR5Vo) |
| 15 Dec, 14:15 UTC | BROK | $14.99 | $14.75 | −$0.25 | [Buy](https://solscan.io/tx/5URx8UGKdFLvU3x3zax6zTTMi3su9EGrf2nDPNxHbhYvBmxD2iSb57yMCLLfEHfmf96Ai3FFEm4yaWX2JSUpSTyq) · [Sell](https://solscan.io/tx/4bAmYWRomTpqadNmfg11qKNZTmfy3baSfwToY5Q9iLD5BKv53YTHWK8woP34uSdKLb7p6XCNRE3jv6zWmiZGCnyb) |

### Daily proofs (paper and live journal)

Each Memo carries the SHA-256 of that UTC day's public journal: every screen,
paper entry, exit, live trade and risk rejection.

| UTC day | Journal rows | Proof |
| --- | --- | --- |
| 14 Dec 2026 | 538 | [Memo on Solscan](https://solscan.io/tx/oVme33e4Jw9GFsXMevc8RhKN1MXf356ESxkD4bLLfw369oMnac28kab7uZEkVwwTbRBK6eEW8NiC3PsjUZwEih5) |
| 13 Dec 2026 | 759 | [Memo on Solscan](https://solscan.io/tx/Qcz9cWeM94XHeqTw7DVWbWiCvzNLokkBMCT15RR2Th5hsFoGGECWp9ciUMvtNVCVd7gRWWBMN45bRHvjjGdQyLi) |
| 12 Dec 2026 | 913 | [Memo on Solscan](https://solscan.io/tx/2zdWptUAsXY5UWw9i78tPt6u6zBGanhYY4E4HfVpZ3jXwwPa8D3j5EPsT3Tnb69aBNFDPGN73uUCBEncfr21RpyT) |
| 11 Dec 2026 | 454 | [Memo on Solscan](https://solscan.io/tx/3Gudzo75n5ipsc9k9uHorkxpGNF2pYrKRj6WVGb3ShyGeiZawgRrztMSVmaZKDKG3cs7tY24JK1VWuZJ3XADyBcH) |
| 10 Dec 2026 | 245 | [Memo on Solscan](https://solscan.io/tx/jBSkXUC9udjsgPwwrA2cwzpyArgKcbT8MMSTQGufANVvrskgVntcv6XWDL1vUw9HNmdn1pDHD6pAvEsp7AQJL3o) |
| 09 Dec 2026 | 0 | [Memo on Solscan](https://solscan.io/tx/yC9aratCVSZtcAf2RjSryaAvWw7Gkvtoq1fLh8oytpzTBuRLNeEY171b7ddcyGXsNEySqZQkLKbCjJNU2x1VYKN) |

The proof for 15 Dec, which covers the live trades above, posts automatically at
00:05 UTC on 16 Dec. New days appear on the [Proofs page](https://proteus.defitriangle.xyz/proofs).

## How it works

```mermaid
flowchart TD
  CG["CoinGecko API<br/>trending pools, prices, candles"] --> D["Discover<br/>every 5 min"]
  D --> S["Screen<br/>6 liquidity and rug checks"]
  RPC["Solana RPC<br/>mint and freeze authority"] --> S
  RG["Market regime<br/>every 15 min"] --> B["Strategy books<br/>every 4 h"]
  S --> B
  B --> K["Risk checks<br/>size, freshness, impact, pot"]
  JQ["Jupiter quote"] --> K
  K -->|paper| P["Paper fill"]
  K -->|auto| A["Signed Jupiter swap"]
  P --> X["Exit watcher every 30 s<br/>stop, trail, time limit, kill switch"]
  A --> X
  P --> JN[("Journal")]
  A --> JN
  X --> JN
  JN --> PR["Daily SHA-256<br/>Solana Memo"]
  JN --> TG["Telegram and dashboard"]
```

1. **Discover tokens.** Read CoinGecko's trending Solana pools. For each tracked
   token, use the pool with the most liquidity as its main pool.

2. **Screen for rug risk.** A token needs a main pool and must be outside the
   exclusion list. It then has to pass these six checks at the default thresholds.

   | Check | Requirement |
   | --- | --- |
   | Pool liquidity | At least $100,000 |
   | 24-hour pool volume | At least $50,000 |
   | Pool age | At least 3 days |
   | Mint authority | A Solana RPC read must confirm it is revoked |
   | Freeze authority | A Solana RPC read must confirm it is revoked |
   | Price agreement | A positive CoinGecko token price within 2% of the main pool price |

3. **Check the market regime.** The market is risk-on when SOL is above its
   3-day average and more than half of eligible tokens with known 24-hour
   changes are up. That breadth check needs at least 10 such tokens. Otherwise
   the market is risk-off.

4. **Rank candidates in three strategy books.** Calm Rise and Steady Climber
   take new entries only when the market is risk-on. Trending Control uses the
   same screen without the regime filter.

   | Book | What it looks for | Stop below entry | Trail starts above entry | Trail below high | Max hold |
   | --- | --- | --- | --- | --- | --- |
   | Calm Rise | The calmest third by 14-day daily range, trading above their 3-day average | 8% | 15% | 12% | 7 days |
   | Steady Climber | Up over 24 hours and 7 days, with 24-hour volume above its 7-day average | 10% | 20% | 15% | 3 days |
   | Trending Control | The top 5 eligible tokens by trending rank | 10% | None | None | 3 days |

5. **Size the position and apply the daily loss brake.** Divide the trade's risk
   budget by the stop distance as a fraction of entry. Cap the result by the
   money left in the book's pot. Entry checks also cover data freshness,
   available slots, duplicate holdings, and adverse quote impact. The brake
   pauses new entries when realized losses reach the UTC day's limit.

6. **Price paper fills with Jupiter.** Quote USDC into the token for an entry
   and the full token position back into USDC for an exit. Use the quoted
   amounts and price impact, and add a modeled transaction fee to each fill.

7. **Enforce exit rules.** The backend checks the fixed stop, the trailing stop
   once armed, and the hold deadline. A trigger starts a paper exit, raises a
   sell alert, or starts an auto exit. The kill switch also queues auto exits.

8. **Write the journal.** Record book runs, risk rejections, fills, exit
   triggers, and retries. Trading state changes and their journal entries
   commit together.

9. **Post the daily proof.** After the UTC day closes, hash the public journal
   rows and publish the digest in a Solana Memo transaction.

## Modes

- **Paper.** The backend simulates entries and exits. Paper activity is public
  and included in the daily proofs.
- **Alert.** Follow a book that has alerts enabled. Sign each buy and sell with
  your own wallet. Your signals, positions, and journal entries are private to
  your wallet session in Proteus. The B21 exit editor lets you move the stop and
  the start of an unarmed trail on your own open alert position. The editor
  requires `NEXT_PUBLIC_LAB_USER_STOPS=on` in the frontend build.
  On the public deployment, alerts are switched off for every book, so
  following a book with a real wallet produces no signals. To try the full
  flow without money, use "Try it with a paper wallet" on the
  [Trade page](https://proteus.defitriangle.xyz/trade).
- **Auto.** A configured server burner wallet signs and executes swaps. Auto
  activity is public and included in the proofs. Auto is off by default. During
  the hackathon we ran Trending Control in auto mode with a small burner wallet.
  Those real trades show in the dashboard's Live view, each linked to Solscan.

The operator's kill switch blocks new entries in all three modes. It queues open
auto positions for exit. Other exits continue under their existing rules.

## How CoinGecko API is used

The backend calls these endpoints under the CoinGecko Pro API base.

| Endpoint | What Proteus uses |
| --- | --- |
| `/onchain/networks/solana/trending_pools` | Discover Solana pools and retain their trending ranks. |
| `/onchain/networks/solana/new_pools` | Optional discovery feed, disabled by default. |
| `/onchain/networks/solana/pools/multi/{addresses}` | Refresh tracked pools' liquidity, volume, price, age, and 24-hour change. Pool calls include token metadata such as names, symbols, decimals, and logos. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | Read complete daily candles for Calm Rise and Steady Climber. |
| `/onchain/simple/networks/solana/token_price/{mints}` | Compare token and pool prices in the screen and mark open positions. |
| `/coins/solana/market_chart?vs_currency=usd&days=3` | Compare the latest SOL price with its 3-day average. Pool price changes supply the breadth check. |

Data screens display **Data by CoinGecko API**.

## How Solana is used

- **Swaps.** Jupiter Swap API v2 supplies orders and quotes. Alert and auto modes
  submit signed swap transactions through Jupiter.
- **Wallet sign-in.** Your wallet signs a one-time message to prove ownership.
  Solana RPC also supplies mint authority data and transaction status.
- **Public record.** Proteus posts the daily SHA-256 digest as a Solana Memo.
  Each posted proof links to its transaction on Solscan.

## Verify a proof yourself

Open the [Proofs page](https://proteus.defitriangle.xyz/proofs), choose a posted
UTC day, and open its Solscan link to see the Memo. The hash covers that completed
day's public journal rows in sequence order. Each row is serialized as JSON
with sorted object keys, and the rows are joined with newlines.

```mermaid
sequenceDiagram
  participant Sch as Scheduler
  participant J as Journal
  participant W as Proof wallet
  participant Sol as Solana
  Sch->>J: Read the closed UTC day's public rows
  Sch->>Sch: SHA-256 of the rows as sorted-key JSON lines
  Sch->>J: Save the signature before sending
  Sch->>W: Sign a Memo with day, hash, row count, sequence range
  W->>Sol: Send the Memo transaction
  Note over Sol: Anyone can check it with verify:proof
```

With backend dependencies installed, run this from `backend/`. Replace
`<YYYY-MM-DD>` with the posted UTC date.

```sh
npm run verify:proof -- <YYYY-MM-DD> https://api.proteus.defitriangle.xyz
```

The verifier fetches the public rows and recomputes their SHA-256. It checks the
API's hash, row count, sequence range, and memo text. It then fetches the
transaction from Solana RPC and checks that it succeeded and carries the same
Memo. It prints `MATCH` when all checks pass.

## What the numbers mean

Paper results are simulated and make no performance claim. Real Jupiter quotes
supply fill prices and price impact. The transaction fee is modeled.

The fixed-stop scorecard shows that some paper exits filled within seconds of the
engine's stop trigger. On thin pools, selling the full position can cost more
than the stop budget. A fast drop can gap through the stop before the next check.

On 11 Dec 2026 at 12:07 UTC, the backend moved from a laptop to a server. Price
checks paused briefly around the move. STONK gapped through its stop. Punch's
trailing stop armed at the first check after the move.

09 Dec 2026 was a test day with no public journal rows. See the
[dashboard](https://proteus.defitriangle.xyz) for the current results.

## Architecture

The Next.js frontend runs on Vercel. The backend uses Node.js 22, TypeScript,
Fastify, PostgreSQL, Vitest, and Zod. It runs on an AWS VM with Docker Compose
and Caddy for HTTPS. The frontend and backend share types and validation schemas
in `backend/src/contract`.

```mermaid
flowchart LR
  U["Browser"] -->|loads the site| V["Next.js on Vercel"]
  U -->|REST and WebSocket| C["Caddy HTTPS on AWS"]
  C --> F["Fastify API and scheduler"]
  F --> DB[("PostgreSQL")]
  F --> CG["CoinGecko API"]
  F --> JUP["Jupiter Swap API"]
  F --> RPC["Solana RPC"]
  F --> TG["Telegram channel"]
```

An earlier operations workspace lives at /operations; see [docs/proteus-workspace.md](docs/proteus-workspace.md).

## Run locally

Use Node.js 22.17 or later, npm, and Docker Compose.

### Backend

From the repository root, install the backend dependencies and copy the template.

```sh
cd backend
npm ci
cp .env.example .env
```

In `backend/.env`, set `COINGECKO_API_KEY`, `JUPITER_API_KEY` for the default
Jupiter endpoint, and `SOLANA_RPC_URL`. Use `DATABASE_URL` for the local Postgres
container and `DATABASE_URL_TEST` if you override the test database default.
Set `WEB_ORIGIN` if your frontend runs on a different origin. Leave auto mode
and proof posting off for a local paper run.

```sh
npm run db:up
npm run gates
npm start
```

`db:up` starts Docker Postgres. The gates run lint, type checks, unit and
integration tests, and the build. Startup runs migrations and seeds the books.

### Frontend

From the repository root, run `npm ci`. Put these local URLs in `.env.local`.

```dotenv
NEXT_PUBLIC_LAB_API_URL=http://localhost:8080
NEXT_PUBLIC_LAB_WS_URL=ws://localhost:8080/ws
```

Run `npm run dev` and open [http://localhost:3001](http://localhost:3001).

## What's next

- **Follow a strategy with your own wallet.** Sign in, follow a book, and approve
  each trade in one click. The backend for this is already built (alert mode).
- **Telegram alerts for followers.** Broadcast every trade from any wallet that
  follows a strategy, plus private messages for your own trades.
- **Hands-off auto mode for anyone.** App-managed trading wallets that users
  fund and withdraw from, so the bot can trade while they are away.
- **Stops that work while you are offline.** Place on-chain trigger orders at
  entry so a stop fills even if you are not there to sign.

## Hackathon work and team

Built from 3 Dec 2026 for the Trading and financial markets track of the
[Superteam × CoinGecko Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail).
We built the public paper runner, the screener and strategy books, wallet-signed
alerts, Telegram updates, the fixed-stop scorecard, small live auto trades with a
kill switch, and daily on-chain proofs.

- **Backend:** Sid [@chinmaisiddhartha](https://github.com/chinmaisiddhartha)
- **Frontend:** Rahul [@yamparalarahul27](https://github.com/yamparalarahul27)

Data by CoinGecko API. Quotes by Jupiter.
