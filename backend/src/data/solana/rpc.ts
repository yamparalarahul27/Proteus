import {
  address, isAddress, signature, type Address, type GetAccountInfoApi, type GetBalanceApi,
  type GetSignatureStatusesApi, type GetTokenAccountsByOwnerApi, type Rpc,
} from '@solana/kit';
import { z } from 'zod';
import { ExternalDataError } from '../../lib/errors.js';
import { USDC_MINT } from './constants.js';

const authority = z.string().refine(isAddress).transform(address).nullable();
const mintInfoSchema = z.object({
  decimals: z.int().min(0).max(255),
  mintAuthority: authority,
  freezeAuthority: authority,
});
const mintResponseSchema = z.object({
  value: z.object({
    data: z.object({
      program: z.enum(['spl-token', 'spl-token-2022']),
      parsed: z.object({ type: z.literal('mint'), info: mintInfoSchema }),
    }),
  }),
});
export const signatureStatusSchema = z.object({
  value: z.tuple([z.object({
    confirmationStatus: z.enum(['processed', 'confirmed', 'finalized']).nullable(),
    err: z.union([z.null(), z.string(), z.record(z.string(), z.unknown())]),
  }).nullable()]),
}).transform(({ value: [status] }): SignatureStatus => {
  if (!status) return 'not_found';
  if (status.err !== null) return 'failed';
  return status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized'
    ? status.confirmationStatus : 'processed';
});
const balanceSchema = z.object({ value: z.bigint().nonnegative() });
const usdcAccountsSchema = z.object({
  value: z.array(z.object({
    account: z.object({
      data: z.object({
        parsed: z.object({
          type: z.literal('account'),
          info: z.object({
            mint: z.literal(USDC_MINT),
            tokenAmount: z.object({ amount: z.string().regex(/^\d+$/).transform((amount) => BigInt(amount)) }),
          }),
        }),
      }),
    }),
  })),
});

export interface MintInfo {
  decimals: number;
  mintAuthority: Address | null;
  freezeAuthority: Address | null;
}

export type SignatureStatus = 'processed' | 'confirmed' | 'finalized' | 'failed' | 'not_found';

export interface Balances {
  lamports: bigint;
  usdcRaw: bigint;
}

export interface SolanaRpc {
  getMintInfo(mint: string): Promise<MintInfo>;
  getSignatureStatus(sig: string, options?: { includeProcessed?: boolean }): Promise<SignatureStatus>;
  getBalances(owner: string): Promise<Balances>;
}

interface RpcOptions {
  rpc: Rpc<GetAccountInfoApi & GetSignatureStatusesApi & GetBalanceApi & GetTokenAccountsByOwnerApi>;
  onOk?(source: 'rpc'): void | Promise<void>;
  onError?(source: 'rpc', message: string): void | Promise<void>;
}

export function createRpc({ rpc, onOk, onError }: RpcOptions): SolanaRpc {
  async function fail(method: keyof SolanaRpc, detail: string): Promise<never> {
    const message = `Solana RPC ${method}: ${detail}`;
    try {
      await onError?.('rpc', message);
    } catch {
      // Preserve the RPC failure when health reporting is unavailable.
    }
    throw new ExternalDataError(message);
  }

  async function request<T>(method: keyof SolanaRpc, schema: z.ZodType<T>, send: () => Promise<unknown>): Promise<T> {
    let response: unknown;
    try {
      response = await send();
    } catch {
      return fail(method, 'request failed');
    }
    const parsed = schema.safeParse(response);
    if (!parsed.success) return fail(method, 'response did not match its schema');
    await onOk?.('rpc');
    return parsed.data;
  }

  return {
    async getMintInfo(mint) {
      const key = address(mint);
      const result = await request('getMintInfo', mintResponseSchema, () =>
        rpc.getAccountInfo(key, { encoding: 'jsonParsed' }).send());
      return result.value.data.parsed.info;
    },
    async getSignatureStatus(sig, options) {
      const key = signature(sig);
      const status = await request('getSignatureStatus', signatureStatusSchema, () =>
        rpc.getSignatureStatuses([key], { searchTransactionHistory: true }).send());
      return status === 'processed' && !options?.includeProcessed ? 'not_found' : status;
    },
    async getBalances(owner) {
      const key = address(owner);
      const result = await request('getBalances', z.tuple([balanceSchema, usdcAccountsSchema]), () => Promise.all([
        rpc.getBalance(key, { commitment: 'confirmed' }).send(),
        rpc.getTokenAccountsByOwner(key, { mint: USDC_MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }).send(),
      ]));
      const [balance, accounts] = result;
      const usdcRaw = accounts.value.reduce((sum, { account }) => sum + account.data.parsed.info.tokenAmount.amount, 0n);
      return { lamports: balance.value, usdcRaw };
    },
  };
}
