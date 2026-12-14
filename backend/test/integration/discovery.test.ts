import { address } from '@solana/kit';
import { beforeEach, expect, it, vi } from 'vitest';
import { getSettings, seedSettings, setSetting } from '../../src/config/settings.js';
import { append } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { db } from '../support/db.js';
import { day, entries, excludedMints, hour, pool, setup, start } from '../support/discovery.js';

async function ranks() {
  return (await db.query('SELECT address, trending_rank FROM pools ORDER BY address')).rows;
}

beforeEach(async () => {
  await seedSettings(db);
  // These tests exercise the new-pools feed, which is off by default.
  await setSetting(db, 'new_pages', 1);
});

it('DISC-001 upserts both feeds, ranks in page order, and clears departed ranks', async () => {
  const { cg, clock, run } = setup();
  const a = pool('a');
  const b = { ...pool('b'), pagePosition: 3 };
  const c = pool('c');
  const dPool = pool('d', { quoteMint: null, dex: null, name: null, volume24hUsd: null });
  await setSetting(db, 'new_pages', 2);
  cg.setTrendingPools(2, [c, a]);
  cg.setNewPools(1, [c]);
  cg.setNewPools(2, [dPool]);
  const trending = vi.spyOn(cg, 'trendingPools').mockResolvedValueOnce({ pools: [a, b], skipped: 1 });
  const recent = vi.spyOn(cg, 'newPools');
  await run();

  expect(trending.mock.calls).toEqual([[1], [2]]);
  expect(recent.mock.calls).toEqual([[1], [2]]);
  expect(await ranks()).toEqual([
    { address: a.address, trending_rank: 1 }, { address: b.address, trending_rank: 3 },
    { address: c.address, trending_rank: 4 }, { address: dPool.address, trending_rank: null },
  ]);
  expect((await db.query('SELECT * FROM pools WHERE address = $1', [a.address])).rows[0]).toMatchObject({
    token_mint: a.tokenMint, quote_mint: a.quoteMint, dex: a.dex, name: a.name,
    liquidity_usd: a.liquidityUsd.toFixed(), volume_24h_usd: a.volume24hUsd?.toFixed(), price_usd: a.priceUsd.toFixed(),
    price_change_24h_pct: '-0.27', pool_created_at: a.poolCreatedAt, updated_at: start,
  });
  expect((await db.query('SELECT * FROM pools WHERE address = $1', [dPool.address])).rows[0]).toMatchObject({
    quote_mint: '', dex: '', name: '', volume_24h_usd: '0',
  });

  clock.advance(hour);
  cg.setTrendingPools(1, [{ ...b, pagePosition: 1, tokenName: 'Renamed', tokenSymbol: 'B2' }]);
  cg.setTrendingPools(2, []);
  cg.setNewPools(1, [a]);
  cg.setNewPools(2, []);
  await run();
  expect(await ranks()).toEqual([
    { address: a.address, trending_rank: null }, { address: b.address, trending_rank: 1 },
    { address: c.address, trending_rank: null }, { address: dPool.address, trending_rank: null },
  ]);
  expect((await db.query('SELECT * FROM tokens WHERE mint = $1', [b.tokenMint])).rows[0]).toMatchObject({
    name: 'Renamed', symbol: 'B2', first_seen_at: start, last_seen_at: clock.now(), decimals: null,
  });
  expect((await db.query('SELECT last_seen_at FROM tokens WHERE mint = $1', [c.tokenMint])).rows)
    .toEqual([{ last_seen_at: start }]);

  cg.setTrendingPools(1, []);
  await run();
  expect(await ranks()).toEqual([a, b, c, dPool].map(({ address }) => ({ address, trending_rank: null })));
});

it('DISC-002 filters foreign pools and uses the seeded or overridden base-mint exclusions', async () => {
  const { cg, run } = setup();
  expect((await getSettings(db)).excluded_mints).toEqual(excludedMints);
  const foreign = { ...pool('foreign'), network: 'eth' };
  const excluded = excludedMints.map((tokenMint, i) => pool(`excluded-${i}`, { tokenMint }));
  const keep = pool('keep');
  cg.setTrendingPools(1, [foreign, ...excluded, keep]);
  cg.setNewPools(1, excluded);
  await run();
  expect(await ranks()).toEqual([{ address: keep.address, trending_rank: 9 }]);
  expect((await db.query('SELECT mint FROM tokens')).rows).toEqual([{ mint: keep.tokenMint }]);

  const custom = pool('custom');
  await setSetting(db, 'excluded_mints', [custom.tokenMint]);
  await seedSettings(db);
  expect((await getSettings(db)).excluded_mints).toEqual([custom.tokenMint]);
  cg.setTrendingPools(1, [custom, excluded[0]!]);
  cg.setNewPools(1, []);
  await run();
  expect(await ranks()).toEqual([
    { address: excluded[0]!.address, trending_rank: 2 }, { address: keep.address, trending_rank: null },
  ]);
});

it('DISC-003 refreshes only tracked main pools in batches of 30, including the age boundary', async () => {
  const { cg, clock, run } = setup();
  await setSetting(db, 'track_days', 2);
  const old = pool('old');
  const tracked = Array.from({ length: 31 }, (_, i) => pool(`tracked-${i}`));
  const alternate = pool('alternate', { tokenMint: tracked[0]!.tokenMint, liquidityUsd: d(5) });
  cg.setNewPools(1, [old, alternate, ...tracked]);
  await run();

  await db.query('UPDATE tokens SET last_seen_at = $1 WHERE mint = $2', [new Date(+start - 1), old.tokenMint]);
  clock.advance(2 * day);
  cg.setNewPools(1, []);
  const refreshed = {
    liquidityUsd: d('250000.01'), volume24hUsd: d('85000.123'), priceUsd: d('0.000000000128'),
    priceChange24hPct: null, name: 'Old market metadata from refresh',
  };
  cg.setPoolsMulti([old, alternate, ...tracked].map((record) => ({ ...record, ...refreshed })));
  const multi = vi.spyOn(cg, 'poolsMulti');
  await run();

  expect(multi.mock.calls.map(([batch]) => batch.length)).toEqual([30, 1]);
  expect(multi.mock.calls.flatMap(([batch]) => batch).sort()).toEqual(tracked.map(({ address }) => address).sort());
  expect((await db.query('SELECT * FROM pools WHERE updated_at = $1', [clock.now()])).rows).toHaveLength(31);
  expect((await db.query('SELECT * FROM pools WHERE address = $1', [tracked[0]!.address])).rows[0])
    .toMatchObject({ liquidity_usd: '250000.01', volume_24h_usd: '85000.123', price_usd: '0.000000000128',
      price_change_24h_pct: null, name: tracked[0]!.name });
  expect((await db.query('SELECT last_seen_at FROM tokens WHERE mint = $1', [tracked[0]!.tokenMint])).rows)
    .toEqual([{ last_seen_at: start }]);
});

it('DISC-004 selects the highest-liquidity pool and reselects after a refresh', async () => {
  const { cg, run } = setup();
  const a = pool('a', { liquidityUsd: d('100000.00000000002') });
  const b = pool('b', { tokenMint: a.tokenMint });
  cg.setTrendingPools(1, [b]);
  cg.setNewPools(1, [a]);
  await run();
  expect((await db.query('SELECT main_pool FROM tokens')).rows).toEqual([{ main_pool: a.address }]);

  cg.setPoolsMulti([{ ...a, liquidityUsd: d('25000') }]);
  cg.setNewPools(1, []);
  await run();
  expect((await db.query('SELECT main_pool FROM tokens')).rows).toEqual([{ main_pool: b.address }]);
});

it('DISC-005 checks unchecked and stale authorities and preserves values on a mint read failure', async () => {
  const unchecked = pool('unchecked');
  const stale = pool('stale');
  const recent = pool('recent');
  const failing = pool('failing');
  const authority = address(excludedMints[0]!);
  const rpc = createFakeRpc({ mintInfos: {
    [unchecked.tokenMint]: { decimals: 5, mintAuthority: authority, freezeAuthority: null },
    [stale.tokenMint]: { decimals: 6, mintAuthority: null, freezeAuthority: authority },
  } });
  const { cg, clock, run } = setup({ rpc });
  await setSetting(db, 'screen_authority_recheck_hours', 2);
  cg.setNewPools(1, [unchecked, stale, recent, failing]);
  await run();

  await db.query(`
    UPDATE tokens SET decimals = 8, mint_authority = 'old-mint', freeze_authority = 'old-freeze',
      authority_checked_at = CASE WHEN mint = $2 THEN $3::timestamptz ELSE $3::timestamptz - interval '1 millisecond' END
    WHERE mint = ANY($1::text[])
  `, [[recent.tokenMint, stale.tokenMint, failing.tokenMint], recent.tokenMint, start]);
  await db.query('UPDATE tokens SET authority_checked_at = NULL WHERE mint = $1', [unchecked.tokenMint]);
  clock.advance(2 * hour);
  const read = vi.spyOn(rpc, 'getMintInfo');
  await run();

  expect(read.mock.calls.flat().sort()).toEqual([failing.tokenMint, stale.tokenMint, unchecked.tokenMint]);
  expect((await db.query(`
    SELECT mint, decimals, mint_authority, freeze_authority, authority_checked_at FROM tokens ORDER BY mint
  `)).rows).toEqual([
    { mint: failing.tokenMint, decimals: 8, mint_authority: 'old-mint', freeze_authority: 'old-freeze', authority_checked_at: new Date(+start - 1) },
    { mint: recent.tokenMint, decimals: 8, mint_authority: 'old-mint', freeze_authority: 'old-freeze', authority_checked_at: start },
    { mint: stale.tokenMint, decimals: 6, mint_authority: null, freeze_authority: authority, authority_checked_at: clock.now() },
    { mint: unchecked.tokenMint, decimals: 5, mint_authority: authority, freeze_authority: null, authority_checked_at: clock.now() },
  ]);
  expect((await db.query("SELECT last_ok_at FROM source_health WHERE source = 'rpc'")).rows)
    .toEqual([{ last_ok_at: clock.now() }]);
});

it.each(['trendingPools', 'newPools', 'poolsMulti'] as const)(
  'DISC-006 rolls back the run and records a %s failure', async (operation) => {
    const { cg, clock, run } = setup();
    const original = pool('original');
    cg.setTrendingPools(1, [original]);
    await run();
    const storedTokens = (await db.query('SELECT * FROM tokens')).rows;
    const storedPools = (await db.query('SELECT * FROM pools')).rows;
    const storedRpcHealth = (await db.query("SELECT * FROM source_health WHERE source = 'rpc'")).rows;
    const storedJournal = await entries();

    clock.advance(hour);
    cg.setTrendingPools(1, [pool('new')]);
    vi.spyOn(cg, operation).mockRejectedValueOnce(new Error('upstream unavailable https://api.invalid/private'));
    await expect(run()).rejects.toThrow('upstream unavailable');
    expect((await db.query('SELECT * FROM tokens')).rows).toEqual(storedTokens);
    expect((await db.query('SELECT * FROM pools')).rows).toEqual(storedPools);
    expect((await db.query('SELECT * FROM source_health ORDER BY source')).rows).toEqual([{
      source: 'coingecko', last_ok_at: start, last_error_at: clock.now(), last_error: 'upstream unavailable [redacted URL]',
    }, ...storedRpcHealth]);
    expect(storedJournal[0]).toMatchObject({ kind: 'DISCOVERY_RUN', at: start });
    expect(await entries()).toMatchObject([
      ...storedJournal,
      { kind: 'JOB_FAILED', at: clock.now(), payload: { job: 'discovery', error: 'upstream unavailable [redacted URL]' } },
    ]);
  },
);

it('DISC-007 journals counts for accepted pools, refreshed pools, and all stored tokens', async () => {
  const { cg, clock, run } = setup();
  const old = pool('old');
  const shared = pool('shared');
  cg.setNewPools(1, [old, shared]);
  await run();

  clock.advance(day);
  const extra = pool('extra');
  cg.setTrendingPools(1, [shared, pool('excluded', { tokenMint: excludedMints[0]! })]);
  cg.setNewPools(1, [shared, extra]);
  cg.setPoolsMulti([shared]);
  await run();
  expect((await entries()).filter(({ kind }) => kind === 'DISCOVERY_RUN')).toMatchObject([
    { kind: 'DISCOVERY_RUN', at: start, payload: { trending: 0, new: 2, refreshed: 0, tokens_total: 2 } },
    { kind: 'DISCOVERY_RUN', at: clock.now(), payload: { trending: 1, new: 2, refreshed: 1, tokens_total: 3 } },
  ]);
});

it('DISC-007 rolls back market and health changes when the success journal cannot commit', async () => {
  const failed = new Error('fixture journal failure');
  const journal = { append: vi.fn<typeof append>(async (tx, event) => {
    expect((await tx.query('SELECT mint FROM tokens')).rows).toEqual([{ mint: 'mint-probe' }]);
    expect((await db.query('SELECT mint FROM tokens')).rows).toEqual([]);
    await append(tx, event);
    throw failed;
  }) };
  const { cg, rpc, run } = setup({ journal });
  const readMint = vi.spyOn(rpc, 'getMintInfo');
  cg.setNewPools(1, [pool('probe')]);
  await expect(run()).rejects.toBe(failed);
  expect(journal.append).toHaveBeenCalledOnce();
  expect(readMint).not.toHaveBeenCalled();
  expect((await db.query('SELECT mint FROM tokens')).rows).toEqual([]);
  expect(await ranks()).toEqual([]);
  expect((await db.query('SELECT source FROM source_health')).rows).toEqual([]);
  expect(await entries()).toEqual([]);
});

it('DISC-011 skips the new-pools feed by default, so only trending tokens are added', async () => {
  await db.query("DELETE FROM settings WHERE key = 'new_pages'");
  await seedSettings(db);
  expect((await getSettings(db)).new_pages).toBe(0);
  const { cg, run } = setup();
  const a = pool('a');
  cg.setTrendingPools(1, [a]);
  cg.setNewPools(1, [pool('fresh')]);
  const recent = vi.spyOn(cg, 'newPools');

  await run();

  expect(recent).not.toHaveBeenCalled();
  expect((await db.query('SELECT mint FROM tokens ORDER BY mint')).rows).toEqual([{ mint: a.tokenMint }]);
});

it('DISC-012 stores a token image URL and keeps it when a later response has none', async () => {
  const { cg, run } = setup();
  const image = 'https://coin-images.coingecko.com/coins/images/1/large/a.png?1700000000';
  const a = pool('a', { tokenImageUrl: image });
  const b = pool('b');
  cg.setTrendingPools(1, [a, b]);
  await run();
  const images = async () => (await db.query('SELECT mint, image_url FROM tokens ORDER BY mint')).rows;
  expect(await images()).toEqual([{ mint: a.tokenMint, image_url: image }, { mint: b.tokenMint, image_url: null }]);

  const newer = 'https://assets.geckoterminal.com/b-token';
  cg.setTrendingPools(1, [{ ...a, tokenImageUrl: null }, { ...b, tokenImageUrl: newer }]);
  await run();
  expect(await images()).toEqual([{ mint: a.tokenMint, image_url: image }, { mint: b.tokenMint, image_url: newer }]);
});

it('DISC-013 fills only missing token logos from tracked-pool refreshes', async () => {
  const { cg, clock, run } = setup();
  const originalLogo = 'https://coin-images.coingecko.com/original.png';
  const refreshedLogo = 'https://coin-images.coingecko.com/refreshed.png';
  const existing = pool('existing', { tokenImageUrl: originalLogo });
  const missing = pool('missing');
  const unavailable = pool('unavailable');
  cg.setTrendingPools(1, [existing, missing, unavailable]);
  await run();

  clock.advance(hour);
  cg.setTrendingPools(1, []);
  cg.setPoolsMulti([existing, missing, unavailable].map((record) => ({
    ...record,
    tokenName: 'Name from refresh',
    tokenSymbol: 'REFRESH',
    tokenImageUrl: record === unavailable ? null : refreshedLogo,
  })));
  const multi = vi.spyOn(cg, 'poolsMulti');
  await run();

  expect(multi.mock.calls).toEqual([[[existing.address, missing.address, unavailable.address]]]);
  const { rows } = await db.query(`
    SELECT mint, symbol, name, image_url, first_seen_at, last_seen_at FROM tokens ORDER BY mint
  `);
  const expected = [[existing, originalLogo], [missing, refreshedLogo], [unavailable, null]] as const;
  expect(rows).toEqual(expected.map(([record, image_url]) => ({
    mint: record.tokenMint,
    symbol: record.tokenSymbol,
    name: record.tokenName,
    image_url,
    first_seen_at: start,
    last_seen_at: start,
  })));
});
