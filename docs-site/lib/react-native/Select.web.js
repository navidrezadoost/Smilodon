import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, } from 'react';
import coreBundle from './generated/coreBundle.js';
function toArrayValue(value) {
    if (value === undefined)
        return [];
    return Array.isArray(value) ? value : [value];
}
async function ensureCoreLoaded() {
    if (typeof window === 'undefined')
        return;
    if (window.__smilodonReactNativeCoreLoaded || window.customElements?.get('enhanced-select')) {
        window.__smilodonReactNativeCoreLoaded = true;
        return;
    }
    const runBundle = new Function(coreBundle);
    runBundle();
    window.__smilodonReactNativeCoreLoaded = true;
    if (window.customElements?.whenDefined) {
        await window.customElements.whenDefined('enhanced-select');
    }
}
const Select = forwardRef(function Select({ items, groupedItems, value, defaultValue, multiple = false, searchable = false, placeholder, disabled = false, infiniteScroll = false, pageSize = 50, virtualized = true, maxSelections, selectionConfig, multiSelectDisplay, scrollToSelected, styles: stylesConfig, config: coreConfig, removeButtonIcon, disabledOptionBehavior, showSelectedIndicator = true, direction, clearable = false, clearSelectionOnClear = true, clearSearchOnClear = true, clearAriaLabel, clearIcon, expandable, trackingEnabled = false, trackEvents = true, trackStyling = true, trackLimitations = true, emitDiagnostics = false, trackingMaxEntries = 200, limitationPolicies, autoMitigateRuntimeModeSwitch = true, containerStyle, selectStyle, onChange, onSelect, onOpen, onClose, onSearch, onLoadMore, onCreate, onClear, onDiagnostic, }, ref) {
    const containerRef = useRef(null);
    const elementRef = useRef(null);
    const [isReady, setIsReady] = useState(false);
    const [internalValue, setInternalValue] = useState(defaultValue);
    const isControlled = value !== undefined;
    const currentValue = isControlled ? value : internalValue;
    const config = useMemo(() => ({
        searchable,
        placeholder,
        enabled: !disabled,
        virtualize: virtualized,
        direction,
        dropdownPlacement: {
            mode: 'auto',
        },
        selection: {
            ...(selectionConfig ?? {}),
            mode: multiple ? 'multi' : 'single',
            maxSelections,
            removeButtonIcon,
            disabledOptionBehavior,
            showSelectedIndicator,
        },
        multiSelectDisplay,
        ...(scrollToSelected !== undefined ? {
            scrollToSelected: { enabled: true, ...scrollToSelected },
        } : {}),
        infiniteScroll: {
            enabled: infiniteScroll,
            pageSize,
        },
        styles: stylesConfig,
        expandable: {
            enabled: expandable,
        },
        clearControl: {
            enabled: clearable,
            clearSelection: clearSelectionOnClear,
            clearSearch: clearSearchOnClear,
            ariaLabel: clearAriaLabel,
            icon: clearIcon,
        },
        tracking: {
            enabled: trackingEnabled,
            events: trackEvents,
            styling: trackStyling,
            limitations: trackLimitations,
            emitDiagnostics,
            maxEntries: trackingMaxEntries,
        },
        limitations: {
            policies: limitationPolicies,
            autoMitigateRuntimeModeSwitch,
        },
    }), [
        searchable,
        placeholder,
        disabled,
        virtualized,
        selectionConfig,
        multiSelectDisplay,
        scrollToSelected,
        stylesConfig,
        multiple,
        maxSelections,
        removeButtonIcon,
        disabledOptionBehavior,
        showSelectedIndicator,
        direction,
        infiniteScroll,
        pageSize,
        expandable,
        clearable,
        clearSelectionOnClear,
        clearSearchOnClear,
        clearAriaLabel,
        clearIcon,
        trackingEnabled,
        trackEvents,
        trackStyling,
        trackLimitations,
        emitDiagnostics,
        trackingMaxEntries,
        limitationPolicies,
        autoMitigateRuntimeModeSwitch,
    ]);
    useImperativeHandle(ref, () => ({
        open: () => elementRef.current?.open?.(),
        close: () => elementRef.current?.close?.(),
        clear: () => elementRef.current?.setSelectedValues?.([]),
        clearSearch: () => elementRef.current?.clearSearch?.(),
        getSelectedItems: () => elementRef.current?.getSelectedItems?.() ?? [],
        getSelectedValues: () => elementRef.current?.getSelectedValues?.() ?? [],
        setItems: (nextItems) => elementRef.current?.setItems?.(nextItems),
        setGroupedItems: (nextGroups) => elementRef.current?.setGroupedItems?.(nextGroups),
        setValue: (nextValue) => elementRef.current?.setSelectedValues?.(toArrayValue(nextValue)),
        updateConfig: (nextConfig) => elementRef.current?.updateConfig?.(nextConfig),
        setError: (message) => elementRef.current?.setError?.(message),
        clearError: () => elementRef.current?.clearError?.(),
        setRequired: (required) => elementRef.current?.setRequired?.(required),
        validate: () => elementRef.current?.validate?.() ?? true,
    }), []);
    useEffect(() => {
        let mounted = true;
        const setup = async () => {
            await ensureCoreLoaded();
            if (!mounted || !containerRef.current)
                return;
            let element = elementRef.current;
            if (!element) {
                element = document.createElement('enhanced-select');
                element.style.display = 'block';
                element.style.width = '100%';
                containerRef.current.innerHTML = '';
                containerRef.current.appendChild(element);
                elementRef.current = element;
            }
            setIsReady(true);
        };
        void setup();
        return () => {
            mounted = false;
            setIsReady(false);
        };
    }, []);
    useEffect(() => {
        if (!isReady)
            return;
        const element = elementRef.current;
        if (!element)
            return;
        const handleSelect = (event) => {
            const detail = event.detail;
            onSelect?.(detail.item, detail.index);
        };
        const handleChange = (event) => {
            const detail = event.detail;
            const nextValue = multiple ? detail.selectedValues : detail.selectedValues[0] ?? '';
            if (!isControlled) {
                setInternalValue(nextValue);
            }
            onChange?.(nextValue, detail.selectedItems);
        };
        const handleOpen = () => onOpen?.();
        const handleClose = () => onClose?.();
        const handleSearch = (event) => {
            onSearch?.(event.detail.query);
        };
        const handleLoadMore = (event) => {
            onLoadMore?.(event.detail.page);
        };
        const handleCreate = (event) => {
            onCreate?.(event.detail.value);
        };
        const handleClear = (event) => {
            const detail = event.detail;
            onClear?.(detail);
        };
        const handleDiagnostic = (event) => {
            onDiagnostic?.(event.detail);
        };
        element.addEventListener('select', handleSelect);
        element.addEventListener('change', handleChange);
        element.addEventListener('open', handleOpen);
        element.addEventListener('close', handleClose);
        element.addEventListener('search', handleSearch);
        element.addEventListener('loadMore', handleLoadMore);
        element.addEventListener('create', handleCreate);
        element.addEventListener('clear', handleClear);
        element.addEventListener('diagnostic', handleDiagnostic);
        return () => {
            element.removeEventListener('select', handleSelect);
            element.removeEventListener('change', handleChange);
            element.removeEventListener('open', handleOpen);
            element.removeEventListener('close', handleClose);
            element.removeEventListener('search', handleSearch);
            element.removeEventListener('loadMore', handleLoadMore);
            element.removeEventListener('create', handleCreate);
            element.removeEventListener('clear', handleClear);
            element.removeEventListener('diagnostic', handleDiagnostic);
        };
    }, [isReady, isControlled, multiple, onChange, onClear, onClose, onCreate, onDiagnostic, onLoadMore, onOpen, onSearch, onSelect]);
    useEffect(() => {
        if (!isReady)
            return;
        const element = elementRef.current;
        if (!element)
            return;
        if (selectStyle) {
            Object.entries(selectStyle).forEach(([key, styleValue]) => {
                element.style.setProperty(key, styleValue);
            });
        }
    }, [isReady, selectStyle]);
    useEffect(() => {
        if (!isReady)
            return;
        const element = elementRef.current;
        if (!element)
            return;
        if (groupedItems?.length) {
            element.setGroupedItems?.(groupedItems);
        }
        else {
            element.setItems?.(items ?? []);
        }
    }, [groupedItems, isReady, items]);
    useEffect(() => {
        if (!isReady)
            return;
        const element = elementRef.current;
        if (!element)
            return;
        element.updateConfig?.(config);
        if (coreConfig) {
            element.updateConfig?.(coreConfig);
        }
    }, [config, coreConfig, isReady]);
    useEffect(() => {
        if (!isReady)
            return;
        const element = elementRef.current;
        if (!element)
            return;
        const nextValues = toArrayValue(currentValue);
        const currentSelected = element.getSelectedValues?.() ?? [];
        const hasChanged = currentSelected.length !== nextValues.length ||
            !currentSelected.every((selectedValue, index) => selectedValue === nextValues[index]);
        if (hasChanged) {
            element.setSelectedValues?.(nextValues);
        }
    }, [currentValue, isReady]);
    return React.createElement('div', {
        ref: containerRef,
        style: {
            width: '100%',
            minHeight: 56,
            ...containerStyle,
        },
    });
});
export default Select;
//# sourceMappingURL=Select.web.js.map