import assert from 'node:assert/strict';
import { createSolanaRpcFromTransport } from '@solana/kit';
import { Decimal } from 'decimal.js';
import { expect, it, vi } from 'vitest';
import { getSettings } from '../../src/config/settings.js';
import type { BookSummary } from '../../src/contract/api.js';
import type { Candle, PoolRecord } from '../../src/data/coingecko/client.js';
import { USDC_MINT } from '../../src/data/solana/constants.js';
import { createMemo } from '../../src/data/solana/memo.js';
import { createPositionsRepo } from '../../src/db/repos/positions.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { seed } from '../../src/db/seed.js';
import { listJournal } from '../../src/journal/journal.js';
import { buildBackend } from '../../src/main.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeJupiter } from '../fakes/fake-jupiter.js';
import { createFakeRpc, createFakeRpcTransport } from '../fakes/fake-rpc.js';
import { db } from '../support/db.js';

const DAY_MS = 86_400_000;
const SLOT = new Date('2026-12-10T04:05:00.000Z');

function market(clock: FakeClock) {
  const cg = new FakeCoinGecko();
  const pools = Array.from({ length: 12 }, (_, index): PoolRecord => ({
    address: `paper-pool-${index}`,
    network: 'solana',
    tokenMint: `paper-mint-${index}`,
    tokenSymbol: `PAPER${index}`,
    tokenName: `Paper test token ${index}`,
    tokenDecimals: 6,
    tokenImageUrl: null,
    quoteMint: USDC_MINT,
    dex: 'test-dex',
    name: `Paper token ${index} / USDC`,
    liquidityUsd: new Decimal('500000'),
    volume24hUsd: new Decimal('900000'),
    priceUsd: new Decimal(1),
    priceChange24hPct: new Decimal(6),
    poolCreatedAt: new Date(SLOT.getTime() - 60 * DAY_MS),
  }));
  const prices = new Map(pools.map(({ tokenMint }) => [tokenMint, new Decimal(1)]));
  const candles = Array.from({ length: 20 }, (_, index): Candle => {
    const close = new Decimal('1.02').pow(index - 19);
    const open = close.div('1.02');
    return {
      ts: new Date(Date.UTC(2026, 11, 10) - (20 - index) * DAY_MS),
      open,
      high: close.mul('1.005'),
      low: open.mul('0.995'),
      close,
      volumeUsd: new Decimal(index === 19 ? '900000' : '600000'),
    };
  });
  cg.setTrendingPools(1, pools);
  cg.setPoolsMulti(pools);
  cg.setTokenPrices(prices);
  for (const pool of pools) cg.setPoolOhlcv(pool.address, 'day', candles);

  function setSolTrend(prices: string[]) {
    const end = clock.now().getTime();
    cg.setSolMarketChart3d(prices.map((price, index) => [
      new Date(end - (prices.length - index - 1) * DAY_MS), new Decimal(price),
    ]));
  }

  return {
    cg,
    jup: createFakeJupiter({
      quote: (request) => {
        const price = prices.get(request.inputMint);
        if (!price) return {};
        return { outAmountRaw: price.mul(request.amountRaw).floor().toFixed(0) };
      },
    }),
    rpc: createFakeRpc({
      mintInfos: Object.fromEntries(pools.map(({ tokenMint }) => [
        tokenMint, { decimals: 6, mintAuthority: null, freezeAuthority: null },
      ])),
    }),
    setSolTrend,
    setPrice(mint: string, price: Decimal) {
      prices.set(mint, price);
      cg.setTokenPrices(prices);
    },
  };
}

it('E2E-001 discovers and screens 12 tokens, opens Calm Rise paper at 04:05, and records a losing stop', async () => {
  await seed(db);
  const clock = new FakeClock(new Date('2026-12-10T03:45:00.000Z'));
  const fake = market(clock);
  fake.setSolTrend(['120', '115', '110', '100']);
  const memoRpc = createSolanaRpcFromTransport(createFakeRpcTransport(() => {
    throw new Error('Proof wallet is disabled in the paper E2E');
  }));
  const runtime = await buildBackend({
    db, clock, cg: fake.cg, jup: fake.jup,
    rpc: { ...fake.rpc, ...createMemo({ rpc: memoRpc, sleep: async () => {} }) },
    env: { WEB_ORIGIN: [], LOG_LEVEL: 'silent' },
  });
  const chart = vi.spyOn(fake.cg, 'solMarketChart3d');
  const priceBatches = vi.spyOn(fake.cg, 'tokenPrices');
  const screen = createScreenRepo(db);
  const regimes = createRegimeRepo(db, clock);
  try {
    await runtime.initialize();
    expect(priceBatches.mock.invocationCallOrder[0]).toBeLessThan(chart.mock.invocationCallOrder[0]!);
    const run = await screen.latestRun();
    assert(run);
    const safeTokens = await screen.passedTokens(run.id);
    expect(safeTokens).toHaveLength(12);
    for (const { token } of safeTokens) {
      expect(token).toMatchObject({ mint_authority: null, freeze_authority: null });
    }
    expect(await regimes.latestSnapshot()).toMatchObject({ state: 'RISK_OFF', breadth_count: 12 });

    clock.set(new Date('2026-12-10T04:04:59.000Z'));
    fake.setSolTrend(['100', '105', '110', '120']);
    await runtime.scheduler.runDue(clock.now());
    expect(await regimes.latestSnapshot()).toMatchObject({ state: 'RISK_ON' });

    clock.set(SLOT);
    await runtime.scheduler.runDue(clock.now());
    const { rows: slotRuns } = await db.query<{ slot: Date; entries: number }>(
      'SELECT slot, entries FROM book_runs WHERE book_id = $1 AND slot = $2', ['calm-rise', SLOT],
    );
    expect(slotRuns).toHaveLength(1);
    expect(slotRuns[0]!.entries).toBeGreaterThanOrEqual(1);
    const opened = (await createPositionsRepo(db).openAndClosing()).find((position) => position.book_id === 'calm-rise');
    assert(opened);
    expect(opened).toMatchObject({ mode: 'paper', status: 'open', opened_at: SLOT });

    fake.setPrice(opened.token_mint, new Decimal(opened.stop_price).div(2));
    clock.advance((await getSettings(db)).positions_interval_sec * 1_000);
    await runtime.scheduler.runDue(clock.now());
    const { rows: [closed] } = await db.query<{ status: string; exit_reason: string; pnl_usd: string }>(
      'SELECT status, exit_reason, pnl_usd FROM positions WHERE id = $1', [opened.id],
    );
    assert(closed);
    expect(closed).toMatchObject({ status: 'closed', exit_reason: 'STOP' });
    expect(new Decimal(closed.pnl_usd).lt(0)).toBe(true);

    const journal = await listJournal(db, { fromSeq: 0, limit: 200 });
    const kinds = journal.filter((row) => row.book_id === null
      || (row.book_id === 'calm-rise' && (row.position_id === null || row.position_id === opened.id)))
      .map(({ kind }) => kind);
    let offset = 0;
    for (const kind of ['DISCOVERY_RUN', 'AUTHORITY_CHECK', 'SCREEN_RUN', 'REGIME_CHANGED', 'ENTRY_FILLED', 'BOOK_RUN', 'EXIT_FILLED']) {
      const next = kinds.indexOf(kind, offset);
      expect(next, `${kind} after journal offset ${offset}`).toBeGreaterThanOrEqual(offset);
      offset = next + 1;
    }
    expect(kinds).not.toContain('JOB_FAILED');

    const response = await runtime.app.inject({ method: 'GET', url: '/api/books' });
    expect(response.statusCode).toBe(200);
    expect(response.json<BookSummary[]>().find(({ id }) => id === 'calm-rise')?.scorecard.trades).toBe(1);
  } finally {
    await runtime.scheduler.stop();
    await runtime.app.close();
  }
});
