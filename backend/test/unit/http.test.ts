import { expect, it, vi } from 'vitest';
import { getJson, HttpError, postJson } from '../../src/lib/http.js';

const url = 'https://api.example.invalid/data';

it('LIB-004 retries 429 and 5xx responses and honors Retry-After seconds', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response('rate limited', { status: 429, headers: { 'Retry-After': '3' } }))
    .mockResolvedValueOnce(new Response('unavailable', { status: 503, headers: { 'Retry-After': '0' } }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const sleep = vi.fn(async () => {});
  const headers = { Accept: 'application/json' };

  await expect(getJson(url, { fetch, sleep, headers })).resolves.toEqual({ ok: true });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenNthCalledWith(1, url, expect.objectContaining({ method: 'GET', headers }));
  expect(sleep.mock.calls).toEqual([[3_000], [1_000]]);
});

it('LIB-004 backs off from 500 ms on successive transport errors', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new TypeError('network unavailable'))
    .mockRejectedValueOnce(new Error('connection reset'))
    .mockResolvedValueOnce(new Response('unavailable', { status: 500, headers: { 'Retry-After': 'invalid' } }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const sleep = vi.fn(async () => {});

  await expect(getJson(url, { fetch, sleep, retries: 3 })).resolves.toEqual({ ok: true });
  expect(sleep.mock.calls).toEqual([[500], [1_000], [2_000]]);
});

it('LIB-004 throws an HttpError with a bounded body and does not retry other 4xx', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(`${'x'.repeat(500)}discarded`, { status: 404 }),
  );
  const sleep = vi.fn(async () => {});

  const error = await getJson(url, { fetch, sleep }).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(HttpError);
  expect(error).toMatchObject({ status: 404, body: 'x'.repeat(500) });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it('LIB-004 throws the final HTTP response after exhausting the retry budget', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response('first response', { status: 502 }))
    .mockResolvedValueOnce(new Response('last response', { status: 503 }));
  const sleep = vi.fn(async () => {});

  await expect(getJson(url, { fetch, sleep, retries: 1 }))
    .rejects.toMatchObject({ name: 'HttpError', status: 503, body: 'last response' });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(sleep).toHaveBeenCalledExactlyOnceWith(500);
});

it('LIB-004 allows two retries by default and preserves the final transport error', async () => {
  const failure = new TypeError('network unavailable');
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(failure);
  const sleep = vi.fn(async () => {});

  await expect(getJson(url, { fetch, sleep })).rejects.toBe(failure);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(sleep.mock.calls).toEqual([[500], [1_000]]);
});

it('LIB-004 does not retry malformed JSON from a successful response', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('not JSON'));
  const sleep = vi.fn(async () => {});

  await expect(getJson(url, { fetch, sleep })).rejects.toBeInstanceOf(SyntaxError);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it('LIB-004 aborts fetch at the default timeout', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    const sleep = vi.fn(async () => {});

    const result = getJson(url, { fetch, sleep });
    const rejection = expect(result).rejects.toMatchObject({ name: 'TimeoutError' });
    const signal = fetch.mock.calls[0]?.[1]?.signal;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
    expect(signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('LIB-004 applies a custom timeout to the response body', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => new Response(new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true });
      },
    })));

    const result = getJson(url, { fetch, timeoutMs: 25 });
    const rejection = expect(result).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(25);
    await rejection;
  } finally {
    vi.useRealTimers();
  }
});

it.each([429, 503])('LIB-005 does not retry POST on HTTP %i without opt-in', async (status) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response('try later', { status }),
  );
  const sleep = vi.fn(async () => {});

  await expect(postJson(url, { amount: '5' }, { fetch, sleep, retries: 3 }))
    .rejects.toMatchObject({ name: 'HttpError', status, body: 'try later' });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it('LIB-005 does not retry a POST transport failure without opt-in', async () => {
  const failure = new TypeError('connection reset');
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(failure);
  const sleep = vi.fn(async () => {});

  await expect(postJson(url, { amount: '5' }, { fetch, sleep, retryPost: false })).rejects.toBe(failure);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it('LIB-005 retries a POST with explicit opt-in and sends the same JSON and headers', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response('rate limited', { status: 429, headers: { 'Retry-After': '2' } }))
    .mockResolvedValueOnce(Response.json({ accepted: true }));
  const sleep = vi.fn(async () => {});

  await expect(postJson(url, { amount: '5' }, {
    fetch, sleep, retryPost: true, headers: { 'X-Fixture': 'example' },
  })).resolves.toEqual({ accepted: true });
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [requestUrl, init] of fetch.mock.calls) {
    expect(requestUrl).toBe(url);
    expect(init).toMatchObject({ method: 'POST', body: '{"amount":"5"}' });
    const headers = new Headers(init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Fixture')).toBe('example');
  }
  expect(sleep).toHaveBeenCalledExactlyOnceWith(2_000);
});
