import { setTimeout as sleep } from 'node:timers/promises';
import { createSolanaRpc } from '@solana/kit';
import { loadProofEnv } from '../src/config/env.js';
import { createMemo } from '../src/data/solana/memo.js';
import { createRpc } from '../src/data/solana/rpc.js';
import { createPool } from '../src/db/pool.js';
import { append } from '../src/journal/journal.js';
import { sanitizeSourceError } from '../src/data/health.js';
import { completedProofDay, createProofJob } from '../src/journal/proof.js';
import { systemClock } from '../src/lib/clock.js';
import { ConfigError } from '../src/lib/errors.js';

async function main() {
  const [requestedDay, ...extra] = process.argv.slice(2);
  if (extra.length > 0) throw new ConfigError('Usage: npm run proof:now -- [YYYY-MM-DD]');
  const day = completedProofDay(systemClock.now(), requestedDay);
  const env = loadProofEnv();
  const solana = createSolanaRpc(env.SOLANA_RPC_URL);
  const rpc = { ...createRpc({ rpc: solana }), ...createMemo({ rpc: solana, sleep }) };
  const db = createPool(env.DATABASE_URL);
  try {
    const job = createProofJob({ db, rpc, clock: systemClock, env, journal: { append }, log: console.log });
    const proof = await job.run(day);
    if (proof) console.log(`${day} ${proof.status} ${proof.explorer_url ?? proof.sha256}`);
    if (proof?.status !== 'posted') process.exitCode = 1;
  } finally {
    await db.end();
  }
}

try {
  await main();
} catch (error) {
  // Print a redacted cause so the owner can act on it. sanitizeSourceError strips URLs (the RPC key) and credentials.
  const cause = error instanceof Error ? `${error.name}: ${sanitizeSourceError(error.message)}` : 'unknown error';
  console.error(error instanceof ConfigError ? error.message : `Proof job failed (${cause})`);
  process.exitCode = 1;
}
