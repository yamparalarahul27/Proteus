import type { Decimal } from 'decimal.js';
import type { Candle, CoinGecko, PoolList, PoolRecord, Timeframe } from '../../src/data/coingecko/client.js';

export class FakeCoinGecko implements CoinGecko {
  private readonly trending = new Map<number, PoolRecord[]>();
  private readonly recent = new Map<number, PoolRecord[]>();
  private pools = new Map<string, PoolRecord>();
  private readonly candles = new Map<string, Candle[]>();
  private prices = new Map<string, Decimal | null>();
  private chart: [Date, Decimal][] = [];
  private error: Error | null = null;

  setTrendingPools(page: number, pools: readonly PoolRecord[]): void {
    this.trending.set(page, [...pools]);
  }

  setNewPools(page: number, pools: readonly PoolRecord[]): void {
    this.recent.set(page, [...pools]);
  }

  setPoolsMulti(pools: readonly PoolRecord[]): void {
    this.pools = new Map(pools.map((pool) => [pool.address, pool]));
  }

  setPoolOhlcv(pool: string, timeframe: Timeframe, candles: readonly Candle[]): void {
    this.candles.set(`${timeframe}:${pool}`, [...candles].sort((a, b) => a.ts.getTime() - b.ts.getTime()));
  }

  setTokenPrices(prices: ReadonlyMap<string, Decimal | null>): void {
    this.prices = new Map(prices);
  }

  setSolMarketChart3d(chart: readonly (readonly [Date, Decimal])[]): void {
    this.chart = chart.map(([ts, price]) => [ts, price]);
  }

  setError(error: Error | null): void {
    this.error = error;
  }

  private checkError(): void {
    if (this.error) throw this.error;
  }

  async trendingPools(page: number): Promise<PoolList> {
    this.checkError();
    return { pools: [...this.trending.get(page) ?? []], skipped: 0 };
  }

  async newPools(page: number): Promise<PoolList> {
    this.checkError();
    return { pools: [...this.recent.get(page) ?? []], skipped: 0 };
  }

  async poolsMulti(addresses: readonly string[]): Promise<PoolList> {
    this.checkError();
    const pools: PoolRecord[] = [];
    for (const address of addresses) {
      const pool = this.pools.get(address);
      if (pool) pools.push(pool);
    }
    return { pools, skipped: 0 };
  }

  async poolOhlcv(pool: string, timeframe: Timeframe, limit: number): Promise<Candle[]> {
    this.checkError();
    const candles = this.candles.get(`${timeframe}:${pool}`) ?? [];
    return candles.slice(Math.max(0, candles.length - limit));
  }

  async tokenPrices(mints: readonly string[]): Promise<Map<string, Decimal | null>> {
    this.checkError();
    return new Map(mints.map((mint) => [mint, this.prices.get(mint) ?? null]));
  }

  async solMarketChart3d(): Promise<[Date, Decimal][]> {
    this.checkError();
    return this.chart.map(([ts, price]) => [ts, price]);
  }
}
