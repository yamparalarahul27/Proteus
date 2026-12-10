import { expect, it } from 'vitest';
import { burnerSigner, enabled } from '../../src/execution/auto.js';
import { walletKey } from '../support/wallet.js';

it('AUTO-001 requires both the flag and the key before constructing a burner signer', async () => {
  const key = walletKey();
  const secret = Uint8Array.from(key.secretKey);
  expect(enabled({})).toBe(false);
  expect(enabled({ AUTO_WALLET_SECRET: secret })).toBe(false);
  expect(enabled({ AUTO_MODE_ENABLED: true })).toBe(false);
  expect(await burnerSigner({ AUTO_MODE_ENABLED: false, AUTO_WALLET_SECRET: secret })).toBeNull();
  const env = { AUTO_MODE_ENABLED: true, AUTO_WALLET_SECRET: secret };
  expect(enabled(env)).toBe(true);
  expect(await burnerSigner(env)).toMatchObject({ address: key.wallet });
});
