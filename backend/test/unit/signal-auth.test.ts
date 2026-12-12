import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { describe, expect, it } from 'vitest';
import type { SignalStatus } from '../../src/contract/api.js';
import { assertTransition } from '../../src/execution/signals.js';
import { verifyWalletSignature } from '../../src/auth/verify.js';

describe('B14 signal state and wallet signatures', () => {
  it('SIG-001 allows only the documented state transitions', () => {
    const transitions: Record<SignalStatus, SignalStatus[]> = {
      pending: ['prepared', 'expired', 'skipped'],
      prepared: ['submitted', 'rejected', 'expired', 'skipped'],
      submitted: ['filled', 'failed'],
      filled: [], expired: [], skipped: [], rejected: [], failed: [],
    };
    const statuses = Object.keys(transitions) as SignalStatus[];
    for (const from of statuses) {
      for (const to of statuses) {
        const transition = () => assertTransition(from, to);
        if (transitions[from].includes(to)) expect(transition).not.toThrow();
        else expect(transition).toThrow();
      }
    }
  });

  it('AUTH-002 verifies the exact message for the signing wallet', () => {
    const key = nacl.sign.keyPair();
    const wallet = bs58.encode(key.publicKey);
    const other = bs58.encode(nacl.sign.keyPair().publicKey);
    const message = `Long-Tail Lab sign-in\nWallet: ${wallet}\nNonce: 00000000000000000000000000000000\nIssued: 2026-12-10T00:00:00.000Z`;
    const signature = bs58.encode(nacl.sign.detached(Buffer.from(message), key.secretKey));
    expect(verifyWalletSignature(wallet, message, signature)).toBe(true);
    expect(verifyWalletSignature(other, message, signature)).toBe(false);
    expect(verifyWalletSignature(wallet, message + '\n', signature)).toBe(false);
    expect(verifyWalletSignature(wallet, message, '0')).toBe(false);
  });
});
