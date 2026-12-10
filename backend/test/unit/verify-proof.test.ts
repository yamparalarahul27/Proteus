import { readFileSync } from 'node:fs';
import { MEMO_PROGRAM_ADDRESS } from '@solana-program/memo';
import bs58 from 'bs58';
import { expect, it, vi } from 'vitest';
import { verifyProof } from '../../scripts/verify-proof.js';
import { extractTransactionMemo, transactionResponseSchema } from '../../src/data/solana/transaction-memo.js';

// Trimmed transaction records from https://gist.github.com/RainerWinkhaus/9f8679e34117b07ef907a4214e1fbf17
function fixture(name: string) {
  const response = transactionResponseSchema.parse(
    JSON.parse(readFileSync(new URL(`../fixtures/solana/get-transaction-${name}.json`, import.meta.url), 'utf8')),
  );
  if (!response.result) throw new Error('Expected a transaction in the recorded fixture');
  return response.result;
}

it('PROOF-006 extracts the Memo instruction from a recorded Solana transaction', () => {
  expect(extractTransactionMemo(fixture('with-memo'))).toBe('Auto-Claim');
});

it('PROOF-006 returns no Memo for a recorded transaction without the program', () => {
  expect(extractTransactionMemo(fixture('without-memo'))).toBeNull();
});

it('PROOF-006 decodes unparsed Memo data as exact UTF-8', () => {
  const result = fixture('with-memo');
  result.transaction.message.instructions = [{
    programId: MEMO_PROGRAM_ADDRESS, data: bs58.encode(Buffer.from('A memo ✓')),
  }];
  expect(extractTransactionMemo(result)).toBe('A memo ✓');
});

const day = '2026-12-09';
const api = 'https://proof-api.example';
const mainnet = 'https://api.mainnet-beta.solana.com/';
const sha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const memo = `LTL proof v1 ${day} sha256=${sha256} rows=0 seq=none`;

function setup() {
  const chain = fixture('with-memo');
  const proof = {
    day, row_count: 0, first_seq: null, last_seq: null, sha256, memo, status: 'posted', explorer_url: null,
    tx_signature: chain.transaction.signatures[0] ?? null,
  };
  const chainMemo = chain.transaction.message.instructions.find(({ parsed }) => parsed === 'Auto-Claim');
  if (!chainMemo) throw new Error('Expected the Memo fixture instruction');
  chainMemo.parsed = memo;
  const getTransaction = vi.fn(() => Response.json({ jsonrpc: '2.0', id: 1, result: chain }));
  const request = vi.fn<typeof fetch>(async (url, options) => {
    if (options?.method === 'POST') return getTransaction();
    if (String(url) === `${api}/api/proofs`) return Response.json([proof]);
    if (String(url) === `${api}/api/proofs/${day}/rows`) return Response.json([]);
    throw new Error('Unexpected request in verifier test');
  });
  return { chain, chainMemo, proof, request, getTransaction };
}

it('PROOF-006 matches the API and chain using the default public RPC and confirmed v0 request', async () => {
  const { request, proof } = setup();
  await expect(verifyProof(day, api, undefined, request)).resolves.toMatchObject({ ok: true, message: expect.stringMatching(/^MATCH /) });
  const requests = request.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(requests).toHaveLength(1);
  expect(String(requests[0]?.[0])).toBe(mainnet);
  expect(JSON.parse(String(requests[0]?.[1]?.body))).toMatchObject({
    method: 'getTransaction', params: [proof.tx_signature, {
      commitment: 'confirmed', maxSupportedTransactionVersion: 0, encoding: 'jsonParsed',
    }],
  });
});

it('PROOF-006 reports a chain Memo mismatch from the requested RPC override', async () => {
  const { chainMemo, request } = setup();
  chainMemo.parsed = 'Other memo';
  const rpc = 'https://public-rpc.example/solana';
  await expect(verifyProof(day, api, rpc, request)).resolves.toMatchObject({
    ok: false, message: `MISMATCH chain memo="Other memo" expected=${JSON.stringify(memo)}`,
  });
  expect(request.mock.calls.some(([url, options]) => String(url) === rpc && options?.method === 'POST')).toBe(true);
});

it('PROOF-006 reports API proof differences even when the chain Memo agrees', async () => {
  const { proof, request, getTransaction } = setup();
  proof.sha256 = '0'.repeat(64);
  proof.memo = 'Other API memo';
  proof.row_count = 1;
  await expect(verifyProof(day, api, undefined, request)).resolves.toMatchObject({
    ok: false, message: expect.stringMatching(/^MISMATCH API sha256=.*API memo=.*API row count or sequence range/),
  });
  expect(getTransaction).toHaveBeenCalledTimes(1);
});

it('PROOF-006 reports NOT POSTED without an RPC request when no signature is saved', async () => {
  const { proof, request, getTransaction } = setup();
  proof.tx_signature = null;
  await expect(verifyProof(day, api, undefined, request)).resolves.toEqual({ ok: false, message: `NOT POSTED ${day}` });
  expect(getTransaction).not.toHaveBeenCalled();
});

it('PROOF-006 rejects a failed chain transaction even when its Memo text matches', async () => {
  const { chain, request } = setup();
  if (!chain.meta) throw new Error('Expected recorded transaction metadata');
  chain.meta.err = { InstructionError: [0, { Custom: 1 }] };
  await expect(verifyProof(day, api, undefined, request)).resolves.toEqual({
    ok: false, message: 'MISMATCH chain transaction=failed',
  });
});
