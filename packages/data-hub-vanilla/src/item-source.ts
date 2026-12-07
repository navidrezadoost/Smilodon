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

import type { DatasetRef, DatasetRevision, OptionKey, HubSearch } from '@smilodon/data-hub';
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
  /**
   * Optional search runtime (WP C). When supplied, `first`/`more` route through the package's
   * `HubSearch` registry (same normalization policy + engine selection) instead of the adapter's
   * own prefix read. Defaults unchanged (direct gated `readPage` with pre-normalized prefix).
   */
  readonly search?: HubSearch;
  /** Match mode for the registry query. Defaults to `prefix`. */
  readonly match?: 'prefix' | 'substring';
  /** Engine kind for the registry query (e.g. `worker-scan`). Defaults to the registry default. */
  readonly engine?: string;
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
  const hubSearch = opts.search;
  const match = opts.match ?? 'prefix';
  const engine = opts.engine;
  let revision = 0;
  let prefix: string | undefined;
  // Raw (un-normalized) query retained for the registry path, which normalizes internally.
  let rawQuery: string | undefined;

  async function readDirect(afterKey: OptionKey | undefined): Promise<DataHubPage> {
    const page = await opts.hub.readPage(opts.ref, revision, {
      limit: pageSize,
      afterKey,
      prefix,
    });
    const items = page.records.map((r) =>
      toItem(r.optionKey, r.value),
    );
    return { items, nextCursor: page.nextCursor, count: items.length };
  }

  async function readViaSearch(afterKey: OptionKey | undefined): Promise<DataHubPage> {
    const identity = hubSearch!.identityFor(opts.ref, revision);
    const res = await hubSearch!.registry.query(identity, {
      query: rawQuery ?? '',
      limit: pageSize,
      ...(afterKey !== undefined ? { afterKey } : {}),
      match,
      ...(engine ? { engine } : {}),
    });
    if (res.cancelled) return { items: [], nextCursor: null, count: 0 };
    // Resolve matched keys to their stored values through the gated hub (same `toItem` mapping).
    // One key-ordered pass, collecting only matched keys (the store has no single-record getter).
    const matched = new Map<OptionKey, unknown>();
    if (res.rows.length > 0) {
      const wanted = new Set(res.rows.map((r) => r.optionKey));
      const lastKey = res.rows[res.rows.length - 1].optionKey;
      let cursor: OptionKey | undefined;
      for (;;) {
        const page = await opts.hub.readPage(opts.ref, revision, {
          limit: pageSize,
          ...(cursor !== undefined ? { afterKey: cursor } : {}),
        });
        let hitLast = false;
        for (const rec of page.records) {
          if (wanted.has(rec.optionKey)) matched.set(rec.optionKey, rec.value);
          if (rec.optionKey === lastKey) hitLast = true;
        }
        cursor = page.nextCursor ?? undefined;
        if (hitLast || cursor === undefined || matched.size === wanted.size) break;
      }
    }
    const items = res.rows.map((row) => toItem(row.optionKey, matched.get(row.optionKey)));
    return { items, nextCursor: res.nextCursor, count: items.length };
  }

  async function readPage(afterKey: OptionKey | undefined): Promise<DataHubPage> {
    return hubSearch ? readViaSearch(afterKey) : readDirect(afterKey);
  }

  return {
    ref: opts.ref,
    get revision() {
      return revision;
    },
    async first(query?: string): Promise<DataHubPage> {
      const raw = (query ?? '').trim();
      rawQuery = raw;
      // Prefix search: normalize the raw query with the D9 policy so Arabic/Persian kaf and
      // other variants match consistently with how keys were indexed. The registry path
      // normalizes internally, so pre-normalization only applies on the direct path.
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
