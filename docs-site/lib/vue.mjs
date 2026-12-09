import { defineComponent, useSlots, ref, watch, isVNode, render, h, computed, onMounted, onBeforeUnmount, openBlock, createElementBlock, mergeProps, renderSlot, createCommentVNode, normalizeProps, guardReactiveProps, Comment } from "vue";
import { arraysEqualByValue } from "@smilodon/core";
import { configureSelect, resetSelectConfig, selectConfig } from "@smilodon/core";
const _hoisted_1 = ["dir"];
const _hoisted_2 = {
  key: 0,
  slot: "loading-icon",
  "aria-hidden": "true"
};
const _hoisted_3 = {
  key: 1,
  slot: "loading-content"
};
const _hoisted_4 = {
  key: 2,
  slot: "empty-state"
};
const _sfc_main = /* @__PURE__ */ defineComponent({
  ...{
    inheritAttrs: false
  },
  __name: "Select",
  props: {
    items: { default: () => [] },
    groupedItems: {},
    groupHeaderRenderer: {},
    modelValue: {},
    defaultValue: {},
    multiple: { type: Boolean, default: false },
    searchable: { type: Boolean, default: false },
    placeholder: {},
    disabled: { type: Boolean, default: false },
    required: { type: Boolean, default: false },
    error: { type: Boolean, default: false },
    infiniteScroll: { type: Boolean, default: false },
    pageSize: { default: 50 },
    virtualized: { type: Boolean, default: true },
    maxSelections: {},
    selectionConfig: {},
    multiSelectDisplay: {},
    scrollToSelected: {},
    styles: {},
    config: {},
    removeButtonIcon: {},
    disabledOptionBehavior: {},
    showSelectedIndicator: { type: Boolean, default: true },
    direction: {},
    placement: { default: "auto" },
    className: {},
    style: {},
    classMap: {},
    expandable: { type: Boolean },
    clearable: { type: Boolean, default: false },
    clearSelectionOnClear: { type: Boolean, default: true },
    clearSearchOnClear: { type: Boolean, default: true },
    clearAriaLabel: {},
    clearIcon: {},
    optionRenderer: {},
    customRenderer: {},
    trackingEnabled: { type: Boolean, default: false },
    trackEvents: { type: Boolean, default: true },
    trackStyling: { type: Boolean, default: true },
    trackLimitations: { type: Boolean, default: true },
    emitDiagnostics: { type: Boolean, default: false },
    trackingMaxEntries: { default: 200 },
    limitationPolicies: {},
    autoMitigateRuntimeModeSwitch: { type: Boolean, default: true }
  },
  emits: ["update:modelValue", "change", "select", "open", "close", "search", "loadMore", "create", "clear", "diagnostic", "emptyStateChange"],
  setup(__props, { expose: __expose, emit: __emit }) {
    const props = __props;
    const emit = __emit;
    const slots = useSlots();
    const hasSlotContent = (name, slotProps) => {
      var _a;
      const props2 = name === "emptyState" ? slotProps ?? { query: "", reason: "no-options" } : void 0;
      return Boolean((_a = slots[name]) == null ? void 0 : _a.call(slots, props2).some((node) => node.type !== Comment));
    };
    const selectRef = ref(null);
    const emptyStateContext = ref(null);
    const isElementReady = ref(false);
    const internalValue = ref(
      props.defaultValue
    );
    const customRendererCache = /* @__PURE__ */ new Map();
    const groupHeaderCache = /* @__PURE__ */ new Map();
    const cleanupCustomRendererCache = () => {
      customRendererCache.forEach((container) => render(null, container));
      customRendererCache.clear();
    };
    const cleanupGroupHeaderCache = () => {
      groupHeaderCache.forEach((container) => render(null, container));
      groupHeaderCache.clear();
    };
    const resolvedOptionRenderer = ref(void 0);
    watch(
      [() => !!props.optionRenderer, () => !!props.customRenderer],
      ([hasOption, hasCustom]) => {
        if (hasOption) {
          cleanupCustomRendererCache();
          resolvedOptionRenderer.value = (item, index, helpers) => {
            var _a;
            return ((_a = props.optionRenderer) == null ? void 0 : _a.call(props, item, index, helpers)) || document.createElement("div");
          };
        } else if (hasCustom) {
          resolvedOptionRenderer.value = (item, index) => {
            var _a;
            let container = customRendererCache.get(index);
            if (!container) {
              container = document.createElement("div");
              customRendererCache.set(index, container);
            }
            const node = (_a = props.customRenderer) == null ? void 0 : _a.call(props, item, index);
            if (node && isVNode(node)) {
              render(node, container);
            } else if (node) {
              render(h("span", String(node)), container);
            } else {
              render(null, container);
            }
            return container;
          };
        } else {
          cleanupCustomRendererCache();
          resolvedOptionRenderer.value = void 0;
        }
      },
      { immediate: true }
    );
    watch(
      resolvedOptionRenderer,
      (renderer) => {
        safeCall((el) => {
          el.optionRenderer = renderer;
        });
      },
      { immediate: true }
    );
    watch(
      () => props.classMap,
      (map) => {
        safeCall((el) => {
          el.classMap = map;
        });
      },
      { immediate: true, deep: true }
    );
    const waitForUpgrade = async () => {
      var _a;
      if (typeof window === "undefined") return;
      if (!customElements.get("enhanced-select")) {
        await import("@smilodon/core");
      }
      const el = selectRef.value;
      if (!el) return;
      try {
        await customElements.whenDefined("enhanced-select");
      } catch {
      }
      for (let i = 0; i < 5; i++) {
        const candidate = selectRef.value;
        if (candidate && typeof candidate.setItems === "function") {
          isElementReady.value = true;
          if (resolvedOptionRenderer.value) {
            candidate.optionRenderer = resolvedOptionRenderer.value;
          }
          if (props.classMap) {
            candidate.classMap = props.classMap;
          }
          if (props.groupHeaderRenderer) {
            candidate.groupHeaderRenderer = createGroupHeaderRenderer(props.groupHeaderRenderer);
          }
          return;
        }
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      }
      isElementReady.value = typeof ((_a = selectRef.value) == null ? void 0 : _a.setItems) === "function";
      if (isElementReady.value && resolvedOptionRenderer.value) {
        selectRef.value.optionRenderer = resolvedOptionRenderer.value;
      }
      if (isElementReady.value && props.classMap) {
        selectRef.value.classMap = props.classMap;
      }
      if (isElementReady.value && props.groupHeaderRenderer) {
        selectRef.value.groupHeaderRenderer = createGroupHeaderRenderer(props.groupHeaderRenderer);
      }
    };
    function safeCall(fn) {
      const el = selectRef.value;
      if (!el || !isElementReady.value) return;
      fn(el);
    }
    function createGroupHeaderRenderer(renderer) {
      return (group, idx) => {
        const previous = groupHeaderCache.get(idx);
        if (previous) {
          render(null, previous);
          groupHeaderCache.delete(idx);
        }
        const container = document.createElement("div");
        const node = renderer(group, idx);
        if (node && isVNode(node)) {
          render(node, container);
        } else if (node) {
          render(h("span", String(node)), container);
        } else {
          render(null, container);
        }
        groupHeaderCache.set(idx, container);
        return container;
      };
    }
    const isControlled = computed(() => props.modelValue !== void 0);
    const currentValue = computed(
      () => isControlled.value ? props.modelValue : internalValue.value
    );
    watch(
      () => props.items,
      (newItems) => {
        safeCall((el) => {
          if (newItems) el.setItems(newItems);
        });
      },
      { deep: true }
    );
    watch(
      () => props.groupedItems,
      (newGroups) => {
        safeCall((el) => {
          if (newGroups) el.setGroupedItems(newGroups);
        });
      },
      { deep: true }
    );
    watch(
      () => props.groupHeaderRenderer,
      (renderer) => {
        safeCall((el) => {
          cleanupGroupHeaderCache();
          if (!renderer) {
            el.groupHeaderRenderer = void 0;
            return;
          }
          el.groupHeaderRenderer = createGroupHeaderRenderer(renderer);
        });
      },
      { immediate: true }
    );
    watch(
      () => [props.items, props.groupedItems],
      () => {
        var _a;
        const totalItems = props.groupedItems ? props.groupedItems.reduce((count, group) => count + group.options.length, 0) : props.items.length;
        customRendererCache.forEach((container, index) => {
          if (index >= totalItems) {
            render(null, container);
            customRendererCache.delete(index);
          }
        });
        const totalGroups = ((_a = props.groupedItems) == null ? void 0 : _a.length) ?? 0;
        groupHeaderCache.forEach((container, index) => {
          if (index >= totalGroups) {
            render(null, container);
            groupHeaderCache.delete(index);
          }
        });
      },
      { deep: true }
    );
    watch(
      currentValue,
      (newValue) => {
        safeCall((el) => {
          var _a;
          if (newValue !== void 0) {
            const currentSelected = ((_a = el.getSelectedValues) == null ? void 0 : _a.call(el)) || [];
            const newValues = Array.isArray(newValue) ? newValue : [newValue];
            const hasChanged = !arraysEqualByValue(currentSelected, newValues);
            if (hasChanged) {
              el.setSelectedValues(newValues);
            }
          }
        });
      },
      { immediate: true }
    );
    const updateConfig = () => {
      safeCall((el) => {
        const config = {
          searchable: props.searchable,
          placeholder: props.placeholder,
          enabled: !props.disabled,
          virtualize: props.virtualized,
          direction: props.direction,
          dropdownPlacement: {
            mode: props.placement
          },
          selection: {
            ...props.selectionConfig ?? {},
            mode: props.multiple ? "multi" : "single",
            maxSelections: props.maxSelections,
            removeButtonIcon: props.removeButtonIcon,
            disabledOptionBehavior: props.disabledOptionBehavior,
            showSelectedIndicator: props.showSelectedIndicator
          },
          multiSelectDisplay: props.multiSelectDisplay,
          ...props.scrollToSelected !== void 0 ? {
            scrollToSelected: { enabled: true, ...props.scrollToSelected }
          } : {},
          infiniteScroll: {
            enabled: props.infiniteScroll,
            pageSize: props.pageSize
          },
          styles: props.styles,
          expandable: {
            enabled: props.expandable
          },
          clearControl: {
            enabled: props.clearable,
            clearSelection: props.clearSelectionOnClear,
            clearSearch: props.clearSearchOnClear,
            ariaLabel: props.clearAriaLabel,
            icon: props.clearIcon
          },
          tracking: {
            enabled: props.trackingEnabled,
            events: props.trackEvents,
            styling: props.trackStyling,
            limitations: props.trackLimitations,
            emitDiagnostics: props.emitDiagnostics,
            maxEntries: props.trackingMaxEntries
          },
          limitations: {
            policies: props.limitationPolicies,
            autoMitigateRuntimeModeSwitch: props.autoMitigateRuntimeModeSwitch
          }
        };
        el.updateConfig(config);
        if (props.config) {
          el.updateConfig(props.config);
        }
      });
    };
    watch(
      [
        () => props.searchable,
        () => props.selectionConfig,
        () => props.multiSelectDisplay,
        () => props.scrollToSelected,
        () => props.placeholder,
        () => props.disabled,
        () => props.multiple,
        () => props.maxSelections,
        () => props.removeButtonIcon,
        () => props.infiniteScroll,
        () => props.pageSize,
        () => props.virtualized,
        () => props.direction,
        () => props.disabledOptionBehavior,
        () => props.showSelectedIndicator,
        () => props.expandable,
        () => props.clearable,
        () => props.clearSelectionOnClear,
        () => props.clearSearchOnClear,
        () => props.clearAriaLabel,
        () => props.clearIcon,
        () => props.trackingEnabled,
        () => props.trackEvents,
        () => props.trackStyling,
        () => props.trackLimitations,
        () => props.emitDiagnostics,
        () => props.trackingMaxEntries,
        () => props.limitationPolicies,
        () => props.autoMitigateRuntimeModeSwitch
      ],
      updateConfig
    );
    watch(
      () => [props.selectionConfig, props.multiSelectDisplay, props.scrollToSelected, props.config],
      updateConfig,
      { deep: true }
    );
    const handleSelect = (e) => {
      const customEvent = e;
      const { item, index } = customEvent.detail;
      emit("select", item, index);
    };
    const handleChange = (e) => {
      const customEvent = e;
      const { selectedItems, selectedValues } = customEvent.detail;
      const values = selectedValues;
      if (!isControlled.value) {
        internalValue.value = props.multiple ? values : values[0];
      }
      const value = props.multiple ? values : values[0];
      emit("update:modelValue", value);
      emit("change", value, selectedItems);
    };
    const handleOpen = () => {
      emit("open");
    };
    const handleClose = () => {
      emit("close");
    };
    const handleSearch = (e) => {
      const customEvent = e;
      emit("search", customEvent.detail.query);
    };
    const handleLoadMore = (e) => {
      const customEvent = e;
      emit("loadMore", customEvent.detail.page);
    };
    const handleCreate = (e) => {
      const customEvent = e;
      emit("create", customEvent.detail.value);
    };
    const handleClear = (e) => {
      const customEvent = e;
      emit("clear", {
        clearedSelection: customEvent.detail.clearedSelection,
        clearedSearch: customEvent.detail.clearedSearch
      });
    };
    const handleDiagnostic = (e) => {
      const customEvent = e;
      emit("diagnostic", customEvent.detail);
    };
    const handleEmptyStateChange = (e) => {
      const context = e.detail.context;
      emptyStateContext.value = context;
      emit("emptyStateChange", context);
    };
    onMounted(async () => {
      var _a, _b, _c, _d;
      await waitForUpgrade();
      if (!selectRef.value || !isElementReady.value) return;
      const element = selectRef.value;
      updateConfig();
      if (props.placement) {
        element.setAttribute("placement", props.placement);
      }
      if ((_a = props.items) == null ? void 0 : _a.length) {
        const first = props.items[0];
        if (first && first.group !== void 0) {
          const map = /* @__PURE__ */ new Map();
          props.items.forEach((it) => {
            const g = it.group ?? "Ungrouped";
            if (!map.has(g)) map.set(g, []);
            map.get(g).push(it);
          });
          const groups = Array.from(map.entries()).map(([label, options]) => ({ label, options }));
          element.setGroupedItems(groups);
        } else {
          element.setItems(props.items);
        }
      } else if (!((_b = props.groupedItems) == null ? void 0 : _b.length)) {
        element.setItems(props.items ?? []);
      }
      if ((_c = props.groupedItems) == null ? void 0 : _c.length) {
        element.setGroupedItems(props.groupedItems);
      }
      if (currentValue.value !== void 0) {
        const values = Array.isArray(currentValue.value) ? currentValue.value : [currentValue.value];
        element.setSelectedValues(values);
      }
      element.addEventListener("select", handleSelect);
      element.addEventListener("change", handleChange);
      element.addEventListener("open", handleOpen);
      element.addEventListener("close", handleClose);
      element.addEventListener("search", handleSearch);
      element.addEventListener("loadMore", handleLoadMore);
      element.addEventListener("create", handleCreate);
      element.addEventListener("clear", handleClear);
      element.addEventListener("diagnostic", handleDiagnostic);
      element.addEventListener("emptyStateChange", handleEmptyStateChange);
      emptyStateContext.value = ((_d = element.getEmptyStateContext) == null ? void 0 : _d.call(element)) ?? null;
    });
    onBeforeUnmount(() => {
      cleanupCustomRendererCache();
      cleanupGroupHeaderCache();
      if (!selectRef.value) return;
      const element = selectRef.value;
      element.removeEventListener("select", handleSelect);
      element.removeEventListener("change", handleChange);
      element.removeEventListener("open", handleOpen);
      element.removeEventListener("close", handleClose);
      element.removeEventListener("search", handleSearch);
      element.removeEventListener("loadMore", handleLoadMore);
      element.removeEventListener("create", handleCreate);
      element.removeEventListener("clear", handleClear);
      element.removeEventListener("diagnostic", handleDiagnostic);
      element.removeEventListener("emptyStateChange", handleEmptyStateChange);
    });
    __expose({
      /** Open the dropdown */
      open: () => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.open();
      },
      /** Close the dropdown */
      close: () => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.close();
      },
      /** Focus the select */
      focus: () => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.focus();
      },
      /** Set items programmatically */
      setItems: (items) => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.setItems(items);
      },
      /** Set grouped items programmatically */
      setGroupedItems: (groups) => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.setGroupedItems(groups);
      },
      /** Clear selection */
      clear: () => {
        var _a;
        (_a = selectRef.value) == null ? void 0 : _a.setSelectedValues([]);
        if (!isControlled.value) {
          internalValue.value = props.multiple ? [] : void 0;
        }
        const value = props.multiple ? [] : "";
        emit("update:modelValue", value);
        emit("change", value, []);
      },
      /** Get selected items */
      getSelectedItems: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.getSelectedItems) == null ? void 0 : _b.call(_a)) || [];
      },
      /** Get selected values */
      getSelectedValues: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.getSelectedValues) == null ? void 0 : _b.call(_a)) || [];
      },
      /** Get the current terminal empty-state context, if any. */
      getEmptyStateContext: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.getEmptyStateContext) == null ? void 0 : _b.call(_a)) ?? null;
      },
      /** Clear current search query */
      clearSearch: () => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.clearSearch) == null ? void 0 : _b.call(_a);
      },
      /** Apply partial core config at runtime */
      updateConfig: (config) => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.updateConfig) == null ? void 0 : _b.call(_a, config);
      },
      /** Set error state */
      setError: (message) => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.setError) == null ? void 0 : _b.call(_a, message);
      },
      /** Clear error state */
      clearError: () => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.clearError) == null ? void 0 : _b.call(_a);
      },
      /** Toggle required state */
      setRequired: (required) => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.setRequired) == null ? void 0 : _b.call(_a, required);
      },
      /** Validate the component */
      validate: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.validate) == null ? void 0 : _b.call(_a)) ?? true;
      },
      /** Runtime capability report */
      getCapabilities: () => {
        var _a, _b;
        return (_b = (_a = selectRef.value) == null ? void 0 : _a.getCapabilities) == null ? void 0 : _b.call(_a);
      },
      /** Known limitations report */
      getKnownLimitations: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.getKnownLimitations) == null ? void 0 : _b.call(_a)) || [];
      },
      /** Tracking snapshot */
      getTrackingSnapshot: () => {
        var _a, _b;
        return ((_b = (_a = selectRef.value) == null ? void 0 : _a.getTrackingSnapshot) == null ? void 0 : _b.call(_a)) || { events: [], styles: [], limitations: [] };
      },
      /** Clear tracking entries */
      clearTracking: (source) => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.clearTracking) == null ? void 0 : _b.call(_a, source);
      },
      /** Update limitation policies */
      setLimitationPolicies: (policies) => {
        var _a, _b;
        (_b = (_a = selectRef.value) == null ? void 0 : _a.setLimitationPolicies) == null ? void 0 : _b.call(_a, policies);
      }
    });
    return (_ctx, _cache) => {
      return openBlock(), createElementBlock("enhanced-select", mergeProps({
        ref_key: "selectRef",
        ref: selectRef
      }, _ctx.$attrs, {
        class: __props.className,
        dir: __props.direction,
        style: __props.style
      }), [
        hasSlotContent("loadingIcon") ? (openBlock(), createElementBlock("span", _hoisted_2, [
          renderSlot(_ctx.$slots, "loadingIcon", {}, void 0, true)
        ])) : createCommentVNode("", true),
        hasSlotContent("loadingContent") ? (openBlock(), createElementBlock("div", _hoisted_3, [
          renderSlot(_ctx.$slots, "loadingContent", {}, void 0, true)
        ])) : createCommentVNode("", true),
        emptyStateContext.value && hasSlotContent("emptyState", emptyStateContext.value) ? (openBlock(), createElementBlock("div", _hoisted_4, [
          renderSlot(_ctx.$slots, "emptyState", normalizeProps(guardReactiveProps(emptyStateContext.value)), void 0, true)
        ])) : createCommentVNode("", true)
      ], 16, _hoisted_1);
    };
  }
});
const _export_sfc = (sfc, props) => {
  const target = sfc.__vccOpts || sfc;
  for (const [key, val] of props) {
    target[key] = val;
  }
  return target;
};
const Select = /* @__PURE__ */ _export_sfc(_sfc_main, [["__scopeId", "data-v-8969dfd8"]]);
export {
  Select,
  configureSelect,
  Select as default,
  resetSelectConfig,
  selectConfig
};
//# sourceMappingURL=index.js.map
