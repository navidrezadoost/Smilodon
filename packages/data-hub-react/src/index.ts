/**
 * `@smilodon/data-hub-react` — public entry point (P03-S3 React binding).
 *
 * Optional React binding that backs a Smilodon React `<Select>` with `@smilodon/data-hub`.
 * All reads go through the gated `ScopedHub`; this package imports no Core internals and
 * never bypasses the access gate.
 */

export { createDataHubItemSource, labelFromValue, DEFAULT_TO_ITEM } from './select-context';
export type {
  DataHubItemSource,
  DataHubItemSourceOptions,
  DataHubPage,
  DataHubSelectItem,
  ToSelectItem,
} from './select-context';

// WP C — optional search-runtime integration: pass a `HubSearch` (from `createHubSearch`) via the
// `search` option on `DataHubItemSourceOptions`/`UseDataHubSelectOptions` to route search through
// the package's registry (same normalization policy + engine selection). Defaults unchanged.

export { useDataHubSelect } from './use-data-hub-select';
export type {
  DataHubLoadMoreHandler,
  DataHubSearchHandler,
  UseDataHubSelectOptions,
  UseDataHubSelectResult,
} from './use-data-hub-select';
