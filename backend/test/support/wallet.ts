import { getAddMemoInstruction } from '@solana-program/memo';
import {
  appendTransactionMessageInstruction, blockhash, compileTransaction, createKeyPairSignerFromBytes,
  createTransactionMessage, getBase64EncodedWireTransaction, setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
} from '@solana/kit';
import bs58 from 'bs58';
import type { FastifyInstance } from 'fastify';
import nacl from 'tweetnacl';
import { expect } from 'vitest';

export function walletKey() {
  const key = nacl.sign.keyPair();
  return { wallet: bs58.encode(key.publicKey), secretKey: key.secretKey };
}

type WalletKey = ReturnType<typeof walletKey>;

export function signInMessage(key: WalletKey, message: string) {
  return bs58.encode(nacl.sign.detached(Buffer.from(message), key.secretKey));
}

export async function signIn(app: FastifyInstance, key: WalletKey) {
  const challenge = await app.inject(`/api/auth/nonce?wallet=${key.wallet}`);
  expect(challenge.statusCode).toBe(200);
  const { nonce, message } = challenge.json<{ nonce: string; message: string }>();
  const result = await app.inject({
    method: 'POST', url: '/api/auth/verify',
    payload: { wallet: key.wallet, nonce, signature: signInMessage(key, message) },
  });
  expect(result.statusCode).toBe(200);
  const { token, expires_at } = result.json<{ token: string; expires_at: string }>();
  return { token, expires_at, headers: { authorization: `Bearer ${token}` } };
}

export async function swapTransaction(key: WalletKey, reference = 'fake Jupiter order') {
  const signer = await createKeyPairSignerFromBytes(key.secretKey);
  const payer = setTransactionMessageFeePayerSigner(signer, createTransactionMessage({ version: 0 }));
  const lifetime = setTransactionMessageLifetimeUsingBlockhash({
    blockhash: blockhash('11111111111111111111111111111111'), lastValidBlockHeight: 10n,
  }, payer);
  const message = appendTransactionMessageInstruction(getAddMemoInstruction({ memo: reference }), lifetime);
  return {
    unsigned: getBase64EncodedWireTransaction(compileTransaction(message)),
    signed: getBase64EncodedWireTransaction(await signTransactionMessageWithSigners(message)),
  };
}
