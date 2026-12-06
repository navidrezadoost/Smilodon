/**
 * `@smilodon/data-hub-vanilla` — reference binding (P03).
 *
 * Connects a Smilodon Select element (the `enhanced-select` custom element used by the vanilla
 * helpers) to `@smilodon/data-hub`. All data access goes through the gated `ScopedHub`; this
 * package never imports Core internals and never bypasses the access gate.
 *
 * Two layers:
 *  - {@link createDataHubItemSource}: framework-free, gate-enforcing, revision-pinned, cursor-paged
 *    + prefix-search reader. Unit-testable without any DOM.
 *  - {@link attachDataHubSelect}: wires the source into a select "host" (the element) via its
 *    `search`/`loadMore` behavior, mapping pages into `setItems`.
 */

import type { DatasetRef, DatasetRevision, OptionKey } from '@smilodon/data-hub';
import { ScopedHub, normalizeString, policyFor, type NormalizationPolicy } from '@smilodon/data-hub';

/** One item as the select expects it (shape matches `@smilodon/vanilla` SelectItem loosely). */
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

export interface DataHubItemSourceOptions {
  readonly hub: ScopedHub;
  readonly ref: DatasetRef;
  /** Page size for `loadMore`. Defaults to 50. */
  readonly pageSize?: number;
  /** Normalization policy for prefix search. Defaults to the fa preset (D9). */
  readonly policy?: NormalizationPolicy;
  /** Map a stored record value to a select item. Defaults to `{ value: key, label: key }`. */
  readonly toItem?: (key: OptionKey, value: unknown) => DataHubSelectItem;
}

/**
 * Framework-free, gate-enforcing reader over a published Data Hub revision.
 *
 * Every method calls into `ScopedHub` (which asserts access first), so a locked/revoked/
 * cross-scope source rejects before touching storage. The revision is pinned at creation; a
 * `refresh(revision)` re-pins to a new revision (never mixes revisions within a page).
 */
export interface DataHubItemSource {
  readonly ref: DatasetRef;
  readonly revision: DatasetRevision;
  /** First page (optionally filtered by a normalized prefix). */
  first(query?: string): Promise<DataHubPage>;
  /** Next page after `cursor`, preserving the last prefix filter. */
  more(cursor: OptionKey): Promise<DataHubPage>;
  /** Re-pin to a new revision (e.g. after a snapshot update). */
  refresh(revision: DatasetRevision): void;
  /** Current revision pinned by this source. */
  currentRevision(): DatasetRevision;
}

const DEFAULT_TO_ITEM = (key: OptionKey): DataHubSelectItem => ({ value: key, label: key });

export function createDataHubItemSource(opts: DataHubItemSourceOptions): DataHubItemSource {
  const pageSize = opts.pageSize ?? 50;
  const policy = opts.policy ?? policyFor('fa');
  const toItem = opts.toItem ?? DEFAULT_TO_ITEM;
  let revision = 0;
  let prefix: string | undefined;

  async function readPage(afterKey: OptionKey | undefined): Promise<DataHubPage> {
    const page = await opts.hub.readPage(opts.ref, revision, {
      limit: pageSize,
      afterKey,
      prefix,
    });
    const items = page.records.map((r: { optionKey: OptionKey; value: unknown }) =>
      toItem(r.optionKey, r.value),
    );
    return { items, nextCursor: page.nextCursor, count: items.length };
  }

  return {
    ref: opts.ref,
    get revision() {
      return revision;
    },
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
