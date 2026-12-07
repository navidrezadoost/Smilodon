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
  | 'RECORD_NOT_FOUND'
  // P05 — synchronization taxonomy (ADR-013).
  | 'SYNC_PROTOCOL'
  | 'SYNC_REVISION_CONFLICT'
  | 'SYNC_CHECKPOINT_INVALID'
  | 'SYNC_GAP'
  | 'SYNC_CANCELLED'
  | 'SYNC_ACCESS_BLOCKED'
  | 'SYNC_NETWORK'
  | 'SYNC_BACKOFF_EXHAUSTED'
  | 'SYNC_DISPOSED'
  // P05-R1 — storage scalability (ADR-014/ADR-015).
  /** A pinned read targeted a revision that has been reclaimed/deleted (ADR-014). */
  | 'REVISION_UNAVAILABLE'
  /**
   * A paginated overlay read consumed its raw-row scan budget before assembling a full page while
   * the revision was not genuinely exhausted. Results are never silently truncated; the caller
   * must resume (with the continuation) or raise the budget (P05-R1).
   */
  | 'SCAN_BUDGET_EXCEEDED';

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

// ---- P05 synchronization errors (ADR-013) ----------------------------------

/** A server response violated the sync wire protocol (P05-SYNC-PROTOCOL). */
export class SyncProtocolError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_PROTOCOL', message, { details });
    this.name = 'SyncProtocolError';
  }
}

/** The base/target revision of an incoming change set is incompatible with the committed one. */
export class SyncRevisionConflictError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_REVISION_CONFLICT', message, { details });
    this.name = 'SyncRevisionConflictError';
  }
}

/** A synchronization checkpoint is missing, unparseable, or not associated with this identity. */
export class SyncCheckpointInvalidError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_CHECKPOINT_INVALID', message, { details });
    this.name = 'SyncCheckpointInvalidError';
  }
}

/** A gap in a versioned delta stream was detected (missing/incompatible batch). Not an empty update. */
export class SyncGapError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_GAP', message, { details });
    this.name = 'SyncGapError';
  }
}

/** A synchronization operation was cancelled (AbortSignal, supersede, or disposal). */
export class SyncCancelledError extends DataHubError {
  constructor(message = 'synchronization cancelled') {
    super('SYNC_CANCELLED', message);
    this.name = 'SyncCancelledError';
  }
}

/** Authorization is unavailable/locked/revoked for the scope; sync must fail closed. */
export class SyncAccessBlockedError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_ACCESS_BLOCKED', message, { details });
    this.name = 'SyncAccessBlockedError';
  }
}

/** A network/transport failure during synchronization (retryable class). */
export class SyncNetworkError extends DataHubError {
  constructor(message: string, options: { cause?: unknown; details?: Readonly<Record<string, unknown>> } = {}) {
    super('SYNC_NETWORK', message, options);
    this.name = 'SyncNetworkError';
  }
}

/** Retry/backoff budget was exhausted without a successful synchronization. */
export class SyncBackoffExhaustedError extends DataHubError {
  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super('SYNC_BACKOFF_EXHAUSTED', message, { details });
    this.name = 'SyncBackoffExhaustedError';
  }
}

/** The coordinator was disposed; no further synchronization may run. */
export class SyncDisposedError extends DataHubError {
  constructor(message = 'sync coordinator disposed') {
    super('SYNC_DISPOSED', message);
    this.name = 'SyncDisposedError';
  }
}

// ---- P05-R1 storage scalability errors (ADR-014) ---------------------------

/**
 * A pinned read targeted a revision that no longer exists because it was reclaimed (deleted) by GC
 * (ADR-014). This is a normal, expected outcome under explicit invalidation — NOT corruption and NOT
 * the same as a missing key within a live revision ({@link RecordNotFoundError}). Callers should
 * reconcile to the active revision.
 */
export class RevisionUnavailableError extends DataHubError {
  constructor(
    message = 'the requested revision is no longer available (reclaimed)',
    details?: Readonly<Record<string, unknown>>,
  ) {
    super('REVISION_UNAVAILABLE', message, { details });
    this.name = 'RevisionUnavailableError';
  }
}

/**
 * A paginated overlay read hit its raw-row `scanBudget` before it could assemble a full page, while
 * the revision was still not exhausted. This is a structured resource outcome, NOT end-of-data:
 * results are never silently truncated. The caller may resume from `nextCursor` (already reflected
 * in `details.nextCursor` when available) or retry with a larger budget (P05-R1).
 */
export class ScanBudgetExceededError extends DataHubError {
  constructor(
    message = 'overlay page scan budget exhausted before a full page could be assembled',
    details?: Readonly<Record<string, unknown>>,
  ) {
    super('SCAN_BUDGET_EXCEEDED', message, { details });
    this.name = 'ScanBudgetExceededError';
  }
}
