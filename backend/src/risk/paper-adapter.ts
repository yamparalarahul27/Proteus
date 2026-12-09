import type { TryEnter } from '../books/runner.js';
import { checkEntry, type EntryCheckDeps } from './checks.js';

export function createPaperAdapter(deps: Omit<EntryCheckDeps, 'settings'>): TryEnter {
  return async (candidate, { book, mode, settings, tokenDecimals, dataTimes }) => {
    const result = await checkEntry({ ...deps, settings }, { book, candidate, mode, wallet: null, tokenDecimals, dataTimes });
    if (!result.ok) return { reject: result.code };

    // B10 passes result.notional and result.quote to enterPaper here.
    return { reject: 'NOT_IMPLEMENTED' };
  };
}
