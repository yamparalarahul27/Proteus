import bs58 from 'bs58';
import nacl from 'tweetnacl';

function decode(value: unknown, length: number): Uint8Array | null {
  if (typeof value !== 'string' || value.length > Math.ceil(length * 1.38)) return null;
  const bytes = bs58.decodeUnsafe(value);
  return bytes?.length === length ? bytes : null;
}

export function isWallet(wallet: unknown): wallet is string {
  return decode(wallet, nacl.sign.publicKeyLength) !== null;
}

export function verifyWalletSignature(wallet: unknown, message: string, signature: unknown): boolean {
  const key = decode(wallet, nacl.sign.publicKeyLength);
  const sig = decode(signature, nacl.sign.signatureLength);
  return key !== null && sig !== null && nacl.sign.detached.verify(Buffer.from(message), sig, key);
}
