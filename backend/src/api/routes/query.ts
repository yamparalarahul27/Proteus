import { z } from 'zod';
import { ApiRequestError } from '../errors.js';

export const integerQuery = z.string().regex(/^\d+$/).transform(Number);

export const pagination = {
  limit: integerQuery.pipe(z.int().min(1).max(200)).default(50),
  offset: integerQuery.pipe(z.int().nonnegative()).default(0),
};

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiRequestError('BAD_REQUEST', 'Invalid query or path parameters');
  return result.data;
}
