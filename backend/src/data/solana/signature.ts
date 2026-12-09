import { getBase64Encoder, getCompiledTransactionMessageDecoder, getSignatureFromTransaction, getTransactionDecoder } from '@solana/kit';

function decodeTransaction(base64: string) {
  return getTransactionDecoder().decode(getBase64Encoder().encode(base64));
}

export function signatureOf(signedTxBase64: string) {
  return getSignatureFromTransaction(decodeTransaction(signedTxBase64));
}

export function feePayerOf(txBase64: string) {
  const { messageBytes } = decodeTransaction(txBase64);
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  const payer = message.staticAccounts[0];
  if (!payer) throw new Error('Transaction is missing a fee payer');
  return payer;
}
