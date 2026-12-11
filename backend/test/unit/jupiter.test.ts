import { readFileSync } from 'node:fs';
import { Decimal } from 'decimal.js';
import { expect, it, vi } from 'vitest';
import { loadJupiterRpcEnv } from '../../src/config/env.js';
import { createJupiter, normalizeImpact } from '../../src/data/jupiter/client.js';
import { ExecuteTimeoutError, ExternalDataError } from '../../src/lib/errors.js';
import { getJson, postJson, type HttpOptions, type PostJsonOptions } from '../../src/lib/http.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';

function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`../fixtures/jupiter/${name}.json`, import.meta.url), 'utf8'));
}

const quoteArgs = { inputMint: 'input-mint', outputMint: 'output-mint', amountRaw: '25000000', slippageBps: 100 };
const executeArgs = { requestId: 'fixture-order-percent', signedTransactionBase64: 'AQIDBA==' };

function harness(respond: typeof globalThis.fetch = async () => Response.json(fixture('order-percent')), key?: string) {
  const fetch = vi.fn(respond);
  const limiter = { take: vi.fn(async () => {}) };
  const onOk = vi.fn();
  const onError = vi.fn();
  const env = { JUPITER_BASE_URL: 'https://example.invalid/custom/v2/', JUPITER_API_KEY: key };
  const sleep = async () => {};
  const jup = createJupiter({
    env, limiter, onOk, onError,
    http: {
      getJson: (url: string, options: HttpOptions) => getJson(url, { ...options, fetch, sleep }),
      postJson: (url: string, body: unknown, options: PostJsonOptions) => postJson(url, body, { ...options, fetch, sleep }),
    },
  });
  return { jup, fetch, limiter, onOk, onError };
}

it('JUP-001 builds the order URL and sends the configured API key in a header', async () => {
  const { jup, fetch, limiter, onOk, onError } = harness(undefined, 'fixture-only');
  await jup.quote({ ...quoteArgs, taker: 'test-wallet' });

  const [request, init] = fetch.mock.calls[0]!;
  const url = new URL(String(request));
  expect(url.origin + url.pathname).toBe('https://example.invalid/custom/v2/order');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    inputMint: 'input-mint', outputMint: 'output-mint', amount: '25000000', slippageBps: '100', taker: 'test-wallet',
  });
  expect(new Headers(init?.headers).get('x-api-key')).toBe('fixture-only');
  expect(init?.redirect).toBe('manual');
  expect(limiter.take).toHaveBeenCalledOnce();
  expect(onOk).toHaveBeenCalledWith('jupiter');
  expect(onError).not.toHaveBeenCalled();
});

it('JUP-001 throttles quote retries and omits the taker and key when absent', async () => {
  let attempts = 0;
  const { jup, fetch, limiter } = harness(async () => {
    attempts++;
    return attempts === 1 ? new Response(null, { status: 429 }) : Response.json(fixture('order-percent'));
  });
  await jup.quote(quoteArgs);

  expect(limiter.take).toHaveBeenCalledTimes(2);
  for (const [request, init] of fetch.mock.calls) {
    expect(new URL(String(request)).searchParams.has('taker')).toBe(false);
    expect(new Headers(init?.headers).has('x-api-key')).toBe(false);
  }
});

it('JUP-001 loads the smoke config independently with the unauthenticated default rate', () => {
  const url = 'https://rpc.example.invalid';
  expect(loadJupiterRpcEnv({ SOLANA_RPC_URL: url, JUP_RATE_PER_SEC: '3' })).toEqual({
    SOLANA_RPC_URL: url, JUPITER_BASE_URL: 'https://api.jup.ag/swap/v2', JUP_RATE_PER_SEC: 0.5,
  });
  expect(loadJupiterRpcEnv({ SOLANA_RPC_URL: url, JUPITER_API_KEY: 'fixture-only', JUP_RATE_PER_SEC: '3' }))
    .toMatchObject({ JUP_RATE_PER_SEC: 3 });
});

it.each(['order-percent', 'order-ratio'])('JUP-002 normalizes the impact in %s to a Decimal percent', async (name) => {
  const { jup } = harness(async () => Response.json(fixture(name)));
  const result = await jup.quote(quoteArgs);

  expect(result).toMatchObject({ inAmountRaw: '25000000', outAmountRaw: '120000000000' });
  expect(result.priceImpactPct).toBeInstanceOf(Decimal);
  expect(result.priceImpactPct.toFixed()).toBe('-0.12');
});

it('JUP-002 uses field units regardless of magnitude and prefers the current field', async () => {
  expect(normalizeImpact('0.12', 'priceImpact').toFixed()).toBe('0.12');
  expect(normalizeImpact(1, 'priceImpactPct').toFixed()).toBe('100');
  expect(normalizeImpact('0.12%', 'priceImpactPct').toFixed()).toBe('0.12');
  const { jup } = harness(async () => Response.json({ ...fixture('order-ratio'), priceImpact: 0 }));
  expect((await jup.quote(quoteArgs)).priceImpactPct.toFixed()).toBe('0');
});

it.each([{ priceImpact: 'NaN' }, { priceImpact: null }, { inAmount: 25 }])(
  'JUP-002 rejects malformed order fields %j and reports a source error', async (fields) => {
    const { jup, onOk, onError } = harness(async () => Response.json({ ...fixture('order-percent'), ...fields }));
    await expect(jup.quote(quoteArgs)).rejects.toBeInstanceOf(ExternalDataError);
    expect(onOk).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('jupiter', expect.stringContaining('schema'));
  },
);

it('JUP-003 exposes built transactions only for orders with a taker', async () => {
  const { jup } = harness(async () => Response.json(fixture('order-ratio')));
  expect((await jup.quote(quoteArgs)).transactionBase64).toBeNull();
  expect((await jup.quote({ ...quoteArgs, taker: 'test-wallet' })).transactionBase64).toBe('AQIDBA==');

  const empty = harness(async () => Response.json({ ...fixture('order-ratio'), transaction: '' }));
  expect((await empty.jup.quote({ ...quoteArgs, taker: 'test-wallet' })).transactionBase64).toBeNull();
});

it('JUP-003 rejects a transaction string that is not base64', async () => {
  const { jup } = harness(async () => Response.json({ ...fixture('order-ratio'), transaction: 'invalid?' }));
  await expect(jup.quote({ ...quoteArgs, taker: 'test-wallet' })).rejects.toBeInstanceOf(ExternalDataError);
});

it('JUP-004 posts the exact execute payload and maps a successful result', async () => {
  const response = fixture('execute-success');
  const { jup, fetch, limiter, onOk } = harness(async () => Response.json(response), 'fixture-only');
  await expect(jup.execute(executeArgs)).resolves.toEqual({
    status: 'Success', signature: response.signature, inputAmountRaw: '25000000', outputAmountRaw: '119990000000', error: null,
  });

  expect(fetch).toHaveBeenCalledOnce();
  const [request, init] = fetch.mock.calls[0]!;
  expect(String(request)).toBe('https://example.invalid/custom/v2/execute');
  expect(init?.method).toBe('POST');
  expect(new Headers(init?.headers).get('x-api-key')).toBe('fixture-only');
  expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  expect(JSON.parse(String(init?.body))).toEqual({ requestId: executeArgs.requestId, signedTransaction: 'AQIDBA==' });
  expect(limiter.take).toHaveBeenCalledOnce();
  expect(onOk).toHaveBeenCalledWith('jupiter');
});

it('JUP-004 maps a valid Failed response separately from source errors', async () => {
  const { jup, onOk, onError } = harness(async () => Response.json(fixture('execute-failed')));
  await expect(jup.execute(executeArgs)).resolves.toEqual({
    status: 'Failed', signature: null, inputAmountRaw: null, outputAmountRaw: null, error: 'Transaction expired',
  });
  expect(onOk).toHaveBeenCalledWith('jupiter');
  expect(onError).not.toHaveBeenCalled();
});

it('JUP-004 leaves omitted result amounts null for the caller to fall back to the quote', async () => {
  const { status, signature } = fixture('execute-success');
  const { jup } = harness(async () => Response.json({ status, signature }));
  await expect(jup.execute(executeArgs)).resolves.toMatchObject({ inputAmountRaw: null, outputAmountRaw: null });
});

it('JUP-004 rejects a malformed execute response', async () => {
  const { jup, onError } = harness(async () => Response.json({ status: 'Unknown' }));
  await expect(jup.execute(executeArgs)).rejects.toBeInstanceOf(ExternalDataError);
  expect(onError).toHaveBeenCalledWith('jupiter', expect.stringContaining('schema'));
});

it.each([429, 503])('JUP-004 never retries an HTTP %d from execute', async (status) => {
  const { jup, fetch } = harness(async () => new Response(null, { status }));
  await expect(jup.execute(executeArgs)).rejects.toBeInstanceOf(ExternalDataError);
  expect(fetch).toHaveBeenCalledOnce();
});

it('JUP-004 never retries a network error from execute', async () => {
  const { jup, fetch } = harness(async () => { throw new TypeError('network error'); });
  await expect(jup.execute(executeArgs)).rejects.toBeInstanceOf(ExternalDataError);
  expect(fetch).toHaveBeenCalledOnce();
});

it('JUP-005 turns the HTTP timeout into an ExecuteTimeoutError without retrying', async () => {
  vi.useFakeTimers();
  try {
    const { jup, fetch, onError } = harness(async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    }));
    const result = expect(jup.execute(executeArgs)).rejects.toBeInstanceOf(ExecuteTimeoutError);
    await vi.runAllTimersAsync();
    await result;
    expect(fetch).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('jupiter', expect.stringContaining('timed out'));
  } finally {
    vi.useRealTimers();
  }
});

it('JUP-005 keeps an aborted submission distinguishable when the health callback throws', async () => {
  const { jup, fetch, onError } = harness(async () => { throw new DOMException('aborted', 'AbortError'); });
  onError.mockRejectedValueOnce(new Error('reporting unavailable'));
  await expect(jup.execute(executeArgs)).rejects.toBeInstanceOf(ExecuteTimeoutError);
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  ['priceImpact', -0.8, '-0.8', '0.8'],
  ['priceImpactPct', '-0.008', '-0.8', '0.8'],
  ['priceImpactPct', '0.5%', '0.5', '0'],
  ['priceImpact', 0, '0', '0'],
] as const)('JUP-006 converts %s %s to signed %s and adverse %s', async (field, raw, signed, adverse) => {
  const order = fixture('order-percent');
  delete order.priceImpact;
  const { jup } = harness(async () => Response.json({ ...order, [field]: raw }));
  const quote = await jup.quote(quoteArgs);

  expect(quote.priceImpactPct.toFixed()).toBe(signed);
  expect(quote.adverseImpactPct).toBeInstanceOf(Decimal);
  expect(quote.adverseImpactPct.toFixed()).toBe(adverse);
});

it.each([
  ['order-smoke-usdc-bonk-1', '-0.1576', '0.1576'],
  ['order-smoke-usdc-bonk-2', '0.1320', '0.0000'],
] as const)('JUP-006 preserves signed and adverse impact from %s', async (name, signed, adverse) => {
  const response = { ...fixture('order-percent'), ...fixture(name) };
  const { jup } = harness(async () => Response.json(response));
  const quote = await jup.quote(quoteArgs);

  expect(quote.priceImpactPct.toFixed()).toBe(String(response.priceImpact));
  expect(quote.priceImpactPct.toFixed(4)).toBe(signed);
  expect(quote.adverseImpactPct.toFixed(4)).toBe(adverse);

  delete response.priceImpact;
  const legacyQuote = await jup.quote(quoteArgs);
  expect(legacyQuote.priceImpactPct.toFixed(4)).toBe(signed);
  expect(legacyQuote.adverseImpactPct.toFixed(4)).toBe(adverse);
});

it('JUP-006 derives adverse impact for a custom fake Jupiter quote', async () => {
  const jup = createFakeJupiter({ quote: { priceImpactPct: new Decimal('-0.8') } });
  const quote = await jup.quote(quoteArgs);

  expect(quote.priceImpactPct.toFixed()).toBe('-0.8');
  expect(quote.adverseImpactPct.toFixed()).toBe('0.8');
});
