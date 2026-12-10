import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { brakeMessage, buyMessage, killSwitchMessage, proofMessage, sellMessage } from '../../src/telegram/messages.js';
import { createNotifier, type TelegramEvent } from '../../src/telegram/notifier.js';
import { FakeClock } from '../fakes/fake-clock.js';

const start = new Date('2026-12-10T16:45:17Z');
const fakeToken = '12345:fake-telegram-test-value';
const trade = { book: 'Calm & <Rise>', symbol: `A"B'C`, mode: 'paper' } as const;
const buy = { type: 'buy', ...trade, cost: '25.00', price: '0.0012', stop: '0.00108', impact: '-0.12' } as const;
const sell = { type: 'sell', ...trade, reason: 'STOP', pnl: '-2.50', pnlPct: '-10.00' } as const;
const brake = { type: 'brake', book: trade.book, mode: 'auto', realized: '-6.00', limit: '5.00' } as const;
const kill = { type: 'kill-switch', on: true } as const;
const ok = () => Response.json({ ok: true, result: { message_id: 1 } });

function fixture({ TELEGRAM_BOT_TOKEN = fakeToken, TELEGRAM_CHAT_ID = '@test-channel' } = {}) {
  const clock = new FakeClock(start);
  const fetch = vi.fn<typeof globalThis.fetch>(async () => ok());
  const log = vi.fn();
  const { notify, stop } = createNotifier({ env: { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID }, http: { fetch }, clock, log });
  const advance = (ms: number) => {
    clock.advance(ms);
    return vi.advanceTimersByTimeAsync(ms);
  };
  const body = (index: number) => JSON.parse(String(fetch.mock.calls[index]?.[1]?.body));
  return { notify, stop, fetch, log, advance, body };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('TG-001 renders the exact public templates and escapes every substituted value', () => {
  expect(buyMessage(buy)).toBe('🟢 <b>Calm &amp; &lt;Rise&gt;</b> BUY A&quot;B&#39;C · $25.00 at 0.0012 · stop 0.00108 · impact -0.12%  [paper]');
  expect(sellMessage(sell)).toBe('🔴 <b>Calm &amp; &lt;Rise&gt;</b> SELL A&quot;B&#39;C · STOP · PnL $-2.50 (-10.00%)  [paper]');
  expect(brakeMessage(brake)).toBe('⛔ <b>Calm &amp; &lt;Rise&gt;</b> daily loss brake: $-6.00 today, limit $5.00');
  expect(killSwitchMessage(kill)).toBe('🛑 Kill switch ON');
  expect(killSwitchMessage({ on: false })).toBe('🛑 Kill switch OFF');
  expect(proofMessage({ day: '2026-12-09', sha256: '0123456789abcdef'.repeat(4), sig: 'Sol&Sig' }))
    .toBe('🧾 Proof for 2026-12-09: 0123456789ab · https://solscan.io/tx/Sol&amp;Sig');
  expect(sellMessage({ ...sell, pnl: '<pnl>', pnlPct: '<pct>', reason: '<reason>' }))
    .toContain('· &lt;reason&gt; · PnL $&lt;pnl&gt; (&lt;pct&gt;%)');
  expect(buyMessage({ ...buy, cost: '<cost>', price: '<price>', stop: '<stop>', impact: '<impact>' }))
    .toContain('$&lt;cost&gt; at &lt;price&gt; · stop &lt;stop&gt; · impact &lt;impact&gt;%');
});

it('TG-002 enqueues immediately, keeps the newest 200 and sends at most 20 in a rolling minute', async () => {
  const { notify, stop, fetch, body, advance, log } = fixture();
  for (let index = 0; index < 203; index++) {
    expect(notify({ ...buy, symbol: `TOKEN-${index}` })).toBeUndefined();
  }
  expect(fetch).not.toHaveBeenCalled();
  await advance(0);
  expect(fetch).toHaveBeenCalledTimes(20);
  expect(fetch.mock.calls[0]?.[0]).toBe(`https://api.telegram.org/bot${fakeToken}/sendMessage`);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', redirect: 'error' });
  expect(body(0)).toEqual({
    chat_id: '@test-channel', text: buyMessage({ ...buy, symbol: 'TOKEN-3' }),
    parse_mode: 'HTML', disable_web_page_preview: true,
  });
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ dropped: 3 }), expect.any(String));
  await advance(59_999);
  expect(fetch).toHaveBeenCalledTimes(20);
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(40);
  expect(body(39).text).toContain('BUY TOKEN-42 ');
  stop();
});

it('TG-003 logs a send failure and continues with the next message', async () => {
  const { notify, stop, fetch, advance, log, body } = fixture();
  fetch.mockRejectedValueOnce(new Error('network offline'));
  expect(() => notify(buy)).not.toThrow();
  notify(kill);
  await advance(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(log.mock.calls)).toContain('Telegram');
  expect(body(1).text).toBe('🛑 Kill switch ON');
  stop();
});

it('TG-004 is a no-op with no token or no chat', async () => {
  for (const env of [{ TELEGRAM_BOT_TOKEN: '' }, { TELEGRAM_CHAT_ID: '' }]) {
    const { notify, stop, fetch, advance, log } = fixture(env);
    notify(kill);
    await advance(60_000);
    expect(fetch).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    stop();
  }
});

it('TG-005 logs neither the bot URL nor its token when the transport includes both in an error', async () => {
  const { notify, stop, fetch, advance, log } = fixture();
  const encodedToken = encodeURIComponent(fakeToken);
  const lowercaseEscape = encodedToken.replace('%3A', '%3a');
  fetch.mockImplementationOnce(async (url) => {
    throw new Error(`offline ${url} credential ${fakeToken} escaped ${encodedToken} or ${lowercaseEscape}`);
  });
  notify(kill);
  await advance(0);
  const logged = JSON.stringify(log.mock.calls);
  expect(log).toHaveBeenCalledTimes(1);
  expect(logged).not.toContain(fakeToken);
  expect(logged).not.toContain(encodedToken);
  expect(logged).not.toContain(lowercaseEscape);
  expect(logged).not.toContain('api.telegram.org');
  expect(logged).not.toContain('sendMessage');
  stop();
});

it('TG-006 drops alert fills, exits, brakes and signals and never renders a wallet field', async () => {
  const { notify, stop, fetch, advance, body } = fixture();
  const wallet = 'private-wallet-address';
  notify({ ...buy, mode: 'alert' });
  notify({ ...sell, mode: 'alert' });
  notify({ ...brake, mode: 'alert' });
  notify({ type: 'signal', mode: 'alert', wallet } as unknown as TelegramEvent);
  const auto = { ...buy, mode: 'auto' as const, wallet };
  notify(auto);
  await advance(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(body(0).text).toBe(buyMessage(auto));
  expect(body(0).text).not.toContain(wallet);
  stop();
});

it('TG-007 waits for Telegram retry_after and retries before sending the next queued message', async () => {
  const { notify, stop, fetch, advance, body, log } = fixture();
  fetch.mockResolvedValueOnce(Response.json({ ok: false, parameters: { retry_after: 7 } }, { status: 429 }));
  notify(buy);
  notify(sell);
  await advance(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledTimes(1);
  await advance(6_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(body(1)).toEqual(body(0));
  expect(body(2).text).toBe(sellMessage(sell));
  stop();
});

it('TG-008 aborts a stuck send and drops queued messages on shutdown', async () => {
  const { notify, stop, fetch, advance, log } = fixture();
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  notify(buy);
  notify(sell);
  await advance(0);
  const signal = fetch.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  await stop();
  expect(signal?.aborted).toBe(true);
  notify(kill);
  await advance(60_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});
