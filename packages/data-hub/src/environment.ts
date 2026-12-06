/**
 * Browser capability detection (P02-W01).
 *
 * Data Hub is optional and must degrade explicitly when the environment cannot support it.
 * These helpers never throw; callers decide policy (typically {@link EnvironmentError}).
 */

export interface EnvironmentCapabilities {
  readonly indexedDB: boolean;
  readonly idbTransactions: boolean;
  readonly webWorker: boolean;
  readonly moduleWorker: boolean;
  readonly subtleCrypto: boolean;
  readonly structuredClone: boolean;
  readonly isBrowser: boolean;
}

/**
 * Detect capabilities from a supplied global scope. Defaults to `globalThis`. In tests we
 * pass a scope backed by `fake-indexeddb`.
 */
export function detectCapabilities(scope: unknown = globalThis): EnvironmentCapabilities {
  const g = scope as Record<string, unknown>;
  const idb = g['indexedDB'];
  const hasIdb =
    typeof idb === 'object' &&
    idb !== null &&
    typeof (idb as { open?: unknown }).open === 'function';

  // IndexedDB transaction support is implied by a usable IDBFactory.open + transaction APIs
  // on opened databases; we treat a present factory as supporting transactions (standard).
  const hasWorker =
    typeof g['Worker'] === 'function' || typeof g['SharedWorker'] === 'function';
  const hasSubtle =
    typeof g['crypto'] === 'object' &&
    g['crypto'] !== null &&
    typeof (g['crypto'] as { subtle?: unknown }).subtle === 'object';
  const hasStructuredClone = typeof g['structuredClone'] === 'function';
  const isBrowser =
    typeof g['window'] === 'object' && g['window'] !== null && g['window'] === scope;

  return {
    indexedDB: hasIdb,
    idbTransactions: hasIdb,
    webWorker: hasWorker,
    moduleWorker: hasWorker, // module workers are assumed available wherever Worker is
    subtleCrypto: hasSubtle,
    structuredClone: hasStructuredClone,
    isBrowser,
  };
}

/** True if the environment can run the persistent storage core. */
export function canPersist(caps: EnvironmentCapabilities): boolean {
  return caps.indexedDB && caps.idbTransactions;
}
