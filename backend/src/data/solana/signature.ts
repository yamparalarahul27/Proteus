import { createHash } from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import {
  getBase64EncodedWireTransaction, getBase64Encoder, getCompiledTransactionMessageDecoder, getSignatureFromTransaction,
  getTransactionDecoder, partiallySignTransaction, type Address, type KeyPairSigner,
} from '@solana/kit';

function decodeTransaction(base64: string) {
  return getTransactionDecoder().decode(getBase64Encoder().encode(base64));
}

export function signatureOf(signedTxBase64: string) {
  return getSignatureFromTransaction(decodeTransaction(signedTxBase64));
}

function feePayerAddress({ staticAccounts }: { staticAccounts: readonly Address[] }) {
  const feePayer = staticAccounts[0];
  if (!feePayer) throw new Error('Transaction is missing a fee payer');
  return feePayer;
}

export function feePayerOf(txBase64: string) {
  return feePayerAddress(getCompiledTransactionMessageDecoder().decode(decodeTransaction(txBase64).messageBytes));
}

export async function signSwapTransaction(base64: string, signer: KeyPairSigner) {
  const signed = await partiallySignTransaction([signer.keyPair], decodeTransaction(base64));
  return getBase64EncodedWireTransaction(signed);
}

/** Hash only the wire message so an unsigned order and its signed form can be matched. */
export function inspectSwapTransaction(base64: string) {
  const transaction = decodeTransaction(base64);
  const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  const feePayer = feePayerAddress(message);
  const bytes = Uint8Array.from(transaction.messageBytes);
  return {
    feePayer,
    recentBlockhash: message.lifetimeToken,
    messageHash: createHash('sha256').update(bytes).digest('hex'),
    signedByFeePayer() {
      const signed = transaction.signatures[feePayer];
      return signed && nacl.sign.detached.verify(bytes, Uint8Array.from(signed), bs58.decode(feePayer))
        ? getSignatureFromTransaction(transaction) : null;
    },
  };
}
