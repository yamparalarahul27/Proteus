import type { SolanaRpc } from '../data/solana/rpc.js';
import { submittedSignals } from '../db/repos/signals.js';
import { completeLive, failLive, type LiveSettlementDeps } from './alert-fill.js';
import { reportSignalFailure } from './signals.js';

export function createReconciler(deps: LiveSettlementDeps & {
  rpc: Pick<SolanaRpc, 'getSignatureStatus' | 'isBlockhashValid'>;
  isExecuting(id: string): boolean;
}) {
  return async function reconcile() {
    for (const row of await submittedSignals(deps.db)) {
      if (deps.isExecuting(row.id)) continue;
      try {
        const signature = row.tx_signature;
        if (!signature) throw new Error('Submitted signal without a signature');
        const lookup = () => deps.rpc.getSignatureStatus(signature, { includeProcessed: true });
        let status = await lookup();
        let expired = false;
        if (status === 'not_found' && row.recent_blockhash && !await deps.rpc.isBlockhashValid(row.recent_blockhash)) {
          expired = true;
          status = await lookup();
        }
        if (status === 'confirmed' || status === 'finalized') {
          if (!row.quote_in_raw || !row.quote_out_raw) throw new Error('Submitted signal without quoted amounts');
          await completeLive(deps, row, { inRaw: row.quote_in_raw, outRaw: row.quote_out_raw });
        } else if (status === 'failed') {
          await failLive(deps, row, 'ON_CHAIN_FAILED');
        } else if (status === 'not_found' && expired) {
          await failLive(deps, row, 'NOT_LANDED');
        }
      } catch {
        await reportSignalFailure(deps, 'reconcile', row, 'Could not reconcile submitted signal');
      }
    }
  };
}
