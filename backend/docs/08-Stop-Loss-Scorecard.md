# Did this strategy exit within its planned loss?

**B20 handoff · 11 December 2026.** Add a fixed-stop scorecard to each strategy. A trader can see how many paper stops finished inside their entry-time budget, how far the worst one went over, and which positions are still waiting for an exit. They can inspect one position before deciding whether to follow the strategy’s wallet alerts.

GIO already publishes strategy tests and forward paper books. Long Tail Pilot already gives traders a stop plan. Stopgap replays late exits, and Setae already tracks forward strategies with Jupiter quotes. The opportunity is to connect a specific strategy’s actual stop decisions, failed exit attempts and eventual full-size quotes to one follow decision. Lead the demo with an observed case if one exists. [GIO Edge Lab](https://github.com/profit44/gio-edge-lab) · [Long Tail Pilot](https://github.com/diki023/long-tail-risk-gate) · [Stopgap](https://github.com/rimurut12x-droid/stopgap) · [Setae](https://setae.vercel.app/bots)

**Ready in this checkout:** shared response schema, mixed and empty sample responses, a matching position timeline, a read-only deployment inventory, the frontend strategy panel (STOPCARD-005) and the backend HTTP reader and grader (STOPCARD-002–004). Production stop counts still need a read against the deployed database.

## What the runner already records

| Question | Existing source | How to use it |
|---|---|---|
| What did this position plan at entry? | `positions.entry_cost_usd`, `stop_price`, `qty_raw`, token decimals and the buy fill’s modeled fee | Reconstruct the position’s planned loss at its original fixed stop. The book’s current sizing allowance can differ from this amount. |
| What triggered the exit? | Public `EXIT_TRIGGERED` journal row with `payload.reason = STOP`, `payload.price`, `at`, `seq` | Show the CoinGecko mark used by the engine and its decision time. A recent retained mark is eligible during a feed gap. The exact market crossing time is unknown. |
| Did the runner have difficulty quoting the sale? | Public `EXIT_RETRY` rows for this position | Count committed runner retries. A retry can represent a timeout, missing decimals or an unusable quote. The stored error cannot reliably distinguish all causes. |
| What could the whole position sell for in the paper model? | Sell fill’s raw token input and USDC output, modeled fee and time, plus `EXIT_FILLED` and position proceeds | Show the recorded full-size Jupiter quote, net paper proceeds and elapsed time since the engine trigger. Paper fills have no swap signature. |
| Can someone inspect the evidence? | Existing position detail, public journal, UTC daily proofs and verifier | Link public event sequence numbers and their UTC days. The daily proof covers journal rows. Some inputs to the scorecard, including the stored stop and modeled buy fee, live in database tables outside the sealed events. |

B21 lets a wallet move the stop of its own open alert position. The scorecard grades public paper positions only, whose stops stay as set at entry, so a moved stop never reaches it. If the scorecard ever covers alert positions, a moved stop would need its own grade against the stop in force at the trigger.

The existing position API rounds dollar amounts and omits raw quote amounts. The frontend’s generic position adapter also collapses closing into open and its detail cache keeps fills. The existing frontend’s exit-plan helper also derives a stop from display entry and current strategy settings. Read the original stored stop from this contract. The backend grades raw records once and sends the result. [Paper entry and exit](../src/execution/paper.ts) · [Trigger evaluation](../src/positions/manager.ts) · [Position API](../src/api/routes/positions.ts) · [Dashboard adapter](../../src/lib/lab/api.ts) · [Exit-plan helper](../../src/lib/lab/plan.ts) · [Data source](../../src/lib/lab/source.ts)

## First request to the backend owner

Run the [inventory](examples/stop-scorecard-inventory.sql) on the database used by the running paper engine. From the deployed checkout’s `backend/` directory, using the existing Compose service:

```sh
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -X -v ON_ERROR_STOP=1 -U ltl -d ltl < docs/examples/stop-scorecard-inventory.sql
```

If the VM checkout predates this handoff, paste the SQL into an existing read-only production session. Return the three per-book result rows, the verified public API base URL, and the public position-detail JSON for one candidate if present. The inventory reports entry and stop counts, latest run, closes, still-closing positions, retries and missing basic evidence. Candidate IDs are leads for reconciliation. An empty cohort is a valid result. The 10 December run log establishes three paper entries and two entry rejections, with no stop count reported. [Run log](WORKING-AGREEMENT.md)

## Backend implementation

1. Add `GET /api/books/:id/stop-scorecard` in the existing book routes. Reuse pagination and API errors. A known book returns 200 even with zero stops. An unknown book returns 404. Invalid pagination returns 400. Default to 50 rows, cap at 200, offset defaults to 0. The read requires PostgreSQL only.
2. Create a focused repository read beside `db/repos/position-reads.ts`. Start from the selected book’s `paper` positions with a null wallet, `exit_reason = 'STOP'` and status `closing` or `closed`. This includes stopped positions whose older event evidence is missing. Exclude trailing, time, manual and kill exits. Match journal by book and position and apply `publicJournalRows`. Apply the same public filter to the existing public detail event read before using it for drill-down. Preserve wallet-scoped access on its own routes.
3. Aggregate fills and journal events separately per position before joining them. Return one case per position, including cases with missing details. Read summary and page against a single database snapshot. Compute all-time totals, earliest known trigger and worst overrun across the whole book before slicing the page. Sort cases by `triggered_at DESC NULLS LAST, position_id ASC`. Rank worst by positive unrounded dollar overrun, then ascending position ID. Capture one UTC `as_of` from the injected clock. A single statement or a short read-only repeatable-read transaction suffices.
4. Add a pure grader using the existing Decimal money helpers. For a graded close require a unique STOP event with a valid mark and a unique later-in-sequence paper fill event, a valid quantity and cost, one matching buy and one full-size sell with the correct token and USDC mints. Check raw amounts, recorded fees, positive output, fill time, stored close, proceeds and PnL against the paper model. Timestamps can coincide. Conflicts, absent inputs, duplicate events or inverted dates make the closed case incomplete. Serialize sequence numbers with the existing safe conversion. [Money helpers](../src/lib/money.ts) · [Fill math](../src/execution/fill-math.ts) · [Journal visibility](../src/journal/journal.ts)

### Grading a fixed stop

Let `Q` be the UI quantity converted from raw tokens and decimals, `C` the fee-inclusive entry cost and `S` the fixed stop stored at entry. Method `paper-fixed-stop-v1` uses the **modeled fee saved on the buy** as the estimate for a future exit fee. This preserves the assumption available at entry even if fees change before the sell. The stored sell fee applies to the observed exit.

| Output | Formula |
|---|---|
| Planned net proceeds | `Q × S − modeled buy fee` |
| Planned loss | `C − planned net proceeds` |
| Recorded net proceeds | `sell.out_amount_raw / 1,000,000 − modeled sell fee` |
| Paper loss | `C − recorded net proceeds` |
| Signed overrun (`shortfall_usd`) | `planned net proceeds − recorded net proceeds` |
| Overrun as % of entry | `100 × signed overrun / C` |
| Trigger to recorded paper fill | `sell.at − STOP event.at` in milliseconds |

Positive overrun means the loss exceeded the plan. Zero or negative means within budget. This metric includes the trigger mark’s move past the stop, the quoted sale and any fee change. It cannot attribute the entire difference to slippage. Grade before rounding. Return USD with `fmtUsd`, prices with `fmtPrice`, percentages to two decimals, and raw USDC as an integer string. The frontend uses the returned grade even when a small positive overrun rounds to zero cents.

### Counts and evidence states

| Record | Public meaning |
|---|---|
| `closing` | `outcome.state = unresolved`. Return available trigger/plan fields and committed retry count. Final proceeds, elapsed-to-fill and grade are absent. |
| Closed with reconcilable evidence | `outcome.state = resolved`. Supply the grade, proceeds, timing and fill sequence. |
| Closed with missing or inconsistent evidence | `outcome.state = incomplete`. Include the position in closed totals, omit the grade and amounts that depend on an observed result. |

`summary.closed` counts **all closed stops**, including incomplete records. Thus `triggered = closed + unresolved` and `closed = within_budget + over_budget + incomplete`. In the UI label these totals “Closed” and “Still closing.” Report “within budget” out of **graded closes** (`within_budget + over_budget`). Show the count before the percentage. With zero graded closes, show “No graded exits yet.” `first_trigger_at` is the earliest known STOP event time and can be null. `worst_over_budget` is null when no graded exit exceeded plan. Unknown fields stay null and missing or ambiguous trigger identity yields no sequence link.

## Frontend pickup

Start in [StrategyDetail](../../src/components/lab/Strategies.tsx). Put **Fixed-stop outcomes** alongside the existing exit plan. Use the existing Follow action. The sample contract is ready for this work while the backend owner implements the route. [Shared schema and inferred types](../src/contract/schemas.ts) · [Mixed sample](../src/contract/fixtures/stop-scorecard.json) · [Empty sample](../src/contract/fixtures/stop-scorecard-empty.json) · [Matching sample timeline](../src/contract/fixtures/stop-position-detail.json)

1. Extend the existing Lab API client with a typed book request validated by `stopScorecardSchema` from `@lab-contract/schemas`. Scope loading, paging and errors to the selected book, cancel superseded requests, and refresh on the existing 30-second cadence while visible. A closing position can accrue retries without a new status event. Preserve the last successful read with its timestamp on refresh errors.
2. Show the book, first recorded trigger date, data timestamp, graded fraction, still closing, incomplete and largest overrun. The sample has 4 stops, 3 closed, 1 still closing, 1 incomplete and **1 of 2 graded exits within budget**. Live mode with zero cases, initial loading and a failed live request each need a distinct state. Use fixtures only in visibly labeled sample mode. Keep the mixed sample scoped to Trending Control. Give the other sample books an empty card with their own ID.
3. Read the entire graded case from `summary.worst_over_budget`, even when it falls outside the current page. Fetch its event timeline by position ID. The sample timeline belongs to the mixed fixture and is absent from the generic sample positions list. Use its matching detail directly in sample mode and fetch live `/api/positions/:id` on demand in live mode. Retain `events` and select public timestamps and sequence IDs. The position panel currently looks up the ID in its loaded list, so an out-of-page ID needs a detail fetch or a scorecard-owned panel. Keep the panel usable with partial evidence.
4. Walk through entry cost and fixed stop → trigger mark and time → recorded retries → net paper proceeds and overrun. For the sample case, planned loss was **$10.01** on a $100 entry. Jupiter returned **$87.00** gross for the full position. After a $0.02 modeled exit fee, the **$13.02** paper loss was **$3.01 over budget**. The runner recorded one retry and the fill 33 seconds after the trigger. Use “under $0.01 over budget” when the boolean grade signals a sub-cent overrun.
5. For live events, identify their UTC days separately if the stop spans midnight. Reuse the Proofs view to show the day and seq, status, and existing posted Memo link when available. If providing a deep link to a selected day, add its query handling to that view. Current-day or unposted evidence can still show the journal timeline. Sample events have no chain proof. [Proofs data source](../../src/lib/lab/proofs.ts)

## Delivery and demo

**Backend owner:** return the inventory and one example first. Then implement the reader, grader and detail visibility check and pass STOPCARD-002–004. Share the deployed URL, one empty or populated real card and its matching detail. The existing runner already collects the v1 inputs. No migration, new provider call or trading-rule change is required for the read path.

**Frontend agent:** implement the strategy panel and timeline using STOPCARD-001 fixtures, then switch its live adapter to the owner’s endpoint. Pass STOPCARD-005 for sparse data, pending exits, errors and navigation. In sample mode, keep these examples explicitly dated because the existing dashboard also has older fixtures.

**Demo choice:** if a graded real case exists, show its actual budget, observed quote, overrun and evidence, then the existing Follow action. If there are only unresolved stops, show the real trigger, retries and last update. If there are no stops, show the live empty state and open a separately labeled sample walkthrough. Keep structured retry causes and sealing more entry-time inputs for a later version. [Acceptance tests](07-TDD.md#stop-scorecard-tests)
