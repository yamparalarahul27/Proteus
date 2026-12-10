import { pathToFileURL } from 'node:url';
import { isSignature } from '@solana/kit';
import { z } from 'zod';
import { journalResponseSchema, proofsResponseSchema } from '../src/contract/schemas.js';
import { sanitizeSourceError } from '../src/data/health.js';
import { extractTransactionMemo, transactionResponseSchema } from '../src/data/solana/transaction-memo.js';
import { hashDay, memoText } from '../src/journal/proof.js';
import { getJson, postJson } from '../src/lib/http.js';

const defaultRpcUrl = 'https://api.mainnet-beta.solana.com';

function describeMemo(memo: string | null) {
  return memo === null ? 'missing or invalid' : JSON.stringify(sanitizeSourceError(memo));
}

export async function verifyProof(
  day: string,
  baseUrl = 'http://localhost:8080',
  rpcUrl = defaultRpcUrl,
  fetch: typeof globalThis.fetch = globalThis.fetch,
) {
  const options = { fetch, timeoutMs: 15_000, retries: 0 };
  const proofs = proofsResponseSchema.parse(await getJson(new URL('/api/proofs', baseUrl), options));
  const proof = proofs.find((proof) => proof.day === day);
  if (!proof?.tx_signature) return { ok: false, message: `NOT POSTED ${day}` };
  if (!isSignature(proof.tx_signature)) return { ok: false, message: 'MISMATCH API tx_signature=invalid' };

  const [rows, chain] = await Promise.all([
    getJson(new URL(`/api/proofs/${day}/rows`, baseUrl), options),
    postJson(new URL(rpcUrl), {
      jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [proof.tx_signature, {
        encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0,
      }],
    }, options),
  ]);
  const hash = hashDay(journalResponseSchema.parse(rows));
  const expected = memoText(day, hash);
  const response = transactionResponseSchema.safeParse(chain);
  if (!response.success) throw new Error('Solana RPC getTransaction returned an error or invalid response');

  const differences: string[] = [];
  if (hash.sha256 !== proof.sha256) differences.push(`API sha256=${proof.sha256} expected=${hash.sha256}`);
  if (proof.memo !== expected) differences.push(`API memo=${describeMemo(proof.memo)} expected=${JSON.stringify(expected)}`);
  if (proof.row_count !== hash.rowCount || proof.first_seq !== hash.firstSeq || proof.last_seq !== hash.lastSeq) {
    differences.push('API row count or sequence range differs from the journal');
  }

  const transaction = response.data.result;
  if (!transaction) {
    differences.push('chain transaction=missing');
  } else if (transaction.transaction.signatures[0] !== proof.tx_signature) {
    differences.push('chain transaction=signature differs from API');
  } else if (transaction.meta?.err !== null) {
    differences.push(`chain transaction=${transaction.meta ? 'failed' : 'status unavailable'}`);
  } else {
    const memo = extractTransactionMemo(transaction);
    if (memo !== expected) differences.push(`chain memo=${describeMemo(memo)} expected=${JSON.stringify(expected)}`);
  }
  if (differences.length > 0) return { ok: false, message: `MISMATCH ${differences.join(' | ')}` };
  return { ok: true, message: `MATCH ${day} ${hash.sha256} (${proof.status})` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [day, baseUrl, rpcUrl, ...extra] = process.argv.slice(2);
  const parsedDay = z.iso.date().safeParse(day);
  if (!parsedDay.success || extra.length > 0) {
    console.error('Usage: npm run verify:proof -- <YYYY-MM-DD> [baseUrl] [rpcUrl]');
    process.exitCode = 1;
  } else {
    try {
      const { ok, message } = await verifyProof(parsedDay.data, baseUrl, rpcUrl);
      console.log(message);
      if (!ok) process.exitCode = 1;
    } catch (error) {
      const cause = error instanceof Error ? `${error.name}: ${sanitizeSourceError(error.message)}` : 'unknown error';
      console.error(`Could not fetch or validate the proof API or Solana RPC responses (${cause})`);
      process.exitCode = 1;
    }
  }
}
