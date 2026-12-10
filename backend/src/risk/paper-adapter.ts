import type { TryEnter } from '../books/runner.js';
import { enterPaper } from '../execution/paper.js';
import { RiskRejectError } from '../lib/errors.js';
import type { PositionEvents } from '../positions/events.js';
import { checkEntry, type EntryCheckDeps } from './checks.js';

export function createPaperAdapter(deps: Omit<EntryCheckDeps, 'settings'> & PositionEvents): TryEnter {
  return async (candidate, { book, mode, settings, tokenDecimals, dataTimes }) => {
    const result = await checkEntry({ ...deps, settings }, { book, candidate, mode, wallet: null, tokenDecimals, dataTimes });
    if (!result.ok) return { reject: result.code };

    try {
      await enterPaper({ ...deps, settings }, {
        book, candidate, notional: result.notional, quote: result.quote, token: { decimals: tokenDecimals },
      });
    } catch (error) {
      if (error instanceof RiskRejectError) return { reject: error.code };
      throw error;
    }
    return 'entered';
  };
}
