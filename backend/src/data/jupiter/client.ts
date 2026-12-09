import { Decimal } from 'decimal.js';
import type { z } from 'zod';
import type { Env } from '../../config/env.js';
import { ExecuteTimeoutError, ExternalDataError, HttpError } from '../../lib/errors.js';
import type { HttpOptions, PostJsonOptions } from '../../lib/http.js';
import { executeSchema, orderSchema } from './schemas.js';

export { normalizeImpact } from './schemas.js';

export interface QuoteRequest {
  inputMint: string;
  outputMint: string;
  amountRaw: string;
  taker?: string;
  slippageBps: number;
}

export interface QuoteResult {
  requestId: string;
  inAmountRaw: string;
  outAmountRaw: string;
  priceImpactPct: Decimal;
  adverseImpactPct: Decimal;
  transactionBase64: string | null;
}

export interface ExecuteRequest {
  requestId: string;
  signedTransactionBase64: string;
}

export interface ExecuteResult {
  status: 'Success' | 'Failed';
  signature: string | null;
  inputAmountRaw: string | null;
  outputAmountRaw: string | null;
  error: string | null;
}

export interface Jupiter {
  quote(request: QuoteRequest): Promise<QuoteResult>;
  execute(request: ExecuteRequest): Promise<ExecuteResult>;
}

interface JupiterOptions {
  env: Pick<Env, 'JUPITER_BASE_URL' | 'JUPITER_API_KEY'>;
  http: {
    getJson(url: string, options: HttpOptions): Promise<unknown>;
    postJson(url: string, body: unknown, options: PostJsonOptions): Promise<unknown>;
  };
  limiter: { take(): Promise<void> };
  onOk(source: 'jupiter'): void | Promise<void>;
  onError(source: 'jupiter', message: string): void | Promise<void>;
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function describeFailure(error: unknown): string {
  if (error instanceof HttpError) return `HTTP ${error.status}`;
  if (error instanceof SyntaxError) return 'invalid JSON response';
  if (isTimeout(error)) return 'request timed out or was aborted';
  return 'request failed';
}

export function createJupiter({ env, http, limiter, onOk, onError }: JupiterOptions): Jupiter {
  const headers = new Headers();
  if (env.JUPITER_API_KEY) headers.set('x-api-key', env.JUPITER_API_KEY);
  const options: HttpOptions = { headers, redirect: 'manual' };

  function endpoint(path: 'order' | 'execute', params?: URLSearchParams): string {
    const url = new URL(env.JUPITER_BASE_URL);
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/${path}`;
    url.search = params?.toString() ?? '';
    url.hash = '';
    return url.toString();
  }

  async function fail(error: ExternalDataError | ExecuteTimeoutError): Promise<never> {
    try {
      await onError('jupiter', error.message);
    } catch {
      // Preserve the original failure when health reporting is unavailable.
    }
    throw error;
  }

  async function request<T>(method: keyof Jupiter, schema: z.ZodType<T>, send: () => Promise<unknown>): Promise<T> {
    let body: unknown;
    try {
      await limiter.take();
      body = await send();
    } catch (error) {
      const message = `Jupiter ${method}: ${describeFailure(error)}`;
      return fail(method === 'execute' && isTimeout(error) ? new ExecuteTimeoutError(message) : new ExternalDataError(message));
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail(new ExternalDataError(`Jupiter ${method}: response did not match its schema`));
    await onOk('jupiter');
    return parsed.data;
  }

  return {
    async quote({ inputMint, outputMint, amountRaw, taker, slippageBps }) {
      const params = new URLSearchParams({ inputMint, outputMint, amount: amountRaw, slippageBps: String(slippageBps) });
      if (taker !== undefined) params.set('taker', taker);
      const order = await request('quote', orderSchema, () => http.getJson(endpoint('order', params), {
        ...options, beforeRetry: () => limiter.take(),
      }));
      return {
        requestId: order.requestId,
        inAmountRaw: order.inAmount,
        outAmountRaw: order.outAmount,
        priceImpactPct: order.priceImpactPct,
        adverseImpactPct: Decimal.max(0, order.priceImpactPct.negated()),
        transactionBase64: taker ? order.transaction || null : null,
      };
    },
    async execute({ requestId, signedTransactionBase64 }) {
      const result = await request('execute', executeSchema, () => http.postJson(endpoint('execute'), {
        signedTransaction: signedTransactionBase64, requestId,
      }, { ...options, retries: 0, retryPost: false }));
      return {
        status: result.status,
        signature: result.signature || null,
        inputAmountRaw: result.inputAmountResult ?? null,
        outputAmountRaw: result.outputAmountResult ?? null,
        error: result.error || null,
      };
    },
  };
}
