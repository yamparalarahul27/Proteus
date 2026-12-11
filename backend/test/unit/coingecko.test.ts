import { readFileSync } from 'node:fs';
import { Decimal } from 'decimal.js';
import { expect, it, vi } from 'vitest';
import { loadCoinGeckoEnv } from '../../src/config/env.js';
import { createCoinGecko } from '../../src/data/coingecko/client.js';
import { formatSchemaIssue } from '../../src/data/coingecko/diagnostics.js';
import { ExternalDataError } from '../../src/lib/errors.js';
import { getJson, type HttpOptions } from '../../src/lib/http.js';
import { FakeClock } from '../fakes/fake-clock.js';

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/coingecko/${name}.json`, import.meta.url), 'utf8')) as unknown;
}

function harness(respond: (url: URL) => Response = () => Response.json(fixture('trending-pools'))) {
  const clock = new FakeClock(new Date('2026-01-02T12:00:00Z'));
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => respond(new URL(String(url))));
  const sleep = vi.fn(async () => {});
  const limiter = { take: vi.fn(async () => {}) };
  const onOk = vi.fn();
  const onError = vi.fn();
  const onSchemaIssue = vi.fn();
  const env = {
    COINGECKO_API_KEY: 'fixture-only',
    COINGECKO_BASE_URL: 'https://market.example.invalid/custom/v3/',
    CG_PRICE_BATCH: 2,
  };
  const cg = createCoinGecko({
    env,
    http: { getJson: (url: string, opts: HttpOptions) => getJson(url, { ...opts, fetch, sleep }) },
    limiter,
    clock,
    onOk,
    onError,
    onSchemaIssue,
  });
  return { cg, fetch, limiter, clock, onOk, onError, onSchemaIssue };
}

it('CG-001 uses the configured API base and Pro auth header', async () => {
  const { cg, fetch } = harness();
  await cg.trendingPools(2);

  const [url, init] = fetch.mock.calls[0]!;
  expect(String(url)).toBe('https://market.example.invalid/custom/v3/onchain/networks/solana/trending_pools?include=base_token%2Cquote_token%2Cdex&page=2');
  expect(new Headers(init?.headers).get('x-cg-pro-api-key')).toBe('fixture-only');
  expect(new URL(String(url)).searchParams.has('x_cg_pro_api_key')).toBe(false);
  expect(init?.redirect).toBe('manual');
});

it('CG-001 loads CoinGecko config independently for the smoke command', () => {
  expect(loadCoinGeckoEnv({ COINGECKO_API_KEY: 'fixture-only' })).toEqual({
    COINGECKO_API_KEY: 'fixture-only',
    COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3',
    CG_RATE_PER_MIN: 300,
    CG_PRICE_BATCH: 100,
  });
});

it('CG-002 joins trending pool base-token metadata and strips relationship prefixes', async () => {
  const { cg } = harness();
  const { pools, skipped } = await cg.trendingPools(1);

  expect(skipped).toBe(0);
  expect(pools).toHaveLength(2);
  expect(pools[0]).toMatchObject({
    address: '9wFFmDfhf2q2ApTswQ4qpzTK4Tz8GPvYt8MEGtcQ98CY',
    tokenMint: 'So11111111111111111111111111111111111111112',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    tokenSymbol: 'SOL',
    tokenName: 'Wrapped SOL',
    tokenDecimals: 9,
    name: 'SOL / USDC',
    dex: 'raydium',
    poolCreatedAt: new Date('2024-01-17T10:30:00Z'),
  });
  expect(pools[1]).toMatchObject({ tokenDecimals: 6, dex: 'orca' });
});

it('CG-002 fetches and parses the new pool page with nullable token decimals', async () => {
  const { cg, fetch } = harness(() => Response.json(fixture('new-pools')));
  const { pools, skipped } = await cg.newPools(3);
  const url = new URL(String(fetch.mock.calls[0]?.[0]));

  expect(url.pathname).toBe('/custom/v3/onchain/networks/solana/new_pools');
  expect(url.searchParams.get('page')).toBe('3');
  expect(url.searchParams.get('include')).toBe('base_token,quote_token,dex');
  expect(skipped).toBe(0);
  expect(pools).toHaveLength(2);
  expect(pools[0]).toMatchObject({ tokenSymbol: 'BONK', tokenName: 'Bonk', tokenDecimals: null });
});

it('CG-003 preserves mixed numeric values as Decimal and keeps a null price change', async () => {
  const { cg } = harness();
  const { pools: [sol, jup] } = await cg.trendingPools(1);
  expect(sol?.liquidityUsd).toBeInstanceOf(Decimal);
  expect(sol?.liquidityUsd.toFixed()).toBe('950719925.4740993123456789');
  expect(sol?.volume24hUsd?.toFixed()).toBe('4256192.48');
  expect(sol?.priceChange24hPct?.toFixed()).toBe('-1.253');
  expect(jup?.priceUsd.toFixed()).toBe('0.415764');
  expect(jup?.volume24hUsd?.toFixed()).toBe('157900.76');
  expect(jup?.priceChange24hPct).toBeNull();
});

it.each(['NaN', 'Infinity', '0xff', ''])(
  'CG-003 skips the pool whose required decimal is %j',
  async (value) => {
    const response = fixture('trending-pools') as { data: { attributes: { reserve_in_usd: string } }[] };
    response.data[0]!.attributes.reserve_in_usd = value;
    const { cg } = harness(() => Response.json(response));
    await expect(cg.trendingPools(1)).resolves.toMatchObject({ pools: [{ tokenSymbol: 'JUP' }], skipped: 1 });
  },
);

it('CG-004 splits pools/multi into requests of at most 30 and joins their results', async () => {
  const response = fixture('pools-multi') as { data: { attributes: { address: string } }[]; included: unknown[] };
  const [firstPool, lastPool] = response.data.map((pool) => pool.attributes.address);
  const addresses = [firstPool!, ...Array.from({ length: 29 }, (_, i) => `fixture-pool-${i}`), lastPool!];
  const { cg, fetch } = harness((url) => {
    const requested = url.pathname.split('/').at(-1)?.split(',');
    return Response.json({ ...response, data: response.data.filter((pool) => requested?.includes(pool.attributes.address)) });
  });

  expect(await cg.poolsMulti([])).toEqual({ pools: [], skipped: 0 });
  expect(fetch).not.toHaveBeenCalled();
  const { pools, skipped } = await cg.poolsMulti(addresses);
  const urls = fetch.mock.calls.map(([url]) => new URL(String(url)));

  expect(urls.map((url) => url.pathname)).toEqual([
    `/custom/v3/onchain/networks/solana/pools/multi/${addresses.slice(0, 30).join(',')}`,
    `/custom/v3/onchain/networks/solana/pools/multi/${lastPool}`,
  ]);
  expect(urls.map((url) => url.searchParams.get('include'))).toEqual(['base_token,quote_token,dex', 'base_token,quote_token,dex']);
  expect(skipped).toBe(0);
  expect(pools.map((pool) => pool.address)).toEqual([firstPool, lastPool]);
});

it('CG-005 gets base-token USD OHLCV and returns Decimal candles from oldest to newest', async () => {
  const { cg, fetch } = harness(() => Response.json(fixture('pool-ohlcv')));
  const candles = await cg.poolOhlcv('fixture-pool', 'day', 3);
  const url = new URL(String(fetch.mock.calls[0]?.[0]));

  expect(url.pathname).toBe('/custom/v3/onchain/networks/solana/pools/fixture-pool/ohlcv/day');
  expect(Object.fromEntries(url.searchParams)).toEqual({ aggregate: '1', limit: '3', currency: 'usd', token: 'base' });
  expect(candles.map(({ ts }) => ts.toISOString())).toEqual([
    '2025-12-31T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z',
  ]);
  expect(candles[0]).toMatchObject({
    open: new Decimal('121.04'), high: new Decimal('129.44'), low: new Decimal('119.875'),
    close: new Decimal('127.57'), volumeUsd: new Decimal('488093.546'),
  });
});

it('CG-006 batches at CG_PRICE_BATCH, keeps Decimal precision, and maps missing and null mints', async () => {
  const response = fixture('token-prices') as { data: { attributes: { token_prices: Record<string, string | number | null> } } };
  const [sol, jup, bonk] = Object.keys(response.data.attributes.token_prices);
  const mints = [sol!, jup!, 'unpriced-mint', bonk!, 'constructor'];
  const { cg, fetch } = harness((url) => {
    const requested = url.pathname.split('/').at(-1)?.split(',');
    const prices = Object.entries(response.data.attributes.token_prices).filter(([mint]) => requested?.includes(mint));
    return Response.json({ data: { ...response.data, attributes: { token_prices: Object.fromEntries(prices) } } });
  });

  expect(await cg.tokenPrices([])).toEqual(new Map());
  expect(fetch).not.toHaveBeenCalled();
  const prices = await cg.tokenPrices(mints);
  const paths = fetch.mock.calls.map(([url]) => new URL(String(url)).pathname);
  const pricePath = '/custom/v3/onchain/simple/networks/solana/token_price/';

  expect(paths).toEqual([`${pricePath}${sol},${jup}`, `${pricePath}unpriced-mint,${bonk}`, `${pricePath}constructor`]);
  expect([...prices.entries()]).toEqual([
    [sol, new Decimal('142.56789012345678901')], [jup, null], ['unpriced-mint', null],
    [bonk, new Decimal('0.00001735')], ['constructor', null],
  ]);
});

it('CG-007 reads the three-day SOL market chart as Date and Decimal pairs', async () => {
  const { cg, fetch } = harness(() => Response.json(fixture('sol-market-chart-3d')));
  const prices = await cg.solMarketChart3d();
  const url = new URL(String(fetch.mock.calls[0]?.[0]));

  expect(url.pathname).toBe('/custom/v3/coins/solana/market_chart');
  expect(Object.fromEntries(url.searchParams)).toEqual({ vs_currency: 'usd', days: '3' });
  expect(prices).toEqual([
    [new Date('2025-12-31T00:00:00Z'), new Decimal('121.0465328734232017')],
    [new Date('2025-12-31T01:00:00Z'), new Decimal('122.58')],
    [new Date('2025-12-31T02:00:00Z'), new Decimal('120.512456')],
  ]);
});

it('CG-008 reports a schema failure and throws an ExternalDataError without response details', async () => {
  const { cg, clock, onOk, onError } = harness(() => Response.json({ data: { attributes: 'unexpected-fixture' } }));

  const error = await cg.trendingPools(1).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(ExternalDataError);
  expect(onError).toHaveBeenCalledExactlyOnceWith('coingecko', clock.now(), expect.stringMatching(/trendingPools.*schema/));
  expect(onError.mock.calls[0]?.[2]).not.toContain('unexpected-fixture');
  expect(onOk).not.toHaveBeenCalled();
});

it('CG-008 reports successful validation using the injected clock', async () => {
  const { cg, clock, onOk, onError } = harness();
  clock.advance(1_250);
  await cg.trendingPools(1);

  expect(onOk).toHaveBeenCalledExactlyOnceWith('coingecko', clock.now());
  expect(onError).not.toHaveBeenCalled();
});

it('CG-008 reports an HTTP failure without sending its body to health or the caller', async () => {
  const { cg, clock, onOk, onError } = harness(() => new Response(
    'Refused at https://api.example.invalid?api_key=fixture-value', { status: 403 },
  ));

  await expect(cg.trendingPools(1)).rejects.toMatchObject({ name: 'ExternalDataError', message: 'CoinGecko trendingPools: HTTP 403' });
  expect(onError).toHaveBeenCalledExactlyOnceWith('coingecko', clock.now(), 'CoinGecko trendingPools: HTTP 403');
  expect(onOk).not.toHaveBeenCalled();
});

it('CG-009 takes a limiter slot before each fetch, including retries and batch requests', async () => {
  const events: string[] = [];
  let trendingAttempts = 0;
  const { cg, limiter, onOk } = harness((url) => {
    events.push('fetch');
    if (url.pathname.endsWith('/trending_pools') && trendingAttempts++ === 0) return new Response(null, { status: 429 });
    if (url.pathname.includes('/ohlcv/')) return Response.json(fixture('pool-ohlcv'));
    if (url.pathname.includes('/token_price/')) return Response.json(fixture('token-prices'));
    if (url.pathname.endsWith('/market_chart')) return Response.json(fixture('sol-market-chart-3d'));
    return Response.json(fixture('trending-pools'));
  });
  limiter.take.mockImplementation(async () => { events.push('take'); });

  await cg.trendingPools(1);
  await cg.newPools(1);
  await cg.poolsMulti(Array.from({ length: 31 }, (_, i) => `pool-${i}`));
  await cg.poolOhlcv('pool-1', 'hour', 3);
  await cg.tokenPrices(['mint-a', 'mint-b', 'mint-c']);
  await cg.solMarketChart3d();

  expect(events).toEqual(Array.from({ length: 9 }, () => ['take', 'fetch']).flat());
  expect(onOk).toHaveBeenCalledTimes(8);
});

it('CG-012 newPools skips invalid items and keeps valid ones', async () => {
  const { cg, clock, onOk, onError, onSchemaIssue } = harness(() => Response.json(fixture('new-pools-partial')));

  const { pools, skipped } = await cg.newPools(1);

  expect(skipped).toBe(2);
  expect(pools.map(({ address, pagePosition }) => [address, pagePosition])).toEqual([
    ['fixture-new-one', 1], ['fixture-new-two', 4],
  ]);
  expect(pools[0]).toMatchObject({
    tokenMint: 'fixture-one', tokenDecimals: null, volume24hUsd: null, priceChange24hPct: null,
    priceUsd: new Decimal('7.7681520904424694881297890422322918138243463819916337122733224e-7'),
  });
  expect(pools[1]).toMatchObject({
    tokenDecimals: 6, quoteMint: null, dex: null, name: null, volume24hUsd: null,
    priceChange24hPct: new Decimal('20.152'),
  });
  expect(onSchemaIssue.mock.calls).toEqual([
    ['newPools', { path: ['data', 1, 'attributes', 'base_token_price_usd'], value: null }],
    ['newPools', { path: ['data', 2, 'relationships', 'base_token', 'data'], value: null }],
  ]);
  expect(onOk).toHaveBeenCalledExactlyOnceWith('coingecko', clock.now());
  expect(onError).not.toHaveBeenCalled();
});

it('CG-012 skips a pool explicitly identified as belonging to another network', async () => {
  const response = fixture('trending-pools') as { data: { id: string }[] };
  response.data[0]!.id = response.data[0]!.id.replace('solana_', 'eth_');
  const { cg, onOk } = harness(() => Response.json(response));

  const { pools, skipped } = await cg.trendingPools(1);
  expect(skipped).toBe(1);
  expect(pools.map(({ pagePosition }) => pagePosition)).toEqual([2]);
  expect(onOk).toHaveBeenCalledOnce();
});

it('CG-012 poolsMulti sums skipped items across batches and keeps valid envelopes healthy', async () => {
  const response = fixture('new-pools-partial') as { data: unknown[]; included: unknown[] };
  const { cg, onOk, onError } = harness((url) => Response.json({
    ...response, data: url.pathname.endsWith('/last-pool') ? response.data.slice(1, 3) : response.data,
  }));
  const addresses = [...Array.from({ length: 30 }, (_, i) => `pool-${i}`), 'last-pool'];

  await expect(cg.poolsMulti(addresses)).resolves.toMatchObject({
    pools: [{ address: 'fixture-new-one' }, { address: 'fixture-new-two' }], skipped: 4,
  });
  expect(onOk).toHaveBeenCalledTimes(2);
  expect(onError).not.toHaveBeenCalled();
});

it('CG-013 envelope mismatch still throws ExternalDataError', async () => {
  const { cg, clock, onOk, onError, onSchemaIssue } = harness(() => Response.json({ data: 'invalid-array' }));

  await expect(cg.newPools(1)).rejects.toBeInstanceOf(ExternalDataError);
  expect(onSchemaIssue).toHaveBeenCalledExactlyOnceWith('newPools', { path: ['data'], value: 'invalid-array' });
  expect(onError).toHaveBeenCalledExactlyOnceWith('coingecko', clock.now(), expect.stringMatching(/schema/));
  expect(onOk).not.toHaveBeenCalled();
});

it('CG-013 smoke schema diagnostics expose only safe paths and offending values', () => {
  const format = (path: PropertyKey[], value: unknown) => JSON.parse(formatSchemaIssue({ path, value }, 'fixture-auth-value'));

  expect(format(['data', 0, 'attributes', 'reserve_in_usd'], null)).toEqual({
    path: ['data', 0, 'attributes', 'reserve_in_usd'], value: null,
  });
  expect(format(['data'], { headers: { authorization: 'fixture-auth-value' } })).toEqual({ path: ['data'], value: '[object]' });
  expect(format(['data', 'https://example.invalid/private'], 'fixture-auth-value')).toEqual({
    path: ['data', '[redacted]'], value: '[redacted]',
  });
  expect(format(['authorization'], 'Bearer another-fixture-value')).toEqual({ path: ['[redacted]'], value: '[redacted]' });
  expect(format(['missing'], undefined)).toEqual({ path: ['missing'], value: '[missing]' });
});

const solImage = 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756';

function withSolImage(value: unknown) {
  const response = fixture('trending-pools') as { included: { attributes: Record<string, unknown> }[] };
  const sol = response.included.find((item) => item.attributes.symbol === 'SOL')!;
  if (value === undefined) delete sol.attributes.image_url;
  else sol.attributes.image_url = value;
  return response;
}

it('CG-014 keeps a base token https image_url from the included token', async () => {
  const { cg, onSchemaIssue } = harness(() => Response.json(withSolImage(solImage)));
  const { pools, skipped } = await cg.trendingPools(1);

  expect(skipped).toBe(0);
  expect(pools.map((pool) => [pool.tokenSymbol, pool.tokenImageUrl])).toEqual([['SOL', solImage], ['JUP', null]]);
  expect(onSchemaIssue).not.toHaveBeenCalled();
});

it.each([
  ['absent', undefined],
  ['null', null],
  ['empty', ''],
  ['the missing placeholder', 'missing.png'],
  ['plain http', 'http://coin-images.coingecko.com/coins/images/4128/large/solana.png'],
  ['a script URL', 'javascript:alert(1)'],
  ['a number', 42],
  ['too long', `https://coin-images.coingecko.com/${'a'.repeat(2048)}.png`],
])('CG-014 stores no image and keeps the pool when image_url is %s', async (_label, value) => {
  const { cg } = harness(() => Response.json(withSolImage(value)));
  const { pools, skipped } = await cg.trendingPools(1);

  expect(skipped).toBe(0);
  expect(pools[0]).toMatchObject({ tokenSymbol: 'SOL', tokenImageUrl: null });
});
