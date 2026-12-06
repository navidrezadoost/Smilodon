/**
 * Structured error taxonomy for `@smilodon/data-hub` (P02-W01).
 *
 * All public entry points throw subclasses of {@link DataHubError} carrying a stable
 * machine-readable `code`, so callers can branch without string-matching messages.
 */

export type DataHubErrorCode =
  | 'CONFIG_INVALID'
  | 'ENVIRONMENT_UNSUPPORTED'
  | 'STORAGE_VERSION_MISMATCH'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'STORAGE_BLOCKED'
  | 'STORAGE_CORRUPT'
  | 'SNAPSHOT_INVALID'
  | 'SNAPSHOT_INTEGRITY'
  | 'SNAPSHOT_STALE_GENERATION'
  | 'PUBLICATION_ABORTED'
  | 'TRANSPORT_FAILED'
  | 'TRANSPORT_ABORTED'
  | 'BACKPRESSURE_EXCEEDED'
  | 'ACCESS_DENIED'
  | 'SCOPE_MISMATCH'
  | 'REVOCATION'
  | 'WORKER_FAILED'
  | 'RECORD_NOT_FOUND';

export class DataHubError extends Error {
  public readonly code: DataHubErrorCode;
  public readonly cause?: unknown;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: DataHubErrorCode,
    message: string,
    options: { cause?: unknown; details?: Readonly<Record<string, unknown>> } = {},
  ) {
    super(message);
    this.name = 'DataHubError';
    this.code = code;
    this.cause = options.cause;
    this.details = options.details;
    // Restore prototype chain for transpiled targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static isDataHubError(e: unknown): e is DataHubError {
    return e instanceof DataHubError;
  }
}

export class ConfigError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('CONFIG_INVALID', message, { details });
    this.name = 'ConfigError';
  }
}

export class EnvironmentError extends DataHubError {
  constructor(message: string) {
    super('ENVIRONMENT_UNSUPPORTED', message);
    this.name = 'EnvironmentError';
  }
}

export class StorageVersionError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('STORAGE_VERSION_MISMATCH', message, { details });
    this.name = 'StorageVersionError';
  }
}

export class StorageQuotaError extends DataHubError {
  constructor(message: string, cause?: unknown) {
    super('STORAGE_QUOTA_EXCEEDED', message, { cause });
    this.name = 'StorageQuotaError';
  }
}

export class StorageBlockedError extends DataHubError {
  constructor(message: string) {
    super('STORAGE_BLOCKED', message);
    this.name = 'StorageBlockedError';
  }
}

export class StorageCorruptError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('STORAGE_CORRUPT', message, { details });
    this.name = 'StorageCorruptError';
  }
}

export class SnapshotInvalidError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SNAPSHOT_INVALID', message, { details });
    this.name = 'SnapshotInvalidError';
  }
}

export class SnapshotIntegrityError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SNAPSHOT_INTEGRITY', message, { details });
    this.name = 'SnapshotIntegrityError';
  }
}

export class StaleGenerationError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SNAPSHOT_STALE_GENERATION', message, { details });
    this.name = 'StaleGenerationError';
  }
}

export class PublicationAbortedError extends DataHubError {
  constructor(message: string, cause?: unknown) {
    super('PUBLICATION_ABORTED', message, { cause });
    this.name = 'PublicationAbortedError';
  }
}

export class TransportError extends DataHubError {
  constructor(message: string, options: { cause?: unknown; details?: Readonly<Record<string, unknown>> } = {}) {
    super('TRANSPORT_FAILED', message, options);
    this.name = 'TransportError';
  }
}

export class TransportAbortedError extends DataHubError {
  constructor(message = 'transport request aborted') {
    super('TRANSPORT_ABORTED', message);
    this.name = 'TransportAbortedError';
  }
}

export class BackpressureError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('BACKPRESSURE_EXCEEDED', message, { details });
    this.name = 'BackpressureError';
  }
}

export class AccessDeniedError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('ACCESS_DENIED', message, { details });
    this.name = 'AccessDeniedError';
  }
}

export class ScopeMismatchError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SCOPE_MISMATCH', message, { details });
    this.name = 'ScopeMismatchError';
  }
}

export class RevokedError extends DataHubError {
  constructor(message: string) {
    super('REVOCATION', message);
    this.name = 'RevokedError';
  }
}

export class WorkerError extends DataHubError {
  constructor(message: string, cause?: unknown) {
    super('WORKER_FAILED', message, { cause });
    this.name = 'WorkerError';
  }
}

export class RecordNotFoundError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('RECORD_NOT_FOUND', message, { details });
    this.name = 'RecordNotFoundError';
  }
}
