import { getSettings } from '../../src/config/settings.js';
import type { PoolRecord } from '../../src/data/coingecko/client.js';
import { createDiscovery } from '../../src/data/discovery.js';
import { append, listJournal } from '../../src/journal/journal.js';
import { d } from '../../src/lib/money.js';
import { FakeClock } from '../fakes/fake-clock.js';
import { FakeCoinGecko } from '../fakes/fake-coingecko.js';
import { createFakeRpc } from '../fakes/fake-rpc.js';
import { db } from './db.js';

export const start = new Date('2026-01-02T12:00:00Z');
export const hour = 3_600_000;
export const day = 24 * hour;
export const excludedMints = [
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  'So11111111111111111111111111111111111111112',
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
  'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v',
];

export function pool(id: string, overrides: Partial<PoolRecord> = {}): PoolRecord {
  return {
    address: `pool-${id}`, tokenMint: `mint-${id}`, tokenName: `Token ${id}`, tokenSymbol: id.toUpperCase(),
    tokenDecimals: 9, tokenImageUrl: null, quoteMint: excludedMints[0]!, dex: 'orca', name: `${id} / USDC`,
    liquidityUsd: d('100000.00000000001'), volume24hUsd: d('75000.25'), priceUsd: d('0.000000000987654321'),
    priceChange24hPct: d('-0.27'), poolCreatedAt: new Date('2025-12-31T12:00:00Z'), ...overrides,
  };
}

export function setup(options: { rpc?: ReturnType<typeof createFakeRpc>; journal?: { append: typeof append } } = {}) {
  const cg = new FakeCoinGecko();
  const clock = new FakeClock(start);
  const rpc = options.rpc ?? createFakeRpc();
  const discovery = createDiscovery({
    db, cg, rpc, clock, getSettings: () => getSettings(db), journal: options.journal ?? { append },
  });
  return { cg, clock, rpc, run: discovery.run };
}

export const entries = () => listJournal(db, { fromSeq: 0, limit: 20 });
