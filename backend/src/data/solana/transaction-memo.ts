import { SUPPORTED_MEMO_PROGRAM_ADDRESSES } from '@solana-program/memo';
import bs58 from 'bs58';
import { z } from 'zod';

const transactionSchema = z.object({
  meta: z.object({ err: z.union([z.null(), z.string(), z.record(z.string(), z.unknown())]) }).nullable(),
  transaction: z.object({
    signatures: z.array(z.string()).min(1),
    message: z.object({
      instructions: z.array(z.object({
        programId: z.string(), parsed: z.unknown().optional(), data: z.string().optional(),
      })),
    }),
  }),
});

export const transactionResponseSchema = z.object({
  jsonrpc: z.literal('2.0'), id: z.literal(1), result: transactionSchema.nullable(),
});

const memoPrograms: ReadonlySet<string> = new Set(SUPPORTED_MEMO_PROGRAM_ADDRESSES);

export function extractTransactionMemo({ transaction }: z.infer<typeof transactionSchema>): string | null {
  const instruction = transaction.message.instructions.find(({ programId }) => memoPrograms.has(programId));
  if (typeof instruction?.parsed === 'string') return instruction.parsed;
  if (instruction?.data === undefined) return null;

  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bs58.decode(instruction.data));
  } catch {
    return null;
  }
}
