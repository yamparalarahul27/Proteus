import { expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { getHealth } from '../../src/data/health.js';
import { createJupiter } from '../../src/data/jupiter/client.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import type { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { checkEntry } from '../../src/risk/checks.js';
import { limitsFor, type EntryMode } from '../../src/risk/limits.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';

const now = new Date('2026-01-02T00:05:00Z');
const book = { id: 'calm-rise' };
const candidate = { token_mint: 'mint-a', stop_pct: 8 };
const target = { book, candidate, mode: 'paper', wallet: null, tokenDecimals: 5 } as const;
const settings = {
  paper_risk_per_trade_usd: 50, paper_max_open_per_book: 10, paper_pot_usd: 5_000, paper_daily_loss_limit_usd: 150,
  live_risk_per_trade_usd: 2, live_max_open_per_book: 5, live_pot_usd: 100, live_daily_loss_limit_usd: 6,
  kill_switch: false, stale_after_sec: 600, regime_interval_sec: 750, min_notional_usd: 5, slippage_bps: 77, impact_cap_pct: 1,
};

function fixture({
  kill_switch = false, stale = false, realized = '0', count = 0, holding = false, cost = '0',
  riskUsd = 50, quoteFails = false, impact = '0', screenRunAt = now, regimeSnapshotAt = now,
}: {
  kill_switch?: boolean; stale?: boolean; realized?: string; count?: number; holding?: boolean; cost?: string;
  riskUsd?: number; quoteFails?: boolean; impact?: string; screenRunAt?: Date | null; regimeSnapshotAt?: Date | null;
} = {}) {
  const calls: string[] = [];
  const query = vi.fn<(sql: string) => Promise<{ rows: unknown[] }>>(async (sql) => {
    if (/FROM screen_runs/i.test(sql)) return { rows: screenRunAt ? [{ id: '1', run_at: screenRunAt }] : [] };
    if (/FROM regime_snapshots/i.test(sql)) return { rows: regimeSnapshotAt ? [{
      id: '1', at: regimeSnapshotAt, sol_price: '101', sol_3d_avg: '100', breadth_up_pct: '60', breadth_count: 10, state: 'RISK_ON',
    }] : [] };
    if (/SUM\(pnl_usd\)/i.test(sql)) {
      calls.push('brake');
      return { rows: [{ realized_pnl_usd: realized }] };
    }
    if (/SUM\(entry_cost_usd\)/i.test(sql)) {
      calls.push('exposure');
      return { rows: [{ open_count: count, holding, open_cost_usd: cost }] };
    }
    throw new Error('Unexpected query');
  });
  const tx = { query: vi.fn().mockResolvedValue({ command: 'COMMIT', rows: [{ tripped: false }] }), release: vi.fn() };
  const db = { query, connect: vi.fn().mockResolvedValue(tx) } as unknown as Pool;
  const appendEvent = vi.fn<typeof append>(async (_tx, entry) => {
    calls.push(entry.kind);
    return { ...entry, seq: '1', position_id: null, book_id: entry.book_id ?? null };
  });
  const source = { last_ok_at: now.toISOString(), stale: false, last_error: null };
  const health = { getHealth: vi.fn<typeof getHealth>(async () => {
    calls.push('health');
    const coingecko = stale ? { ...source, last_ok_at: null, stale: true } : source;
    return { coingecko, jupiter: source, rpc: source };
  }) };
  const jup = createFakeJupiter({ quote: () => {
    calls.push('quote');
    if (quoteFails) throw new Error('Fixture quote failure');
    return { priceImpactPct: d(impact) };
  } });
  return {
    calls, appendEvent, query,
    deps: { db, jup, clock: new FakeClock(now), settings: { ...settings, kill_switch, paper_risk_per_trade_usd: riskUsd },
      health, journal: { append: appendEvent } },
  };
}

it.each([
  ['paper', { riskUsd: d(50), maxOpen: 10, potUsd: d(5_000), dailyLossLimitUsd: d(150) }],
  ['alert', { riskUsd: d(2), maxOpen: 5, potUsd: d(100), dailyLossLimitUsd: d(6) }],
  ['auto', { riskUsd: d(2), maxOpen: 5, potUsd: d(100), dailyLossLimitUsd: d(6) }],
] as const)('RISK-004 selects the configured limits for %s', (mode: EntryMode, expected) => {
  expect(limitsFor(mode, settings)).toEqual(expected);
});

const full = { count: 10, holding: true, cost: '5000', quoteFails: true };
it.each([
  { code: 'KILL_SWITCH', options: { ...full, kill_switch: true, stale: true, realized: '-150' }, calls: [] },
  { code: 'STALE_DATA', options: { ...full, stale: true, realized: '-150' }, calls: ['health'] },
  { code: 'LOSS_BRAKE', options: { ...full, realized: '-150' }, calls: ['health', 'brake'] },
  { code: 'NO_SLOT', options: full, calls: ['health', 'brake', 'exposure'] },
  { code: 'ALREADY_HOLDING', options: { ...full, count: 9 }, calls: ['health', 'brake', 'exposure'] },
  { code: 'POT_FULL', options: { ...full, count: 9, holding: false }, calls: ['health', 'brake', 'exposure'] },
  { code: 'TOO_SMALL', options: { ...full, count: 9, holding: false, riskUsd: 0.1 }, calls: ['health', 'brake', 'exposure'] },
  { code: 'QUOTE_FAILED', options: { quoteFails: true, impact: '-2' }, calls: ['health', 'brake', 'exposure', 'quote'] },
  { code: 'IMPACT_TOO_HIGH', options: { impact: '-2' }, calls: ['health', 'brake', 'exposure', 'quote'] },
])('RISK-004 stops at $code before later failures', async ({ code, options, calls }) => {
  const { deps, calls: observed, appendEvent } = fixture(options);
  const result = await checkEntry(deps, target);

  expect(result).toEqual({ ok: false, code, detail: expect.any(String) });
  expect(observed.filter((call) => call !== 'LOSS_BRAKE_TRIPPED')).toEqual([...calls, 'RISK_REJECT']);
  expect(appendEvent).toHaveBeenCalledWith(expect.anything(), {
    at: now, kind: 'RISK_REJECT', book_id: book.id,
    payload: { token_mint: candidate.token_mint, code, detail: expect.any(String) },
  });
});

it('RISK-005 names CoinGecko when its health row is missing', async () => {
  const fresh = { last_ok_at: now.toISOString(), stale: false, last_error: null };
  const { deps } = fixture();
  const health = { getHealth: async () => ({ rpc: fresh, jupiter: fresh }) };

  await expect(checkEntry({ ...deps, health }, target)).resolves.toMatchObject({
    ok: false, code: 'STALE_DATA', detail: expect.stringMatching(/coingecko/i),
  });
});

it.each([
  { label: 'null', lastOkAt: null },
  { label: 'expired', lastOkAt: new Date(now.getTime() - 600_001) },
])('RISK-005 names CoinGecko when its success timestamp is $label', async ({ lastOkAt }) => {
  const { deps, query } = fixture();
  deps.health.getHealth.mockImplementationOnce(getHealth);
  query.mockResolvedValueOnce({ rows: ['coingecko', 'jupiter', 'rpc'].map((source) => ({
    source, last_ok_at: source === 'coingecko' ? lastOkAt : now, last_error: null,
  })) });

  await expect(checkEntry(deps, target)).resolves.toMatchObject({
    ok: false, code: 'STALE_DATA', detail: expect.stringMatching(/coingecko/i),
  });
  expect(query).not.toHaveBeenCalledWith(expect.stringMatching(/SUM\(pnl_usd\)/i), expect.anything());
});

it('RISK-005 accepts CoinGecko exactly at the freshness cutoff', async () => {
  const { deps, query } = fixture();
  deps.health.getHealth.mockImplementationOnce(getHealth);
  query.mockResolvedValueOnce({ rows: ['coingecko', 'jupiter', 'rpc'].map((source) => ({
    source, last_ok_at: new Date(now.getTime() - 600_000), last_error: 'previous error',
  })) });

  await expect(checkEntry(deps, target)).resolves.toMatchObject({ ok: true });
});

it.each(['-1', '2'])('RISK-007 accepts signed impact of %s percent and returns the quote it requested', async (impact) => {
  const { deps, appendEvent } = fixture({ impact, cost: '4990.45' });
  const quote = vi.spyOn(deps.jup, 'quote');

  const result = await checkEntry(deps, target);

  expect(quote).toHaveBeenCalledExactlyOnceWith({
    inputMint: USDC_MINT, outputMint: candidate.token_mint, amountRaw: '9550000', slippageBps: settings.slippage_bps,
  });
  expect(result).toEqual({ ok: true, notional: d('9.55'), quote: await quote.mock.results[0]?.value });
  expect(appendEvent).not.toHaveBeenCalled();
});

it('RISK-007 rejects adverse impact just over the cap', async () => {
  const { deps } = fixture({ impact: '-1.000001' });

  await expect(checkEntry(deps, target)).resolves.toMatchObject({ ok: false, code: 'IMPACT_TOO_HIGH' });
});

it.each(['not-an-amount', '0'])('RISK-007 rejects a Jupiter quote with output %s', async (outAmount) => {
  const { deps } = fixture();
  const jup = createJupiter({
    env: { JUPITER_BASE_URL: 'https://example.invalid', JUPITER_API_KEY: undefined },
    http: {
      getJson: async () => ({ requestId: 'fixture-order', inAmount: '625000000', outAmount, priceImpact: '0' }),
      postJson: async () => { throw new Error('Unexpected POST'); },
    },
    limiter: { take: async () => {} }, onOk: vi.fn(), onError: vi.fn(),
  });

  await expect(checkEntry({ ...deps, jup }, target)).resolves.toMatchObject({ ok: false, code: 'QUOTE_FAILED' });
});

it.each([
  { quoteFails: false, expected: { ok: true } },
  { quoteFails: true, expected: { ok: false, code: 'QUOTE_FAILED' } },
])('RISK-009 reaches the quote despite stale Jupiter and RPC health with quote failure $quoteFails', async ({ quoteFails, expected }) => {
  const { deps, query, calls } = fixture({ quoteFails });
  deps.health.getHealth.mockImplementationOnce(getHealth);
  query.mockResolvedValueOnce({ rows: [
    { source: 'coingecko', last_ok_at: now, last_error: null },
    { source: 'jupiter', last_ok_at: new Date(now.getTime() - 3_600_000), last_error: null },
    { source: 'rpc', last_ok_at: null, last_error: null },
  ] });

  await expect(checkEntry(deps, target)).resolves.toMatchObject(expected);
  expect(calls).toContain('quote');
});

it.each([
  { screenRunAt: new Date(now.getTime() - 600_001), regimeSnapshotAt: now, stale: /screen run/i, fresh: /regime snapshot/i },
  { screenRunAt: now, regimeSnapshotAt: new Date(now.getTime() - 1_500_001), stale: /regime snapshot/i, fresh: /screen run/i },
])('RISK-010 names the expired input $stale in STALE_DATA', async ({ screenRunAt, regimeSnapshotAt, stale, fresh }) => {
  const { deps, calls } = fixture({ screenRunAt, regimeSnapshotAt });

  const result = await checkEntry(deps, target);

  expect(result).toMatchObject({ ok: false, code: 'STALE_DATA', detail: expect.stringMatching(stale) });
  if (result.ok) throw new Error('Expected a risk reject');
  expect(result.detail).not.toMatch(fresh);
  expect(calls).not.toContain('brake');
  expect(calls).not.toContain('quote');
});

it('RISK-010 names both decision inputs when both records are missing', async () => {
  const { deps } = fixture({ screenRunAt: null, regimeSnapshotAt: null });

  const result = await checkEntry(deps, target);

  expect(result).toMatchObject({ ok: false, code: 'STALE_DATA', detail: expect.stringMatching(/screen run.*regime snapshot/i) });
});

it('RISK-010 accepts screen and regime timestamps exactly at their respective cutoffs', async () => {
  const { deps } = fixture({
    screenRunAt: new Date(now.getTime() - 600_000), regimeSnapshotAt: new Date(now.getTime() - 1_500_000),
  });

  await expect(checkEntry(deps, target)).resolves.toMatchObject({ ok: true });
});
