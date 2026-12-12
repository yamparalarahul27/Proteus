import type { FastifyInstance } from 'fastify';
import type { ApiError } from '../contract/api.js';
import { AuthError, ExecuteTimeoutError, ExternalDataError, HttpError, NotFoundError, RiskRejectError } from '../lib/errors.js';

const statusByCode = {
  BAD_REQUEST: 400,
  AUTH_FAILED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SIGNAL_NOT_PENDING: 409,
  POSITION_NOT_OPEN: 409,
  RISK_REJECT: 422,
  EXECUTE_FAILED: 502,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL: 500,
};

type ErrorCode = keyof typeof statusByCode;

export class ApiRequestError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}

function mapError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error;
  if (error instanceof NotFoundError) return new ApiRequestError('NOT_FOUND', error.message);
  if (error instanceof AuthError) return new ApiRequestError('AUTH_FAILED', 'Authentication failed');
  if (error instanceof RiskRejectError) return new ApiRequestError('RISK_REJECT', error.code);
  if (error instanceof ExecuteTimeoutError) return new ApiRequestError('EXECUTE_FAILED', 'Execution could not be confirmed');
  if (error instanceof ExternalDataError || error instanceof HttpError) {
    return new ApiRequestError('UPSTREAM_UNAVAILABLE', 'Upstream service unavailable');
  }
  if (typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 400) {
    return new ApiRequestError('BAD_REQUEST', 'Invalid request');
  }
  return new ApiRequestError('INTERNAL', 'Internal server error');
}

export function registerErrorHandlers(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const { code, message } = mapError(error);
    if (code === 'INTERNAL') request.log.error({ route: request.routeOptions.url }, 'Request failed');
    return reply.code(statusByCode[code]).send({ error: { code, message } } satisfies ApiError);
  });
  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found' } } satisfies ApiError);
  });
}
