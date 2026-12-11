import { beforeEach, expect, it, vi } from 'vitest';
import { getSettings, seedSettings, setSetting } from '../../src/config/settings.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { createRegimeRepo } from '../../src/db/repos/regime.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createRegimeJob, type RegimeChangedEvent } from '../../src/regime/run.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { db } from '../support/db.js';
import { day, entries, pool, start } from '../support/discovery.js';

function setChart(cg: FakeCoinGecko, last: number) {
  cg.setSolMarketChart3d([98, 99, last].map((price, index) => [new Date(+start - (2 - index) * day), d(price)]));
}

function setup(journal = { append }) {
  const cg = new FakeCoinGecko();
  const clock = new FakeClock(start);
  const repo = createRegimeRepo(db, clock);
  const broadcast = vi.fn<(event: RegimeChangedEvent) => void | Promise<void>>();
  const { run } = createRegimeJob({ db, cg, clock, getSettings: () => getSettings(db), journal, broadcast });
  setChart(cg, 97);
  return { cg, clock, repo, broadcast, run };
}

async function seedScreen() {
  const market = createMarketRepo(db);
  const rising = pool('rising', { priceChange24hPct: d(1) });
  const missing = pool('missing', { priceChange24hPct: null });
  const falling = pool('falling');
  const secondary = pool('secondary', { tokenMint: rising.tokenMint, liquidityUsd: d(50_000) });
  const pools = [rising, missing, falling, secondary];
  await market.upsertTokens([rising, missing, falling], start);
  await market.upsertPools(pools.map((record) => ({ ...record, trendingRank: null })), start);
  await market.setMainPools();

  const screen = createScreenRepo(db);
  const older = await screen.createRun(new Date(+start - day));
  await screen.insertResults(older.id, [{ token_mint: falling.tokenMint, passed: true, reasons: [] }]);
  const latest = await screen.createRun(start);
  await screen.insertResults(latest.id, [
    { token_mint: rising.tokenMint, passed: true, reasons: [] },
    { token_mint: missing.tokenMint, passed: true, reasons: [] },
    { token_mint: falling.tokenMint, passed: false, reasons: ['EXCLUDED'] },
  ]);
}

beforeEach(async () => {
  await seedSettings(db);
  await setSetting(db, 'regime_breadth_min_count', 1);
});

it('REG-003 persists every run and publishes only committed regime transitions', async () => {
  await seedScreen();
  const { cg, clock, repo, broadcast, run } = setup();
  const chart = cg.solMarketChart3d.bind(cg);
  const fetchChart = vi.spyOn(cg, 'solMarketChart3d').mockImplementation(async () => {
    expect(db.totalCount - db.idleCount).toBe(0);
    return chart();
  });
  const committedStates: string[] = [];
  broadcast.mockImplementation(async ({ data }) => {
    expect(await repo.latestSnapshot()).toMatchObject({ state: data.state, at: new Date(data.at) });
    expect((await entries()).at(-1)).toMatchObject({ kind: 'REGIME_CHANGED', payload: { to: data.state } });
    committedStates.push(data.state);
  });

  expect(await repo.latestSnapshot()).toBeNull();
  await run();
  const first = await repo.latestSnapshot();
  expect(first).toMatchObject({ at: start, breadth_count: 1, state: 'RISK_OFF' });
  expect(await entries()).toEqual([]);
  expect(broadcast).not.toHaveBeenCalled();

  clock.advance(day);
  setChart(cg, 103);
  await run();
  const changed = await repo.latestSnapshot();
  const changedAt = clock.now();
  expect(changed).toMatchObject({
    at: changedAt, sol_price: d(103), sol_3d_avg: d(100), breadth_up_pct: d(100), breadth_count: 1, state: 'RISK_ON',
  });
  const at = changedAt.toISOString();
  expect(broadcast).toHaveBeenCalledExactlyOnceWith({
    type: 'regime.changed', at,
    data: { at, sol_price: '103', sol_3d_avg: '100', breadth_up_pct: '100', breadth_count: 1, state: 'RISK_ON' },
  });
  expect(await entries()).toMatchObject([{
    at: changedAt, kind: 'REGIME_CHANGED',
    payload: { from: 'RISK_OFF', to: 'RISK_ON', sol_price: '103', sol_3d_avg: '100', breadth_up_pct: '100' },
  }]);

  await run();
  const unchanged = await repo.latestSnapshot();
  expect(unchanged).toMatchObject({ ...changed, id: expect.any(String) });
  expect(unchanged?.id).not.toBe(changed?.id);
  expect(await repo.history(1)).toEqual([first, changed, unchanged]);
  expect(await entries()).toHaveLength(1);
  expect(broadcast).toHaveBeenCalledTimes(1);

  clock.advance(1);
  setChart(cg, 97);
  await run();
  const last = await repo.latestSnapshot();
  expect(last).toMatchObject({ at: clock.now(), state: 'RISK_OFF' });
  expect(await repo.history(1)).toEqual([changed, unchanged, last]);
  expect(await entries()).toHaveLength(2);
  expect(committedStates).toEqual(['RISK_ON', 'RISK_OFF']);
  expect(fetchChart).toHaveBeenCalledTimes(4);
});

it('REG-003 rolls back the snapshot and suppresses the broadcast if the journal write fails', async () => {
  await seedScreen();
  const error = new Error('fixture journal failure');
  const { cg, clock, repo, broadcast, run } = setup({
    async append(tx, entry) {
      expect(await createRegimeRepo(tx, clock).latestSnapshot()).toMatchObject({ state: 'RISK_ON' });
      await append(tx, entry);
      throw error;
    },
  });
  await run();
  const previous = await repo.latestSnapshot();
  setChart(cg, 103);
  clock.advance(day);

  await expect(run()).rejects.toBe(error);
  expect(await repo.latestSnapshot()).toEqual(previous);
  expect(await entries()).toEqual([]);
  expect(broadcast).not.toHaveBeenCalled();
});

it('REG-004 records zero breadth and stays off before the first screen run', async () => {
  await setSetting(db, 'regime_breadth_min_count', 0);
  await setSetting(db, 'regime_breadth_min_pct', -1);
  const { cg, repo, broadcast, run } = setup();
  setChart(cg, 103);

  await run();

  expect(await repo.latestSnapshot()).toMatchObject({
    at: start, sol_price: d(103), sol_3d_avg: d(100), breadth_count: 0, breadth_up_pct: d(0), state: 'RISK_OFF',
  });
  expect(await entries()).toEqual([]);
  expect(broadcast).not.toHaveBeenCalled();
});
