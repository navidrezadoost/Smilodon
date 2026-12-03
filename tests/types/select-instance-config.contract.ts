/**
 * Permanent compile-time contract tests for the exported `SelectInstanceConfig`
 * input type (W1-R19E.2-F, DR-1).
 *
 * This file is intentionally not a Vitest spec. It is a pure type-level fixture that
 * the root `npx tsc --noEmit` gate compiles as part of permanent regression coverage
 * for the public configuration *input* contract. It must never be added to the
 * historical Vitest assertion inventory.
 *
 * `@ts-expect-error` is used ONLY as a compile-time assertion that an invalid example
 * MUST fail to compile. If an invalid example ever starts compiling, the directive
 * becomes unused and produces TS2578 — turning the guarantee into a build failure.
 * These directives never suppress production or existing test diagnostics.
 */
import type { EnhancedSelect, GlobalSelectConfig, SelectInstanceConfig } from '@smilodon/core';

/* ----- POSITIVE: valid partial configuration input must compile ----- */

// P1: nested selection update without specifying the required `mode`.
export const p1_nestedSelectionNoMode: SelectInstanceConfig = {
  selection: { allowDeselect: true },
};

// P2: partial disabledOptionBehavior nested update.
export const p2_partialDisabledBehavior: SelectInstanceConfig = {
  selection: { disabledOptionBehavior: { selectable: true } },
};

// P3: partial loadMore update.
export const p3_partialLoadMore: SelectInstanceConfig = {
  loadMore: { enabled: true },
};

// P4: partial infiniteScroll update.
export const p4_partialInfiniteScroll: SelectInstanceConfig = {
  infiniteScroll: { enabled: true },
};

// P5: existing callback signatures remain intact.
export const p5_callbacks: SelectInstanceConfig = {
  callbacks: {
    onChange: (selectedItems: unknown[], selectedValues: unknown[]) => {
      void selectedItems;
      void selectedValues;
    },
    onOpen: () => {},
    onError: (error: Error) => {
      void error;
    },
  },
};

// P6: existing selectedOptions and scrollToSelected updates (partial sections).
export const p6_selectedAndScroll: SelectInstanceConfig = {
  selectedOptions: { placement: 'selected-first' },
  scrollToSelected: { behavior: 'smooth' },
};

// P7: valid complete configuration input (top-level scalars + required-mode section).
export const p7_complete: SelectInstanceConfig = {
  enabled: true,
  searchable: true,
  placeholder: 'Choose',
  selection: { mode: 'multi', allowDeselect: true },
  loadMore: { enabled: true, itemsPerLoad: 20 },
  infiniteScroll: { enabled: true, pageSize: 50 },
};

// P8: existing array-valued configuration fields remain accepted (atomic arrays).
export const p8_arrayField: SelectInstanceConfig = {
  serverSide: { enabled: true, initialSelectedIndices: [0, 2, 4] },
};

/* ----- NEGATIVE: invalid configuration input MUST fail to compile ----- */

// N1: unknown nested configuration key.
export const n1_unknownNestedKey: SelectInstanceConfig = {
  // @ts-expect-error - `notARealKey` is not a property of SelectionConfig
  selection: { notARealKey: true },
};

// N2: invalid selection mode literal-union member.
export const n2_invalidMode: SelectInstanceConfig = {
  // @ts-expect-error - 'triple' is not assignable to 'single' | 'multi'
  selection: { mode: 'triple' },
};

// N3: invalid scalar configuration value (wrong primitive type).
export const n3_invalidScalar: SelectInstanceConfig = {
  // @ts-expect-error - `enabled` must be boolean
  loadMore: { enabled: 'yes' },
};

// N4a: invalid callback value (not a function).
export const n4a_invalidCallbackValue: SelectInstanceConfig = {
  // @ts-expect-error - onChange must be a function, not a string
  callbacks: { onChange: 'not-a-function' },
};

// N4b: invalid callback signature (wrong parameter types / arity).
export const n4b_invalidCallbackSignature: SelectInstanceConfig = {
  callbacks: {
    // @ts-expect-error - onOpen takes no arguments
    onOpen: (notAllowed: string) => {
      void notAllowed;
    },
  },
};

// N5: invalid array element type is rejected (array stays atomic, elements checked).
export const n5_invalidArrayElement: SelectInstanceConfig = {
  // @ts-expect-error - initialSelectedIndices must be number[], not string[]
  serverSide: { initialSelectedIndices: ['not-a-number'] },
};

// N7a: invalid component method usage must be rejected by the real element type.
// (Guards that the F01 fix keeps EnhancedSelect authoritative.)
declare const element: EnhancedSelect;
// @ts-expect-error - `openNow` is not a method on EnhancedSelect
element.openNow();

// N7b: invalid component method argument must be rejected.
// @ts-expect-error - setItems requires unknown[], not a string
element.setItems('not-an-array');

/**
 * N6 (missing required properties in the RESOLVED GlobalSelectConfig) is asserted
 * separately: the resolved type is intentionally NOT partial, so a bare object is not
 * assignable to it. This protects against accidentally making the resolved type loose.
 */
// @ts-expect-error - a resolved GlobalSelectConfig requires every section
export const n6_resolvedMustBeComplete: GlobalSelectConfig = {
  enabled: true,
};
