import { setTimeout as sleep } from 'node:timers/promises';
import { createSolanaRpc } from '@solana/kit';
import { loadJupiterRpcEnv } from '../src/config/env.js';
import { defaultSlippageBps } from '../src/config/settings.js';
import { createJupiter } from '../src/data/jupiter/client.js';
import { USDC_DECIMALS, USDC_MINT } from '../src/data/solana/constants.js';
import { createRpc } from '../src/data/solana/rpc.js';
import { systemClock } from '../src/lib/clock.js';
import { ConfigError, ExternalDataError } from '../src/lib/errors.js';
import { getJson, postJson } from '../src/lib/http.js';
import { toRaw } from '../src/lib/money.js';
import { createLimiter } from '../src/lib/rate-limiter.js';

const bonk = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

async function inspect(label: string, read: () => Promise<void>) {
  try {
    await read();
  } catch (error) {
    console.error(error instanceof ExternalDataError ? error.message : `${label} failed`);
    process.exitCode = 1;
  }
}

async function main() {
  const env = loadJupiterRpcEnv();
  const limiter = createLimiter({ perSecond: env.JUP_RATE_PER_SEC }, systemClock, sleep);
  const jup = createJupiter({
    env, limiter, onOk() {}, onError() {},
    http: {
      async getJson(url, options) {
        const raw = await getJson(url, options);
        console.log(JSON.stringify(raw, null, 2));
        return raw;
      },
      postJson,
    },
  });
  const rpc = createRpc({ rpc: createSolanaRpc(env.SOLANA_RPC_URL) });

  await inspect('Jupiter order', async () => {
    await jup.quote({ inputMint: USDC_MINT, outputMint: bonk, amountRaw: toRaw('25', USDC_DECIMALS), slippageBps: defaultSlippageBps });
  });
  await inspect('BONK mint', async () => {
    console.log(JSON.stringify(await rpc.getMintInfo(bonk), null, 2));
  });
}

try {
  await main();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : 'Jupiter smoke command failed');
  process.exitCode = 1;
}
