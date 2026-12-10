# B16 — Telegram channel alerts

**When:** Day 3 (12 Dec) · **Owner:** backend · **Depends on:** B15 · **Checklist:** TG-001–009

Create a bot with @BotFather and a public channel, add the bot as an admin, and put `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/03-Contracts.md §4.4.

Goal: post paper and auto buys, sells and brakes, plus kill-switch changes and proofs, to a public Telegram channel without blocking trading. Alert activity stays private.

Build:
1. backend/src/telegram/messages.ts: one function per public template in backend/docs/03 §4.4, exact text and HTML-escaped values. Omit wallet addresses and the signal template.
2. backend/src/telegram/notifier.ts: createNotifier({ env, http, clock, log }) → notify(event) that enqueues; a worker sends at most 20 per minute; the queue is capped at 200 (drop the oldest and log); errors are logged and never thrown. No token means a no-op notifier.
3. Wire paper and auto fills, exits, brakes, kill-switch changes and proofs to the real notifier in main.ts. Enqueue after commit. Verify logs with sanitizeSourceError, respect Telegram's retry_after, and stop delivery within 5 seconds on shutdown. Any time displayed in a message comes from the injected clock or event.

TDD, in order: TG-001–004 (unit, fake fetch, FakeClock), then TG-005–009 for redaction, privacy, 429, shutdown and post-commit delivery.

Done when: IDs pass and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- Restart the server. The next paper buy shows up in the channel.
- Commit `B16`.
