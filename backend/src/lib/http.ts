import { setTimeout as delay } from 'node:timers/promises';
import { HttpError } from './errors.js';

export { HttpError } from './errors.js';

export interface HttpOptions {
  headers?: HeadersInit;
  timeoutMs?: number;
  retries?: number;
  redirect?: RequestRedirect;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  beforeRetry?: () => Promise<void>;
}

export interface PostJsonOptions extends HttpOptions {
  retryPost?: boolean;
}

function retryAfterMs(response: Response): number {
  const seconds = response.headers.get('Retry-After');
  return seconds && /^\d+$/.test(seconds) ? Number(seconds) * 1_000 : 0;
}

async function requestJson<T>(
  url: string | URL,
  init: RequestInit,
  options: HttpOptions,
): Promise<T> {
  const { fetch = globalThis.fetch, sleep = delay, timeoutMs = 10_000, retries = 2, redirect, beforeRetry } = options;

  for (let attempt = 0; ; attempt++) {
    if (attempt > 0) await beforeRetry?.();
    const canRetry = attempt < retries;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException('HTTP request timed out', 'TimeoutError'));
    }, timeoutMs);

    let response: Response | undefined;
    let json: string | undefined;
    let retryDelay = 0;
    try {
      response = await fetch(url, { ...init, redirect, signal: controller.signal });
      if (response.ok) {
        json = await response.text();
      } else if (canRetry && (response.status === 429 || (response.status >= 500 && response.status < 600))) {
        retryDelay = retryAfterMs(response);
        await response.body?.cancel().catch(() => {});
      } else {
        throw new HttpError(response.status, await response.text());
      }
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!canRetry || (response && !response.ok)) throw error;
    } finally {
      clearTimeout(timer);
    }

    // Parsing errors are outside the transport retry path.
    if (json !== undefined) return JSON.parse(json) as T;
    await sleep(Math.max(500 * 2 ** attempt, retryDelay));
  }
}

export function getJson<T = unknown>(url: string | URL, options: HttpOptions = {}): Promise<T> {
  return requestJson<T>(url, { method: 'GET', headers: options.headers }, options);
}

export async function postJson<T = unknown>(
  url: string | URL,
  body: unknown,
  options: PostJsonOptions = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  return requestJson<T>(url, { method: 'POST', headers, body: JSON.stringify(body) }, {
    ...options,
    retries: options.retryPost === true ? options.retries : 0,
  });
}
