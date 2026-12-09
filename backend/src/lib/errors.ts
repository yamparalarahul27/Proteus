export class ConfigError extends Error {
  override name = 'ConfigError';
}

export class ExternalDataError extends Error {
  override name = 'ExternalDataError';
}

export class ExecuteTimeoutError extends Error {
  override name = 'ExecuteTimeoutError';
}

export class RiskRejectError extends Error {
  override name = 'RiskRejectError';

  constructor(readonly code: string, message = code) {
    super(message);
  }
}

export class NotFoundError extends Error {
  override name = 'NotFoundError';
}

export class AuthError extends Error {
  override name = 'AuthError';
}
