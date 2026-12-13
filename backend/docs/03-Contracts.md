# Contracts — our API and the external APIs we call

## §1 Shared types (`backend/src/contract/api.ts`, built by B11)
<a id="s1"></a>

The backend owner changes this file first, in its own commit, and tells the frontend owner. All USD values, prices and amounts are **strings**. All times are ISO-8601 UTC strings. The browser-safe [Zod 4 schemas](../src/contract/schemas.ts) and [examples](../src/contract/fixtures/) are maintained with the types. The backend formats USD to two decimal places and prices and percentages to at most ten significant digits. Quantities retain their exact UI units.

```ts
export type Usd = string;          // "12.34"
export type Price = string;        // "0.000184213"
export type Iso = string;          // "2026-12-10T08:30:00.000Z"
export type Mode = 'paper' | 'alert' | 'auto';
export type RegimeState = 'RISK_ON' | 'RISK_OFF';
export type ExitReason = 'STOP' | 'TRAIL' | 'TIME' | 'KILL' | 'MANUAL';
export type SignalStatus = 'pending'|'prepared'|'submitted'|'filled'|'expired'|'skipped'|'rejected'|'failed';

export interface SourceHealth { last_ok_at: Iso | null; stale: boolean; last_error: string | null }
export interface Health {
  status: 'ok' | 'degraded';
  sources: { coingecko: SourceHealth; jupiter: SourceHealth; rpc: SourceHealth };
  regime: RegimeState | null;
  kill_switch: boolean;
  server_time: Iso;
}

export interface RegimeSnapshot { at: Iso; sol_price: Price; sol_3d_avg: Price; breadth_up_pct: string; breadth_count: number; state: RegimeState }

export interface Scorecard {
  trades: number; wins: number; win_rate_pct: string;   // closed paper trades only
  net_pnl_usd: Usd; avg_pnl_usd: Usd; max_drawdown_usd: Usd;
  open_count: number; open_unrealized_usd: Usd; open_cost_usd: Usd;
}
export interface BookSummary {
  id: string; name: string; recipe: string; live_mode: 'off'|'alert'|'auto'; enabled: boolean;
  description: string;                                   // one plain sentence of the rules
  scorecard: Scorecard;
  last_run_at: Iso | null; next_run_at: Iso;
}
export interface BookDetail extends BookSummary {
  params: Record<string, string | number | boolean>;
  risk: { risk_per_trade_usd: Usd; max_open: number; pot_usd: Usd; daily_loss_limit_usd: Usd; impact_cap_pct: string };
  equity: { at: Iso; cum_pnl_usd: Usd }[];               // one point per closed trade, in close order
  brake_tripped_today: boolean;
}

export interface Position {
  id: string; book_id: string; mode: Mode; wallet: string | null;
  token: { mint: string; symbol: string; name: string; image_url: string | null };
  status: 'open'|'closing'|'closed';
  qty: string;                                           // UI units
  entry_cost_usd: Usd; entry_price: Price;
  stop_price: Price; trail_armed: boolean; trail_price: Price | null; high_price: Price;
  trail_trigger_pct: string | null;                      // % over entry where the trail starts; "0" = no trail
  last_price: Price; last_price_at: Iso;
  unrealized_pnl_usd: Usd | null;                        // null when closed
  opened_at: Iso; closes_by: Iso;
  exit_reason: ExitReason | null; exit_price: Price | null; closed_at: Iso | null; pnl_usd: Usd | null;
}
export interface Fill { side: 'buy'|'sell'; usd_value: Usd; price_impact_pct: string; fee_usd: Usd; tx_signature: string | null; at: Iso }
export interface JournalEvent { seq: number; at: Iso; kind: string; book_id: string | null; position_id: string | null; payload: Record<string, unknown> }
export interface PositionDetail extends Position { fills: Fill[]; events: JournalEvent[] }
export interface ExitsRequest { stop_move_pct: string; trail_trigger_pct: string | null }   // B21, §2.2

export interface ScreenRow { mint: string; symbol: string; image_url: string | null; passed: boolean; reasons: string[]; liquidity_usd: Usd; volume_24h_usd: Usd; pool_age_days: string; price_usd: Price }
export interface Candle { ts: Iso; open: Price; high: Price; low: Price; close: Price; volume_usd: Usd }
export interface TokenDetail {
  mint: string; symbol: string; name: string; image_url: string | null; decimals: number | null;
  mint_authority_revoked: boolean | null; freeze_authority_revoked: boolean | null;
  pools: { address: string; dex: string; liquidity_usd: Usd; volume_24h_usd: Usd; price_usd: Price; created_at: Iso }[];
  screen: { run_at: Iso; passed: boolean; reasons: string[] } | null;
  candles_day: Candle[];
}

export interface Signal {
  id: string; book_id: string; wallet: string; side: 'buy'|'sell';
  token: { mint: string; symbol: string; image_url: string | null }; position_id: string | null;
  notional_usd: Usd | null; reason: string; status: SignalStatus; reject_reason: string | null;
  created_at: Iso; expires_at: Iso;
}
export interface PreparedSignal { signal_id: string; request_id: string; transaction: string /* base64, unsigned */; quote: { in_usd: Usd; out_amount: string /* raw integer */; out_mint: string | null; out_symbol: string | null; out_decimals: number | null; out_ui_amount: string | null; price_impact_pct: string }; expires_at: Iso /* the signal's expiry, not a provider quote validity */ }

export interface Proof { day: string; row_count: number; first_seq: number | null; last_seq: number | null; sha256: string; memo: string; tx_signature: string | null; status: 'pending'|'posted'|'failed'; explorer_url: string | null }

export interface Page<T> { items: T[]; total: number; limit: number; offset: number }
export interface ApiError { error: { code: string; message: string } }

export type WsEvent =
  | { type: 'signal.created'; at: Iso; data: Signal }
  | { type: 'signal.updated'; at: Iso; data: Signal }
  | { type: 'position.opened'; at: Iso; data: Position }
  | { type: 'position.updated'; at: Iso; data: Position }
  | { type: 'position.closed'; at: Iso; data: Position }
  | { type: 'regime.changed'; at: Iso; data: RegimeSnapshot }
  | { type: 'health.changed'; at: Iso; data: Health }
  | { type: 'proof.posted'; at: Iso; data: Proof };
```

`image_url` on tokens (positions, screen rows, token details, signals) is the token's logo from CoinGecko: an https URL, or `null` when CoinGecko has none. It is display only. The field was added after the first release, so the zod schemas read a missing `image_url` as `null`; a newer dashboard still parses an older backend's replies. The backend always sends it.

`trail_trigger_pct` on a position (B21) is the stored percent over `entry_price` at which its trailing stop starts, as a decimal string; `"0"` means the position has no trailing stop. It is copied from the book at entry and changes only when the wallet moves it (§2.2). Like `image_url`, the schema reads a missing value as `null`, and the backend always sends it.

## §2 REST API
<a id="s2"></a>

The base path is `/api`. JSON only. Pagination uses `limit` (default 50, max 200) and `offset` (default 0). CORS allows `WEB_ORIGIN` only.

### §2.1 Public reads
<a id="s2_1"></a>

| Method + path | Query | Returns |
|---|---|---|
| `GET /api/health` | — | `Health` |
| `GET /api/regime` | — | `{ latest: RegimeSnapshot \| null; history: RegimeSnapshot[] }` (last 7 days) |
| `GET /api/books` | — | `BookSummary[]` |
| `GET /api/books/:id` | — | `BookDetail` · 404 `NOT_FOUND` |
| `GET /api/books/:id/stop-scorecard` | `limit`, `offset` | `StopScorecard` · all-time fixed-stop outcomes for public paper positions in one book. Known empty book returns 200, unknown book returns 404. |
| `GET /api/positions` | `book`, `status=open\|closed\|all` (default `open`), `mode` (default `paper`), `limit`, `offset` | `Page<Position>`; open newest first by `opened_at`, closed newest first by `closed_at` |
| `GET /api/positions/:id` | — | `PositionDetail`; `events` are the position's public journal rows, the same rows the public journal and proofs show |
| `GET /api/tokens/:mint` | — | `TokenDetail` |
| `GET /api/screener` | `passed=true\|false` (optional) | `{ run_at: Iso \| null; rows: ScreenRow[] }` from the latest run, passed first, then by liquidity |
| `GET /api/journal` | `from_seq` (default 0), `limit` | `JournalEvent[]` ascending by `seq` |
| `GET /api/proofs` | — | `Proof[]` newest day first |
| `GET /api/proofs/:day/rows` | — | `JournalEvent[]` for that day, so anyone can recompute the hash |

The B20 response schema and fixtures are available for frontend development. Counts cover the entire book even on an empty page. `summary.closed` includes closed stops with incomplete evidence. The graded denominator is `within_budget + over_budget`. A case has one of three outcome states, `resolved`, `unresolved` or `incomplete`. Only a resolved case carries an observed result. Invalid pagination, including a `limit` above 200, returns 400 `BAD_REQUEST`; an `offset` past the end returns an empty page with full totals. Cases are ordered by `triggered_at` descending with unknown triggers last, then by `position_id` in code-point order. `as_of` is the server clock when the read starts. A case whose STOP trigger is missing or duplicated has null `triggered_at`, `trigger_price` and `trigger_seq`; `first_trigger_at` still counts every public STOP trigger event. [Calculation and implementation handoff](08-Stop-Loss-Scorecard.md) · [Shared contract](../src/contract/schemas.ts) · [Example response](../src/contract/fixtures/stop-scorecard.json)

- Alert positions are available through `GET /api/me/positions` and the authenticated wallet WebSocket. Public position routes return 403 for alert positions. The public journal and proof rows include paper and auto trading activity. Alert activity stays wallet-scoped.
- `status=open` includes positions waiting for their closing fill. `status=all` sorts by the close time for closed positions and by the open time for active positions, newest first. Lists include the full matching count even when the requested page is empty.
- Book scorecards, risk limits, and daily brakes describe paper trading. Screener rows show the latest run's recorded decisions and the token's current main-pool metrics. A row without a pool uses zero for these metrics. Token details include complete daily candles for the current main pool.
- Proof lookups use `YYYY-MM-DD` UTC dates. To verify a proof, hash newline-separated canonical response rows with sorted object keys and the numeric `seq` shown in the response.
- A signed attempt can expose `tx_signature` while pending or failed. `explorer_url` is `https://solscan.io/tx/{sig}` for a posted signature and `null` otherwise.

### §2.2 Auth and wallet-scoped (B14)
<a id="s2_2"></a>

Authenticated calls send `Authorization: Bearer <token>`. Challenges expire after five minutes and are single-use. Verification issues a 24-hour session. Invalid wallet, nonce or signature input returns 401 `AUTH_FAILED`.

| Method + path | Body | Returns |
|---|---|---|
| `GET /api/auth/nonce?wallet=` | — | `{ nonce, message, expires_at }` |
| `POST /api/auth/verify` | `{ wallet, nonce, signature }` (base58 ed25519 over `message`) | `{ token, expires_at }` · 401 `AUTH_FAILED` |
| `GET /api/subscriptions` | — | `{ book_ids: string[] }` |
| `POST /api/subscriptions` | `{ book_id }` | `{ book_ids }` |
| `DELETE /api/subscriptions/:book_id` | — | `{ book_ids }` |
| `GET /api/signals` | `status` (optional) | `Signal[]` for the caller's wallet only |
| `GET /api/me/positions` | `status`, `limit`, `offset` | `Page<Position>` with `mode='alert'` for the caller's wallet |
| `POST /api/signals/:id/prepare` | — | `PreparedSignal` · 409 `SIGNAL_NOT_PENDING` · 422 `RISK_REJECT` (with the code in `message`) |
| `POST /api/signals/:id/submit` | `{ request_id, signed_transaction }` (base64) | 200 `{ signal: Signal; position: Position }` · 202 `{ signal: Signal }` while awaiting reconciliation · 409 · 502 `EXECUTE_FAILED` |
| `POST /api/signals/:id/skip` | — | `Signal` · 409 unless pending or prepared and unexpired |
| `POST /api/me/positions/:id/exits` | `ExitsRequest` | The updated `Position` · 400 `BAD_REQUEST` outside the bounds · 403 `FORBIDDEN` for another wallet's or a non-alert position · 404 · 409 `POSITION_NOT_OPEN` · 503 `UPSTREAM_UNAVAILABLE` when the price is stale |

**Moving exits (B21).** The wallet that holds an open alert position can move its stop and the price where its trailing stop starts. Both are percent moves from `entry_price` in steps of `user_exit_step_pct`, as decimal strings. The new `stop_price` is `entry_price × (1 + stop_move_pct / 100)`; it may sit above entry to keep a gain. `trail_trigger_pct: null` keeps the stored trail start, and it must be `null` when the position has no trailing stop or the trail is already armed. The bounds come from settings ([04 §2.4](04-Config.md)):
- The stop sits no lower than `user_stop_floor_pct` under entry, and at least `user_stop_gap_pct` points under the price now (`last_price`, which must be younger than `stale_after_sec`).
- While the trail is unarmed, the stop sits at least `user_exit_gap_pct` points under the trail start.
- A new trail start is at least `user_exit_gap_pct` and at most `user_trail_trigger_max_pct`.

The move locks the position row, so it serializes with the price check, and journals `EXITS_MOVED` for the wallet only in the same transaction. The next price check uses the new values. The wallet channel gets a `position.updated` event. The time limit and `trail_pct` don't move.

**Prepared quote units.** `quote.out_amount` stays Jupiter's raw integer output. A buy pays out the signal's token and a sell pays out USDC, so `out_mint`, `out_symbol` and `out_decimals` name that asset, and `out_ui_amount` is `out_amount` at those decimals as an exact decimal string (raw `208333333333` of a 5-decimal token is `2083333.33333`; raw `25000000` USDC is `25`). The backend always sends them and refuses to prepare (`RISK_REJECT` `QUOTE_FAILED`) when the decimals are unknown. The schemas read them as `null` when an older backend omits them, and the dashboard then refuses to show an amount or enable signing. `expires_at` is the signal's expiry; Jupiter returns no separate quote validity. A prepared signal can be skipped: skip and submit lock the same row, so only one of them succeeds and the other gets 409.

Signal actions return 403 when the authenticated wallet differs from the signal wallet. Submit also returns 403 when the signed transaction fee payer differs from that wallet.

The sign-in message is exactly:

```text
Long-Tail Lab sign-in
Wallet: <wallet>
Nonce: <nonce>
Issued: <iso>
```

### §2.3 Admin (B15)
<a id="s2_3"></a>

Admin calls send `Authorization: Bearer <ADMIN_TOKEN>` and are absent from the public UI. Both routes return 401 if the header is missing, the token is invalid, or `ADMIN_TOKEN` is unset.

| Method + path | Body | Effect and response |
|---|---|---|
| `POST /api/admin/kill-switch` | `{ on: boolean }` | Sets `kill_switch` and journals `KILL_SWITCH`. Turning it on blocks entries in every mode and queues open auto positions for exit. Returns `{ on }`. |
| `POST /api/admin/books/:id` | `{ enabled?: boolean; live_mode?: 'off'\|'alert'\|'auto' }` | Updates the supplied fields and journals `BOOK_UPDATED`. Returns `{ id, enabled, live_mode }` or 404 for an unknown book. |

### §2.4 Errors
<a id="s2_4"></a>

Body: `ApiError`. Codes:

| Code | Status |
|---|---|
| `BAD_REQUEST` | 400 |
| `AUTH_FAILED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `SIGNAL_NOT_PENDING` | 409 |
| `POSITION_NOT_OPEN` | 409 |
| `RISK_REJECT` | 422 |
| `EXECUTE_FAILED` | 502 |
| `UPSTREAM_UNAVAILABLE` | 503 |
| `INTERNAL` | 500 |

`INTERNAL` never includes a stack trace.

## §3 WebSocket `/ws`
<a id="s3"></a>

- The client sends `{"subscribe": ["public"]}`. To authenticate the wallet channel, send `{"subscribe": ["wallet"], "token": "<bearer>"}` as the first wallet subscription message. Reconnect to authenticate a new session. Query parameters do not carry credentials.
- `public` receives `position.*` (paper only), `regime.changed`, `health.changed` and `proof.posted`. `wallet` receives `signal.*` and `position.*` for that wallet's alert positions.
- The server sends `{"type":"ping"}` every 25 s. The client reconnects with backoff of 1 s, 2 s, 4 s, then a 30 s cap.
- Events are `WsEvent` (§1). Bad JSON from a client closes the socket with code 1003. Wallet delivery ends when its session expires.

## §4 External APIs (fields we read; everything else is ignored)
<a id="s4"></a>

Each client wraps responses with zod. A shape mismatch throws `ExternalDataError` and marks the source unhealthy. The fixtures in `backend/test/fixtures/` use these shapes. The smoke scripts check them against the real API.

### §4.1 CoinGecko (B03)
<a id="s4_1"></a>

- Base `COINGECKO_BASE_URL` (default `https://pro-api.coingecko.com/api/v3`), with header `x-cg-pro-api-key: COINGECKO_API_KEY`.
- All calls go through one limiter at `CG_RATE_PER_MIN`.
- Pool list endpoints are called with `include=base_token,quote_token,dex`.

| Method | Endpoint | Fields we read |
|---|---|---|
| `trendingPools(page)` | `GET /onchain/networks/solana/trending_pools?include=base_token,quote_token,dex&page=` | `data[].attributes.{address,name,pool_created_at,reserve_in_usd,base_token_price_usd,volume_usd.h24,price_change_percentage.h24}`, `data[].relationships.{base_token,quote_token,dex}.data.id`, `included[]` tokens `attributes.{address,symbol,name,decimals,image_url}` |
| `newPools(page)` | `GET /onchain/networks/solana/new_pools?include=…&page=` | same |
| `poolsMulti(addresses)` | `GET /onchain/networks/solana/pools/multi/{comma-addresses}?include=base_token,quote_token,dex` | same, up to 30 addresses per request |
| `poolOhlcv(pool, 'day'\|'hour', limit)` | `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?aggregate=1&limit=&currency=usd&token=base` | `data.attributes.ohlcv_list: [unix_s, o, h, l, c, volume_usd][]` (newest first: sort it) |
| `tokenPrices(mints≤CG_PRICE_BATCH)` | `GET /onchain/simple/networks/solana/token_price/{comma-mints}` | `data.attributes.token_prices: { [mint]: string \| null }` |
| `solMarketChart3d()` | `GET /coins/solana/market_chart?vs_currency=usd&days=3` | `prices: [ms, price][]` |

Relationship ids look like `solana_<address>`; strip the `solana_` prefix. Parse money from numeric strings or numbers into `Decimal`. The live `new_pools` response included high-precision USD prices in both fixed and scientific notation. The earlier smoke failure did not reproduce with diagnostics enabled across pages 1–5, so its exact field and value remain unknown. `new-pools-partial.json` uses the live envelope and representative malformed items to exercise recovery.

All three pool methods return `{ pools, skipped }`. The envelope requires a `data` array and accepts an omitted `included` array. A malformed envelope throws `ExternalDataError` and reports a health failure. A valid envelope reports a healthy source even when some or all pool rows are skipped. Pool or base-token IDs with an explicit non-Solana prefix are skipped. Each returned pool carries `pagePosition`, its 1-based position in the original response, so discovery can retain the ranks of pools that follow skipped rows. `poolsMulti` sums skipped rows across its responses.

A pool needs a nonempty address, a base-token relationship and matching included token metadata, a positive USD price, nonnegative USD liquidity, and a valid creation timestamp. Missing, null, or malformed optional volume, price change, token decimals, pool name, quote token, or DEX produces `null` for that field. A token `image_url` is kept only when it is a well-formed `https:` URL of at most 2048 characters. Anything else, including CoinGecko's `missing.png` placeholder, becomes `null` and never skips the pool. Smoke diagnostics show the failing data paths and safely printable values. The smoke command uses both trending pages and new pools to gather mint addresses, and prints the actual size of the `token_price` request. The follow-up live run accepted 20 new pools with zero skips and priced all 30 mints in one request.

### §4.2 Jupiter Swap API v2 (B04)
<a id="s4_2"></a>

- Base `JUPITER_BASE_URL` (default `https://api.jup.ag/swap/v2`). The client sends `JUPITER_API_KEY` in `x-api-key` when configured. The default endpoint requires a key. [Jupiter order reference](https://developers.jup.ag/docs/api-reference/swap/order)
- Limiter `JUP_RATE_PER_SEC`: 0.5 without a key, as set in env with one.

| Method | Call | We send | We read |
|---|---|---|---|
| `quote(inMint, outMint, amountRaw, taker?)` | `GET /order?inputMint=&outputMint=&amount=&slippageBps=&taker=` | `slippageBps` from `slippage_bps` | `requestId`, `inAmount`, `outAmount`, `priceImpact` or `priceImpactPct`, and a base64 `transaction` when one was built for a `taker` |
| `execute(requestId, signedTxBase64)` | `POST /execute` `{ signedTransaction, requestId }` | — | `status` (`Success`/`Failed`), `signature`, `error`, `inputAmountResult`, `outputAmountResult` |

Rules:

- Never retry `/execute` automatically. On a timeout or other ambiguous error, the signal stays `submitted` while reconcile checks the signature through RPC.
- `normalizeImpact` preserves the sign in Decimal percentage points. Prefer Jupiter's `priceImpact`, which already uses percentage points. Multiply the legacy `priceImpactPct` ratio by 100. An explicit `%` suffix denotes percentage points in either field. [Jupiter order reference](https://developers.jup.ag/docs/api-reference/swap/order#response)
- `QuoteResult.priceImpactPct` is the signed value. The live quotes show that negative values indicate worse quoted USD proceeds and positive values indicate better quoted USD proceeds, approximately `(outUsdValue / inUsdValue − 1) × 100`. `QuoteResult.adverseImpactPct` is `max(0, −priceImpactPct)` and is the value compared with `impact_cap_pct`. `fills.price_impact_pct` stores the signed `priceImpactPct`.
- When `/execute` omits a result amount, the client returns `null`. Alert mode waits for RPC confirmation before using the saved quote amounts.
- Paper fills use `quote` without `taker`.
- Two live $25 USDC → BONK smoke quotes are recorded in `test/fixtures/jupiter/order-smoke-usdc-bonk-{1,2}.json`. The signed and adverse impacts round to `−0.1576` and `0.1576` for the first run, and `0.1320` and `0` for the second.

### §4.3 Solana RPC (B04)
<a id="s4_3"></a>

`SOLANA_RPC_URL`, called with `@solana/kit`:

- `getMintInfo(mint)`: `getAccountInfo(mint, { encoding: 'jsonParsed' })` gives `parsed.info.{decimals, mintAuthority, freezeAuthority}` (null means revoked). It works for SPL Token and Token-2022.
- `getSignatureStatus(sig)` uses `getSignatureStatuses([sig], { searchTransactionHistory: true })`. A non-null `err` maps to `failed`. An absent status maps to `not_found`. Alert reconciliation requests `includeProcessed` to distinguish a present status below confirmation from an absent one. [Solana signature status reference](https://solana.com/developers/docs/rpc/http/getsignaturestatuses)
- `getBalances(owner)` returns SOL lamports and the sum of raw USDC balances across the owner's token accounts as `bigint`. [Solana token accounts reference](https://solana.com/developers/docs/rpc/http/gettokenaccountsbyowner)
- `sendMemo(text, payerSigner)` signs one Memo instruction (program `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) and submits it over `SOLANA_RPC_URL` with `sendTransaction`. It polls `getSignatureStatuses` at 2-second intervals, returns the signature at `confirmed` or `finalized`, and throws on a transaction error. [Solana sendTransaction reference](https://solana.com/developers/docs/rpc/http/sendtransaction)
- Memo confirmation checks the block height at `confirmed`. If the height exceeds `lastValidBlockHeight` or 60 seconds pass from submission, `MemoTimeoutError` carries `signature` and `reason` (`blockhash_expired` or `deadline`) so the proof job can check the submitted transaction before retrying. [Solana getBlockHeight reference](https://solana.com/developers/docs/rpc/http/getblockheight)
- `signatureOf(signedTxBase64)`: the first signature of a signed transaction, base58. It is computed locally before sending.
- `feePayerOf(txBase64)` returns the fee payer from the transaction message and works before and after signing.

Constants: `USDC_MINT = EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals), `SOL_MINT = So11111111111111111111111111111111111111112`.

### §4.4 Telegram (B16)
<a id="s4_4"></a>

`POST https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage` with `{ chat_id: TELEGRAM_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true }`.

- The channel is public. It carries paper and auto fills and daily loss brakes, admin kill-switch changes, and posted proofs. A repeated admin request for the current switch value produces no Telegram notice. Alert signals, fills, exits and brakes stay private. Messages omit wallet addresses in every mode.
- Producers enqueue after the database commits. A background worker attempts at most 20 sends in any rolling minute. On HTTP 429 it waits for Telegram's `parameters.retry_after` before the next attempt. If the queue reaches 200 waiting messages, drop the oldest to make room and log the drop count. [Telegram Bot API response parameters](https://core.telegram.org/bots/api#responseparameters)
- The notifier runs when both `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set. It logs sanitized failures, including removal of the bot URL and token, and never writes to the database or waits for Telegram on the trading path. Shutdown aborts delivery and discards unsent messages.

Message templates (exact):

```text
🟢 <b>{book}</b> · bought {symbol} · ${cost} at {price} · stop {stop} ({stop_pct}) · cost {adverse_impact}% · {mode}
{pnl_icon} <b>{book}</b> · sold {symbol} · {reason_label} · {signed_usd} ({signed_pct}) · held {duration} · {mode}
⛔ <b>{book}</b> paused: {signed_realized} today, limit ${limit}. No new entries until {reset}.
🛑 Kill switch ON — no new entries
✅ Kill switch OFF
🧾 Daily proof · {day} (UTC) · hash {sha256_short} · <a href="https://solscan.io/tx/{sig}">View on Solscan</a>
```

`{book}` is the display name. Prices round to four significant digits and render as plain decimals. A zero-width space breaks unusually long runs of digits. The stop percentage is the change from entry to stop, rounded to a whole percent. Adverse impact is `max(0, −impactPct)` with two decimal places.

Sell messages use 📈 for nonnegative PnL and 📉 for losses. USD PnL uses a leading sign, comma grouping and two decimal places. PnL percentage uses a leading sign and one decimal place. Holding time uses elapsed whole minutes, hours, or days and hours. Exit labels are `stop-loss` (STOP), `trailing stop` (TRAIL), `time limit` (TIME), `kill switch` (KILL), and `closed by hand` (MANUAL).

The daily loss brake resets at `00:00 UTC`, the start of the next UTC calendar day. `{sha256_short}` is the first 12 hex characters of the proof digest. `{day}` is the proof's UTC date.
