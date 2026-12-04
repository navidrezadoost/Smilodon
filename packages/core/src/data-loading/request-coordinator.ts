/**
 * DOM-independent coordinator for the opt-in acknowledged data-loading
 * protocol. This module is intentionally not re-exported from the package
 * entry point; public component/adapter integration is a later increment.
 */

export type DataRequestId = string;
export type QueryGeneration = number;
export type PageCursor = string | number;

export type DataRequestProtocol = 'legacy' | 'acknowledged';
export type DataSearchMode = 'local' | 'remote' | 'hybrid';
export type DataPaginationMode = 'page' | 'cursor';

/**
 * Canonical record identity used to stage presentation refreshes and dataset
 * replacements. Structurally identical to the engine `SelectKey`; kept local
 * because this module must remain DOM-/engine-free.
 */
export type SelectIdentity = string | number;

const DEFAULT_MAX_CURSOR_PAGES = 256;
const HARD_MAX_CURSOR_PAGES = 4_096;
const DEFAULT_MAX_CURSOR_TOKEN_BYTES = 1_024;
const HARD_MAX_CURSOR_TOKEN_BYTES = 4_096;

export interface DataLoadingConfig {
  protocol?: DataRequestProtocol;
  searchMode?: DataSearchMode;
  paginationMode?: DataPaginationMode;
  firstPage?: number;
  fetchLimit?: number;
  minSearchCharacters?: number;
  /** Internal acknowledged-cursor policy; not a public component option yet. */
  maxCursorPages?: number;
  /** UTF-8 bytes per opaque cursor; internal until component integration is authorized. */
  maxCursorTokenBytes?: number;
}

export interface DataCoordinatorConfig {
  dataLoading?: DataLoadingConfig;
  infiniteScroll?: {
    pageSize?: number;
    initialPage?: number;
  };
}

export interface DataRequestBase {
  readonly requestId: DataRequestId;
  readonly queryGeneration: QueryGeneration;
  readonly query: string;
  readonly normalizedQuery: string;
  readonly fetchLimit: number;
  readonly position: PagePosition;
}

export interface SearchDataRequest extends DataRequestBase {
  readonly kind: 'search';
  readonly mode: 'remote' | 'hybrid';
}

export type PagePosition =
  | Readonly<{ mode: 'page'; page: number }>
  | Readonly<{ mode: 'cursor'; cursor?: PageCursor; ordinal: number }>;

export interface LoadMoreDataRequest extends DataRequestBase {
  readonly kind: 'loadMore';
}

export type DataRequest = SearchDataRequest | LoadMoreDataRequest;

export interface DataRequestError {
  readonly message: string;
  readonly code?: string;
  readonly retryable?: boolean;
}

export interface DataRequestCancelNotification {
  readonly requestId: DataRequestId;
  readonly queryGeneration: QueryGeneration;
  readonly reason: 'query-changed' | 'config-changed' | 'disconnected';
}

export type DataRequestCompletion =
  | Readonly<{
      requestId: DataRequestId;
      queryGeneration: QueryGeneration;
      status: 'succeeded';
      items: readonly unknown[];
      hasMore: true;
      nextCursor?: PageCursor;
    }>
  | Readonly<{
      requestId: DataRequestId;
      queryGeneration: QueryGeneration;
      status: 'empty';
      hasMore: true;
      advance: 'next' | 'retry';
      nextCursor?: PageCursor;
    }>
  | Readonly<{
      requestId: DataRequestId;
      queryGeneration: QueryGeneration;
      status: 'exhausted';
      items: readonly unknown[];
      hasMore: false;
    }>
  | Readonly<{
      requestId: DataRequestId;
      queryGeneration: QueryGeneration;
      status: 'failed';
      error: DataRequestError;
    }>
  | Readonly<{
      requestId: DataRequestId;
      queryGeneration: QueryGeneration;
      status: 'cancelled';
      reason?: 'host-cancelled';
    }>;

export type DataRequestCompletionResult = 'accepted' | 'stale' | 'unknown-request' | 'invalid' | 'resource-limit';

export type DataCoordinatorStatus =
  | 'idle'
  | 'requested'
  | 'loading'
  | 'succeeded'
  | 'empty'
  | 'exhausted'
  | 'failed'
  | 'cancelled'
  | 'resource-limited';

export type DataCoordinatorResourceLimit =
  | Readonly<{
      reason: 'cursor-depth';
      maxCursorPages: number;
      requestId?: DataRequestId;
    }>
  | Readonly<{
      reason: 'cursor-token-size';
      maxCursorTokenBytes: number;
      actualCursorTokenBytes: number;
      requestId: DataRequestId;
    }>;

export type DataCoordinatorAction =
  | Readonly<{ type: 'request'; request: DataRequest }>
  | Readonly<{ type: 'cancel'; notification: DataRequestCancelNotification }>;

export interface CoordinatorValidationIssue {
  readonly field: string;
  readonly message: string;
}

export type ConfigurationValidation =
  | Readonly<{ valid: true; value: ResolvedDataCoordinatorConfig }>
  | Readonly<{ valid: false; errors: readonly CoordinatorValidationIssue[] }>;

export interface ResolvedDataCoordinatorConfig {
  readonly protocol: DataRequestProtocol;
  readonly searchMode: DataSearchMode;
  readonly paginationMode: DataPaginationMode;
  readonly firstPage: number;
  readonly minSearchCharacters: number;
  readonly initialPage: number;
  readonly fetchLimit?: number;
  readonly maxCursorPages: number;
  readonly maxCursorTokenBytes: number;
}

export interface DataRequestCoordinatorOptions {
  config?: DataCoordinatorConfig;
  initialQuery?: string;
  initialItems?: readonly unknown[];
  /** Whether another page/position is available for an acknowledged local list. */
  hasMore?: boolean;
}

export interface DataCoordinatorSnapshot {
  readonly status: DataCoordinatorStatus;
  readonly connected: boolean;
  readonly busy: boolean;
  readonly query: string;
  readonly normalizedQuery: string;
  readonly queryGeneration: QueryGeneration;
  readonly items: readonly unknown[];
  readonly hasMore: boolean;
  readonly activeRequest: DataRequest | null;
  readonly lastCommittedPage?: number;
  readonly nextEligiblePosition: PagePosition;
  readonly error: DataRequestError | null;
  /** A bounded-resource outcome; never aliases server exhaustion. */
  readonly resourceLimit: DataCoordinatorResourceLimit | null;
  readonly sentinelBlocked: boolean;
  readonly sentinelIntersecting: boolean;
}

export type ConfigurationUpdateResult =
  | Readonly<{ status: 'accepted'; actions: readonly DataCoordinatorAction[] }>
  | Readonly<{ status: 'invalid'; errors: readonly CoordinatorValidationIssue[] }>;

interface InternalRequest {
  request: DataRequest;
  phase: 'requested' | 'loading';
}

interface ParsedRequestId {
  readonly instanceId: number;
  readonly queryGeneration: number;
  readonly sequence: number;
  readonly check: string;
}

interface ConfigValidationInput {
  protocol: unknown;
  searchMode: unknown;
  paginationMode: unknown;
  firstPage: unknown;
  minSearchCharacters: unknown;
  initialPage: unknown;
  fetchLimit: unknown;
  maxCursorPages: unknown;
  maxCursorTokenBytes: unknown;
  pageSize: unknown;
}

interface CoordinatorDataState {
  items: readonly unknown[];
  hasMore: boolean;
  status: DataCoordinatorStatus;
  lastCommittedPage: number | undefined;
  nextEligiblePosition: PagePosition;
  committedCursors: Set<PageCursor>;
  generationHasAcceptedResult: boolean;
  needsInitialRemoteSearch: boolean;
  retryAvailable: boolean;
  retryPosition: PagePosition | undefined;
  retryKind: DataRequest['kind'] | undefined;
  error: DataRequestError | null;
  resourceLimit: DataCoordinatorResourceLimit | null;
  sentinelBlocked: boolean;
}

let coordinatorInstanceSequence = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isCursor(value: unknown): value is PageCursor {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

/** Count UTF-8 bytes without depending on DOM APIs or Node Buffer. */
function cursorTokenByteLength(cursor: PageCursor): number {
  const token = String(cursor);
  let bytes = 0;
  for (const character of token) {
    const codePoint = character.codePointAt(0) as number;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

function parseRequestId(value: string): ParsedRequestId | null {
  const match = /^data-(\d+)-generation-(\d+)-request-(\d+)-([a-z0-9]+)$/.exec(value);
  if (!match) return null;
  const [, instanceText, generationText, sequenceText, check] = match;
  const instanceId = Number(instanceText);
  const queryGeneration = Number(generationText);
  const sequence = Number(sequenceText);
  if (
    !Number.isSafeInteger(instanceId) || instanceId < 1 ||
    !Number.isSafeInteger(queryGeneration) || queryGeneration < 0 ||
    !Number.isSafeInteger(sequence) || sequence < 1
  ) return null;
  return Object.freeze({ instanceId, queryGeneration, sequence, check });
}

function requestIdCheck(
  secret: string,
  instanceId: number,
  queryGeneration: number,
  sequence: number,
): string {
  // A compact keyed check distinguishes IDs actually minted by this instance
  // from arbitrary strings without retaining a registry of historical IDs.
  let hash = 14695981039346656037n;
  const mask = (1n << 64n) - 1n;
  const input = `${secret}:${instanceId}:${queryGeneration}:${sequence}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= BigInt(input.charCodeAt(index));
    hash = (hash * 1099511628211n) & mask;
  }
  return hash.toString(36);
}

function isQueryMode(value: unknown): value is DataSearchMode {
  return value === 'local' || value === 'remote' || value === 'hybrid';
}

function isPaginationMode(value: unknown): value is DataPaginationMode {
  return value === 'page' || value === 'cursor';
}

function frozenPosition(position: PagePosition): PagePosition {
  return Object.freeze({ ...position }) as PagePosition;
}

function exactKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).every((key) => allowed.includes(key));
}

function asFrozenItems(items: readonly unknown[]): readonly unknown[] {
  return Object.freeze(Array.from(items));
}

function immutableActions(actions: DataCoordinatorAction[]): readonly DataCoordinatorAction[] {
  return Object.freeze(actions.slice());
}

function configInput(config: DataCoordinatorConfig = {}): ConfigValidationInput {
  const root = isRecord(config) ? config : {};
  const dataLoading = isRecord(root.dataLoading) ? root.dataLoading : {};
  const infiniteScroll = isRecord(root.infiniteScroll) ? root.infiniteScroll : {};
  return {
    protocol: dataLoading.protocol === undefined ? 'legacy' : dataLoading.protocol,
    searchMode: dataLoading.searchMode === undefined ? 'local' : dataLoading.searchMode,
    paginationMode: dataLoading.paginationMode === undefined ? 'page' : dataLoading.paginationMode,
    firstPage: dataLoading.firstPage === undefined ? 1 : dataLoading.firstPage,
    minSearchCharacters: dataLoading.minSearchCharacters === undefined ? 0 : dataLoading.minSearchCharacters,
    initialPage: infiniteScroll.initialPage === undefined ? 1 : infiniteScroll.initialPage,
    fetchLimit: dataLoading.fetchLimit,
    maxCursorPages: dataLoading.maxCursorPages === undefined
      ? DEFAULT_MAX_CURSOR_PAGES
      : dataLoading.maxCursorPages,
    maxCursorTokenBytes: dataLoading.maxCursorTokenBytes === undefined
      ? DEFAULT_MAX_CURSOR_TOKEN_BYTES
      : dataLoading.maxCursorTokenBytes,
    pageSize: infiniteScroll.pageSize,
  };
}

export function validateDataCoordinatorConfig(config: DataCoordinatorConfig = {}): ConfigurationValidation {
  const input = configInput(config);
  const errors: CoordinatorValidationIssue[] = [];
  const add = (field: string, message: string) => errors.push(Object.freeze({ field, message }));
  const rawConfig = config as unknown;
  if (!isRecord(rawConfig)) add('config', 'must be a plain object');
  else {
    if (rawConfig.dataLoading !== undefined && !isRecord(rawConfig.dataLoading)) {
      add('dataLoading', 'must be a plain object when supplied');
    }
    if (rawConfig.infiniteScroll !== undefined && !isRecord(rawConfig.infiniteScroll)) {
      add('infiniteScroll', 'must be a plain object when supplied');
    }
  }

  if (input.protocol !== 'legacy' && input.protocol !== 'acknowledged') {
    add('dataLoading.protocol', 'must be legacy or acknowledged');
  }
  if (!isQueryMode(input.searchMode)) {
    add('dataLoading.searchMode', 'must be local, remote, or hybrid');
  }
  if (!isPaginationMode(input.paginationMode)) {
    add('dataLoading.paginationMode', 'must be page or cursor');
  }
  if (!isPositiveSafeInteger(input.firstPage)) {
    add('dataLoading.firstPage', 'must be a positive safe integer');
  }
  if (!isNonNegativeSafeInteger(input.minSearchCharacters)) {
    add('dataLoading.minSearchCharacters', 'must be a non-negative safe integer');
  }
  if (!isPositiveSafeInteger(input.initialPage)) {
    add('infiniteScroll.initialPage', 'must be a positive safe integer');
  }
  if (
    input.protocol === 'acknowledged' &&
    input.searchMode === 'local' &&
    input.paginationMode === 'page' &&
    input.initialPage === Number.MAX_SAFE_INTEGER
  ) {
    add('infiniteScroll.initialPage', 'must leave room for the next acknowledged page number');
  }
  if (input.fetchLimit !== undefined && !isPositiveSafeInteger(input.fetchLimit)) {
    add('dataLoading.fetchLimit', 'must be a positive safe integer when supplied');
  }
  if (!isPositiveSafeInteger(input.maxCursorPages) || input.maxCursorPages > HARD_MAX_CURSOR_PAGES) {
    add('dataLoading.maxCursorPages', `must be a positive safe integer no greater than ${HARD_MAX_CURSOR_PAGES}`);
  }
  if (!isPositiveSafeInteger(input.maxCursorTokenBytes) || input.maxCursorTokenBytes > HARD_MAX_CURSOR_TOKEN_BYTES) {
    add(
      'dataLoading.maxCursorTokenBytes',
      `must be a positive safe integer no greater than ${HARD_MAX_CURSOR_TOKEN_BYTES}`,
    );
  }
  if (input.pageSize !== undefined && !isPositiveSafeInteger(input.pageSize)) {
    add('infiniteScroll.pageSize', 'must be a positive safe integer when supplied');
  }
  if (
    input.protocol === 'legacy' &&
    (input.searchMode === 'remote' || input.searchMode === 'hybrid' || input.paginationMode === 'cursor')
  ) {
    add('dataLoading.protocol', 'remote/hybrid search and cursor pagination require acknowledged protocol');
  }

  const resolvedFetchLimit =
    typeof input.fetchLimit === 'number' ? input.fetchLimit : typeof input.pageSize === 'number' ? input.pageSize : undefined;
  if (input.protocol === 'acknowledged' && resolvedFetchLimit === undefined) {
    add('dataLoading.fetchLimit', 'acknowledged requests require fetchLimit or an effective infiniteScroll.pageSize');
  }

  if (errors.length > 0) {
    return Object.freeze({ valid: false, errors: Object.freeze(errors) });
  }

  return Object.freeze({
    valid: true,
    value: Object.freeze({
      protocol: input.protocol as DataRequestProtocol,
      searchMode: input.searchMode as DataSearchMode,
      paginationMode: input.paginationMode as DataPaginationMode,
      firstPage: input.firstPage as number,
      minSearchCharacters: input.minSearchCharacters as number,
      initialPage: input.initialPage as number,
      fetchLimit: resolvedFetchLimit,
      maxCursorPages: input.maxCursorPages as number,
      maxCursorTokenBytes: input.maxCursorTokenBytes as number,
    }),
  });
}

function copyCoordinatorConfig(config: DataCoordinatorConfig = {}): DataCoordinatorConfig {
  return {
    dataLoading: config.dataLoading ? { ...config.dataLoading } : {},
    infiniteScroll: config.infiniteScroll ? { ...config.infiniteScroll } : {},
  };
}

function mergeCoordinatorConfig(
  current: DataCoordinatorConfig,
  update: DataCoordinatorConfig,
): DataCoordinatorConfig {
  return {
    dataLoading: { ...(current.dataLoading ?? {}), ...(update.dataLoading ?? {}) },
    infiniteScroll: { ...(current.infiniteScroll ?? {}), ...(update.infiniteScroll ?? {}) },
  };
}

/**
 * Owns request identity and pagination state only. It has no DOM, framework,
 * observer, timer, or network dependencies. Returned actions are instructions
 * for a future facade/host boundary; cancellation never performs transport.
 */
export class DataRequestCoordinator {
  private readonly instanceId = ++coordinatorInstanceSequence;
  private readonly requestIdSecret = Math.random().toString(36).slice(2) || '0';
  private requestSequence = 0;
  private rawConfig: DataCoordinatorConfig;
  private config: ResolvedDataCoordinatorConfig;
  private connected = false;
  private hasConnected = false;
  private query: string;
  private queryGeneration = 0;
  private items: readonly unknown[];
  private hasMore: boolean;
  private active: InternalRequest | null = null;
  private status: DataCoordinatorStatus = 'idle';
  private lastCommittedPage: number | undefined;
  private nextEligiblePosition: PagePosition;
  /**
   * Exact cycle detection for the current pagination epoch. One cursor is
   * retained per accepted advancement; there is intentionally no LRU eviction.
   */
  private committedCursors = new Set<PageCursor>();
  private generationHasAcceptedResult = false;
  private needsInitialRemoteSearch: boolean;
  private retryAvailable = false;
  private retryPosition: PagePosition | undefined;
  private retryKind: DataRequest['kind'] | undefined;
  private error: DataRequestError | null = null;
  private resourceLimit: DataCoordinatorResourceLimit | null = null;
  private sentinelBlocked = false;
  private sentinelIntersecting = false;
  /** Unfiltered items and continuation are independent from each filtered query. */
  private browseState: CoordinatorDataState | null = null;

  constructor(options: DataRequestCoordinatorOptions = {}) {
    const initialConfig = options.config === undefined ? {} : options.config;
    const validation = validateDataCoordinatorConfig(initialConfig);
    if (!validation.valid) {
      throw new TypeError(validation.errors.map(({ field, message }) => `${field}: ${message}`).join('; '));
    }
    this.rawConfig = copyCoordinatorConfig(initialConfig);
    this.config = validation.value;
    this.query = options.initialQuery ?? '';
    this.items = asFrozenItems(options.initialItems ?? []);
    const remote = this.isRemoteMode();
    const searchEligible = this.isSearchEligible(this.query);
    this.hasMore = options.hasMore ?? false;
    this.nextEligiblePosition = this.initialPosition();
    this.lastCommittedPage = this.config.paginationMode === 'page'
      ? (remote && searchEligible
        ? undefined
        : this.items.length > 0 ? this.config.initialPage : undefined)
      : undefined;
    this.needsInitialRemoteSearch = remote && searchEligible;
    if (remote && searchEligible) {
      const browse = this.captureDataState();
      browse.lastCommittedPage = this.config.paginationMode === 'page' && this.items.length > 0
        ? this.config.initialPage
        : undefined;
      browse.nextEligiblePosition = this.browseInitialPosition();
      browse.needsInitialRemoteSearch = false;
      this.browseState = browse;
    }
  }

  getSnapshot(): DataCoordinatorSnapshot {
    const activeRequest = this.active?.request ?? null;
    const nextPosition = frozenPosition(this.nextEligiblePosition);
    return Object.freeze({
      status: this.status,
      connected: this.connected,
      busy: this.active !== null,
      query: this.query,
      normalizedQuery: this.query.trim(),
      queryGeneration: this.queryGeneration,
      items: asFrozenItems(this.items),
      hasMore: this.hasMore,
      activeRequest,
      lastCommittedPage: this.lastCommittedPage,
      nextEligiblePosition: nextPosition,
      error: this.error ? Object.freeze({ ...this.error }) : null,
      resourceLimit: this.resourceLimit,
      sentinelBlocked: this.sentinelBlocked,
      sentinelIntersecting: this.sentinelIntersecting,
    });
  }

  /** Connect once, dispatching the initial remote/hybrid query when required. */
  connect(query = this.query): readonly DataCoordinatorAction[] {
    if (this.connected) return immutableActions([]);

    const actions: DataCoordinatorAction[] = [];
    if (query !== this.query) actions.push(...this.setQuery(query));
    if (this.hasConnected) this.queryGeneration += 1;
    this.connected = true;
    this.hasConnected = true;

    if (this.isSearchEligible(this.query) && this.needsInitialRemoteSearch) {
      this.resetPaginationForRemoteQuery(true);
      const request = this.createSearchRequest();
      if (request) actions.push(Object.freeze({ type: 'request', request }));
    }
    return immutableActions(actions);
  }

  /**
   * Advance the request transition from synchronous `requested` to `loading`
   * immediately before a future facade dispatches event/callback notifications.
   */
  markNotificationsDispatched(requestId: DataRequestId): boolean {
    if (!this.active || this.active.request.requestId !== requestId || this.active.phase !== 'requested') {
      return false;
    }
    this.active.phase = 'loading';
    this.status = 'loading';
    return true;
  }

  setQuery(query: string): readonly DataCoordinatorAction[] {
    if (typeof query !== 'string' || query === this.query) return immutableActions([]);

    if (!this.isRemoteMode()) {
      const actions: DataCoordinatorAction[] = [];
      const cancellation = this.invalidateActive('query-changed');
      if (cancellation) actions.push(cancellation);
      this.query = query;
      this.queryGeneration += 1;
      this.resetQueryMetadata();
      this.lastCommittedPage = this.config.paginationMode === 'page' && this.items.length > 0
        ? this.config.initialPage
        : undefined;
      this.nextEligiblePosition = this.initialPosition();
      this.needsInitialRemoteSearch = false;
      return immutableActions(actions);
    }

    const actions: DataCoordinatorAction[] = [];
    const wasSearchEligible = this.isSearchEligible(this.query);
    const willSearchBeEligible = this.isSearchEligible(query);
    const activeKind = this.active?.request.kind;
    // Edits that remain below threshold are presentation-only while browsing.
    // Do not cancel a legitimate unfiltered loadMore operation for those edits.
    const preserveBrowseLoad = !wasSearchEligible && !willSearchBeEligible && activeKind === 'loadMore';
    const enteringSearch = !wasSearchEligible && willSearchBeEligible;
    if (enteringSearch || !preserveBrowseLoad) {
      const cancellation = this.invalidateActive('query-changed');
      if (cancellation) actions.push(cancellation);
    }
    if (enteringSearch) this.browseState = this.captureDataState();

    this.query = query;
    // Below-threshold edits do not change browse request ownership. Keep the
    // generation stable while an unfiltered loadMore is in flight so its valid
    // completion is not made stale by presentation-only input.
    if (!preserveBrowseLoad) this.queryGeneration += 1;
    if (!wasSearchEligible && !willSearchBeEligible) {
      this.error = null;
      if (!this.active) this.status = 'idle';
      // Current state remains the unfiltered browse state. Keep its pagination
      // and accepted items intact while the user edits a short query.
      return immutableActions(actions);
    }

    if (wasSearchEligible && !willSearchBeEligible) {
      this.restoreBrowseState();
      this.needsInitialRemoteSearch = false;
      return immutableActions(actions);
    }

    this.resetQueryMetadata();
    this.resetPaginationForRemoteQuery(true);
    this.needsInitialRemoteSearch = true;
    if (this.connected) {
      const request = this.createSearchRequest();
      if (request) actions.push(Object.freeze({ type: 'request', request }));
    }
    return immutableActions(actions);
  }

  /** Update effective config; non-protocol changes do not rewrite active requests. */
  updateConfig(update: DataCoordinatorConfig): ConfigurationUpdateResult {
    const rawUpdate = update as unknown;
    if (
      !isRecord(rawUpdate) ||
      (rawUpdate.dataLoading !== undefined && !isRecord(rawUpdate.dataLoading)) ||
      (rawUpdate.infiniteScroll !== undefined && !isRecord(rawUpdate.infiniteScroll))
    ) {
      return Object.freeze({
        status: 'invalid',
        errors: Object.freeze([
          Object.freeze({ field: 'config', message: 'update and nested config groups must be plain objects' }),
        ]),
      });
    }
    const candidate = mergeCoordinatorConfig(this.rawConfig, update);
    const validation = validateDataCoordinatorConfig(candidate);
    if (!validation.valid) return Object.freeze({ status: 'invalid', errors: validation.errors });

    const previous = this.config;
    const next = validation.value;
    const protocolChanged =
      previous.protocol !== next.protocol ||
      previous.searchMode !== next.searchMode ||
      previous.paginationMode !== next.paginationMode;
    const thresholdChanged = previous.minSearchCharacters !== next.minSearchCharacters;

    this.rawConfig = copyCoordinatorConfig(candidate);
    this.config = next;
    if (!protocolChanged && !thresholdChanged) {
      this.refreshCursorDepthLimit();
      return Object.freeze({ status: 'accepted', actions: immutableActions([]) });
    }

    if (!protocolChanged && thresholdChanged) {
      const wasEligible = this.isSearchEligible(this.query, previous);
      const willBeEligible = this.isSearchEligible(this.query, next);
      if (wasEligible === willBeEligible) {
        this.refreshCursorDepthLimit();
        return Object.freeze({ status: 'accepted', actions: immutableActions([]) });
      }
      const actions: DataCoordinatorAction[] = [];
      const cancellation = this.invalidateActive('config-changed');
      if (cancellation) actions.push(cancellation);
      this.queryGeneration += 1;
      if (wasEligible && !willBeEligible) {
        this.resetQueryMetadata();
        this.restoreBrowseState();
        this.needsInitialRemoteSearch = false;
      } else {
        this.browseState = this.captureDataState();
        this.resetQueryMetadata();
        this.resetPaginationForRemoteQuery(true);
        this.needsInitialRemoteSearch = true;
        if (this.connected) {
          const request = this.createSearchRequest();
          if (request) actions.push(Object.freeze({ type: 'request', request }));
        }
      }
      return Object.freeze({ status: 'accepted', actions: immutableActions(actions) });
    }

    const actions: DataCoordinatorAction[] = [];
    const cancellation = this.invalidateActive('config-changed');
    if (cancellation) actions.push(cancellation);

    this.queryGeneration += 1;
    this.error = null;
    this.status = 'idle';
    this.generationHasAcceptedResult = false;
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;
    this.committedCursors.clear();
    this.resourceLimit = null;
    this.sentinelBlocked = false;
    this.hasMore = this.isRemoteMode() ? false : this.hasMore;
    this.lastCommittedPage = this.config.paginationMode === 'page' && !this.isRemoteMode() && this.items.length > 0
      ? this.config.initialPage
      : undefined;
    this.nextEligiblePosition = this.initialPosition();
    this.needsInitialRemoteSearch = this.isRemoteMode();

    this.browseState = null;
    if (this.connected && this.isSearchEligible(this.query)) {
      const request = this.createSearchRequest();
      if (request) actions.push(Object.freeze({ type: 'request', request }));
    }
    return Object.freeze({ status: 'accepted', actions: immutableActions(actions) });
  }

  /** Request another page or explicitly retry the still-eligible position. */
  requestLoadMore(trigger: 'manual' | 'sentinel' = 'manual'): readonly DataCoordinatorAction[] {
    if (this.config.protocol !== 'acknowledged' || !this.connected || this.active) {
      return immutableActions([]);
    }
    if (trigger === 'sentinel' && this.sentinelBlocked) return immutableActions([]);
    if (!this.hasMore && !this.retryAvailable) return immutableActions([]);

    const position = this.retryAvailable && this.retryPosition
      ? this.retryPosition
      : this.nextEligiblePosition;
    if (
      this.config.paginationMode === 'cursor' &&
      position.mode === 'cursor' &&
      position.ordinal > this.config.maxCursorPages
    ) {
      this.resourceLimit = Object.freeze({
        reason: 'cursor-depth',
        maxCursorPages: this.config.maxCursorPages,
      });
      this.status = 'resource-limited';
      this.sentinelBlocked = true;
      return immutableActions([]);
    }

    if (trigger === 'manual') this.sentinelBlocked = false;
    const retryKind = this.retryAvailable ? this.retryKind : undefined;
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;

    const request = retryKind === 'search' && this.isRemoteMode()
      ? this.createSearchRequest(position)
      : this.createLoadMoreRequest(position);
    return request ? immutableActions([Object.freeze({ type: 'request', request })]) : immutableActions([]);
  }

  /** Feed observer state into the pure sentinel rearm state machine. */
  setSentinelIntersecting(intersecting: boolean): readonly DataCoordinatorAction[] {
    if (!intersecting) {
      this.sentinelIntersecting = false;
      this.sentinelBlocked = false;
      return immutableActions([]);
    }
    if (this.sentinelIntersecting) return immutableActions([]);
    this.sentinelIntersecting = true;
    return this.requestLoadMore('sentinel');
  }

  /** Invalidate pending work before returning its best-effort host cancellation action. */
  disconnect(): readonly DataCoordinatorAction[] {
    if (!this.connected) return immutableActions([]);
    const activeRequest = this.active?.request;
    const actions: DataCoordinatorAction[] = [];
    if (activeRequest) {
      if (activeRequest.kind === 'search' && !this.generationHasAcceptedResult) {
        this.needsInitialRemoteSearch = true;
      }
      const cancellation = this.invalidateActive('disconnected');
      if (cancellation) actions.push(cancellation);
      this.resourceLimit = null;
      this.status = 'cancelled';
      this.sentinelBlocked = true;
      // Encode invalidation in the generation, so late completions are stale
      // without retaining one request ID per cancellation.
      this.queryGeneration += 1;
    }
    this.sentinelIntersecting = false;
    this.connected = false;
    return immutableActions(actions);
  }

  completeDataRequest(completion: unknown): DataRequestCompletionResult {
    if (!isRecord(completion) || !this.hasValidCompletionEnvelope(completion)) return 'invalid';

    const requestId = completion.requestId as string;
    const generation = completion.queryGeneration as number;
    if (this.active?.request.requestId !== requestId) {
      return this.classifyInactiveRequest(requestId, generation);
    }
    if (generation !== this.active.request.queryGeneration || this.active.phase !== 'loading') return 'invalid';

    const validation = this.validateCompletionPayload(completion, this.active.request);
    if (!validation.valid) {
      if (validation.resourceLimit === 'cursor-token-size') {
        const cursor = completion.nextCursor as PageCursor;
        const actualCursorTokenBytes = cursorTokenByteLength(cursor);
        this.resourceLimit = Object.freeze({
          reason: 'cursor-token-size',
          maxCursorTokenBytes: this.config.maxCursorTokenBytes,
          actualCursorTokenBytes,
          requestId,
        });
        return 'resource-limit';
      }
      return 'invalid';
    }

    const request = this.active.request;
    const status = completion.status as DataRequestCompletion['status'];
    const nextData = status === 'succeeded' || status === 'exhausted'
      ? asFrozenItems(completion.items as readonly unknown[])
      : this.items;
    let nextPosition = this.nextEligiblePosition;
    let nextLastCommittedPage = this.lastCommittedPage;
    let nextHasMore = this.hasMore;
    let nextRetryAvailable = false;
    let nextRetryPosition: PagePosition | undefined;
    let nextRetryKind: DataRequest['kind'] | undefined;
    let nextError: DataRequestError | null = null;
    let nextSentinelBlocked = false;
    let cursorToCommit: PageCursor | undefined;
    let nextResourceLimit: DataCoordinatorResourceLimit | null = null;

    if (status === 'succeeded') {
      const advances = this.advanceFrom(request, completion as Record<string, unknown>);
      nextPosition = advances.position;
      nextLastCommittedPage = advances.lastCommittedPage;
      cursorToCommit = advances.cursorToCommit;
      nextHasMore = true;
    } else if (status === 'exhausted') {
      nextLastCommittedPage = request.position.mode === 'page'
        ? request.position.page
        : this.lastCommittedPage;
      nextHasMore = false;
    } else if (status === 'empty') {
      nextHasMore = true;
      nextSentinelBlocked = true;
      if (completion.advance === 'next') {
        const advances = this.advanceFrom(request, completion as Record<string, unknown>);
        nextPosition = advances.position;
        nextLastCommittedPage = advances.lastCommittedPage;
        cursorToCommit = advances.cursorToCommit;
      } else {
        nextRetryAvailable = true;
        nextRetryPosition = request.position;
        nextRetryKind = request.kind;
      }
    } else if (status === 'failed') {
      nextRetryAvailable = true;
      nextRetryPosition = request.position;
      nextRetryKind = request.kind;
      nextError = Object.freeze({ ...(completion.error as DataRequestError) });
      nextSentinelBlocked = true;
    } else if (status === 'cancelled') {
      nextRetryAvailable = true;
      nextRetryPosition = request.position;
      nextRetryKind = request.kind;
      nextSentinelBlocked = true;
    }

    if (
      this.config.paginationMode === 'cursor' &&
      nextHasMore &&
      nextPosition.mode === 'cursor' &&
      nextPosition.ordinal > this.config.maxCursorPages
    ) {
      nextResourceLimit = Object.freeze({
        reason: 'cursor-depth',
        maxCursorPages: this.config.maxCursorPages,
        requestId,
      });
      nextSentinelBlocked = true;
    }

    // Commit only after identity, generation, status, and every field validate.
    this.items = nextData;
    this.nextEligiblePosition = nextPosition;
    this.lastCommittedPage = nextLastCommittedPage;
    this.hasMore = nextHasMore;
    this.retryAvailable = nextRetryAvailable;
    this.retryPosition = nextRetryPosition;
    this.retryKind = nextRetryKind;
    this.error = nextError;
    this.resourceLimit = nextResourceLimit;
    this.sentinelBlocked = nextSentinelBlocked;
    if (cursorToCommit !== undefined) this.committedCursors.add(cursorToCommit);
    if (status === 'succeeded' || status === 'exhausted') this.generationHasAcceptedResult = true;
    this.active = null;
    this.status = nextResourceLimit ? 'resource-limited' : status;
    return 'accepted';
  }

  /**
   * Replace the *presentation* of the currently accepted dataset (and the
   * retained unfiltered browse snapshot, when present) without changing item
   * membership, order, identity, pagination position, `hasMore`, the query
   * generation, pending-request state or any selection. The coordinator is the
   * sole authority over accepted items, so a presentation refresh (e.g. a
   * locale switch) must flow through here — never a bare registry rebuild.
   *
   * Identity safety does NOT rely on equal array length. Both the accepted
   * items and the retained browse snapshot are re-mapped through `remap` with
   * their *own* identities, and every individually re-mapped record is staged
   * against its canonical identity via `identify` before commitment:
   *
   *  - `remap(item, index)` returns a replacement item for that record, or
   *    `undefined` to leave the record unchanged.
   *  - `identify(item)` derives the canonical identity of a record; it MUST be
   *    total (throw on an unidentifiable record) so ambiguous identities are
   *    rejected rather than silently coalesced.
   *
   * The refresh is rejected (returns `{ committed: false }`, no mutation) if
   * any record's identity changes, if duplicate identities appear, or if
   * `identify`/`remap` throw. Because the browse snapshot is re-mapped from its
   * own records, a filtered snapshot's staged values can never be substituted
   * into another snapshot on the basis of equal length.
   *
   * A successful refresh also invalidates any *in-flight* request that was
   * issued under the previous presentation: the query generation is advanced
   * and the established cancellation envelope is returned so the caller emits
   * it. A completion for that prior request — even one carrying labels in the
   * old locale — is therefore `stale` and never overwrites the refreshed set.
   * Pagination continuity (last committed page, next eligible position, and
   * legitimate exhaustion) is preserved: the generation epoch advances but the
   * committed items, position and `hasMore` do not.
   */
  refreshAcceptedItems(
    remap: (item: unknown, index: number) => unknown,
    identify: (item: unknown) => SelectIdentity,
  ): { committed: boolean; actions: readonly DataCoordinatorAction[] } {
    if (typeof remap !== 'function' || typeof identify !== 'function') {
      return { committed: false, actions: immutableActions([]) };
    }

    const stageItems = (
      source: readonly unknown[],
    ): { ok: true; items: readonly unknown[] } | { ok: false } => {
      const staged: unknown[] = [];
      const seen = new Set<SelectIdentity>();
      for (let index = 0; index < source.length; index += 1) {
        const current = source[index];
        let identity: SelectIdentity;
        try {
          identity = identify(current);
        } catch {
          return { ok: false };
        }
        if (identity === undefined || identity === null) return { ok: false };
        if (seen.has(identity)) return { ok: false };
        seen.add(identity);

        let replacement: unknown;
        try {
          replacement = remap(current, index);
        } catch {
          return { ok: false };
        }
        const next = replacement === undefined ? current : replacement;
        let nextIdentity: SelectIdentity;
        try {
          nextIdentity = identify(next);
        } catch {
          return { ok: false };
        }
        // Identity must be preserved exactly: a presentation refresh may relabel
        // a record but must never change which identity occupies this slot.
        if (nextIdentity !== identity) return { ok: false };
        staged.push(next);
      }
      return { ok: true, items: asFrozenItems(staged) };
    };

    const accepted = stageItems(this.items);
    if (!accepted.ok) return { committed: false, actions: immutableActions([]) };

    // Re-map the browse snapshot's OWN identities (no cross-snapshot reuse),
    // validating it independently before any authoritative mutation.
    let nextBrowse: CoordinatorDataState | null = this.browseState;
    if (this.browseState) {
      const browse = stageItems(this.browseState.items);
      if (!browse.ok) return { committed: false, actions: immutableActions([]) };
      nextBrowse = { ...this.browseState, items: browse.items };
    }

    // Invalidate any request issued under the *old* presentation epoch. The
    // generation advances so its (possibly old-locale) completion is `stale`;
    // the committed items, last page, next eligible position and `hasMore` are
    // preserved, so pagination continuity and legitimate exhaustion survive.
    const actions: DataCoordinatorAction[] = [];
    const cancellation = this.invalidateActive('query-changed');
    if (cancellation) {
      actions.push(cancellation);
      this.queryGeneration += 1;
    }

    this.items = accepted.items;
    if (nextBrowse) {
      // The browse snapshot shares the refreshed epoch; drop any stale
      // retry/error/status carried from the invalidated request so a later
      // restore does not resurrect pre-refresh continuation state.
      nextBrowse = {
        ...nextBrowse,
        retryAvailable: false,
        retryPosition: undefined,
        retryKind: undefined,
        error: null,
      };
    }
    if (nextBrowse) this.browseState = nextBrowse;
    if (cancellation) {
      this.retryAvailable = false;
      this.retryPosition = undefined;
      this.retryKind = undefined;
      this.error = null;
      this.status = this.hasMore ? 'idle' : 'exhausted';
    }
    return { committed: true, actions: immutableActions(actions) };
  }

  /**
   * Atomically replace the accepted dataset and the pagination/continuation
   * metadata derived from it. This is a *dataset replacement* (a fresh query
   * epoch), not a presentation refresh: `queryGeneration` advances so every
   * in-flight request and scheduled projection for the prior epoch is stale,
   * and retry/error/limit state is cleared. Selection, query text and the
   * browse snapshot are untouched — the component decides selection retention.
   *
   * Approved runtime contract (enforced here, not only in the type surface):
   *  - `items`, `initialPage` and `hasMore` are ALL required. `initialPage` is
   *    never inferred from array length or from config.
   *  - The dataset is only supported for acknowledged local-page mode. Remote,
   *    hybrid and cursor setups are rejected before any mutation.
   *  - The supplied identities (via `identify`) must be non-empty and unique;
   *    a malformed or duplicate identity rejects the whole replacement.
   *  - `initialPage` must be a positive safe integer that leaves room for the
   *    next eligible page (supported page bounds), otherwise it is rejected.
   *
   * On success the returned `actions` contain the host cancellation envelope
   * for any invalidated in-flight request so callers emit the established
   * cancellation notification. On failure nothing is mutated and `actions` is
   * empty.
   */
  replaceAcceptedDataSet(
    replacement: {
      items: readonly unknown[];
      initialPage?: number;
      hasMore: boolean;
    },
    identify?: (item: unknown) => SelectIdentity,
  ): { ok: true; actions: readonly DataCoordinatorAction[] } | { ok: false; errors: readonly string[] } {
    const errors: string[] = [];
    if (!replacement || typeof replacement !== 'object' || !Array.isArray(replacement.items)) {
      errors.push('items must be an array');
    }
    if (typeof replacement?.hasMore !== 'boolean') errors.push('hasMore must be a boolean');
    // initialPage is required: never defaulted/inferred.
    if (!isPositiveSafeInteger(replacement?.initialPage)) {
      errors.push('initialPage must be a positive safe integer');
    }
    // Unsupported modes are rejected before any mutation.
    if (this.config.protocol !== 'acknowledged') {
      errors.push('replaceDataSet requires the acknowledged protocol');
    }
    if (this.isRemoteMode()) {
      errors.push('replaceDataSet does not support remote or hybrid search modes');
    }
    if (this.config.paginationMode !== 'page') {
      errors.push('replaceDataSet does not support cursor pagination');
    }
    // Supported page bounds: initialPage must leave room for the next page.
    if (
      isPositiveSafeInteger(replacement?.initialPage) &&
      replacement.initialPage >= Number.MAX_SAFE_INTEGER
    ) {
      errors.push('initialPage must leave room for the next acknowledged page number');
    }
    if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };

    // Validate identities (duplicates/malformed rejected) before commitment.
    if (typeof identify === 'function') {
      const seen = new Set<SelectIdentity>();
      for (const item of replacement.items) {
        let identity: SelectIdentity;
        try {
          identity = identify(item);
        } catch {
          errors.push('every item must have a derivable identity');
          break;
        }
        if (identity === undefined || identity === null) {
          errors.push('every item must have a non-empty identity');
          break;
        }
        if (seen.has(identity)) {
          errors.push(`duplicate item identity: ${String(identity)}`);
          break;
        }
        seen.add(identity);
      }
      if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };
    }

    const page = replacement.initialPage as number;
    const items = asFrozenItems(replacement.items);

    // Invalidate any in-flight request for the prior epoch by minting the
    // established cancellation envelope (the caller emits it), then advance the
    // generation so late completions for the prior epoch are stale.
    const actions: DataCoordinatorAction[] = [];
    const cancellation = this.invalidateActive('query-changed');
    if (cancellation) actions.push(cancellation);
    this.queryGeneration += 1;

    this.items = items;
    this.hasMore = replacement.hasMore;
    this.status = replacement.hasMore ? 'idle' : 'exhausted';
    this.lastCommittedPage = items.length > 0 ? page : undefined;
    this.nextEligiblePosition = Object.freeze({
      mode: 'page' as const,
      page: items.length > 0 ? page + 1 : page,
    });
    this.committedCursors.clear();
    this.generationHasAcceptedResult = items.length > 0;
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;
    this.error = null;
    this.resourceLimit = null;
    this.sentinelBlocked = false;
    // A wholesale replacement starts a fresh query epoch with no browse history.
    this.browseState = null;
    return { ok: true, actions: immutableActions(actions) };
  }

  private isRemoteMode(): boolean {
    return this.config.searchMode === 'remote' || this.config.searchMode === 'hybrid';
  }

  private isSearchEligible(query: string, config: ResolvedDataCoordinatorConfig = this.config): boolean {
    if (
      config.protocol !== 'acknowledged' ||
      (config.searchMode !== 'remote' && config.searchMode !== 'hybrid')
    ) return true;
    return Array.from(query.trim()).length >= config.minSearchCharacters;
  }

  private captureDataState(): CoordinatorDataState {
    return {
      items: this.items,
      hasMore: this.hasMore,
      status: this.status,
      lastCommittedPage: this.lastCommittedPage,
      nextEligiblePosition: this.nextEligiblePosition,
      committedCursors: new Set(this.committedCursors),
      generationHasAcceptedResult: this.generationHasAcceptedResult,
      needsInitialRemoteSearch: this.needsInitialRemoteSearch,
      retryAvailable: this.retryAvailable,
      retryPosition: this.retryPosition,
      retryKind: this.retryKind,
      error: this.error,
      resourceLimit: this.resourceLimit,
      sentinelBlocked: this.sentinelBlocked,
    };
  }

  private restoreBrowseState(): void {
    if (this.browseState) {
      const state = this.browseState;
      this.items = state.items;
      this.hasMore = state.hasMore;
      this.status = state.status;
      this.lastCommittedPage = state.lastCommittedPage;
      this.nextEligiblePosition = state.nextEligiblePosition;
      this.committedCursors = new Set(state.committedCursors);
      this.generationHasAcceptedResult = state.generationHasAcceptedResult;
      this.needsInitialRemoteSearch = state.needsInitialRemoteSearch;
      this.retryAvailable = state.retryAvailable;
      this.retryPosition = state.retryPosition;
      this.retryKind = state.retryKind;
      this.error = state.error;
      this.resourceLimit = state.resourceLimit;
      this.sentinelBlocked = state.sentinelBlocked;
      this.browseState = null;
      return;
    }
    this.items = asFrozenItems([]);
    this.hasMore = false;
    this.status = 'idle';
    this.lastCommittedPage = undefined;
    this.nextEligiblePosition = this.browseInitialPosition();
    this.committedCursors.clear();
    this.generationHasAcceptedResult = false;
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;
    this.error = null;
    this.resourceLimit = null;
    this.sentinelBlocked = false;
  }

  private resetQueryMetadata(): void {
    this.error = null;
    this.status = 'idle';
    this.generationHasAcceptedResult = false;
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;
    this.committedCursors.clear();
    this.resourceLimit = null;
    this.sentinelBlocked = false;
  }

  private initialPosition(): PagePosition {
    if (this.config.paginationMode === 'cursor') {
      return Object.freeze({ mode: 'cursor' as const, ordinal: 1 });
    }
    const page = this.isRemoteMode() && this.isSearchEligible(this.query)
      ? this.config.firstPage
      : this.items.length > 0 ? this.config.initialPage + 1 : this.config.initialPage;
    return Object.freeze({ mode: 'page' as const, page });
  }

  private browseInitialPosition(): PagePosition {
    if (this.config.paginationMode === 'cursor') {
      return Object.freeze({ mode: 'cursor' as const, ordinal: 1 });
    }
    return Object.freeze({
      mode: 'page' as const,
      page: this.items.length > 0 ? this.config.initialPage + 1 : this.config.initialPage,
    });
  }

  private resetPaginationForRemoteQuery(clearItems: boolean): void {
    this.hasMore = false;
    this.lastCommittedPage = undefined;
    this.nextEligiblePosition = this.initialPosition();
    this.committedCursors.clear();
    this.retryAvailable = false;
    this.retryPosition = undefined;
    this.retryKind = undefined;
    this.resourceLimit = null;
    this.sentinelBlocked = false;
    this.error = null;
    if (clearItems) this.items = asFrozenItems([]);
  }

  /** Re-evaluate the local cursor cap without resetting accepted history. */
  private refreshCursorDepthLimit(): void {
    if (this.config.protocol !== 'acknowledged' || this.config.paginationMode !== 'cursor') return;
    const position = this.retryAvailable && this.retryPosition
      ? this.retryPosition
      : this.nextEligiblePosition;
    const overLimit = (this.hasMore || this.retryAvailable) &&
      position.mode === 'cursor' && position.ordinal > this.config.maxCursorPages;

    if (overLimit) {
      this.resourceLimit = Object.freeze({
        reason: 'cursor-depth',
        maxCursorPages: this.config.maxCursorPages,
      });
      if (!this.active) this.status = 'resource-limited';
      this.sentinelBlocked = true;
      return;
    }

    if (this.resourceLimit?.reason === 'cursor-depth') {
      this.resourceLimit = null;
      if (!this.active && this.status === 'resource-limited') this.status = 'idle';
    }
  }

  private createSearchRequest(position = this.nextEligiblePosition): DataRequest | null {
    if (
      !this.connected
      || !this.isRemoteMode()
      || this.config.protocol !== 'acknowledged'
      || !this.isSearchEligible(this.query)
    ) return null;
    const request = this.createRequest({ kind: 'search', mode: this.config.searchMode as 'remote' | 'hybrid' }, position);
    if (request) {
      this.needsInitialRemoteSearch = false;
      this.status = 'requested';
    }
    return request;
  }

  private createLoadMoreRequest(position: PagePosition): DataRequest | null {
    if (!this.connected || this.config.protocol !== 'acknowledged') return null;
    const request = this.createRequest({ kind: 'loadMore' }, position);
    if (request) this.status = 'requested';
    return request;
  }

  private createRequest(
    kind: { kind: 'search'; mode: 'remote' | 'hybrid' } | { kind: 'loadMore' },
    position: PagePosition,
  ): DataRequest | null {
    const fetchLimit = this.config.fetchLimit;
    if (fetchLimit === undefined || this.active) return null;
    this.requestSequence += 1;
    const check = requestIdCheck(
      this.requestIdSecret,
      this.instanceId,
      this.queryGeneration,
      this.requestSequence,
    );
    const requestQuery = kind.kind === 'loadMore'
      && this.isRemoteMode()
      && !this.isSearchEligible(this.query)
      ? ''
      : this.query;
    const requestId = `data-${this.instanceId}-generation-${this.queryGeneration}-request-${this.requestSequence}-${check}`;
    const base: DataRequestBase = Object.freeze({
      requestId,
      queryGeneration: this.queryGeneration,
      query: requestQuery,
      normalizedQuery: requestQuery.trim(),
      fetchLimit,
      position: frozenPosition(position),
    });
    const request: DataRequest = kind.kind === 'search'
      ? Object.freeze({ ...base, kind: 'search' as const, mode: kind.mode })
      : Object.freeze({ ...base, kind: 'loadMore' as const });
    this.active = { request, phase: 'requested' };
    this.status = 'requested';
    this.error = null;
    return request;
  }

  private invalidateActive(reason: DataRequestCancelNotification['reason']): DataCoordinatorAction | null {
    if (!this.active) return null;
    const { request } = this.active;
    this.active = null;
    this.status = 'cancelled';
    const notification = Object.freeze({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      reason,
    });
    return Object.freeze({ type: 'cancel', notification });
  }

  private classifyInactiveRequest(
    requestId: DataRequestId,
    completionGeneration: QueryGeneration,
  ): DataRequestCompletionResult {
    const parsed = parseRequestId(requestId);
    if (
      !parsed ||
      parsed.instanceId !== this.instanceId ||
      parsed.check !== requestIdCheck(
        this.requestIdSecret,
        parsed.instanceId,
        parsed.queryGeneration,
        parsed.sequence,
      ) ||
      parsed.sequence > this.requestSequence
    ) return 'unknown-request';
    if (parsed.queryGeneration !== completionGeneration) return 'invalid';
    return parsed.queryGeneration < this.queryGeneration ? 'stale' : 'unknown-request';
  }

  private hasValidCompletionEnvelope(completion: Record<string, unknown>): boolean {
    return (
      typeof completion.requestId === 'string' &&
      completion.requestId.length > 0 &&
      isNonNegativeSafeInteger(completion.queryGeneration) &&
      typeof completion.status === 'string' &&
      ['succeeded', 'empty', 'exhausted', 'failed', 'cancelled'].includes(completion.status)
    );
  }

  private validateCompletionPayload(
    completion: Record<string, unknown>,
    request: DataRequest,
  ): { valid: true } | { valid: false; resourceLimit?: 'cursor-token-size' } {
    const common = ['requestId', 'queryGeneration', 'status'];
    switch (completion.status) {
      case 'succeeded': {
        const allowed = [...common, 'items', 'hasMore'];
        if (request.position.mode === 'cursor') allowed.push('nextCursor');
        if (!exactKeys(completion, allowed) || !Array.isArray(completion.items) || completion.hasMore !== true) {
          return { valid: false };
        }
        if (request.position.mode === 'cursor') {
          if (request.position.ordinal >= Number.MAX_SAFE_INTEGER || !isCursor(completion.nextCursor)) {
            return { valid: false };
          }
          if (cursorTokenByteLength(completion.nextCursor) > this.config.maxCursorTokenBytes) {
            return { valid: false, resourceLimit: 'cursor-token-size' };
          }
          if (this.hasCommittedCursor(completion.nextCursor)) return { valid: false };
        } else if ('nextCursor' in completion) {
          return { valid: false };
        } else if (request.position.page >= Number.MAX_SAFE_INTEGER) {
          return { valid: false };
        }
        return { valid: true };
      }
      case 'empty': {
        const allowed = [...common, 'hasMore', 'advance'];
        if (request.position.mode === 'cursor' && completion.advance === 'next') allowed.push('nextCursor');
        if (!exactKeys(completion, allowed) || completion.hasMore !== true) return { valid: false };
        if (completion.advance !== 'next' && completion.advance !== 'retry') return { valid: false };
        if (request.position.mode === 'cursor') {
          if (completion.advance === 'next') {
            if (request.position.ordinal >= Number.MAX_SAFE_INTEGER || !isCursor(completion.nextCursor)) {
              return { valid: false };
            }
            if (cursorTokenByteLength(completion.nextCursor) > this.config.maxCursorTokenBytes) {
              return { valid: false, resourceLimit: 'cursor-token-size' };
            }
            if (this.hasCommittedCursor(completion.nextCursor)) return { valid: false };
          } else if ('nextCursor' in completion) {
            return { valid: false };
          }
        } else if ('nextCursor' in completion) {
          return { valid: false };
        } else if (completion.advance === 'next' && request.position.page >= Number.MAX_SAFE_INTEGER) {
          return { valid: false };
        }
        return { valid: true };
      }
      case 'exhausted': {
        if (
          !exactKeys(completion, [...common, 'items', 'hasMore']) ||
          !Array.isArray(completion.items) ||
          completion.hasMore !== false
        ) {
          return { valid: false };
        }
        return { valid: true };
      }
      case 'failed': {
        if (!exactKeys(completion, [...common, 'error']) || !isRecord(completion.error)) return { valid: false };
        const error = completion.error;
        if (
          !exactKeys(error, ['message', 'code', 'retryable']) ||
          typeof error.message !== 'string' ||
          error.message.trim().length === 0 ||
          (error.code !== undefined && typeof error.code !== 'string') ||
          (error.retryable !== undefined && typeof error.retryable !== 'boolean')
        ) {
          return { valid: false };
        }
        return { valid: true };
      }
      case 'cancelled': {
        const hasReason = 'reason' in completion;
        return (
          exactKeys(completion, hasReason ? [...common, 'reason'] : common) &&
          (!hasReason || completion.reason === undefined || completion.reason === 'host-cancelled')
        )
          ? { valid: true }
          : { valid: false };
      }
      default:
        return { valid: false };
    }
  }

  private hasCommittedCursor(cursor: PageCursor): boolean {
    return this.committedCursors.has(cursor) || (
      this.nextEligiblePosition.mode === 'cursor' && this.nextEligiblePosition.cursor === cursor
    );
  }

  private advanceFrom(
    request: DataRequest,
    completion: Record<string, unknown>,
  ): { position: PagePosition; lastCommittedPage: number | undefined; cursorToCommit?: PageCursor } {
    if (request.position.mode === 'page') {
      const page = request.position.page;
      return {
        position: Object.freeze({ mode: 'page' as const, page: page + 1 }),
        lastCommittedPage: page,
      };
    }
    const nextCursor = completion.nextCursor as PageCursor | undefined;
    return {
      position: Object.freeze({
        mode: 'cursor' as const,
        cursor: nextCursor,
        ordinal: request.position.ordinal + 1,
      }),
      lastCommittedPage: this.lastCommittedPage,
      cursorToCommit: nextCursor,
    };
  }
}
