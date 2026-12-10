import type { SolanaRpc } from '../data/solana/rpc.js';
import { submittedSignals } from '../db/repos/signals.js';
import { completeAlert, failAlert } from './alert-fill.js';
import { reportSignalFailure, type SignalDeps } from './signals.js';

const notLandedMs = 90_000;

export function createReconciler(deps: SignalDeps & { rpc: Pick<SolanaRpc, 'getSignatureStatus'>; isExecuting(id: string): boolean }) {
  return async function reconcile() {
    for (const row of await submittedSignals(deps.db)) {
      if (deps.isExecuting(row.id)) continue;
      try {
        if (!row.tx_signature) throw new Error('Submitted signal without a signature');
        const status = await deps.rpc.getSignatureStatus(row.tx_signature, { includeProcessed: true });
        if (status === 'confirmed' || status === 'finalized') {
          if (!row.quote_in_raw || !row.quote_out_raw) throw new Error('Submitted signal without quoted amounts');
          await completeAlert(deps, row, { inRaw: row.quote_in_raw, outRaw: row.quote_out_raw });
        } else if (status === 'failed') {
          await failAlert(deps, row, 'ON_CHAIN_FAILED');
        } else if (status === 'not_found' && deps.clock.now().getTime() - row.updated_at.getTime() >= notLandedMs) {
          await failAlert(deps, row, 'NOT_LANDED');
        }
      } catch {
        await reportSignalFailure(deps, 'reconcile', row, 'Could not reconcile submitted signal');
      }
    }
  };
}
