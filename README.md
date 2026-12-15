# Proteus — a Long-Tail Lab for Solana

Test a trading strategy on long-tail Solana tokens with rug screening, real
Jupiter quotes for trading costs, and enforced exit rules. Follow the bot's paper
trades and its live wallet, where every swap links to Solscan, then clone this
open-source repository to run your own bot. Proteus hashes each completed UTC
day's public journal and posts the hash on Solana.

## Live links

- [Proteus dashboard](https://proteus.defitriangle.xyz)
- [API health](https://api.proteus.defitriangle.xyz/api/health)
- [Telegram channel](https://t.me/longtaillab)
- [Proofs page](https://proteus.defitriangle.xyz/proofs)
- Demo video — VIDEO_LINK

## How it works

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
   | Trending Control | The top 5 eligible tokens by trending rank | 10% | — | — | 3 days |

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
  activity is public and included in the proofs. This mode is for self-hosting
  and is disabled by default.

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

```text
Next.js on Vercel  ── HTTPS REST + WebSocket ──>  Caddy on AWS
                                                    │
                                                 Fastify ── PostgreSQL
                                                    │
                                          CoinGecko · Jupiter · Solana RPC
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

## Hackathon work and team

Built from 3 Dec 2026 for the Trading and financial markets track of the
[Superteam × CoinGecko Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail).
We built the public paper runner, the screener and strategy books, wallet-signed
alerts, Telegram updates, the fixed-stop scorecard, and daily on-chain proofs.

- **Backend** — Sid
- **Frontend** — Rahul [@yamparalarahul27](https://github.com/yamparalarahul27)

Data by CoinGecko API. Quotes by Jupiter.
