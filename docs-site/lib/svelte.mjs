import { configureSelect, resetSelectConfig, selectConfig } from "@smilodon/core";
import { createClassComponent } from "svelte/legacy";
import "svelte/internal/disclose-version";
import "svelte/internal/flags/legacy";
import * as $ from "svelte/internal/client";
import { createEventDispatcher, onMount } from "svelte";
var root = $.from_html(`<span slot="loading-icon" aria-hidden="true"><!></span>`);
var root_1 = $.from_html(`<div slot="loading-content"><!></div>`);
var root_2 = $.from_html(`<div slot="empty-state"><!></div>`);
var root_3 = $.from_html(`<enhanced-select><!> <!> <!></enhanced-select>`, 2);
function Select($$anchor, $$props) {
  if (new.target) return createClassComponent({ component: Select, ...$$anchor });
  $.push($$props, false);
  const isControlled = $.mutable_source();
  const currentValue = $.mutable_source();
  let items = $.prop($$props, "items", 28, () => []);
  let groupedItems = $.prop($$props, "groupedItems", 12, void 0);
  let value = $.prop($$props, "value", 12, void 0);
  let defaultValue = $.prop($$props, "defaultValue", 12, void 0);
  let multiple = $.prop($$props, "multiple", 12, false);
  let searchable = $.prop($$props, "searchable", 12, false);
  let placeholder = $.prop($$props, "placeholder", 12, "");
  let disabled = $.prop($$props, "disabled", 12, false);
  let required = $.prop($$props, "required", 12, false);
  let error = $.prop($$props, "error", 12, false);
  let infiniteScroll = $.prop($$props, "infiniteScroll", 12, false);
  let pageSize = $.prop($$props, "pageSize", 12, 50);
  let virtualized = $.prop($$props, "virtualized", 12, true);
  let maxSelections = $.prop($$props, "maxSelections", 12, void 0);
  let selectionConfig = $.prop($$props, "selectionConfig", 12, void 0);
  let multiSelectDisplay = $.prop($$props, "multiSelectDisplay", 12, void 0);
  let scrollToSelected = $.prop($$props, "scrollToSelected", 12, void 0);
  let styles = $.prop($$props, "styles", 12, void 0);
  let config = $.prop($$props, "config", 12, void 0);
  let removeButtonIcon = $.prop($$props, "removeButtonIcon", 12, void 0);
  let disabledOptionBehavior = $.prop($$props, "disabledOptionBehavior", 12, void 0);
  let showSelectedIndicator = $.prop($$props, "showSelectedIndicator", 12, true);
  let direction = $.prop($$props, "direction", 12, void 0);
  let placement = $.prop($$props, "placement", 12, "auto");
  let className = $.prop($$props, "className", 12, "");
  let style = $.prop($$props, "style", 12, "");
  let classMap = $.prop($$props, "classMap", 12, void 0);
  let clearable = $.prop($$props, "clearable", 12, false);
  let clearSelectionOnClear = $.prop($$props, "clearSelectionOnClear", 12, true);
  let clearSearchOnClear = $.prop($$props, "clearSearchOnClear", 12, true);
  let clearAriaLabel = $.prop($$props, "clearAriaLabel", 12, "Clear selection and search");
  let clearIcon = $.prop($$props, "clearIcon", 12, "×");
  let optionRenderer = $.prop($$props, "optionRenderer", 12, void 0);
  let trackingEnabled = $.prop($$props, "trackingEnabled", 12, false);
  let trackEvents = $.prop($$props, "trackEvents", 12, true);
  let trackStyling = $.prop($$props, "trackStyling", 12, true);
  let trackLimitations = $.prop($$props, "trackLimitations", 12, true);
  let emitDiagnostics = $.prop($$props, "emitDiagnostics", 12, false);
  let trackingMaxEntries = $.prop($$props, "trackingMaxEntries", 12, 200);
  let limitationPolicies = $.prop($$props, "limitationPolicies", 12, void 0);
  let autoMitigateRuntimeModeSwitch = $.prop($$props, "autoMitigateRuntimeModeSwitch", 12, true);
  let loadingIcon = $.prop($$props, "loadingIcon", 12, void 0);
  let loadingContent = $.prop($$props, "loadingContent", 12, void 0);
  let emptyState = $.prop($$props, "emptyState", 12, void 0);
  const dispatch = createEventDispatcher();
  let selectRef = $.mutable_source();
  let nativeListenersReady = $.mutable_source(false);
  let internalValue = $.mutable_source(defaultValue());
  let emptyStateContext = $.mutable_source(null);
  const resolvedOptionRenderer = (item, index, helpers) => {
    return optionRenderer() ? optionRenderer()(item, index, helpers) : document.createElement("div");
  };
  function handleSelect(e) {
    const customEvent = e;
    const { item, index } = customEvent.detail;
    dispatch("select", { item, index });
  }
  function handleChange(e) {
    const customEvent = e;
    const { selectedItems, selectedValues } = customEvent.detail;
    const values = selectedValues;
    if (!$.get(isControlled)) {
      $.set(internalValue, multiple() ? values : values[0]);
    }
    const newValue = multiple() ? values : values[0];
    value(
      newValue
      // Update binding
    );
    dispatch("change", { value: newValue, selectedItems });
  }
  function handleOpen() {
    dispatch("open");
  }
  function handleClose() {
    dispatch("close");
  }
  function handleSearch(e) {
    const customEvent = e;
    dispatch("search", { query: customEvent.detail.query });
  }
  function handleLoadMore(e) {
    const customEvent = e;
    dispatch("loadMore", { page: customEvent.detail.page });
  }
  function handleCreate(e) {
    const customEvent = e;
    dispatch("create", { value: customEvent.detail.value });
  }
  function handleClear(e) {
    const customEvent = e;
    dispatch("clear", {
      clearedSelection: customEvent.detail.clearedSelection,
      clearedSearch: customEvent.detail.clearedSearch
    });
  }
  function handleDiagnostic(e) {
    const customEvent = e;
    dispatch("diagnostic", customEvent.detail);
  }
  function handleEmptyStateChange(e) {
    const detail = e.detail;
    $.set(emptyStateContext, detail.context);
    dispatch("emptyStateChange", detail.context);
  }
  function listenForSelectEvents(element) {
    var _a;
    $.set(selectRef, element);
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
    $.set(emptyStateContext, ((_a = element.getEmptyStateContext) == null ? void 0 : _a.call(element)) ?? null);
    $.set(nativeListenersReady, true);
    return {
      destroy() {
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
        if ($.get(selectRef) === element) $.set(selectRef, void 0);
        $.set(nativeListenersReady, false);
      }
    };
  }
  function updateConfig(inputs = {
    searchable: searchable(),
    placeholder: placeholder(),
    disabled: disabled(),
    direction: direction(),
    placement: placement(),
    selectionConfig: selectionConfig(),
    multiple: multiple(),
    maxSelections: maxSelections(),
    removeButtonIcon: removeButtonIcon(),
    disabledOptionBehavior: disabledOptionBehavior(),
    showSelectedIndicator: showSelectedIndicator(),
    multiSelectDisplay: multiSelectDisplay(),
    scrollToSelected: scrollToSelected(),
    infiniteScroll: infiniteScroll(),
    pageSize: pageSize(),
    styles: styles(),
    clearable: clearable(),
    clearSelectionOnClear: clearSelectionOnClear(),
    clearSearchOnClear: clearSearchOnClear(),
    clearAriaLabel: clearAriaLabel(),
    clearIcon: clearIcon(),
    trackingEnabled: trackingEnabled(),
    trackEvents: trackEvents(),
    trackStyling: trackStyling(),
    trackLimitations: trackLimitations(),
    emitDiagnostics: emitDiagnostics(),
    trackingMaxEntries: trackingMaxEntries(),
    limitationPolicies: limitationPolicies(),
    autoMitigateRuntimeModeSwitch: autoMitigateRuntimeModeSwitch(),
    config: config()
  }) {
    var _a, _b, _c, _d;
    if (!$.get(selectRef)) return;
    const {
      searchable: searchable2,
      placeholder: placeholder2,
      disabled: disabled2,
      direction: direction2,
      placement: placement2,
      selectionConfig: selectionConfig2,
      multiple: multiple2,
      maxSelections: maxSelections2,
      removeButtonIcon: removeButtonIcon2,
      disabledOptionBehavior: disabledOptionBehavior2,
      showSelectedIndicator: showSelectedIndicator2,
      multiSelectDisplay: multiSelectDisplay2,
      scrollToSelected: scrollToSelected2,
      infiniteScroll: infiniteScroll2,
      pageSize: pageSize2,
      styles: styles2,
      clearable: clearable2,
      clearSelectionOnClear: clearSelectionOnClear2,
      clearSearchOnClear: clearSearchOnClear2,
      clearAriaLabel: clearAriaLabel2,
      clearIcon: clearIcon2,
      trackingEnabled: trackingEnabled2,
      trackEvents: trackEvents2,
      trackStyling: trackStyling2,
      trackLimitations: trackLimitations2,
      emitDiagnostics: emitDiagnostics2,
      trackingMaxEntries: trackingMaxEntries2,
      limitationPolicies: limitationPolicies2,
      autoMitigateRuntimeModeSwitch: autoMitigateRuntimeModeSwitch2,
      config: config2
    } = inputs;
    (_b = (_a = $.get(selectRef)).updateConfig) == null ? void 0 : _b.call(_a, {
      searchable: searchable2,
      placeholder: placeholder2,
      enabled: !disabled2,
      direction: direction2,
      dropdownPlacement: { mode: placement2 },
      selection: {
        ...selectionConfig2,
        mode: multiple2 ? "multi" : "single",
        maxSelections: maxSelections2,
        removeButtonIcon: removeButtonIcon2,
        disabledOptionBehavior: disabledOptionBehavior2,
        showSelectedIndicator: showSelectedIndicator2
      },
      multiSelectDisplay: multiSelectDisplay2,
      ...scrollToSelected2 !== void 0 ? { scrollToSelected: { enabled: true, ...scrollToSelected2 } } : {},
      infiniteScroll: { enabled: infiniteScroll2, pageSize: pageSize2 },
      styles: styles2,
      clearControl: {
        enabled: clearable2,
        clearSelection: clearSelectionOnClear2,
        clearSearch: clearSearchOnClear2,
        ariaLabel: clearAriaLabel2,
        icon: clearIcon2
      },
      tracking: {
        enabled: trackingEnabled2,
        events: trackEvents2,
        styling: trackStyling2,
        limitations: trackLimitations2,
        emitDiagnostics: emitDiagnostics2,
        maxEntries: trackingMaxEntries2
      },
      limitations: { policies: limitationPolicies2, autoMitigateRuntimeModeSwitch: autoMitigateRuntimeModeSwitch2 }
    });
    if (config2) {
      (_d = (_c = $.get(selectRef)).updateConfig) == null ? void 0 : _d.call(_c, config2);
    }
  }
  onMount(async () => {
    var _a, _b;
    if (!$.get(selectRef)) return;
    await customElements.whenDefined("enhanced-select");
    if (!$.get(selectRef)) return;
    const element = $.get(selectRef);
    if (placeholder()) element.setAttribute("placeholder", placeholder());
    if (disabled()) element.setAttribute("disabled", "");
    if (required()) element.setAttribute("required", "");
    if (error()) element.setAttribute("error", "");
    if (searchable()) element.setAttribute("searchable", "");
    if (multiple()) element.setAttribute("multiple", "");
    if (virtualized()) element.setAttribute("virtualized", "");
    if (infiniteScroll()) element.setAttribute("infinite-scroll", "");
    if (pageSize()) element.setAttribute("page-size", String(pageSize()));
    if (maxSelections()) element.setAttribute("max-selections", String(maxSelections()));
    if (placement()) element.setAttribute("placement", placement());
    if (direction()) element.setAttribute("dir", direction());
    if (optionRenderer()) {
      element.optionRenderer = resolvedOptionRenderer;
    }
    if ((_a = items()) == null ? void 0 : _a.length) {
      const first = items()[0];
      if (first && first.group !== void 0) {
        const map = /* @__PURE__ */ new Map();
        items().forEach((it) => {
          const g = it.group ?? "Ungrouped";
          if (!map.has(g)) map.set(g, []);
          map.get(g).push(it);
        });
        const groups = Array.from(map.entries()).map(([label, options]) => ({ label, options }));
        element.setGroupedItems(groups);
      } else {
        element.setItems(items());
      }
    }
    if ((_b = groupedItems()) == null ? void 0 : _b.length) {
      element.setGroupedItems(groupedItems());
    }
    if ($.get(currentValue) !== void 0) {
      const values = Array.isArray($.get(currentValue)) ? $.get(currentValue) : [$.get(currentValue)];
      element.setSelectedValues(values);
    }
    updateConfig();
  });
  function open() {
    var _a;
    if (typeof ((_a = $.get(selectRef)) == null ? void 0 : _a.open) === "function") {
      $.get(selectRef).open();
    }
  }
  function close() {
    var _a;
    if (typeof ((_a = $.get(selectRef)) == null ? void 0 : _a.close) === "function") {
      $.get(selectRef).close();
    }
  }
  function focus() {
    var _a;
    if (typeof ((_a = $.get(selectRef)) == null ? void 0 : _a.focus) === "function") {
      $.get(selectRef).focus();
    }
  }
  function setItems(newItems) {
    var _a;
    (_a = $.get(selectRef)) == null ? void 0 : _a.setItems(newItems);
  }
  function setGroupedItems(groups) {
    var _a;
    (_a = $.get(selectRef)) == null ? void 0 : _a.setGroupedItems(groups);
  }
  function clear() {
    var _a;
    (_a = $.get(selectRef)) == null ? void 0 : _a.setSelectedValues([]);
    if (!$.get(isControlled)) {
      $.set(internalValue, multiple() ? [] : void 0);
    }
    const newValue = multiple() ? [] : "";
    value(newValue);
    dispatch("change", { value: newValue, selectedItems: [] });
  }
  function clearSearch() {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.clearSearch) == null ? void 0 : _b.call(_a);
  }
  function updateCoreConfig(nextConfig) {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.updateConfig) == null ? void 0 : _b.call(_a, nextConfig);
  }
  function setError(message) {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.setError) == null ? void 0 : _b.call(_a, message);
  }
  function clearError() {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.clearError) == null ? void 0 : _b.call(_a);
  }
  function setRequiredState(isRequired) {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.setRequired) == null ? void 0 : _b.call(_a, isRequired);
  }
  function validate() {
    var _a, _b;
    return ((_b = (_a = $.get(selectRef)) == null ? void 0 : _a.validate) == null ? void 0 : _b.call(_a)) ?? true;
  }
  function getCapabilities() {
    var _a, _b;
    return (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.getCapabilities) == null ? void 0 : _b.call(_a);
  }
  function getEmptyStateContext() {
    var _a, _b;
    return ((_b = (_a = $.get(selectRef)) == null ? void 0 : _a.getEmptyStateContext) == null ? void 0 : _b.call(_a)) ?? null;
  }
  function getKnownLimitations() {
    var _a, _b;
    return ((_b = (_a = $.get(selectRef)) == null ? void 0 : _a.getKnownLimitations) == null ? void 0 : _b.call(_a)) || [];
  }
  function getTrackingSnapshot() {
    var _a, _b;
    return ((_b = (_a = $.get(selectRef)) == null ? void 0 : _a.getTrackingSnapshot) == null ? void 0 : _b.call(_a)) || { events: [], styles: [], limitations: [] };
  }
  function clearTracking(source) {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.clearTracking) == null ? void 0 : _b.call(_a, source);
  }
  function setLimitationPolicies(policies) {
    var _a, _b;
    (_b = (_a = $.get(selectRef)) == null ? void 0 : _a.setLimitationPolicies) == null ? void 0 : _b.call(_a, policies);
  }
  $.legacy_pre_effect(() => $.deep_read_state(value()), () => {
    $.set(isControlled, value() !== void 0);
  });
  $.legacy_pre_effect(
    () => ($.get(isControlled), $.deep_read_state(value()), $.get(internalValue)),
    () => {
      $.set(currentValue, $.get(isControlled) ? value() : $.get(internalValue));
    }
  );
  $.legacy_pre_effect(
    () => ($.get(nativeListenersReady), $.get(selectRef), $.deep_read_state(items())),
    () => {
      if ($.get(nativeListenersReady) && $.get(selectRef) && items()) {
        if (typeof $.get(selectRef).setItems === "function") {
          $.get(selectRef).setItems(items());
        }
      }
    }
  );
  $.legacy_pre_effect(
    () => ($.get(nativeListenersReady), $.get(selectRef), $.deep_read_state(groupedItems())),
    () => {
      if ($.get(nativeListenersReady) && $.get(selectRef) && groupedItems()) {
        if (typeof $.get(selectRef).setGroupedItems === "function") {
          $.get(selectRef).setGroupedItems(groupedItems());
        }
      }
    }
  );
  $.legacy_pre_effect(
    () => ($.get(nativeListenersReady), $.get(selectRef), $.get(currentValue)),
    () => {
      if ($.get(nativeListenersReady) && $.get(selectRef) && $.get(currentValue) !== void 0) {
        if (typeof $.get(selectRef).setSelectedValues === "function") {
          const values = Array.isArray($.get(currentValue)) ? $.get(currentValue) : [$.get(currentValue)];
          $.get(selectRef).setSelectedValues(values);
        }
      }
    }
  );
  $.legacy_pre_effect(
    () => ($.get(nativeListenersReady), $.get(selectRef), $.deep_read_state(placeholder()), $.deep_read_state(disabled()), $.deep_read_state(searchable()), $.deep_read_state(direction()), $.deep_read_state(multiple()), $.deep_read_state(virtualized()), $.deep_read_state(optionRenderer()), $.deep_read_state(classMap())),
    () => {
      if ($.get(nativeListenersReady) && $.get(selectRef)) {
        if (placeholder()) $.get(selectRef).setAttribute("placeholder", placeholder());
        if (disabled()) {
          $.get(selectRef).setAttribute("disabled", "");
        } else {
          $.get(selectRef).removeAttribute("disabled");
        }
        if (searchable()) {
          $.get(selectRef).setAttribute("searchable", "");
        } else {
          $.get(selectRef).removeAttribute("searchable");
        }
        if (direction()) {
          $.get(selectRef).setAttribute("dir", direction());
        } else {
          $.get(selectRef).removeAttribute("dir");
        }
        if (multiple()) {
          $.get(selectRef).setAttribute("multiple", "");
        } else {
          $.get(selectRef).removeAttribute("multiple");
        }
        if (virtualized()) {
          $.get(selectRef).setAttribute("virtualized", "");
        } else {
          $.get(selectRef).removeAttribute("virtualized");
        }
        if (optionRenderer()) {
          if ($.get(selectRef).optionRenderer !== resolvedOptionRenderer) {
            $.mutate(selectRef, $.get(selectRef).optionRenderer = resolvedOptionRenderer);
          }
        } else if ($.get(selectRef).optionRenderer === resolvedOptionRenderer) {
          $.mutate(selectRef, $.get(selectRef).optionRenderer = void 0);
        }
        $.mutate(selectRef, $.get(selectRef).classMap = classMap());
      }
    }
  );
  $.legacy_pre_effect(
    () => ($.get(nativeListenersReady), $.get(selectRef), $.deep_read_state(searchable()), $.deep_read_state(placeholder()), $.deep_read_state(disabled()), $.deep_read_state(direction()), $.deep_read_state(placement()), $.deep_read_state(selectionConfig()), $.deep_read_state(multiple()), $.deep_read_state(maxSelections()), $.deep_read_state(removeButtonIcon()), $.deep_read_state(disabledOptionBehavior()), $.deep_read_state(showSelectedIndicator()), $.deep_read_state(multiSelectDisplay()), $.deep_read_state(scrollToSelected()), $.deep_read_state(infiniteScroll()), $.deep_read_state(pageSize()), $.deep_read_state(styles()), $.deep_read_state(clearable()), $.deep_read_state(clearSelectionOnClear()), $.deep_read_state(clearSearchOnClear()), $.deep_read_state(clearAriaLabel()), $.deep_read_state(clearIcon()), $.deep_read_state(trackingEnabled()), $.deep_read_state(trackEvents()), $.deep_read_state(trackStyling()), $.deep_read_state(trackLimitations()), $.deep_read_state(emitDiagnostics()), $.deep_read_state(trackingMaxEntries()), $.deep_read_state(limitationPolicies()), $.deep_read_state(autoMitigateRuntimeModeSwitch()), $.deep_read_state(config())),
    () => {
      if ($.get(nativeListenersReady) && $.get(selectRef)) {
        updateConfig({
          searchable: searchable(),
          placeholder: placeholder(),
          disabled: disabled(),
          direction: direction(),
          placement: placement(),
          selectionConfig: selectionConfig(),
          multiple: multiple(),
          maxSelections: maxSelections(),
          removeButtonIcon: removeButtonIcon(),
          disabledOptionBehavior: disabledOptionBehavior(),
          showSelectedIndicator: showSelectedIndicator(),
          multiSelectDisplay: multiSelectDisplay(),
          scrollToSelected: scrollToSelected(),
          infiniteScroll: infiniteScroll(),
          pageSize: pageSize(),
          styles: styles(),
          clearable: clearable(),
          clearSelectionOnClear: clearSelectionOnClear(),
          clearSearchOnClear: clearSearchOnClear(),
          clearAriaLabel: clearAriaLabel(),
          clearIcon: clearIcon(),
          trackingEnabled: trackingEnabled(),
          trackEvents: trackEvents(),
          trackStyling: trackStyling(),
          trackLimitations: trackLimitations(),
          emitDiagnostics: emitDiagnostics(),
          trackingMaxEntries: trackingMaxEntries(),
          limitationPolicies: limitationPolicies(),
          autoMitigateRuntimeModeSwitch: autoMitigateRuntimeModeSwitch(),
          config: config()
        });
      }
    }
  );
  $.legacy_pre_effect_reset();
  var $$exports = {
    open,
    close,
    focus,
    setItems,
    setGroupedItems,
    clear,
    clearSearch,
    updateCoreConfig,
    setError,
    clearError,
    setRequiredState,
    validate,
    getCapabilities,
    getEmptyStateContext,
    getKnownLimitations,
    getTrackingSnapshot,
    clearTracking,
    setLimitationPolicies,
    get items() {
      return items();
    },
    set items($$value) {
      items($$value);
      $.flush();
    },
    get groupedItems() {
      return groupedItems();
    },
    set groupedItems($$value) {
      groupedItems($$value);
      $.flush();
    },
    get value() {
      return value();
    },
    set value($$value) {
      value($$value);
      $.flush();
    },
    get defaultValue() {
      return defaultValue();
    },
    set defaultValue($$value) {
      defaultValue($$value);
      $.flush();
    },
    get multiple() {
      return multiple();
    },
    set multiple($$value) {
      multiple($$value);
      $.flush();
    },
    get searchable() {
      return searchable();
    },
    set searchable($$value) {
      searchable($$value);
      $.flush();
    },
    get placeholder() {
      return placeholder();
    },
    set placeholder($$value) {
      placeholder($$value);
      $.flush();
    },
    get disabled() {
      return disabled();
    },
    set disabled($$value) {
      disabled($$value);
      $.flush();
    },
    get required() {
      return required();
    },
    set required($$value) {
      required($$value);
      $.flush();
    },
    get error() {
      return error();
    },
    set error($$value) {
      error($$value);
      $.flush();
    },
    get infiniteScroll() {
      return infiniteScroll();
    },
    set infiniteScroll($$value) {
      infiniteScroll($$value);
      $.flush();
    },
    get pageSize() {
      return pageSize();
    },
    set pageSize($$value) {
      pageSize($$value);
      $.flush();
    },
    get virtualized() {
      return virtualized();
    },
    set virtualized($$value) {
      virtualized($$value);
      $.flush();
    },
    get maxSelections() {
      return maxSelections();
    },
    set maxSelections($$value) {
      maxSelections($$value);
      $.flush();
    },
    get selectionConfig() {
      return selectionConfig();
    },
    set selectionConfig($$value) {
      selectionConfig($$value);
      $.flush();
    },
    get multiSelectDisplay() {
      return multiSelectDisplay();
    },
    set multiSelectDisplay($$value) {
      multiSelectDisplay($$value);
      $.flush();
    },
    get scrollToSelected() {
      return scrollToSelected();
    },
    set scrollToSelected($$value) {
      scrollToSelected($$value);
      $.flush();
    },
    get styles() {
      return styles();
    },
    set styles($$value) {
      styles($$value);
      $.flush();
    },
    get config() {
      return config();
    },
    set config($$value) {
      config($$value);
      $.flush();
    },
    get removeButtonIcon() {
      return removeButtonIcon();
    },
    set removeButtonIcon($$value) {
      removeButtonIcon($$value);
      $.flush();
    },
    get disabledOptionBehavior() {
      return disabledOptionBehavior();
    },
    set disabledOptionBehavior($$value) {
      disabledOptionBehavior($$value);
      $.flush();
    },
    get showSelectedIndicator() {
      return showSelectedIndicator();
    },
    set showSelectedIndicator($$value) {
      showSelectedIndicator($$value);
      $.flush();
    },
    get direction() {
      return direction();
    },
    set direction($$value) {
      direction($$value);
      $.flush();
    },
    get placement() {
      return placement();
    },
    set placement($$value) {
      placement($$value);
      $.flush();
    },
    get className() {
      return className();
    },
    set className($$value) {
      className($$value);
      $.flush();
    },
    get style() {
      return style();
    },
    set style($$value) {
      style($$value);
      $.flush();
    },
    get classMap() {
      return classMap();
    },
    set classMap($$value) {
      classMap($$value);
      $.flush();
    },
    get clearable() {
      return clearable();
    },
    set clearable($$value) {
      clearable($$value);
      $.flush();
    },
    get clearSelectionOnClear() {
      return clearSelectionOnClear();
    },
    set clearSelectionOnClear($$value) {
      clearSelectionOnClear($$value);
      $.flush();
    },
    get clearSearchOnClear() {
      return clearSearchOnClear();
    },
    set clearSearchOnClear($$value) {
      clearSearchOnClear($$value);
      $.flush();
    },
    get clearAriaLabel() {
      return clearAriaLabel();
    },
    set clearAriaLabel($$value) {
      clearAriaLabel($$value);
      $.flush();
    },
    get clearIcon() {
      return clearIcon();
    },
    set clearIcon($$value) {
      clearIcon($$value);
      $.flush();
    },
    get optionRenderer() {
      return optionRenderer();
    },
    set optionRenderer($$value) {
      optionRenderer($$value);
      $.flush();
    },
    get trackingEnabled() {
      return trackingEnabled();
    },
    set trackingEnabled($$value) {
      trackingEnabled($$value);
      $.flush();
    },
    get trackEvents() {
      return trackEvents();
    },
    set trackEvents($$value) {
      trackEvents($$value);
      $.flush();
    },
    get trackStyling() {
      return trackStyling();
    },
    set trackStyling($$value) {
      trackStyling($$value);
      $.flush();
    },
    get trackLimitations() {
      return trackLimitations();
    },
    set trackLimitations($$value) {
      trackLimitations($$value);
      $.flush();
    },
    get emitDiagnostics() {
      return emitDiagnostics();
    },
    set emitDiagnostics($$value) {
      emitDiagnostics($$value);
      $.flush();
    },
    get trackingMaxEntries() {
      return trackingMaxEntries();
    },
    set trackingMaxEntries($$value) {
      trackingMaxEntries($$value);
      $.flush();
    },
    get limitationPolicies() {
      return limitationPolicies();
    },
    set limitationPolicies($$value) {
      limitationPolicies($$value);
      $.flush();
    },
    get autoMitigateRuntimeModeSwitch() {
      return autoMitigateRuntimeModeSwitch();
    },
    set autoMitigateRuntimeModeSwitch($$value) {
      autoMitigateRuntimeModeSwitch($$value);
      $.flush();
    },
    get loadingIcon() {
      return loadingIcon();
    },
    set loadingIcon($$value) {
      loadingIcon($$value);
      $.flush();
    },
    get loadingContent() {
      return loadingContent();
    },
    set loadingContent($$value) {
      loadingContent($$value);
      $.flush();
    },
    get emptyState() {
      return emptyState();
    },
    set emptyState($$value) {
      emptyState($$value);
      $.flush();
    },
    $set: $.update_legacy_props,
    $on: ($$event_name, $$event_cb) => $.add_legacy_event_listener($$props, $$event_name, $$event_cb)
  };
  $.init();
  var enhanced_select = root_3();
  var node = $.child(enhanced_select);
  {
    var consequent = ($$anchor2) => {
      var span = root();
      var node_1 = $.child(span);
      $.snippet(node_1, loadingIcon);
      $.reset(span);
      $.append($$anchor2, span);
    };
    $.if(node, ($$render) => {
      if (loadingIcon()) $$render(consequent);
    });
  }
  var node_2 = $.sibling(node, 2);
  {
    var consequent_1 = ($$anchor2) => {
      var div = root_1();
      var node_3 = $.child(div);
      $.snippet(node_3, loadingContent);
      $.reset(div);
      $.append($$anchor2, div);
    };
    $.if(node_2, ($$render) => {
      if (loadingContent()) $$render(consequent_1);
    });
  }
  var node_4 = $.sibling(node_2, 2);
  {
    var consequent_2 = ($$anchor2) => {
      var div_1 = root_2();
      var node_5 = $.child(div_1);
      $.snippet(node_5, emptyState, () => $.get(emptyStateContext));
      $.reset(div_1);
      $.append($$anchor2, div_1);
    };
    $.if(node_4, ($$render) => {
      if ($.get(emptyStateContext) && emptyState()) $$render(consequent_2);
    });
  }
  $.reset(enhanced_select);
  $.action(enhanced_select, ($$node) => listenForSelectEvents == null ? void 0 : listenForSelectEvents($$node));
  $.bind_this(enhanced_select, ($$value) => $.set(selectRef, $$value), () => $.get(selectRef));
  $.template_effect(() => {
    $.set_class(enhanced_select, 1, $.clsx(className()));
    $.set_style(enhanced_select, style());
  });
  $.append($$anchor, enhanced_select);
  $.bind_prop($$props, "open", open);
  $.bind_prop($$props, "close", close);
  $.bind_prop($$props, "focus", focus);
  $.bind_prop($$props, "setItems", setItems);
  $.bind_prop($$props, "setGroupedItems", setGroupedItems);
  $.bind_prop($$props, "clear", clear);
  $.bind_prop($$props, "clearSearch", clearSearch);
  $.bind_prop($$props, "updateCoreConfig", updateCoreConfig);
  $.bind_prop($$props, "setError", setError);
  $.bind_prop($$props, "clearError", clearError);
  $.bind_prop($$props, "setRequiredState", setRequiredState);
  $.bind_prop($$props, "validate", validate);
  $.bind_prop($$props, "getCapabilities", getCapabilities);
  $.bind_prop($$props, "getEmptyStateContext", getEmptyStateContext);
  $.bind_prop($$props, "getKnownLimitations", getKnownLimitations);
  $.bind_prop($$props, "getTrackingSnapshot", getTrackingSnapshot);
  $.bind_prop($$props, "clearTracking", clearTracking);
  $.bind_prop($$props, "setLimitationPolicies", setLimitationPolicies);
  return $.pop($$exports);
}
export {
  Select,
  configureSelect,
  resetSelectConfig,
  selectConfig
};
//# sourceMappingURL=index.mjs.map
