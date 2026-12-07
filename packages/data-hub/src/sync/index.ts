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
  PostPublishGcContext,
  PostPublishGcEvent,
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

// Backend abstraction (P05-W02/W03).
export type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  ConditionalResponse,
  IncrementalResponse,
  IncrementalChanges,
  IncrementalOp,
  VersionedDeltaResponse,
  VersionedDeltaOp,
} from './backend';

// The five policies (P05-W02).
export {
  SnapshotOncePolicy,
  SnapshotTtlPolicy,
  ConditionalSnapshotPolicy,
  IncrementalSincePolicy,
  VersionedDeltaPolicy,
  makePolicy,
  makeStrategyResolver,
} from './policies';
export type {
  PolicyDeps,
  PolicyConfig,
  PolicyResolver,
  SnapshotOnceOptions,
  SnapshotTtlOptions,
  ConditionalSnapshotOptions,
  IncrementalSinceOptions,
  VersionedDeltaOptions,
} from './policies';

// Wire protocol + host transport backend (P05-W03).
export {
  PROTOCOL_VERSION,
  HEADERS,
  snapshotPath,
  incrementalPath,
  deltaPath,
  validateEnvelope,
  validateSnapshotBody,
  validateChangesBody,
  validateDeltaBody,
  validateNoChangeBody,
  validateResyncBody,
  chunksFromWire,
} from './protocol';
export type {
  WireRecord,
  WireChangeOp,
  WireSnapshotBody,
  WireChangesBody,
  WireDeltaBody,
  WireNoChangeBody,
  WireResyncBody,
  WireBody,
} from './protocol';
export { HostTransportBackend } from './host-transport-backend';
export type { HostTransportBackendOptions } from './host-transport-backend';

// Revision consistency for Search / Navigation / Query (P05-W05).
export {
  RevisionTracker,
  RevisionChangedSignal,
  IncompatibleRevisionError,
  assertRevisionMatches,
  assertConsistentRevisions,
  refSyncIdentityKey,
} from './revision-consistency';
export type { RevisionObservation, RevisionTrackerOptions, RevisionChangeListener } from './revision-consistency';

// Server-Sent-Events notifications (P05-W06).
export {
  CHANGE_EVENT_NAME,
  parseChangeNotification,
  ServerSentNotifications,
} from './sse-notifications';
export type {
  ChangeNotification,
  EventSourceLike,
  NotificationReconnect,
  ServerSentNotificationsOptions,
} from './sse-notifications';

// Synchronization triggers (P05-W06).
export {
  SyncTriggerScheduler,
  identityToRef,
  observeRevisionOnCommit,
} from './triggers';
export type {
  TriggerCause,
  TriggerTarget,
  TriggerRecord,
  SyncTriggerSchedulerOptions,
} from './triggers';

// Freshness / offline / access handling (P05-W07).
export {
  FreshnessMonitor,
  assessFreshness,
  accessStatus,
} from './freshness';
export type {
  Connectivity,
  AccessStatus,
  Servability,
  FreshnessView,
  FreshnessOptions,
} from './freshness';

// NOTE: `MockSyncBackend` is intentionally NOT exported here — use `sync/testing.ts`. Tests import
// it from the testing entrypoint so the mock can never enter a production import graph.

// Cross-tab coordination foundation (P06-S1) — Web Locks, advisory channel, lease registry.
export {
  TabLocks,
  RevisionChannel,
  LeaseRegistry,
  CrossTabCoordinator,
  createCrossTab,
} from './cross-tab';
export type {
  CoordinationMessage,
  CoordinationMode,
  LockManagerLike,
  BroadcastChannelLike,
  ChannelFactory,
  LeaseEntry,
  CrossTabOptions,
} from './cross-tab';

// Leader failover & frozen-tab recovery (P06-S2) — lifecycle, fencing epoch, coordinator.
export {
  LeaderStateMachine,
  LeaderStateError,
  LeaderEpoch,
  LeaderCoordinator,
  StaleLeadershipError,
  NotLeaderError,
  createLeaderCoordinator,
  runLeaderGc,
  createLeaderGatedGcHook,
} from './leader';
export type {
  LeaderState,
  LeaderGrant,
  LeaderCoordinatorOptions,
  LeaderGcResult,
  RunLeaderGcOptions,
  PostPublishGcOutcome,
  ReclaimOutcomeStatus,
  ReclaimStats,
  ReclaimCallContext,
} from './leader';

// Idle-period GC scheduling (SM-DH-GA-01 · B2) — time trigger for leader-gated reclamation.
// @provisional
export { IdleGcScheduler, createIdleGcScheduler } from './idle-gc';
export type {
  IdleGcTarget,
  IdleGcRecord,
  IdleGcSchedulerOptions,
} from './idle-gc';
