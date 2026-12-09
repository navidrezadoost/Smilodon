import { configureSelect, resetSelectConfig, selectConfig } from "@smilodon/core";
function normalizeGroupedItems(groups) {
  if (!groups) return void 0;
  return groups.map((group) => ({
    label: group.group,
    options: group.items
  }));
}
function applyConfig(select, options) {
  var _a, _b;
  (_a = select.updateConfig) == null ? void 0 : _a.call(select, {
    searchable: options.searchable ?? false,
    placeholder: options.placeholder,
    enabled: !(options.disabled ?? false),
    virtualize: options.virtualized ?? false,
    direction: options.direction,
    dropdownPlacement: {
      mode: options.placement ?? "auto"
    },
    selection: {
      ...options.selectionConfig ?? {},
      mode: options.multiple ? "multi" : "single",
      maxSelections: options.maxSelections,
      removeButtonIcon: options.removeButtonIcon,
      disabledOptionBehavior: options.disabledOptionBehavior,
      showSelectedIndicator: options.showSelectedIndicator
    },
    multiSelectDisplay: options.multiSelectDisplay,
    ...options.scrollToSelected !== void 0 ? {
      scrollToSelected: { enabled: true, ...options.scrollToSelected }
    } : {},
    infiniteScroll: {
      enabled: options.infiniteScroll ?? false,
      pageSize: options.pageSize
    },
    styles: options.styles,
    clearControl: {
      enabled: options.clearable === true,
      clearSelection: options.clearSelectionOnClear ?? true,
      clearSearch: options.clearSearchOnClear ?? true,
      ariaLabel: options.clearAriaLabel,
      icon: options.clearIcon
    },
    tracking: {
      enabled: options.trackingEnabled ?? false,
      events: options.trackEvents ?? true,
      styling: options.trackStyling ?? true,
      limitations: options.trackLimitations ?? true,
      emitDiagnostics: options.emitDiagnostics ?? false,
      maxEntries: options.trackingMaxEntries ?? 200
    },
    limitations: {
      policies: options.limitationPolicies,
      autoMitigateRuntimeModeSwitch: options.autoMitigateRuntimeModeSwitch ?? true
    }
  });
  if (options.config) {
    (_b = select.updateConfig) == null ? void 0 : _b.call(select, options.config);
  }
}
function createSelect(options) {
  const select = document.createElement("enhanced-select");
  if (options.placeholder) select.setAttribute("placeholder", options.placeholder);
  if (options.disabled) select.setAttribute("disabled", "");
  if (options.required) select.setAttribute("required", "");
  if (options.error) select.setAttribute("error", "");
  if (options.searchable) select.setAttribute("searchable", "");
  if (options.multiple) select.setAttribute("multiple", "");
  if (options.virtualized) select.setAttribute("virtualized", "");
  if (options.infiniteScroll) select.setAttribute("infinite-scroll", "");
  if (options.pageSize) select.setAttribute("page-size", String(options.pageSize));
  if (options.maxSelections) select.setAttribute("max-selections", String(options.maxSelections));
  if (options.placement) select.setAttribute("placement", options.placement);
  if (options.direction) select.setAttribute("dir", options.direction);
  if (options.className) {
    select.className = options.className;
  }
  if (options.style) {
    Object.assign(select.style, options.style);
  }
  if (options.items) {
    select.setItems(options.items);
  }
  if (options.groupedItems) {
    select.setGroupedItems(normalizeGroupedItems(options.groupedItems));
  }
  if (options.value !== void 0) {
    const values = Array.isArray(options.value) ? options.value : [options.value];
    select.setSelectedValues(values);
  }
  if (options.onChange) {
    select.addEventListener("change", (e) => {
      const event = e;
      const { selectedItems, selectedValues } = event.detail;
      const value = options.multiple ? selectedValues : selectedValues[0];
      options.onChange(value, selectedItems);
    });
  }
  if (options.onSelect) {
    select.addEventListener("select", (e) => {
      const event = e;
      options.onSelect(event.detail.item, event.detail.index);
    });
  }
  if (options.onOpen) {
    select.addEventListener("open", options.onOpen);
  }
  if (options.onClose) {
    select.addEventListener("close", options.onClose);
  }
  if (options.onSearch) {
    select.addEventListener("search", (e) => {
      const event = e;
      options.onSearch(event.detail.query);
    });
  }
  if (options.onLoadMore) {
    select.addEventListener("loadMore", (e) => {
      const event = e;
      options.onLoadMore(event.detail.page);
    });
  }
  if (options.onCreate) {
    select.addEventListener("create", (e) => {
      const event = e;
      options.onCreate(event.detail.value);
    });
  }
  if (options.onClear) {
    select.addEventListener("clear", (e) => {
      var _a, _b;
      const event = e;
      options.onClear({
        clearedSelection: !!((_a = event.detail) == null ? void 0 : _a.clearedSelection),
        clearedSearch: !!((_b = event.detail) == null ? void 0 : _b.clearedSearch)
      });
    });
  }
  if (options.onDiagnostic) {
    select.addEventListener("diagnostic", (e) => {
      const event = e;
      options.onDiagnostic(event.detail);
    });
  }
  applyConfig(select, options);
  return select;
}
function initSelect(element, options) {
  const select = element;
  if (options.items) {
    select.setItems(options.items);
  }
  if (options.groupedItems) {
    select.setGroupedItems(normalizeGroupedItems(options.groupedItems));
  }
  if (options.value !== void 0) {
    const values = Array.isArray(options.value) ? options.value : [options.value];
    select.setSelectedValues(values);
  }
  if (options.multiple) {
    element.setAttribute("multiple", "");
  } else {
    element.removeAttribute("multiple");
  }
  applyConfig(select, options);
}
function getValue(element) {
  var _a;
  const select = element;
  const values = ((_a = select.getSelectedValues) == null ? void 0 : _a.call(select)) || [];
  const multiple = element.hasAttribute("multiple");
  return multiple ? values : values[0];
}
function setValue(element, value) {
  var _a;
  const select = element;
  const values = Array.isArray(value) ? value : [value];
  (_a = select.setSelectedValues) == null ? void 0 : _a.call(select, values);
}
function clear(element) {
  var _a, _b;
  const select = element;
  ((_a = select.clear) == null ? void 0 : _a.call(select)) ?? ((_b = select.setSelectedValues) == null ? void 0 : _b.call(select, []));
}
function clearSearch(element) {
  var _a;
  const select = element;
  (_a = select.clearSearch) == null ? void 0 : _a.call(select);
}
function open(element) {
  var _a;
  const select = element;
  (_a = select.open) == null ? void 0 : _a.call(select);
}
function close(element) {
  var _a;
  const select = element;
  (_a = select.close) == null ? void 0 : _a.call(select);
}
function setItems(element, items) {
  var _a;
  const select = element;
  (_a = select.setItems) == null ? void 0 : _a.call(select, items);
}
function setGroupedItems(element, groups) {
  var _a;
  const select = element;
  (_a = select.setGroupedItems) == null ? void 0 : _a.call(select, groups);
}
function getSelectedItems(element) {
  var _a;
  const select = element;
  return ((_a = select.getSelectedItems) == null ? void 0 : _a.call(select)) || [];
}
function updateConfig(element, config) {
  var _a;
  const select = element;
  (_a = select.updateConfig) == null ? void 0 : _a.call(select, config);
}
function setError(element, message) {
  var _a;
  const select = element;
  (_a = select.setError) == null ? void 0 : _a.call(select, message);
}
function clearError(element) {
  var _a;
  const select = element;
  (_a = select.clearError) == null ? void 0 : _a.call(select);
}
function setRequired(element, required) {
  var _a;
  const select = element;
  (_a = select.setRequired) == null ? void 0 : _a.call(select, required);
}
function validate(element) {
  var _a;
  const select = element;
  return ((_a = select.validate) == null ? void 0 : _a.call(select)) ?? true;
}
function getCapabilities(element) {
  var _a;
  const select = element;
  return (_a = select.getCapabilities) == null ? void 0 : _a.call(select);
}
function getKnownLimitations(element) {
  var _a;
  const select = element;
  return ((_a = select.getKnownLimitations) == null ? void 0 : _a.call(select)) || [];
}
function getTrackingSnapshot(element) {
  var _a;
  const select = element;
  return ((_a = select.getTrackingSnapshot) == null ? void 0 : _a.call(select)) || { events: [], styles: [], limitations: [] };
}
function clearTracking(element, source) {
  var _a;
  const select = element;
  (_a = select.clearTracking) == null ? void 0 : _a.call(select, source);
}
function setLimitationPolicies(element, policies) {
  var _a;
  const select = element;
  (_a = select.setLimitationPolicies) == null ? void 0 : _a.call(select, policies);
}
export {
  clear,
  clearError,
  clearSearch,
  clearTracking,
  close,
  configureSelect,
  createSelect,
  getCapabilities,
  getKnownLimitations,
  getSelectedItems,
  getTrackingSnapshot,
  getValue,
  initSelect,
  open,
  resetSelectConfig,
  selectConfig,
  setError,
  setGroupedItems,
  setItems,
  setLimitationPolicies,
  setRequired,
  setValue,
  updateConfig,
  validate
};
//# sourceMappingURL=index.mjs.map
