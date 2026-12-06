/**
 * P05 synchronization module (ADR-013). Framework-free, DOM-free, zero-`@smilodon/*`.
 */
export { SyncStateMachine } from './state-machine';
export type { SyncState, TransitionEvent, SyncStateListener } from './state-machine';
export { SyncCoordinator } from './coordinator';
export type {
  SyncStrategy,
  StrategyRunContext,
  StrategyOutcome,
  SyncCoordinatorOptions,
} from './coordinator';
export { syncIdentityKey } from './types';
export type {
  SyncIdentity,
  SyncIdentityInput,
  SyncPolicyKind,
  SyncOutcomeKind,
  SyncResult,
  SyncCommitResult,
  SyncNoChangeResult,
  SyncAccessBlockedResult,
  SyncFailedResult,
  FreshnessState,
  SyncRequestContext,
  DatasetDefinitionVersion,
} from './types';
