/**
 * Framework-free, gate-enforcing reader over a published Data Hub revision.
 *
 * This is the React binding's data layer. It mirrors the reference (vanilla) binding's
 * {@link `createDataHubItemSource`} shape but stays self-contained: the React binding does
 * NOT import friends from `@smilodon/data-hub-vanilla`. All data access goes through the
 * gated `ScopedHub` (which asserts access first); this package never imports Core internals
 * and never bypasses the access gate.
 */

import type { DatasetRef, DatasetRevision, OptionKey, NormalizationPolicy, ScopedHub } from '@smilodon/data-hub';
import { normalizeString, policyFor } from '@smilodon/data-hub';

/** One item as the React adapter's `<Select>` expects it (`SelectItem` shape). */
export interface DataHubSelectItem {
  readonly value: string | number;
  readonly label: string;
  readonly disabled?: boolean;
  [key: string]: unknown;
}

/** A single results page returned by {@link DataHubItemSource}. */
export interface DataHubPage {
  readonly items: DataHubSelectItem[];
  /** Cursor to pass back as `afterKey` to fetch the next page; null when exhausted. */
  readonly nextCursor: OptionKey | null;
  /** Number of items in this page. */
  readonly count: number;
}

/**
 * Map a stored record's `(optionKey, value)` to a select item.
 *
 * Defaults to `{ value: optionKey, label: value.label ?? optionKey }`.
 */
export type ToSelectItem = (key: OptionKey, value: unknown) => DataHubSelectItem;

/** Human-readable label for a stored record value, falling back to the option key. */
export function labelFromValue(key: OptionKey, value: unknown): string {
  if (value && typeof value === 'object' && 'label' in value) {
    const label = (value as { label?: unknown }).label;
    if (typeof label === 'string') return label;
  }
  return key;
}

export const DEFAULT_TO_ITEM: ToSelectItem = (key: OptionKey, value: unknown): DataHubSelectItem => ({
  value: key,
  label: labelFromValue(key, value),
});

export interface DataHubItemSourceOptions {
  readonly hub: ScopedHub;
  readonly ref: DatasetRef;
  /** Revision to pin at creation. Defaults to 0 (pinned later via `refresh`). */
  readonly revision?: DatasetRevision;
  /** Page size for `loadMore`. Defaults to 50. */
  readonly pageSize?: number;
  /** Normalization policy for prefix search. Defaults to the fa preset (D9). */
  readonly policy?: NormalizationPolicy;
  /** Map a stored record value to a select item. Defaults to {@link DEFAULT_TO_ITEM}. */
  readonly toItem?: ToSelectItem;
}

/**
 * Framework-free, gate-enforcing reader over a published Data Hub revision.
 *
 * Every method calls into `ScopedHub` (which asserts access first), so a locked/revoked/
 * cross-scope source rejects before touching storage. The revision is pinned; a
 * `refresh(revision)` re-pins to a new revision (never mixes revisions within a page).
 */
export interface DataHubItemSource {
  readonly ref: DatasetRef;
  /** First page (optionally filtered by a normalized prefix). */
  first(query?: string): Promise<DataHubPage>;
  /** Next page after `cursor`, preserving the last prefix filter. */
  more(cursor: OptionKey): Promise<DataHubPage>;
  /** Re-pin to a new revision (e.g. after a snapshot update). */
  refresh(revision: DatasetRevision): void;
  /** Current revision pinned by this source. */
  currentRevision(): DatasetRevision;
}

export function createDataHubItemSource(opts: DataHubItemSourceOptions): DataHubItemSource {
  const pageSize = opts.pageSize ?? 50;
  const policy = opts.policy ?? policyFor('fa');
  const toItem = opts.toItem ?? DEFAULT_TO_ITEM;
  let revision: DatasetRevision = opts.revision ?? 0;
  let prefix: string | undefined;

  async function readPage(afterKey: OptionKey | undefined): Promise<DataHubPage> {
    const page = await opts.hub.readPage(opts.ref, revision, {
      limit: pageSize,
      afterKey,
      prefix,
    });
    const items = page.records.map((r) => toItem(r.optionKey, r.value));
    return { items, nextCursor: page.nextCursor, count: items.length };
  }

  return {
    ref: opts.ref,
    async first(query?: string): Promise<DataHubPage> {
      // Prefix search: normalize the raw query with the D9 policy so Arabic/Persian kaf and
      // other variants match consistently with how keys were indexed.
      const raw = (query ?? '').trim();
      prefix = raw.length > 0 ? normalizeString(raw, policy) : undefined;
      return readPage(undefined);
    },
    more(cursor: OptionKey): Promise<DataHubPage> {
      return readPage(cursor);
    },
    refresh(next: DatasetRevision): void {
      revision = next;
    },
    currentRevision(): DatasetRevision {
      return revision;
    },
  };
}
