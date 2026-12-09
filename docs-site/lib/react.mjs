"use client";
import { jsx, Fragment } from "react/jsx-runtime";
import React, { forwardRef, useState, useRef, useMemo, useCallback, useEffect, useImperativeHandle } from "react";
import { createRoot } from "react-dom/client";
import { flushSync, createPortal } from "react-dom";
import { configureSelect, resetSelectConfig, selectConfig } from "@smilodon/core";
const DEFAULT_DATA_LOADING_CONFIG = {
  protocol: "legacy",
  searchMode: "local",
  paginationMode: "page",
  firstPage: 1,
  minSearchCharacters: 0
};
function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function areSemanticallyEqual(left, right, seen = /* @__PURE__ */ new WeakMap()) {
  var _a;
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const leftArray = Array.isArray(left);
  const rightArray = Array.isArray(right);
  if (leftArray !== rightArray) return false;
  if (!leftArray && (!isPlainRecord(left) || !isPlainRecord(right))) return false;
  if (leftArray && !Array.isArray(right)) return false;
  if (leftArray && rightArray && left.length !== right.length) return false;
  const leftPrototype = Object.getPrototypeOf(left);
  const rightPrototype = Object.getPrototypeOf(right);
  if (leftPrototype !== rightPrototype && !(isPlainRecord(left) && isPlainRecord(right))) return false;
  const prior = (_a = seen.get(left)) == null ? void 0 : _a.get(right);
  if (prior !== void 0) return prior;
  let rightPairs = seen.get(left);
  if (!rightPairs) {
    rightPairs = /* @__PURE__ */ new WeakMap();
    seen.set(left, rightPairs);
  }
  rightPairs.set(right, true);
  const enumerableKeys = (value) => Reflect.ownKeys(value).filter((key) => {
    var _a2;
    return (_a2 = Object.getOwnPropertyDescriptor(value, key)) == null ? void 0 : _a2.enumerable;
  });
  const leftKeys = enumerableKeys(left);
  const rightKeys = enumerableKeys(right);
  const rightKeySet = new Set(rightKeys);
  if (leftKeys.length !== rightKeys.length) {
    rightPairs.set(right, false);
    return false;
  }
  for (const key of leftKeys) {
    if (!rightKeySet.has(key)) {
      rightPairs.set(right, false);
      return false;
    }
    const leftDescriptor = Object.getOwnPropertyDescriptor(left, key);
    const rightDescriptor = Object.getOwnPropertyDescriptor(right, key);
    if ("value" in leftDescriptor !== "value" in rightDescriptor) {
      rightPairs.set(right, false);
      return false;
    }
    if ("value" in leftDescriptor) {
      if (!areSemanticallyEqual(leftDescriptor.value, rightDescriptor.value, seen)) {
        rightPairs.set(right, false);
        return false;
      }
    } else if (leftDescriptor.get !== rightDescriptor.get || leftDescriptor.set !== rightDescriptor.set) {
      rightPairs.set(right, false);
      return false;
    }
  }
  return true;
}
const EMPTY_ITEMS = [];
function isBusyToken(value) {
  return value === true || value === "true";
}
function composeBusyToken(consumerValue, externalBusy) {
  if (externalBusy || isBusyToken(consumerValue)) return "true";
  if (consumerValue === false || consumerValue === "false") return consumerValue;
  return consumerValue;
}
const Select = forwardRef((props, ref) => {
  var _a, _b, _c;
  const {
    items = EMPTY_ITEMS,
    groupedItems,
    value,
    defaultValue,
    multiple = false,
    searchable = false,
    placeholder = "Select an option...",
    disabled = false,
    required = false,
    error = false,
    errorMessage,
    infiniteScroll = false,
    pageSize = 20,
    virtualized = false,
    estimatedItemHeight = 48,
    maxSelections,
    selectionConfig,
    multiSelectDisplay,
    scrollToSelected,
    styles: stylesConfig,
    config: coreConfig,
    removeButtonIcon,
    arrowIcon,
    loadingIcon,
    loadingContent,
    emptyStateRenderer,
    disabledOptionBehavior,
    showSelectedIndicator = true,
    toggleOnTriggerClick = true,
    placement = "bottom-start",
    direction,
    clearable = false,
    clearSelectionOnClear = true,
    clearSearchOnClear = true,
    clearAriaLabel,
    clearIcon,
    className,
    style,
    renderItem,
    customRenderer,
    renderValue,
    optionRenderer,
    onChange,
    onSelect,
    onOpen,
    onClose,
    onSearch,
    onLoadMore,
    onClear,
    onDiagnostic,
    onDataRequestCancel,
    onDataProjection,
    onDataLoadingConfigError,
    onEmptyStateChange,
    trackingEnabled = false,
    trackEvents = true,
    trackStyling = true,
    trackLimitations = true,
    emitDiagnostics = false,
    trackingMaxEntries = 200,
    limitationPolicies,
    autoMitigateRuntimeModeSwitch = true,
    loading = false,
    creatable = false,
    onCreate,
    classMap,
    groupHeaderRenderer,
    "aria-busy": consumerAriaBusy,
    ...hostProps
  } = props;
  const [isControlled] = useState(value !== void 0);
  const [internalValue, setInternalValue] = useState(defaultValue);
  const hasAppliedInitialValueRef = useRef(false);
  const elementRef = useRef(null);
  const coreModuleRef = useRef(null);
  const acceptedDataLoadingConfigRef = useRef({
    ...DEFAULT_DATA_LOADING_CONFIG
  });
  const configUpdateStackRef = useRef([]);
  const configUpdateInProgressRef = useRef(false);
  const queuedConfigUpdatesRef = useRef([]);
  const queuedImperativeConfigsRef = useRef([]);
  const activeListenersRef = useRef(null);
  const callbackStateRef = useRef({
    onSelect,
    onChange,
    onOpen,
    onClose,
    onSearch,
    onLoadMore,
    onClear,
    onDiagnostic,
    onDataRequestCancel,
    onDataProjection,
    onDataLoadingConfigError,
    onEmptyStateChange,
    isControlled,
    multiple
  });
  callbackStateRef.current = {
    onSelect,
    onChange,
    onOpen,
    onClose,
    onSearch,
    onLoadMore,
    onClear,
    onDiagnostic,
    onDataRequestCancel,
    onDataProjection,
    onDataLoadingConfigError,
    onEmptyStateChange,
    isControlled,
    multiple
  };
  const ariaBusyInputsRef = useRef({ consumerAriaBusy, loading });
  ariaBusyInputsRef.current = { consumerAriaBusy, loading };
  const initializingRef = useRef(true);
  const compatibilityFailureReportedRef = useRef(false);
  const unusableRef = useRef(false);
  const [acceptedProtocol, setAcceptedProtocol] = useState("legacy");
  const [isCoreModuleLoaded, setIsCoreModuleLoaded] = useState(false);
  const [isAcknowledgedQualified, setIsAcknowledgedQualified] = useState(false);
  const [isUnusable, setIsUnusable] = useState(false);
  const resolvedDropdownPlacement = useMemo(() => {
    if (placement == null ? void 0 : placement.startsWith("top")) return "top";
    return "bottom";
  }, [placement]);
  const reactRendererCache = useRef(
    /* @__PURE__ */ new Map()
  );
  const groupHeaderRendererCache = useRef(
    /* @__PURE__ */ new Map()
  );
  const areValuesEqual = useCallback(
    (nextValues, currentValues) => {
      if (nextValues.length !== currentValues.length) return false;
      return nextValues.every((value2, index) => value2 === currentValues[index]);
    },
    []
  );
  const setElementPropertyIfChanged = useCallback(
    (element, property, value2) => {
      if (element[property] !== value2) {
        element[property] = value2;
      }
    },
    []
  );
  const areClassMapsEqual = useCallback(
    (left, right) => {
      if (left === right) return true;
      if (!left || !right) return false;
      const leftKeys = Object.keys(left);
      const rightKeys = Object.keys(right);
      if (leftKeys.length !== rightKeys.length) return false;
      return leftKeys.every((key) => left[key] === right[key]);
    },
    []
  );
  const scheduleRootUnmount = useCallback((root) => {
    if (typeof queueMicrotask === "function") {
      queueMicrotask(() => root.unmount());
      return;
    }
    Promise.resolve().then(() => root.unmount());
  }, []);
  const reconcileRendererCache = useCallback((cache, renderedOptions) => {
    for (const [index, entry] of cache) {
      if (renderedOptions.contains(entry.container)) continue;
      if (cache.get(index) === entry) cache.delete(index);
      scheduleRootUnmount(entry.root);
    }
  }, [scheduleRootUnmount]);
  const customRendererRef = useRef(customRenderer ?? renderItem);
  const optionRendererRef = useRef(optionRenderer);
  const groupHeaderRendererRef = useRef(groupHeaderRenderer);
  useEffect(() => {
    customRendererRef.current = customRenderer ?? renderItem;
    optionRendererRef.current = optionRenderer;
    groupHeaderRendererRef.current = groupHeaderRenderer;
  }, [customRenderer, renderItem, optionRenderer, groupHeaderRenderer]);
  const resolvedOptionRenderer = useMemo(() => {
    if (optionRenderer) {
      return (item, index, helpers) => {
        var _a2;
        return ((_a2 = optionRendererRef.current) == null ? void 0 : _a2.call(optionRendererRef, item, index, helpers)) || document.createElement("div");
      };
    }
    const hasReactRenderer = !!(customRenderer ?? renderItem);
    if (!hasReactRenderer) return void 0;
    return (item, index, _helpers) => {
      const renderer = customRendererRef.current;
      if (!renderer) return document.createElement("div");
      let entry = reactRendererCache.current.get(index);
      if (!entry) {
        const container = document.createElement("div");
        const root = createRoot(container);
        entry = { container, root };
        reactRendererCache.current.set(index, entry);
      }
      entry.root.render(/* @__PURE__ */ jsx(Fragment, { children: renderer(item, index) }));
      return entry.container;
    };
  }, [!!optionRenderer, !!(customRenderer ?? renderItem)]);
  const resolvedGroupHeaderRenderer = useMemo(() => {
    if (!groupHeaderRenderer) return void 0;
    return (group, index) => {
      const renderer = groupHeaderRendererRef.current;
      if (!renderer) return document.createElement("div");
      let entry = groupHeaderRendererCache.current.get(index);
      if (!entry) {
        const container = document.createElement("div");
        const root = createRoot(container);
        entry = { container, root };
        groupHeaderRendererCache.current.set(index, entry);
      }
      entry.root.render(/* @__PURE__ */ jsx(Fragment, { children: renderer(group, index) }));
      return entry.container;
    };
  }, [!!groupHeaderRenderer]);
  useEffect(() => {
    return () => {
      reactRendererCache.current.forEach(
        ({ root }) => scheduleRootUnmount(root)
      );
      reactRendererCache.current.clear();
      groupHeaderRendererCache.current.forEach(
        ({ root }) => scheduleRootUnmount(root)
      );
      groupHeaderRendererCache.current.clear();
    };
  }, [scheduleRootUnmount]);
  useEffect(() => {
    if (groupHeaderRenderer) return;
    groupHeaderRendererCache.current.forEach(
      ({ root }) => scheduleRootUnmount(root)
    );
    groupHeaderRendererCache.current.clear();
  }, [groupHeaderRenderer, scheduleRootUnmount]);
  useEffect(() => {
    const frameworkRendererActive = !optionRenderer && Boolean(customRenderer ?? renderItem);
    if (frameworkRendererActive) return;
    reactRendererCache.current.forEach(({ root }) => scheduleRootUnmount(root));
    reactRendererCache.current.clear();
  }, [!!optionRenderer, !!(customRenderer ?? renderItem), scheduleRootUnmount]);
  const [isElementReady, setIsElementReady] = useState(false);
  const [globalRemoveButtonIcon, setGlobalRemoveButtonIcon] = useState();
  const [emptyStateContext, setEmptyStateContext] = useState(null);
  const [removeIconTargets, setRemoveIconTargets] = useState([]);
  const removeIconPortalKeysRef = useRef(/* @__PURE__ */ new WeakMap());
  const removeIconPortalKeySequenceRef = useRef(0);
  const warnedUnsupportedRemoveIconCoreRef = useRef(false);
  const getRemoveIconPortalKey = (target) => {
    let key = removeIconPortalKeysRef.current.get(target);
    if (!key) {
      key = `remove-icon-${removeIconPortalKeySequenceRef.current++}`;
      removeIconPortalKeysRef.current.set(target, key);
    }
    return key;
  };
  const shouldPortalRemoveIcon = multiple && removeButtonIcon != null && typeof removeButtonIcon !== "string" && typeof removeButtonIcon !== "boolean" && (selectionConfig == null ? void 0 : selectionConfig.removeButtonIcon) === void 0 && ((_a = coreConfig == null ? void 0 : coreConfig.selection) == null ? void 0 : _a.removeButtonIcon) === void 0;
  const acknowledgedRequested = acceptedProtocol === "acknowledged" || ((_b = coreConfig == null ? void 0 : coreConfig.dataLoading) == null ? void 0 : _b.protocol) === "acknowledged";
  const dataLoadingConfigured = (coreConfig == null ? void 0 : coreConfig.dataLoading) !== void 0;
  const coreFacadeRequired = acknowledgedRequested || dataLoadingConfigured;
  const isElementUsable = isElementReady && (!acknowledgedRequested || isAcknowledgedQualified) && (!coreFacadeRequired || isCoreModuleLoaded) && !isUnusable;
  useEffect(() => {
    var _a2;
    if (!isElementReady) return;
    const shadow = (_a2 = elementRef.current) == null ? void 0 : _a2.shadowRoot;
    const renderedOptions = shadow == null ? void 0 : shadow.querySelector(".options-container");
    if (!renderedOptions) return;
    let disposed = false;
    let reconciliationQueued = false;
    const reconcile = () => {
      reconciliationQueued = false;
      if (disposed) return;
      reconcileRendererCache(reactRendererCache.current, renderedOptions);
      reconcileRendererCache(groupHeaderRendererCache.current, renderedOptions);
    };
    const queueReconciliation = () => {
      if (reconciliationQueued || disposed) return;
      reconciliationQueued = true;
      if (typeof queueMicrotask === "function") {
        queueMicrotask(reconcile);
      } else {
        Promise.resolve().then(reconcile);
      }
    };
    const observer = new MutationObserver(queueReconciliation);
    observer.observe(renderedOptions, { childList: true });
    queueReconciliation();
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [isElementReady, reconcileRendererCache]);
  const markUnusable = useCallback(
    (message) => {
      if (unusableRef.current) return;
      unusableRef.current = true;
      setIsUnusable(true);
      const element = elementRef.current;
      const { consumerAriaBusy: currentConsumerBusy } = ariaBusyInputsRef.current;
      if (element) {
        if (currentConsumerBusy === void 0) element.removeAttribute("aria-busy");
        else element.setAttribute("aria-busy", String(currentConsumerBusy));
      }
      if (!compatibilityFailureReportedRef.current) {
        compatibilityFailureReportedRef.current = true;
        console.error(`[Smilodon React] ${message}`);
      }
    },
    []
  );
  const syncHostBusy = useCallback((element) => {
    const { consumerAriaBusy: currentConsumerBusy, loading: externalBusy } = ariaBusyInputsRef.current;
    if (acceptedDataLoadingConfigRef.current.protocol === "acknowledged" && !unusableRef.current) {
      const composed = composeBusyToken(currentConsumerBusy, externalBusy);
      if (composed === void 0) element.removeAttribute("aria-busy");
      else element.setAttribute("aria-busy", String(composed));
      return;
    }
    if (currentConsumerBusy === void 0) element.removeAttribute("aria-busy");
    else element.setAttribute("aria-busy", String(currentConsumerBusy));
  }, []);
  const applyInstanceConfig = useCallback(
    (element, config) => {
      if (!(element == null ? void 0 : element.updateConfig) || unusableRef.current) return;
      if (configUpdateInProgressRef.current) {
        queuedConfigUpdatesRef.current.push({ ...config });
        return;
      }
      configUpdateInProgressRef.current = true;
      const queue = [{ ...config }];
      let processed = 0;
      try {
        while (queue.length > 0 && !unusableRef.current) {
          if (processed++ >= 100) {
            queuedConfigUpdatesRef.current = [];
            markUnusable(
              "Too many reentrant configuration updates were queued; the wrapper has been stopped to avoid an unbounded update loop."
            );
            break;
          }
          const currentConfig = queue.shift();
          const module = coreModuleRef.current;
          let validation;
          if (currentConfig.dataLoading !== void 0) {
            const candidate = isPlainRecord(currentConfig.dataLoading) ? { ...acceptedDataLoadingConfigRef.current, ...currentConfig.dataLoading } : currentConfig.dataLoading;
            if (!module) {
              markUnusable(
                "The core validator is unavailable; acknowledged configuration cannot be reconciled safely."
              );
              break;
            }
            try {
              validation = module.validateDataLoadingConfig(candidate);
            } catch (error2) {
              markUnusable(
                `Core data-loading preflight failed unexpectedly: ${String(error2)}`
              );
              break;
            }
          }
          const update = { sawConfigError: false };
          configUpdateStackRef.current.push(update);
          let threw = false;
          try {
            element.updateConfig(currentConfig);
          } catch (error2) {
            threw = true;
            markUnusable(
              `Core configuration acceptance is uncertain after updateConfig() threw: ${String(error2)}`
            );
          } finally {
            configUpdateStackRef.current.pop();
          }
          if ((validation == null ? void 0 : validation.valid) && !threw) {
            if (update.sawConfigError) {
              markUnusable(
                "Core reported a data-loading configuration error for a preflight-valid candidate; the accepted protocol is uncertain."
              );
              break;
            }
            acceptedDataLoadingConfigRef.current = { ...validation.value };
            setAcceptedProtocol(validation.value.protocol);
            syncHostBusy(element);
          }
          if (queuedConfigUpdatesRef.current.length > 0) {
            queue.push(...queuedConfigUpdatesRef.current);
            queuedConfigUpdatesRef.current = [];
          }
        }
      } finally {
        configUpdateInProgressRef.current = false;
      }
    },
    [markUnusable, syncHostBusy]
  );
  const requiresAcknowledgedQualification = acceptedProtocol === "acknowledged" || ((_c = coreConfig == null ? void 0 : coreConfig.dataLoading) == null ? void 0 : _c.protocol) === "acknowledged";
  const qualifyAcknowledgedElement = useCallback(() => {
    const element = elementRef.current;
    const module = coreModuleRef.current;
    if (!element || !module || typeof customElements === "undefined") return false;
    const registered = customElements.get("enhanced-select");
    const observed = registered == null ? void 0 : registered.observedAttributes;
    const compatible = registered === module.EnhancedSelect && element.constructor === module.EnhancedSelect && Array.isArray(observed) && observed.includes("aria-busy") && typeof element.updateConfig === "function" && typeof element.startDataLoading === "function" && typeof element.getDataLoadingState === "function" && typeof element.completeDataRequest === "function";
    if (!compatible) {
      markUnusable(
        "Acknowledged data loading requires the exact peer-resolved EnhancedSelect constructor with the Phase 2F facade and aria-busy observation support."
      );
      return false;
    }
    setIsAcknowledgedQualified(true);
    return true;
  }, [markUnusable]);
  const subscribeToCoreEvents = useCallback((element) => {
    var _a2;
    const currentSubscription = activeListenersRef.current;
    if ((currentSubscription == null ? void 0 : currentSubscription.element) === element) return currentSubscription.dispose;
    currentSubscription == null ? void 0 : currentSubscription.dispose();
    const handleSelect = (event) => {
      var _a3, _b2;
      const detail = event.detail;
      (_b2 = (_a3 = callbackStateRef.current).onSelect) == null ? void 0 : _b2.call(_a3, detail.item, detail.index);
    };
    const handleChange = (event) => {
      var _a3;
      const { selectedItems, selectedValues } = event.detail;
      const callbacks = callbackStateRef.current;
      const values = selectedValues;
      const nextSingleValue = values.length > 0 ? values[0] : "";
      if (initializingRef.current) return;
      if (!callbacks.isControlled) {
        setInternalValue(callbacks.multiple ? values : nextSingleValue);
      }
      (_a3 = callbacks.onChange) == null ? void 0 : _a3.call(
        callbacks,
        callbacks.multiple ? values : nextSingleValue,
        selectedItems
      );
    };
    const handleOpen = () => {
      var _a3, _b2;
      return (_b2 = (_a3 = callbackStateRef.current).onOpen) == null ? void 0 : _b2.call(_a3);
    };
    const handleClose = () => {
      var _a3, _b2;
      return (_b2 = (_a3 = callbackStateRef.current).onClose) == null ? void 0 : _b2.call(_a3);
    };
    const handleSearch = (event) => {
      const { query, results, count, request } = event.detail;
      const callback = callbackStateRef.current.onSearch;
      if (!callback) return;
      if (request) callback(query, results, count, request);
      else callback(query, results, count);
    };
    const handleLoadMore = (event) => {
      const { page, request } = event.detail;
      const callback = callbackStateRef.current.onLoadMore;
      if (!callback) return;
      if (request) callback(page, request);
      else callback(page);
    };
    const handleClear = (event) => {
      var _a3, _b2;
      const { clearedSelection, clearedSearch } = event.detail;
      (_b2 = (_a3 = callbackStateRef.current).onClear) == null ? void 0 : _b2.call(_a3, { clearedSelection, clearedSearch });
    };
    const handleDiagnostic = (event) => {
      var _a3, _b2;
      (_b2 = (_a3 = callbackStateRef.current).onDiagnostic) == null ? void 0 : _b2.call(
        _a3,
        event.detail
      );
    };
    const handleDataRequestCancel = (event) => {
      var _a3, _b2;
      (_b2 = (_a3 = callbackStateRef.current).onDataRequestCancel) == null ? void 0 : _b2.call(
        _a3,
        event.detail
      );
    };
    const handleDataProjection = (event) => {
      var _a3, _b2;
      (_b2 = (_a3 = callbackStateRef.current).onDataProjection) == null ? void 0 : _b2.call(
        _a3,
        event.detail
      );
    };
    const handleDataLoadingConfigError = (event) => {
      var _a3, _b2;
      const activeUpdate = configUpdateStackRef.current[configUpdateStackRef.current.length - 1];
      if (activeUpdate) activeUpdate.sawConfigError = true;
      (_b2 = (_a3 = callbackStateRef.current).onDataLoadingConfigError) == null ? void 0 : _b2.call(
        _a3,
        event.detail
      );
    };
    const handleEmptyStateChange = (event) => {
      var _a3, _b2;
      const context = event.detail.context;
      setEmptyStateContext(context);
      (_b2 = (_a3 = callbackStateRef.current).onEmptyStateChange) == null ? void 0 : _b2.call(_a3, context);
    };
    const listeners = [
      ["select", handleSelect],
      ["change", handleChange],
      ["open", handleOpen],
      ["close", handleClose],
      ["search", handleSearch],
      ["loadMore", handleLoadMore],
      ["clear", handleClear],
      ["diagnostic", handleDiagnostic],
      ["dataRequestCancel", handleDataRequestCancel],
      ["dataProjection", handleDataProjection],
      ["dataLoadingConfigError", handleDataLoadingConfigError],
      ["emptyStateChange", handleEmptyStateChange]
    ];
    for (const [name, listener] of listeners) {
      element.addEventListener(name, listener);
    }
    setEmptyStateContext(
      ((_a2 = element.getEmptyStateContext) == null ? void 0 : _a2.call(element)) ?? null
    );
    const dispose = () => {
      var _a3;
      if (((_a3 = activeListenersRef.current) == null ? void 0 : _a3.dispose) === dispose) {
        activeListenersRef.current = null;
      }
      for (const [name, listener] of listeners) {
        element.removeEventListener(name, listener);
      }
    };
    activeListenersRef.current = { element, dispose };
    return dispose;
  }, []);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementReady) return;
    setElementPropertyIfChanged(
      element,
      "optionRenderer",
      resolvedOptionRenderer
    );
  }, [isElementReady, resolvedOptionRenderer, setElementPropertyIfChanged]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementReady) return;
    setElementPropertyIfChanged(
      element,
      "groupHeaderRenderer",
      resolvedGroupHeaderRenderer
    );
  }, [
    isElementReady,
    resolvedGroupHeaderRenderer,
    setElementPropertyIfChanged
  ]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementReady) return;
    if (!areClassMapsEqual(element.classMap, classMap)) {
      element.classMap = classMap;
    }
  }, [isElementReady, classMap, areClassMapsEqual]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof customElements === "undefined") return;
    let active = true;
    const existingConstructor = customElements.get("enhanced-select");
    if (existingConstructor) setIsElementReady(true);
    import("@smilodon/core").then((module) => {
      if (!active) return;
      coreModuleRef.current = module;
      setGlobalRemoveButtonIcon(module.selectConfig.getConfig().selection.removeButtonIcon);
      setIsCoreModuleLoaded(true);
      const currentConstructor = customElements.get("enhanced-select");
      if (!currentConstructor) {
        customElements.define("enhanced-select", module.EnhancedSelect);
      }
      setIsElementReady(true);
    }).catch((error2) => {
      if (!active) return;
      if (requiresAcknowledgedQualification) {
        markUnusable(`Unable to load the compatible core runtime: ${String(error2)}`);
      } else if (!customElements.get("enhanced-select")) {
        console.error(`[Smilodon React] Unable to register enhanced-select: ${String(error2)}`);
      }
    });
    return () => {
      active = false;
    };
  }, [markUnusable]);
  useEffect(() => {
    if (!isElementReady || !isCoreModuleLoaded || !requiresAcknowledgedQualification || isUnusable) return;
    qualifyAcknowledgedElement();
  }, [
    isElementReady,
    isCoreModuleLoaded,
    requiresAcknowledgedQualification,
    isUnusable,
    qualifyAcknowledgedElement
  ]);
  useEffect(() => {
    const element = elementRef.current;
    if (!(acknowledgedRequested || dataLoadingConfigured) || !isElementUsable || !element) return;
    return subscribeToCoreEvents(element);
  }, [
    acknowledgedRequested,
    dataLoadingConfigured,
    isElementUsable,
    subscribeToCoreEvents
  ]);
  useEffect(() => {
    return () => {
      var _a2;
      return (_a2 = activeListenersRef.current) == null ? void 0 : _a2.dispose();
    };
  }, []);
  const componentConfig = {
    searchable,
    placeholder,
    virtualize: virtualized,
    estimatedItemHeight,
    enabled: !disabled,
    dropdownPlacement: { mode: resolvedDropdownPlacement },
    selection: {
      ...selectionConfig,
      mode: multiple ? "multi" : "single",
      maxSelections,
      // Preserve the configured global fallback and restore it after a local
      // string prop is removed. Core ignores undefined config entries, so
      // forwarding undefined would leave the previous instance override in place.
      removeButtonIcon: typeof removeButtonIcon === "string" ? removeButtonIcon : (selectionConfig == null ? void 0 : selectionConfig.removeButtonIcon) ?? globalRemoveButtonIcon,
      disabledOptionBehavior,
      showSelectedIndicator,
      toggleOnTriggerClick
    },
    direction,
    multiSelectDisplay,
    ...scrollToSelected !== void 0 ? {
      scrollToSelected: { enabled: true, ...scrollToSelected }
    } : {},
    infiniteScroll: { enabled: infiniteScroll, pageSize },
    creatable,
    styles: stylesConfig,
    clearControl: {
      enabled: clearable,
      clearSelection: clearSelectionOnClear,
      clearSearch: clearSearchOnClear,
      ariaLabel: clearAriaLabel,
      icon: clearIcon
    },
    tracking: {
      enabled: trackingEnabled,
      events: trackEvents,
      styling: trackStyling,
      limitations: trackLimitations,
      emitDiagnostics,
      maxEntries: trackingMaxEntries
    },
    limitations: { policies: limitationPolicies, autoMitigateRuntimeModeSwitch }
  };
  const configCandidate = { component: componentConfig, core: coreConfig };
  const appliedConfigRef = useRef({ hasComponent: false, component: null, hasCore: false, core: void 0 });
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementUsable || !element.updateConfig) return;
    const previous = appliedConfigRef.current;
    const componentChanged = !previous.hasComponent || !areSemanticallyEqual(previous.component, configCandidate.component);
    const coreChanged = !previous.hasCore || !areSemanticallyEqual(previous.core, configCandidate.core);
    if (!componentChanged && !coreChanged) return;
    if (componentChanged) {
      applyInstanceConfig(element, configCandidate.component);
      if (configCandidate.core) applyInstanceConfig(element, configCandidate.core);
    } else if (coreChanged) {
      if (configCandidate.core) {
        applyInstanceConfig(element, configCandidate.core);
      } else {
        applyInstanceConfig(element, configCandidate.component);
      }
    }
    appliedConfigRef.current = {
      hasComponent: true,
      component: configCandidate.component,
      hasCore: true,
      core: configCandidate.core
    };
  });
  const sourceCandidate = groupedItems !== void 0 ? { kind: "grouped", data: groupedItems } : { kind: "items", data: items };
  const synchronizedSourceRef = useRef(null);
  useEffect(() => {
    var _a2;
    const element = elementRef.current;
    if (!element || !isElementUsable || !element.setItems) return;
    if (areSemanticallyEqual(synchronizedSourceRef.current, sourceCandidate)) return;
    if (sourceCandidate.kind === "grouped") {
      element.setGroupedItems(sourceCandidate.data);
    } else {
      const sourceItems = sourceCandidate.data;
      if (sourceItems.length > 0 && ((_a2 = sourceItems[0]) == null ? void 0 : _a2.group) !== void 0) {
        const groups = /* @__PURE__ */ new Map();
        sourceItems.forEach((item) => {
          const label = item.group ?? "Ungrouped";
          if (!groups.has(label)) groups.set(label, []);
          groups.get(label).push(item);
        });
        element.setGroupedItems(
          Array.from(groups, ([label, options]) => ({ label, options }))
        );
      } else {
        element.setItems(sourceItems);
      }
    }
    synchronizedSourceRef.current = sourceCandidate;
  });
  useEffect(() => {
    var _a2;
    const element = elementRef.current;
    if (!element || !isElementUsable || isControlled || hasAppliedInitialValueRef.current) return;
    if (internalValue === void 0) return;
    const values = Array.isArray(internalValue) ? internalValue : [internalValue];
    const currentValues = ((_a2 = element.getSelectedValues) == null ? void 0 : _a2.call(element)) || [];
    if (!areValuesEqual(values, currentValues)) element.setSelectedValues(values);
    hasAppliedInitialValueRef.current = true;
  }, [isElementUsable, isControlled, internalValue, areValuesEqual]);
  useEffect(() => {
    var _a2;
    const element = elementRef.current;
    if (!element || !isControlled || !isElementUsable || !element.setSelectedValues)
      return;
    if (value !== void 0) {
      const values = Array.isArray(value) ? value : [value];
      const currentValues = ((_a2 = element.getSelectedValues) == null ? void 0 : _a2.call(element)) || [];
      if (!areValuesEqual(values, currentValues)) {
        element.setSelectedValues(values);
      }
    }
  }, [value, isControlled, isElementUsable, areValuesEqual]);
  useEffect(() => {
    const element = elementRef.current;
    const shadow = element == null ? void 0 : element.shadowRoot;
    if (!isElementUsable || !shouldPortalRemoveIcon || !shadow) {
      setRemoveIconTargets((previous) => previous.length ? [] : previous);
      return;
    }
    if (element.getAttribute("data-smilodon-react-icon-portals") !== "isolated-v1") {
      if (!warnedUnsupportedRemoveIconCoreRef.current) {
        warnedUnsupportedRemoveIconCoreRef.current = true;
        console.error(
          "[Smilodon React] React-node removeButtonIcon requires a Core version that provides isolated React icon portal roots. Upgrade @smilodon/core to the compatible release; the adapter will not portal into Core-owned icon DOM."
        );
      }
      setRemoveIconTargets((previous) => previous.length ? [] : previous);
      return;
    }
    const observed = /* @__PURE__ */ new Set();
    let currentTargets = [];
    let disposed = false;
    const observer = new MutationObserver(() => flushSync(refresh));
    const refresh = () => {
      var _a2, _b2;
      if (disposed) return;
      const optionRoots = Array.from(shadow.querySelectorAll("select-option")).map((option) => option.shadowRoot).filter((root) => root !== null);
      const roots = [shadow, ...optionRoots];
      if (roots.length !== observed.size || roots.some((root) => !observed.has(root))) {
        observer.disconnect();
        observed.clear();
        for (const root of roots) {
          observer.observe(root, { childList: true, subtree: true });
          observed.add(root);
        }
      }
      const targets = [
        ...Array.from(shadow.querySelectorAll("[data-smilodon-react-icon-root]")),
        ...optionRoots.flatMap(
          (root) => Array.from(root.querySelectorAll("[data-smilodon-react-icon-root]"))
        )
      ];
      const targetSet = new Set(targets);
      for (const previous of currentTargets) {
        if (!targetSet.has(previous) && ((_a2 = previous.parentElement) == null ? void 0 : _a2.getAttribute("data-smilodon-icon-owner")) === "react") {
          previous.parentElement.removeAttribute("data-smilodon-icon-owner");
        }
      }
      for (const target of targets) {
        (_b2 = target.parentElement) == null ? void 0 : _b2.setAttribute("data-smilodon-icon-owner", "react");
      }
      if (targets.length === currentTargets.length && targets.every((target, index) => target === currentTargets[index])) return;
      currentTargets = targets;
      setRemoveIconTargets(targets);
    };
    refresh();
    return () => {
      var _a2;
      disposed = true;
      observer.disconnect();
      for (const target of currentTargets) {
        if (((_a2 = target.parentElement) == null ? void 0 : _a2.getAttribute("data-smilodon-icon-owner")) === "react") {
          target.parentElement.removeAttribute("data-smilodon-icon-owner");
        }
      }
    };
  }, [isElementUsable, shouldPortalRemoveIcon]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementUsable) return;
    if (error) {
      if (element.setError)
        element.setError(errorMessage || "Invalid selection");
    } else {
      if (element.clearError) element.clearError();
    }
  }, [error, errorMessage, isElementUsable]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !isElementUsable || !element.setRequired) return;
    element.setRequired(required);
  }, [required, isElementUsable]);
  useEffect(() => {
    var _a2, _b2;
    const element = elementRef.current;
    if (!element || !isElementUsable) return;
    if (isCoreModuleLoaded && queuedImperativeConfigsRef.current.length > 0) {
      const queued = queuedImperativeConfigsRef.current;
      queuedImperativeConfigsRef.current = [];
      for (const config of queued) {
        const requestsAcknowledged = acceptedDataLoadingConfigRef.current.protocol === "acknowledged" || ((_a2 = config.dataLoading) == null ? void 0 : _a2.protocol) === "acknowledged";
        if (requestsAcknowledged && !qualifyAcknowledgedElement()) break;
        if (config.dataLoading !== void 0 || requestsAcknowledged) {
          subscribeToCoreEvents(element);
        }
        applyInstanceConfig(element, config);
        if (unusableRef.current) break;
      }
    }
    initializingRef.current = false;
    syncHostBusy(element);
    if (acceptedDataLoadingConfigRef.current.protocol === "acknowledged") {
      (_b2 = element.startDataLoading) == null ? void 0 : _b2.call(element);
    }
  }, [
    isElementUsable,
    acceptedProtocol,
    acknowledgedRequested,
    loading,
    consumerAriaBusy,
    syncHostBusy,
    isCoreModuleLoaded,
    qualifyAcknowledgedElement,
    subscribeToCoreEvents,
    applyInstanceConfig
  ]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || acknowledgedRequested || dataLoadingConfigured || !isElementReady) return;
    return subscribeToCoreEvents(element);
  }, [
    acknowledgedRequested,
    dataLoadingConfigured,
    isElementReady,
    subscribeToCoreEvents
  ]);
  useImperativeHandle(ref, () => ({
    focus: () => {
      var _a2;
      const element = elementRef.current;
      const input = (_a2 = element == null ? void 0 : element.shadowRoot) == null ? void 0 : _a2.querySelector("input");
      if (input instanceof HTMLElement) {
        input.focus();
      } else {
        element == null ? void 0 : element.focus();
      }
    },
    open: () => {
      var _a2;
      (_a2 = elementRef.current) == null ? void 0 : _a2.open();
    },
    close: () => {
      var _a2;
      (_a2 = elementRef.current) == null ? void 0 : _a2.close();
    },
    getSelectedItems: () => {
      var _a2;
      return ((_a2 = elementRef.current) == null ? void 0 : _a2.getSelectedItems()) || [];
    },
    getSelectedValues: () => {
      var _a2;
      return ((_a2 = elementRef.current) == null ? void 0 : _a2.getSelectedValues()) || [];
    },
    getEmptyStateContext: () => {
      var _a2, _b2;
      return ((_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.getEmptyStateContext) == null ? void 0 : _b2.call(_a2)) ?? null;
    },
    setItems: (items2) => {
      var _a2;
      (_a2 = elementRef.current) == null ? void 0 : _a2.setItems(items2);
    },
    setGroupedItems: (groups) => {
      var _a2;
      (_a2 = elementRef.current) == null ? void 0 : _a2.setGroupedItems(groups);
    },
    refreshItemPresentation: (resolve, options) => {
      const element = elementRef.current;
      if (!(element == null ? void 0 : element.refreshItemPresentation)) {
        return Promise.resolve({ status: "unsupported", reason: "Core does not support presentation refresh" });
      }
      return element.refreshItemPresentation(resolve, options);
    },
    replaceDataSet: (dataset) => {
      const element = elementRef.current;
      if (!(element == null ? void 0 : element.replaceDataSet)) {
        return Promise.resolve({ status: "unsupported", reason: "Core does not support dataset replacement" });
      }
      return element.replaceDataSet(dataset);
    },
    clear: () => {
      var _a2;
      (_a2 = elementRef.current) == null ? void 0 : _a2.setSelectedValues([]);
      if (!isControlled) {
        setInternalValue(multiple ? [] : void 0);
      }
      onChange == null ? void 0 : onChange(multiple ? [] : "", []);
    },
    clearSearch: () => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.clearSearch) == null ? void 0 : _b2.call(_a2);
    },
    updateConfig: (config) => {
      var _a2;
      const element = elementRef.current;
      if (!element || unusableRef.current) return;
      const requestsAcknowledged = acceptedDataLoadingConfigRef.current.protocol === "acknowledged" || ((_a2 = config.dataLoading) == null ? void 0 : _a2.protocol) === "acknowledged";
      if (!isElementReady || !isCoreModuleLoaded) {
        queuedImperativeConfigsRef.current.push({ ...config });
        return;
      }
      if (requestsAcknowledged && !qualifyAcknowledgedElement()) return;
      if (config.dataLoading !== void 0 || requestsAcknowledged) {
        subscribeToCoreEvents(element);
      }
      applyInstanceConfig(element, config);
    },
    getDataLoadingState: () => {
      var _a2, _b2, _c2;
      const snapshot = (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.getDataLoadingState) == null ? void 0 : _b2.call(_a2);
      if (snapshot) return snapshot;
      return {
        status: "idle",
        connected: Boolean((_c2 = elementRef.current) == null ? void 0 : _c2.isConnected),
        busy: false,
        projectionPending: false,
        queryGeneration: 0,
        activeRequest: null,
        hasMore: false,
        nextEligiblePosition: {
          mode: "page",
          page: DEFAULT_DATA_LOADING_CONFIG.firstPage
        },
        error: null,
        resourceLimit: null
      };
    },
    completeDataRequest: (completion) => {
      var _a2, _b2;
      return ((_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.completeDataRequest) == null ? void 0 : _b2.call(_a2, completion)) ?? "unknown-request";
    },
    setError: (message) => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.setError) == null ? void 0 : _b2.call(_a2, message);
    },
    clearError: () => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.clearError) == null ? void 0 : _b2.call(_a2);
    },
    setRequired: (isRequired) => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.setRequired) == null ? void 0 : _b2.call(_a2, isRequired);
    },
    validate: () => {
      var _a2, _b2;
      return ((_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.validate) == null ? void 0 : _b2.call(_a2)) ?? true;
    },
    getCapabilities: () => {
      var _a2, _b2;
      return (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.getCapabilities) == null ? void 0 : _b2.call(_a2);
    },
    getKnownLimitations: () => {
      var _a2, _b2;
      return ((_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.getKnownLimitations) == null ? void 0 : _b2.call(_a2)) || [];
    },
    getTrackingSnapshot: () => {
      var _a2, _b2;
      return ((_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.getTrackingSnapshot) == null ? void 0 : _b2.call(_a2)) || {
        events: [],
        styles: [],
        limitations: []
      };
    },
    clearTracking: (source) => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.clearTracking) == null ? void 0 : _b2.call(_a2, source);
    },
    setLimitationPolicies: (policies) => {
      var _a2, _b2;
      (_b2 = (_a2 = elementRef.current) == null ? void 0 : _a2.setLimitationPolicies) == null ? void 0 : _b2.call(_a2, policies);
    }
  }), [
    applyInstanceConfig,
    isElementReady,
    isCoreModuleLoaded,
    qualifyAcknowledgedElement,
    subscribeToCoreEvents,
    isElementUsable,
    isControlled,
    multiple,
    onChange
  ]);
  const renderedAriaBusy = acceptedProtocol === "acknowledged" && !isUnusable ? composeBusyToken(consumerAriaBusy, loading) : consumerAriaBusy;
  const renderedEmptyState = emptyStateContext && emptyStateRenderer ? emptyStateRenderer(emptyStateContext) : null;
  return React.createElement(
    "enhanced-select",
    {
      ref: elementRef,
      ...hostProps,
      "aria-busy": renderedAriaBusy,
      "data-custom-arrow": arrowIcon != null ? "true" : void 0,
      class: className,
      dir: direction,
      style
    },
    arrowIcon != null ? React.createElement(
      "span",
      {
        slot: "arrow",
        className: "smilodon-custom-arrow",
        "aria-hidden": "true"
      },
      arrowIcon
    ) : null,
    loadingIcon != null ? React.createElement(
      "span",
      {
        slot: "loading-icon",
        className: "smilodon-loading-icon",
        "aria-hidden": "true"
      },
      loadingIcon
    ) : null,
    loadingContent != null ? React.createElement(
      "div",
      {
        slot: "loading-content",
        className: "smilodon-loading-content"
      },
      loadingContent
    ) : null,
    renderedEmptyState != null && typeof renderedEmptyState !== "boolean" ? React.createElement(
      "div",
      { slot: "empty-state", className: "smilodon-empty-state" },
      renderedEmptyState
    ) : null,
    shouldPortalRemoveIcon ? removeIconTargets.map(
      (target) => createPortal(
        React.createElement("span", { "aria-hidden": "true" }, removeButtonIcon),
        target,
        getRemoveIconPortalKey(target)
      )
    ) : null
  );
});
Select.displayName = "Select";
export {
  Select,
  configureSelect,
  resetSelectConfig,
  selectConfig
};
//# sourceMappingURL=index.js.map
