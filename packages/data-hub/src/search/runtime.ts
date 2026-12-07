/**
 * P03 Search Runtime — convenience wiring.
 *
 * `createHubSearch` binds an {@link IndexRegistry} to a gated `ScopedHub`: the reader handed to
 * engines calls `hub.readPage(ref, revision, …)`, so every scan/query is gate-enforced exactly like
 * the reference binding. This is the recommended entry point for apps that already have a hub.
 */

import { policyFor, type NormalizationPolicy, type ScriptPreset } from '../normalize';
import type { ScopedHub } from '../access/scoped-hub';
import type { DatasetRef, DatasetRevision } from '../types';
import { IndexRegistry, type IndexRegistryOptions } from './registry';
import type { EngineRecordReader, IndexIdentity, SearchEngineAdapter } from './spi';

export interface HubSearchOptions {
  /** Engines to register (e.g. a worker-scan engine). `indexeddb-range` is always available. */
  readonly engines?: readonly SearchEngineAdapter[];
  readonly defaultEngine?: string;
  readonly maxIndexes?: number;
  /** Normalization preset for the identity policy. Defaults to `fa` (D9). */
  readonly preset?: ScriptPreset;
  /** Explicit policy override (wins over `preset`). */
  readonly policy?: NormalizationPolicy;
}

export interface HubSearch {
  readonly registry: IndexRegistry;
  readonly policy: NormalizationPolicy;
  /** Build the identity for a pinned revision of a ref. */
  identityFor(ref: DatasetRef, revision: DatasetRevision): IndexIdentity;
}

/**
 * Create a search runtime over a gated hub. The reader is obtained per identity from `hub.readPage`
 * so access is enforced before any storage access (locked/revoked/cross-scope throw).
 */
export function createHubSearch(hub: ScopedHub, opts: HubSearchOptions = {}): HubSearch {
  const policy = opts.policy ?? policyFor(opts.preset ?? 'fa');

  const readerFor = (identity: IndexIdentity): EngineRecordReader => ({
    readPage: (req) => hub.readPage(identity.ref, identity.revision, req),
  });

  const registryOpts: IndexRegistryOptions = {
    readerFor,
    policyFor: () => policy,
    engines: opts.engines,
    defaultEngine: opts.defaultEngine,
    maxIndexes: opts.maxIndexes,
  };
  const registry = new IndexRegistry(registryOpts);

  return {
    registry,
    policy,
    identityFor: (ref, revision) => registry.identityFor(ref, revision, policy),
  };
}
