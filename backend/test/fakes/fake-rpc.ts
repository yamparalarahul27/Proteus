import { isJsonRpcPayload, type RpcResponse, type RpcTransport } from '@solana/kit';
import type { Balances, MintInfo, SignatureStatus, SolanaRpc } from '../../src/data/solana/rpc.js';

type FakeRpcOptions = {
  mintInfos?: Readonly<Record<string, MintInfo>>;
  statuses?: Readonly<Record<string, SignatureStatus>>;
  balances?: Readonly<Record<string, Balances>>;
  tokenBalances?: Readonly<Record<string, Readonly<Record<string, bigint>>>>;
  blockhashValidity?: Readonly<Record<string, boolean>>;
};

export function createFakeRpc(options: FakeRpcOptions = {}): SolanaRpc {
  return {
    async getMintInfo(mint) {
      const info = options.mintInfos?.[mint];
      if (!info) throw new Error('No fake mint info configured');
      return { ...info };
    },
    async getSignatureStatus(sig) {
      return options.statuses?.[sig] ?? 'not_found';
    },
    async getBalances(owner) {
      return { ...(options.balances?.[owner] ?? { lamports: 0n, usdcRaw: 0n }) };
    },
    async getTokenBalance(owner, mint) {
      return options.tokenBalances?.[owner]?.[mint] ?? 0n;
    },
    async isBlockhashValid(hash) {
      return options.blockhashValidity?.[hash] ?? true;
    },
  };
}

export function createFakeRpcTransport(respond: (method: string, params: unknown) => unknown): RpcTransport {
  return async <TResponse>({ payload }: Parameters<RpcTransport>[0]): Promise<RpcResponse<TResponse>> => {
    if (!isJsonRpcPayload(payload) || !('id' in payload)) throw new Error('Expected a JSON-RPC request');
    const result = await respond(payload.method, payload.params);
    return { jsonrpc: '2.0', id: payload.id, result } as RpcResponse<TResponse>;
  };
}
