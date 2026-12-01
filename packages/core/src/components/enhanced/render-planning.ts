/**
 * W1-R5A — Deterministic render planning.
 *
 * Pure derivation of the render plan that EnhancedSelect presents to the DOM
 * realization and virtualization layers. This module owns ONLY the projection
 * math:
 *
 *   - source-ordering (filtered/grouped source keys),
 *   - selected-first visual projection,
 *   - display-index vs source-index mapping,
 *   - intended-render-key calculation,
 *   - virtual-window projection.
 *
 * It does NOT:
 *   - own authoritative selection/active state (the selection engine does),
 *   - duplicate the item registry (callers pass the registry's maps),
 *   - introduce a second visual-ordering authority (it consumes the caller's
 *     already-decided `projectSelectedFirst` flag),
 *   - mutate any input or dispatch engine actions.
 *
 * Every function here is a pure function of its explicit inputs: given the same
 * inputs it returns an equal, freshly-constructed plan and leaves the inputs
 * (and selected/active identity) untouched.
 */
import type { SelectKey } from '../../engine/contracts.js';
import type { GroupedItem } from '../../types.js';
import { computeWindowKeys } from '../../engine/virtualization.js';
import {
  projectSelectedOptionGroups,
  projectSelectedOptionKeys,
} from '../../utils/selected-options-projection.js';

export type RenderPlanMode = 'legacy-full' | 'virtual-window';

/** Grouped presentation entry: structural header plus its ordered option keys. */
export interface RenderPlanGroup<G = GroupedItem> {
  group: G;
  groupIndex: number;
  orderedKeys: readonly SelectKey[];
}

/** The deterministic render plan consumed by DOM realization + virtualization. */
export interface RenderPlan<G = GroupedItem> {
  mode: RenderPlanMode;
  /** Source indices in displayed order; values remain source identities. */
  filteredIndices: number[];
  /** Stable keys in the order presented to rendering and virtualization. */
  filteredKeys: SelectKey[];
  intendedRenderKeys: SelectKey[];
  /** Position in filteredKeys, independent from the registry source index. */
  displayIndexByKey: ReadonlyMap<SelectKey, number>;
  /** Original registry index for each stable key. */
  sourceIndexByKey: ReadonlyMap<SelectKey, number>;
  /** @deprecated Internal compatibility alias for displayIndexByKey. */
  filteredIndexByKey: ReadonlyMap<SelectKey, number>;
  /** Group headers stay structural; each entry carries its own ordered option keys. */
  groupedPresentation: Array<RenderPlanGroup<G>>;
}

/** Registry lookups the planner needs; kept narrow and read-only. */
export interface RenderPlanLookups {
  readonly indexToKey: ReadonlyMap<number, SelectKey>;
  readonly keyToIndex: ReadonlyMap<SelectKey, number>;
}

export interface BuildLegacyRenderPlanInput extends RenderPlanLookups {
  /** Positions (source indices) selected by the current filter, in source order. */
  filteredIndices: readonly number[];
  /** Grouped presentation; when non-empty it defines the source option order. */
  groupedPresentation?: Array<RenderPlanGroup>;
  /** Keys that should be projected to the front for this render/open session. */
  selectedKeys: ReadonlySet<SelectKey>;
  /** Caller-decided: apply selected-first projection to the flat list. */
  projectSelectedFirst: boolean;
}

/**
 * Build a legacy (full) render plan.
 *
 * Purity: inputs are never mutated; a new plan object with fresh arrays/maps is
 * returned. Selected/active identity is not consulted or modified beyond the
 * caller-supplied `selectedKeys` set used purely for visual projection.
 */
export function buildLegacyRenderPlan(input: BuildLegacyRenderPlanInput): RenderPlan {
  const { indexToKey, keyToIndex, filteredIndices, projectSelectedFirst } = input;
  const groupedPresentation = input.groupedPresentation ?? [];

  const sourceOrderedKeys: SelectKey[] = groupedPresentation.length > 0
    ? groupedPresentation.flatMap((group) => group.orderedKeys)
    : filteredIndices
      .map((index) => indexToKey.get(index))
      .filter((key): key is SelectKey => key !== undefined);

  const shouldProjectSelectedFirst = projectSelectedFirst && groupedPresentation.length === 0;
  const filteredKeys = shouldProjectSelectedFirst
    ? projectSelectedOptionKeys(sourceOrderedKeys, input.selectedKeys, 'selected-first')
    : sourceOrderedKeys;

  const indices = filteredKeys
    .map((key) => keyToIndex.get(key))
    .filter((index): index is number => index !== undefined);

  const displayIndexByKey = new Map<SelectKey, number>();
  const sourceIndexByKey = new Map<SelectKey, number>();
  filteredKeys.forEach((key, displayIndex) => {
    displayIndexByKey.set(key, displayIndex);
    const sourceIndex = keyToIndex.get(key);
    if (sourceIndex !== undefined) sourceIndexByKey.set(key, sourceIndex);
  });

  return {
    mode: 'legacy-full',
    filteredIndices: indices,
    filteredKeys,
    intendedRenderKeys: filteredKeys.slice(),
    displayIndexByKey,
    sourceIndexByKey,
    filteredIndexByKey: displayIndexByKey,
    groupedPresentation,
  };
}

/**
 * Project a virtual window over a previously-computed plan's filtered keys.
 *
 * Purity: `previous` is read but never mutated; the returned plan reuses the
 * previous ordering/maps (copied) and replaces `intendedRenderKeys` /
 * `filteredIndices` with the windowed slice.
 */
export function buildVirtualRenderPlan(
  previous: RenderPlan,
  startIndex: number,
  endIndex: number,
  keyToIndex: ReadonlyMap<SelectKey, number>,
): RenderPlan {
  const filteredKeys = previous.filteredKeys.slice();
  const intendedRenderKeys = computeWindowKeys(filteredKeys, startIndex, endIndex);
  const filteredIndices = intendedRenderKeys
    .map((key) => keyToIndex.get(key))
    .filter((index): index is number => index !== undefined);
  const displayIndexByKey = new Map(previous.displayIndexByKey);

  return {
    mode: 'virtual-window',
    filteredIndices,
    filteredKeys,
    intendedRenderKeys,
    displayIndexByKey,
    sourceIndexByKey: new Map(previous.sourceIndexByKey),
    filteredIndexByKey: displayIndexByKey,
    groupedPresentation: previous.groupedPresentation,
  };
}

/**
 * Build the source-order key list and grouped order used before planning.
 * Mirrors the "grouped source" construction in `_renderOptions`, extracted so it
 * is unit-testable and deterministic. Group order and membership are preserved;
 * selected-first projection is applied per group only when requested.
 */
export function buildGroupedSource(
  groupedItems: readonly GroupedItem[],
  loadedItems: readonly unknown[],
  indexToKey: ReadonlyMap<number, SelectKey>,
  selectedKeys: ReadonlySet<SelectKey>,
  projectSelectedFirst: boolean,
): Array<RenderPlanGroup> {
  const groupedSource: Array<RenderPlanGroup> = groupedItems.map((group, groupIndex) => ({
    group,
    groupIndex,
    orderedKeys: group.options
      .map((item) => loadedItems.indexOf(item))
      .filter((index) => index >= 0)
      .map((index) => indexToKey.get(index))
      .filter((key): key is SelectKey => key !== undefined),
  }));

  if (!projectSelectedFirst) return groupedSource;

  const groupedOrder = projectSelectedOptionGroups(
    groupedSource.map(({ groupIndex, orderedKeys }) => ({ groupIdentity: groupIndex, orderedKeys })),
    selectedKeys,
  );

  return groupedOrder.map(({ groupIdentity, orderedKeys }) => ({
    group: groupedItems[groupIdentity],
    groupIndex: groupIdentity,
    orderedKeys,
  }));
}
