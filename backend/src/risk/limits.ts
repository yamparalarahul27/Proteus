import type { Settings } from '../config/settings.js';
import { d } from '../lib/money.js';

export type EntryMode = 'paper' | 'alert' | 'auto';

type LimitSettings = Pick<Settings,
  `${'paper' | 'live'}_${'risk_per_trade_usd' | 'max_open_per_book' | 'pot_usd' | 'daily_loss_limit_usd'}`
>;

export function limitsFor(mode: EntryMode, settings: LimitSettings) {
  const prefix = mode === 'paper' ? 'paper' : 'live';
  return {
    riskUsd: d(settings[`${prefix}_risk_per_trade_usd`]),
    maxOpen: settings[`${prefix}_max_open_per_book`],
    potUsd: d(settings[`${prefix}_pot_usd`]),
    dailyLossLimitUsd: d(settings[`${prefix}_daily_loss_limit_usd`]),
  };
}
