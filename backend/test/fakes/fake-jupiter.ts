import { Decimal } from 'decimal.js';
import type { ExecuteRequest, ExecuteResult, Jupiter, QuoteRequest, QuoteResult } from '../../src/data/jupiter/client.js';
import { ExecuteTimeoutError } from '../../src/lib/errors.js';
import { d } from '../../src/lib/money.js';

type ExecuteOutcome = ExecuteResult | 'timeout';
type QuoteOverrides = Partial<Omit<QuoteResult, 'adverseImpactPct'>>;

interface FakeJupiterOptions {
  quote?: QuoteOverrides | ((request: QuoteRequest) => QuoteOverrides);
  execute?: ExecuteOutcome | ((request: ExecuteRequest) => ExecuteOutcome);
}

export function createFakeJupiter(options: FakeJupiterOptions = {}): Jupiter {
  return {
    async quote(request) {
      const quote = typeof options.quote === 'function' ? options.quote(request) : options.quote;
      const priceImpactPct = quote?.priceImpactPct ?? d(0);
      return {
        requestId: 'fake-order', inAmountRaw: request.amountRaw, outAmountRaw: request.amountRaw,
        ...quote, priceImpactPct, adverseImpactPct: Decimal.max(0, priceImpactPct.negated()),
        transactionBase64: request.taker ? quote?.transactionBase64 ?? null : null,
      };
    },
    async execute(request) {
      const result = typeof options.execute === 'function' ? options.execute(request) : options.execute;
      if (result === 'timeout') throw new ExecuteTimeoutError('Fake Jupiter execute timed out');
      if (!result) throw new Error('No fake execute outcome configured');
      return { ...result };
    },
  };
}
