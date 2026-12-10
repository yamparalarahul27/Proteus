import { readFileSync } from 'node:fs';
import {
  AccountRole, address, appendTransactionMessageInstruction, blockhash, compileTransaction, createSolanaRpcFromTransport,
  createTransactionMessage, generateKeyPairSigner, getBase64EncodedWireTransaction, setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash, signBytes, signTransactionMessageWithSigners,
} from '@solana/kit';
import bs58 from 'bs58';
import { expect, it, vi } from 'vitest';
import { SOL_MINT, USDC_MINT } from '../../src/data/solana/constants.js';
import { buildMemoTransactionMessage, createMemo } from '../../src/data/solana/memo.js';
import { createRpc } from '../../src/data/solana/rpc.js';
import { feePayerOf, signatureOf } from '../../src/data/solana/signature.js';
import { ExternalDataError, MemoTimeoutError } from '../../src/lib/errors.js';
import { createFakeRpcTransport } from '../fakes/fake-rpc.js';

const bonk = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const sig = '3yVkR2xcpLgMWjDUeqnfD3qyqeJA8BSPrhRwJuDsVHVpKRvWcR4xF7e2xJJLkX7LZreWrLFPyAktXXvb1nYRQGAg';
const memoProgram = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`../fixtures/solana/${name}.json`, import.meta.url), 'utf8'));
}

function harness(respond: (method: string, params: unknown) => unknown) {
  const request = vi.fn(respond);
  const kit = createSolanaRpcFromTransport(createFakeRpcTransport(request));
  const onOk = vi.fn();
  const onError = vi.fn();
  return { kit, rpc: createRpc({ rpc: kit, onOk, onError }), request, onOk, onError };
}

it.each([
  ['mint-token', { decimals: 5, mintAuthority: null, freezeAuthority: null }],
  ['mint-token-2022', { decimals: 6, mintAuthority: SOL_MINT, freezeAuthority: USDC_MINT }],
] as const)('RPC-001 parses decimals and authorities from %s', async (name, expected) => {
  const { rpc, request, onOk } = harness(() => fixture(name));

  await expect(rpc.getMintInfo(bonk)).resolves.toEqual(expected);
  expect(request).toHaveBeenCalledWith('getAccountInfo', [bonk, expect.objectContaining({ encoding: 'jsonParsed' })]);
  expect(onOk).toHaveBeenCalledWith('rpc');
});

it.each([null, { data: ['AQIDBA==', 'base64'] }])('RPC-001 rejects missing or unparsed mint data %j', async (value) => {
  const { rpc, onError } = harness(() => ({ context: { slot: 42 }, value }));
  await expect(rpc.getMintInfo(bonk)).rejects.toBeInstanceOf(ExternalDataError);
  expect(onError).toHaveBeenCalledWith('rpc', expect.stringContaining('schema'));
});

async function transactionFixture(version: 'legacy' | 0 | 1) {
  const [payer, cosigner] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
  const withPayer = setTransactionMessageFeePayerSigner(payer, createTransactionMessage({ version }));
  const withBlockhash = setTransactionMessageLifetimeUsingBlockhash({
    blockhash: blockhash('11111111111111111111111111111111'), lastValidBlockHeight: 150n,
  }, withPayer);
  const message = appendTransactionMessageInstruction({
    programAddress: address(memoProgram),
    accounts: [{ address: cosigner.address, role: AccountRole.READONLY_SIGNER, signer: cosigner }],
    data: new Uint8Array([1]),
  }, withBlockhash);
  const signed = await signTransactionMessageWithSigners(message);
  const firstSignature = bs58.encode(await signBytes(payer.keyPair.privateKey, signed.messageBytes));
  return { payer: payer.address, message, signed, firstSignature };
}

it.each(['legacy', 0, 1] as const)('RPC-002 extracts the first signature from a signed version %s transaction', async (version) => {
  const { signed, firstSignature } = await transactionFixture(version);
  expect(signatureOf(getBase64EncodedWireTransaction(signed))).toBe(firstSignature);
});

it('RPC-002 rejects a transaction missing its first signature', async () => {
  const { message } = await transactionFixture(0);
  expect(() => signatureOf(getBase64EncodedWireTransaction(compileTransaction(message)))).toThrow();
});

it.each(['legacy', 0, 1] as const)('RPC-003 extracts the fee payer from signed and unsigned version %s transactions', async (version) => {
  const { signed, message, payer } = await transactionFixture(version);
  expect(feePayerOf(getBase64EncodedWireTransaction(signed))).toBe(payer);
  expect(feePayerOf(getBase64EncodedWireTransaction(compileTransaction(message)))).toBe(payer);
});

it.each([
  ['confirmed', 'confirmed'], ['finalized', 'finalized'], ['failed', 'failed'],
  ['processed', 'not_found'], ['missing', 'not_found'],
] as const)('RPC-004 maps %s to %s', async (wireStatus, expected) => {
  const { rpc, request } = harness(() => ({ context: { slot: 42 }, value: [fixture('signature-statuses')[wireStatus]] }));
  await expect(rpc.getSignatureStatus(sig)).resolves.toBe(expected);
  expect(request).toHaveBeenCalledWith('getSignatureStatuses', [[sig], { searchTransactionHistory: true }]);
});

it('RPC-004 distinguishes a processed signature from an absent one for alert reconciliation', async () => {
  const { rpc } = harness(() => ({ context: { slot: 42 }, value: [fixture('signature-statuses').processed] }));
  await expect(rpc.getSignatureStatus(sig, { includeProcessed: true })).resolves.toBe('processed');
});

it('RPC-004 rejects malformed status data without interpreting it as settled or missing', async () => {
  const { rpc } = harness(() => ({ context: { slot: 42 }, value: [{ confirmationStatus: 'confirmed' }] }));
  await expect(rpc.getSignatureStatus(sig)).rejects.toBeInstanceOf(ExternalDataError);
});

it('RPC-005 sums all USDC token accounts in raw units without rounding', async () => {
  const { rpc, request } = harness((method) => {
    if (method === 'getBalance') return { context: { slot: 42 }, value: 9007199254740993n };
    if (method === 'getTokenAccountsByOwner') return fixture('usdc-accounts');
    throw new Error(`Unexpected RPC method ${method}`);
  });
  await expect(rpc.getBalances(SOL_MINT)).resolves.toEqual({ lamports: 9007199254740993n, usdcRaw: 9007199254741001n });
  expect(request).toHaveBeenCalledWith('getTokenAccountsByOwner', [SOL_MINT, { mint: USDC_MINT }, expect.objectContaining({ encoding: 'jsonParsed' })]);
});

it('RPC-005 returns zero USDC for a wallet with no token accounts', async () => {
  const { rpc } = harness((method) => ({ context: { slot: 42 }, value: method === 'getBalance' ? 10 : [] }));
  await expect(rpc.getBalances(SOL_MINT)).resolves.toEqual({ lamports: 10n, usdcRaw: 0n });
});

it('RPC-006 builds one UTF-8 Memo instruction using a confirmed blockhash and the supplied fee payer', async () => {
  const signer = await generateKeyPairSigner();
  const { kit, request } = harness(() => fixture('latest-blockhash'));
  const message = await buildMemoTransactionMessage('Proof ✓', signer, kit);

  expect(request.mock.calls).toEqual([['getLatestBlockhash', [{ commitment: 'confirmed' }]]]);
  expect(message.feePayer.address).toBe(signer.address);
  expect(message.lifetimeConstraint).toEqual({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 150n });
  expect(message.instructions).toHaveLength(1);
  expect(message.instructions[0]?.programAddress).toBe(memoProgram);
  expect(new TextDecoder().decode(message.instructions[0]?.data)).toBe('Proof ✓');
});

function memoHarness(
  readStatus: () => unknown,
  readHeight = () => 100,
  wait: (ms: number) => Promise<void> = async () => {},
) {
  let sentSignature: string | undefined;
  const { kit, request } = harness(async (method, params) => {
    switch (method) {
      case 'getLatestBlockhash': return fixture('latest-blockhash');
      case 'sendTransaction': {
        if (!Array.isArray(params) || typeof params[0] !== 'string') throw new Error('Missing encoded transaction');
        sentSignature = signatureOf(params[0]);
        return sentSignature;
      }
      case 'getSignatureStatuses': {
        expect(params).toEqual(expect.arrayContaining([[sentSignature]]));
        return { context: { slot: 42 }, value: [await readStatus()] };
      }
      case 'getBlockHeight': return readHeight();
      default: throw new Error(`Unexpected RPC method ${method}`);
    }
  });
  const sleep = vi.fn(wait);
  return { memo: createMemo({ rpc: kit, sleep }), request, sleep, signature: () => sentSignature };
}

it.each(['confirmed', 'finalized'])('RPC-007 sends once and polls over HTTP until %s', async (terminalStatus) => {
  const statuses = fixture('signature-statuses');
  const pending = [statuses.missing, statuses.processed, statuses[terminalStatus]];
  const { memo, request, sleep, signature } = memoHarness(() => pending.shift());
  const result = await memo.sendMemo('Proof', await generateKeyPairSigner());

  expect(result).toBe(signature());
  expect(request.mock.calls.map(([method]) => method)).toEqual([
    'getLatestBlockhash', 'sendTransaction', 'getSignatureStatuses', 'getBlockHeight',
    'getSignatureStatuses', 'getBlockHeight', 'getSignatureStatuses',
  ]);
  expect(request).toHaveBeenCalledWith('sendTransaction', [expect.any(String), {
    encoding: 'base64', preflightCommitment: 'confirmed',
  }]);
  expect(request).toHaveBeenCalledWith('getBlockHeight', [{ commitment: 'confirmed' }]);
  expect(sleep.mock.calls).toEqual([[2_000], [2_000]]);
});

it('RPC-007 throws on a failed transaction even at confirmed commitment', async () => {
  const { memo, sleep } = memoHarness(() => fixture('signature-statuses').failed);
  await expect(memo.sendMemo('Proof', await generateKeyPairSigner())).rejects.toThrow(/transaction failed/i);
  expect(sleep).not.toHaveBeenCalled();
});

it('RPC-007 waits through the last valid block height and carries the signature on expiry', async () => {
  let height = 150;
  const { memo, sleep, signature } = memoHarness(() => null, () => height++);
  const error = await memo.sendMemo('Proof', await generateKeyPairSigner()).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(MemoTimeoutError);
  expect(error).toMatchObject({ signature: signature(), reason: 'blockhash_expired' });
  expect(signature()).toBeTypeOf('string');
  expect(sleep.mock.calls).toEqual([[2_000]]);
});

it.each([false, true])('RPC-007 times out after 60 seconds and keeps the signature (stalled RPC: %s)', async (stalled) => {
  vi.useFakeTimers();
  try {
    let signalFirstPoll!: () => void;
    const firstPoll = new Promise<void>((resolve) => { signalFirstPoll = resolve; });
    const readStatus = vi.fn(() => {
      signalFirstPoll();
      return stalled ? new Promise(() => {}) : null;
    });
    const { memo, signature } = memoHarness(readStatus, undefined, (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    let settled = false;
    const result = memo.sendMemo('Proof', await generateKeyPairSigner()).catch((error: unknown) => error).finally(() => {
      settled = true;
    });

    await Promise.race([firstPoll, result]);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(settled).toBe(false);
    expect(readStatus).toHaveBeenCalledTimes(stalled ? 1 : 30);
    await vi.advanceTimersByTimeAsync(1);
    const error = await result;
    expect(error).toBeInstanceOf(MemoTimeoutError);
    expect(error).toMatchObject({ signature: signature(), reason: 'deadline' });
    expect(signature()).toBeTypeOf('string');
    expect(readStatus).toHaveBeenCalledTimes(stalled ? 1 : 30);
  } finally {
    vi.useRealTimers();
  }
});
