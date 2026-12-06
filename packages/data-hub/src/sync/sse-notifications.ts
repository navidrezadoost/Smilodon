/**
 * P05-W06 — Server-Sent-Events change notifications.
 *
 * A server may PUSH a hint that a dataset's revision advanced so the client can trigger a
 * synchronization *sooner* than its polling interval would. This module is **only a notification
 * channel**: a push is a hint that "something changed, go check", never the data itself. The
 * authoritative revision always comes from the sync protocol (W02/W03) and is only committed
 * through {@link SyncCoordinator}. A malformed/forged/replayed push therefore cannot corrupt
 * committed state — it can at worst cause a redundant (single-flight, no-op) sync.
 *
 * This file is framework-free and **DOM-free**: it does NOT reference `EventSource`,
 * `MessageEvent`, or `fetch`. The host injects an EventSource-like `source` (the browser
 * `EventSource`, a Node polyfill, or a test double). All payload parsing lives in
 * {@link parseChangeNotification} so it can be validated exhaustively.
 *
 * Invariant #4 (no publish after authorization invalidated): a push is *filtered against the
 * AccessGate* before it is delivered. A push for a scope the gate does not currently authorize is
 * dropped (and surfaced to the caller), never forwarded to the coordinator.
 */

import { SyncProtocolError } from '../errors';
import type { AccessGate } from '../access/access-gate';
import type { DatasetKey, ScopeIdentity } from '../types';

/** The SSE `event:` name the server uses for dataset-change notifications. */
export const CHANGE_EVENT_NAME = 'dataset-change';

/**
 * A validated change notification. `revision` is the server's *claimed* new revision — advisory
 * only; the client MUST NOT trust it as committed truth, but may use it to decide whether a
 * trigger is worthwhile.
 */
export interface ChangeNotification {
  readonly event: 'revision-changed' | 'deleted';
  readonly scopeIdentity: ScopeIdentity;
  readonly datasetKey: DatasetKey;
  readonly revision: number;
}

/**
 * Validate a raw SSE `data:` payload (a JSON string) into a {@link ChangeNotification}.
 * Throws {@link SyncProtocolError} on anything malformed, so a bad push is rejected loudly rather
 * than silently mis-triggering a sync.
 */
export function parseChangeNotification(raw: string): ChangeNotification {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new SyncProtocolError('SSE notification is not valid JSON', { raw });
  }
  if (typeof body !== 'object' || body === null) {
    throw new SyncProtocolError('SSE notification must be a JSON object', { raw });
  }
  const b = body as Record<string, unknown>;
  const event = b.event;
  if (event !== 'revision-changed' && event !== 'deleted') {
    throw new SyncProtocolError('SSE notification has unknown event type', { event });
  }
  const scopeIdentity = b.scopeIdentity;
  const datasetKey = b.datasetKey;
  const revision = b.revision;
  if (typeof scopeIdentity !== 'string' || scopeIdentity.length === 0) {
    throw new SyncProtocolError('SSE notification missing scopeIdentity', { scopeIdentity });
  }
  if (typeof datasetKey !== 'string' || datasetKey.length === 0) {
    throw new SyncProtocolError('SSE notification missing datasetKey', { datasetKey });
  }
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) {
    throw new SyncProtocolError('SSE notification has invalid revision', { revision });
  }
  return { event, scopeIdentity, datasetKey, revision };
}

/**
 * Minimal structural type of an EventSource-like source. Matches the browser `EventSource` surface
 * we need without depending on DOM lib types (data-hub must remain DOM-free).
 */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (ev: unknown) => void): void;
  removeEventListener(type: string, listener: (ev: unknown) => void): void;
  close(): void;
}

/** How a closed / errored source is recovered. Host supplies if it wants reconnect logic. */
export interface NotificationReconnect {
  /** Schedule a re-open of the source. Return an unsubscribe that cancels a pending reopen. */
  (reopen: () => void): () => void;
}

export interface ServerSentNotificationsOptions {
  /** The host-provided EventSource-like channel (already pointed at the notifications endpoint). */
  readonly source: EventSourceLike;
  /** The AccessGate used to filter pushes to authorized scopes only. */
  readonly gate: AccessGate;
  /** Delivered for each *authorized*, well-formed push. */
  readonly onNotify: (n: ChangeNotification) => void;
  /** Optional: delivered when a push is malformed (already-dropped; for diagnostics). */
  readonly onMalformed?: (raw: string, error: unknown) => void;
  /** Optional: delivered when a push is dropped because the scope is not authorized (invariant #4). */
  readonly onFiltered?: (n: ChangeNotification) => void;
  /** Optional reconnect strategy for a closed source; omit to disable auto-reopen. */
  readonly reconnect?: NotificationReconnect;
}

/**
 * Wraps an EventSource-like source, parsing `dataset-change` events into validated
 * {@link ChangeNotification}s, filtering them against the access gate, and delivering authorized
 * ones. Owns listener lifecycle: {@link close} detaches and closes idempotently.
 */
export class ServerSentNotifications {
  private readonly source: EventSourceLike;
  private readonly gate: AccessGate;
  private readonly onNotify: (n: ChangeNotification) => void;
  private readonly onMalformed?: (raw: string, error: unknown) => void;
  private readonly onFiltered?: (n: ChangeNotification) => void;
  private readonly reconnect?: NotificationReconnect;

  private readonly listener = (ev: unknown): void => this.handleMessage(ev);
  private cancelPendingReopen: (() => void) | null = null;
  private closed = false;

  /** Diagnostics: counts of delivered / filtered / malformed pushes. */
  readonly stats = { delivered: 0, filtered: 0, malformed: 0 };

  constructor(opts: ServerSentNotificationsOptions) {
    this.source = opts.source;
    this.gate = opts.gate;
    this.onNotify = opts.onNotify;
    this.onMalformed = opts.onMalformed;
    this.onFiltered = opts.onFiltered;
    this.reconnect = opts.reconnect;
    this.source.addEventListener(CHANGE_EVENT_NAME, this.listener);
  }

  /** Detach listeners and close the source. Idempotent. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.cancelPendingReopen) {
      this.cancelPendingReopen();
      this.cancelPendingReopen = null;
    }
    try {
      this.source.removeEventListener(CHANGE_EVENT_NAME, this.listener);
    } finally {
      this.source.close();
    }
  }

  private handleMessage(ev: unknown): void {
    if (this.closed) return;
    // `MessageEvent.data` — accessed structurally so we never depend on the DOM MessageEvent type.
    const data = (ev as { data?: unknown })?.data;
    if (typeof data !== 'string') {
      this.stats.malformed += 1;
      this.onMalformed?.('', new SyncProtocolError('SSE message has non-string data'));
      return;
    }
    let n: ChangeNotification;
    try {
      n = parseChangeNotification(data);
    } catch (e) {
      this.stats.malformed += 1;
      this.onMalformed?.(data, e);
      return;
    }
    // Invariant #4: never forward a push for a scope the gate does not currently authorize.
    if (!this.gate.allows(n.scopeIdentity)) {
      this.stats.filtered += 1;
      this.onFiltered?.(n);
      return;
    }
    this.stats.delivered += 1;
    this.onNotify(n);
  }
}
