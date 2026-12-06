/**
 * P05 synchronization TESTING entrypoint (P05-W03).
 *
 * Kept separate from the production surface so the deterministic mock never becomes part of a
 * production import graph. Tests import from here:
 *
 *   import { MockSyncBackend } from '../../src/sync/testing';
 *
 * Nothing in this module is used by production code.
 */
export {
  MockSyncBackend,
  mockNetworkError,
  truncatedSnapshotOutcome,
} from './mock-backend';
export type { MockOutcome, MockCall, MockSyncBackendOptions } from './mock-backend';
