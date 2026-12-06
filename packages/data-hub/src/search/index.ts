/**
 * P03 Search Runtime — public barrel.
 *
 * Pluggable, gate-respecting, revision-pinned, cancellable search over a Data Hub. Built-in
 * engines: `indexeddb-range` (key-prefix, index-backed) and `worker-scan` (explicit full scan,
 * optionally off the main thread). The lazy `IndexRegistry` owns one index per identity with
 * single-flight builds and LRU eviction.
 */

export type {
  IndexIdentity,
  SearchCapabilities,
  SearchEngineKind,
  SearchRow,
  SearchPage,
  SearchQueryOptions,
  EngineRecordReader,
  SearchBuildContext,
  SearchIndex,
  SearchEngineAdapter,
} from './spi';
export { policyId } from './spi';

export { indexeddbRangeEngine } from './indexeddb-range';
export {
  createWorkerScanEngine,
  createModuleScanWorkerFactory,
  scanMatch,
  runScanQuery,
} from './worker-scan';
export type {
  ScanRecord,
  WorkerScanRequest,
  WorkerScanResponse,
  ScanWorkerFactory,
  WorkerScanEngineOptions,
} from './worker-scan';

export { IndexRegistry, sameIdentity, rowKeys } from './registry';
export type { IndexRegistryOptions, RegistryQueryResult } from './registry';

export { createHubSearch } from './runtime';
export type { HubSearch, HubSearchOptions } from './runtime';
