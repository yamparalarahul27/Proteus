import type { Pool } from 'pg';
import type { z } from 'zod';
import type { Settings } from '../config/settings.js';
import { getDayCandles } from '../data/candles.js';
import type { CoinGecko } from '../data/coingecko/client.js';
import { getHealth, reportError, sanitizeSourceError } from '../data/health.js';
import type { Jupiter } from '../data/jupiter/client.js';
import { withTransaction } from '../db/pool.js';
import { createBooksRepo, type Book, type BookRunCounts } from '../db/repos/books.js';
import { createRegimeRepo } from '../db/repos/regime.js';
import { createScreenRepo } from '../db/repos/screen.js';
import type { append } from '../journal/journal.js';
import type { Clock } from '../lib/clock.js';
import { ConfigError } from '../lib/errors.js';
import type { PositionEvents } from '../positions/events.js';
import type { RegimeState } from '../regime/regime.js';
import type { EntryDataTimes } from '../risk/checks.js';
import { createPaperAdapter } from '../risk/paper-adapter.js';
import * as calmRise from './recipes/calm-rise.js';
import type { Candidate, EntryParams, RecipeInput, RecipeToken } from './recipes/index.js';
import * as steadyClimber from './recipes/steady-climber.js';
import * as trendingControl from './recipes/trending-control.js';

export interface PaperEntryContext {
  book: Book;
  slot: Date;
  settings: Settings;
  mode: 'paper';
  tokenDecimals: number | null;
  dataTimes?: EntryDataTimes;
}

type EntryResult = 'entered' | { reject: string };
export type TryEnter = (candidate: Candidate, ctx: PaperEntryContext) => EntryResult | Promise<EntryResult>;

type BookRunnerOptions = PositionEvents & {
  db: Pool;
  cg: Pick<CoinGecko, 'poolOhlcv'>;
  clock: Clock;
  getSettings(): Settings | Promise<Settings>;
  journal: { append: typeof append };
  alertHook?(book: Book, candidate: Candidate, ctx: PaperEntryContext): void | Promise<void>;
  autoHook?(candidate: Candidate, ctx: PaperEntryContext): void | Promise<void>;
} & ({ tryEnter: TryEnter } | { tryEnter?: undefined; jup: Pick<Jupiter, 'quote'> });

function registerRecipe<Params extends EntryParams>(
  recipe: { id: string; paramsSchema: z.ZodType<Params>; run(input: RecipeInput<Params>): Candidate[] },
  needsCandles: boolean,
) {
  return [recipe.id, {
    needsCandles,
    run(book: Book, tokens: readonly RecipeToken[], regime: RegimeState): Candidate[] {
      const params = recipe.paramsSchema.safeParse(book.params);
      if (!params.success) throw new ConfigError(`Invalid recipe params for book ${book.id}`);
      return recipe.run({ tokens, regime, params: params.data });
    },
  }] as const;
}

const recipes = new Map([
  registerRecipe(calmRise, true),
  registerRecipe(steadyClimber, true),
  registerRecipe(trendingControl, false),
]);

async function runPaperCandidates(
  candidates: readonly Candidate[], ctx: Omit<PaperEntryContext, 'tokenDecimals'>,
  decimalsByMint: ReadonlyMap<string, number | null>, tryEnter: TryEnter, counts: BookRunCounts,
): Promise<void> {
  counts.candidates = candidates.length;
  for (const candidate of candidates) {
    const result = await tryEnter(candidate, { ...ctx, tokenDecimals: decimalsByMint.get(candidate.token_mint) ?? null });
    if (result === 'entered') {
      counts.entries++;
    } else {
      counts.rejects++;
      if (result.reject === 'NO_SLOT' || result.reject === 'LOSS_BRAKE') break;
    }
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function createBookRunner(options: BookRunnerOptions) {
  const { db, cg, clock, getSettings, journal, alertHook, autoHook } = options;
  const tryEnter = options.tryEnter ?? createPaperAdapter({ ...options, health: { getHealth } });
  const books = createBooksRepo(db);
  const screen = createScreenRepo(db);
  const regime = createRegimeRepo(db, clock);

  async function loadSlotInputs() {
    const settings = await getSettings();
    const screenRun = await screen.latestRun();
    const passed = screenRun ? await screen.passedTokens(screenRun.id) : [];
    const snapshot = await regime.latestSnapshot();
    const tokens: RecipeToken[] = passed.map(({ token, mainPool }) => ({
      token_mint: token.mint, pool: mainPool, candles: [],
    }));
    const decimalsByMint = new Map(passed.map(({ token }) => [token.mint, token.decimals]));
    const dataTimes = { screenRunAt: screenRun?.run_at ?? null, regimeSnapshotAt: snapshot?.at ?? null };
    return { settings, tokens, decimalsByMint, dataTimes, regimeState: snapshot?.state ?? 'RISK_OFF' };
  }

  async function loadCandles(tokens: readonly RecipeToken[]) {
    const withCandles: RecipeToken[] = [];
    let failures = 0;
    let lastError: string | undefined;
    for (const token of tokens) {
      try {
        const candles = await getDayCandles({ db, cg, clock }, token.pool.address, 30);
        withCandles.push({ ...token, candles });
      } catch (error) {
        failures++;
        lastError = errorMessage(error, 'CoinGecko candle load failed');
      }
    }
    if (lastError !== undefined) {
      await reportError(db, 'coingecko', clock.now(), lastError).catch(() => {
        // BOOK_RUN still records the failed candle loads if the health write fails.
      });
    }
    return { tokens: withCandles, failures };
  }

  return {
    async runSlot(slot: Date): Promise<void> {
      let input: Awaited<ReturnType<typeof loadSlotInputs>> | undefined;
      let candleInputs: Awaited<ReturnType<typeof loadCandles>> | undefined;
      let writeFailure: Error | undefined;

      for (const book of await books.enabledBooks()) {
        // Commit the claim before fetching candles or attempting entries. An entry may commit on its own.
        try {
          if (!await books.claimRun(book.id, slot, clock.now())) continue;
        } catch (cause) {
          writeFailure ??= new Error(errorMessage(cause, 'Book run claim failed'));
          continue;
        }
        const counts: BookRunCounts = { candidates: 0, entries: 0, rejects: 0 };
        let candleFailures = 0;
        let error: string | undefined;

        try {
          const recipe = recipes.get(book.recipe);
          if (!recipe) throw new ConfigError(`Unknown recipe for book ${book.id}: ${book.recipe}`);

          input ??= await loadSlotInputs();
          const candles = recipe.needsCandles ? (candleInputs ??= await loadCandles(input.tokens)) : undefined;
          candleFailures = candles?.failures ?? 0;
          const candidates = recipe.run(book, candles?.tokens ?? input.tokens, input.regimeState);
          const context = { book, slot, settings: input.settings, mode: 'paper' as const, dataTimes: input.dataTimes };
          try {
            await runPaperCandidates(candidates, context, input.decimalsByMint, tryEnter, counts);
          } catch (cause) {
            error = sanitizeSourceError(errorMessage(cause, 'Paper entry failed'));
          }

          const liveHook = book.live_mode === 'alert' && alertHook
            ? (candidate: Candidate, ctx: PaperEntryContext) => alertHook(book, candidate, ctx)
            : book.live_mode === 'auto' ? autoHook : undefined;
          if (liveHook) {
            for (const candidate of candidates) {
              try {
                await liveHook(candidate, { ...context, tokenDecimals: input.decimalsByMint.get(candidate.token_mint) ?? null });
              } catch (cause) {
                error ??= book.live_mode === 'auto' ? 'Auto entry failed'
                  : sanitizeSourceError(errorMessage(cause, 'Alert signal creation failed'));
              }
            }
          }
        } catch (cause) {
          error = sanitizeSourceError(errorMessage(cause, 'Book processing failed'));
        }

        await withTransaction(db, async (tx) => {
          await createBooksRepo(tx).finishRun(book.id, slot, counts);
          await journal.append(tx, {
            at: clock.now(), kind: 'BOOK_RUN', book_id: book.id,
            payload: {
              slot: slot.toISOString(), ...counts, candle_failures: candleFailures,
              // The regime the recipes saw. regime_at is null when no snapshot existed and RISK_OFF was assumed.
              regime: input?.regimeState ?? null, regime_at: input?.dataTimes.regimeSnapshotAt?.toISOString() ?? null,
              ...(error !== undefined ? { error } : {}),
            },
          });
        }).catch((cause: unknown) => {
          writeFailure ??= new Error(errorMessage(cause, 'Book run could not be recorded'));
        });
      }
      if (writeFailure) throw writeFailure;
    },
  };
}
