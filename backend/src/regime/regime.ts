import type { Decimal } from 'decimal.js';
import type { Settings } from '../config/settings.js';
import { ExternalDataError } from '../lib/errors.js';
import { d } from '../lib/money.js';

export type RegimeSettings = Pick<Settings, 'regime_breadth_min_count' | 'regime_breadth_min_pct'>;
export type RegimeState = 'RISK_ON' | 'RISK_OFF';

export interface RegimeFields {
  sol_price: Decimal;
  sol_3d_avg: Decimal;
  breadth_up_pct: Decimal;
  breadth_count: number;
  state: RegimeState;
}

interface RegimeInput {
  solPrices: readonly (readonly [Date, Decimal])[];
  passed: readonly { priceChange24hPct: Decimal | null }[];
  settings: RegimeSettings;
}

export function computeRegime({ solPrices, passed, settings }: RegimeInput): RegimeFields {
  const last = solPrices.at(-1);
  if (!last) throw new ExternalDataError('CoinGecko solMarketChart3d: no SOL prices');

  const [, sol_price] = last;
  const sol_3d_avg = solPrices.reduce((sum, [, price]) => sum.plus(price), d(0)).div(solPrices.length);
  let breadth_count = 0;
  let up = 0;
  for (const { priceChange24hPct } of passed) {
    if (priceChange24hPct === null) continue;
    breadth_count++;
    if (priceChange24hPct.gt(0)) up++;
  }

  const breadth_up_pct = breadth_count ? d(up).times(100).div(breadth_count) : d(0);
  const state = sol_price.gt(sol_3d_avg) && breadth_count >= settings.regime_breadth_min_count
    && breadth_up_pct.gt(settings.regime_breadth_min_pct) ? 'RISK_ON' : 'RISK_OFF';

  return { sol_price, sol_3d_avg, breadth_up_pct, breadth_count, state };
}
