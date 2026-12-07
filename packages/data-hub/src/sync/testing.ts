/**
 * P05 synchronization TESTING entrypoint (P05-W03).
 *
 * Kept separate from the production surface so the deterministic mock never becomes part of a
 * production import graph. Tests import from here:
 *
 *   import { MockSyncBackend } from '../../src/sync/testing';
 *
 * Nothing in this module is used by production code.
 *
 * @testing — NOT part of the supported 1.0.0 production surface; see SUPPORT.md §2.9.
 */
export {
  MockSyncBackend,
  mockNetworkError,
  truncatedSnapshotOutcome,
} from './mock-backend';
export type { MockOutcome, MockCall, MockSyncBackendOptions } from './mock-backend';
