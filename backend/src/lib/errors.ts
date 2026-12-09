export class ConfigError extends Error {
  override name = 'ConfigError';
}

export class ExternalDataError extends Error {
  override name = 'ExternalDataError';
}

export class HttpError extends Error {
  override name = 'HttpError';
  readonly body: string;

  constructor(readonly status: number, body: string) {
    super(`HTTP ${status}`);
    this.body = body.slice(0, 500);
  }
}

export class ExecuteTimeoutError extends Error {
  override name = 'ExecuteTimeoutError';
}

export class MemoTimeoutError extends Error {
  override name = 'MemoTimeoutError';

  constructor(readonly signature: string, readonly reason: 'deadline' | 'blockhash_expired') {
    super(reason === 'deadline' ? 'Memo confirmation timed out' : 'Memo blockhash expired before confirmation');
  }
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
