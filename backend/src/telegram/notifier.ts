import { z } from 'zod';
import type { Env } from '../config/env.js';
import { sanitizeSourceError } from '../data/health.js';
import type { Clock } from '../lib/clock.js';
import type { EntryMode } from '../risk/limits.js';
import { brakeMessage, buyMessage, killSwitchMessage, proofMessage, sellMessage } from './messages.js';

type TradeNotice<F> = Omit<F, 'mode'> & { mode: EntryMode };

export type TelegramEvent =
  | ({ type: 'buy' } & TradeNotice<Parameters<typeof buyMessage>[0]>)
  | ({ type: 'sell' } & TradeNotice<Parameters<typeof sellMessage>[0]>)
  | ({ type: 'brake'; mode: EntryMode } & Parameters<typeof brakeMessage>[0])
  | ({ type: 'kill-switch' } & Parameters<typeof killSwitchMessage>[0])
  | ({ type: 'proof' } & Parameters<typeof proofMessage>[0]);

type NotifierOptions = {
  env: Pick<Env, 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID'>;
  http: { fetch: typeof globalThis.fetch };
  clock: Clock;
  log: (fields: { error?: string; dropped?: number }, message: string) => void;
};

type Notifier = { enabled: boolean; notify(event: TelegramEvent): void; stop(): void };

const minuteMs = 60_000;
const maxAttempts = 20;
const maxQueued = 200;
const requestTimeoutMs = 5_000;
const maxTimerMs = 2_147_483_647;

const responseSchema = z.object({
  ok: z.boolean(),
  parameters: z.object({ retry_after: z.number().int().nonnegative().optional() }).optional(),
});

function isPublic(event: TelegramEvent): boolean {
  switch (event.type) {
    case 'buy':
    case 'sell':
    case 'brake':
      return event.mode === 'paper' || event.mode === 'auto';
    case 'kill-switch':
    case 'proof':
      return true;
    default:
      return false;
  }
}

function render(event: TelegramEvent) {
  switch (event.type) {
    case 'buy': return buyMessage(event);
    case 'sell': return sellMessage(event);
    case 'brake': return brakeMessage(event);
    case 'kill-switch': return killSwitchMessage(event);
    case 'proof': return proofMessage(event);
  }
}

export function createNotifier({ env, http, clock, log }: NotifierOptions): Notifier {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = env;
  if (!token || !chatId) return { enabled: false, notify: () => {}, stop: () => {} };

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const encodedToken = encodeURIComponent(token);
  const lowercaseEscapes = encodedToken.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase());
  const queue: TelegramEvent[] = [];
  const attempts: number[] = [];
  const shutdown = new AbortController();
  const now = () => clock.now().getTime();
  let wake: NodeJS.Timeout | undefined;
  let running = false;
  let retryNotBefore = -Infinity;
  let dropped = 0;

  const safeLog: NotifierOptions['log'] = (fields, message) => {
    try { log(fields, message); } catch { /* Delivery is best effort even if the logger fails. */ }
  };

  const logFailure = (error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown Telegram send error';
    const redacted = message.replaceAll(token, '[redacted-credential]')
      .replaceAll(encodedToken, '[redacted-credential]')
      .replaceAll(lowercaseEscapes, '[redacted-credential]');
    safeLog({ error: sanitizeSourceError(redacted) }, 'Telegram send failed');
  };

  function logDrop() {
    if (dropped++ > 0) return;
    queueMicrotask(() => {
      safeLog({ dropped }, 'Telegram queue dropped oldest messages');
      dropped = 0;
    });
  }

  function schedule(delay: number) {
    if (wake || running || !queue.length || shutdown.signal.aborted) return;
    wake = setTimeout(() => {
      wake = undefined;
      void drain().catch(logFailure);
    }, Math.min(delay, maxTimerMs));
    wake.unref();
  }

  async function request(event: TelegramEvent, signal: AbortSignal) {
    const response = await http.fetch(url, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: render(event), parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    signal.throwIfAborted();
    const throttled = response.status === 429;
    if (!response.ok && !throttled) {
      void response.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${response.status}`);
    }

    // If the body stalls, still respect the header or a cooldown before trying again.
    const header = response.headers.get('Retry-After');
    const headerMs = header && /^\d+$/.test(header) ? Number(header) * 1_000 : undefined;
    if (throttled) retryNotBefore = now() + (headerMs ?? minuteMs);
    const parsed = responseSchema.safeParse(await response.json().catch(() => null));
    signal.throwIfAborted();
    if (throttled) {
      const seconds = parsed.data?.parameters?.retry_after;
      return Math.max(headerMs ?? 0, seconds === undefined ? headerMs ?? minuteMs : seconds * 1_000);
    }
    if (!parsed.data?.ok) throw new Error('Telegram response did not confirm delivery');
  }

  async function send(event: TelegramEvent) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new Error('Telegram request timed out')), requestTimeoutMs);
    timer.unref();
    const signal = AbortSignal.any([shutdown.signal, timeout.signal]);
    let onAbort: () => void = () => {};
    try {
      const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
      });
      const retryMs = await Promise.race([request(event, signal), aborted]);
      if (retryMs === undefined || shutdown.signal.aborted) return;
      retryNotBefore = now() + retryMs;
      logFailure(new Error('HTTP 429'));
      if (queue.length === maxQueued) logDrop();
      else queue.unshift(event);
    } catch (error) {
      if (!shutdown.signal.aborted) logFailure(error);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async function drain() {
    running = true;
    let delay = 0;
    try {
      while (!shutdown.signal.aborted && queue.length) {
        const at = now();
        while (attempts[0] !== undefined && at - attempts[0] >= minuteMs) attempts.shift();
        const first = attempts[0];
        const next = Math.max(retryNotBefore, first !== undefined && attempts.length >= maxAttempts ? first + minuteMs : at);
        if (next > at) {
          delay = next - at;
          break;
        }
        const event = queue.shift()!;
        attempts.push(at);
        await send(event);
      }
    } finally {
      running = false;
    }
    schedule(delay);
  }

  return {
    enabled: true,
    notify(event: TelegramEvent) {
      if (shutdown.signal.aborted || !isPublic(event)) return;
      if (queue.length === maxQueued) {
        queue.shift();
        logDrop();
      }
      queue.push(event);
      schedule(0);
    },
    stop() {
      shutdown.abort();
      clearTimeout(wake);
      queue.length = 0;
    },
  };
}
