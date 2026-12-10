import { beforeEach, expect, it, vi } from 'vitest';
import { getSettings, seedSettings, setSetting } from '../../src/config/settings.js';
import { createMarketRepo } from '../../src/db/repos/market.js';
import { createScreenRepo } from '../../src/db/repos/screen.js';
import { append, listJournal } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createScreenJob } from '../../src/screen/run.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { db } from '../support/db.js';
import { day, pool, start } from '../support/discovery.js';

const repo = createScreenRepo(db);
const entries = () => listJournal(db, { fromSeq: 0, limit: 10 });

function setup(journal = { append }) {
  const cg = new FakeCoinGecko();
  const clock = new FakeClock(start);
  const { run } = createScreenJob({ db, cg, clock, getSettings: () => getSettings(db), journal });
  return { cg, clock, run };
}

async function insertTokenWithoutPool(mint: string) {
  await db.query(`
    INSERT INTO tokens (mint, symbol, name, authority_checked_at, first_seen_at, last_seen_at)
    VALUES ($1, $1, $1, $2, $2, $2)
  `, [mint, start]);
}

beforeEach(async () => {
  await seedSettings(db);
});

it('SCR-005 stores every tracked token with its ordered reasons and journals counts', async () => {
  const market = createMarketRepo(db);
  const cutoff = new Date(+start - 2 * day);
  const poolCreatedAt = new Date(+start - 7 * day);
  const accepted = pool('accepted', { poolCreatedAt, priceUsd: d('0.000000000987654321123456789') });
  const secondary = pool('secondary', { tokenMint: accepted.tokenMint, poolCreatedAt, liquidityUsd: d(100_000), priceUsd: d(1) });
  const excluded = pool('excluded', { poolCreatedAt });
  const expired = pool('expired', { poolCreatedAt });
  const trackedPools = [secondary, accepted, excluded];
  await setSetting(db, 'track_days', 2);
  await setSetting(db, 'excluded_mints', [excluded.tokenMint]);
  await market.upsertTokens(trackedPools, cutoff);
  await market.upsertTokens([expired], new Date(+cutoff - 1));
  await insertTokenWithoutPool('mint-no-pool');
  await market.upsertPools([...trackedPools, expired].map((record) => ({ ...record, trendingRank: null })), start);
  await market.setMainPools();
  for (const { tokenMint } of [accepted, excluded]) {
    await market.setAuthority(tokenMint, { decimals: 9, mintAuthority: null, freezeAuthority: null }, start);
  }

  const { cg, run } = setup();
  cg.setTokenPrices(new Map([[accepted.tokenMint, accepted.priceUsd], [excluded.tokenMint, excluded.priceUsd]]));
  const fetchPrices = vi.spyOn(cg, 'tokenPrices');

  expect(await repo.latestRun()).toBeNull();
  await run();

  expect(fetchPrices.mock.calls).toEqual([[[accepted.tokenMint, excluded.tokenMint, 'mint-no-pool']]]);
  const latest = await repo.latestRun();
  expect(latest).toEqual({ id: expect.any(String), run_at: start });
  const runId = latest!.id;
  expect(await repo.resultsForRun(runId)).toEqual([
    { run_id: runId, token_mint: accepted.tokenMint, passed: true, reasons: [] },
    { run_id: runId, token_mint: excluded.tokenMint, passed: false, reasons: ['EXCLUDED'] },
    { run_id: runId, token_mint: 'mint-no-pool', passed: false, reasons: ['NO_POOL', 'NO_PRICE'] },
  ]);
  expect(await repo.passedTokens(runId)).toMatchObject([{
    token: { mint: accepted.tokenMint, decimals: 9 },
    mainPool: { address: accepted.address, price_usd: accepted.priceUsd, price_change_24h_pct: accepted.priceChange24hPct },
  }]);
  expect(await entries()).toMatchObject([{ at: start, kind: 'SCREEN_RUN', payload: { run_id: runId, passed: 1, failed: 2 } }]);
});

it('SCR-005 rolls back the run and results if journaling fails', async () => {
  await insertTokenWithoutPool('mint-no-pool');
  const journalError = new Error('fixture journal failure');
  const { run } = setup({
    async append(tx, event) {
      const { rows } = await tx.query('SELECT reasons FROM screen_results WHERE run_id = $1', [event.payload.run_id]);
      expect(rows).toEqual([{ reasons: ['NO_POOL', 'NO_PRICE'] }]);
      await append(tx, event);
      throw journalError;
    },
  });

  await expect(run()).rejects.toBe(journalError);
  expect(await repo.latestRun()).toBeNull();
  expect(await entries()).toEqual([]);
});

it('SCR-005 keeps the preceding run visible when CoinGecko fails', async () => {
  await insertTokenWithoutPool('mint-no-pool');
  const { cg, clock, run } = setup();
  await run();
  const previous = await repo.latestRun();
  const priceError = new Error('fixture CoinGecko failure');
  cg.setError(priceError);
  clock.advance(day);

  await expect(run()).rejects.toBe(priceError);
  expect(await repo.latestRun()).toEqual(previous);
  expect(await entries()).toHaveLength(1);
});

it('SCR-005 journals empty runs and picks the latest insertion when timestamps tie', async () => {
  const { run } = setup();
  await run();
  const first = (await repo.latestRun())!;
  await run();
  const second = (await repo.latestRun())!;

  expect(second.run_at).toEqual(first.run_at);
  expect(second.id).not.toBe(first.id);
  expect(await repo.resultsForRun(second.id)).toEqual([]);
  expect(await repo.passedTokens(second.id)).toEqual([]);
  expect(await entries()).toMatchObject([
    { kind: 'SCREEN_RUN', payload: { run_id: first.id, passed: 0, failed: 0 } },
    { kind: 'SCREEN_RUN', payload: { run_id: second.id, passed: 0, failed: 0 } },
  ]);
});

it('SCR-006 no network call inside the screen transaction', async () => {
  await insertTokenWithoutPool('mint-no-pool');
  const { cg, run } = setup();
  const tokenPrices = cg.tokenPrices.bind(cg);
  const fetchPrices = vi.spyOn(cg, 'tokenPrices').mockImplementation(async (mints) => {
    expect(db.totalCount - db.idleCount).toBe(0);
    return tokenPrices(mints);
  });

  await run();

  expect(fetchPrices.mock.calls).toEqual([[['mint-no-pool']]]);
});
