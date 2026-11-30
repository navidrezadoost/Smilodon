import type { SelectKey } from '../../engine/contracts.js';
import type { ItemRecord, ItemRegistry } from '../../engine/item-registry.js';

/**
 * W1-R3A — Selection compatibility projection.
 *
 * Pure, DOM-free derivation of the legacy compatibility representation
 * (selected indices / items, active index) from the authoritative engine
 * identity (`selectedKeys` / `activeKey`) plus the current item registry and
 * the retained selected-record cache.
 *
 * This module is NOT a selection authority. It never decides whether an item
 * is selectable and never dispatches engine events. Every value it produces is
 * a deterministic function of its explicit inputs. The owning component
 * remains responsible for engine dispatch, effects, DOM/ARIA writes and
 * assigning the returned projections onto `SelectState`.
 */

export type SelectionRecord = ItemRecord<unknown, SelectKey>;

export interface SelectionProjection {
  /** Legacy compatibility: current registry indices of the resolved selected records. */
  selectedIndices: Set<number>;
  /** Legacy compatibility: registry index -> resolved selected item. */
  selectedItems: Map<number, unknown>;
}

export interface ActiveProjection {
  /** Legacy compatibility: current registry index of the engine active key, or -1. */
  activeIndex: number;
}

export interface LegacySelectedEntry {
  key: SelectKey;
  index: number;
  item: unknown;
}

/**
 * Narrow registry view required by projection. Mirrors the subset of
 * `ItemRegistry` the projections read, so callers can pass either the real
 * registry or a registry-shaped staged value.
 */
export interface RegistryView {
  readonly keyToRecord: ReadonlyMap<SelectKey, SelectionRecord>;
  readonly indexToKey: ReadonlyMap<number, SelectKey>;
  readonly keyToIndex: ReadonlyMap<SelectKey, number>;
}

/**
 * Sole owner of the detached selected-record cache.
 *
 * Engine `selectedKeys` is the identity authority; the registry resolves the
 * *currently loaded* record for a key. When a selected key is temporarily
 * absent from the loaded dataset, this cache retains the last known record so
 * that `getSelectedItems()` / `getSelectedValues()` keep resolving. The cache
 * is instance-scoped (never global) and is the single owner of retained
 * selection records.
 */
export class SelectedRecordCache {
  private readonly _records = new Map<SelectKey, SelectionRecord>();

  /** Resolve the best available record: current registry wins, then retained cache. */
  resolve(key: SelectKey, registry: RegistryView): SelectionRecord | undefined {
    return registry.keyToRecord.get(key) ?? this._records.get(key);
  }

  /** Retain a record for a key (used when a selected record must survive detachment). */
  retain(key: SelectKey, record: SelectionRecord): void {
    this._records.set(key, record);
  }

  /** Forget any retained record for a key (e.g. when the identity is deselected). */
  forget(key: SelectKey): void {
    this._records.delete(key);
  }

  has(key: SelectKey): boolean {
    return this._records.has(key);
  }

  get size(): number {
    return this._records.size;
  }

  keys(): IterableIterator<SelectKey> {
    return this._records.keys();
  }

  /**
   * Reconcile the retained cache against the authoritative selected-key set:
   * drop entries no longer selected, refresh entries whose key is now present
   * in the registry. This is the only pruning path — it never clears a key
   * that is still selected (preserving detached-selection persistence).
   */
  reconcile(selectedKeys: ReadonlySet<SelectKey>, registry: RegistryView): void {
    for (const key of [...this._records.keys()]) {
      if (!selectedKeys.has(key)) this._records.delete(key);
    }
    for (const key of selectedKeys) {
      const record = registry.keyToRecord.get(key);
      if (record) this._records.set(key, record);
    }
  }

  /**
   * Fused reconcile + projection: prunes the retained cache to the selected set,
   * refreshes retained records for keys currently in the registry, and builds the
   * legacy indices/items — all in a single pass over `selectedKeys`.
   *
   * Semantically identical to `reconcile()` followed by `projectSelection()`, but
   * iterates the (potentially large) selected-key set once instead of twice,
   * keeping per-sync cost proportional to a single pass (parity with the
   * pre-extraction single-loop projection). Indices/items are built from the
   * current registry only (detached keys remain retained in the cache but are
   * excluded from the legacy projection, exactly as `projectSelection` does).
   */
  reconcileAndProject(
    selectedKeys: ReadonlySet<SelectKey>,
    registry: RegistryView,
  ): SelectionProjection {
    for (const key of [...this._records.keys()]) {
      if (!selectedKeys.has(key)) this._records.delete(key);
    }
    const selectedIndices = new Set<number>();
    const selectedItems = new Map<number, unknown>();
    for (const key of selectedKeys) {
      const record = registry.keyToRecord.get(key);
      if (!record) continue;
      this._records.set(key, record);
      selectedIndices.add(record.index);
      selectedItems.set(record.index, record.item);
    }
    return { selectedIndices, selectedItems };
  }
}

/**
 * Resolve selected records in engine iteration order.
 * Registry record wins over the retained cache; keys with no resolvable record
 * are skipped (they contribute neither index nor item to legacy projections).
 */
export function resolveSelectedEntries(
  selectedKeys: ReadonlySet<SelectKey>,
  registry: RegistryView,
  cache: SelectedRecordCache,
): LegacySelectedEntry[] {
  const entries: LegacySelectedEntry[] = [];
  for (const key of selectedKeys) {
    const record = cache.resolve(key, registry);
    if (record) entries.push({ key, index: record.index, item: record.item });
  }
  return entries;
}

/**
 * Derive the legacy selection projection (indices + items) from engine keys,
 * the current registry and the retained cache. Entries whose key is absent
 * from the current registry are excluded from indices/items (they remain in
 * the cache for value/item resolution via {@link resolveSelectedEntries}).
 */
export function projectSelection(
  selectedKeys: ReadonlySet<SelectKey>,
  registry: RegistryView,
  cache: SelectedRecordCache,
): SelectionProjection {
  const selectedIndices = new Set<number>();
  const selectedItems = new Map<number, unknown>();
  for (const key of selectedKeys) {
    const record = registry.keyToRecord.get(key);
    if (!record) continue;
    selectedIndices.add(record.index);
    selectedItems.set(record.index, record.item);
  }
  return { selectedIndices, selectedItems };
}

/**
 * Derive the legacy active projection from the engine active key and the
 * current registry. Independent of selection state.
 */
export function projectActive(
  activeKey: SelectKey | null,
  registry: RegistryView,
): ActiveProjection {
  const activeIndex = activeKey === null
    ? -1
    : registry.keyToIndex.get(activeKey) ?? -1;
  return { activeIndex };
}

/** Reconstruct the selected-key set implied by the legacy selected-indices snapshot. */
export function projectedSelectedKeysSnapshot(
  selectedIndices: ReadonlySet<number>,
  registry: RegistryView,
): Set<SelectKey> {
  return new Set(
    [...selectedIndices]
      .map((index) => registry.indexToKey.get(index))
      .filter((key): key is SelectKey => key !== undefined),
  );
}

/** Reconstruct the active key implied by the legacy active-index snapshot. */
export function projectedActiveKeySnapshot(
  activeIndex: number,
  registry: RegistryView,
): SelectKey | null {
  return activeIndex < 0
    ? null
    : registry.indexToKey.get(activeIndex) ?? null;
}

/**
 * Development-time assertion: the legacy selection projection must be
 * consistent with the engine selected keys for every currently-registered
 * selected key, and must not contain keys absent from the engine. Throws a
 * descriptive error on divergence (parity with the pre-extraction assertion).
 */
export function assertSelectionProjection(
  projection: SelectionProjection,
  engineSelectedKeys: ReadonlySet<SelectKey>,
  registry: RegistryView,
  context: string,
): void {
  const legacyKeys = projectedSelectedKeysSnapshot(projection.selectedIndices, registry);
  if (
    projection.selectedItems.size !== projection.selectedIndices.size
    || [...projection.selectedIndices].some((index) => !projection.selectedItems.has(index))
    || [...engineSelectedKeys].some((key) => registry.keyToRecord.has(key) && !legacyKeys.has(key))
    || [...legacyKeys].some((key) => !engineSelectedKeys.has(key))
  ) {
    throw new Error(
      `[Smilodon Phase2] Selection projection failed in ${context}: compatibility=${JSON.stringify([...legacyKeys])}, engine=${JSON.stringify([...engineSelectedKeys])}`,
    );
  }
}

/**
 * Development-time assertion: the legacy active projection must match the
 * engine active key exactly. Throws a descriptive error on divergence.
 */
export function assertActiveProjection(
  projection: ActiveProjection,
  engineActiveKey: SelectKey | null,
  registry: RegistryView,
  context: string,
): void {
  const legacyKey = projectedActiveKeySnapshot(projection.activeIndex, registry);
  if (legacyKey !== engineActiveKey && !Object.is(legacyKey, engineActiveKey)) {
    throw new Error(
      `[Smilodon Phase2] Active projection failed in ${context}: compatibility=${String(legacyKey)}, engine=${String(engineActiveKey)}`,
    );
  }
}

/**
 * Build a retained record for a selected entry that has no current registry
 * record. Mirrors the pre-extraction synthetic-record construction used when a
 * selection must be retained for an item that is not (yet) registered.
 */
export function buildRetainedRecord(
  entry: LegacySelectedEntry,
  label: string,
  value: unknown,
): SelectionRecord {
  return {
    key: entry.key,
    item: entry.item,
    index: entry.index,
    label,
    value,
    disabled: Boolean((entry.item as { disabled?: boolean } | null)?.disabled),
    groupKey: (entry.item as { group?: unknown } | null)?.group == null
      ? null
      : String((entry.item as { group?: unknown }).group),
  };
}

/** Structural alias so callers can pass a full ItemRegistry where a RegistryView is expected. */
export type RegistryLike = Pick<ItemRegistry<unknown, SelectKey>, 'keyToRecord' | 'indexToKey' | 'keyToIndex'>;
