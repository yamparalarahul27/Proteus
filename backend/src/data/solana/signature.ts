import { createHash } from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { getBase64Encoder, getCompiledTransactionMessageDecoder, getSignatureFromTransaction, getTransactionDecoder } from '@solana/kit';

function decodeTransaction(base64: string) {
  return getTransactionDecoder().decode(getBase64Encoder().encode(base64));
}

export function signatureOf(signedTxBase64: string) {
  return getSignatureFromTransaction(decodeTransaction(signedTxBase64));
}

function transactionFeePayer({ messageBytes }: ReturnType<typeof decodeTransaction>) {
  const feePayer = getCompiledTransactionMessageDecoder().decode(messageBytes).staticAccounts[0];
  if (!feePayer) throw new Error('Transaction is missing a fee payer');
  return feePayer;
}

export function feePayerOf(txBase64: string) {
  return transactionFeePayer(decodeTransaction(txBase64));
}

/** Hash only the wire message so an unsigned order and its signed form can be matched. */
export function inspectSwapTransaction(base64: string) {
  const transaction = decodeTransaction(base64);
  const feePayer = transactionFeePayer(transaction);
  const bytes = Uint8Array.from(transaction.messageBytes);
  return {
    feePayer,
    messageHash: createHash('sha256').update(bytes).digest('hex'),
    signedByFeePayer() {
      const signed = transaction.signatures[feePayer];
      return signed && nacl.sign.detached.verify(bytes, Uint8Array.from(signed), bs58.decode(feePayer))
        ? getSignatureFromTransaction(transaction) : null;
    },
  };
}
