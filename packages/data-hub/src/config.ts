/**
 * Typed configuration and runtime validation (P02-W01).
 *
 * Config is validated eagerly; invalid values throw {@link ConfigError}. Defaults are
 * conservative and safe (locked-by-default access, bounded queues, no eager full download).
 */

import { ConfigError } from './errors';
import { CURRENT_SCHEMA_VERSION } from './storage/schema';

export type OfflinePolicy = 'strict-online' | 'bounded-offline';

export interface DataHubConfig {
  /** IndexedDB database name. */
  readonly databaseName: string;
  /** IndexedDB schema (object-store) version. */
  readonly schemaVersion: number;
  /** Access mode default: `locked` requires an explicit unlock with a valid scope/epoch. */
  readonly accessMode: 'locked' | 'unlocked';
  /** Maximum bytes of a single chunk accepted by ingest. */
  readonly maxChunkBytes: number;
  /** Maximum number of in-flight bytes on the transport. */
  readonly maxInFlightBytes: number;
  /** Maximum number of queued (buffered) chunks awaiting persistence. */
  readonly maxQueuedChunks: number;
  /** Bounded download concurrency for multi-chunk bootstrap. */
  readonly downloadConcurrency: number;
  /** Whether first boot eagerly downloads the full dataset (default: manifest-first only). */
  readonly eagerAcquire: boolean;
  /** Offline read policy. */
  readonly offlinePolicy: OfflinePolicy;
  /** Max staleness allowed under bounded-offline (ms). */
  readonly maxStalenessMs: number;
}

export const DEFAULT_CONFIG: DataHubConfig = {
  databaseName: 'smilodon-data-hub',
  // The default schema version MUST equal CURRENT_SCHEMA_VERSION so a fresh install creates every
  // object store (including the additive `nav` store added in v2). Opening an existing older DB at
  // this version triggers an additive `upgradeneeded` (nav store created; no existing store/data
  // altered). A lower default would stamp fresh DBs at an older version and leave a v1 DB without
  // `nav`, breaking the sparse viewport on later open.
  schemaVersion: CURRENT_SCHEMA_VERSION,
  accessMode: 'locked',
  maxChunkBytes: 8 * 1024 * 1024, // 8 MiB
  maxInFlightBytes: 16 * 1024 * 1024, // 16 MiB
  maxQueuedChunks: 64,
  downloadConcurrency: 4,
  eagerAcquire: false,
  offlinePolicy: 'strict-online',
  maxStalenessMs: 5 * 60 * 1000,
};

function requireString(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new ConfigError(`config.${name} must be a non-empty string`, { field: name });
  }
  return v;
}

function requirePositiveInt(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`config.${name} must be a positive integer`, { field: name });
  }
  return v;
}

function requireNonNegativeInt(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new ConfigError(`config.${name} must be a non-negative integer`, { field: name });
  }
  return v;
}

/**
 * Validate and merge partial config with defaults. Throws {@link ConfigError} on any invalid
 * field (fail-fast; never silently coerces).
 */
export function resolveConfig(partial: Partial<DataHubConfig> = {}): DataHubConfig {
  if (partial === null || typeof partial !== 'object') {
    throw new ConfigError('config must be an object');
  }
  const merged: DataHubConfig = { ...DEFAULT_CONFIG, ...partial };

  requireString(merged.databaseName, 'databaseName');
  requirePositiveInt(merged.schemaVersion, 'schemaVersion');
  if (merged.accessMode !== 'locked' && merged.accessMode !== 'unlocked') {
    throw new ConfigError("config.accessMode must be 'locked' or 'unlocked'", {
      field: 'accessMode',
    });
  }
  requirePositiveInt(merged.maxChunkBytes, 'maxChunkBytes');
  requirePositiveInt(merged.maxInFlightBytes, 'maxInFlightBytes');
  requirePositiveInt(merged.maxQueuedChunks, 'maxQueuedChunks');
  requirePositiveInt(merged.downloadConcurrency, 'downloadConcurrency');
  if (typeof merged.eagerAcquire !== 'boolean') {
    throw new ConfigError('config.eagerAcquire must be a boolean', { field: 'eagerAcquire' });
  }
  if (merged.offlinePolicy !== 'strict-online' && merged.offlinePolicy !== 'bounded-offline') {
    throw new ConfigError("config.offlinePolicy must be 'strict-online' or 'bounded-offline'", {
      field: 'offlinePolicy',
    });
  }
  requireNonNegativeInt(merged.maxStalenessMs, 'maxStalenessMs');

  return Object.freeze(merged);
}
