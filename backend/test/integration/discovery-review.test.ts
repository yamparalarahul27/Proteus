import { beforeEach, expect, it, vi } from 'vitest';
import { seedSettings, setSetting } from '../../src/config/settings.js';
import { append } from '../../src/journal/journal.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { db } from '../support/db.js';
import { day, entries, hour, pool, setup, start } from '../support/discovery.js';

const mintInfo = { decimals: 5, mintAuthority: null, freezeAuthority: null };

beforeEach(async () => {
  await seedSettings(db);
  // These tests exercise the new-pools feed, which is off by default.
  await setSetting(db, 'new_pages', 1);
});

it('DISC-008 authority recheck covers tracked tokens only', async () => {
  const { cg, clock, rpc, run } = setup();
  const tracked = pool('tracked');
  const untracked = pool('untracked');
  const unchecked = pool('unchecked');
  await setSetting(db, 'track_days', 2);
  cg.setNewPools(1, [tracked, untracked, unchecked]);
  await run();

  await db.query(`
    UPDATE tokens SET last_seen_at = $1 WHERE mint = ANY($2::text[])
  `, [new Date(+start - 1), [untracked.tokenMint, unchecked.tokenMint]]);
  await db.query(`
    UPDATE tokens SET authority_checked_at = $1 WHERE mint = ANY($2::text[])
  `, [start, [tracked.tokenMint, untracked.tokenMint]]);
  clock.advance(2 * day);
  cg.setNewPools(1, []);
  const readMint = vi.spyOn(rpc, 'getMintInfo').mockResolvedValue(mintInfo);
  await run();

  expect(readMint.mock.calls).toEqual([[tracked.tokenMint]]);
  expect((await db.query('SELECT mint, authority_checked_at FROM tokens ORDER BY mint')).rows).toEqual([
    { mint: tracked.tokenMint, authority_checked_at: clock.now() },
    { mint: unchecked.tokenMint, authority_checked_at: null },
    { mint: untracked.tokenMint, authority_checked_at: start },
  ]);
});

it('DISC-009 makes CoinGecko and RPC calls with all database connections idle', async () => {
  const existing = pool('existing');
  const observed = pool('observed');
  const rpc = createFakeRpc({ mintInfos: { [existing.tokenMint]: mintInfo, [observed.tokenMint]: mintInfo } });
  const { cg, clock, run } = setup({ rpc });
  cg.setNewPools(1, [existing]);
  await run();

  clock.advance(hour);
  cg.setNewPools(1, [observed]);
  cg.setPoolsMulti([existing]);
  const calls: [string, number][] = [];
  function recordCall(name: string) {
    calls.push([name, db.totalCount - db.idleCount]);
  }

  const trending = cg.trendingPools.bind(cg);
  vi.spyOn(cg, 'trendingPools').mockImplementation(async (page) => {
    recordCall('trending');
    return trending(page);
  });
  const recent = cg.newPools.bind(cg);
  vi.spyOn(cg, 'newPools').mockImplementation(async (page) => {
    recordCall('new');
    return recent(page);
  });
  const multi = cg.poolsMulti.bind(cg);
  const refresh = vi.spyOn(cg, 'poolsMulti').mockImplementation(async (addresses) => {
    recordCall('refresh');
    return multi(addresses);
  });
  const mintInfoFor = rpc.getMintInfo.bind(rpc);
  let marketCommitVisible = false;
  vi.spyOn(rpc, 'getMintInfo').mockImplementation(async (mint) => {
    recordCall('rpc');
    const journal = await entries();
    marketCommitVisible = journal.some(({ at, kind }) => kind === 'DISCOVERY_RUN' && +at === +clock.now());
    return mintInfoFor(mint);
  });

  await run();

  expect(calls).toEqual([['trending', 0], ['trending', 0], ['new', 0], ['refresh', 0], ['rpc', 0]]);
  expect(refresh.mock.calls).toEqual([[[existing.address]]]);
  expect(marketCommitVisible).toBe(true);
  expect((await db.query('SELECT decimals FROM tokens WHERE mint = $1', [observed.tokenMint])).rows)
    .toEqual([{ decimals: mintInfo.decimals }]);
});

it('DISC-009 marks a CoinGecko error journaled after JOB_FAILED commits', async () => {
  const { cg, run } = setup();
  cg.setError(new Error('fixture CoinGecko failure'));

  await expect(run()).rejects.toMatchObject({ message: 'fixture CoinGecko failure', journaled: true });
  expect(await entries()).toMatchObject([{ kind: 'JOB_FAILED', payload: { job: 'discovery' } }]);

  const journalFailure = new Error('fixture journal unavailable');
  const journal = {
    append: vi.fn<typeof append>(async (tx, event) => {
      await append(tx, event);
      throw journalFailure;
    }),
  };
  const retry = setup({ journal });
  retry.cg.setError(new Error('fixture second CoinGecko failure'));
  const failure: unknown = await retry.run().catch((error: unknown) => error);
  expect(failure).toBe(journalFailure);
  expect(failure).not.toHaveProperty('journaled');
  expect(await entries()).toHaveLength(1);
});

it.each([
  { scenario: 'all reads fail', checked: 0, failed: 2 },
  { scenario: 'one read succeeds', checked: 1, failed: 1 },
  { scenario: 'no reads are due', checked: 0, failed: 0 },
])('DISC-010 reports RPC health and authority counts when $scenario', async ({ checked, failed }) => {
  const { cg, rpc, run } = setup();
  const readMint = vi.spyOn(rpc, 'getMintInfo')
    .mockRejectedValue(new Error('fixture mint read failed https://rpc.invalid/private'));
  if (checked) readMint.mockResolvedValueOnce(mintInfo);
  if (checked + failed) cg.setNewPools(1, [pool('one'), pool('two')]);
  await run();

  expect(readMint).toHaveBeenCalledTimes(checked + failed);
  const { rows } = await db.query("SELECT last_ok_at, last_error_at, last_error FROM source_health WHERE source = 'rpc'");
  if (checked) {
    expect(rows).toEqual([{ last_ok_at: start, last_error_at: null, last_error: null }]);
  } else if (failed) {
    expect(rows).toEqual([{
      last_ok_at: null, last_error_at: start, last_error: 'fixture mint read failed [redacted URL]',
    }]);
  } else {
    expect(rows).toEqual([]);
  }
  expect(await entries()).toMatchObject([
    { kind: 'DISCOVERY_RUN', at: start, payload: { authority_checked: 0, authority_failed: 0 } },
    { kind: 'AUTHORITY_CHECK', at: start, payload: { checked, failed } },
  ]);
});
