# B21: let a person move a real position's exits

Status: built in the backend and wired in the frontend. It goes live when the
backend is deployed and the frontend sets `NEXT_PUBLIC_LAB_USER_STOPS=on`.
The contract is in `backend/docs/03-Contracts.md` §2.2. The backend tests are
EXITS-B1 to EXITS-B5 in `backend/docs/07-TDD.md`.

## Why

The strategy sets a position's stop, the price where its trailing stop starts,
and its time limit when the position opens.

Proteus draws exits as price lines a person can drag: the stop loss under the
entry and the trail-start line above it. Each line shows its move and its
dollars.
- In Practice this works in the browser.
- On a real wallet position (mode `alert`), the backend watches the price and
  raises the sell signal, so it has to accept the move.

## Endpoint

`POST /api/me/positions/:id/exits`, with the wallet session (`Bearer`).

```json
{ "stop_move_pct": "-8.5", "trail_trigger_pct": null }
```

Both are percent moves from the position's `entry_price`, as decimal strings,
in steps of `user_exit_step_pct` (0.5). `trail_trigger_pct: null` keeps the
stored trail start. It must be `null` when the position has no trailing stop
or the trail is already armed.

Response `200`: the updated `Position`, which now carries its own
`trail_trigger_pct`.

## Rules and errors

| Case | Answer |
|---|---|
| No session | 401 `AUTH_FAILED` |
| Unknown position | 404 `NOT_FOUND` |
| Another wallet's, or a paper or auto position | 403 `FORBIDDEN` |
| Closing or closed | 409 `POSITION_NOT_OPEN` |
| Price older than `stale_after_sec` | 503 `UPSTREAM_UNAVAILABLE` |
| Stop more than `user_stop_floor_pct` (50) under entry | 400 `BAD_REQUEST` |
| Stop within `user_stop_gap_pct` (1) points of the price now | 400 `BAD_REQUEST` |
| Stop within `user_exit_gap_pct` (2) points of an unarmed trail start | 400 `BAD_REQUEST` |
| Trail start under `user_exit_gap_pct` (2) or over `user_trail_trigger_max_pct` (100) | 400 `BAD_REQUEST` |
| A trail start sent for an armed or absent trail, or a move that isn't a whole step | 400 `BAD_REQUEST` |

The stop may sit above entry, to keep a gain.

## What the backend does

- It locks the position row, so the move and the price check take turns.
- It stores `stop_price = entry_price × (1 + stop_move_pct / 100)` and the
  trail start.
- In the same transaction, it journals `EXITS_MOVED` with the old and new
  values. The entry is wallet-scoped, like all alert activity, so the public
  journal and the daily proof leave it out.
- It sends `position.updated` on the wallet's live channel.
- The next price check uses the new values. The time limit and `trail_pct`
  don't move.

The fixed-stop scorecard grades public paper positions only, so a moved alert
stop never reaches it.

## Turning it on

1. Deploy the backend with B21. Startup seeds the five new `user_*` settings.
2. Set `NEXT_PUBLIC_LAB_USER_STOPS=on` for the frontend and rebuild.

The Trade page's Exits panel then lets people drag and save. The client sends
the trail start only when it moved. Its call is `setExits` in
`src/lib/lab/wallet.ts`, tested in `tests/lab-exits.test.ts` (EXITS-007).
