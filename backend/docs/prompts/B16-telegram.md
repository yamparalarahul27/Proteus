# B16 — Telegram channel alerts

**When:** Day 3 (12 Dec) · **Owner:** backend · **Depends on:** B15 · **Checklist:** TG-001…004

Create a bot with @BotFather and a public channel, add the bot as an admin, and put `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md §4.4.

Goal: buys, sells, signals, brake, kill switch and proofs are posted to a public Telegram channel without ever slowing or blocking trading.

Build:
1. backend/src/telegram/messages.ts: one function per template in backend/docs/03 §4.4, exact text, HTML-escaped values, wallet_short = first 4 + "…" + last 4.
2. backend/src/telegram/notifier.ts: createNotifier({ env, http, clock, log }) → notify(event) that enqueues; a worker sends at most 20 per minute; the queue is capped at 200 (drop the oldest and log); errors are logged and never thrown. No token means a no-op notifier.
3. Replace every injected notify stub (paper and alert and auto fills, exits, signals, brake, kill switch, proof) with the real notifier in main.ts.

TDD, in order: TG-001…TG-004 (unit, fake fetch, FakeClock).

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Restart the server. The next paper buy shows up in the channel.
- Commit `B16`.
