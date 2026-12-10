import { getAddMemoInstruction, LEGACY_MEMO_PROGRAM_ADDRESS_V3 } from '@solana-program/memo';
import {
  appendTransactionMessageInstruction, createKeyPairSignerFromBytes, createTransactionMessage,
  getBase64EncodedWireTransaction, getSignatureFromTransaction,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
  type GetBlockHeightApi, type GetLatestBlockhashApi, type GetSignatureStatusesApi,
  type Rpc, type SendTransactionApi, type TransactionPartialSigner,
} from '@solana/kit';
import { walletSecretSchema } from '../../config/env.js';
import { ConfigError, ExternalDataError, MemoTimeoutError } from '../../lib/errors.js';
import { signatureStatusSchema } from './rpc.js';

const commitment = 'confirmed';
const pollIntervalMs = 2_000;
const confirmationTimeoutMs = 60_000;

export async function buildMemoTransactionMessage(text: string, signer: TransactionPartialSigner, rpc: Rpc<GetLatestBlockhashApi>) {
  const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment }).send();
  const message = createTransactionMessage({ version: 0 });
  const withPayer = setTransactionMessageFeePayerSigner(signer, message);
  const withLifetime = setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, withPayer);
  const instruction = getAddMemoInstruction({ memo: text }, { programAddress: LEGACY_MEMO_PROGRAM_ADDRESS_V3 });
  return appendTransactionMessageInstruction(instruction, withLifetime);
}

interface MemoOptions {
  rpc: Rpc<GetLatestBlockhashApi & GetBlockHeightApi & GetSignatureStatusesApi & SendTransactionApi>;
  sleep(ms: number): Promise<void>;
}

export function createMemo({ rpc, sleep }: MemoOptions) {
  async function prepareMemo(text: string, signer: TransactionPartialSigner) {
    const message = await buildMemoTransactionMessage(text, signer, rpc);
    const transaction = await signTransactionMessageWithSigners(message);
    const signature = getSignatureFromTransaction(transaction);
    const { lastValidBlockHeight } = message.lifetimeConstraint;

    async function send() {
      const controller = new AbortController();
      const rpcOptions = { abortSignal: controller.signal };

      async function sendAndPoll() {
        await rpc.sendTransaction(getBase64EncodedWireTransaction(transaction), {
          encoding: 'base64', preflightCommitment: commitment,
        }).send(rpcOptions);

        for (;;) {
          controller.signal.throwIfAborted();
          const response = await rpc.getSignatureStatuses([signature]).send(rpcOptions);
          const status = signatureStatusSchema.safeParse(response);
          if (!status.success) throw new ExternalDataError('Solana Memo signature status did not match its schema');
          if (status.data === 'failed') throw new Error('Solana Memo transaction failed');
          if (status.data === 'confirmed' || status.data === 'finalized') return signature;

          const height = await rpc.getBlockHeight({ commitment }).send(rpcOptions);
          if (height > lastValidBlockHeight) throw new MemoTimeoutError(signature, 'blockhash_expired');
          await sleep(pollIntervalMs);
        }
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new MemoTimeoutError(signature, 'deadline');
          reject(error);
          controller.abort(error);
        }, confirmationTimeoutMs);
      });

      try {
        return await Promise.race([sendAndPoll(), deadline]);
      } finally {
        clearTimeout(timer);
      }
    }

    return { signature, lastValidBlockHeight, send };
  }

  return {
    prepareMemo,
    async sendMemo(text: string, signer: TransactionPartialSigner) {
      return (await prepareMemo(text, signer)).send();
    },
    getFinalizedBlockHeight: () => rpc.getBlockHeight({ commitment: 'finalized' }).send(),
  };
}

export async function keypairFromSecret(jsonArrayString: string) {
  const parsed = walletSecretSchema.safeParse(jsonArrayString);
  if (!parsed.success) throw new ConfigError('Expected a JSON array of 64 Solana keypair bytes');
  try {
    return await createKeyPairSignerFromBytes(parsed.data);
  } catch {
    throw new ConfigError('Invalid Solana keypair bytes');
  }
}
