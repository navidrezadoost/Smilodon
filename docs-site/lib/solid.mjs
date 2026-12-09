import { render, use, getOwner, insert, memo, effect, className, style, template } from "solid-js/web";
import { createSignal, createMemo, createEffect, on, onMount, onCleanup } from "solid-js";
import { configureSelect, resetSelectConfig, selectConfig } from "@smilodon/core";
var _tmpl$ = /* @__PURE__ */ template(`<div style=display:contents><enhanced-select>`, true, false, false), _tmpl$2 = /* @__PURE__ */ template(`<span slot=loading-icon aria-hidden=true>`), _tmpl$3 = /* @__PURE__ */ template(`<div slot=loading-content>`), _tmpl$4 = /* @__PURE__ */ template(`<div slot=empty-state>`);
const defaultProps = {
  items: () => [],
  multiple: false,
  searchable: false,
  disabled: false,
  required: false,
  error: false,
  infiniteScroll: false,
  pageSize: 50,
  virtualized: true,
  showSelectedIndicator: true,
  placement: "auto",
  clearable: false,
  clearSelectionOnClear: true,
  clearSearchOnClear: true,
  trackingEnabled: false,
  trackEvents: true,
  trackStyling: true,
  trackLimitations: true,
  emitDiagnostics: false,
  trackingMaxEntries: 200,
  autoMitigateRuntimeModeSwitch: true
};
function Select(rawProps) {
  const props = {
    ...defaultProps,
    ...rawProps,
    items: rawProps.items ?? defaultProps.items()
  };
  let selectRef;
  let selectContainer;
  const [isElementReady, setIsElementReady] = createSignal(false);
  const [emptyStateContext, setEmptyStateContext] = createSignal(null);
  const renderedEmptyState = createMemo(() => {
    var _a;
    const context = emptyStateContext();
    return context ? ((_a = rawProps.emptyStateRenderer) == null ? void 0 : _a.call(rawProps, context)) ?? null : null;
  });
  const [internalValue, setInternalValue] = createSignal(props.defaultValue);
  const [resolvedOptionRenderer, setResolvedOptionRenderer] = createSignal();
  const customRendererCache = /* @__PURE__ */ new Map();
  const groupHeaderRoots = /* @__PURE__ */ new Map();
  const isControlled = () => rawProps.value !== void 0;
  const currentValue = () => isControlled() ? rawProps.value : internalValue();
  const toArrayValue = (value) => value === void 0 ? [] : Array.isArray(value) ? value : [value];
  const resolvePlacementMode = () => {
    const placement = rawProps.placement ?? props.placement;
    return placement === "auto" ? "auto" : placement === "top" ? "top" : "bottom";
  };
  const cleanupCustomRendererCache = () => {
    var _a;
    for (const entry of customRendererCache.values()) {
      (_a = entry.dispose) == null ? void 0 : _a.call(entry);
      entry.container.remove();
    }
    customRendererCache.clear();
  };
  const cleanupGroupHeaderRenderers = () => {
    for (const entry of groupHeaderRoots.values()) {
      entry.dispose();
      entry.container.remove();
    }
    groupHeaderRoots.clear();
  };
  const safeCall = (fn) => {
    if (!selectRef || !isElementReady()) return;
    fn(selectRef);
  };
  const syncItems = (el) => {
    var _a, _b, _c, _d, _e, _f;
    if ((_a = rawProps.groupedItems) == null ? void 0 : _a.length) {
      (_b = el.setGroupedItems) == null ? void 0 : _b.call(el, rawProps.groupedItems);
      return;
    }
    if (!((_c = rawProps.items) == null ? void 0 : _c.length)) {
      (_d = el.setItems) == null ? void 0 : _d.call(el, []);
      return;
    }
    const first = rawProps.items[0];
    if (first && first.group !== void 0) {
      const grouped = Array.from(rawProps.items.reduce((map, item) => {
        const groupName = item.group ?? "Ungrouped";
        const group = map.get(groupName);
        if (group) {
          group.options.push(item);
        } else {
          map.set(groupName, {
            label: groupName,
            options: [item]
          });
        }
        return map;
      }, /* @__PURE__ */ new Map()).values());
      (_e = el.setGroupedItems) == null ? void 0 : _e.call(el, grouped);
      return;
    }
    (_f = el.setItems) == null ? void 0 : _f.call(el, rawProps.items);
  };
  createEffect(on([() => !!rawProps.optionRenderer, () => !!rawProps.customRenderer], ([hasOptionRenderer, hasCustomRenderer]) => {
    if (hasOptionRenderer) {
      cleanupCustomRendererCache();
      setResolvedOptionRenderer(() => (item, index, helpers) => {
        var _a;
        return ((_a = rawProps.optionRenderer) == null ? void 0 : _a.call(rawProps, item, index, helpers)) ?? document.createElement("div");
      });
      return;
    }
    if (hasCustomRenderer) {
      setResolvedOptionRenderer(() => (item, index) => {
        var _a;
        let entry = customRendererCache.get(index);
        if (!entry) {
          entry = {
            container: document.createElement("div")
          };
          customRendererCache.set(index, entry);
        }
        (_a = entry.dispose) == null ? void 0 : _a.call(entry);
        entry.dispose = render(() => {
          var _a2;
          return ((_a2 = rawProps.customRenderer) == null ? void 0 : _a2.call(rawProps, item, index)) ?? null;
        }, entry.container);
        return entry.container;
      });
      return;
    }
    cleanupCustomRendererCache();
    setResolvedOptionRenderer(void 0);
  }, {
    defer: false
  }));
  createEffect(() => {
    const ready = isElementReady();
    const renderer = resolvedOptionRenderer();
    if (!ready) return;
    safeCall((el) => {
      el.optionRenderer = renderer;
    });
  });
  createEffect(() => {
    const ready = isElementReady();
    const classMap = rawProps.classMap;
    if (!ready) return;
    safeCall((el) => {
      el.classMap = classMap;
    });
  });
  createEffect(() => {
    var _a;
    const items = rawProps.items;
    const groups = rawProps.groupedItems;
    const totalItems = (groups == null ? void 0 : groups.length) ? groups.reduce((count, group) => count + group.options.length, 0) : (items == null ? void 0 : items.length) ?? 0;
    for (const [index, entry] of customRendererCache.entries()) {
      if (index >= totalItems) {
        (_a = entry.dispose) == null ? void 0 : _a.call(entry);
        entry.container.remove();
        customRendererCache.delete(index);
      }
    }
  });
  createEffect(() => {
    var _a;
    const totalGroups = ((_a = rawProps.groupedItems) == null ? void 0 : _a.length) ?? 0;
    for (const [index, entry] of groupHeaderRoots.entries()) {
      if (index >= totalGroups) {
        entry.dispose();
        entry.container.remove();
        groupHeaderRoots.delete(index);
      }
    }
  });
  createEffect(() => {
    if (!isElementReady()) return;
    safeCall((el) => syncItems(el));
  });
  createEffect(() => {
    const ready = isElementReady();
    const renderer = rawProps.groupHeaderRenderer;
    if (!ready) return;
    safeCall((el) => {
      cleanupGroupHeaderRenderers();
      if (!renderer) {
        el.groupHeaderRenderer = void 0;
        return;
      }
      el.groupHeaderRenderer = (group, index) => {
        const previous = groupHeaderRoots.get(index);
        previous == null ? void 0 : previous.dispose();
        previous == null ? void 0 : previous.container.remove();
        const container = document.createElement("div");
        const dispose = render(() => renderer(group, index), container);
        groupHeaderRoots.set(index, {
          container,
          dispose
        });
        return container;
      };
    });
  });
  createEffect(() => {
    const ready = isElementReady();
    const placement = rawProps.placement ?? props.placement;
    if (!ready || !selectRef) return;
    if (placement) {
      selectRef.setAttribute("placement", placement);
    }
  });
  createEffect(() => {
    const ready = isElementReady();
    const value = currentValue();
    if (!ready || value === void 0) return;
    safeCall((el) => {
      var _a, _b;
      const currentSelected = ((_a = el.getSelectedValues) == null ? void 0 : _a.call(el)) ?? [];
      const nextValues = toArrayValue(value);
      const hasChanged = currentSelected.length !== nextValues.length || !currentSelected.every((selectedValue, index) => selectedValue === nextValues[index]);
      if (hasChanged) {
        (_b = el.setSelectedValues) == null ? void 0 : _b.call(el, nextValues);
      }
    });
  });
  createEffect(() => {
    const ready = isElementReady();
    if (!ready) return;
    safeCall((el) => {
      var _a, _b;
      (_a = el.updateConfig) == null ? void 0 : _a.call(el, {
        searchable: rawProps.searchable ?? props.searchable,
        placeholder: rawProps.placeholder,
        enabled: !(rawProps.disabled ?? props.disabled),
        virtualize: rawProps.virtualized ?? props.virtualized,
        dropdownPlacement: {
          mode: resolvePlacementMode()
        },
        direction: rawProps.direction,
        selection: {
          ...rawProps.selectionConfig ?? {},
          mode: rawProps.multiple ?? props.multiple ? "multi" : "single",
          maxSelections: rawProps.maxSelections,
          removeButtonIcon: rawProps.removeButtonIcon,
          disabledOptionBehavior: rawProps.disabledOptionBehavior,
          showSelectedIndicator: rawProps.showSelectedIndicator ?? props.showSelectedIndicator
        },
        multiSelectDisplay: rawProps.multiSelectDisplay,
        ...rawProps.scrollToSelected !== void 0 ? {
          scrollToSelected: {
            enabled: true,
            ...rawProps.scrollToSelected
          }
        } : {},
        infiniteScroll: {
          enabled: rawProps.infiniteScroll ?? props.infiniteScroll,
          pageSize: rawProps.pageSize ?? props.pageSize
        },
        styles: rawProps.styles,
        expandable: {
          enabled: rawProps.expandable
        },
        clearControl: {
          enabled: rawProps.clearable ?? props.clearable,
          clearSelection: rawProps.clearSelectionOnClear ?? props.clearSelectionOnClear,
          clearSearch: rawProps.clearSearchOnClear ?? props.clearSearchOnClear,
          ariaLabel: rawProps.clearAriaLabel,
          icon: rawProps.clearIcon
        },
        tracking: {
          enabled: rawProps.trackingEnabled ?? props.trackingEnabled,
          events: rawProps.trackEvents ?? props.trackEvents,
          styling: rawProps.trackStyling ?? props.trackStyling,
          limitations: rawProps.trackLimitations ?? props.trackLimitations,
          emitDiagnostics: rawProps.emitDiagnostics ?? props.emitDiagnostics,
          maxEntries: rawProps.trackingMaxEntries ?? props.trackingMaxEntries
        },
        limitations: {
          policies: rawProps.limitationPolicies,
          autoMitigateRuntimeModeSwitch: rawProps.autoMitigateRuntimeModeSwitch ?? props.autoMitigateRuntimeModeSwitch
        }
      });
      if (rawProps.config) {
        (_b = el.updateConfig) == null ? void 0 : _b.call(el, rawProps.config);
      }
    });
  });
  const waitForUpgrade = async () => {
    if (typeof window === "undefined") return;
    if (!customElements.get("enhanced-select")) {
      await import("@smilodon/core");
    }
    if (!selectRef) return;
    try {
      await customElements.whenDefined("enhanced-select");
    } catch {
    }
    for (let index = 0; index < 5; index += 1) {
      if (selectRef && typeof selectRef.setItems === "function") {
        setIsElementReady(true);
        if (resolvedOptionRenderer()) {
          selectRef.optionRenderer = resolvedOptionRenderer();
        }
        if (rawProps.classMap) {
          selectRef.classMap = rawProps.classMap;
        }
        return;
      }
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
    setIsElementReady(Boolean(selectRef && typeof selectRef.setItems === "function"));
    if (selectRef && resolvedOptionRenderer()) {
      selectRef.optionRenderer = resolvedOptionRenderer();
    }
    if (selectRef && rawProps.classMap) {
      selectRef.classMap = rawProps.classMap;
    }
  };
  const handleSelect = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onSelect) == null ? void 0 : _a.call(rawProps, customEvent.detail.item, customEvent.detail.index);
  };
  const handleChange = (event) => {
    var _a;
    const customEvent = event;
    const values = customEvent.detail.selectedValues;
    const nextValue = rawProps.multiple ?? props.multiple ? values : values[0] ?? "";
    if (!isControlled()) {
      setInternalValue(nextValue);
    }
    (_a = rawProps.onChange) == null ? void 0 : _a.call(rawProps, nextValue, customEvent.detail.selectedItems);
  };
  const handleSearch = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onSearch) == null ? void 0 : _a.call(rawProps, customEvent.detail.query);
  };
  const handleLoadMore = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onLoadMore) == null ? void 0 : _a.call(rawProps, customEvent.detail.page);
  };
  const handleCreate = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onCreate) == null ? void 0 : _a.call(rawProps, customEvent.detail.value);
  };
  const handleClear = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onClear) == null ? void 0 : _a.call(rawProps, {
      clearedSelection: customEvent.detail.clearedSelection,
      clearedSearch: customEvent.detail.clearedSearch
    });
  };
  const handleDiagnostic = (event) => {
    var _a;
    const customEvent = event;
    (_a = rawProps.onDiagnostic) == null ? void 0 : _a.call(rawProps, customEvent.detail);
  };
  const handleEmptyStateChange = (event) => {
    var _a;
    const context = event.detail.context;
    setEmptyStateContext(context);
    (_a = rawProps.onEmptyStateChange) == null ? void 0 : _a.call(rawProps, context);
  };
  const handleOpen = () => {
    var _a;
    return (_a = rawProps.onOpen) == null ? void 0 : _a.call(rawProps);
  };
  const handleClose = () => {
    var _a;
    return (_a = rawProps.onClose) == null ? void 0 : _a.call(rawProps);
  };
  const handle = {
    focus: () => selectRef == null ? void 0 : selectRef.focus(),
    open: () => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.open) == null ? void 0 : _a.call(selectRef);
    },
    close: () => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.close) == null ? void 0 : _a.call(selectRef);
    },
    getSelectedItems: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.getSelectedItems) == null ? void 0 : _a.call(selectRef)) ?? [];
    },
    getSelectedValues: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.getSelectedValues) == null ? void 0 : _a.call(selectRef)) ?? [];
    },
    setItems: (items) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.setItems) == null ? void 0 : _a.call(selectRef, items);
    },
    setGroupedItems: (groups) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.setGroupedItems) == null ? void 0 : _a.call(selectRef, groups);
    },
    clear: () => {
      var _a, _b;
      (_a = selectRef == null ? void 0 : selectRef.setSelectedValues) == null ? void 0 : _a.call(selectRef, []);
      if (!isControlled()) {
        setInternalValue(rawProps.multiple ?? props.multiple ? [] : "");
      }
      (_b = rawProps.onChange) == null ? void 0 : _b.call(rawProps, rawProps.multiple ?? props.multiple ? [] : "", []);
    },
    clearSearch: () => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.clearSearch) == null ? void 0 : _a.call(selectRef);
    },
    updateConfig: (config) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.updateConfig) == null ? void 0 : _a.call(selectRef, config);
    },
    setError: (message) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.setError) == null ? void 0 : _a.call(selectRef, message);
    },
    clearError: () => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.clearError) == null ? void 0 : _a.call(selectRef);
    },
    setRequired: (required) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.setRequired) == null ? void 0 : _a.call(selectRef, required);
    },
    validate: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.validate) == null ? void 0 : _a.call(selectRef)) ?? true;
    },
    getCapabilities: () => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.getCapabilities) == null ? void 0 : _a.call(selectRef);
    },
    getKnownLimitations: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.getKnownLimitations) == null ? void 0 : _a.call(selectRef)) ?? [];
    },
    getTrackingSnapshot: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.getTrackingSnapshot) == null ? void 0 : _a.call(selectRef)) ?? {
        events: [],
        styles: [],
        limitations: []
      };
    },
    clearTracking: (source) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.clearTracking) == null ? void 0 : _a.call(selectRef, source);
    },
    setLimitationPolicies: (policies) => {
      var _a;
      return (_a = selectRef == null ? void 0 : selectRef.setLimitationPolicies) == null ? void 0 : _a.call(selectRef, policies);
    },
    getEmptyStateContext: () => {
      var _a;
      return ((_a = selectRef == null ? void 0 : selectRef.getEmptyStateContext) == null ? void 0 : _a.call(selectRef)) ?? null;
    }
  };
  onMount(async () => {
    var _a, _b, _c;
    selectRef = selectContainer == null ? void 0 : selectContainer.querySelector("enhanced-select");
    await waitForUpgrade();
    if (!selectRef || !isElementReady()) return;
    (_a = props.ref) == null ? void 0 : _a.call(props, handle);
    syncItems(selectRef);
    const initialValues = toArrayValue(currentValue());
    if (initialValues.length) {
      (_b = selectRef.setSelectedValues) == null ? void 0 : _b.call(selectRef, initialValues);
    }
    selectRef.addEventListener("select", handleSelect);
    selectRef.addEventListener("change", handleChange);
    selectRef.addEventListener("open", handleOpen);
    selectRef.addEventListener("close", handleClose);
    selectRef.addEventListener("search", handleSearch);
    selectRef.addEventListener("loadMore", handleLoadMore);
    selectRef.addEventListener("create", handleCreate);
    selectRef.addEventListener("clear", handleClear);
    selectRef.addEventListener("diagnostic", handleDiagnostic);
    selectRef.addEventListener("emptyStateChange", handleEmptyStateChange);
    setEmptyStateContext(((_c = selectRef.getEmptyStateContext) == null ? void 0 : _c.call(selectRef)) ?? null);
  });
  onCleanup(() => {
    cleanupCustomRendererCache();
    cleanupGroupHeaderRenderers();
    if (!selectRef) return;
    selectRef.removeEventListener("select", handleSelect);
    selectRef.removeEventListener("change", handleChange);
    selectRef.removeEventListener("open", handleOpen);
    selectRef.removeEventListener("close", handleClose);
    selectRef.removeEventListener("search", handleSearch);
    selectRef.removeEventListener("loadMore", handleLoadMore);
    selectRef.removeEventListener("create", handleCreate);
    selectRef.removeEventListener("clear", handleClear);
    selectRef.removeEventListener("diagnostic", handleDiagnostic);
    selectRef.removeEventListener("emptyStateChange", handleEmptyStateChange);
  });
  return (() => {
    var _el$ = _tmpl$(), _el$2 = _el$.firstChild;
    use((element) => {
      selectContainer = element ?? void 0;
    }, _el$);
    _el$2._$owner = getOwner();
    insert(_el$2, (() => {
      var _c$ = memo(() => rawProps.loadingIcon != null);
      return () => _c$() && (() => {
        var _el$3 = _tmpl$2();
        insert(_el$3, () => rawProps.loadingIcon);
        return _el$3;
      })();
    })(), null);
    insert(_el$2, (() => {
      var _c$2 = memo(() => rawProps.loadingContent != null);
      return () => _c$2() && (() => {
        var _el$4 = _tmpl$3();
        insert(_el$4, () => rawProps.loadingContent);
        return _el$4;
      })();
    })(), null);
    insert(_el$2, (() => {
      var _c$3 = memo(() => renderedEmptyState() != null);
      return () => _c$3() && (() => {
        var _el$5 = _tmpl$4();
        insert(_el$5, renderedEmptyState);
        return _el$5;
      })();
    })(), null);
    effect((_p$) => {
      var _v$ = rawProps.class ?? rawProps.className, _v$2 = rawProps.style, _v$3 = rawProps.direction;
      _v$ !== _p$.e && className(_el$2, _p$.e = _v$);
      _p$.t = style(_el$2, _v$2, _p$.t);
      _v$3 !== _p$.a && (_el$2.dir = _p$.a = _v$3);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0
    });
    return _el$;
  })();
}
export {
  Select,
  configureSelect,
  Select as default,
  resetSelectConfig,
  selectConfig
};
//# sourceMappingURL=index.js.map
