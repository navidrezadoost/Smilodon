export * from './types.js';
export type {
  SelectEventDetail,
  OpenEventDetail,
  CloseEventDetail,
  SearchEventDetail,
  ChangeEventDetail,
  ChangeEventProvenance,
  SetSelectedValuesOptions,
  LoadMoreEventDetail,
  RemoveEventDetail,
  ClearEventDetail,
  EmptyStateReason,
  EmptyStateContext,
  EmptyStateChangeDetail,
  ErrorEventDetail,
  PageLoadedEventDetail,
  GroupedItem,
  RemoteConfig,
  Placement,
  Strategy,
  NativeSelectOptions,
  RendererHelpers,
  SelectEventsDetailMap,
  SelectEventName
} from './types.js';
export type {
  CustomOptionContract,
  CustomOptionContext,
  CustomOptionFactory,
  ExtendedSelectItem,
  OptionRendererMode,
  CustomOptionConfig,
  CustomOptionEvents
} from './types/custom-option.js';
export * from './renderers/contracts.js';
export * from './engine/index.js';
export * from './platform/web/index.js';
export * from './components/native-select.js';
export * from './components/enhanced-select.js';
export * from './components/select-option.js';
export * from './config/global-config.js';
export {
  validateScrollToSelectedConfig,
  validateSelectedOptionsConfig,
  validateSelectedOptionsConfigUpdate,
} from './config/public-config.js';
export type { PublicConfigIssue, PublicConfigValidationResult } from './config/public-config.js';
export type * from './data-loading/public-types.js';
export type * from './data-loading/presentation-refresh.js';
export { validateDataLoadingConfig } from './data-loading/public-config.js';
// Preserve the existing configuration type while exposing the engine policy separately.
export type { SelectionConfig } from './config/global-config.js';
export type { SelectionConfig as EngineSelectionConfig } from './engine/selection-policy.js';
export { FenwickTree } from './utils/fenwick-tree.js';
export { DOMPool } from './utils/dom-pool.js';
export { WorkerManager, getWorkerManager } from './utils/worker-manager.js';
export { PerformanceTelemetry, getTelemetry, measureAsync, measureSync } from './utils/telemetry.js';
export { Virtualizer } from './utils/virtualizer.js';
export { OptionRenderer } from './utils/option-renderer.js';
export { CustomOptionPool } from './utils/custom-option-pool.js';
export { valuesEqual, arrayIncludesValue, arraysEqualByValue } from './utils/value-equality.js';

// Security & CSP utilities
export { 
  setHTMLSanitizer, 
  getHTMLSanitizer, 
  sanitizeHTML,
  createElement,
  setCSSProperties,
  CSPFeatures,
  detectEnvironment,
  containsSuspiciousPatterns,
  escapeHTML,
  escapeAttribute,
  validateTemplate,
  createTextNode,
  setTextContent
} from './utils/security.js';

export {
  applyClasses,
  toggleClass,
  setCustomProperties,
  getCustomProperty,
  removeCustomProperty,
  defaultTheme,
  applyDefaultTheme,
  shadowDOMStyles,
  injectShadowStyles,
  hasOverflowHiddenAncestor,
  warnCSPViolation
} from './utils/csp-styles.js';

export type { HTMLSanitizer, EnvironmentCapabilities } from './utils/security.js';
