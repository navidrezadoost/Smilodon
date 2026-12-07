/**
 * `@smilodon/data-hub-vanilla` — public entry point (P03 reference binding).
 *
 * Optional, framework-free binding that backs a Smilodon Select element with
 * `@smilodon/data-hub`. All reads go through the gated `ScopedHub`; this package imports no
 * Core internals and never bypasses the access gate.
 */

export { createDataHubItemSource } from './item-source';
export type {
  DataHubItemSource,
  DataHubItemSourceOptions,
  DataHubPage,
  DataHubSelectItem,
} from './item-source';

export { attachDataHubSelect } from './attach';
export type {
  AttachDataHubSelectOptions,
  DataHubSelectBinding,
  SelectHost,
} from './attach';
