/**
 * `@smilodon/data-hub` — public entry point (P02).
 *
 * Optional, framework-free persistence / streaming / access-gate layer for Smilodon Select.
 * Zero `@smilodon/*` runtime dependency (D1); Core behavior is never imported or modified.
 */

// W01 — foundation
export * from './errors';
export * from './types';
export * from './config';
export * from './environment';

// W02/W03 — persistence
export { IdbStore } from './storage/idb-store';
export type { IdbStoreOptions, ManifestRecord } from './storage/idb-store';
export { SnapshotInstaller } from './storage/installer';
export type { InstallResult, InstallerOptions } from './storage/installer';
export {
  fnv1a32,
  digestChunk,
  digestChunks,
  stableStringify,
} from './storage/integrity';
