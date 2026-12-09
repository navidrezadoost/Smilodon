const createRendererHelpers = (onSelect) => ({
    onSelect,
    getIndex: (node) => {
        const el = node?.closest?.('[data-selectable]');
        if (!el)
            return null;
        const idx = Number(el.dataset.index);
        return Number.isFinite(idx) ? idx : null;
    },
    keyboardFocus: (index) => {
        const el = document.querySelector(`[data-selectable][data-index="${index}"]`);
        el?.focus?.();
    }
});
// Fast template render path: string -> DOM via DocumentFragment, with delegation markers
function renderTemplate(container, items, optionTemplate) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const wrapper = document.createElement('div');
        wrapper.innerHTML = optionTemplate(item, i);
        let el = wrapper.firstElementChild;
        if (!el) {
            // Edge case: template produced multiple or zero root nodes; wrap children
            const wrap = document.createElement('div');
            wrap.setAttribute('data-selectable', '');
            wrap.setAttribute('data-index', String(i));
            while (wrapper.firstChild)
                wrap.appendChild(wrapper.firstChild);
            frag.appendChild(wrap);
            continue;
        }
        // Allow override if developer sets data-smilodon-handled="true"
        if (!el.hasAttribute('data-smilodon-handled')) {
            el.setAttribute('data-selectable', '');
            el.setAttribute('data-index', String(i));
        }
        frag.appendChild(el);
    }
    container.replaceChildren(frag);
}

const objectKeyCache = new WeakMap();
let generatedObjectKeyId = 0;
function isObjectRecord(value) {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
}
function readField(item, field) {
    if (!field || !isObjectRecord(item))
        return undefined;
    return item[field];
}
function toSelectKey(value) {
    if (typeof value === 'string' || typeof value === 'number') {
        return value;
    }
    if (typeof value === 'boolean' || typeof value === 'bigint' || typeof value === 'symbol') {
        return String(value);
    }
    return null;
}
function objectIdentityKey(item) {
    const cached = objectKeyCache.get(item);
    if (cached)
        return cached;
    generatedObjectKeyId += 1;
    const key = `__smilodon-object-${generatedObjectKeyId}`;
    objectKeyCache.set(item, key);
    return key;
}
function indexFallbackKey(index, warn) {
    const env = globalThis.process?.env?.NODE_ENV;
    if (env !== 'production') {
        const message = '[Smilodon Phase2] Using index as key is unstable under filtering/sorting. Provide getKey/valueField for stable selection.';
        if (warn) {
            warn(message);
        }
        else {
            console.warn(message);
        }
    }
    return `__smilodon-index-${index}`;
}
/** Generated reference keys survive reorder, but not replacement with new objects. */
function createDefaultItemAdapter(options = {}) {
    return {
        getKey(item, index) {
            if (options.getKey) {
                return options.getKey(item, index);
            }
            if (isObjectRecord(item)) {
                const directKey = toSelectKey(item.id)
                    ?? toSelectKey(item.key)
                    ?? toSelectKey(item.value)
                    ?? toSelectKey(readField(item, options.valueField));
                if (directKey !== null) {
                    return directKey;
                }
                if (options.getValue) {
                    const configuredValueKey = toSelectKey(options.getValue(item, index));
                    if (configuredValueKey !== null) {
                        return configuredValueKey;
                    }
                }
                return options.keyFallback === 'index'
                    ? indexFallbackKey(index, options.onIndexFallback)
                    : objectIdentityKey(item);
            }
            return String(item);
        },
        getValue(item, index) {
            if (options.getValue) {
                return options.getValue(item, index);
            }
            const fieldValue = readField(item, options.valueField);
            if (fieldValue !== undefined) {
                return fieldValue;
            }
            return isObjectRecord(item) && item.value !== undefined ? item.value : item;
        },
        getLabel(item, index) {
            if (options.getLabel) {
                return options.getLabel(item, index);
            }
            const fieldLabel = readField(item, options.labelField);
            if (fieldLabel !== undefined) {
                return String(fieldLabel);
            }
            if (isObjectRecord(item) && item.label !== undefined) {
                return String(item.label);
            }
            if (isObjectRecord(item) && item.text !== undefined) {
                return String(item.text);
            }
            return String(item);
        },
        isDisabled(item, index) {
            if (options.isDisabled) {
                return options.isDisabled(item, index);
            }
            return Boolean(isObjectRecord(item) && item.disabled);
        },
        getGroupKey(item, index) {
            if (options.getGroupKey) {
                return options.getGroupKey(item, index);
            }
            if (!isObjectRecord(item) || item.group === undefined) {
                return null;
            }
            return item.group == null ? null : String(item.group);
        },
    };
}

function getDefaultDuplicateKeyPolicy() {
    const env = globalThis.process?.env?.NODE_ENV;
    return env === 'production' ? 'warn' : 'throw';
}
function createItemRegistry(items, adapter, options = {}) {
    const duplicateKeyPolicy = options.duplicateKeyPolicy ?? getDefaultDuplicateKeyPolicy();
    const records = [];
    const keyToRecord = new Map();
    const indexToKey = new Map();
    const keyToIndex = new Map();
    const firstIndexByKey = new Map();
    const duplicateKeys = [];
    items.forEach((item, index) => {
        const key = adapter.getKey(item, index);
        const firstIndex = firstIndexByKey.get(key);
        const record = {
            key,
            item,
            index,
            label: adapter.getLabel(item, index),
            value: adapter.getValue(item, index),
            disabled: adapter.isDisabled?.(item, index) === true,
            groupKey: adapter.getGroupKey?.(item, index) ?? null,
        };
        records.push(record);
        indexToKey.set(index, key);
        if (firstIndex !== undefined) {
            const diagnostic = {
                key,
                firstIndex,
                duplicateIndex: index,
            };
            duplicateKeys.push(diagnostic);
            if (duplicateKeyPolicy === 'throw') {
                throw new Error(duplicateKeyMessage(diagnostic));
            }
            if (duplicateKeyPolicy === 'warn') {
                if (options.onDuplicateKey) {
                    options.onDuplicateKey(diagnostic);
                }
                else {
                    console.warn(duplicateKeyMessage(diagnostic));
                }
                return;
            }
            if (duplicateKeyPolicy === 'first-wins') {
                return;
            }
        }
        else {
            firstIndexByKey.set(key, index);
        }
        keyToRecord.set(key, record);
        keyToIndex.set(key, index);
    });
    return {
        records,
        keyToRecord,
        indexToKey,
        keyToIndex,
        duplicateKeys,
    };
}
function duplicateKeyMessage(diagnostic) {
    return `[Smilodon Phase2] Duplicate item key "${String(diagnostic.key)}" at indexes ${diagnostic.firstIndex} and ${diagnostic.duplicateIndex}. Provide stable unique keys for selection.`;
}

/** Pure key policy. Visibility does not constrain selection; disabled keys do. */
function applySelectionRequest(selectedKeys, request, config) {
    let next;
    switch (request.type) {
        case 'select':
            next = selectKey(selectedKeys, request.key, config);
            break;
        case 'deselect':
            next = deselectKey(selectedKeys, request.key, config);
            break;
        case 'toggle':
            if (!selectedKeys.has(request.key)) {
                next = selectKey(selectedKeys, request.key, config);
            }
            else if (config.multiple || config.allowDeselect) {
                next = deselectKey(selectedKeys, request.key, config);
            }
            else {
                next = selectedKeys;
            }
            break;
        case 'clear':
            next = config.required && selectedKeys.size > 0
                ? selectedKeys
                : new Set();
            break;
        case 'replace':
            next = replaceKeys(selectedKeys, request.keys, config);
            break;
    }
    // Set membership is authoritative. Reordering the same keys is not a change.
    return next.size === selectedKeys.size && [...next].every((key) => selectedKeys.has(key))
        ? selectedKeys
        : next;
}
function selectKey(selectedKeys, key, config) {
    if (config.disabledKeys.has(key)) {
        return selectedKeys;
    }
    if (!config.multiple) {
        return new Set([key]);
    }
    if (selectedKeys.has(key)) {
        return selectedKeys;
    }
    const maxSelections = config.maxSelections ?? 0;
    if (maxSelections > 0 && selectedKeys.size >= maxSelections) {
        return selectedKeys;
    }
    return new Set([...selectedKeys, key]);
}
function deselectKey(selectedKeys, key, config) {
    if (!selectedKeys.has(key) || config.disabledKeys.has(key)) {
        return selectedKeys;
    }
    if (config.required && selectedKeys.size <= 1) {
        return selectedKeys;
    }
    const next = new Set(selectedKeys);
    next.delete(key);
    return next;
}
function replaceKeys(selectedKeys, keys, config) {
    const next = normalizeKeys(keys, config);
    if (config.required && next.size === 0 && selectedKeys.size > 0) {
        // Required preserves a valid selection, but cannot keep newly disabled keys.
        return normalizeKeys(selectedKeys, config);
    }
    return next;
}
function normalizeKeys(keys, config) {
    const seen = new Set();
    const maxSelections = config.maxSelections ?? 0;
    for (const key of keys) {
        if (config.disabledKeys.has(key) || seen.has(key)) {
            continue;
        }
        seen.add(key);
        if (!config.multiple || (maxSelections > 0 && seen.size >= maxSelections)) {
            break;
        }
    }
    return seen;
}

function transition(state, event) {
    switch (event.type) {
        case 'CONNECT':
            return { state: { ...state, lifecycle: 'connected' }, effects: [] };
        case 'DISCONNECT': {
            const effects = state.popup === 'open'
                ? [{ type: 'POPUP_CLOSED', reason: 'disconnect' }, { type: 'SYNC_ARIA' }]
                : [];
            return {
                state: { ...state, lifecycle: 'disconnected', popup: 'closed', focused: false },
                effects,
            };
        }
        case 'OPEN_REQUEST':
            if (state.lifecycle !== 'connected' || state.disabled || state.popup === 'open') {
                return { state: enforceInvariants(state), effects: [] };
            }
            return {
                state: { ...state, popup: 'open' },
                effects: [{ type: 'POPUP_OPENED' }, { type: 'FOCUS_TRIGGER' }, { type: 'SYNC_ARIA' }],
            };
        case 'CLOSE_REQUEST':
            if (state.popup === 'closed') {
                return { state, effects: [] };
            }
            return {
                state: { ...state, popup: 'closed' },
                effects: [{ type: 'POPUP_CLOSED', reason: event.reason }, { type: 'SYNC_ARIA' }],
            };
        case 'TOGGLE_REQUEST':
            return transition(state, state.popup === 'open'
                ? { type: 'CLOSE_REQUEST', reason: 'programmatic' }
                : { type: 'OPEN_REQUEST' });
        case 'FOCUS_GAINED':
            return state.focused
                ? { state, effects: [] }
                : { state: { ...state, focused: true }, effects: [{ type: 'SYNC_ARIA' }] };
        case 'FOCUS_LOST':
            return state.focused
                ? { state: { ...state, focused: false }, effects: [{ type: 'SYNC_ARIA' }] }
                : { state, effects: [] };
        case 'DISABLED_CHANGED': {
            if (state.disabled === event.disabled) {
                return { state: enforceInvariants(state), effects: [] };
            }
            const nextState = enforceInvariants({ ...state, disabled: event.disabled });
            const effects = [];
            if (event.disabled && state.popup === 'open') {
                effects.push({ type: 'POPUP_CLOSED', reason: 'disabled' });
            }
            effects.push({ type: 'SYNC_ARIA' });
            return {
                state: nextState,
                effects,
            };
        }
        case 'ITEMS_REGISTERED': {
            const registeredKeys = new Set(event.keys);
            const disabledKeys = new Set(event.disabledKeys ?? []);
            const selection = { ...state.selection, disabledKeys };
            const activeKey = resolveActiveKey(state.activeKey, registeredKeys, disabledKeys);
            const selectedKeys = applySelectionRequest(state.selectedKeys, { type: 'replace', keys: Array.from(state.selectedKeys)}, selection);
            const nextState = {
                ...state,
                activeKey,
                selectedKeys,
                registeredKeys,
                selection,
            };
            const effects = [];
            if (!keysEqual(activeKey, state.activeKey)) {
                effects.push({ type: 'ACTIVE_KEY_CHANGED', activeKey, reason: 'programmatic' });
            }
            if (!setsEqual(selectedKeys, state.selectedKeys)) {
                effects.push({ type: 'SELECTION_CHANGED', selectedKeys: Array.from(selectedKeys), reason: 'programmatic' });
            }
            if (effects.length > 0) {
                effects.push({ type: 'SYNC_ARIA' });
            }
            return { state: nextState, effects };
        }
        case 'SELECTION_CONFIG_CHANGED': {
            const selection = {
                ...state.selection,
                multiple: event.multiple ?? state.selection.multiple,
                required: event.required ?? state.selection.required,
                allowDeselect: event.allowDeselect ?? state.selection.allowDeselect,
                maxSelections: event.maxSelections ?? state.selection.maxSelections,
                disabledKeys: event.disabledKeys ? new Set(event.disabledKeys) : state.selection.disabledKeys,
            };
            const selectedKeys = applySelectionRequest(state.selectedKeys, { type: 'replace', keys: Array.from(state.selectedKeys)}, selection);
            const activeKey = resolveActiveKey(state.activeKey, state.registeredKeys, selection.disabledKeys);
            const nextState = { ...state, selection, selectedKeys, activeKey };
            const effects = [];
            if (!keysEqual(activeKey, state.activeKey)) {
                effects.push({ type: 'ACTIVE_KEY_CHANGED', activeKey, reason: 'programmatic' });
            }
            if (!setsEqual(selectedKeys, state.selectedKeys)) {
                effects.push({ type: 'SELECTION_CHANGED', selectedKeys: Array.from(selectedKeys), reason: 'programmatic' });
            }
            if (effects.length > 0) {
                effects.push({ type: 'SYNC_ARIA' });
            }
            return { state: nextState, effects };
        }
        case 'ACTIVE_KEY_CHANGED': {
            if (event.key !== null
                && (!state.registeredKeys.has(event.key) || state.selection.disabledKeys.has(event.key))) {
                return { state, effects: [] };
            }
            if (keysEqual(state.activeKey, event.key)) {
                return { state, effects: [] };
            }
            return {
                state: { ...state, activeKey: event.key },
                effects: [
                    { type: 'ACTIVE_KEY_CHANGED', activeKey: event.key, reason: event.reason },
                    { type: 'SYNC_ARIA' },
                ],
            };
        }
        case 'SELECT_KEY_REQUEST':
        case 'DESELECT_KEY_REQUEST':
        case 'TOGGLE_KEY_REQUEST':
        case 'CLEAR_SELECTION_REQUEST':
        case 'REPLACE_SELECTION_REQUEST': {
            const selectedKeys = applySelectionRequest(state.selectedKeys, selectionRequestFromEvent(event), state.selection);
            if (setsEqual(selectedKeys, state.selectedKeys)) {
                return { state, effects: [] };
            }
            return {
                state: { ...state, selectedKeys },
                effects: [
                    { type: 'SELECTION_CHANGED', selectedKeys: Array.from(selectedKeys), reason: event.reason },
                    { type: 'SYNC_ARIA' },
                ],
            };
        }
        default:
            return { state, effects: [] };
    }
}
function selectionRequestFromEvent(event) {
    switch (event.type) {
        case 'SELECT_KEY_REQUEST':
            return { type: 'select', key: event.key, reason: event.reason };
        case 'DESELECT_KEY_REQUEST':
            return { type: 'deselect', key: event.key, reason: event.reason };
        case 'TOGGLE_KEY_REQUEST':
            return { type: 'toggle', key: event.key, reason: event.reason };
        case 'CLEAR_SELECTION_REQUEST':
            return { type: 'clear', reason: event.reason };
        case 'REPLACE_SELECTION_REQUEST':
            return { type: 'replace', keys: event.keys, reason: event.reason };
    }
}
function enforceInvariants(state) {
    if (state.lifecycle === 'disconnected' || state.disabled) {
        return state.popup === 'closed' ? state : { ...state, popup: 'closed' };
    }
    return state;
}
function resolveActiveKey(key, registeredKeys, disabledKeys) {
    return key !== null && registeredKeys.has(key) && !disabledKeys.has(key) ? key : null;
}
function setsEqual(left, right) {
    if (left.size !== right.size)
        return false;
    for (const value of left) {
        if (!right.has(value))
            return false;
    }
    return true;
}
/** Match Map/Set identity, including NaN and signed zero. */
function keysEqual(left, right) {
    return left === right || Object.is(left, right);
}

function createInitialSelectState() {
    return {
        lifecycle: 'disconnected',
        popup: 'closed',
        disabled: false,
        focused: false,
        query: '',
        activeKey: null,
        selectedKeys: new Set(),
        registeredKeys: new Set(),
        selection: {
            multiple: false,
            required: false,
            allowDeselect: false,
            disabledKeys: new Set(),
            maxSelections: 0,
        },
        dataStatus: 'idle',
    };
}

function isOpen(state) {
    return state.popup === 'open';
}
function isDisabled(state) {
    return state.disabled;
}
function isFocused(state) {
    return state.focused;
}
function hasSelection(state) {
    return state.selectedKeys.size > 0;
}
function isSelected(state, key) {
    return state.selectedKeys.has(key);
}
function getSelectedKeys(state) {
    return Array.from(state.selectedKeys);
}
function getActiveKey(state) {
    return state.activeKey;
}
function isRegisteredKey(state, key) {
    return state.registeredKeys.has(key);
}

class SelectEngineBridge {
    constructor(initialState = createInitialSelectState()) {
        this._state = initialState;
    }
    get state() {
        return this._state;
    }
    dispatch(event) {
        const result = transition(this._state, event);
        this._state = result.state;
        return result.effects;
    }
}

class DefaultSelectEffectRunner {
    run(effects, context) {
        for (const effect of effects) {
            switch (effect.type) {
                case 'FOCUS_TRIGGER':
                    context.focusTrigger?.();
                    break;
                case 'SYNC_ARIA':
                    context.syncAria?.();
                    break;
                case 'POPUP_OPENED':
                    context.onPopupOpened?.();
                    break;
                case 'POPUP_CLOSED':
                    context.onPopupClosed?.(effect.reason);
                    break;
            }
        }
    }
}

/**
 * Fenwick Tree (Binary Indexed Tree) for O(log n) prefix sum queries and updates.
 * Used for cumulative height calculations in variable-height virtualization.
 *
 * Space: O(n)
 * Time: O(log n) for both query and update
 *
 * @see https://en.wikipedia.org/wiki/Fenwick_tree
 */
class FenwickTree {
    constructor(size) {
        this.size = size;
        // 1-indexed for cleaner bit manipulation
        this.tree = new Float64Array(size + 1);
    }
    /**
     * Add delta to index i (0-indexed input)
     * Complexity: O(log n)
     */
    add(index, delta) {
        // Convert to 1-indexed
        let i = index + 1;
        while (i <= this.size) {
            this.tree[i] += delta;
            // Move to next relevant index: i + LSB(i)
            i += i & -i;
        }
    }
    /**
     * Get prefix sum from 0 to index (inclusive, 0-indexed input)
     * Complexity: O(log n)
     */
    sum(index) {
        if (index < 0)
            return 0;
        // Convert to 1-indexed
        let i = index + 1;
        let result = 0;
        while (i > 0) {
            result += this.tree[i];
            // Move to parent: i - LSB(i)
            i -= i & -i;
        }
        return result;
    }
    /**
     * Get sum in range [left, right] (inclusive, 0-indexed)
     * Complexity: O(log n)
     */
    rangeSum(left, right) {
        if (left > right)
            return 0;
        return this.sum(right) - (left > 0 ? this.sum(left - 1) : 0);
    }
    /**
     * Update value at index to newValue (handles delta internally)
     * Requires tracking current values externally or use add() directly
     * Complexity: O(log n)
     */
    update(index, oldValue, newValue) {
        this.add(index, newValue - oldValue);
    }
    /**
     * Binary search to find the smallest index where sum(index) >= target
     * Useful for finding scroll position -> item index mapping
     * Complexity: O(log² n) or O(log n) with optimization
     *
     * @returns index (0-indexed) or -1 if not found
     */
    lowerBound(target) {
        if (target <= 0)
            return 0;
        // Optimized binary search on Fenwick tree structure
        let pos = 0;
        let sum = 0;
        // Start from highest power of 2 <= size
        let bit = 1 << Math.floor(Math.log2(this.size));
        while (bit > 0) {
            if (pos + bit <= this.size) {
                const nextSum = sum + this.tree[pos + bit];
                if (nextSum < target) {
                    pos += bit;
                    sum = nextSum;
                }
            }
            bit >>= 1;
        }
        // Convert back to 0-indexed
        return pos;
    }
    /**
     * Reset all values to 0
     * Complexity: O(n)
     */
    reset() {
        this.tree.fill(0);
    }
    /**
     * Resize the tree (useful for dynamic item lists)
     * Complexity: O(n)
     */
    resize(newSize) {
        if (newSize === this.size)
            return;
        const oldTree = this.tree;
        const oldSize = this.size;
        this.size = newSize;
        this.tree = new Float64Array(newSize + 1);
        // Copy existing values up to min(oldSize, newSize)
        const copySize = Math.min(oldSize, newSize);
        for (let i = 1; i <= copySize; i++) {
            this.tree[i] = oldTree[i];
        }
    }
    /**
     * Get current size
     */
    getSize() {
        return this.size;
    }
    /**
     * Export state for serialization (e.g., to SharedArrayBuffer)
     */
    exportState() {
        return {
            size: this.size,
            tree: Array.from(this.tree),
        };
    }
    /**
     * Import state from serialization
     */
    static fromState(state) {
        const ft = new FenwickTree(state.size);
        ft.tree = new Float64Array(state.tree);
        return ft;
    }
}

/**
 * DOM Node Pool with LRU eviction and aggressive cleanup.
 * Reuses nodes to minimize GC pressure and layout thrashing.
 *
 * Features:
 * - LRU eviction when pool exceeds maxSize
 * - Style reset to avoid style pollution
 * - Event listener cleanup
 * - Performance telemetry integration
 */
class DOMPool {
    constructor(options) {
        this.pool = [];
        // Telemetry
        this.hits = 0;
        this.misses = 0;
        this.evictions = 0;
        this.factory = options.factory;
        this.reset = options.reset || this.defaultReset.bind(this);
        this.maxSize = options.maxSize || 64;
        this.telemetry = options.telemetry || false;
    }
    /**
     * Acquire a node from pool or create new one
     * Complexity: O(n) for LRU scan, amortized O(1) for small pools
     */
    acquire() {
        const now = performance.now();
        // Find first available node
        for (let i = 0; i < this.pool.length; i++) {
            const poolNode = this.pool[i];
            if (!poolNode.inUse) {
                poolNode.inUse = true;
                poolNode.lastUsed = now;
                this.reset(poolNode.node);
                if (this.telemetry)
                    this.hits++;
                return poolNode.node;
            }
        }
        // No available nodes, create new one
        const node = this.factory();
        this.pool.push({
            node,
            lastUsed: now,
            inUse: true,
        });
        if (this.telemetry)
            this.misses++;
        // Evict if pool too large
        if (this.pool.length > this.maxSize) {
            this.evictLRU();
        }
        return node;
    }
    /**
     * Release node back to pool
     * Complexity: O(n) to find node
     */
    release(node) {
        const poolNode = this.pool.find(p => p.node === node);
        if (poolNode) {
            poolNode.inUse = false;
            poolNode.lastUsed = performance.now();
            if (this.pool.length > this.maxSize) {
                this.removePoolNode(poolNode);
                return;
            }
            // Aggressive cleanup
            this.reset(poolNode.node);
        }
    }
    /**
     * Evict least recently used node
     * Complexity: O(n)
     */
    evictLRU() {
        // Find LRU node that's not in use
        let lruIndex = -1;
        let oldestTime = Infinity;
        for (let i = 0; i < this.pool.length; i++) {
            const poolNode = this.pool[i];
            if (!poolNode.inUse && poolNode.lastUsed < oldestTime) {
                lruIndex = i;
                oldestTime = poolNode.lastUsed;
            }
        }
        if (lruIndex >= 0) {
            this.removePoolNode(this.pool[lruIndex]);
            if (this.telemetry)
                this.evictions++;
            return true;
        }
        return false;
    }
    removePoolNode(poolNode) {
        const index = this.pool.indexOf(poolNode);
        if (index < 0)
            return;
        const [removed] = this.pool.splice(index, 1);
        this.deepCleanup(removed.node);
    }
    /**
     * Default reset: clear content, remove inline styles, remove attributes
     */
    defaultReset(node) {
        // Clear content
        node.textContent = '';
        // Remove inline styles
        node.removeAttribute('style');
        // Remove data attributes (preserve data-index, data-selectable for delegation)
        const attrs = Array.from(node.attributes);
        for (const attr of attrs) {
            if (attr.name.startsWith('data-') &&
                attr.name !== 'data-index' &&
                attr.name !== 'data-selectable') {
                node.removeAttribute(attr.name);
            }
        }
        // Remove ARIA attributes that might pollute reuse
        const ariaAttrs = ['aria-selected', 'aria-checked', 'aria-disabled'];
        ariaAttrs.forEach(attr => node.removeAttribute(attr));
    }
    /**
     * Deep cleanup before eviction/destruction
     */
    deepCleanup(node) {
        // Remove all event listeners by cloning (nuclear option)
        const clone = node.cloneNode(true);
        node.parentNode?.replaceChild(clone, node);
        // Clear references
        node.textContent = '';
    }
    /**
     * Clear entire pool
     */
    clear() {
        for (const poolNode of this.pool) {
            this.deepCleanup(poolNode.node);
        }
        this.pool = [];
        this.resetTelemetry();
    }
    /**
     * Adjust max pool size dynamically
     */
    setMaxSize(size) {
        this.maxSize = size;
        // Evict excess nodes
        while (this.pool.length > this.maxSize) {
            if (!this.evictLRU())
                break;
        }
    }
    /**
     * Get pool statistics
     */
    getStats() {
        const available = this.pool.filter(p => !p.inUse).length;
        const hitRate = this.hits + this.misses > 0
            ? this.hits / (this.hits + this.misses)
            : 0;
        return {
            total: this.pool.length,
            available,
            inUse: this.pool.length - available,
            maxSize: this.maxSize,
            hits: this.hits,
            misses: this.misses,
            evictions: this.evictions,
            hitRate,
        };
    }
    /**
     * Reset telemetry counters
     */
    resetTelemetry() {
        this.hits = 0;
        this.misses = 0;
        this.evictions = 0;
    }
}

class Virtualizer {
    constructor(container, itemsLength, itemGetter, options) {
        this.measuredHeights = new Map();
        this.measuredHeightTotal = 0;
        this.activeNodes = new Map(); // index -> node mapping
        this.destroyed = false;
        this.recycleRafId = 0;
        this.intendedScrollTop = 0;
        this.currentWindow = null;
        this.container = container;
        this.itemsLength = itemsLength;
        this.itemGetter = itemGetter;
        this.options = options;
        this.estimatedItemHeight = options.estimatedItemHeight;
        this.averageHeight = options.estimatedItemHeight;
        // Initialize DOM pool with LRU eviction
        const maxPoolSize = Math.ceil((options.buffer * 2 + 10) * 1.5) + (options.maxPoolExtra ?? 32);
        this.pool = new DOMPool({
            maxSize: maxPoolSize,
            factory: () => {
                const div = document.createElement('div');
                div.setAttribute('data-selectable', '');
                return div;
            },
            reset: (node) => {
                // Clear content but preserve data-selectable
                node.textContent = '';
                node.removeAttribute('style');
                // Remove aria attributes
                node.removeAttribute('aria-selected');
                node.removeAttribute('aria-checked');
            },
            telemetry: options.enableTelemetry || false,
        });
        // One prefix index keeps offset, window, and scroll calculations on the
        // same measured-height policy at every list size.
        this.fenwick = this.createFenwickTree(itemsLength);
        this.container.style.willChange = 'transform';
    }
    computeWindow(scrollTop, viewportHeight) {
        const { buffer } = this.options;
        const visibleStartIndex = this.indexAtOffset(scrollTop);
        const calculatedStartIndex = visibleStartIndex - buffer;
        const startIndex = this.itemsLength > 0
            ? Math.max(0, Math.min(this.itemsLength - 1, calculatedStartIndex))
            : 0;
        const viewportEnd = Math.max(0, scrollTop + viewportHeight);
        let visibleEndIndex = this.indexAtOffset(viewportEnd);
        // The item beginning exactly at the viewport's lower edge is not visible.
        // indexAtOffset deliberately advances across exact boundaries for the
        // viewport start, so reverse that choice here when the viewport has height.
        if (viewportHeight > 0
            && visibleEndIndex > visibleStartIndex
            && this.cumulativeOffset(visibleEndIndex) === viewportEnd) {
            visibleEndIndex -= 1;
        }
        const calculatedEndIndex = Math.max(visibleStartIndex, visibleEndIndex) + buffer;
        const endIndex = this.itemsLength > 0
            ? Math.max(0, Math.min(this.itemsLength - 1, calculatedEndIndex))
            : -1;
        const windowSize = Math.max(0, endIndex - startIndex + 1);
        // Adjust pool size dynamically based on window
        const newPoolSize = windowSize + (this.options.maxPoolExtra ?? 32);
        this.pool.setMaxSize(newPoolSize);
        return { startIndex, endIndex, windowSize };
    }
    /** Computes and records a scroll-derived window without installing listeners. */
    updateWindow(scrollTop, viewportHeight) {
        if (this.destroyed)
            return null;
        const safeScrollTop = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
        const safeViewportHeight = Number.isFinite(viewportHeight) && viewportHeight >= 0
            ? viewportHeight
            : 0;
        const nextWindow = this.computeWindow(safeScrollTop, safeViewportHeight);
        const changed = this.currentWindow === null
            || this.currentWindow.startIndex !== nextWindow.startIndex
            || this.currentWindow.endIndex !== nextWindow.endIndex
            || this.currentWindow.windowSize !== nextWindow.windowSize;
        this.currentWindow = { ...nextWindow };
        return {
            window: { ...nextWindow },
            changed,
            scrollTop: safeScrollTop,
            viewportHeight: safeViewportHeight,
        };
    }
    /** Returns a copy of the last recorded window, or null before the first update. */
    getCurrentWindow() {
        return this.currentWindow ? { ...this.currentWindow } : null;
    }
    /** Finds the item containing an offset, advancing past exact item boundaries. */
    indexAtOffset(offset) {
        if (this.itemsLength <= 0)
            return 0;
        const target = Math.max(0, offset);
        let index = Math.max(0, Math.min(this.itemsLength - 1, this.fenwick.lowerBound(target)));
        // FenwickTree.lowerBound returns the preceding item when the target lands
        // exactly on an item boundary. For the viewport start, select the next item.
        while (index < this.itemsLength - 1 && this.cumulativeOffset(index + 1) <= target) {
            index += 1;
        }
        return index;
    }
    cumulativeOffset(index) {
        if (!Number.isFinite(index)) {
            return index === Number.POSITIVE_INFINITY && this.itemsLength > 0
                ? this.fenwick.sum(this.itemsLength - 1)
                : 0;
        }
        const boundedIndex = Math.max(0, Math.min(this.itemsLength, Math.trunc(index)));
        if (boundedIndex === 0)
            return 0;
        return this.fenwick.sum(boundedIndex - 1);
    }
    /**
     * Calculates and records the intended scroll position for an item without
     * mutating the container. The caller may apply the returned scrollTop.
     * Returns null after destruction or when there are no items to target.
     */
    scrollToIndex(index) {
        if (this.destroyed || this.itemsLength <= 0)
            return null;
        const requestedIndex = Number.isFinite(index) ? Math.trunc(index) : 0;
        const targetIndex = Math.max(0, Math.min(this.itemsLength - 1, requestedIndex));
        const offset = this.cumulativeOffset(targetIndex);
        this.intendedScrollTop = offset;
        return { index: targetIndex, offset, scrollTop: offset };
    }
    /**
     * Resolves a stable key against the caller's current data identity, then
     * delegates to scrollToIndex(). Invalid or out-of-range resolutions are
     * rejected rather than clamped to a different item's position.
     */
    scrollToKey(key, resolveIndex) {
        if (this.destroyed || this.itemsLength <= 0)
            return null;
        const index = resolveIndex(key);
        if (typeof index !== 'number'
            || !Number.isInteger(index)
            || index < 0
            || index >= this.itemsLength) {
            return null;
        }
        return this.scrollToIndex(index);
    }
    /** Returns the last scroll position requested through scrollToIndex(). */
    getIntendedScrollTop() {
        return this.intendedScrollTop;
    }
    acquireNode(index) {
        // Check if we already have this node active (reuse)
        const existing = this.activeNodes.get(index);
        if (existing)
            return existing;
        const node = this.pool.acquire();
        node.setAttribute('data-index', String(index));
        this.activeNodes.set(index, node);
        return node;
    }
    releaseNode(index) {
        const node = this.activeNodes.get(index);
        if (node) {
            this.pool.release(node);
            this.activeNodes.delete(index);
        }
    }
    releaseExcess(activeIndices) {
        // Release nodes not in active set
        for (const [index, node] of this.activeNodes) {
            if (!activeIndices.has(index)) {
                this.pool.release(node);
                this.activeNodes.delete(index);
            }
        }
    }
    render(startIndex, endIndex, updateNode) {
        if (this.destroyed)
            return;
        const frag = document.createDocumentFragment();
        const activeIndices = new Set();
        for (let i = startIndex; i <= endIndex; i++) {
            const node = this.acquireNode(i);
            updateNode(node, this.itemGetter(i), i);
            frag.appendChild(node);
            activeIndices.add(i);
            // Measure on appear (deferred)
            queueMicrotask(() => {
                if (!this.destroyed) {
                    this.measureOnAppear(node, i);
                }
            });
        }
        // Translate container by cumulative offset of startIndex
        const topOffset = this.cumulativeOffset(startIndex);
        this.container.style.transform = `translate3d(0, ${Math.round(topOffset * 100) / 100}px, 0)`;
        this.container.replaceChildren(frag);
        // Recycle nodes not in use
        if (this.recycleRafId) {
            cancelAnimationFrame(this.recycleRafId);
        }
        this.recycleRafId = requestAnimationFrame(() => {
            this.recycleRafId = 0;
            if (!this.destroyed) {
                this.releaseExcess(activeIndices);
            }
        });
    }
    measureOnAppear(node, index) {
        this.measureItem(index, node.offsetHeight);
    }
    /** Records a validated measured height and updates the virtual offset index. */
    measureItem(index, height) {
        if (this.destroyed
            || !Number.isInteger(index)
            || index < 0
            || index >= this.itemsLength
            || !Number.isFinite(height)
            || height <= 0)
            return false;
        const prev = this.measuredHeights.get(index);
        const threshold = this.options.measurementThreshold ?? 5;
        if (prev === undefined || Math.abs(prev - height) > threshold) {
            const oldValue = prev ?? this.estimatedItemHeight;
            this.measuredHeights.set(index, height);
            this.measuredHeightTotal += height - (prev ?? 0);
            // Update Fenwick tree with new measurement
            this.fenwick.update(index, oldValue, height);
            this.updateAverageHeight();
            return true;
        }
        return false;
    }
    /**
     * Get pool statistics (if telemetry enabled)
     */
    getPoolStats() {
        return this.pool.getStats();
    }
    /**
     * Update items length and resize Fenwick tree if needed
     */
    setItemsLength(newLength) {
        const previousLength = this.itemsLength;
        this.itemsLength = newLength;
        if (newLength !== previousLength)
            this.currentWindow = null;
        let removedMeasurement = false;
        for (const [index, height] of this.measuredHeights) {
            if (index >= newLength) {
                this.measuredHeightTotal -= height;
                this.measuredHeights.delete(index);
                removedMeasurement = true;
            }
        }
        if (removedMeasurement)
            this.updateAverageHeight();
        for (const index of Array.from(this.activeNodes.keys())) {
            if (index >= newLength) {
                this.releaseNode(index);
            }
        }
        if (newLength !== previousLength) {
            this.fenwick = this.createFenwickTree(newLength);
        }
    }
    /**
     * Cleanup resources
     */
    destroy() {
        this.destroyed = true;
        if (this.recycleRafId) {
            cancelAnimationFrame(this.recycleRafId);
            this.recycleRafId = 0;
        }
        this.pool.clear();
        this.activeNodes.clear();
        this.measuredHeights.clear();
        this.measuredHeightTotal = 0;
        this.averageHeight = this.estimatedItemHeight;
        this.currentWindow = null;
        this.fenwick.reset();
    }
    updateAverageHeight() {
        const count = this.measuredHeights.size;
        this.averageHeight = count > 0
            ? Math.round((this.measuredHeightTotal / count) * 100) / 100
            : this.estimatedItemHeight;
    }
    createFenwickTree(size) {
        const tree = new FenwickTree(size);
        for (let index = 0; index < size; index++) {
            tree.add(index, this.estimatedItemHeight);
        }
        for (const [index, height] of this.measuredHeights) {
            if (index < size) {
                tree.update(index, this.estimatedItemHeight, height);
            }
        }
        return tree;
    }
}

/**
 * Custom Option Component Pool
 *
 * Manages lifecycle and recycling of custom option components for optimal performance.
 * Uses object pooling pattern to minimize allocation/deallocation overhead.
 */
/**
 * Manages a pool of reusable custom option component instances
 */
class CustomOptionPool {
    constructor(maxPoolSize = 50) {
        this._pool = new Map();
        this._activeComponents = new Map();
        this._maxPoolSize = maxPoolSize;
    }
    /**
     * Get or create a component instance for the given index
     *
     * @param factory - Factory function to create new instances
     * @param item - The data item
     * @param index - The option index
     * @param context - Context for mounting
     * @param container - DOM container for mounting
     * @returns Component instance
     */
    acquire(factory, item, index, context, container) {
        this.release(index);
        // Try to find an available component in the pool
        const pooled = this._findAvailableComponent(factory);
        let component;
        if (pooled) {
            // Reuse pooled component
            component = pooled.instance;
        }
        else {
            // Create new component
            try {
                component = factory(item, index);
            }
            catch (error) {
                console.error(`[CustomOptionPool] Failed to create component:`, error);
                throw error;
            }
        }
        // Mount the component
        try {
            component.mountOption(container, context);
            if (pooled) {
                pooled.inUse = true;
                pooled.lastUsedIndex = index;
            }
            else {
                this._addToPool(factory, component, index);
            }
            this._activeComponents.set(index, component);
        }
        catch (error) {
            if (pooled) {
                pooled.inUse = false;
            }
            try {
                component.unmountOption();
            }
            catch {
                // ignore cleanup failures after a mount failure
            }
            console.error(`[CustomOptionPool] Failed to mount component at index ${index}:`, error);
            throw error;
        }
        return component;
    }
    /**
     * Release a component back to the pool
     *
     * @param index - The index of the component to release
     */
    release(index) {
        const component = this._activeComponents.get(index);
        if (!component)
            return;
        try {
            component.unmountOption();
        }
        catch (error) {
            console.error(`[CustomOptionPool] Failed to unmount component at index ${index}:`, error);
        }
        this._activeComponents.delete(index);
        // Mark as available in pool
        for (const pool of this._pool.values()) {
            const pooled = pool.find(p => p.instance === component);
            if (pooled) {
                pooled.inUse = false;
                break;
            }
        }
    }
    /**
     * Release all active components
     */
    releaseAll() {
        const indices = Array.from(this._activeComponents.keys());
        indices.forEach(index => this.release(index));
    }
    /**
     * Update selection state for a component
     *
     * @param index - The index of the component
     * @param selected - Whether it's selected
     */
    updateSelection(index, selected) {
        const component = this._activeComponents.get(index);
        if (component) {
            component.updateSelected(selected);
        }
    }
    /**
     * Update focused state for a component
     *
     * @param index - The index of the component
     * @param focused - Whether it has keyboard focus
     */
    updateFocused(index, focused) {
        const component = this._activeComponents.get(index);
        if (component && component.updateFocused) {
            component.updateFocused(focused);
        }
    }
    /**
     * Get active component at index
     *
     * @param index - The option index
     * @returns The component instance or undefined
     */
    getComponent(index) {
        return this._activeComponents.get(index);
    }
    /**
     * Clear the entire pool
     */
    clear() {
        this.releaseAll();
        this._pool.clear();
    }
    /**
     * Get pool statistics for debugging
     */
    getStats() {
        let totalPooled = 0;
        let availableComponents = 0;
        for (const pool of this._pool.values()) {
            totalPooled += pool.length;
            availableComponents += pool.filter(p => !p.inUse).length;
        }
        return {
            totalPooled,
            activeComponents: this._activeComponents.size,
            availableComponents
        };
    }
    /**
     * Find an available component in the pool
     */
    _findAvailableComponent(factory) {
        const pool = this._pool.get(factory);
        if (!pool)
            return undefined;
        return pool.find(p => !p.inUse);
    }
    _addToPool(factory, component, index) {
        while (this._getTotalPooled() >= this._maxPoolSize) {
            if (!this._evictAvailableComponent())
                return;
        }
        const pool = this._pool.get(factory) || [];
        pool.push({
            instance: component,
            inUse: true,
            lastUsedIndex: index
        });
        this._pool.set(factory, pool);
    }
    _evictAvailableComponent() {
        for (const [factory, pool] of this._pool.entries()) {
            const index = pool.findIndex(p => !p.inUse);
            if (index < 0)
                continue;
            pool.splice(index, 1);
            if (pool.length === 0) {
                this._pool.delete(factory);
            }
            return true;
        }
        return false;
    }
    _getTotalPooled() {
        let total = 0;
        for (const pool of this._pool.values()) {
            total += pool.length;
        }
        return total;
    }
}

/**
 * Option Renderer
 *
 * Unified renderer that handles both lightweight (label/value) and
 * custom component rendering with consistent performance characteristics.
 */
/**
 * Manages rendering of both lightweight and custom component options
 */
class OptionRenderer {
    constructor(config) {
        this._mountedElements = new Map();
        this._config = config;
        this._pool = new CustomOptionPool(config.maxPoolSize);
    }
    /**
     * Render an option (lightweight or custom component)
     *
     * @param item - The data item
     * @param index - The option index
     * @param isSelected - Whether the option is selected
     * @param isFocused - Whether the option has keyboard focus
     * @param uniqueId - Unique ID for the select instance
     * @returns The rendered DOM element
     */
    render(item, index, isSelected, isFocused, uniqueId) {
        const extendedItem = item;
        const value = this._config.getValue(item);
        const label = this._config.getLabel(item);
        const isDisabled = this._config.getDisabled ? this._config.getDisabled(item) : false;
        this.unmount(index);
        // Determine if this is a custom component or lightweight option
        const hasCustomComponent = extendedItem.optionComponent && typeof extendedItem.optionComponent === 'function';
        if (hasCustomComponent) {
            return this._renderCustomComponent(item, index, value, label, isSelected, isFocused, isDisabled, uniqueId, extendedItem.optionComponent);
        }
        else {
            return this._renderLightweightOption(item, index, value, label, isSelected, isFocused, isDisabled, uniqueId);
        }
    }
    /**
     * Update selection state for an option
     *
     * @param index - The option index
     * @param selected - Whether it's selected
     */
    updateSelection(index, selected) {
        const element = this._mountedElements.get(index);
        if (!element)
            return;
        // Check if this is a custom component
        const component = this._pool.getComponent(index);
        if (component) {
            component.updateSelected(selected);
        }
        else {
            // Update lightweight option
            if (selected) {
                element.classList.add('selected');
                element.setAttribute('aria-selected', 'true');
            }
            else {
                element.classList.remove('selected');
                element.setAttribute('aria-selected', 'false');
            }
        }
    }
    /**
     * Update focused state for an option
     *
     * @param index - The option index
     * @param focused - Whether it has keyboard focus
     */
    updateFocused(index, focused) {
        const element = this._mountedElements.get(index);
        if (!element)
            return;
        // Check if this is a custom component
        const component = this._pool.getComponent(index);
        if (component) {
            if (component.updateFocused) {
                component.updateFocused(focused);
            }
            // Also update the element's focused class for styling
            element.classList.toggle('focused', focused);
        }
        else {
            // Update lightweight option
            element.classList.toggle('focused', focused);
        }
    }
    /**
     * Unmount and cleanup an option
     *
     * @param index - The option index
     */
    unmount(index) {
        // Release custom component if exists
        this._pool.release(index);
        // Remove from mounted elements
        this._mountedElements.delete(index);
    }
    /**
     * Unmount all options
     */
    unmountAll() {
        this._pool.releaseAll();
        this._mountedElements.clear();
    }
    /**
     * Get pool statistics
     */
    getStats() {
        return this._pool.getStats();
    }
    /**
     * Render a lightweight option (traditional label/value)
     */
    _renderLightweightOption(item, index, value, label, isSelected, isFocused, isDisabled, uniqueId) {
        const option = document.createElement('div');
        option.className = 'option';
        if (isSelected)
            option.classList.add('selected');
        if (isFocused)
            option.classList.add('focused');
        if (isDisabled)
            option.classList.add('disabled');
        option.id = `${uniqueId}-option-${index}`;
        option.textContent = label;
        option.dataset.value = String(value);
        option.dataset.index = String(index);
        option.dataset.mode = 'lightweight';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(isSelected));
        if (isDisabled) {
            option.setAttribute('aria-disabled', 'true');
        }
        // Click handler
        if (!isDisabled) {
            option.addEventListener('click', () => {
                this._config.onSelect(index);
            });
        }
        this._mountedElements.set(index, option);
        return option;
    }
    /**
     * Render a custom component option
     */
    _renderCustomComponent(item, index, value, label, isSelected, isFocused, isDisabled, uniqueId, factory) {
        // Create wrapper container for the custom component
        const wrapper = document.createElement('div');
        wrapper.className = 'option option-custom';
        if (isSelected)
            wrapper.classList.add('selected');
        if (isFocused)
            wrapper.classList.add('focused');
        if (isDisabled)
            wrapper.classList.add('disabled');
        wrapper.id = `${uniqueId}-option-${index}`;
        wrapper.dataset.value = String(value);
        wrapper.dataset.index = String(index);
        wrapper.dataset.mode = 'component';
        wrapper.setAttribute('role', 'option');
        wrapper.setAttribute('aria-selected', String(isSelected));
        wrapper.setAttribute('aria-label', label); // Accessibility fallback
        if (isDisabled) {
            wrapper.setAttribute('aria-disabled', 'true');
        }
        // Create context for the custom component
        const context = {
            item,
            index,
            value,
            label,
            isSelected,
            isFocused,
            isDisabled,
            onSelect: (idx) => {
                if (!isDisabled) {
                    this._config.onSelect(idx);
                }
            },
            onCustomEvent: (eventName, data) => {
                if (this._config.onCustomEvent) {
                    this._config.onCustomEvent(index, eventName, data);
                }
            }
        };
        // Acquire component from pool and mount it
        try {
            const component = this._pool.acquire(factory, item, index, context, wrapper);
            // Get the component's root element and attach click handler to wrapper
            const componentElement = component.getElement();
            if (!isDisabled) {
                // Use event delegation on the wrapper
                wrapper.addEventListener('click', (e) => {
                    // Only trigger if clicking within the component
                    if (wrapper.contains(e.target)) {
                        this._config.onSelect(index);
                    }
                });
            }
        }
        catch (error) {
            console.error(`[OptionRenderer] Failed to render custom component at index ${index}:`, error);
            // Fallback to lightweight rendering on error
            wrapper.innerHTML = '';
            wrapper.textContent = label;
            wrapper.classList.add('component-error');
            if (this._config.onError) {
                this._config.onError(index, error);
            }
        }
        this._mountedElements.set(index, wrapper);
        return wrapper;
    }
}

class NativeSelectElement extends HTMLElement {
    static get observedAttributes() {
        return ["placement", "strategy", "portal"];
    }
    constructor() {
        super();
        this._options = {};
        this._items = [];
        // Multi-select & interaction state
        this._selectedSet = new Set(); // indices
        this._selectedItems = new Map(); // index -> item
        this._activeIndex = -1;
        this._multi = false;
        this._typeBuffer = "";
        this._shadow = this.attachShadow({ mode: "open" });
        this._listRoot = document.createElement("div");
        this._listRoot.setAttribute("role", "listbox");
        this._listRoot.setAttribute("tabindex", "0");
        this._shadow.appendChild(this._listRoot);
        // Live region for screen reader announcements
        this._liveRegion = document.createElement("div");
        this._liveRegion.setAttribute("role", "status");
        this._liveRegion.setAttribute("aria-live", "polite");
        this._liveRegion.style.cssText =
            "position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;";
        this._shadow.appendChild(this._liveRegion);
        this._helpers = createRendererHelpers((item, index) => this._onSelect(item, index));
        // Delegated click
        this._listRoot.addEventListener("click", (e) => {
            const el = e.target.closest("[data-selectable]");
            if (!el)
                return;
            const idx = Number(el.dataset.index);
            const item = this._items[idx];
            this._onSelect(item, idx);
        });
        // Keyboard navigation
        this._listRoot.addEventListener("keydown", (e) => this._onKeydown(e));
    }
    connectedCallback() {
        // Initialize ARIA roles and open event
        this._listRoot.setAttribute("role", "listbox");
        this._listRoot.setAttribute("aria-label", "Options list");
        if (this._multi)
            this._listRoot.setAttribute("aria-multiselectable", "true");
        this._initializeOptionRenderer();
        this._emit("open", {});
    }
    disconnectedCallback() {
        this._emit("close", {});
        // Cleanup unified renderer
        if (this._unifiedRenderer) {
            this._unifiedRenderer.unmountAll();
        }
        this._virtualizer?.destroy();
        this._virtualizer = undefined;
        // Cleanup: remove listeners if any were added outside constructor
        if (this._typeTimeout)
            window.clearTimeout(this._typeTimeout);
        if (this._announceTimeout)
            window.clearTimeout(this._announceTimeout);
    }
    _initializeOptionRenderer() {
        this._unifiedRenderer?.unmountAll();
        const getValue = (item) => item?.value ?? item;
        const getLabel = (item) => item?.label ?? String(item);
        const getDisabled = (item) => item?.disabled ?? false;
        const rendererConfig = {
            enableRecycling: true,
            maxPoolSize: 100,
            getValue,
            getLabel,
            getDisabled,
            onSelect: (index) => {
                const item = this._items[index];
                this._onSelect(item, index);
            },
            onCustomEvent: (index, eventName, data) => {
                // Emit custom events from option components
                this.dispatchEvent(new CustomEvent("option:custom-event", {
                    detail: { index, eventName, data },
                    bubbles: true,
                    composed: true,
                }));
            },
            onError: (index, error) => {
                console.error(`[NativeSelect] Error in option ${index}:`, error);
                this.dispatchEvent(new CustomEvent("option:mount-error", {
                    detail: { index, error },
                    bubbles: true,
                    composed: true,
                }));
            },
        };
        this._unifiedRenderer = new OptionRenderer(rendererConfig);
    }
    attributeChangedCallback(name, _oldValue, newValue) {
        switch (name) {
            case "placement":
                this._options.placement = (newValue ??
                    undefined);
                break;
            case "strategy":
                this._options.strategy = (newValue ??
                    undefined);
                break;
            case "portal":
                this._options.portal =
                    newValue === "true" ? true : newValue === "false" ? false : undefined;
                break;
        }
    }
    set items(items) {
        this._items = items ?? [];
        // initialize virtualizer with estimated height (default 48) and buffer
        this._virtualizer?.destroy();
        this._virtualizer = new Virtualizer(this._listRoot, this._items.length, (i) => this._items[i], { estimatedItemHeight: 48, buffer: 5 });
        this.render();
    }
    get items() {
        return this._items;
    }
    set multi(value) {
        this._multi = value;
        if (value) {
            this._listRoot.setAttribute("aria-multiselectable", "true");
        }
        else {
            this._listRoot.removeAttribute("aria-multiselectable");
        }
    }
    get multi() {
        return this._multi;
    }
    get selectedIndices() {
        return Array.from(this._selectedSet);
    }
    get selectedItems() {
        return Array.from(this._selectedItems.values());
    }
    set optionTemplate(template) {
        this._options.optionTemplate = template;
        this.render();
    }
    set optionRenderer(renderer) {
        this._options.optionRenderer = renderer;
        this.render();
    }
    /**
     * Public API: setItems() method for compatibility with EnhancedSelect
     * Accepts an array of items which can be:
     * - Simple primitives (string, number)
     * - Objects with {label, value} structure
     * - Objects with {label, value, optionComponent} for custom rendering (v1.2.0+)
     */
    setItems(items) {
        this.items = items ?? [];
    }
    /**
     * Public API: setValue() method to programmatically select an item
     * For single select: clears selection and selects the item matching the value
     * For multi-select: adds to selection if not already selected
     */
    setValue(value) {
        if (value === null || value === undefined || value === "") {
            // Clear selection
            this._selectedSet.clear();
            this._selectedItems.clear();
            this._activeIndex = -1;
            this.render();
            return;
        }
        // Find item by value
        const index = this._items.findIndex((item) => {
            if (typeof item === "object" && item !== null && "value" in item) {
                return item.value === value;
            }
            return item === value;
        });
        if (index >= 0) {
            const item = this._items[index];
            if (!this._multi) {
                // Single select: clear and set
                this._selectedSet.clear();
                this._selectedItems.clear();
            }
            this._selectedSet.add(index);
            this._selectedItems.set(index, item);
            this._activeIndex = index;
            this.render();
        }
    }
    /**
     * Public API: getValue() method to get currently selected value(s)
     * Returns single value for single-select, array for multi-select
     */
    getValue() {
        // Optimized: single-pass iteration, no intermediate arrays
        const values = [];
        for (const item of this._selectedItems.values()) {
            if (typeof item === "object" && item !== null && "value" in item) {
                values.push(item.value);
            }
            else {
                values.push(item);
            }
        }
        return this._multi ? values : (values[0] ?? null);
    }
    render() {
        const { optionTemplate, optionRenderer } = this._options;
        const viewportHeight = this.getBoundingClientRect().height || 300;
        const scrollTop = this.scrollTop || 0;
        // Update aria-activedescendant
        if (this._activeIndex >= 0) {
            this._listRoot.setAttribute("aria-activedescendant", `option-${this._activeIndex}`);
        }
        else {
            this._listRoot.removeAttribute("aria-activedescendant");
        }
        // Check if any items have custom components
        const hasCustomComponents = this._items.some((item) => typeof item === "object" &&
            item !== null &&
            Object.prototype.hasOwnProperty.call(item, "optionComponent") &&
            typeof item.optionComponent === "function");
        // Use unified renderer if we have custom components
        if (hasCustomComponents && this._unifiedRenderer) {
            this._listRoot.replaceChildren(); // Clear existing content
            const frag = document.createDocumentFragment();
            for (let i = 0; i < this._items.length; i++) {
                const item = this._items[i];
                const isSelected = this._selectedSet.has(i);
                const isFocused = this._activeIndex === i;
                const optionElement = this._unifiedRenderer.render(item, i, isSelected, isFocused, `native-${this.getAttribute("id") || "default"}`);
                frag.appendChild(optionElement);
            }
            this._listRoot.appendChild(frag);
            return;
        }
        // Fall back to original rendering logic for lightweight options
        if (this._virtualizer) {
            const { startIndex, endIndex } = this._virtualizer.computeWindow(scrollTop, viewportHeight);
            this._virtualizer.render(startIndex, endIndex, (node, item, i) => {
                this._applyOptionAttrs(node, i);
                if (optionRenderer) {
                    const el = optionRenderer(item, i, this._helpers);
                    // replace node contents
                    node.replaceChildren(el);
                }
                else if (optionTemplate) {
                    const wrapper = document.createElement("div");
                    wrapper.innerHTML = optionTemplate(item, i);
                    const el = wrapper.firstElementChild;
                    node.replaceChildren(el ?? document.createTextNode(String(item)));
                }
                else {
                    // Handle {label, value} objects or primitives
                    const displayText = typeof item === "object" && item !== null && "label" in item
                        ? String(item.label)
                        : String(item);
                    node.textContent = displayText;
                }
            });
            return;
        }
        const frag = document.createDocumentFragment();
        for (let i = 0; i < this._items.length; i++) {
            const item = this._items[i];
            if (optionRenderer) {
                const el = optionRenderer(item, i, this._helpers);
                if (!el.hasAttribute("data-selectable")) {
                    el.setAttribute("data-selectable", "");
                    el.setAttribute("data-index", String(i));
                }
                this._applyOptionAttrs(el, i);
                frag.appendChild(el);
            }
            else if (optionTemplate) {
                // Fast path: render all via DocumentFragment in one call
                renderTemplate(this._listRoot, this._items, optionTemplate);
                // Apply ARIA attrs after template render
                this._applyAriaToAll();
                return; // rendering complete
            }
            else {
                const el = document.createElement("div");
                // Handle {label, value} objects or primitives
                const displayText = typeof item === "object" && item !== null && "label" in item
                    ? String(item.label)
                    : String(item);
                el.textContent = displayText;
                el.setAttribute("data-selectable", "");
                el.setAttribute("data-index", String(i));
                this._applyOptionAttrs(el, i);
                frag.appendChild(el);
            }
        }
        this._listRoot.replaceChildren(frag);
    }
    _applyOptionAttrs(node, index) {
        node.setAttribute("role", "option");
        node.id = `option-${index}`;
        if (this._selectedSet.has(index)) {
            node.setAttribute("aria-selected", "true");
        }
        else {
            node.setAttribute("aria-selected", "false");
        }
    }
    _applyAriaToAll() {
        const children = Array.from(this._listRoot.children);
        for (const child of children) {
            const idx = Number(child.dataset.index);
            if (Number.isFinite(idx))
                this._applyOptionAttrs(child, idx);
        }
    }
    _emit(name, detail) {
        this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
    }
    // Multi-select and interaction methods
    _onSelect(item, index) {
        if (this._multi) {
            if (this._selectedSet.has(index)) {
                this._selectedSet.delete(index);
                this._selectedItems.delete(index);
            }
            else {
                this._selectedSet.add(index);
                this._selectedItems.set(index, item);
            }
        }
        else {
            this._selectedSet.clear();
            this._selectedItems.clear();
            this._selectedSet.add(index);
            this._selectedItems.set(index, item);
        }
        this._activeIndex = index;
        this.render();
        // Emit with all required fields
        const selected = this._selectedSet.has(index);
        const value = item?.value ?? item;
        const label = item?.label ?? String(item);
        this._emit("select", {
            item,
            index,
            value,
            label,
            selected,
            multi: this._multi,
        });
        // Optimized: single-pass iteration for change event data
        const selectedItems = [];
        const selectedValues = [];
        for (const item of this._selectedItems.values()) {
            selectedItems.push(item);
            selectedValues.push(item?.value ?? item);
        }
        // Emit 'change' event for better React compatibility
        this._emit("change", {
            selectedItems,
            selectedValues,
            selectedIndices: Array.from(this._selectedSet),
        });
        this._announce(`Selected ${label}`);
    }
    _onKeydown(e) {
        switch (e.key) {
            case "ArrowDown":
                e.preventDefault();
                this._moveActive(1);
                break;
            case "ArrowUp":
                e.preventDefault();
                this._moveActive(-1);
                break;
            case "Home":
                e.preventDefault();
                this._setActive(0);
                break;
            case "End":
                e.preventDefault();
                this._setActive(this._items.length - 1);
                break;
            case "PageDown":
                e.preventDefault();
                this._moveActive(10);
                break;
            case "PageUp":
                e.preventDefault();
                this._moveActive(-10);
                break;
            case "Enter":
            case " ":
                e.preventDefault();
                if (this._activeIndex >= 0) {
                    const item = this._items[this._activeIndex];
                    this._onSelect(item, this._activeIndex);
                }
                break;
            case "Escape":
                e.preventDefault();
                this._emit("close", {});
                break;
            default:
                // Type-ahead buffer
                if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    this._onType(e.key);
                }
                break;
        }
    }
    _moveActive(delta) {
        const next = Math.max(0, Math.min(this._items.length - 1, this._activeIndex + delta));
        this._setActive(next);
    }
    _setActive(index) {
        this._activeIndex = index;
        this.render();
        this._scrollToActive();
        this._announce(`Navigated to ${String(this._items[index])}`);
    }
    _scrollToActive() {
        const el = this._shadow.getElementById(`option-${this._activeIndex}`);
        el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    _onType(char) {
        if (this._typeTimeout)
            window.clearTimeout(this._typeTimeout);
        this._typeBuffer += char.toLowerCase();
        this._typeTimeout = window.setTimeout(() => {
            this._typeBuffer = "";
        }, 400);
        // Find first matching item
        const match = this._items.findIndex((item) => String(item).toLowerCase().startsWith(this._typeBuffer));
        if (match >= 0) {
            this._setActive(match);
        }
    }
    _announce(msg) {
        if (this._liveRegion) {
            this._liveRegion.textContent = msg;
            if (this._announceTimeout)
                window.clearTimeout(this._announceTimeout);
            this._announceTimeout = window.setTimeout(() => {
                this._announceTimeout = undefined;
                if (this._liveRegion)
                    this._liveRegion.textContent = "";
            }, 1000);
        }
    }
    // Focus management
    focus() {
        this._listRoot.focus();
    }
}
if (!customElements.get("smilodon-select")) {
    customElements.define("smilodon-select", NativeSelectElement);
}

const SELECTED_OPTIONS_FIELDS = new Set(['placement', 'groupedPlacement']);
const SCROLL_TO_SELECTED_FIELDS = new Set([
    'enabled',
    'multiSelectTarget',
    'onOpen',
    'behavior',
    'block',
]);
const placements = new Set(['original', 'selected-first']);
const groupedPlacements = new Set(['within-group']);
const scrollTargets = new Set(['first', 'last']);
const openPolicies = new Set(['preserve', 'reveal', 'align']);
const scrollBehaviors = new Set(['auto', 'instant', 'smooth']);
const scrollBlocks = new Set(['start', 'center', 'end', 'nearest']);
function asPlainRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return null;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null ? value : null;
}
function unknownFieldIssues(record, allowed) {
    return Object.keys(record)
        .filter((key) => !allowed.has(key))
        .sort()
        .map((key) => ({
        path: key,
        code: 'unknown-field',
        message: `Unknown configuration field: ${key}.`,
    }));
}
function validateEnum(record, field, allowed, issues) {
    const value = record[field];
    if (value === undefined)
        return;
    if (typeof value !== 'string') {
        issues.push({ path: field, code: 'invalid-type', message: `${field} must be a string.` });
    }
    else if (!allowed.has(value)) {
        issues.push({ path: field, code: 'invalid-value', message: `${field} has an unsupported value.` });
    }
}
/** Validate a partial selected-options configuration update. */
function validateSelectedOptionsConfig(candidate) {
    const record = asPlainRecord(candidate);
    if (!record) {
        return {
            valid: false,
            issues: [{ path: 'selectedOptions', code: 'invalid-type', message: 'selectedOptions must be a plain object.' }],
        };
    }
    const issues = unknownFieldIssues(record, SELECTED_OPTIONS_FIELDS);
    validateEnum(record, 'placement', placements, issues);
    validateEnum(record, 'groupedPlacement', groupedPlacements, issues);
    if (issues.length > 0)
        return { valid: false, issues };
    return {
        valid: true,
        value: {
            ...(record.placement === undefined ? {} : { placement: record.placement }),
            ...(record.groupedPlacement === undefined
                ? {}
                : { groupedPlacement: record.groupedPlacement }),
        },
    };
}
/** Validate a partial scroll-to-selected configuration update. */
function validateScrollToSelectedConfig(candidate) {
    const record = asPlainRecord(candidate);
    if (!record) {
        return {
            valid: false,
            issues: [{ path: 'scrollToSelected', code: 'invalid-type', message: 'scrollToSelected must be a plain object.' }],
        };
    }
    const issues = unknownFieldIssues(record, SCROLL_TO_SELECTED_FIELDS);
    if (record.enabled !== undefined && typeof record.enabled !== 'boolean') {
        issues.push({ path: 'enabled', code: 'invalid-type', message: 'enabled must be a boolean.' });
    }
    validateEnum(record, 'multiSelectTarget', scrollTargets, issues);
    validateEnum(record, 'onOpen', openPolicies, issues);
    validateEnum(record, 'behavior', scrollBehaviors, issues);
    validateEnum(record, 'block', scrollBlocks, issues);
    if (issues.length > 0)
        return { valid: false, issues };
    return {
        valid: true,
        value: {
            ...(record.enabled === undefined ? {} : { enabled: record.enabled }),
            ...(record.multiSelectTarget === undefined
                ? {}
                : { multiSelectTarget: record.multiSelectTarget }),
            ...(record.onOpen === undefined ? {} : { onOpen: record.onOpen }),
            ...(record.behavior === undefined ? {} : { behavior: record.behavior }),
            ...(record.block === undefined ? {} : { block: record.block }),
        },
    };
}
/** Validate and copy only the new public configuration sections. */
function validateSelectedOptionsConfigUpdate(config) {
    const result = { ...config };
    if (config.selectedOptions !== undefined) {
        const validation = validateSelectedOptionsConfig(config.selectedOptions);
        if (validation.valid)
            result.selectedOptions = validation.value;
        else
            delete result.selectedOptions;
    }
    if (config.scrollToSelected !== undefined) {
        const validation = validateScrollToSelectedConfig(config.scrollToSelected);
        if (validation.valid)
            result.scrollToSelected = validation.value;
        else
            delete result.scrollToSelected;
    }
    return result;
}

/**
 * Global Configuration System for Select Components
 * Allows users to define default behaviors that can be overridden at component level
 */
/**
 * Default global configuration
 */
const defaultConfig = {
    selection: {
        mode: 'single',
        allowDeselect: false,
        disabledOptionBehavior: {
            selectable: false,
            hoverable: false,
            focusable: false,
            closeOnClick: false,
        },
        maxSelections: 0,
        showRemoveButton: true,
        showSelectedIndicator: true,
        removeButtonIcon: '×',
        closeOnSelect: true,
        toggleOnTriggerClick: true,
    },
    direction: 'ltr',
    dropdownPlacement: {
        mode: 'bottom',
    },
    multiSelectDisplay: {
        mode: 'wrap',
        maxHeight: '160px',
        overflowX: 'hidden',
        overflowY: 'auto',
        dragScroll: true,
        scrollToLatestChip: false,
        scrollToLatestChipBehavior: 'smooth',
        scrollOnChipRemovalBehavior: 'smooth',
    },
    scrollToSelected: {
        enabled: true,
        multiSelectTarget: 'first',
        onOpen: 'reveal',
        behavior: 'smooth',
        block: 'nearest',
    },
    selectedOptions: {
        placement: 'original',
        groupedPlacement: 'within-group',
    },
    loadMore: {
        enabled: false,
        itemsPerLoad: 3,
        threshold: 100,
        showLoader: true,
    },
    busyBucket: {
        enabled: true,
        showSpinner: true,
        showMessage: true,
        message: 'Loading...',
        minDisplayTime: 200,
        contentMode: 'append',
    },
    searchingMessage: 'Searching...',
    styles: {
        classNames: {},
    },
    serverSide: {
        enabled: false,
        getValueFromItem: (item) => item?.value ?? item,
        getLabelFromItem: (item) => item?.label ?? String(item),
    },
    infiniteScroll: {
        enabled: false,
        pageSize: 20,
        initialPage: 1,
        cachePages: true,
        maxCachedPages: 10,
        preloadAdjacent: true,
        scrollRestoration: 'auto',
    },
    expandable: {
        enabled: false,
        collapsedHeight: '300px',
        expandedHeight: '500px',
        expandLabel: 'Show more',
        collapseLabel: 'Show less',
    },
    clearControl: {
        enabled: false,
        clearSelection: true,
        clearSearch: true,
        hideWhenEmpty: true,
        ariaLabel: 'Clear selection and search',
        icon: '×',
    },
    callbacks: {},
    tracking: {
        enabled: false,
        events: true,
        styling: true,
        limitations: true,
        emitDiagnostics: false,
        maxEntries: 200,
    },
    limitations: {
        policies: {},
        autoMitigateRuntimeModeSwitch: true,
    },
    enabled: true,
    searchable: false,
    placeholder: 'Select an option...',
    virtualize: true,
    estimatedItemHeight: 48,
};
/**
 * Global configuration instance
 */
class SelectConfigManager {
    constructor() {
        this.config = this.deepClone(defaultConfig);
    }
    /**
     * Get current global configuration
     */
    getConfig() {
        return this.config;
    }
    /**
     * Update global configuration (deep merge)
     */
    updateConfig(updates) {
        const acceptedUpdates = validateSelectedOptionsConfigUpdate(updates);
        this.config = this.deepMerge(this.config, acceptedUpdates);
    }
    /**
     * Reset to default configuration
     */
    resetConfig() {
        this.config = this.deepClone(defaultConfig);
    }
    /**
     * Merge component-level config with global config
     * Component-level config takes precedence
     */
    mergeWithComponentConfig(componentConfig) {
        return this.deepMerge(this.deepClone(this.config), componentConfig);
    }
    deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }
    deepMerge(target, source) {
        const result = { ...target };
        // PERF: Avoid for...in, use Object.keys for predictable iteration
        const keys = Object.keys(source);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (Object.prototype.hasOwnProperty.call(source, key)) {
                const sourceValue = source[key];
                const targetValue = result[key];
                if (sourceValue && typeof sourceValue === 'object' && !Array.isArray(sourceValue)) {
                    result[key] = this.deepMerge(targetValue && typeof targetValue === 'object' ? targetValue : {}, sourceValue);
                }
                else {
                    result[key] = sourceValue;
                }
            }
        }
        return result;
    }
}
/**
 * Singleton instance
 */
const selectConfig = new SelectConfigManager();
/**
 * Helper function to configure select globally
 */
function configureSelect(config) {
    selectConfig.updateConfig(config);
}
/**
 * Helper function to reset select configuration
 */
function resetSelectConfig() {
    selectConfig.resetConfig();
}

const DEFAULT_CONFIG = {
    protocol: 'legacy',
    searchMode: 'local',
    paginationMode: 'page',
    firstPage: 1,
    minSearchCharacters: 0,
};
const ALLOWED_FIELDS = new Set([
    'protocol',
    'searchMode',
    'paginationMode',
    'firstPage',
    'fetchLimit',
    'minSearchCharacters',
]);
function issue(path, code, message) {
    return { path, code, message };
}
function isRecord$1(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function validatePositiveSafeInteger(candidate, key, issues) {
    const value = candidate[key];
    if (value === undefined)
        return;
    if (typeof value !== 'number') {
        issues.push(issue(key, 'invalid-type', `${key} must be a number.`));
        return;
    }
    if (!Number.isSafeInteger(value) || value <= 0) {
        issues.push(issue(key, 'invalid-positive-integer', `${key} must be a positive safe integer.`));
    }
}
function validateNonNegativeSafeInteger(candidate, issues) {
    const value = candidate.minSearchCharacters;
    if (value === undefined)
        return;
    if (typeof value !== 'number') {
        issues.push(issue('minSearchCharacters', 'invalid-type', 'minSearchCharacters must be a number.'));
        return;
    }
    if (!Number.isSafeInteger(value) || value < 0) {
        issues.push(issue('minSearchCharacters', 'invalid-value', 'minSearchCharacters must be a non-negative safe integer.'));
    }
}
/** Validate a complete effective per-instance data-loading configuration. */
function validateDataLoadingConfig(candidate) {
    if (!isRecord$1(candidate)) {
        return {
            valid: false,
            issues: [issue('dataLoading', 'invalid-type', 'dataLoading must be a plain object.')],
        };
    }
    const issues = [];
    for (const key of Object.keys(candidate).filter((candidateKey) => !ALLOWED_FIELDS.has(candidateKey)).sort()) {
        issues.push(issue(key, 'unknown-field', `Unknown dataLoading field: ${key}.`));
    }
    const protocolValue = candidate.protocol;
    const protocol = protocolValue === undefined ? DEFAULT_CONFIG.protocol : protocolValue;
    if (typeof protocol !== 'string') {
        issues.push(issue('protocol', 'invalid-type', 'protocol must be a string.'));
    }
    else if (protocol !== 'legacy' && protocol !== 'acknowledged') {
        issues.push(issue('protocol', 'invalid-value', 'protocol must be legacy or acknowledged.'));
    }
    const searchModeValue = candidate.searchMode;
    const searchMode = searchModeValue === undefined ? DEFAULT_CONFIG.searchMode : searchModeValue;
    if (typeof searchMode !== 'string') {
        issues.push(issue('searchMode', 'invalid-type', 'searchMode must be a string.'));
    }
    else if (searchMode !== 'local' && searchMode !== 'remote' && searchMode !== 'hybrid') {
        issues.push(issue('searchMode', 'invalid-value', 'searchMode must be local, remote, or hybrid.'));
    }
    const paginationModeValue = candidate.paginationMode;
    const paginationMode = paginationModeValue === undefined ? DEFAULT_CONFIG.paginationMode : paginationModeValue;
    if (typeof paginationMode !== 'string') {
        issues.push(issue('paginationMode', 'invalid-type', 'paginationMode must be a string.'));
    }
    else if (paginationMode !== 'page' && paginationMode !== 'cursor') {
        issues.push(issue('paginationMode', 'invalid-value', 'paginationMode must be page or cursor.'));
    }
    validatePositiveSafeInteger(candidate, 'firstPage', issues);
    validatePositiveSafeInteger(candidate, 'fetchLimit', issues);
    validateNonNegativeSafeInteger(candidate, issues);
    if (protocol === 'legacy' && (searchMode === 'remote' || searchMode === 'hybrid')) {
        issues.push(issue('searchMode', 'requires-acknowledged-protocol', 'Remote and hybrid search require the acknowledged protocol.'));
    }
    if (protocol === 'legacy' && paginationMode === 'cursor') {
        issues.push(issue('paginationMode', 'requires-acknowledged-protocol', 'Cursor pagination requires the acknowledged protocol.'));
    }
    if (issues.length > 0)
        return { valid: false, issues };
    const resolved = {
        protocol: protocol,
        searchMode: searchMode,
        paginationMode: paginationMode,
        firstPage: candidate.firstPage === undefined ? DEFAULT_CONFIG.firstPage : candidate.firstPage,
        minSearchCharacters: candidate.minSearchCharacters === undefined
            ? DEFAULT_CONFIG.minSearchCharacters
            : candidate.minSearchCharacters,
        ...(candidate.fetchLimit === undefined ? {} : { fetchLimit: candidate.fetchLimit }),
    };
    return { valid: true, value: resolved };
}

/** Projects existing engine state into accessibility semantics without DOM data. */
function deriveAccessibilityState(state, context = {}) {
    const required = state.selection.required;
    const invalid = context.invalid ?? false;
    return {
        expanded: state.popup === 'open',
        disabled: state.disabled,
        readonly: context.readonly ?? false,
        searchable: context.searchable ?? false,
        multiple: state.selection.multiple,
        required,
        invalid,
        busy: state.dataStatus === 'loading',
        activeKey: state.activeKey,
        selectedKeys: state.selectedKeys,
        disabledKeys: state.selection.disabledKeys,
        popupRole: 'listbox',
        label: context.label ?? {},
        validation: {
            required,
            invalid,
            errorMessage: context.errorMessage ?? null,
            errorDescriptionId: context.errorDescriptionId ?? null,
        },
    };
}
function uniqueIds(ids) {
    return [...new Set(ids.filter((id) => Boolean(id)))];
}
function getLabelledBy(label) {
    return uniqueIds([label.labelId, ...(label.labelledBy ?? [])]);
}
function getDescribedBy(state) {
    return uniqueIds([
        ...(state.label.describedBy ?? []),
        state.validation.errorDescriptionId,
    ]);
}
/** Computes combobox semantics without reading from or writing to the DOM. */
function computeComboboxAccessibility(state, controlsId = null) {
    return {
        role: 'combobox',
        expanded: state.expanded,
        disabled: state.disabled,
        readonly: state.readonly,
        autocomplete: state.searchable ? 'list' : 'none',
        multiple: state.multiple,
        required: state.required,
        invalid: state.invalid,
        activeKey: state.activeKey,
        controlsId,
        labelledBy: getLabelledBy(state.label),
        describedBy: getDescribedBy(state),
        ariaLabel: state.label.ariaLabel ?? null,
        ariaDescription: state.label.ariaDescription ?? null,
    };
}
/** Computes listbox semantics; the supplied label IDs remain caller-owned data. */
function computeListboxAccessibility(state) {
    return {
        role: state.popupRole,
        multiple: state.multiple,
        busy: state.busy,
        labelledBy: getLabelledBy(state.label),
        ariaLabel: state.label.ariaLabel ?? null,
    };
}
/** Computes one option's semantic state from stable identity, never its index. */
function computeOptionAccessibility(state, key) {
    const disabled = state.disabled || state.disabledKeys.has(key);
    return {
        key,
        selected: state.selectedKeys.has(key),
        disabled,
        active: !disabled && state.activeKey === key,
    };
}
/**
 * Produces semantic accessibility effects. IDs and rendered option keys are
 * caller inputs; this function does not inspect the DOM or perform side effects.
 */
function computeAccessibilityEffects(state, options) {
    return [
        {
            type: 'SYNC_COMBOBOX_ARIA',
            ...computeComboboxAccessibility(state, options.controlsId ?? null),
        },
        {
            type: 'SYNC_LISTBOX_ARIA',
            ...computeListboxAccessibility(state),
        },
        ...options.optionKeys.map((key) => ({
            type: 'SYNC_OPTION_ARIA',
            ...computeOptionAccessibility(state, key),
        })),
        ...(options.announcements ?? []).map((announcement) => ({
            type: 'ANNOUNCE',
            ...announcement,
        })),
        ...(options.focusIntents ?? []).map((focusIntent) => ({
            type: 'FOCUS_INTENT',
            ...focusIntent,
        })),
    ];
}

function setBooleanAttribute(element, name, value) {
    element.setAttribute(name, String(value));
}
function setOptionalAttribute(element, name, value) {
    if (value) {
        element.setAttribute(name, value);
    }
    else {
        element.removeAttribute(name);
    }
}
function setIdListAttribute(element, name, ids) {
    setOptionalAttribute(element, name, ids.length > 0 ? ids.join(' ') : null);
}
function applyCombobox(effect, targets) {
    const combobox = targets.combobox;
    if (!combobox)
        return;
    combobox.setAttribute('role', effect.role);
    setBooleanAttribute(combobox, 'aria-expanded', effect.expanded);
    setBooleanAttribute(combobox, 'aria-disabled', effect.disabled);
    setBooleanAttribute(combobox, 'aria-readonly', effect.readonly);
    setBooleanAttribute(combobox, 'aria-required', effect.required);
    setBooleanAttribute(combobox, 'aria-invalid', effect.invalid);
    combobox.setAttribute('aria-autocomplete', effect.autocomplete);
    setOptionalAttribute(combobox, 'aria-controls', effect.controlsId);
    setIdListAttribute(combobox, 'aria-labelledby', effect.labelledBy);
    setIdListAttribute(combobox, 'aria-describedby', effect.describedBy);
    setOptionalAttribute(combobox, 'aria-label', effect.ariaLabel);
    setOptionalAttribute(combobox, 'aria-description', effect.ariaDescription);
    const activeOption = effect.activeKey == null
        ? null
        : targets.getOptionByKey?.(effect.activeKey) ?? null;
    setOptionalAttribute(combobox, 'aria-activedescendant', activeOption?.id || null);
}
function applyListbox(effect, targets) {
    const listbox = targets.listbox;
    if (!listbox)
        return;
    listbox.setAttribute('role', effect.role);
    if (effect.multiple)
        listbox.setAttribute('aria-multiselectable', 'true');
    else
        listbox.removeAttribute('aria-multiselectable');
    if (effect.busy)
        listbox.setAttribute('aria-busy', 'true');
    else
        listbox.removeAttribute('aria-busy');
    setIdListAttribute(listbox, 'aria-labelledby', effect.labelledBy);
    setOptionalAttribute(listbox, 'aria-label', effect.ariaLabel);
}
function applyOption(effect, targets) {
    const option = targets.getOptionByKey?.(effect.key);
    if (!option)
        return;
    option.setAttribute('role', 'option');
    setBooleanAttribute(option, 'aria-selected', effect.selected);
    if (effect.disabled)
        option.setAttribute('aria-disabled', 'true');
    else
        option.removeAttribute('aria-disabled');
}
function applyFocusIntent(target, targets, options) {
    if (!options.applyFocus || target === 'none')
        return;
    const focusTarget = target === 'input'
        ? targets.focusTargets?.input
        : target === 'clear-button'
            ? targets.focusTargets?.clearButton
            : targets.focusTargets?.getActiveOption?.();
    focusTarget?.focus();
}
/** Applies engine accessibility effects to caller-owned web DOM targets. */
function applyAccessibilityEffects(effects, targets, options = {}) {
    for (const effect of effects) {
        switch (effect.type) {
            case 'SYNC_COMBOBOX_ARIA':
                applyCombobox(effect, targets);
                break;
            case 'SYNC_LISTBOX_ARIA':
                applyListbox(effect, targets);
                break;
            case 'SYNC_OPTION_ARIA':
                applyOption(effect, targets);
                break;
            case 'ANNOUNCE':
                if (targets.liveRegion) {
                    targets.liveRegion.setAttribute('aria-live', effect.politeness);
                    targets.liveRegion.setAttribute('aria-atomic', 'true');
                    targets.liveRegion.textContent = effect.message;
                }
                break;
            case 'FOCUS_INTENT':
                applyFocusIntent(effect.target, targets, options);
                break;
        }
    }
}

/**
 * W1-R4B — Popup presentation ownership.
 *
 * Browser-platform subsystem that owns the *visual* presentation lifecycle of a
 * single popup (dropdown) element. It is the sole owner of:
 *
 *   - the popup's DOM interactivity attributes (`inert`, `aria-hidden`),
 *   - the popup's visual display state (`display: block|none`),
 *   - the visual exit transition resource (the bounded timer + animationend
 *     listener + `data-motion="closing"` marker),
 *   - exit cancellation, stale-safe completion, and resource cleanup,
 *   - reduced-motion handling (defer to the browser's computed animations).
 *
 * It explicitly does NOT own:
 *   - authoritative popup open/closed state (the selection engine),
 *   - active/selected identity,
 *   - public event emission or callbacks,
 *   - keyboard interpretation,
 *   - rendering plans or async data requests.
 *
 * The owner passes narrow, explicit collaborators (the dropdown element and a
 * `isSemanticallyClosed` predicate). It never receives the EnhancedSelect
 * instance, so it cannot reach engine/DOM state it does not own and it retains
 * no reference back into a possibly-disconnected component.
 */
const DEFAULT_MAX_EXIT_MS = 10000;
/** Grace added to the computed exit duration before the fallback timer fires. */
const EXIT_TIMER_GRACE_MS = 34;
const CLOSING_MARKER = 'closing';
class PopupPresentation {
    constructor(options) {
        this.exitTimer = null;
        this.onExitAnimationEnd = (event) => {
            if (event.target !== this.popup || !this.isSemanticallyClosed())
                return;
            if (this.popup.getAttribute('data-motion') !== CLOSING_MARKER)
                return;
            // A composite consumer animation must finish all timelines, not just the first.
            const names = getComputedStyle(this.popup).animationName
                .split(',').map((name) => name.trim()).filter((name) => name && name !== 'none');
            if (names.length > 1)
                return; // bounded timeout waits for the longest timeline
            if (event.animationName && names[0] && event.animationName !== names[0])
                return;
            this.finishExit();
        };
        this.popup = options.popup;
        this.isSemanticallyClosed = options.isSemanticallyClosed;
        this.maxExitDurationMs = options.maxExitDurationMs ?? DEFAULT_MAX_EXIT_MS;
    }
    /**
     * Make the popup interactive and visible. Cancels any in-flight exit so a
     * reopen during the exit animation wins, and restores interactivity.
     */
    presentOpen() {
        this.cancelExit();
        this.popup.removeAttribute('inert');
        this.popup.removeAttribute('aria-hidden');
        this.popup.style.display = 'block';
    }
    /**
     * Begin the visual exit for an already semantically-closed popup. Interactivity
     * (inert + aria-hidden) is applied immediately so the closed popup cannot be
     * interacted with during the animation; only the visual display waits.
     * `immediate` forces instant display:none (disconnect / reduced motion path).
     */
    beginExit(immediate) {
        this.cancelExit();
        this.popup.setAttribute('inert', '');
        this.popup.setAttribute('aria-hidden', 'true');
        if (immediate || this.popup.style.display === 'none') {
            this.popup.style.display = 'none';
            return;
        }
        this.popup.setAttribute('data-motion', CLOSING_MARKER);
        const duration = this.getExitDurationMs();
        if (duration <= 0) {
            this.finishExit();
            return;
        }
        // animationend optimizes normal completion; timeout handles missing/cancelled events.
        this.popup.addEventListener('animationend', this.onExitAnimationEnd);
        this.exitTimer = window.setTimeout(() => this.finishExit(), duration + EXIT_TIMER_GRACE_MS);
    }
    /**
     * Force the popup hidden and release all exit resources, without consulting
     * the animation. Used by disconnect cleanup where a mounted-but-not-interactive
     * popup must not survive. Idempotent.
     */
    hideImmediately() {
        this.cancelExit();
        this.popup.setAttribute('inert', '');
        this.popup.setAttribute('aria-hidden', 'true');
        this.popup.style.display = 'none';
    }
    /** Release all owned resources (timer, listener, marker). Idempotent. */
    cancelExit() {
        if (this.exitTimer !== null) {
            window.clearTimeout(this.exitTimer);
            this.exitTimer = null;
        }
        this.popup.removeEventListener('animationend', this.onExitAnimationEnd);
        this.popup.removeAttribute('data-motion');
    }
    /** True while a visual exit is pending (timer armed or marker present). */
    isExitPending() {
        return this.exitTimer !== null || this.popup.getAttribute('data-motion') === CLOSING_MARKER;
    }
    /** True if exit cleanup currently holds no resources. */
    isClean() {
        return this.exitTimer === null && this.popup.getAttribute('data-motion') === null;
    }
    finishExit() {
        // Stale-safe: if a newer open has already begun (semantically open or the
        // closing marker was cleared), do not hide the freshly opened popup.
        if (!this.isSemanticallyClosed() || this.popup.getAttribute('data-motion') !== CLOSING_MARKER)
            return;
        this.cancelExit();
        this.popup.style.display = 'none';
    }
    /**
     * CSS animations may be disabled or customized by consumers; never wait
     * forever. Reduced motion short-circuits to an immediate exit.
     */
    getExitDurationMs() {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
            return 0;
        const style = getComputedStyle(this.popup);
        const names = style.animationName.split(',').map((value) => value.trim());
        if (!names.length || names.every((name) => !name || name === 'none'))
            return 0;
        const toMs = (value) => {
            const trimmed = value.trim();
            const parsed = Number.parseFloat(trimmed);
            if (!Number.isFinite(parsed))
                return 0;
            return trimmed.endsWith('ms') ? parsed : trimmed.endsWith('s') ? parsed * 1000 : 0;
        };
        const durations = style.animationDuration.split(',');
        const delays = style.animationDelay.split(',');
        const counts = style.animationIterationCount.split(',');
        const maximum = names.reduce((max, name, index) => {
            if (!name || name === 'none')
                return max;
            const duration = toMs(durations[index % durations.length] ?? '0s');
            const delay = toMs(delays[index % delays.length] ?? '0s');
            const count = Number.parseFloat(counts[index % counts.length] ?? '1');
            const iterations = Number.isFinite(count) ? Math.max(0, count) : 1;
            return Math.max(max, Math.max(0, duration * iterations + delay));
        }, 0);
        return Math.min(maximum, this.maxExitDurationMs);
    }
}

/**
 * Sole owner of the detached selected-record cache.
 *
 * Engine `selectedKeys` is the identity authority; the registry resolves the
 * *currently loaded* record for a key. When a selected key is temporarily
 * absent from the loaded dataset, this cache retains the last known record so
 * that `getSelectedItems()` / `getSelectedValues()` keep resolving. The cache
 * is instance-scoped (never global) and is the single owner of retained
 * selection records.
 */
class SelectedRecordCache {
    constructor() {
        this._records = new Map();
    }
    /** Resolve the best available record: current registry wins, then retained cache. */
    resolve(key, registry) {
        return registry.keyToRecord.get(key) ?? this._records.get(key);
    }
    /** Retain a record for a key (used when a selected record must survive detachment). */
    retain(key, record) {
        this._records.set(key, record);
    }
    /** Forget any retained record for a key (e.g. when the identity is deselected). */
    forget(key) {
        this._records.delete(key);
    }
    has(key) {
        return this._records.has(key);
    }
    get size() {
        return this._records.size;
    }
    keys() {
        return this._records.keys();
    }
    /**
     * Reconcile the retained cache against the authoritative selected-key set:
     * drop entries no longer selected, refresh entries whose key is now present
     * in the registry. This is the only pruning path — it never clears a key
     * that is still selected (preserving detached-selection persistence).
     */
    reconcile(selectedKeys, registry) {
        for (const key of [...this._records.keys()]) {
            if (!selectedKeys.has(key))
                this._records.delete(key);
        }
        for (const key of selectedKeys) {
            const record = registry.keyToRecord.get(key);
            if (record)
                this._records.set(key, record);
        }
    }
    /**
     * Fused reconcile + projection: prunes the retained cache to the selected set,
     * refreshes retained records for keys currently in the registry, and builds the
     * legacy indices/items — all in a single pass over `selectedKeys`.
     *
     * Semantically identical to `reconcile()` followed by `projectSelection()`, but
     * iterates the (potentially large) selected-key set once instead of twice,
     * keeping per-sync cost proportional to a single pass (parity with the
     * pre-extraction single-loop projection). Indices/items are built from the
     * current registry only (detached keys remain retained in the cache but are
     * excluded from the legacy projection, exactly as `projectSelection` does).
     */
    reconcileAndProject(selectedKeys, registry) {
        for (const key of [...this._records.keys()]) {
            if (!selectedKeys.has(key))
                this._records.delete(key);
        }
        const selectedIndices = new Set();
        const selectedItems = new Map();
        for (const key of selectedKeys) {
            const record = registry.keyToRecord.get(key);
            if (!record)
                continue;
            this._records.set(key, record);
            selectedIndices.add(record.index);
            selectedItems.set(record.index, record.item);
        }
        return { selectedIndices, selectedItems };
    }
}
/**
 * Resolve selected records in engine iteration order.
 * Registry record wins over the retained cache; keys with no resolvable record
 * are skipped (they contribute neither index nor item to legacy projections).
 */
function resolveSelectedEntries(selectedKeys, registry, cache) {
    const entries = [];
    for (const key of selectedKeys) {
        const record = cache.resolve(key, registry);
        if (record)
            entries.push({ key, index: record.index, item: record.item });
    }
    return entries;
}
/**
 * Derive the legacy active projection from the engine active key and the
 * current registry. Independent of selection state.
 */
function projectActive(activeKey, registry) {
    const activeIndex = activeKey === null
        ? -1
        : registry.keyToIndex.get(activeKey) ?? -1;
    return { activeIndex };
}
/** Reconstruct the selected-key set implied by the legacy selected-indices snapshot. */
function projectedSelectedKeysSnapshot(selectedIndices, registry) {
    return new Set([...selectedIndices]
        .map((index) => registry.indexToKey.get(index))
        .filter((key) => key !== undefined));
}
/** Reconstruct the active key implied by the legacy active-index snapshot. */
function projectedActiveKeySnapshot(activeIndex, registry) {
    return activeIndex < 0
        ? null
        : registry.indexToKey.get(activeIndex) ?? null;
}
/**
 * Development-time assertion: the legacy selection projection must be
 * consistent with the engine selected keys for every currently-registered
 * selected key, and must not contain keys absent from the engine. Throws a
 * descriptive error on divergence (parity with the pre-extraction assertion).
 */
function assertSelectionProjection(projection, engineSelectedKeys, registry, context) {
    const legacyKeys = projectedSelectedKeysSnapshot(projection.selectedIndices, registry);
    if (projection.selectedItems.size !== projection.selectedIndices.size
        || [...projection.selectedIndices].some((index) => !projection.selectedItems.has(index))
        || [...engineSelectedKeys].some((key) => registry.keyToRecord.has(key) && !legacyKeys.has(key))
        || [...legacyKeys].some((key) => !engineSelectedKeys.has(key))) {
        throw new Error(`[Smilodon Phase2] Selection projection failed in ${context}: compatibility=${JSON.stringify([...legacyKeys])}, engine=${JSON.stringify([...engineSelectedKeys])}`);
    }
}
/**
 * Development-time assertion: the legacy active projection must match the
 * engine active key exactly. Throws a descriptive error on divergence.
 */
function assertActiveProjection(projection, engineActiveKey, registry, context) {
    const legacyKey = projectedActiveKeySnapshot(projection.activeIndex, registry);
    if (legacyKey !== engineActiveKey && !Object.is(legacyKey, engineActiveKey)) {
        throw new Error(`[Smilodon Phase2] Active projection failed in ${context}: compatibility=${String(legacyKey)}, engine=${String(engineActiveKey)}`);
    }
}
/**
 * Build a retained record for a selected entry that has no current registry
 * record. Mirrors the pre-extraction synthetic-record construction used when a
 * selection must be retained for an item that is not (yet) registered.
 */
function buildRetainedRecord(entry, label, value) {
    return {
        key: entry.key,
        item: entry.item,
        index: entry.index,
        label,
        value,
        disabled: Boolean(entry.item?.disabled),
        groupKey: entry.item?.group == null
            ? null
            : String(entry.item.group),
    };
}

/**
 * Static default stylesheet for the enhanced-select web component.
 *
 * W1-R1 extraction: this module owns the immutable presentation data that was
 * previously embedded inline inside EnhancedSelect#_initializeStyles().
 *
 * Boundary rules (see W1-R1 evidence report):
 * - No browser-global access at evaluation time (pure string constant).
 * - No instance state, no custom-element registration, no EnhancedSelect dependency.
 * - No runtime CSS compilation or transformation.
 * - Must be imported *by* EnhancedSelect; nothing here may import EnhancedSelect or
 *   any framework adapter, engine state machine, DOM controller, or global config.
 *
 * The string below is byte-for-byte identical to the literal it replaced.
 * Parity is guarded by tests/enhanced-select-default-styles-parity.spec.ts.
 */
const DEFAULT_ENHANCED_SELECT_STYLES = `
      /* ═══════════════════════════════════════════════════════════════════════════
         ELEGANT SELECT COMPONENT — Refined Design System
         Formal aesthetics with sophisticated microinteractions
       ═══════════════════════════════════════════════════════════════════════════ */

      @layer smilodon-input-content-fallback {
        .input-container.input-container--multi:not([data-multi-scroll-mode="horizontal"]) .input-content {
          padding-inline-end: var(--select-multi-input-end-gap, 12px);
        }
      }
      
      :host {
        --select-primary: #1a1a2e;
        --select-primary-light: #16213e;
        --select-accent: #0f3460;
        --select-accent-hover: #e94560;
        --select-surface: #ffffff;
        --select-surface-elevated: rgba(0, 0, 0, 0.04);
        --select-border: #e1e5eb;
        --select-border-focus: #0f3460;
        --select-text: #1a1a2e;
        --select-text-muted: #6b7280;
        --select-text-placeholder: #9ca3af;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.12);
        --select-shadow-focus: 0 0 0 3px rgba(15, 52, 96, 0.12);
        --select-radius-sm: 6px;
        --select-radius-md: 10px;
        --select-radius-lg: 14px;
        --select-transition-fast: 150ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-smooth: 250ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-bounce: 350ms cubic-bezier(0.34, 1.56, 0.64, 1);
        --select-badge-animation: badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-badge-exit-from-opacity: 1;
        --select-badge-exit-from-transform: scale(1) translateY(0);
        --select-badge-exit-to-opacity: 0;
        --select-badge-exit-to-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-from-opacity: 0;
        --select-badge-enter-from-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-to-opacity: 1;
        --select-badge-enter-to-transform: scale(1) translateY(0);
        --select-badge-active-transform: scale(0.98);
        --select-badge-hover-transform: scale(1.02);
        --select-badge-letter-spacing: 0.01em;
        --select-badge-hover-shadow: var(--select-shadow-md), inset 0 1px 0 rgba(255, 255, 255, 0.15);
        --select-badge-remove-icon-size: 10px;
        --select-badge-remove-icon-color: currentColor;
        --select-badge-remove-icon-font-size: inherit;
        --select-badge-remove-icon-line-height: 1;
        --select-badge-remove-icon-transform: none;
        --select-badge-remove-icon-opacity: 1;
        --select-badge-remove-focus-outline: 2px solid rgba(255, 255, 255, 0.5);
        --select-badge-remove-focus-offset: 1px;
        --select-badge-remove-hover-transform: scale(1.15) rotate(90deg);
        --select-badge-remove-active-transform: scale(0.95) rotate(90deg);
        --select-input-hover-border: var(--select-border-focus);
        --select-input-hover-shadow: var(--select-shadow-sm), 0 0 0 1px rgba(15, 52, 96, 0.05);
        --select-input-font-weight: 450;
        --select-input-letter-spacing: 0.01em;
        --select-input-disabled-opacity: 0.6;
        --select-input-overflow-x: hidden;
        --select-input-align-items: center;
        --select-input-align-content: center;
        --select-input-align-self: center;
        --select-multi-input-max-height: 160px;
        --select-multi-input-overflow-x: hidden;
        --select-multi-input-overflow-y: auto;
        --select-multi-input-flex-wrap: wrap;
        --select-multi-input-align-content: flex-start;
        --select-multi-input-horizontal-height: var(--select-input-min-height, 48px);
        --select-multi-input-horizontal-input-flex: 0 0 var(--select-multi-input-min-width, 96px);
        --select-multi-input-horizontal-cursor: grab;
        --select-multi-input-horizontal-active-cursor: grabbing;
        --select-multi-input-end-gap: 12px;
        --select-multi-separator-inset-block: 10px;
        --select-multi-separator-height: auto;
        --select-multi-action-surface-bg: var(--select-input-bg, var(--select-surface));
        --select-multi-action-divider: 1px solid var(--select-border);
        --select-separator-width: 1px;
        --select-separator-inset-block: 10px;
        --select-separator-height: auto;
        --select-separator-display: block;
        --select-separator-opacity: 0.6;
        --select-separator-active-opacity: 1;
        --select-separator-position: var(--select-arrow-width, 42px);
        --select-separator-position-with-clear: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
        --select-separator-dark-bg: linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        );
        --select-arrow-open-transform: rotate(180deg);
        --select-clear-button-hover-transform: translateY(-50%) scale(1.1);
        --select-clear-button-active-transform: translateY(-50%) scale(0.95);
        --select-clear-button-focus-offset: 2px;
        --select-clear-icon-size: 14px;
        --select-dropdown-top: calc(100% + 6px);
        --select-dropdown-bottom: calc(100% + 6px);
        --select-dropdown-animation: dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
        --select-dropdown-exit-animation: dropdownExit 160ms cubic-bezier(0.4, 0, 1, 1) forwards;
        --select-dropdown-exit-from-opacity: 1;
        --select-dropdown-exit-from-transform: translateY(0) scale(1);
        --select-dropdown-exit-to-opacity: 0;
        --select-dropdown-exit-to-transform: translateY(-8px) scale(0.98);
        --select-dropdown-top-exit-to-transform: translateY(8px) scale(0.98);
        --select-dropdown-enter-from-opacity: 0;
        --select-dropdown-enter-from-transform: translateY(-8px) scale(0.98);
        --select-dropdown-enter-to-opacity: 1;
        --select-dropdown-enter-to-transform: translateY(0) scale(1);
        --select-dropdown-top-transform-origin: bottom center;
        --select-dropdown-top-enter-from-transform: translateY(8px) scale(0.98);
        --select-dropdown-padding: 6px;
        --select-dropdown-scroll-behavior: smooth;
        --select-dropdown-transform-origin: top center;
        --select-scrollbar-width: 6px;
        --select-scrollbar-thumb-radius: 3px;
        --select-option-hover-enabled: 1;
        --select-option-hover-transform: none;
        --select-option-font-weight: 450;
        --select-option-margin: 2px 0;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-option-disabled-opacity: 0.5;
        --select-option-disabled-cursor: not-allowed;
        --select-option-active-outline: none;
        --select-option-active-outline-offset: -2px;
        --select-option-selected-active-bg: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        --select-option-selected-active-color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
        --select-option-selected-active-border: var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none)));
        --select-option-selected-active-shadow: var(--select-option-active-shadow, none);
        --select-option-selected-active-transform: var(--select-option-active-transform, none);
        --select-option-selected-active-outline: none;
        --select-option-selected-active-outline-offset: -2px;
        --select-option-selected-indicator-display: block;
        --select-option-selected-indicator-width: 3px;
        --select-option-selected-indicator-height: 60%;
        --select-option-selected-indicator-bg: var(--select-accent);
        --select-option-selected-indicator-radius: 0 2px 2px 0;
        --select-option-selected-indicator-left: 0;
        --select-option-selected-indicator-top: 50%;
        --select-option-selected-indicator-transform: translateY(-50%);
        --select-option-selected-indicator-animation: selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-option-selected-indicator-from-height: 0;
        --select-option-selected-indicator-to-height: 60%;
        --select-option-selected-indicator-from-opacity: 0;
        --select-option-selected-indicator-to-opacity: 1;
        --select-option-pressed-transform: none;
        --select-option-selected-pressed-transform: none;
        --select-button-hover-transform: translateY(-1px);
        --select-button-active-transform: translateY(0) scale(0.98);
        --select-button-font-weight: 550;
        --select-button-letter-spacing: 0.02em;
        --select-spinner-animation: spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        --select-searching-spinner-active-color: var(--select-accent);
        --select-badge-remove-margin-left: 2px;
        --select-badge-remove-radius: 50%;
        --select-badge-remove-font-weight: 600;
        --select-empty-gap: 8px;
        --select-searching-gap: 8px;
        --select-searching-spinner-size: 24px;
        --select-searching-spinner-border: 2px solid var(--select-border);
        --select-searching-spinner-animation: var(--select-spinner-animation);
        --select-group-header-separator-margin-top: 0;
        --select-group-header-separator-padding-top: 0;
        --select-group-header-separator-border-top: none;
        --select-reduced-motion-duration: 0.01ms;
        --select-reduced-motion-iteration-count: 1;
        --select-high-contrast-indicator-width: 4px;
        --select-high-contrast-focus-outline-width: 3px;
        --select-high-contrast-focus-outline-color: Highlight;
        --select-touch-target-min-height: 44px;
        --select-badge-dark-bg: linear-gradient(135deg, var(--select-accent) 0%, #4f46e5 100%);
        --select-host-z-index: auto;
        --select-host-open-z-index: var(--select-dropdown-z-index, 1000);
        --select-ancestor-open-z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
        
        display: block;
        position: relative;
        z-index: var(--select-host-z-index, auto);
        width: var(--select-width, 100%);
        height: var(--select-height, auto);
        font-family: var(--select-font-family, inherit);
        font-size: var(--select-font-size, inherit);
        line-height: var(--select-line-height, inherit);
        color: var(--select-color, inherit);
      }

      :host([data-open="true"]) {
        z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
      }

      :host([dir="ltr"]) {
        direction: ltr;
      }

      :host([dir="rtl"]) {
        direction: rtl;
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Selection Badges — Refined pill design with elegant interactions
       ───────────────────────────────────────────────────────────────────────── */
      
      .selection-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--select-badge-gap, 6px);
        flex: 0 1 auto;
        width: var(--select-badge-width, auto);
        min-width: var(--select-badge-min-width, 0);
        height: var(--select-badge-height, auto);
        min-height: var(--select-badge-min-height, 26px);
        padding: var(--select-badge-padding, 4px 10px 4px 12px);
        margin: var(--select-badge-margin, 3px);
        background: var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%));
        color: var(--select-badge-color, #ffffff);
        border: var(--select-badge-border, none);
        border-radius: var(--select-badge-border-radius, 999px);
        box-shadow: var(--select-badge-shadow, var(--select-shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.1));
        box-sizing: border-box;
        font-size: var(--select-badge-font-size, 0.8667em);
        font-weight: var(--select-badge-font-weight, 500);
        line-height: var(--select-badge-line-height, 1.2);
        letter-spacing: var(--select-badge-letter-spacing);
        max-width: var(--select-badge-max-width, 100%);
        overflow: hidden;
        transform: scale(1);
        transition: 
          transform var(--select-transition-bounce),
          box-shadow var(--select-transition-fast),
          background var(--select-transition-fast);
        animation: var(--select-badge-enter-animation, var(--select-badge-animation));
      }

      .selection-badge[data-motion="exiting"] {
        animation: var(--select-badge-exit-animation, none);
        pointer-events: none;
        transition: none;
      }
      
      @keyframes badgeEnter {
        0% {
          opacity: var(--select-badge-enter-from-opacity);
          transform: var(--select-badge-enter-from-transform);
        }
        100% {
          opacity: var(--select-badge-enter-to-opacity);
          transform: var(--select-badge-enter-to-transform);
        }
      }

      @keyframes badgeExit {
        0% {
          opacity: var(--select-badge-exit-from-opacity, 1);
          transform: var(--select-badge-exit-from-transform, scale(1) translateY(0));
        }
        100% {
          opacity: var(--select-badge-exit-to-opacity, 0);
          transform: var(--select-badge-exit-to-transform, scale(0.8) translateY(-4px));
        }
      }
      
      .selection-badge:hover {
        background: var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%)));
        color: var(--select-badge-hover-color, var(--select-badge-color, #ffffff));
        border: var(--select-badge-hover-border, var(--select-badge-border, none));
        box-shadow: var(--select-badge-hover-shadow);
        transform: var(--select-badge-hover-transform);
      }

      .selection-badge:active {
        background: var(--select-badge-active-bg, var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%))));
        color: var(--select-badge-active-color, var(--select-badge-hover-color, var(--select-badge-color, #ffffff)));
        border: var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        box-shadow: var(--select-badge-active-shadow, var(--select-badge-hover-shadow));
        transform: var(--select-badge-active-transform);
      }

      .selection-badge-label {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--select-badge-label-color, inherit);
        font-size: var(--select-badge-label-font-size, inherit);
        font-weight: var(--select-badge-label-font-weight, inherit);
        line-height: var(--select-badge-label-line-height, var(--select-badge-line-height, 1.2));
        letter-spacing: var(--select-badge-label-letter-spacing, inherit);
        text-align: var(--select-badge-label-text-align, start);
      }

      .badge-remove {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-size, 18px);
        height: var(--select-badge-remove-size, 18px);
        min-width: var(--select-badge-remove-min-width, var(--select-badge-remove-size, 18px));
        min-height: var(--select-badge-remove-min-height, var(--select-badge-remove-size, 18px));
        padding: 0;
        margin-left: var(--select-badge-remove-margin-left);
        background: var(--select-badge-remove-bg, rgba(255, 255, 255, 0.2));
        border: var(--select-badge-remove-border, none);
        border-radius: var(--select-badge-remove-radius);
        color: var(--select-badge-remove-color, #ffffff);
        font-size: var(--select-badge-remove-font-size, 0.7333em);
        font-weight: var(--select-badge-remove-font-weight);
        line-height: 1;
        cursor: pointer;
        flex: 0 0 auto;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .badge-remove-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-icon-size, 10px);
        height: var(--select-badge-remove-icon-size, 10px);
        color: var(--select-badge-remove-icon-color, currentColor);
        font-size: var(--select-badge-remove-icon-font-size, inherit);
        line-height: var(--select-badge-remove-icon-line-height, 1);
        transform: var(--select-badge-remove-icon-transform, none);
        opacity: var(--select-badge-remove-icon-opacity, 1);
        pointer-events: none;
      }

      .badge-remove-icon > [data-smilodon-fallback-icon],
      .badge-remove-icon > [data-smilodon-react-icon-root] {
        display: contents;
      }

      .badge-remove-icon[data-smilodon-icon-owner="react"] > [data-smilodon-fallback-icon] {
        display: none;
      }

      .badge-remove-icon svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      
      .badge-remove:hover {
        background: var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9));
        color: var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff));
        border: var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none));
        box-shadow: var(--select-badge-remove-hover-shadow, none);
        transform: var(--select-badge-remove-hover-transform);
      }

      .badge-remove:focus-visible {
        outline: var(--select-badge-remove-focus-outline);
        outline-offset: var(--select-badge-remove-focus-offset);
      }
      
      .badge-remove:active {
        background: var(--select-badge-remove-active-bg, var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9)));
        color: var(--select-badge-remove-active-color, var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff)));
        border: var(--select-badge-remove-active-border, var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none)));
        box-shadow: var(--select-badge-remove-active-shadow, var(--select-badge-remove-hover-shadow, none));
        transform: var(--select-badge-remove-active-transform);
      }

      :host([dir="rtl"]) .badge-remove {
        margin-left: 0;
        margin-right: var(--select-badge-remove-margin-left);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Container — Sophisticated control shell
       ───────────��───────────────────────────────────────────────────────────── */
      
      .select-container {
        position: relative;
        width: 100%;
      }

      .selected-label-tooltip {
        position: fixed;
        z-index: 2147483000;
        box-sizing: border-box;
        width: max-content;
        max-width: min(24rem, calc(100vw - 16px));
        padding: 8px 10px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
        background: #18202e;
        color: #fff;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        font: 500 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        white-space: normal;
        overflow-wrap: anywhere;
        pointer-events: auto;
        direction: inherit;
      }

      .selected-label-tooltip[hidden] {
        display: none;
      }
      
      .input-container {
        position: relative;
        width: 100%;
        display: flex;
        align-items: var(--select-input-align-items, center);
        flex-wrap: nowrap;
        justify-content: var(--select-input-justify-content, flex-start);
        gap: var(--select-input-gap, 6px);
        padding: var(--select-input-padding, 10px 52px 10px 14px);
        height: var(--select-input-height, auto);
        min-height: var(--select-input-min-height, 48px);
        max-height: var(--select-input-max-height, 160px);
        overflow: hidden;
        padding: var(--select-multi-container-padding, 6px);
        align-content: var(--select-input-align-content, center);
        text-align: var(--select-input-text-align, start);
        background: var(--select-input-bg, var(--select-surface));
        font-size: var(--select-input-font-size, inherit);
        font-weight: var(--select-input-font-weight, 400);
        font-weight: var(--select-input-font-weight, 400);
        border: var(--select-input-border, 1.5px solid var(--select-border));
        border-radius: var(--select-input-border-radius, var(--select-radius-md));
        box-shadow: var(--select-shadow-sm);
        box-sizing: border-box;
        transition: 
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-smooth),
          transform var(--select-transition-fast);
      }

      .input-content {
        position: relative;
        display: flex;
        flex: 1 1 auto;
        width: 100%;
        min-width: 0;
        min-height: 0;
        align-self: stretch;
        align-items: var(--select-input-align-items, center);
        align-content: var(--select-input-align-content, center);
        justify-content: var(--select-input-justify-content, flex-start);
        flex-wrap: nowrap;
        gap: var(--select-input-gap, 6px);
        overflow-x: var(--select-input-overflow-x, hidden);
        overflow-y: var(--select-input-overflow-y, hidden);
        scrollbar-width: thin;
        box-sizing: border-box;
        padding: var(--select-input-content-padding, revert-layer);
      }
      
      .input-container:hover {
        border-color: var(--select-input-hover-border);
        box-shadow: var(--select-input-hover-shadow);
      }

      .input-container.input-container--single {
        flex-wrap: nowrap;
        align-content: center;
      }

      .input-container.input-container--multi {
        max-height: var(--select-multi-input-max-height, var(--select-multi-input-max-height-config, var(--select-input-max-height, 160px)));
        --select-multi-action-area-width: var(--select-arrow-width, 42px);
      }

      .input-container.input-container--multi .input-content {
        flex: 1 1 calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        max-width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        flex-wrap: var(--select-multi-input-flex-wrap, var(--select-multi-input-flex-wrap-config, wrap));
        align-content: var(--select-multi-input-align-content, var(--select-multi-input-align-content-config, flex-start));
        overflow-x: var(--select-multi-input-overflow-x, var(--select-multi-input-overflow-x-config, hidden));
        overflow-y: var(--select-multi-input-overflow-y, var(--select-multi-input-overflow-y-config, auto));
      }

      .input-container.input-container--multi .input-content .selection-badge {
        flex: 0 0 auto;
      }

      .input-container.input-container--multi.has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi::after {
        top: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        bottom: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        height: var(--select-multi-separator-height, auto);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] {
        align-items: stretch;
        height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        min-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        max-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        overflow: hidden;
      }

      /* A fixed-height chip row cannot fit its badges if the RTL shell keeps
         the 10px block padding intended for the ordinary input. Keep arrow /
         clear-control inline reservations, but give horizontal badges the
         available block size in both directions. The dedicated token allows
         consumers to opt back into explicit block padding. */
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control {
        padding-block: var(--select-multi-input-horizontal-padding-block, 0px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 100%;
        width: 100%;
        max-width: 100%;
        min-height: 0;
        height: 100%;
        cursor: var(--select-multi-input-horizontal-cursor, grab);
        align-items: center;
        align-content: center;
        flex-wrap: nowrap;
        overflow-y: hidden;
        overscroll-behavior-x: contain;
        overscroll-behavior-y: none;
        padding: var(--select-input-content-padding, 0);
        scroll-padding-inline-end: var(--select-multi-action-area-width, var(--select-arrow-width, 42px));
      }

      :host([data-smilodon-arrow-in-flow]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 auto;
        width: auto;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"]::after {
        display: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].is-dragging-scroll .input-content {
        cursor: var(--select-multi-input-horizontal-active-cursor, grabbing);
        user-select: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .selection-badge {
        flex: 0 0 auto;
        margin-top: 0;
        margin-bottom: 0;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > input.select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input[type="text"] {
        flex: var(--select-multi-input-horizontal-input-flex, 0 0 var(--select-multi-input-min-width, 96px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        border-left: var(--select-multi-action-divider, 1px solid var(--select-border));
        z-index: 4;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        border-left: none;
        border-right: var(--select-multi-action-divider, 1px solid var(--select-border));
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .clear-control-button {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        z-index: 4;
      }
      
      .input-container:focus-within {
        border-color: var(--select-input-focus-border, var(--select-border-focus));
        box-shadow: var(--select-shadow-focus), var(--select-shadow-sm);
      }
      
      /* Elegant separator line before arrow */
      .input-container::after {
        content: '';
        display: var(--select-separator-display, block);
        position: absolute;
        top: var(--select-separator-inset-block, 10px);
        bottom: var(--select-separator-inset-block, 10px);
        right: var(--select-separator-position, var(--select-arrow-width, 42px));
        width: var(--select-separator-width, 1px);
        height: var(--select-separator-height, auto);
        background: var(--select-separator-bg, linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        ));
        pointer-events: none;
        z-index: 1;
        opacity: var(--select-separator-opacity);
        transition: opacity var(--select-transition-fast);
      }
      
      .input-container:hover::after,
      .input-container:focus-within::after {
        opacity: var(--select-separator-active-opacity);
      }

      :host([dir="rtl"]) .input-container::after {
        right: auto;
        left: var(--select-separator-position, var(--select-arrow-width, 42px));
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Arrow — Smooth rotation with refined styling
       ───────────────────────────────────────────────────────────────────────── */
      
      .dropdown-arrow-container {
        position: var(--select-arrow-container-position, absolute);
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--select-arrow-width, var(--select-arrow-size, 42px));
        height: var(--select-arrow-height, var(--select-arrow-size, auto));
        padding: var(--select-dropdown-arrow-container-padding, 0);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border-radius: var(--select-arrow-border-radius, 0 var(--select-radius-md) var(--select-radius-md) 0);
        z-index: 2;
        transition: background-color var(--select-transition-fast);
      }

      .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear, 10px 84px 10px 14px);
      }

      .input-container.has-clear-control::after {
        right: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .dropdown-arrow-container {
        right: auto;
        left: 0;
        border-radius: var(--select-arrow-border-radius-rtl, var(--select-radius-md) 0 0 var(--select-radius-md));
      }

      :host([dir="rtl"]) .input-container.has-clear-control::after {
        right: auto;
        left: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      :host([dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Clear Control — Minimal and elegant dismiss button
       ───────────────────────────────────────────────────────────────────────── */

      .clear-control-button {
        position: absolute;
        top: 50%;
        right: var(--select-clear-button-right, 8px);
        transform: translateY(-50%);
        width: var(--select-clear-button-size, 26px);
        height: var(--select-clear-button-size, 26px);
        border: var(--select-clear-button-border, none);
        border-radius: var(--select-clear-button-radius, 50%);
        background: var(--select-clear-button-bg, transparent);
        color: var(--select-clear-button-color, var(--select-text-muted));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 3;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .clear-control-button:hover {
        background: var(--select-clear-button-hover-bg, rgba(233, 69, 96, 0.1));
        color: var(--select-clear-button-hover-color, var(--select-accent-hover));
        transform: var(--select-clear-button-hover-transform);
      }
      
      .clear-control-button:active {
        transform: var(--select-clear-button-active-transform);
      }

      .clear-control-button:focus-visible {
        outline: var(--select-clear-button-focus-outline, 2px solid var(--select-border-focus));
        outline-offset: var(--select-clear-button-focus-offset);
      }

      .clear-control-button[hidden] {
        display: none;
      }

      :host([dir="rtl"]) .clear-control-button {
        right: auto;
        left: var(--select-clear-button-right, 8px);
      }

      .clear-control-icon {
        width: var(--select-clear-icon-size);
        height: var(--select-clear-icon-size);
        pointer-events: none;
      }
      
      .clear-control-icon svg {
        width: 100%;
        height: 100%;
      }
      
      .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, rgba(15, 52, 96, 0.05));
      }

      :host([data-custom-arrow="true"]) .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, transparent);
      }
      
      .dropdown-arrow {
        width: var(--select-arrow-width, var(--select-arrow-size, 16px));
        height: var(--select-arrow-height, var(--select-arrow-size, 16px));
        color: var(--select-arrow-color, var(--select-text-muted));
        transition: 
          transform var(--select-transition-smooth),
          color var(--select-transition-fast);
        transform-origin: center;
      }
      
      .dropdown-arrow path {
        stroke-width: var(--select-arrow-stroke-width, 1.5);
      }
      
      .dropdown-arrow-container:hover .dropdown-arrow {
        color: var(--select-arrow-hover, var(--select-arrow-hover-color, #667eea));
      }
      
      .dropdown-arrow.open {
        transform: var(--select-arrow-open-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Field — Clean text entry
       ───────────────────────────────────────────────────────────────────────── */
      
      .input-container > .select-input,
      input.select-input,
      .select-input[type="text"] {
        display: block;
        flex: 1 1 auto;
        width: var(--select-input-width, 100%);
        max-width: 100%;
        min-width: var(--select-input-min-width, 0);
        min-inline-size: 0;
        min-height: 0;
        padding: var(--select-input-field-padding, 0) !important;
        margin: 0 !important;
        border: 0 !important;
        font-size: var(--select-input-font-size, inherit);
        line-height: var(--select-input-line-height, 1.5);
        color: var(--select-input-color, var(--select-text));
        background: transparent !important;
        box-sizing: border-box;
        outline: none !important;
        font-weight: var(--select-input-font-weight);
        letter-spacing: var(--select-input-letter-spacing);
        font-family: var(--select-input-font-family, inherit);
        font-style: var(--select-input-font-style, normal);
        align-self: var(--select-input-align-self, center);
        appearance: none !important;
        -webkit-appearance: none !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: var(--select-input-text-align, inherit);
        white-space: nowrap;
      }
      
      .select-input::placeholder {
        color: var(--select-input-placeholder-color, var(--select-text-placeholder));
        font-weight: 400;
      }

      :host([dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl, 10px 14px 10px 52px);
      }

      :host([dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl, 10px 14px 10px 84px);
      }

      /* The RTL padding above reserves the absolute arrow action area. When the
         public position token moves the arrow into flex flow, the arrow itself
         occupies that area and the reservation must shrink to the content gap. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl-flow, var(--select-input-padding-rtl, 10px 14px 10px 10px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl-flow, var(--select-input-padding-with-clear-rtl, 10px 14px 10px 14px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control::after {
        left: var(--select-separator-position-with-clear, calc(var(--select-clear-button-right, 8px) + var(--select-clear-button-size, 26px) + 8px + var(--select-arrow-width, 42px)));
      }

      /* Clear remains overlay-positioned. Reserve its physical RTL action
         width in the single-select flex flow so a static/relative arrow sits
         beside it instead of overlapping it. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.input-container--single.has-clear-control .dropdown-arrow-container.with-clear-control {
        margin-left: calc(var(--select-clear-button-size, 26px) + var(--select-clear-button-right, 8px));
      }

      /* The with-clear offset is for an absolute arrow. In flow, flex placement
         and the reserved action area already position it beside the clear button. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        left: 0;
        right: auto;
      }

      .input-container.input-container--multi > .select-input,
      .input-container.input-container--multi > input.select-input,
      .input-container.input-container--multi > .select-input[type="text"] {
        width: auto;
        min-width: var(--select-multi-input-min-width, 96px);
        flex: 1 0 var(--select-multi-input-min-width, 96px);
      }

      .input-container.input-container--single > .select-input,
      .input-container.input-container--single > input.select-input,
      .input-container.input-container--single > .select-input[type="text"] {
        width: var(--select-input-width, 100%);
        min-width: 0;
        flex: 1 1 auto;
      }
      
      .select-input:disabled {
        background-color: var(--select-disabled-bg, #f5f5f5);
        cursor: not-allowed;
        opacity: var(--select-input-disabled-opacity);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Panel — Elegant floating container
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-dropdown {
        position: absolute;
        scroll-behavior: var(--select-dropdown-scroll-behavior);
        top: var(--select-dropdown-top);
        bottom: auto;
        left: 0;
        right: 0;
        max-height: var(--select-dropdown-max-height, 320px);
        overflow: hidden;
        box-sizing: border-box;
        background: var(--select-dropdown-bg, var(--select-surface));
        border:
          var(--select-dropdown-border-width, 1px)
          var(--select-dropdown-border-style, solid)
          var(--select-dropdown-border, var(--select-border));
        border-radius: var(--select-dropdown-border-radius, var(--select-radius-lg));
        box-shadow: var(--select-dropdown-shadow, var(--select-shadow-lg));
        z-index: var(--select-dropdown-z-index, 1000);
        transform-origin: var(--select-dropdown-transform-origin);
        animation: var(--select-dropdown-animation);
      }

      .select-dropdown[data-placement="top"] {
        top: auto;
        bottom: var(--select-dropdown-bottom, calc(100% + 6px));
        transform-origin: var(--select-dropdown-top-transform-origin, bottom center);
      }

      .select-dropdown[data-placement="top"] {
        --select-dropdown-enter-from-transform: var(--select-dropdown-top-enter-from-transform, translateY(8px) scale(0.98));
        --select-dropdown-exit-to-transform: var(--select-dropdown-top-exit-to-transform, translateY(8px) scale(0.98));
      }

      /* A closed popup stays visually mounted for exit, but cannot be interacted with. */
      .select-dropdown[data-motion="closing"] {
        animation: var(--select-dropdown-exit-animation);
        pointer-events: none;
      }

      @keyframes dropdownExit {
        from {
          opacity: var(--select-dropdown-exit-from-opacity);
          transform: var(--select-dropdown-exit-from-transform);
        }
        to {
          opacity: var(--select-dropdown-exit-to-opacity);
          transform: var(--select-dropdown-exit-to-transform);
        }
      }

      @keyframes dropdownEnter {
        0% {
          opacity: var(--select-dropdown-enter-from-opacity);
          transform: var(--select-dropdown-enter-from-transform);
        }
        100% {
          opacity: var(--select-dropdown-enter-to-opacity);
          transform: var(--select-dropdown-enter-to-transform);
        }
      }
      
      .options-container {
        position: relative;
        max-height: var(--select-options-max-height, 320px);
        overflow: auto;
        box-sizing: border-box;
        padding: var(--select-options-padding, var(--select-dropdown-padding, 6px));
        background: var(--select-options-bg, var(--select-dropdown-bg, var(--select-surface)));
        
        /* Custom scrollbar styling */
        scrollbar-width: thin;
        scrollbar-color: var(--select-border) transparent;
      }
      
      .options-container::-webkit-scrollbar {
        width: var(--select-scrollbar-width);
      }
      
      .options-container::-webkit-scrollbar-track {
        background: transparent;
      }
      
      .options-container::-webkit-scrollbar-thumb {
        background: var(--select-border);
        border-radius: var(--select-scrollbar-thumb-radius);
      }
      
      .options-container::-webkit-scrollbar-thumb:hover {
        background: var(--select-text-muted);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Group Headers — Refined section dividers
       ───────────────────────────────────────────────────────────────────────── */

      .group-header {
        padding: var(--select-group-header-padding, 10px 12px 8px 12px);
        margin: var(--select-group-header-margin, 0 calc(var(--select-options-padding, 6px) * -1));
        font-weight: var(--select-group-header-weight, 600);
        color: var(--select-group-header-color, var(--select-text-muted));
        background: var(--select-group-header-bg, #f3f4f6);
        text-align: var(--select-group-header-text-align, start);
        font-size: var(--select-group-header-font-size, 0.7333em);
        text-transform: var(--select-group-header-text-transform, uppercase);
        letter-spacing: var(--select-group-header-letter-spacing, 0.08em);
        position: var(--select-group-header-position, sticky);
        top: var(--select-group-header-top, calc(var(--select-options-padding, 6px) * -1));
        left: 0;
        right: 0;
        z-index: var(--select-group-header-z-index, 100);
        border: var(--select-group-header-border, none);
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(0, 0, 0, 0.08));
        border-radius: var(--select-group-header-border-radius, 0);
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.04));
        /* Force solid background to prevent option bleed-through */
        isolation: isolate;
      }
      
      .group-header:not(:first-child) {
        margin-top: calc(
          var(--select-group-header-separator-margin-top, 0px) +
          var(--select-group-header-separator-padding-top, 0px)
        );
        border-top: var(--select-group-header-separator-border-top);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Options — Elegant hover and selection states
       ───────────────────────────────────────────────────────────────────────── */

      .option {
        position: relative;
        z-index: var(--select-option-z-index, auto);
        padding: var(--select-option-padding, 10px 14px);
        cursor: pointer;
        color: var(--select-option-color, var(--select-text));
        background: var(--select-option-bg, transparent);
        border: var(--select-option-border, none);
        box-sizing: border-box;
        text-align: var(--select-option-text-align, start);
        transition: var(--select-option-transition, 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          outline-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast)
        );
        user-select: none;
        font-size: var(--select-option-font-size, inherit);
        font-weight: var(--select-option-font-weight);
        line-height: var(--select-option-line-height, 1.5);
        border-radius: var(--select-option-border-radius, var(--select-radius-sm));
        margin: var(--select-option-margin);
      }

      .option:hover:not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-hoverable:hover {
        background: var(--select-option-hover-bg, var(--select-surface-elevated));
        /* Hover decoration must not resize or translate the pointer hit target. */
        outline: var(--select-option-hover-border, none);
        outline-offset: -1px;
        color: var(--select-option-hover-color, var(--select-text));
      }

      .option.selected {
        background: var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%));
        border: var(--select-option-selected-border, var(--select-option-border, none));
        color: var(--select-option-selected-color, var(--select-accent));
        font-weight: var(--select-option-selected-weight, 550);
      }
      
      .option.selected::before {
        content: var(--select-option-selected-indicator-content, '');
        display: var(--select-option-selected-indicator-display, block);
        position: absolute;
        left: var(--select-option-selected-indicator-left);
        top: var(--select-option-selected-indicator-top);
        transform: var(--select-option-selected-indicator-transform);
        width: var(--select-option-selected-indicator-width);
        height: var(--select-option-selected-indicator-height);
        background: var(--select-option-selected-indicator-bg);
        border-radius: var(--select-option-selected-indicator-radius);
        animation: var(--select-option-selected-indicator-animation);
      }

      :host([dir="rtl"]) .option.selected::before {
        left: auto;
        right: var(--select-option-selected-indicator-right, var(--select-option-selected-indicator-left));
        border-radius: var(--select-option-selected-indicator-radius-rtl, 2px 0 0 2px);
      }
      
      @keyframes selectedIndicator {
        0% {
          height: var(--select-option-selected-indicator-from-height);
          opacity: var(--select-option-selected-indicator-from-opacity);
        }
        100% {
          height: var(--select-option-selected-indicator-to-height);
          opacity: var(--select-option-selected-indicator-to-opacity);
        }
      }

      .option.selected:hover {
        background: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        outline: var(--select-option-selected-hover-border, var(--select-option-hover-border, none));
        outline-offset: -1px;
        color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
      }

      .option.active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.active.smilodon-option--disabled-focusable:not(.selected) {
        background: var(--select-option-active-bg, var(--select-surface-elevated));
        color: var(--select-option-active-color, var(--select-option-hover-color, var(--select-option-color, var(--select-text))));
        border: var(--select-option-active-border, var(--select-option-hover-border, var(--select-option-border, none)));
        outline: var(--select-option-active-outline, none);
        outline-offset: var(--select-option-active-outline-offset);
        box-shadow: var(--select-option-active-shadow, none);
        transform: var(--select-option-active-transform, none);
      }

      .option.selected.active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.active.smilodon-option--disabled-focusable {
        background: var(--select-option-selected-active-bg, var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%))));
        color: var(--select-option-selected-active-color, var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent))));
        border: var(--select-option-selected-active-border, var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none))));
        outline: var(--select-option-selected-active-outline, var(--select-option-active-outline, none));
        outline-offset: var(--select-option-selected-active-outline-offset);
        box-shadow: var(--select-option-selected-active-shadow, var(--select-option-active-shadow, none));
        transform: var(--select-option-selected-active-transform, var(--select-option-active-transform, none));
      }

      .option.disabled,
      .option.smilodon-option--disabled {
        background: var(--select-option-disabled-bg, var(--select-option-bg, transparent));
        color: var(--select-option-disabled-color, var(--select-text-muted));
        border: var(--select-option-disabled-border, var(--select-option-border, none));
        opacity: var(--select-option-disabled-opacity, 0.5);
        cursor: var(--select-option-disabled-cursor, not-allowed);
        pointer-events: var(--select-option-disabled-pointer-events, auto);
      }

      .option.smilodon-option--disabled-interactive {
        pointer-events: auto;
      }

      .option:active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-selectable:active:not(.selected) {
        background: var(--select-option-pressed-bg, rgba(15, 52, 96, 0.08));
        transform: var(--select-option-pressed-transform);
      }

      .option.selected:active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.smilodon-option--disabled-selectable:active {
        transform: var(--select-option-selected-pressed-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Load More & Busy States — Refined feedback indicators
       ───────────────────────────────────────────────────────────────────────── */
      
      .load-more-container {
        padding: var(--select-load-more-padding, 12px);
        text-align: center;
      }
      
      .load-more-button {
        padding: var(--select-button-padding, 10px 20px);
        border: var(--select-button-border, 1.5px solid var(--select-border));
        background: var(--select-button-bg, transparent);
        color: var(--select-button-color, var(--select-accent));
        border-radius: var(--select-button-border-radius, var(--select-radius-md));
        cursor: pointer;
        font-size: var(--select-button-font-size, 0.8667em);
        font-weight: var(--select-button-font-weight);
        letter-spacing: var(--select-button-letter-spacing);
        transition: 
          background var(--select-transition-fast),
          border-color var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }
      
      .load-more-button:hover {
        background: var(--select-button-hover-bg, var(--select-accent));
        border-color: var(--select-accent);
        color: var(--select-button-hover-color, white);
        transform: var(--select-button-hover-transform);
      }
      
      .load-more-button:active {
        transform: var(--select-button-active-transform);
      }
      
      .load-more-button:disabled {
        opacity: var(--select-button-disabled-opacity, 0.5);
        cursor: not-allowed;
        transform: none;
      }
      
      .busy-bucket {
        display: flex;
        flex-direction: column;
        gap: var(--select-loader-gap, var(--select-busy-gap, 8px));
        padding: var(--select-loader-padding, var(--select-busy-padding, 20px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-busy-color, var(--select-text-muted)));
        background: var(--select-loader-bg, var(--select-busy-bg, transparent));
        font-size: var(--select-loader-font-size, var(--select-busy-font-size, 0.8667em));
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
      }

      .busy-icon {
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .busy-icon[hidden] {
        display: none;
      }

      .busy-message {
        text-align: center;
      }

      .busy-content[hidden] {
        display: none;
      }

      .busy-bucket--replace .busy-icon,
      .busy-bucket--replace .busy-message {
        display: none;
      }
      
      .spinner {
        display: inline-block;
        width: var(--select-spinner-size, 22px);
        height: var(--select-spinner-size, 22px);
        border: var(--select-spinner-border, 2px solid var(--select-border));
        border-top-color: var(--select-spinner-active-color, var(--select-accent));
        border-radius: 50%;
        animation: var(--select-spinner-animation);
      }
      
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      
      .empty-state {
        padding: var(--select-empty-padding, 32px 24px);
        text-align: center;
        color: var(--select-empty-color, var(--select-text-muted));
        font-size: var(--select-empty-font-size, 0.9333em);
        background: var(--select-empty-bg, transparent);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--select-empty-gap);
      }
      
      .searching-state {
        padding: var(--select-loader-padding, var(--select-searching-padding, 32px 24px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-searching-color, var(--select-accent)));
        font-size: var(--select-loader-font-size, var(--select-searching-font-size, 0.9333em));
        background: var(--select-loader-bg, var(--select-searching-bg, transparent));
        display: flex;
        flex-direction: column;
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
        gap: var(--select-loader-gap, var(--select-searching-gap, 8px));
      }
      
      .searching-spinner {
        display: inline-block;
        width: var(--select-searching-spinner-size);
        height: var(--select-searching-spinner-size);
        border: var(--select-searching-spinner-border);
        border-top-color: var(--select-searching-spinner-active-color);
        border-radius: 50%;
        animation: var(--select-searching-spinner-animation);
        flex: 0 0 auto;
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Error States — Clear visual feedback
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-input[aria-invalid="true"] {
        border-color: var(--select-error-border, #e94560);
      }
      
      .select-input[aria-invalid="true"]:focus {
        border-color: var(--select-error-border, #e94560);
        box-shadow: 0 0 0 3px var(--select-error-shadow, rgba(233, 69, 96, 0.15));
      }
      
      /* ──────────────────────────────────────────────────��──────────────────────
         Accessibility — Reduced motion & High contrast
       ───────────────────────────────────────────────────────────────────────── */
      
      @media (prefers-reduced-motion: reduce) {
        *,
        *::before,
        *::after {
          animation-duration: var(--select-reduced-motion-duration) !important;
          animation-iteration-count: var(--select-reduced-motion-iteration-count) !important;
          transition-duration: var(--select-reduced-motion-duration) !important;
        }
        
        .dropdown-arrow.open {
          transform: var(--select-arrow-open-transform);
        }
      }
      
      @media (prefers-contrast: more) {
        .input-container:focus-within {
          outline: var(--select-high-contrast-focus-outline-width) solid var(--select-high-contrast-focus-outline-color);
          outline-offset: 2px;
        }
        
        .option.selected::before {
          width: var(--select-high-contrast-indicator-width);
        }
      }
      
      /* Touch targets (WCAG 2.5.5) */
      .load-more-button,
      select-option {
        min-height: var(--select-touch-target-min-height);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dark Mode — Elegant dark theme
       ───────────────────────────────────────────────────────────────────────── */
      
      :host(.dark-mode),
      :host([dark-mode]),
      :host([darkmode]),
      :host([data-theme="dark"]),
      :host([theme="dark"]),
      :host-context(.dark-mode),
      :host-context(.dark),
      :host-context([dark-mode]),
      :host-context([darkmode]),
      :host-context([data-theme="dark"]),
      :host-context([theme="dark"]) {
        --select-primary: #e5e5e5;
        --select-primary-light: #2a2a3e;
        --select-accent: #6366f1;
        --select-accent-hover: #f43f5e;
        --select-surface: var(--select-dark-bg, #1a1a2e);
        --select-surface-elevated: #252540;
        --select-border: var(--select-dark-border, #3f3f5a);
        --select-border-focus: #6366f1;
        --select-text: var(--select-dark-text, #f5f5f5);
        --select-text-muted: #9ca3af;
        --select-text-placeholder: #6b7280;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.2);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.3);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.4);
        --select-shadow-focus: 0 0 0 3px rgba(99, 102, 241, 0.25);

        --select-dropdown-bg: var(--select-dark-dropdown-bg, var(--select-surface));
        
        --select-arrow-color: var(--select-dark-arrow-color, #9ca3af);
        --select-arrow-hover-color: var(--select-dark-arrow-hover-color, #f5f5f5);
        --select-arrow-bg: var(--select-dark-arrow-bg, transparent);
        --select-arrow-hover-bg: var(--select-dark-arrow-hover-bg, rgba(156, 163, 175, 0.15));
        
        --select-separator-bg: var(--select-dark-separator-bg, var(--select-separator-dark-bg));
        --select-separator-width: var(--select-dark-separator-width, 1px);
        
        --select-badge-bg: var(--select-dark-badge-bg, rgba(99, 102, 241, 0.2));
        --select-badge-color: var(--select-dark-badge-color, #e0e7ff);
        --select-badge-border: var(--select-dark-badge-border, var(--select-badge-border, none));
        --select-badge-hover-border: var(--select-dark-badge-hover-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        --select-badge-active-border: var(--select-dark-badge-active-border, var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none))));
        
        --select-group-header-bg: var(--select-group-header-dark-bg, #1a1a2e);
        --select-group-header-color: var(--select-group-header-dark-color, #9ca3af);
        
        --select-empty-color: var(--select-dark-empty-color, #9ca3af);
        
        --select-option-bg: var(--select-dark-option-bg, transparent);
        --select-option-color: var(--select-dark-option-color, var(--select-text));
        --select-option-border: var(--select-dark-option-border, none);
        --select-option-hover-bg: var(--select-dark-option-hover-bg, var(--select-surface-elevated));
        --select-option-hover-color: var(--select-dark-option-hover-color, var(--select-text));
        --select-option-hover-border: var(--select-dark-option-hover-border, var(--select-option-border, none));
        --select-option-selected-bg: var(--select-dark-option-selected-bg, linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(99, 102, 241, 0.08) 100%));
        --select-option-selected-color: var(--select-dark-option-selected-color, #a5b4fc);
        --select-option-selected-border: var(--select-dark-option-selected-border, var(--select-option-border, none));
        --select-option-selected-hover-bg: var(--select-dark-option-selected-hover-bg, var(--select-option-selected-bg));
        --select-option-selected-hover-color: var(--select-dark-option-selected-hover-color, var(--select-option-selected-color));
        --select-option-selected-hover-border: var(--select-dark-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-hover-border, var(--select-option-border, none))));
      }

      :host(.dark-mode) .input-container,
      :host([dark-mode]) .input-container,
      :host([darkmode]) .input-container,
      :host([data-theme="dark"]) .input-container,
      :host([theme="dark"]) .input-container,
      :host-context(.dark-mode) .input-container,
      :host-context(.dark) .input-container,
      :host-context([dark-mode]) .input-container,
      :host-context([darkmode]) .input-container,
      :host-context([data-theme="dark"]) .input-container,
      :host-context([theme="dark"]) .input-container {
        background: var(--select-surface);
      }

      :host(.dark-mode) .input-container:hover,
      :host([dark-mode]) .input-container:hover,
      :host([darkmode]) .input-container:hover,
      :host([data-theme="dark"]) .input-container:hover,
      :host([theme="dark"]) .input-container:hover,
      :host-context(.dark-mode) .input-container:hover,
      :host-context(.dark) .input-container:hover,
      :host-context([dark-mode]) .input-container:hover,
      :host-context([darkmode]) .input-container:hover,
      :host-context([data-theme="dark"]) .input-container:hover,
      :host-context([theme="dark"]) .input-container:hover {
        border-color: var(--select-dark-input-hover-border, var(--select-input-hover-border, var(--select-dark-border-focus, var(--select-border-focus, #6366f1))));
        box-shadow: var(--select-dark-input-hover-shadow, var(--select-input-hover-shadow, var(--select-shadow-sm), 0 0 0 1px rgba(99, 102, 241, 0.12)));
      }

      :host(.dark-mode) .input-container:focus-within,
      :host([dark-mode]) .input-container:focus-within,
      :host([darkmode]) .input-container:focus-within,
      :host([data-theme="dark"]) .input-container:focus-within,
      :host([theme="dark"]) .input-container:focus-within,
      :host-context(.dark-mode) .input-container:focus-within,
      :host-context(.dark) .input-container:focus-within,
      :host-context([dark-mode]) .input-container:focus-within,
      :host-context([darkmode]) .input-container:focus-within,
      :host-context([data-theme="dark"]) .input-container:focus-within,
      :host-context([theme="dark"]) .input-container:focus-within {
        border-color: var(--select-dark-border-focus, var(--select-input-focus-border, var(--select-border-focus, #6366f1)));
        box-shadow: var(--select-dark-shadow-focus, var(--select-shadow-focus, 0 0 0 3px rgba(99, 102, 241, 0.25))), var(--select-shadow-sm);
      }

      :host(.dark-mode) .input-container::after,
      :host([dark-mode]) .input-container::after,
      :host([darkmode]) .input-container::after,
      :host([data-theme="dark"]) .input-container::after,
      :host([theme="dark"]) .input-container::after,
      :host-context(.dark-mode) .input-container::after,
      :host-context(.dark) .input-container::after,
      :host-context([dark-mode]) .input-container::after,
      :host-context([darkmode]) .input-container::after,
      :host-context([data-theme="dark"]) .input-container::after,
      :host-context([theme="dark"]) .input-container::after {
        background: var(--select-separator-dark-bg);
      }

      :host(.dark-mode) .select-dropdown,
      :host([dark-mode]) .select-dropdown,
      :host([darkmode]) .select-dropdown,
      :host([data-theme="dark"]) .select-dropdown,
      :host([theme="dark"]) .select-dropdown,
      :host-context(.dark-mode) .select-dropdown,
      :host-context(.dark) .select-dropdown,
      :host-context([dark-mode]) .select-dropdown,
      :host-context([darkmode]) .select-dropdown,
      :host-context([data-theme="dark"]) .select-dropdown,
      :host-context([theme="dark"]) .select-dropdown {
        background: var(--select-dropdown-bg, var(--select-surface));
      }

      :host(.dark-mode) .options-container,
      :host([dark-mode]) .options-container,
      :host([darkmode]) .options-container,
      :host([data-theme="dark"]) .options-container,
      :host([theme="dark"]) .options-container,
      :host-context(.dark-mode) .options-container,
      :host-context(.dark) .options-container,
      :host-context([dark-mode]) .options-container,
      :host-context([darkmode]) .options-container,
      :host-context([data-theme="dark"]) .options-container,
      :host-context([theme="dark"]) .options-container {
        background: var(--select-dropdown-bg, var(--select-surface));
        scrollbar-color: var(--select-border) transparent;
      }

      :host(.dark-mode) .selection-badge,
      :host([dark-mode]) .selection-badge,
      :host([darkmode]) .selection-badge,
      :host([data-theme="dark"]) .selection-badge,
      :host([theme="dark"]) .selection-badge,
      :host-context(.dark-mode) .selection-badge,
      :host-context(.dark) .selection-badge,
      :host-context([dark-mode]) .selection-badge,
      :host-context([darkmode]) .selection-badge,
      :host-context([data-theme="dark"]) .selection-badge,
      :host-context([theme="dark"]) .selection-badge {
        background: var(--select-dark-badge-bg, var(--select-badge-bg, var(--select-badge-dark-bg)));
        color: var(--select-dark-badge-color, var(--select-badge-color, #e0e7ff));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child),
      :host-context(.dark-mode) .group-header:not(:first-child),
      :host-context(.dark) .group-header:not(:first-child),
      :host-context([dark-mode]) .group-header:not(:first-child),
      :host-context([darkmode]) .group-header:not(:first-child),
      :host-context([data-theme="dark"]) .group-header:not(:first-child),
      :host-context([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header,
      :host-context(.dark-mode) .group-header,
      :host-context(.dark) .group-header,
      :host-context([dark-mode]) .group-header,
      :host-context([darkmode]) .group-header,
      :host-context([data-theme="dark"]) .group-header,
      :host-context([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-color, inherit));
        background: var(--select-dark-group-header-bg, var(--select-group-header-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-dark-color, #9ca3af));
        background: var(--select-dark-group-header-bg, var(--select-group-header-dark-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .option.selected::before,
      :host([dark-mode]) .option.selected::before,
      :host([darkmode]) .option.selected::before,
      :host([data-theme="dark"]) .option.selected::before,
      :host([theme="dark"]) .option.selected::before,
      :host-context(.dark-mode) .option.selected::before,
      :host-context(.dark) .option.selected::before,
      :host-context([dark-mode]) .option.selected::before,
      :host-context([darkmode]) .option.selected::before,
      :host-context([data-theme="dark"]) .option.selected::before,
      :host-context([theme="dark"]) .option.selected::before {
        background: var(--select-accent);
      }
    `;

/**
 * Global style mirroring lifecycle owner (W1-R2 extraction).
 *
 * This module owns the browser-platform responsibility of mirroring the
 * document's global stylesheets and theme context into an EnhancedSelect's
 * shadow root whenever custom rendering (option/group-header renderers or a
 * class map) is active.
 *
 * Ownership transferred here from EnhancedSelect:
 *   - global `<head>` MutationObserver
 *   - theme-context MutationObserver
 *   - the mirrored stylesheet container appended to the shadow root
 *   - the per-instance synchronization generation (stale-result guard)
 *   - external stylesheet resolution + CSS scoping/serialization
 *
 * What deliberately stays on EnhancedSelect:
 *   - the POLICY decision of *when* mirroring is required
 *     (renderer/class-map configuration)
 *   - the public diagnostics event (`globalStylesMirroringChanged`), surfaced
 *     through the injected `onChanged` callback so the public event boundary
 *     is unchanged.
 *
 * The shared bounded stylesheet-text cache is injected, not imported, so this
 * module never imports EnhancedSelect (no reverse edge, no cycle). The cache
 * stores only resolved text promises ({promise,lastUsed}); it retains no
 * component instances or DOM nodes. All DOM ownership is instance-local here.
 */
/** Scope class applied to the options container and prepended to mirrored selectors. */
const MIRRORED_STYLES_SCOPE_CLASS = 'smilodon-mirrored-styles-scope';
/** Bounded LRU cache maximum for mirrored external stylesheet text. */
const MIRRORED_STYLESHEET_CACHE_LIMIT = 32;
class GlobalStyleMirroring {
    constructor(deps) {
        this._enabled = false;
        this._globalStylesObserver = null;
        this._globalStylesContainer = null;
        this._themeContextObserver = null;
        this._globalStylesSyncToken = 0;
        this.host = deps.host;
        this.cache = deps.cache;
        this.cacheLimit = deps.cacheLimit;
        this.onChanged = deps.onChanged;
    }
    /** Current observers/container, exposed for lifecycle verification. */
    get globalStylesObserver() {
        return this._globalStylesObserver;
    }
    get themeContextObserver() {
        return this._themeContextObserver;
    }
    get globalStylesContainer() {
        return this._globalStylesContainer;
    }
    /**
     * Enable/disable policy target. Mirrors the original
     * EnhancedSelect#_setGlobalStylesMirroring semantics exactly.
     */
    setEnabled(enabled) {
        if (this._enabled === enabled) {
            if (enabled && this.host.isConnected && !this._globalStylesObserver) {
                this._setup();
            }
            return;
        }
        this._enabled = enabled;
        this.onChanged({ enabled });
        if (enabled) {
            this._setup();
        }
        else {
            this.teardown();
        }
    }
    /**
     * Lifecycle cleanup: disconnect observers and remove the mirrored container.
     * The enabled flag is intentionally NOT cleared so a reconnect re-arms.
     */
    teardown() {
        if (this._globalStylesObserver) {
            this._globalStylesObserver.disconnect();
            this._globalStylesObserver = null;
        }
        if (this._themeContextObserver) {
            this._themeContextObserver.disconnect();
            this._themeContextObserver = null;
        }
        if (this._globalStylesContainer) {
            this._globalStylesContainer.remove();
            this._globalStylesContainer = null;
        }
    }
    _setup() {
        if (typeof document === 'undefined')
            return;
        if (!this._enabled)
            return;
        this._setupThemeContextMirroring();
        this._mirrorDocumentStylesIntoShadow();
        if (this._globalStylesObserver)
            return;
        this._globalStylesObserver = new MutationObserver(() => {
            this._mirrorDocumentStylesIntoShadow();
        });
        this._globalStylesObserver.observe(document.head, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
        });
    }
    _mirrorDocumentStylesIntoShadow() {
        if (typeof document === 'undefined')
            return;
        if (!this._enabled)
            return;
        const shadow = this.host.shadowRoot;
        if (!shadow)
            return;
        if (!this._globalStylesContainer) {
            this._globalStylesContainer = document.createElement('div');
            this._globalStylesContainer.setAttribute('data-smilodon-global-styles', '');
            shadow.appendChild(this._globalStylesContainer);
        }
        const container = this._globalStylesContainer;
        const syncToken = ++this._globalStylesSyncToken;
        const styleNodes = Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'));
        void Promise.all(styleNodes.map((node, index) => this._createScopedGlobalStyleNode(node, index))).then((mirroredNodes) => {
            if (!this._globalStylesContainer || syncToken !== this._globalStylesSyncToken)
                return;
            container.replaceChildren(...mirroredNodes.filter((node) => Boolean(node)));
            this._syncMirroredThemeContext();
        });
    }
    _setupThemeContextMirroring() {
        if (typeof document === 'undefined')
            return;
        this._syncMirroredThemeContext();
        if (this._themeContextObserver)
            return;
        this._themeContextObserver = new MutationObserver(() => {
            this._syncMirroredThemeContext();
        });
        const hostEl = this.host.hostElement;
        const targets = new Set([hostEl, document.documentElement]);
        if (document.body) {
            targets.add(document.body);
        }
        let ancestor = hostEl.parentElement;
        while (ancestor) {
            targets.add(ancestor);
            ancestor = ancestor.parentElement;
        }
        targets.forEach((target) => {
            this._themeContextObserver?.observe(target, {
                attributes: true,
                attributeFilter: ['class', 'dark-mode', 'darkmode', 'data-theme', 'theme'],
            });
        });
    }
    _syncMirroredThemeContext() {
        const scopeTarget = this.host.getOptionsContainer();
        if (!scopeTarget)
            return;
        const darkSelectors = [
            '.dark-mode',
            '.dark',
            '[dark-mode]',
            '[darkmode]',
            '[data-theme="dark"]',
            '[theme="dark"]',
        ];
        const isDark = darkSelectors.some((selector) => this.host.matches(selector) || Boolean(this.host.closest(selector)))
            || document.documentElement.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]')
            || Boolean(document.body?.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]'));
        scopeTarget.classList.toggle('dark', isDark);
        scopeTarget.classList.toggle('dark-mode', isDark);
        if (isDark) {
            scopeTarget.setAttribute('dark-mode', '');
            scopeTarget.setAttribute('data-theme', 'dark');
            scopeTarget.setAttribute('theme', 'dark');
        }
        else {
            scopeTarget.removeAttribute('dark-mode');
            scopeTarget.removeAttribute('data-theme');
            scopeTarget.removeAttribute('theme');
        }
    }
    async _createScopedGlobalStyleNode(node, index) {
        if (node instanceof HTMLStyleElement) {
            return this._buildScopedStyleElement(node.textContent || '', String(index));
        }
        if (node instanceof HTMLLinkElement && node.href) {
            const credentials = node.crossOrigin === 'use-credentials' ? 'include' : 'same-origin';
            const cacheKey = `${node.href}|${credentials}`;
            let cacheEntry = this.cache.get(cacheKey);
            if (!cacheEntry) {
                cacheEntry = {
                    promise: fetch(node.href, {
                        credentials,
                        mode: 'cors',
                    })
                        .then((response) => {
                        if (!response.ok)
                            return null;
                        return response.text();
                    })
                        .catch(() => null),
                    lastUsed: Date.now(),
                };
                this.cache.set(cacheKey, cacheEntry);
                this._pruneCache();
            }
            else {
                cacheEntry.lastUsed = Date.now();
            }
            const cssText = await cacheEntry.promise;
            if (cssText === null) {
                this.cache.delete(cacheKey);
                return null;
            }
            return this._buildScopedStyleElement(cssText, String(index));
        }
        return null;
    }
    _pruneCache() {
        while (this.cache.size > this.cacheLimit) {
            let lruKey;
            let oldest = Infinity;
            for (const [key, entry] of this.cache.entries()) {
                if (entry.lastUsed < oldest) {
                    oldest = entry.lastUsed;
                    lruKey = key;
                }
            }
            if (!lruKey)
                return;
            this.cache.delete(lruKey);
        }
    }
    _buildScopedStyleElement(cssText, id) {
        const scopedCss = this._scopeMirroredCssText(cssText);
        if (!scopedCss.trim())
            return null;
        const style = document.createElement('style');
        style.setAttribute('data-smilodon-global-style', id);
        style.textContent = scopedCss;
        return style;
    }
    _scopeMirroredCssText(cssText) {
        if (!cssText.trim())
            return '';
        try {
            if (typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype) {
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(cssText);
                return serializeScopedCssRules(Array.from(sheet.cssRules));
            }
        }
        catch (_error) {
            return this._scopeMirroredCssTextFallback(cssText);
        }
        return this._scopeMirroredCssTextFallback(cssText);
    }
    /**
     * Fallback CSS parser for environments where the CSSStyleSheet API is
     * unavailable (e.g. JSDOM). Simple text-based scoping; @-rules are skipped.
     */
    _scopeMirroredCssTextFallback(cssText) {
        if (!cssText.trim())
            return '';
        const result = [];
        const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
        let match;
        while ((match = ruleRegex.exec(cssText)) !== null) {
            const selectorText = match[1].trim();
            const declarations = match[2].trim();
            if (selectorText.startsWith('@')) {
                continue;
            }
            const selectors = splitSelectorList(selectorText)
                .map((selector) => scopeMirroredSelector(selector))
                .filter(Boolean);
            if (selectors.length > 0) {
                result.push(`${selectors.join(', ')} { ${declarations} }`);
            }
        }
        return result.join('\n');
    }
}
function serializeScopedCssRules(rules) {
    return rules.map((rule) => serializeScopedCssRule(rule)).filter(Boolean).join('\n');
}
function serializeScopedCssRule(rule) {
    if (rule instanceof CSSStyleRule) {
        const selectors = splitSelectorList(rule.selectorText)
            .map((selector) => scopeMirroredSelector(selector))
            .filter(Boolean);
        if (selectors.length === 0)
            return '';
        return `${selectors.join(', ')} { ${rule.style.cssText} }`;
    }
    if (rule instanceof CSSMediaRule) {
        const nested = serializeScopedCssRules(Array.from(rule.cssRules));
        return nested ? `@media ${rule.conditionText} { ${nested} }` : '';
    }
    if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule) {
        const nested = serializeScopedCssRules(Array.from(rule.cssRules));
        return nested ? `@supports ${rule.conditionText} { ${nested} }` : '';
    }
    if (rule instanceof CSSFontFaceRule || rule instanceof CSSKeyframesRule) {
        return rule.cssText;
    }
    const nestedRule = rule;
    if (nestedRule.cssRules) {
        const nested = serializeScopedCssRules(Array.from(nestedRule.cssRules));
        if (!nested)
            return '';
        const ctorName = nestedRule.constructor?.name ?? '';
        if (ctorName.includes('Layer')) {
            return `@layer ${nestedRule.name ?? ''} { ${nested} }`;
        }
        if (ctorName.includes('Container')) {
            return `@container ${nestedRule.conditionText ?? ''} { ${nested} }`;
        }
    }
    return '';
}
function splitSelectorList(selectorText) {
    const selectors = [];
    let current = '';
    let depthRound = 0;
    let depthSquare = 0;
    for (const char of selectorText) {
        if (char === '(')
            depthRound += 1;
        if (char === ')')
            depthRound = Math.max(0, depthRound - 1);
        if (char === '[')
            depthSquare += 1;
        if (char === ']')
            depthSquare = Math.max(0, depthSquare - 1);
        if (char === ',' && depthRound === 0 && depthSquare === 0) {
            if (current.trim())
                selectors.push(current.trim());
            current = '';
            continue;
        }
        current += char;
    }
    if (current.trim())
        selectors.push(current.trim());
    return selectors;
}
function scopeMirroredSelector(selector) {
    const scopeClass = `.${MIRRORED_STYLES_SCOPE_CLASS}`;
    let scopedSelector = selector
        .replace(/(^|\s|>|\+|~)(:root|html|body)(?=\b|\s|[.#[:>+~]|$)/g, `$1${scopeClass}`);
    const themePatterns = [
        /\.dark-mode(?![\w-]|\\:)/g,
        /\.dark(?![\w-]|\\:)/g,
        /\[dark-mode\]/g,
        /\[darkmode\]/g,
        /\[data-theme=(?:"dark"|'dark'|dark)\]/g,
        /\[theme=(?:"dark"|'dark'|dark)\]/g,
    ];
    let injectedThemeScope = false;
    themePatterns.forEach((pattern) => {
        scopedSelector = scopedSelector.replace(pattern, (match) => {
            injectedThemeScope = true;
            return `${match}${scopeClass}`;
        });
    });
    if (!scopedSelector.includes(MIRRORED_STYLES_SCOPE_CLASS) && !injectedThemeScope) {
        scopedSelector = `${scopeClass} ${scopedSelector}`;
    }
    return scopedSelector;
}

/**
 * W1-R4A — Keyboard intent normalization.
 *
 * Pure, DOM-free translation of an explicit keyboard input plus the relevant
 * component context into a single deterministic interaction decision.
 *
 * This module is NOT an interaction authority. It never mutates state, never
 * touches the DOM, never dispatches engine events and never reads
 * `KeyboardEvent`/`window`/`document`. It answers exactly two questions for a
 * given input:
 *
 *   1. Which high-level interaction operation should the component run?
 *   2. Should the browser's default action / event propagation be suppressed?
 *
 * The component (`EnhancedSelect`) remains fully responsible for *executing*
 * the decision: DOM focus, event cancellation, public events, popup animation,
 * ARIA writes, rendering, scroll scheduling, async data loading and resource
 * disposal. All semantic navigation and selection algorithms stay in the
 * existing engine and component helpers — none are duplicated here.
 *
 * The decision is a pure function of explicit scalar inputs, so it can be
 * exhaustively unit-tested and mutation-probed independently of any DOM.
 */
const NONE = { intent: null, preventDefault: false, stopPropagation: false };
function decide(intent, preventDefault, stopPropagation = false) {
    return { intent, preventDefault, stopPropagation };
}
/**
 * Translate a keyboard input and its context into a deterministic decision.
 *
 * Order of evaluation matters and mirrors the established component contract:
 *   1. Tooltip dismissal pre-guard (Escape while tooltip visible) — fires even
 *      when the component is disabled.
 *   2. Disabled short-circuit (after the tooltip guard).
 *   3. Key switch.
 */
function resolveKeyboardIntent(ctx) {
    const { key, modifiers } = ctx;
    // 1. Escape dismisses a visible tooltip first and must not close the popup.
    //    This guard runs before the enabled check (preserves baseline ordering).
    if (key === 'Escape' && ctx.tooltipVisible) {
        return decide({ type: 'dismiss-tooltip' }, true, true);
    }
    // 2. Disabled component ignores all remaining keys.
    if (!ctx.enabled)
        return NONE;
    switch (key) {
        case 'ArrowDown':
            return decide(ctx.isOpen ? { type: 'move', delta: 1 } : { type: 'open' }, true);
        case 'ArrowUp':
            return decide(ctx.isOpen ? { type: 'move', delta: -1 } : { type: 'open' }, true);
        case 'Home':
            // preventDefault is applied even when closed (baseline switch-arm parity).
            return decide(ctx.isOpen ? { type: 'boundary', boundary: 'first' } : { type: 'none' }, true);
        case 'End':
            return decide(ctx.isOpen ? { type: 'boundary', boundary: 'last' } : { type: 'none' }, true);
        case 'PageDown':
            return decide(ctx.isOpen ? { type: 'move', delta: 10 } : { type: 'none' }, true);
        case 'PageUp':
            return decide(ctx.isOpen ? { type: 'move', delta: -10 } : { type: 'none' }, true);
        case 'Enter':
            return decide(ctx.isOpen ? { type: 'activate' } : { type: 'open' }, true);
        case ' ':
            // Space targeted at a searchable input must preserve native insertion and
            // only shield ancestors from the composed Space keydown.
            if (ctx.searchable && ctx.targetIsInput) {
                return decide({ type: 'native-space' }, false, true);
            }
            return decide(ctx.isOpen ? { type: 'activate' } : { type: 'open' }, true);
        case 'Escape':
            return decide({ type: 'close-escape' }, true);
        case 'Tab':
            // No preventDefault: native focus traversal must proceed. Closed => no-op.
            return ctx.isOpen ? decide({ type: 'close-tab' }, false) : NONE;
        case 'a':
        case 'A':
            if ((modifiers.ctrlKey || modifiers.metaKey)
                && !modifiers.altKey
                && ctx.selectionMode === 'multi'
                && !ctx.searchable) {
                return decide({ type: 'select-all' }, true);
            }
            return NONE;
        default:
            // Type-ahead: a single printable character with no modifiers.
            if (key.length === 1 && !modifiers.ctrlKey && !modifiers.altKey && !modifiers.metaKey) {
                return decide({ type: 'type-ahead', char: key }, false);
            }
            return NONE;
    }
}

/**
 * Compare select item values with loose primitive coercion.
 * Treats string/number pairs like `"1"` and `1` as equal.
 */
function valuesEqual(a, b) {
    if (Object.is(a, b))
        return true;
    if (a == null || b == null)
        return false;
    if (typeof a === 'string' && typeof b === 'number') {
        return a === String(b);
    }
    if (typeof a === 'number' && typeof b === 'string') {
        return String(a) === b;
    }
    return false;
}
/** Returns true when `values` contains a value equal to `target`. */
function arrayIncludesValue(values, target) {
    for (let i = 0; i < values.length; i += 1) {
        if (valuesEqual(values[i], target))
            return true;
    }
    return false;
}
/** Returns true when two value arrays match positionally with loose equality. */
function arraysEqualByValue(a, b) {
    if (a.length !== b.length)
        return false;
    for (let i = 0; i < a.length; i += 1) {
        if (!valuesEqual(a[i], b[i]))
            return false;
    }
    return true;
}

function createVisualNavigationModel(orderedKeys, isSelectable) {
    const ordered = [...orderedKeys];
    const selectableKeys = [];
    const positionByKey = new Map();
    const selectablePositionByKey = new Map();
    ordered.forEach((key, position) => {
        positionByKey.set(key, position);
        if (isSelectable(key)) {
            selectablePositionByKey.set(key, selectableKeys.length);
            selectableKeys.push(key);
        }
    });
    return { orderedKeys: ordered, selectableKeys, positionByKey, selectablePositionByKey };
}
/** Resolve a clamped keyboard movement in visual order. */
function resolveVisualMovement(model, currentKey, delta) {
    const { selectableKeys, selectablePositionByKey } = model;
    if (selectableKeys.length === 0)
        return null;
    const currentPosition = currentKey === null ? undefined : selectablePositionByKey.get(currentKey);
    const basePosition = currentPosition ?? (delta >= 0 ? -1 : selectableKeys.length);
    const nextPosition = Math.max(0, Math.min(selectableKeys.length - 1, basePosition + delta));
    return selectableKeys[nextPosition] ?? null;
}
function resolveVisualBoundary(model, boundary) {
    return boundary === 'first'
        ? model.selectableKeys[0] ?? null
        : model.selectableKeys[model.selectableKeys.length - 1] ?? null;
}
/** Return selectable keys in the inclusive visual interval between two keys. */
function resolveVisualRange(model, startKey, endKey) {
    const startPosition = model.positionByKey.get(startKey);
    const endPosition = model.positionByKey.get(endKey);
    if (startPosition === undefined || endPosition === undefined)
        return [];
    const low = Math.min(startPosition, endPosition);
    const high = Math.max(startPosition, endPosition);
    const selectable = new Set(model.selectableKeys);
    return model.orderedKeys.slice(low, high + 1).filter((key) => selectable.has(key));
}

class GuardedVirtualizationController {
    constructor(deps) {
        this.deps = deps;
        this.window = null;
        this.virtualizer = null;
        this.requested = false;
        this.virtualizerKeys = [];
        this.measurementQueryValue = null;
        this.optionResizeObserver = null;
        this.observedOptions = new Set();
        this.observerSeenOptions = new WeakSet();
        this.optionMeasurements = new WeakMap();
        this.measurementGeneration = 0;
        this.scrollTop = 0;
        this.viewportHeight = 0;
        this.overscan = 0;
        this.windowRafId = null;
        this.scrollListenerAttached = false;
        this.onGuardedVirtualScroll = () => this.deps.onGuardedScroll();
    }
    // --- state readers (used by the render-pipeline coupling in the component) ---
    get currentWindow() {
        return this.window;
    }
    get isActive() {
        return this.requested;
    }
    get hasVirtualizer() {
        return this.virtualizer !== null;
    }
    /** Live instance for read-only geometry reads (computeWindow/cumulativeOffset). */
    get virtualizerInstance() {
        return this.virtualizer;
    }
    /** Current overscan (read by the render pipeline when applying updates). */
    get currentOverscan() {
        return this.overscan;
    }
    get virtualScrollTop() {
        return this.scrollTop;
    }
    get virtualViewportHeight() {
        return this.viewportHeight;
    }
    get measurementQuery() {
        return this.measurementQueryValue;
    }
    // --- read accessors for the component's private lifecycle test contract ---
    get currentWindowRafId() {
        return this.windowRafId;
    }
    get currentOptionResizeObserver() {
        return this.optionResizeObserver;
    }
    get isScrollListenerAttached() {
        return this.scrollListenerAttached;
    }
    /** Test seam: replace the virtualizer instance (used by stubbing tests). */
    setVirtualizerForTest(value) {
        this.virtualizer = value;
    }
    /** Records the logical scroll position captured at the start of a render. */
    captureScrollTop(value) {
        if (this.virtualizer)
            this.scrollTop = value;
    }
    /** Records the current physical scroll position without a virtualizer guard. */
    setScrollTop(value) {
        this.scrollTop = value;
    }
    setMeasurementQuery(query) {
        this.measurementQueryValue = query;
    }
    /** Clears the window (e.g. when no scroll update applies on the fresh plan). */
    clearWindow() {
        this.window = null;
    }
    // --- geometry / measurement (microstate-only) ---
    resolveEstimatedItemHeight() {
        const configuredHeight = this.deps.getEstimatedItemHeight();
        if (typeof configuredHeight === 'number' && Number.isFinite(configuredHeight) && configuredHeight > 0) {
            return configuredHeight;
        }
        const container = this.deps.getOptionsContainer();
        const renderedOption = container.querySelector('[part="option"]');
        const measuredHeight = renderedOption?.getBoundingClientRect().height || renderedOption?.offsetHeight;
        if (typeof measuredHeight === 'number' && Number.isFinite(measuredHeight) && measuredHeight > 0) {
            return measuredHeight;
        }
        return 48;
    }
    resolveViewportHeight() {
        const container = this.deps.getOptionsContainer();
        const candidates = [container.clientHeight, container.getBoundingClientRect().height];
        return candidates.find((height) => Number.isFinite(height) && height > 0) ?? 0;
    }
    setViewportHeight(height) {
        this.viewportHeight = height;
    }
    clampScrollPosition(itemCount, viewportHeight) {
        if (!this.virtualizer)
            return 0;
        const totalHeight = this.virtualizer.cumulativeOffset(itemCount);
        const maxScrollTop = Math.max(0, totalHeight - viewportHeight);
        const scrollTop = Math.min(Math.max(0, this.scrollTop), maxScrollTop);
        this.scrollTop = scrollTop;
        const container = this.deps.getOptionsContainer();
        if (container.scrollTop !== scrollTop) {
            container.scrollTop = scrollTop;
        }
        return scrollTop;
    }
    createSpacer(position, height) {
        const spacer = document.createElement('div');
        spacer.setAttribute('data-virtual-spacer', position);
        spacer.setAttribute('aria-hidden', 'true');
        spacer.setAttribute('role', 'presentation');
        spacer.style.height = `${Number.isFinite(height) ? Math.max(0, height) : 0}px`;
        spacer.style.minHeight = '0';
        spacer.style.flex = '0 0 auto';
        spacer.style.pointerEvents = 'none';
        return spacer;
    }
    appendTopSpacer() {
        const virtualizer = this.virtualizer;
        const window = this.window;
        if (!virtualizer || !window)
            return;
        this.deps.getOptionsContainer().appendChild(this.createSpacer('top', virtualizer.cumulativeOffset(window.startIndex)));
    }
    appendBottomSpacer() {
        const virtualizer = this.virtualizer;
        const window = this.window;
        if (!virtualizer || !window)
            return;
        const totalHeight = virtualizer.cumulativeOffset(this.deps.getFilteredKeys().length);
        const endOffset = virtualizer.cumulativeOffset(window.endIndex);
        this.deps.getOptionsContainer().appendChild(this.createSpacer('bottom', Math.max(0, totalHeight - endOffset)));
    }
    resolveOverscan() {
        return 2;
    }
    // --- window application / scheduling ---
    applyWindowUpdate(update, overscan = 0) {
        if (!this.virtualizer)
            return false;
        this.scrollTop = update.scrollTop;
        this.viewportHeight = update.viewportHeight;
        const itemCount = this.deps.getFilteredKeys().length;
        const nextWindow = {
            startIndex: Math.max(0, update.window.startIndex - overscan),
            endIndex: Math.min(itemCount, update.window.endIndex + 1 + overscan),
        };
        const changed = this.window?.startIndex !== nextWindow.startIndex
            || this.window?.endIndex !== nextWindow.endIndex;
        this.window = nextWindow;
        return changed;
    }
    scheduleWindowUpdate() {
        if (!this.virtualizer || this.windowRafId !== null)
            return;
        this.windowRafId = this.deps.requestFrame(() => {
            this.windowRafId = null;
            const virtualizer = this.virtualizer;
            if (!virtualizer)
                return;
            const container = this.deps.getOptionsContainer();
            const update = virtualizer.updateWindow(container.scrollTop, this.resolveViewportHeight());
            this.overscan = this.resolveOverscan();
            if (update && this.applyWindowUpdate(update, this.overscan)) {
                this.deps.onRequestRender();
            }
        });
    }
    cancelWindowUpdate() {
        if (this.windowRafId === null)
            return;
        this.deps.cancelFrame(this.windowRafId);
        this.windowRafId = null;
    }
    applyScrollResult(result) {
        if (!result || !this.virtualizer)
            return false;
        this.scrollTop = result.scrollTop;
        this.deps.getOptionsContainer().scrollTop = result.scrollTop;
        const update = this.virtualizer.updateWindow(this.scrollTop, this.viewportHeight);
        if (!update)
            return false;
        this.window = { startIndex: update.window.startIndex, endIndex: update.window.endIndex + 1 };
        this.overscan = 0;
        return true;
    }
    // --- virtualizer instance / activation ---
    ensureVirtualizer() {
        const filteredKeys = this.deps.getFilteredKeys();
        const keysChanged = this.virtualizer !== null && (filteredKeys.length !== this.virtualizerKeys.length
            || filteredKeys.some((key, index) => !Object.is(key, this.virtualizerKeys[index])));
        if (keysChanged)
            this.destroy(true);
        if (!this.virtualizer) {
            // The controller only calculates ranges and scroll intents. Give it a
            // detached container so its internal styling never touches rendered UI.
            this.virtualizer = new Virtualizer(document.createElement('div'), filteredKeys.length, (index) => this.deps.getFilteredKeys()[index], {
                estimatedItemHeight: this.resolveEstimatedItemHeight(),
                buffer: 0,
                measurementThreshold: 0,
            });
            const container = this.deps.getOptionsContainer();
            this.scrollTop = container.scrollTop;
            this.viewportHeight = this.resolveViewportHeight();
            container.addEventListener('scroll', this.onGuardedVirtualScroll, { passive: true });
            this.scrollListenerAttached = true;
        }
        this.virtualizerKeys = [...filteredKeys];
        return this.virtualizer;
    }
    /** Private activation seam: sets requested + ensures instance + initial window. */
    updateWindow(scrollTop, viewportHeight) {
        this.requested = true;
        const virtualizer = this.ensureVirtualizer();
        this.scrollTop = scrollTop;
        this.viewportHeight = viewportHeight;
        const update = virtualizer.updateWindow(scrollTop, viewportHeight);
        if (!update)
            return false;
        this.overscan = 0;
        this.applyWindowUpdate(update, this.overscan);
        this.deps.getOptionsContainer().scrollTop = update.scrollTop;
        return true;
    }
    destroy(preserveRequestedMode = false) {
        this.cancelWindowUpdate();
        this.measurementGeneration += 1;
        if (this.scrollListenerAttached) {
            this.deps.getOptionsContainer().removeEventListener('scroll', this.onGuardedVirtualScroll);
            this.scrollListenerAttached = false;
        }
        this.virtualizer?.destroy();
        this.virtualizer = null;
        this.teardownOptionResizeObserver();
        if (!preserveRequestedMode)
            this.requested = false;
        this.virtualizerKeys = [];
        this.window = null;
        this.scrollTop = 0;
        this.viewportHeight = 0;
        this.overscan = 0;
    }
    invalidateMeasurements() {
        if (this.virtualizer)
            this.destroy(true);
    }
    // --- option ResizeObserver lifecycle ---
    createOptionResizeObserver(generation) {
        if (typeof ResizeObserver === 'undefined')
            return;
        this.optionResizeObserver = new ResizeObserver((entries) => {
            if (generation !== this.measurementGeneration
                || !this.virtualizer
                || !this.requested
                || !this.isConnected())
                return;
            const virtualizer = this.virtualizer;
            const container = this.deps.getOptionsContainer();
            const scrollTop = container.scrollTop;
            const viewportHeight = this.resolveViewportHeight();
            const anchor = this.captureScrollAnchor(virtualizer, scrollTop, viewportHeight);
            let changed = false;
            for (const entry of entries) {
                const option = entry.target;
                if (!(option instanceof HTMLElement) || !this.observedOptions.has(option))
                    continue;
                if (!option.isConnected || !container.contains(option))
                    continue;
                const meta = this.optionMeasurements.get(option);
                if (!meta || meta.generation !== generation)
                    continue;
                const dataIndex = Number(option.getAttribute('data-index'));
                if (!Number.isInteger(dataIndex) || !Object.is(this.deps.getIndexToKey().get(dataIndex), meta.key))
                    continue;
                const currentIndex = this.deps.getFilteredIndex(meta.key);
                if (currentIndex === undefined || currentIndex !== meta.index)
                    continue;
                const reportedHeight = entry.borderBoxSize?.[0]?.blockSize;
                const height = typeof reportedHeight === 'number' ? reportedHeight : entry.contentRect.height;
                if (!Number.isFinite(height) || height <= 0)
                    continue;
                changed = virtualizer.measureItem(meta.index, height) || changed;
            }
            if (!changed)
                return;
            if (anchor) {
                const currentAnchorIndex = this.deps.getFilteredIndex(anchor.key);
                if (currentAnchorIndex !== undefined) {
                    const anchoredScrollTop = Math.max(0, virtualizer.cumulativeOffset(currentAnchorIndex) + anchor.offset);
                    this.scrollTop = anchoredScrollTop;
                    container.scrollTop = anchoredScrollTop;
                }
            }
            const update = virtualizer.updateWindow(container.scrollTop, viewportHeight);
            if (update)
                this.applyWindowUpdate(update, this.overscan);
            this.deps.onRequestRender();
        });
    }
    captureScrollAnchor(virtualizer, scrollTop, viewportHeight) {
        const container = this.deps.getOptionsContainer();
        const viewportTop = container.getBoundingClientRect().top + container.clientTop;
        const viewportBottom = viewportTop + viewportHeight;
        const visible = Array.from(this.observedOptions)
            .map((option) => ({ option, rect: option.getBoundingClientRect() }))
            .filter(({ rect }) => rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom)
            .sort((left, right) => left.rect.top - right.rect.top)[0];
        const visibleMeta = visible ? this.optionMeasurements.get(visible.option) : undefined;
        if (visibleMeta && visibleMeta.generation === this.measurementGeneration) {
            return {
                key: visibleMeta.key,
                offset: scrollTop - virtualizer.cumulativeOffset(visibleMeta.index),
            };
        }
        const filteredKeys = this.deps.getFilteredKeys();
        if (filteredKeys.length === 0)
            return null;
        const index = virtualizer.computeWindow(scrollTop, 0).startIndex;
        const key = filteredKeys[index];
        return key === undefined ? null : {
            key,
            offset: scrollTop - virtualizer.cumulativeOffset(index),
        };
    }
    syncOptionResizeTargets() {
        const virtualizer = this.virtualizer;
        if (!virtualizer || !this.requested || !this.isConnected())
            return;
        this.deps.getFilteredKeys();
        const candidates = [];
        for (const child of Array.from(this.deps.getOptionsContainer().children)) {
            if (!(child instanceof HTMLElement) || !child.hasAttribute('data-index'))
                continue;
            const dataIndex = Number(child.getAttribute('data-index'));
            if (!Number.isInteger(dataIndex))
                continue;
            const key = this.deps.getIndexToKey().get(dataIndex);
            const index = key === undefined ? undefined : this.deps.getFilteredIndex(key);
            if (key === undefined || index === undefined)
                continue;
            candidates.push({ option: child, key, index });
        }
        const reusedTarget = candidates.some(({ option }) => this.observerSeenOptions.has(option));
        if (reusedTarget && this.optionResizeObserver) {
            this.measurementGeneration += 1;
            this.teardownOptionResizeObserver();
        }
        if (!this.optionResizeObserver) {
            this.createOptionResizeObserver(this.measurementGeneration);
        }
        const observer = this.optionResizeObserver;
        if (!observer)
            return;
        const current = new Set();
        for (const { option, key, index } of candidates) {
            current.add(option);
            this.optionMeasurements.set(option, {
                key,
                index,
                generation: this.measurementGeneration,
            });
            if (!this.observedOptions.has(option)) {
                observer.observe(option);
                this.observerSeenOptions.add(option);
            }
        }
        for (const previous of this.observedOptions) {
            if (!current.has(previous))
                observer.unobserve(previous);
        }
        this.observedOptions = current;
    }
    teardownOptionResizeObserver() {
        for (const option of this.observedOptions) {
            this.optionResizeObserver?.unobserve(option);
        }
        this.observedOptions.clear();
        this.observerSeenOptions = new WeakSet();
        this.optionResizeObserver?.disconnect();
        this.optionResizeObserver = null;
        this.optionMeasurements = new WeakMap();
    }
    unobserveOptionResizeTargets() {
        for (const option of this.observedOptions) {
            this.optionResizeObserver?.unobserve(option);
        }
        this.observedOptions.clear();
    }
    /**
     * Materializes a distant key by scrolling the virtualizer to it. Returns true
     * when the render plan should be re-rendered so the key has a DOM target.
     */
    materializeKey(key) {
        if (!this.virtualizer)
            return false;
        if (this.deps.getFilteredIndex(key) === undefined)
            return false;
        this.ensureVirtualizer();
        const result = this.virtualizer.scrollToKey(key, (candidate) => this.deps.getFilteredIndex(candidate));
        if (!this.applyScrollResult(result))
            return false;
        this.deps.onRequestRender();
        return true;
    }
    isConnected() {
        return this.deps.getOptionsContainer().isConnected;
    }
}

/** Resolve the selected key at an edge of the displayed eligible ordering. */
function resolveSelectedTargetKey(orderedKeys, selectedKeys, target) {
    if (target === 'first') {
        for (const key of orderedKeys) {
            if (selectedKeys.has(key))
                return key;
        }
        return null;
    }
    for (let index = orderedKeys.length - 1; index >= 0; index -= 1) {
        const key = orderedKeys[index];
        if (selectedKeys.has(key))
            return key;
    }
    return null;
}

/** Returns whether a selected key remains in the filtered result set. */
/**
 * Returns keys in the half-open index range [startIndex, endIndex), clamped to
 * the source. Bounds are truncated to integers; an end before start is empty.
 */
function computeWindowKeys(filteredKeys, startIndex, endIndex) {
    const start = Math.max(0, Math.min(filteredKeys.length, Math.trunc(startIndex)));
    const end = Math.max(start, Math.min(filteredKeys.length, Math.trunc(endIndex)));
    return filteredKeys.slice(start, end);
}

/**
 * Return a presentation-only ordering for option keys.
 *
 * The source array and selection set are never mutated. Callers remain
 * responsible for retaining the returned order as the displayed ordering for
 * the relevant render/open transaction.
 */
function projectSelectedOptionKeys(orderedKeys, selectedKeys, placement) {
    const selected = [];
    const unselected = [];
    for (const key of orderedKeys) {
        (selectedKeys.has(key) ? selected : unselected).push(key);
    }
    return [...selected, ...unselected];
}
/**
 * Stably partitions selected keys to the front of each group independently.
 * Group order, identity, membership, and the source arrays are preserved.
 */
function projectSelectedOptionGroups(groups, selectedKeys) {
    return groups.map(({ groupIdentity, orderedKeys }) => {
        const selected = [];
        const unselected = [];
        for (const key of orderedKeys) {
            (selectedKeys.has(key) ? selected : unselected).push(key);
        }
        return { groupIdentity, orderedKeys: [...selected, ...unselected] };
    });
}

/**
 * Build a legacy (full) render plan.
 *
 * Purity: inputs are never mutated; a new plan object with fresh arrays/maps is
 * returned. Selected/active identity is not consulted or modified beyond the
 * caller-supplied `selectedKeys` set used purely for visual projection.
 */
function buildLegacyRenderPlan(input) {
    const { indexToKey, keyToIndex, filteredIndices, projectSelectedFirst } = input;
    const groupedPresentation = input.groupedPresentation ?? [];
    const sourceOrderedKeys = groupedPresentation.length > 0
        ? groupedPresentation.flatMap((group) => group.orderedKeys)
        : filteredIndices
            .map((index) => indexToKey.get(index))
            .filter((key) => key !== undefined);
    const shouldProjectSelectedFirst = projectSelectedFirst && groupedPresentation.length === 0;
    const filteredKeys = shouldProjectSelectedFirst
        ? projectSelectedOptionKeys(sourceOrderedKeys, input.selectedKeys)
        : sourceOrderedKeys;
    const indices = filteredKeys
        .map((key) => keyToIndex.get(key))
        .filter((index) => index !== undefined);
    const displayIndexByKey = new Map();
    const sourceIndexByKey = new Map();
    filteredKeys.forEach((key, displayIndex) => {
        displayIndexByKey.set(key, displayIndex);
        const sourceIndex = keyToIndex.get(key);
        if (sourceIndex !== undefined)
            sourceIndexByKey.set(key, sourceIndex);
    });
    return {
        mode: 'legacy-full',
        filteredIndices: indices,
        filteredKeys,
        intendedRenderKeys: filteredKeys.slice(),
        displayIndexByKey,
        sourceIndexByKey,
        filteredIndexByKey: displayIndexByKey,
        groupedPresentation,
    };
}
/**
 * Project a virtual window over a previously-computed plan's filtered keys.
 *
 * Purity: `previous` is read but never mutated; the returned plan reuses the
 * previous ordering/maps (copied) and replaces `intendedRenderKeys` /
 * `filteredIndices` with the windowed slice.
 */
function buildVirtualRenderPlan(previous, startIndex, endIndex, keyToIndex) {
    const filteredKeys = previous.filteredKeys.slice();
    const intendedRenderKeys = computeWindowKeys(filteredKeys, startIndex, endIndex);
    const filteredIndices = intendedRenderKeys
        .map((key) => keyToIndex.get(key))
        .filter((index) => index !== undefined);
    const displayIndexByKey = new Map(previous.displayIndexByKey);
    return {
        mode: 'virtual-window',
        filteredIndices,
        filteredKeys,
        intendedRenderKeys,
        displayIndexByKey,
        sourceIndexByKey: new Map(previous.sourceIndexByKey),
        filteredIndexByKey: displayIndexByKey,
        groupedPresentation: previous.groupedPresentation,
    };
}
/**
 * Build the source-order key list and grouped order used before planning.
 * Mirrors the "grouped source" construction in `_renderOptions`, extracted so it
 * is unit-testable and deterministic. Group order and membership are preserved;
 * selected-first projection is applied per group only when requested.
 */
function buildGroupedSource(groupedItems, loadedItems, indexToKey, selectedKeys, projectSelectedFirst) {
    const groupedSource = groupedItems.map((group, groupIndex) => ({
        group,
        groupIndex,
        orderedKeys: group.options
            .map((item) => loadedItems.indexOf(item))
            .filter((index) => index >= 0)
            .map((index) => indexToKey.get(index))
            .filter((key) => key !== undefined),
    }));
    if (!projectSelectedFirst)
        return groupedSource;
    const groupedOrder = projectSelectedOptionGroups(groupedSource.map(({ groupIndex, orderedKeys }) => ({ groupIdentity: groupIndex, orderedKeys })), selectedKeys);
    return groupedOrder.map(({ groupIdentity, orderedKeys }) => ({
        group: groupedItems[groupIdentity],
        groupIndex: groupIdentity,
        orderedKeys,
    }));
}

/**
 * W1-R5B — Render scheduling ownership.
 *
 * Owns the render-cycle generation lifecycle for a single EnhancedSelect host:
 *
 *   - monotonic render-cycle generations,
 *   - pending waiter promises (resolved when a cycle completes or is superseded),
 *   - per-waiter timeout resources (auto-fail after a bound),
 *   - supersession (advancing the current generation fails older waiters),
 *   - completion recording,
 *   - deterministic cleanup of timers and waiters.
 *
 * It does NOT own DOM realization, plan derivation, virtualization, or ARIA —
 * only the scheduling bookkeeping. DOM-mounting chunk schedules remain driven by
 * the host's lifecycle-frame helper (`_requestLifecycleFrame`); this class is the
 * single authority for *whether a cycle is still current* and *when/if its
 * waiters settle*.
 *
 * Invariants:
 *   - A superseded cycle resolves `false` and can never later resolve `true`.
 *   - Completion is monotonic: `_completedRenderCycleId` never decreases.
 *   - Once a waiter settles (or times out), its timeout resource is released.
 *   - `reset()` fails every outstanding waiter and clears all timers (used on
 *     disconnect so a disconnected host retains no scheduled work).
 */
const DEFAULT_WAITER_TIMEOUT_MS = 120000;
class RenderScheduler {
    constructor(options = {}) {
        this.currentId = 0;
        this.completedId = 0;
        /**
         * Multiple consumers may wait on the same render-cycle id (e.g. the snapshot
         * projector plus another settlement listener). Each id therefore maps to a
         * *set* of resolvers, not a single resolver, so concurrent waiters cannot
         * overwrite or strand one another (W1-R14C / R14B-F01).
         */
        this.waiters = new Map();
        /**
         * One timeout handle per waiter (not per id), keyed together with a stable
         * per-id slot so each waiter's timer is released independently.
         */
        this.waiterTimeouts = new Map();
        this.waiterTimeoutMs = options.waiterTimeoutMs ?? DEFAULT_WAITER_TIMEOUT_MS;
    }
    /** Current active render-cycle generation id. */
    get current() {
        return this.currentId;
    }
    /** Highest generation that has completed successfully. */
    get completed() {
        return this.completedId;
    }
    /** True if `id` is still the active generation. */
    isCurrent(id) {
        return id === this.currentId;
    }
    /**
     * Advance to a new generation. Any waiter registered for an older generation
     * is failed (resolved `false`), because that work is now superseded.
     */
    begin() {
        const previousId = this.currentId;
        this.currentId += 1;
        this.resolvePending(false, this.currentId);
        return { id: this.currentId, previousId };
    }
    /**
     * Resolve when `id` completes, is superseded, or times out.
     * - already superseded → resolves `false` immediately,
     * - already completed → resolves `true` immediately,
     * - otherwise queues a waiter with a bounded timeout.
     */
    waitFor(id) {
        if (id < this.currentId)
            return Promise.resolve(false);
        if (id <= this.completedId)
            return Promise.resolve(true);
        return new Promise((resolve) => {
            let slot = this.waiters.get(id);
            if (!slot) {
                slot = new Set();
                this.waiters.set(id, slot);
            }
            slot.add(resolve);
            let timers = this.waiterTimeouts.get(id);
            if (!timers) {
                timers = new Set();
                this.waiterTimeouts.set(id, timers);
            }
            const timeout = window.setTimeout(() => this.complete(id, false), this.waiterTimeoutMs);
            timers.add(timeout);
        });
    }
    /**
     * Record a completion state for `id` and settle its waiter (if any).
     * `completed=true` advances the completed watermark (monotonic).
     */
    complete(id, completed) {
        if (completed)
            this.completedId = Math.max(this.completedId, id);
        const slot = this.waiters.get(id);
        const timers = this.waiterTimeouts.get(id);
        if (timers) {
            for (const timeout of timers)
                window.clearTimeout(timeout);
            this.waiterTimeouts.delete(id);
        }
        if (!slot)
            return;
        this.waiters.delete(id);
        for (const resolve of slot)
            resolve(completed);
    }
    /**
     * Settle every waiter older than `beforeId` with `completed`. By default all
     * outstanding waiters (used to fail everything on supersession/disconnect).
     */
    resolvePending(completed, beforeId = Number.POSITIVE_INFINITY) {
        for (const [id, slot] of this.waiters) {
            if (id >= beforeId)
                continue;
            const timers = this.waiterTimeouts.get(id);
            if (timers) {
                for (const timeout of timers)
                    window.clearTimeout(timeout);
                this.waiterTimeouts.delete(id);
            }
            this.waiters.delete(id);
            for (const resolve of slot)
                resolve(completed);
        }
    }
    /**
     * Full reset used on disconnect: advance the generation so any in-flight work
     * is superseded, and fail every outstanding waiter. Releases every timer.
     */
    reset() {
        this.currentId += 1;
        this.resolvePending(false);
    }
    /** Number of outstanding waiters (tests / diagnostics). */
    get pendingCount() {
        let count = 0;
        for (const slot of this.waiters.values())
            count += slot.size;
        return count;
    }
}

/**
 * W1-R5B — DOM realization helpers.
 *
 * A narrow browser-platform boundary that owns the *structural* DOM
 * realization of renderable elements built from a render plan:
 *
 *   - group header element construction (renderer-or-default + normalized
 *     class/part/role semantics),
 *   - built-in `SelectOption` host decoration (part/dir/dataset/state classes
 *     derived from explicit inputs).
 *
 * It owns ONLY element construction/decoration. It does NOT own:
 *   - interaction wiring (option click/remove is delegated on the container by
 *     the component; this module never binds click/remove listeners),
 *   - custom-renderer element reuse bookkeeping (that stays in the component,
 *     coupled to the reuse-tracking maps),
 *   - plan derivation, scheduling, virtualization, or ARIA derivation.
 *
 * All inputs are explicit; the module never receives the EnhancedSelect
 * instance, so it cannot reach state it does not own.
 */
/**
 * Build a group header element.
 * Default: `<div>` with the group label. Renderer result is normalized so it
 * always carries `group-header`, `part="group-header"`, and a `presentation`
 * role (unless it already has a role) — preserving backward compatibility even
 * if a renderer returns a non-HTMLElement or misuses the API.
 */
function buildGroupHeader(group, groupIndex, options = {}) {
    const className = options.customClassName;
    let header;
    if (options.renderer) {
        header = options.renderer(group, groupIndex);
        if (!(header instanceof HTMLElement)) {
            header = document.createElement('div');
            header.textContent = String(group.label);
        }
    }
    else {
        header = document.createElement('div');
        header.textContent = group.label;
    }
    header.classList.add('group-header');
    if (className) {
        header.classList.add(...className.split(' ').filter(Boolean));
    }
    if (!header.hasAttribute('role')) {
        header.setAttribute('role', 'presentation');
    }
    header.setAttribute('part', 'group-header');
    return header;
}
/**
 * Apply the structural DOM decoration to a built-in SelectOption host:
 * class names, `dir`, `part`, and the `data-*`/`data-sm-*` contract attributes.
 * Selection/active/disabled *state classes* that depend on classMap are applied
 * by the component (which owns the classMap); this function handles the
 * config-derived class names + the standard data contract.
 *
 * Returns the id contract the option should carry (caller assigns), preserving
 * the historical `${uniqueId}-option-${index}` id when the element lacks one.
 */
function decorateBuiltInOption(option, d) {
    if (d.optionClassName) {
        option.classList.add(...d.optionClassName.split(' ').filter(Boolean));
    }
    option.setAttribute('dir', d.direction ?? 'ltr');
    if (d.selected && d.selectedOptionClassName) {
        option.classList.add(...d.selectedOptionClassName.split(' ').filter(Boolean));
    }
    if (d.active && d.activeOptionClassName) {
        option.classList.add(...d.activeOptionClassName.split(' ').filter(Boolean));
    }
    if (d.disabled && d.disabledOptionClassName) {
        option.classList.add(...d.disabledOptionClassName.split(' ').filter(Boolean));
    }
    option.setAttribute('part', 'option');
    option.dataset.index = String(d.index);
    option.dataset.value = String(d.value);
    option.dataset.smIndex = String(d.index);
    if (!option.hasAttribute('data-sm-selectable')) {
        option.toggleAttribute('data-sm-selectable', true);
    }
    const val = d.value;
    if (val != null) {
        option.dataset.smValue = String(val);
    }
}

/**
 * DOM-independent coordinator for the opt-in acknowledged data-loading
 * protocol. This module is intentionally not re-exported from the package
 * entry point; public component/adapter integration is a later increment.
 */
const DEFAULT_MAX_CURSOR_PAGES = 256;
const HARD_MAX_CURSOR_PAGES = 4096;
const DEFAULT_MAX_CURSOR_TOKEN_BYTES = 1024;
const HARD_MAX_CURSOR_TOKEN_BYTES = 4096;
let coordinatorInstanceSequence = 0;
function isRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function isPositiveSafeInteger(value) {
    return Number.isSafeInteger(value) && value > 0;
}
function isNonNegativeSafeInteger(value) {
    return Number.isSafeInteger(value) && value >= 0;
}
function isCursor(value) {
    return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}
/** Count UTF-8 bytes without depending on DOM APIs or Node Buffer. */
function cursorTokenByteLength(cursor) {
    const token = String(cursor);
    let bytes = 0;
    for (const character of token) {
        const codePoint = character.codePointAt(0);
        if (codePoint <= 0x7f)
            bytes += 1;
        else if (codePoint <= 0x7ff)
            bytes += 2;
        else if (codePoint <= 0xffff)
            bytes += 3;
        else
            bytes += 4;
    }
    return bytes;
}
function parseRequestId(value) {
    const match = /^data-(\d+)-generation-(\d+)-request-(\d+)-([a-z0-9]+)$/.exec(value);
    if (!match)
        return null;
    const [, instanceText, generationText, sequenceText, check] = match;
    const instanceId = Number(instanceText);
    const queryGeneration = Number(generationText);
    const sequence = Number(sequenceText);
    if (!Number.isSafeInteger(instanceId) || instanceId < 1 ||
        !Number.isSafeInteger(queryGeneration) || queryGeneration < 0 ||
        !Number.isSafeInteger(sequence) || sequence < 1)
        return null;
    return Object.freeze({ instanceId, queryGeneration, sequence, check });
}
function requestIdCheck(secret, instanceId, queryGeneration, sequence) {
    // A compact keyed check distinguishes IDs actually minted by this instance
    // from arbitrary strings without retaining a registry of historical IDs.
    let hash = 14695981039346656037n;
    const mask = (1n << 64n) - 1n;
    const input = `${secret}:${instanceId}:${queryGeneration}:${sequence}`;
    for (let index = 0; index < input.length; index += 1) {
        hash ^= BigInt(input.charCodeAt(index));
        hash = (hash * 1099511628211n) & mask;
    }
    return hash.toString(36);
}
function isQueryMode(value) {
    return value === 'local' || value === 'remote' || value === 'hybrid';
}
function isPaginationMode(value) {
    return value === 'page' || value === 'cursor';
}
function frozenPosition(position) {
    return Object.freeze({ ...position });
}
function exactKeys(record, allowed) {
    return Object.keys(record).every((key) => allowed.includes(key));
}
function asFrozenItems(items) {
    return Object.freeze(Array.from(items));
}
function immutableActions(actions) {
    return Object.freeze(actions.slice());
}
function configInput(config = {}) {
    const root = isRecord(config) ? config : {};
    const dataLoading = isRecord(root.dataLoading) ? root.dataLoading : {};
    const infiniteScroll = isRecord(root.infiniteScroll) ? root.infiniteScroll : {};
    return {
        protocol: dataLoading.protocol === undefined ? 'legacy' : dataLoading.protocol,
        searchMode: dataLoading.searchMode === undefined ? 'local' : dataLoading.searchMode,
        paginationMode: dataLoading.paginationMode === undefined ? 'page' : dataLoading.paginationMode,
        firstPage: dataLoading.firstPage === undefined ? 1 : dataLoading.firstPage,
        minSearchCharacters: dataLoading.minSearchCharacters === undefined ? 0 : dataLoading.minSearchCharacters,
        initialPage: infiniteScroll.initialPage === undefined ? 1 : infiniteScroll.initialPage,
        fetchLimit: dataLoading.fetchLimit,
        maxCursorPages: dataLoading.maxCursorPages === undefined
            ? DEFAULT_MAX_CURSOR_PAGES
            : dataLoading.maxCursorPages,
        maxCursorTokenBytes: dataLoading.maxCursorTokenBytes === undefined
            ? DEFAULT_MAX_CURSOR_TOKEN_BYTES
            : dataLoading.maxCursorTokenBytes,
        pageSize: infiniteScroll.pageSize,
    };
}
function validateDataCoordinatorConfig(config = {}) {
    const input = configInput(config);
    const errors = [];
    const add = (field, message) => errors.push(Object.freeze({ field, message }));
    const rawConfig = config;
    if (!isRecord(rawConfig))
        add('config', 'must be a plain object');
    else {
        if (rawConfig.dataLoading !== undefined && !isRecord(rawConfig.dataLoading)) {
            add('dataLoading', 'must be a plain object when supplied');
        }
        if (rawConfig.infiniteScroll !== undefined && !isRecord(rawConfig.infiniteScroll)) {
            add('infiniteScroll', 'must be a plain object when supplied');
        }
    }
    if (input.protocol !== 'legacy' && input.protocol !== 'acknowledged') {
        add('dataLoading.protocol', 'must be legacy or acknowledged');
    }
    if (!isQueryMode(input.searchMode)) {
        add('dataLoading.searchMode', 'must be local, remote, or hybrid');
    }
    if (!isPaginationMode(input.paginationMode)) {
        add('dataLoading.paginationMode', 'must be page or cursor');
    }
    if (!isPositiveSafeInteger(input.firstPage)) {
        add('dataLoading.firstPage', 'must be a positive safe integer');
    }
    if (!isNonNegativeSafeInteger(input.minSearchCharacters)) {
        add('dataLoading.minSearchCharacters', 'must be a non-negative safe integer');
    }
    if (!isPositiveSafeInteger(input.initialPage)) {
        add('infiniteScroll.initialPage', 'must be a positive safe integer');
    }
    if (input.protocol === 'acknowledged' &&
        input.searchMode === 'local' &&
        input.paginationMode === 'page' &&
        input.initialPage === Number.MAX_SAFE_INTEGER) {
        add('infiniteScroll.initialPage', 'must leave room for the next acknowledged page number');
    }
    if (input.fetchLimit !== undefined && !isPositiveSafeInteger(input.fetchLimit)) {
        add('dataLoading.fetchLimit', 'must be a positive safe integer when supplied');
    }
    if (!isPositiveSafeInteger(input.maxCursorPages) || input.maxCursorPages > HARD_MAX_CURSOR_PAGES) {
        add('dataLoading.maxCursorPages', `must be a positive safe integer no greater than ${HARD_MAX_CURSOR_PAGES}`);
    }
    if (!isPositiveSafeInteger(input.maxCursorTokenBytes) || input.maxCursorTokenBytes > HARD_MAX_CURSOR_TOKEN_BYTES) {
        add('dataLoading.maxCursorTokenBytes', `must be a positive safe integer no greater than ${HARD_MAX_CURSOR_TOKEN_BYTES}`);
    }
    if (input.pageSize !== undefined && !isPositiveSafeInteger(input.pageSize)) {
        add('infiniteScroll.pageSize', 'must be a positive safe integer when supplied');
    }
    if (input.protocol === 'legacy' &&
        (input.searchMode === 'remote' || input.searchMode === 'hybrid' || input.paginationMode === 'cursor')) {
        add('dataLoading.protocol', 'remote/hybrid search and cursor pagination require acknowledged protocol');
    }
    const resolvedFetchLimit = typeof input.fetchLimit === 'number' ? input.fetchLimit : typeof input.pageSize === 'number' ? input.pageSize : undefined;
    if (input.protocol === 'acknowledged' && resolvedFetchLimit === undefined) {
        add('dataLoading.fetchLimit', 'acknowledged requests require fetchLimit or an effective infiniteScroll.pageSize');
    }
    if (errors.length > 0) {
        return Object.freeze({ valid: false, errors: Object.freeze(errors) });
    }
    return Object.freeze({
        valid: true,
        value: Object.freeze({
            protocol: input.protocol,
            searchMode: input.searchMode,
            paginationMode: input.paginationMode,
            firstPage: input.firstPage,
            minSearchCharacters: input.minSearchCharacters,
            initialPage: input.initialPage,
            fetchLimit: resolvedFetchLimit,
            maxCursorPages: input.maxCursorPages,
            maxCursorTokenBytes: input.maxCursorTokenBytes,
        }),
    });
}
function copyCoordinatorConfig(config = {}) {
    return {
        dataLoading: config.dataLoading ? { ...config.dataLoading } : {},
        infiniteScroll: config.infiniteScroll ? { ...config.infiniteScroll } : {},
    };
}
function mergeCoordinatorConfig(current, update) {
    return {
        dataLoading: { ...(current.dataLoading ?? {}), ...(update.dataLoading ?? {}) },
        infiniteScroll: { ...(current.infiniteScroll ?? {}), ...(update.infiniteScroll ?? {}) },
    };
}
/**
 * Owns request identity and pagination state only. It has no DOM, framework,
 * observer, timer, or network dependencies. Returned actions are instructions
 * for a future facade/host boundary; cancellation never performs transport.
 */
class DataRequestCoordinator {
    constructor(options = {}) {
        this.instanceId = ++coordinatorInstanceSequence;
        this.requestIdSecret = Math.random().toString(36).slice(2) || '0';
        this.requestSequence = 0;
        this.connected = false;
        this.hasConnected = false;
        this.queryGeneration = 0;
        this.active = null;
        this.status = 'idle';
        /**
         * Exact cycle detection for the current pagination epoch. One cursor is
         * retained per accepted advancement; there is intentionally no LRU eviction.
         */
        this.committedCursors = new Set();
        this.generationHasAcceptedResult = false;
        this.retryAvailable = false;
        this.error = null;
        this.resourceLimit = null;
        this.sentinelBlocked = false;
        this.sentinelIntersecting = false;
        /** Unfiltered items and continuation are independent from each filtered query. */
        this.browseState = null;
        const initialConfig = options.config === undefined ? {} : options.config;
        const validation = validateDataCoordinatorConfig(initialConfig);
        if (!validation.valid) {
            throw new TypeError(validation.errors.map(({ field, message }) => `${field}: ${message}`).join('; '));
        }
        this.rawConfig = copyCoordinatorConfig(initialConfig);
        this.config = validation.value;
        this.query = options.initialQuery ?? '';
        this.items = asFrozenItems(options.initialItems ?? []);
        const remote = this.isRemoteMode();
        const searchEligible = this.isSearchEligible(this.query);
        this.hasMore = options.hasMore ?? false;
        this.nextEligiblePosition = this.initialPosition();
        this.lastCommittedPage = this.config.paginationMode === 'page'
            ? (remote && searchEligible
                ? undefined
                : this.items.length > 0 ? this.config.initialPage : undefined)
            : undefined;
        this.needsInitialRemoteSearch = remote && searchEligible;
        if (remote && searchEligible) {
            const browse = this.captureDataState();
            browse.lastCommittedPage = this.config.paginationMode === 'page' && this.items.length > 0
                ? this.config.initialPage
                : undefined;
            browse.nextEligiblePosition = this.browseInitialPosition();
            browse.needsInitialRemoteSearch = false;
            this.browseState = browse;
        }
    }
    getSnapshot() {
        const activeRequest = this.active?.request ?? null;
        const nextPosition = frozenPosition(this.nextEligiblePosition);
        return Object.freeze({
            status: this.status,
            connected: this.connected,
            busy: this.active !== null,
            query: this.query,
            normalizedQuery: this.query.trim(),
            queryGeneration: this.queryGeneration,
            items: asFrozenItems(this.items),
            hasMore: this.hasMore,
            activeRequest,
            lastCommittedPage: this.lastCommittedPage,
            nextEligiblePosition: nextPosition,
            error: this.error ? Object.freeze({ ...this.error }) : null,
            resourceLimit: this.resourceLimit,
            sentinelBlocked: this.sentinelBlocked,
            sentinelIntersecting: this.sentinelIntersecting,
        });
    }
    /** Connect once, dispatching the initial remote/hybrid query when required. */
    connect(query = this.query) {
        if (this.connected)
            return immutableActions([]);
        const actions = [];
        if (query !== this.query)
            actions.push(...this.setQuery(query));
        if (this.hasConnected)
            this.queryGeneration += 1;
        this.connected = true;
        this.hasConnected = true;
        if (this.isSearchEligible(this.query) && this.needsInitialRemoteSearch) {
            this.resetPaginationForRemoteQuery(true);
            const request = this.createSearchRequest();
            if (request)
                actions.push(Object.freeze({ type: 'request', request }));
        }
        return immutableActions(actions);
    }
    /**
     * Advance the request transition from synchronous `requested` to `loading`
     * immediately before a future facade dispatches event/callback notifications.
     */
    markNotificationsDispatched(requestId) {
        if (!this.active || this.active.request.requestId !== requestId || this.active.phase !== 'requested') {
            return false;
        }
        this.active.phase = 'loading';
        this.status = 'loading';
        return true;
    }
    setQuery(query) {
        if (typeof query !== 'string' || query === this.query)
            return immutableActions([]);
        if (!this.isRemoteMode()) {
            const actions = [];
            const cancellation = this.invalidateActive('query-changed');
            if (cancellation)
                actions.push(cancellation);
            this.query = query;
            this.queryGeneration += 1;
            this.resetQueryMetadata();
            this.lastCommittedPage = this.config.paginationMode === 'page' && this.items.length > 0
                ? this.config.initialPage
                : undefined;
            this.nextEligiblePosition = this.initialPosition();
            this.needsInitialRemoteSearch = false;
            return immutableActions(actions);
        }
        const actions = [];
        const wasSearchEligible = this.isSearchEligible(this.query);
        const willSearchBeEligible = this.isSearchEligible(query);
        const activeKind = this.active?.request.kind;
        // Edits that remain below threshold are presentation-only while browsing.
        // Do not cancel a legitimate unfiltered loadMore operation for those edits.
        const preserveBrowseLoad = !wasSearchEligible && !willSearchBeEligible && activeKind === 'loadMore';
        const enteringSearch = !wasSearchEligible && willSearchBeEligible;
        if (enteringSearch || !preserveBrowseLoad) {
            const cancellation = this.invalidateActive('query-changed');
            if (cancellation)
                actions.push(cancellation);
        }
        if (enteringSearch)
            this.browseState = this.captureDataState();
        this.query = query;
        // Below-threshold edits do not change browse request ownership. Keep the
        // generation stable while an unfiltered loadMore is in flight so its valid
        // completion is not made stale by presentation-only input.
        if (!preserveBrowseLoad)
            this.queryGeneration += 1;
        if (!wasSearchEligible && !willSearchBeEligible) {
            this.error = null;
            if (!this.active)
                this.status = 'idle';
            // Current state remains the unfiltered browse state. Keep its pagination
            // and accepted items intact while the user edits a short query.
            return immutableActions(actions);
        }
        if (wasSearchEligible && !willSearchBeEligible) {
            this.restoreBrowseState();
            this.needsInitialRemoteSearch = false;
            return immutableActions(actions);
        }
        this.resetQueryMetadata();
        this.resetPaginationForRemoteQuery(true);
        this.needsInitialRemoteSearch = true;
        if (this.connected) {
            const request = this.createSearchRequest();
            if (request)
                actions.push(Object.freeze({ type: 'request', request }));
        }
        return immutableActions(actions);
    }
    /** Update effective config; non-protocol changes do not rewrite active requests. */
    updateConfig(update) {
        const rawUpdate = update;
        if (!isRecord(rawUpdate) ||
            (rawUpdate.dataLoading !== undefined && !isRecord(rawUpdate.dataLoading)) ||
            (rawUpdate.infiniteScroll !== undefined && !isRecord(rawUpdate.infiniteScroll))) {
            return Object.freeze({
                status: 'invalid',
                errors: Object.freeze([
                    Object.freeze({ field: 'config', message: 'update and nested config groups must be plain objects' }),
                ]),
            });
        }
        const candidate = mergeCoordinatorConfig(this.rawConfig, update);
        const validation = validateDataCoordinatorConfig(candidate);
        if (!validation.valid)
            return Object.freeze({ status: 'invalid', errors: validation.errors });
        const previous = this.config;
        const next = validation.value;
        const protocolChanged = previous.protocol !== next.protocol ||
            previous.searchMode !== next.searchMode ||
            previous.paginationMode !== next.paginationMode;
        const thresholdChanged = previous.minSearchCharacters !== next.minSearchCharacters;
        this.rawConfig = copyCoordinatorConfig(candidate);
        this.config = next;
        if (!protocolChanged && !thresholdChanged) {
            this.refreshCursorDepthLimit();
            return Object.freeze({ status: 'accepted', actions: immutableActions([]) });
        }
        if (!protocolChanged && thresholdChanged) {
            const wasEligible = this.isSearchEligible(this.query, previous);
            const willBeEligible = this.isSearchEligible(this.query, next);
            if (wasEligible === willBeEligible) {
                this.refreshCursorDepthLimit();
                return Object.freeze({ status: 'accepted', actions: immutableActions([]) });
            }
            const actions = [];
            const cancellation = this.invalidateActive('config-changed');
            if (cancellation)
                actions.push(cancellation);
            this.queryGeneration += 1;
            if (wasEligible && !willBeEligible) {
                this.resetQueryMetadata();
                this.restoreBrowseState();
                this.needsInitialRemoteSearch = false;
            }
            else {
                this.browseState = this.captureDataState();
                this.resetQueryMetadata();
                this.resetPaginationForRemoteQuery(true);
                this.needsInitialRemoteSearch = true;
                if (this.connected) {
                    const request = this.createSearchRequest();
                    if (request)
                        actions.push(Object.freeze({ type: 'request', request }));
                }
            }
            return Object.freeze({ status: 'accepted', actions: immutableActions(actions) });
        }
        const actions = [];
        const cancellation = this.invalidateActive('config-changed');
        if (cancellation)
            actions.push(cancellation);
        this.queryGeneration += 1;
        this.error = null;
        this.status = 'idle';
        this.generationHasAcceptedResult = false;
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        this.committedCursors.clear();
        this.resourceLimit = null;
        this.sentinelBlocked = false;
        this.hasMore = this.isRemoteMode() ? false : this.hasMore;
        this.lastCommittedPage = this.config.paginationMode === 'page' && !this.isRemoteMode() && this.items.length > 0
            ? this.config.initialPage
            : undefined;
        this.nextEligiblePosition = this.initialPosition();
        this.needsInitialRemoteSearch = this.isRemoteMode();
        this.browseState = null;
        if (this.connected && this.isSearchEligible(this.query)) {
            const request = this.createSearchRequest();
            if (request)
                actions.push(Object.freeze({ type: 'request', request }));
        }
        return Object.freeze({ status: 'accepted', actions: immutableActions(actions) });
    }
    /** Request another page or explicitly retry the still-eligible position. */
    requestLoadMore(trigger = 'manual') {
        if (this.config.protocol !== 'acknowledged' || !this.connected || this.active) {
            return immutableActions([]);
        }
        if (trigger === 'sentinel' && this.sentinelBlocked)
            return immutableActions([]);
        if (!this.hasMore && !this.retryAvailable)
            return immutableActions([]);
        const position = this.retryAvailable && this.retryPosition
            ? this.retryPosition
            : this.nextEligiblePosition;
        if (this.config.paginationMode === 'cursor' &&
            position.mode === 'cursor' &&
            position.ordinal > this.config.maxCursorPages) {
            this.resourceLimit = Object.freeze({
                reason: 'cursor-depth',
                maxCursorPages: this.config.maxCursorPages,
            });
            this.status = 'resource-limited';
            this.sentinelBlocked = true;
            return immutableActions([]);
        }
        if (trigger === 'manual')
            this.sentinelBlocked = false;
        const retryKind = this.retryAvailable ? this.retryKind : undefined;
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        const request = retryKind === 'search' && this.isRemoteMode()
            ? this.createSearchRequest(position)
            : this.createLoadMoreRequest(position);
        return request ? immutableActions([Object.freeze({ type: 'request', request })]) : immutableActions([]);
    }
    /** Feed observer state into the pure sentinel rearm state machine. */
    setSentinelIntersecting(intersecting) {
        if (!intersecting) {
            this.sentinelIntersecting = false;
            this.sentinelBlocked = false;
            return immutableActions([]);
        }
        if (this.sentinelIntersecting)
            return immutableActions([]);
        this.sentinelIntersecting = true;
        return this.requestLoadMore('sentinel');
    }
    /** Invalidate pending work before returning its best-effort host cancellation action. */
    disconnect() {
        if (!this.connected)
            return immutableActions([]);
        const activeRequest = this.active?.request;
        const actions = [];
        if (activeRequest) {
            if (activeRequest.kind === 'search' && !this.generationHasAcceptedResult) {
                this.needsInitialRemoteSearch = true;
            }
            const cancellation = this.invalidateActive('disconnected');
            if (cancellation)
                actions.push(cancellation);
            this.resourceLimit = null;
            this.status = 'cancelled';
            this.sentinelBlocked = true;
            // Encode invalidation in the generation, so late completions are stale
            // without retaining one request ID per cancellation.
            this.queryGeneration += 1;
        }
        this.sentinelIntersecting = false;
        this.connected = false;
        return immutableActions(actions);
    }
    completeDataRequest(completion) {
        if (!isRecord(completion) || !this.hasValidCompletionEnvelope(completion))
            return 'invalid';
        const requestId = completion.requestId;
        const generation = completion.queryGeneration;
        if (this.active?.request.requestId !== requestId) {
            return this.classifyInactiveRequest(requestId, generation);
        }
        if (generation !== this.active.request.queryGeneration || this.active.phase !== 'loading')
            return 'invalid';
        const validation = this.validateCompletionPayload(completion, this.active.request);
        if (!validation.valid) {
            if (validation.resourceLimit === 'cursor-token-size') {
                const cursor = completion.nextCursor;
                const actualCursorTokenBytes = cursorTokenByteLength(cursor);
                this.resourceLimit = Object.freeze({
                    reason: 'cursor-token-size',
                    maxCursorTokenBytes: this.config.maxCursorTokenBytes,
                    actualCursorTokenBytes,
                    requestId,
                });
                return 'resource-limit';
            }
            return 'invalid';
        }
        const request = this.active.request;
        const status = completion.status;
        const nextData = status === 'succeeded' || status === 'exhausted'
            ? asFrozenItems(completion.items)
            : this.items;
        let nextPosition = this.nextEligiblePosition;
        let nextLastCommittedPage = this.lastCommittedPage;
        let nextHasMore = this.hasMore;
        let nextRetryAvailable = false;
        let nextRetryPosition;
        let nextRetryKind;
        let nextError = null;
        let nextSentinelBlocked = false;
        let cursorToCommit;
        let nextResourceLimit = null;
        if (status === 'succeeded') {
            const advances = this.advanceFrom(request, completion);
            nextPosition = advances.position;
            nextLastCommittedPage = advances.lastCommittedPage;
            cursorToCommit = advances.cursorToCommit;
            nextHasMore = true;
        }
        else if (status === 'exhausted') {
            nextLastCommittedPage = request.position.mode === 'page'
                ? request.position.page
                : this.lastCommittedPage;
            nextHasMore = false;
        }
        else if (status === 'empty') {
            nextHasMore = true;
            nextSentinelBlocked = true;
            if (completion.advance === 'next') {
                const advances = this.advanceFrom(request, completion);
                nextPosition = advances.position;
                nextLastCommittedPage = advances.lastCommittedPage;
                cursorToCommit = advances.cursorToCommit;
            }
            else {
                nextRetryAvailable = true;
                nextRetryPosition = request.position;
                nextRetryKind = request.kind;
            }
        }
        else if (status === 'failed') {
            nextRetryAvailable = true;
            nextRetryPosition = request.position;
            nextRetryKind = request.kind;
            nextError = Object.freeze({ ...completion.error });
            nextSentinelBlocked = true;
        }
        else if (status === 'cancelled') {
            nextRetryAvailable = true;
            nextRetryPosition = request.position;
            nextRetryKind = request.kind;
            nextSentinelBlocked = true;
        }
        if (this.config.paginationMode === 'cursor' &&
            nextHasMore &&
            nextPosition.mode === 'cursor' &&
            nextPosition.ordinal > this.config.maxCursorPages) {
            nextResourceLimit = Object.freeze({
                reason: 'cursor-depth',
                maxCursorPages: this.config.maxCursorPages,
                requestId,
            });
            nextSentinelBlocked = true;
        }
        // Commit only after identity, generation, status, and every field validate.
        this.items = nextData;
        this.nextEligiblePosition = nextPosition;
        this.lastCommittedPage = nextLastCommittedPage;
        this.hasMore = nextHasMore;
        this.retryAvailable = nextRetryAvailable;
        this.retryPosition = nextRetryPosition;
        this.retryKind = nextRetryKind;
        this.error = nextError;
        this.resourceLimit = nextResourceLimit;
        this.sentinelBlocked = nextSentinelBlocked;
        if (cursorToCommit !== undefined)
            this.committedCursors.add(cursorToCommit);
        if (status === 'succeeded' || status === 'exhausted')
            this.generationHasAcceptedResult = true;
        this.active = null;
        this.status = nextResourceLimit ? 'resource-limited' : status;
        return 'accepted';
    }
    /**
     * Replace the *presentation* of the currently accepted dataset (and the
     * retained unfiltered browse snapshot, when present) without changing item
     * membership, order, identity, pagination position, `hasMore`, the query
     * generation, pending-request state or any selection. The coordinator is the
     * sole authority over accepted items, so a presentation refresh (e.g. a
     * locale switch) must flow through here — never a bare registry rebuild.
     *
     * Identity safety does NOT rely on equal array length. Both the accepted
     * items and the retained browse snapshot are re-mapped through `remap` with
     * their *own* identities, and every individually re-mapped record is staged
     * against its canonical identity via `identify` before commitment:
     *
     *  - `remap(item, index)` returns a replacement item for that record, or
     *    `undefined` to leave the record unchanged.
     *  - `identify(item)` derives the canonical identity of a record; it MUST be
     *    total (throw on an unidentifiable record) so ambiguous identities are
     *    rejected rather than silently coalesced.
     *
     * The refresh is rejected (returns `{ committed: false }`, no mutation) if
     * any record's identity changes, if duplicate identities appear, or if
     * `identify`/`remap` throw. Because the browse snapshot is re-mapped from its
     * own records, a filtered snapshot's staged values can never be substituted
     * into another snapshot on the basis of equal length.
     *
     * A successful refresh also invalidates any *in-flight* request that was
     * issued under the previous presentation: the query generation is advanced
     * and the established cancellation envelope is returned so the caller emits
     * it. A completion for that prior request — even one carrying labels in the
     * old locale — is therefore `stale` and never overwrites the refreshed set.
     * Pagination continuity (last committed page, next eligible position, and
     * legitimate exhaustion) is preserved: the generation epoch advances but the
     * committed items, position and `hasMore` do not.
     */
    refreshAcceptedItems(remap, identify) {
        if (typeof remap !== 'function' || typeof identify !== 'function') {
            return { committed: false, actions: immutableActions([]) };
        }
        const stageItems = (source) => {
            const staged = [];
            const seen = new Set();
            for (let index = 0; index < source.length; index += 1) {
                const current = source[index];
                let identity;
                try {
                    identity = identify(current);
                }
                catch {
                    return { ok: false };
                }
                if (identity === undefined || identity === null)
                    return { ok: false };
                if (seen.has(identity))
                    return { ok: false };
                seen.add(identity);
                let replacement;
                try {
                    replacement = remap(current, index);
                }
                catch {
                    return { ok: false };
                }
                const next = replacement === undefined ? current : replacement;
                let nextIdentity;
                try {
                    nextIdentity = identify(next);
                }
                catch {
                    return { ok: false };
                }
                // Identity must be preserved exactly: a presentation refresh may relabel
                // a record but must never change which identity occupies this slot.
                if (nextIdentity !== identity)
                    return { ok: false };
                staged.push(next);
            }
            return { ok: true, items: asFrozenItems(staged) };
        };
        const accepted = stageItems(this.items);
        if (!accepted.ok)
            return { committed: false, actions: immutableActions([]) };
        // Re-map the browse snapshot's OWN identities (no cross-snapshot reuse),
        // validating it independently before any authoritative mutation.
        let nextBrowse = this.browseState;
        if (this.browseState) {
            const browse = stageItems(this.browseState.items);
            if (!browse.ok)
                return { committed: false, actions: immutableActions([]) };
            nextBrowse = { ...this.browseState, items: browse.items };
        }
        // Invalidate any request issued under the *old* presentation epoch. The
        // generation advances so its (possibly old-locale) completion is `stale`;
        // the committed items, last page, next eligible position and `hasMore` are
        // preserved, so pagination continuity and legitimate exhaustion survive.
        const actions = [];
        const cancellation = this.invalidateActive('query-changed');
        if (cancellation) {
            actions.push(cancellation);
            this.queryGeneration += 1;
        }
        this.items = accepted.items;
        if (nextBrowse) {
            // The browse snapshot shares the refreshed epoch; drop any stale
            // retry/error/status carried from the invalidated request so a later
            // restore does not resurrect pre-refresh continuation state.
            nextBrowse = {
                ...nextBrowse,
                retryAvailable: false,
                retryPosition: undefined,
                retryKind: undefined,
                error: null,
            };
        }
        if (nextBrowse)
            this.browseState = nextBrowse;
        if (cancellation) {
            this.retryAvailable = false;
            this.retryPosition = undefined;
            this.retryKind = undefined;
            this.error = null;
            this.status = this.hasMore ? 'idle' : 'exhausted';
        }
        return { committed: true, actions: immutableActions(actions) };
    }
    /**
     * Atomically replace the accepted dataset and the pagination/continuation
     * metadata derived from it. This is a *dataset replacement* (a fresh query
     * epoch), not a presentation refresh: `queryGeneration` advances so every
     * in-flight request and scheduled projection for the prior epoch is stale,
     * and retry/error/limit state is cleared. Selection, query text and the
     * browse snapshot are untouched — the component decides selection retention.
     *
     * Approved runtime contract (enforced here, not only in the type surface):
     *  - `items`, `initialPage` and `hasMore` are ALL required. `initialPage` is
     *    never inferred from array length or from config.
     *  - The dataset is only supported for acknowledged local-page mode. Remote,
     *    hybrid and cursor setups are rejected before any mutation.
     *  - The supplied identities (via `identify`) must be non-empty and unique;
     *    a malformed or duplicate identity rejects the whole replacement.
     *  - `initialPage` must be a positive safe integer that leaves room for the
     *    next eligible page (supported page bounds), otherwise it is rejected.
     *
     * On success the returned `actions` contain the host cancellation envelope
     * for any invalidated in-flight request so callers emit the established
     * cancellation notification. On failure nothing is mutated and `actions` is
     * empty.
     */
    replaceAcceptedDataSet(replacement, identify) {
        const errors = [];
        if (!replacement || typeof replacement !== 'object' || !Array.isArray(replacement.items)) {
            errors.push('items must be an array');
        }
        if (typeof replacement?.hasMore !== 'boolean')
            errors.push('hasMore must be a boolean');
        // initialPage is required: never defaulted/inferred.
        if (!isPositiveSafeInteger(replacement?.initialPage)) {
            errors.push('initialPage must be a positive safe integer');
        }
        // Unsupported modes are rejected before any mutation.
        if (this.config.protocol !== 'acknowledged') {
            errors.push('replaceDataSet requires the acknowledged protocol');
        }
        if (this.isRemoteMode()) {
            errors.push('replaceDataSet does not support remote or hybrid search modes');
        }
        if (this.config.paginationMode !== 'page') {
            errors.push('replaceDataSet does not support cursor pagination');
        }
        // Supported page bounds: initialPage must leave room for the next page.
        if (isPositiveSafeInteger(replacement?.initialPage) &&
            replacement.initialPage >= Number.MAX_SAFE_INTEGER) {
            errors.push('initialPage must leave room for the next acknowledged page number');
        }
        if (errors.length > 0)
            return { ok: false, errors: Object.freeze(errors) };
        // Validate identities (duplicates/malformed rejected) before commitment.
        if (typeof identify === 'function') {
            const seen = new Set();
            for (const item of replacement.items) {
                let identity;
                try {
                    identity = identify(item);
                }
                catch {
                    errors.push('every item must have a derivable identity');
                    break;
                }
                if (identity === undefined || identity === null) {
                    errors.push('every item must have a non-empty identity');
                    break;
                }
                if (seen.has(identity)) {
                    errors.push(`duplicate item identity: ${String(identity)}`);
                    break;
                }
                seen.add(identity);
            }
            if (errors.length > 0)
                return { ok: false, errors: Object.freeze(errors) };
        }
        const page = replacement.initialPage;
        const items = asFrozenItems(replacement.items);
        // Invalidate any in-flight request for the prior epoch by minting the
        // established cancellation envelope (the caller emits it), then advance the
        // generation so late completions for the prior epoch are stale.
        const actions = [];
        const cancellation = this.invalidateActive('query-changed');
        if (cancellation)
            actions.push(cancellation);
        this.queryGeneration += 1;
        this.items = items;
        this.hasMore = replacement.hasMore;
        this.status = replacement.hasMore ? 'idle' : 'exhausted';
        this.lastCommittedPage = items.length > 0 ? page : undefined;
        this.nextEligiblePosition = Object.freeze({
            mode: 'page',
            page: items.length > 0 ? page + 1 : page,
        });
        this.committedCursors.clear();
        this.generationHasAcceptedResult = items.length > 0;
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        this.error = null;
        this.resourceLimit = null;
        this.sentinelBlocked = false;
        // A wholesale replacement starts a fresh query epoch with no browse history.
        this.browseState = null;
        return { ok: true, actions: immutableActions(actions) };
    }
    isRemoteMode() {
        return this.config.searchMode === 'remote' || this.config.searchMode === 'hybrid';
    }
    isSearchEligible(query, config = this.config) {
        if (config.protocol !== 'acknowledged' ||
            (config.searchMode !== 'remote' && config.searchMode !== 'hybrid'))
            return true;
        return Array.from(query.trim()).length >= config.minSearchCharacters;
    }
    captureDataState() {
        return {
            items: this.items,
            hasMore: this.hasMore,
            status: this.status,
            lastCommittedPage: this.lastCommittedPage,
            nextEligiblePosition: this.nextEligiblePosition,
            committedCursors: new Set(this.committedCursors),
            generationHasAcceptedResult: this.generationHasAcceptedResult,
            needsInitialRemoteSearch: this.needsInitialRemoteSearch,
            retryAvailable: this.retryAvailable,
            retryPosition: this.retryPosition,
            retryKind: this.retryKind,
            error: this.error,
            resourceLimit: this.resourceLimit,
            sentinelBlocked: this.sentinelBlocked,
        };
    }
    restoreBrowseState() {
        if (this.browseState) {
            const state = this.browseState;
            this.items = state.items;
            this.hasMore = state.hasMore;
            this.status = state.status;
            this.lastCommittedPage = state.lastCommittedPage;
            this.nextEligiblePosition = state.nextEligiblePosition;
            this.committedCursors = new Set(state.committedCursors);
            this.generationHasAcceptedResult = state.generationHasAcceptedResult;
            this.needsInitialRemoteSearch = state.needsInitialRemoteSearch;
            this.retryAvailable = state.retryAvailable;
            this.retryPosition = state.retryPosition;
            this.retryKind = state.retryKind;
            this.error = state.error;
            this.resourceLimit = state.resourceLimit;
            this.sentinelBlocked = state.sentinelBlocked;
            this.browseState = null;
            return;
        }
        this.items = asFrozenItems([]);
        this.hasMore = false;
        this.status = 'idle';
        this.lastCommittedPage = undefined;
        this.nextEligiblePosition = this.browseInitialPosition();
        this.committedCursors.clear();
        this.generationHasAcceptedResult = false;
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        this.error = null;
        this.resourceLimit = null;
        this.sentinelBlocked = false;
    }
    resetQueryMetadata() {
        this.error = null;
        this.status = 'idle';
        this.generationHasAcceptedResult = false;
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        this.committedCursors.clear();
        this.resourceLimit = null;
        this.sentinelBlocked = false;
    }
    initialPosition() {
        if (this.config.paginationMode === 'cursor') {
            return Object.freeze({ mode: 'cursor', ordinal: 1 });
        }
        const page = this.isRemoteMode() && this.isSearchEligible(this.query)
            ? this.config.firstPage
            : this.items.length > 0 ? this.config.initialPage + 1 : this.config.initialPage;
        return Object.freeze({ mode: 'page', page });
    }
    browseInitialPosition() {
        if (this.config.paginationMode === 'cursor') {
            return Object.freeze({ mode: 'cursor', ordinal: 1 });
        }
        return Object.freeze({
            mode: 'page',
            page: this.items.length > 0 ? this.config.initialPage + 1 : this.config.initialPage,
        });
    }
    resetPaginationForRemoteQuery(clearItems) {
        this.hasMore = false;
        this.lastCommittedPage = undefined;
        this.nextEligiblePosition = this.initialPosition();
        this.committedCursors.clear();
        this.retryAvailable = false;
        this.retryPosition = undefined;
        this.retryKind = undefined;
        this.resourceLimit = null;
        this.sentinelBlocked = false;
        this.error = null;
        if (clearItems)
            this.items = asFrozenItems([]);
    }
    /** Re-evaluate the local cursor cap without resetting accepted history. */
    refreshCursorDepthLimit() {
        if (this.config.protocol !== 'acknowledged' || this.config.paginationMode !== 'cursor')
            return;
        const position = this.retryAvailable && this.retryPosition
            ? this.retryPosition
            : this.nextEligiblePosition;
        const overLimit = (this.hasMore || this.retryAvailable) &&
            position.mode === 'cursor' && position.ordinal > this.config.maxCursorPages;
        if (overLimit) {
            this.resourceLimit = Object.freeze({
                reason: 'cursor-depth',
                maxCursorPages: this.config.maxCursorPages,
            });
            if (!this.active)
                this.status = 'resource-limited';
            this.sentinelBlocked = true;
            return;
        }
        if (this.resourceLimit?.reason === 'cursor-depth') {
            this.resourceLimit = null;
            if (!this.active && this.status === 'resource-limited')
                this.status = 'idle';
        }
    }
    createSearchRequest(position = this.nextEligiblePosition) {
        if (!this.connected
            || !this.isRemoteMode()
            || this.config.protocol !== 'acknowledged'
            || !this.isSearchEligible(this.query))
            return null;
        const request = this.createRequest({ kind: 'search', mode: this.config.searchMode }, position);
        if (request) {
            this.needsInitialRemoteSearch = false;
            this.status = 'requested';
        }
        return request;
    }
    createLoadMoreRequest(position) {
        if (!this.connected || this.config.protocol !== 'acknowledged')
            return null;
        const request = this.createRequest({ kind: 'loadMore' }, position);
        if (request)
            this.status = 'requested';
        return request;
    }
    createRequest(kind, position) {
        const fetchLimit = this.config.fetchLimit;
        if (fetchLimit === undefined || this.active)
            return null;
        this.requestSequence += 1;
        const check = requestIdCheck(this.requestIdSecret, this.instanceId, this.queryGeneration, this.requestSequence);
        const requestQuery = kind.kind === 'loadMore'
            && this.isRemoteMode()
            && !this.isSearchEligible(this.query)
            ? ''
            : this.query;
        const requestId = `data-${this.instanceId}-generation-${this.queryGeneration}-request-${this.requestSequence}-${check}`;
        const base = Object.freeze({
            requestId,
            queryGeneration: this.queryGeneration,
            query: requestQuery,
            normalizedQuery: requestQuery.trim(),
            fetchLimit,
            position: frozenPosition(position),
        });
        const request = kind.kind === 'search'
            ? Object.freeze({ ...base, kind: 'search', mode: kind.mode })
            : Object.freeze({ ...base, kind: 'loadMore' });
        this.active = { request, phase: 'requested' };
        this.status = 'requested';
        this.error = null;
        return request;
    }
    invalidateActive(reason) {
        if (!this.active)
            return null;
        const { request } = this.active;
        this.active = null;
        this.status = 'cancelled';
        const notification = Object.freeze({
            requestId: request.requestId,
            queryGeneration: request.queryGeneration,
            reason,
        });
        return Object.freeze({ type: 'cancel', notification });
    }
    classifyInactiveRequest(requestId, completionGeneration) {
        const parsed = parseRequestId(requestId);
        if (!parsed ||
            parsed.instanceId !== this.instanceId ||
            parsed.check !== requestIdCheck(this.requestIdSecret, parsed.instanceId, parsed.queryGeneration, parsed.sequence) ||
            parsed.sequence > this.requestSequence)
            return 'unknown-request';
        if (parsed.queryGeneration !== completionGeneration)
            return 'invalid';
        return parsed.queryGeneration < this.queryGeneration ? 'stale' : 'unknown-request';
    }
    hasValidCompletionEnvelope(completion) {
        return (typeof completion.requestId === 'string' &&
            completion.requestId.length > 0 &&
            isNonNegativeSafeInteger(completion.queryGeneration) &&
            typeof completion.status === 'string' &&
            ['succeeded', 'empty', 'exhausted', 'failed', 'cancelled'].includes(completion.status));
    }
    validateCompletionPayload(completion, request) {
        const common = ['requestId', 'queryGeneration', 'status'];
        switch (completion.status) {
            case 'succeeded': {
                const allowed = [...common, 'items', 'hasMore'];
                if (request.position.mode === 'cursor')
                    allowed.push('nextCursor');
                if (!exactKeys(completion, allowed) || !Array.isArray(completion.items) || completion.hasMore !== true) {
                    return { valid: false };
                }
                if (request.position.mode === 'cursor') {
                    if (request.position.ordinal >= Number.MAX_SAFE_INTEGER || !isCursor(completion.nextCursor)) {
                        return { valid: false };
                    }
                    if (cursorTokenByteLength(completion.nextCursor) > this.config.maxCursorTokenBytes) {
                        return { valid: false, resourceLimit: 'cursor-token-size' };
                    }
                    if (this.hasCommittedCursor(completion.nextCursor))
                        return { valid: false };
                }
                else if ('nextCursor' in completion) {
                    return { valid: false };
                }
                else if (request.position.page >= Number.MAX_SAFE_INTEGER) {
                    return { valid: false };
                }
                return { valid: true };
            }
            case 'empty': {
                const allowed = [...common, 'hasMore', 'advance'];
                if (request.position.mode === 'cursor' && completion.advance === 'next')
                    allowed.push('nextCursor');
                if (!exactKeys(completion, allowed) || completion.hasMore !== true)
                    return { valid: false };
                if (completion.advance !== 'next' && completion.advance !== 'retry')
                    return { valid: false };
                if (request.position.mode === 'cursor') {
                    if (completion.advance === 'next') {
                        if (request.position.ordinal >= Number.MAX_SAFE_INTEGER || !isCursor(completion.nextCursor)) {
                            return { valid: false };
                        }
                        if (cursorTokenByteLength(completion.nextCursor) > this.config.maxCursorTokenBytes) {
                            return { valid: false, resourceLimit: 'cursor-token-size' };
                        }
                        if (this.hasCommittedCursor(completion.nextCursor))
                            return { valid: false };
                    }
                    else if ('nextCursor' in completion) {
                        return { valid: false };
                    }
                }
                else if ('nextCursor' in completion) {
                    return { valid: false };
                }
                else if (completion.advance === 'next' && request.position.page >= Number.MAX_SAFE_INTEGER) {
                    return { valid: false };
                }
                return { valid: true };
            }
            case 'exhausted': {
                if (!exactKeys(completion, [...common, 'items', 'hasMore']) ||
                    !Array.isArray(completion.items) ||
                    completion.hasMore !== false) {
                    return { valid: false };
                }
                return { valid: true };
            }
            case 'failed': {
                if (!exactKeys(completion, [...common, 'error']) || !isRecord(completion.error))
                    return { valid: false };
                const error = completion.error;
                if (!exactKeys(error, ['message', 'code', 'retryable']) ||
                    typeof error.message !== 'string' ||
                    error.message.trim().length === 0 ||
                    (error.code !== undefined && typeof error.code !== 'string') ||
                    (error.retryable !== undefined && typeof error.retryable !== 'boolean')) {
                    return { valid: false };
                }
                return { valid: true };
            }
            case 'cancelled': {
                const hasReason = 'reason' in completion;
                return (exactKeys(completion, hasReason ? [...common, 'reason'] : common) &&
                    (!hasReason || completion.reason === undefined || completion.reason === 'host-cancelled'))
                    ? { valid: true }
                    : { valid: false };
            }
            default:
                return { valid: false };
        }
    }
    hasCommittedCursor(cursor) {
        return this.committedCursors.has(cursor) || (this.nextEligiblePosition.mode === 'cursor' && this.nextEligiblePosition.cursor === cursor);
    }
    advanceFrom(request, completion) {
        if (request.position.mode === 'page') {
            const page = request.position.page;
            return {
                position: Object.freeze({ mode: 'page', page: page + 1 }),
                lastCommittedPage: page,
            };
        }
        const nextCursor = completion.nextCursor;
        return {
            position: Object.freeze({
                mode: 'cursor',
                cursor: nextCursor,
                ordinal: request.position.ordinal + 1,
            }),
            lastCommittedPage: this.lastCommittedPage,
            cursorToCommit: nextCursor,
        };
    }
}

/**
 * Owns the acknowledged snapshot-projection + recovery lifecycle.
 */
class AcknowledgedSnapshotProjector {
    constructor(deps) {
        this.deps = deps;
        this.pending = false;
        this.settling = false;
        this.running = false;
        this.task = null;
        this.scrollTop = 0;
        this.request = null;
        this.attempt = 0;
        this.commitsPosition = false;
        this.diagnostic = null;
        this.failureStageForTest = null;
    }
    // ---- read-only accessors (surfaced through the controller) ----
    get projectionPending() { return this.pending; }
    get projectionSettling() { return this.settling; }
    get inFlight() { return this.pending || this.settling; }
    /** The active projection task, if any (callers may await it). */
    waitForProjectionTask() { return this.task; }
    /** Record the scroll position to restore after the next projection. */
    setScrollTop(value) { this.scrollTop = value; }
    /** Reset attempt identity when a fresh completion is accepted. */
    beginAttempt(request, commitPosition) {
        this.request = request;
        this.attempt = 0;
        this.commitsPosition = commitPosition;
    }
    // ---- retry ----
    /**
     * Retry the last failed projection against the coordinator's latest accepted
     * snapshot. The controller owns the coordinator; it is asked for the current
     * snapshot through `latestSnapshot`.
     */
    retry(currentSnapshot) {
        if (!this.pending || !currentSnapshot)
            return Promise.resolve();
        return this.project(currentSnapshot, this.request, this.commitsPosition);
    }
    // ---- reconcile ----
    reconcile(snapshot) {
        if (!this.deps.snapshotDiffersFromLoadedItems(snapshot))
            return;
        const activeTask = this.task;
        if (this.running && activeTask) {
            // Deferred config is reconciled from inside the current projection's
            // settlement callback. Wait until that task releases its running guard,
            // then project the coordinator's latest accepted snapshot.
            void activeTask.then(() => {
                if (!this.deps.isConnected())
                    return;
                const latestSnapshot = this.deps.latestSnapshot(snapshot);
                if (this.deps.snapshotDiffersFromLoadedItems(latestSnapshot)) {
                    void this.project(latestSnapshot, null, false);
                }
                else {
                    // No further projection is needed; let the controller finish intents.
                    this.settleWithoutProjection();
                }
            });
            return;
        }
        void this.project(snapshot, null, false);
    }
    // ---- project ----
    project(snapshot, request, commitPosition) {
        if (this.running) {
            return this.task ?? Promise.resolve();
        }
        this.request = request ?? this.request;
        this.attempt += 1;
        this.pending = true;
        const items = Array.from(snapshot.items);
        let stagedRegistry;
        let groupedItems;
        try {
            stagedRegistry = createItemRegistry(items, this.deps.itemAdapter(), {
                duplicateKeyPolicy: this.deps.getDuplicateKeyPolicy(),
            });
            groupedItems = this.deps.groupItemsByProperty(items);
            if (this.failureStageForTest === 'before-publish') {
                this.failureStageForTest = null;
                throw new Error('Injected acknowledged projection failure before publication');
            }
        }
        catch (error) {
            this.deps.syncListboxAccessibility();
            this.recordFailure(snapshot, request, error);
            return Promise.resolve();
        }
        this.running = true;
        const task = this.apply(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
        const trackedTask = task.finally(() => {
            if (this.task === trackedTask) {
                this.running = false;
                this.task = null;
            }
        });
        this.task = trackedTask;
        return trackedTask;
    }
    // ---- apply ----
    async apply(snapshot, request, commitPosition, items, stagedRegistry, groupedItems) {
        let published = false;
        try {
            this.deps.rebuildItemRegistry(items, stagedRegistry);
            this.deps.state().groupedItems = groupedItems;
            if (commitPosition && request) {
                this.deps.state().currentPage = snapshot.lastCommittedPage
                    ?? (request.position.mode === 'page' ? request.position.page : request.position.ordinal);
            }
            this.deps.state().isSearching = false;
            this.deps.state().isBusy = true;
            this.deps.state().lastScrollPosition = this.scrollTop;
            this.deps.state().preserveScrollPosition = request?.kind === 'loadMore';
            published = true;
            if (this.failureStageForTest === 'after-publish') {
                this.failureStageForTest = null;
                throw new Error('Injected acknowledged projection failure after publication');
            }
            const dl = this.deps.dataLoadingConfig();
            if (!this.deps.state().searchQuery
                && !this.deps.hasPendingSearchIntent()
                && !this.deps.isActivelyEditingSearchInput()
                && !(dl.protocol === 'acknowledged'
                    && (dl.searchMode === 'remote' || dl.searchMode === 'hybrid')
                    && dl.minSearchCharacters > 0)) {
                this.deps.updateInputDisplay();
            }
            this.deps.syncListboxAccessibility();
            this.deps.renderOptions();
            const renderCycleId = this.deps.currentRenderCycle();
            const completed = await this.deps.waitForRenderCycle(renderCycleId);
            if (!completed)
                throw new Error('Acknowledged snapshot render was superseded before completion');
            this.deps.state().isBusy = snapshot.busy;
            if (!snapshot.busy) {
                this.deps.syncBusyPresentation();
                const shouldReconcileEmptyState = snapshot.status === 'exhausted'
                    && this.deps.renderPlanFilteredKeys().length === 0;
                if (shouldReconcileEmptyState) {
                    // The first projection rendered while logically busy, so the empty
                    // state was intentionally suppressed. Reconcile only this terminal
                    // empty case after settlement; keep any minimum-duration busy
                    // presentation and its timer intact.
                    this.deps.renderOptions();
                    const emptyStateRenderCycleId = this.deps.currentRenderCycle();
                    const emptyStateRenderCompleted = await this.deps.waitForRenderCycle(emptyStateRenderCycleId);
                    if (!emptyStateRenderCompleted) {
                        throw new Error('Acknowledged empty-state render was superseded before completion');
                    }
                }
                else {
                    if (!this.deps.busyPresentationVisible()) {
                        this.deps.removeBusyBucket();
                    }
                    if (this.deps.shouldRenderLoadMoreTrigger())
                        this.deps.addLoadMoreTrigger();
                }
            }
            this.deps.setScrollTop(this.scrollTop);
            this.deps.syncListboxAccessibility();
            this.deps.syncRenderedOptionAccessibility();
            this.deps.syncLegacyActiveAria();
            this.deps.state().preserveScrollPosition = false;
            this.pending = false;
            this.diagnostic = null;
            this.settling = true;
            try {
                this.dispatchProjectionNotification({
                    requestId: this.request?.requestId ?? request?.requestId ?? 'unknown',
                    queryGeneration: this.request?.queryGeneration ?? snapshot.queryGeneration,
                    attempt: this.attempt,
                    status: 'complete',
                });
            }
            finally {
                this.settling = false;
            }
            if (this.deps.consumeClearAfterProjection()) {
                this.request = null;
            }
            else {
                this.request = null;
            }
            this.deps.onProjectionSettled();
        }
        catch (error) {
            if (published) {
                if (this.deps.isConnected())
                    this.deps.state().isBusy = true;
                this.deps.state().isSearching = false;
                this.deps.syncListboxAccessibility();
            }
            this.pending = true;
            this.recordFailure(snapshot, request, error);
        }
    }
    // ---- recordFailure ----
    recordFailure(snapshot, request, error) {
        const message = error instanceof Error ? error.message : String(error);
        const diagnostic = {
            requestId: this.request?.requestId ?? request?.requestId ?? 'unknown',
            queryGeneration: this.request?.queryGeneration ?? snapshot.queryGeneration,
            message,
        };
        this.diagnostic = diagnostic;
        this.deps.emit('diagnostic', {
            timestamp: Date.now(),
            source: 'event',
            name: 'acknowledgedProjectionFailed',
            detail: diagnostic,
        });
        if (diagnostic.requestId !== 'unknown') {
            this.dispatchProjectionNotification({
                requestId: diagnostic.requestId,
                queryGeneration: diagnostic.queryGeneration,
                attempt: this.attempt,
                status: 'failed',
                error: { message },
            });
        }
    }
    // ---- dispatchProjectionNotification ----
    dispatchProjectionNotification(detail) {
        this.deps.dispatchAcknowledgedEvent('dataProjection', detail);
        try {
            this.deps.dataProjectionCallback()?.(detail);
        }
        catch (error) {
            this.deps.handleError(error);
        }
    }
    // ---- test seams ----
    failNextProjection(stage = 'before-publish') {
        this.failureStageForTest = stage;
    }
    /** Release attempt identity (supersession invalidation). Not called on plain
     *  disconnect: a failed projection's attempt identity must survive a reconnect
     *  so the recovery path can re-project it under the same request identity. */
    invalidate() {
        this.request = null;
    }
    settleWithoutProjection() {
        this.settling = true;
        try {
            this.deps.onProjectionSettled();
        }
        finally {
            this.settling = false;
        }
    }
}

/**
 * W1-R6A — Acknowledged Request Orchestration Controller.
 *
 * Owns the deferred-effects orchestration that surrounds the acknowledged
 * data-loading protocol: readiness/start lifecycle, latest-wins search intent
 * coalescing, deferred config reconciliation, and the { project / retry / settle }
 * projection lifecycle. The `DataRequestCoordinator` remains the single authority
 * for request identity, query generations, pagination position, cancellation and
 * config acceptance; this controller only sequences its actions.
 *
 * The component (`EnhancedSelect`) is the sole owner of DOM / engine / render
 * effects and injects them through `AcknowledgedRequestDeps`. Coordination decides
 * *when/why*; the component decides *how to render and emit*.
 *
 * Acknowledged stays opt-in (legacy remains default). No public API, config type,
 * DTO, dependency, or protocol change is introduced here.
 */
class AcknowledgedRequestController {
    constructor(deps) {
        this.deps = deps;
        this.coordinator = null;
        this.searchMode = null;
        this.ready = false;
        this.deferredStart = false;
        this.startTask = null;
        this.clearCoordinatorAfterProjection = false;
        this.configUpdatePending = false;
        this.deferredModeChange = false;
        this.pendingSearchQuery = null;
        /** Deferred local-page clear request (Issue #191) awaiting projection settlement. */
        this.pendingLocalClear = false;
        this.lastRequest = null;
        /** Highest presentation-refresh revision applied (or in flight) on this instance. */
        this.lastAppliedRevision = Number.NEGATIVE_INFINITY;
        /** Highest revision ever *requested*; ensures duplicate/older requests are stale. */
        this.lastRequestedRevision = Number.NEGATIVE_INFINITY;
        /** At most one retained latest pending refresh (bounded coordination). */
        this.pendingRefresh = null;
        /** Per-revision result resolvers for queued (and the retained) refresh. */
        this.pendingRefreshResolvers = new Map();
        /** True while the drain loop is applying a retained pending revision. */
        this.refreshSettling = false;
        this.projector = new AcknowledgedSnapshotProjector(this.createProjectorDeps());
    }
    createProjectorDeps() {
        return {
            state: () => this.deps.state(),
            dataLoadingConfig: () => this.deps.dataLoadingConfig(),
            itemAdapter: () => this.deps.itemAdapter(),
            getDuplicateKeyPolicy: () => this.deps.getDuplicateKeyPolicy(),
            isConnected: () => this.deps.isConnected(),
            isActivelyEditingSearchInput: () => this.deps.isActivelyEditingSearchInput(),
            currentRenderCycle: () => this.deps.currentRenderCycle(),
            renderPlanFilteredKeys: () => this.deps.renderPlanFilteredKeys(),
            busyPresentationVisible: () => this.deps.busyPresentationVisible(),
            dataProjectionCallback: () => this.deps.dataProjectionCallback(),
            setInputValue: (value) => this.deps.setInputValue(value),
            setScrollTop: (value) => this.deps.setScrollTop(value),
            rebuildItemRegistry: (items, stagedRegistry) => this.deps.rebuildItemRegistry(items, stagedRegistry),
            groupItemsByProperty: (items) => this.deps.groupItemsByProperty(items),
            renderOptions: () => this.deps.renderOptions(),
            waitForRenderCycle: (cycleId) => this.deps.waitForRenderCycle(cycleId),
            updateInputDisplay: () => this.deps.updateInputDisplay(),
            syncListboxAccessibility: () => this.deps.syncListboxAccessibility(),
            syncRenderedOptionAccessibility: () => this.deps.syncRenderedOptionAccessibility(),
            syncLegacyActiveAria: () => this.deps.syncLegacyActiveAria(),
            syncBusyPresentation: () => this.deps.syncBusyPresentation(),
            removeBusyBucket: () => this.deps.removeBusyBucket(),
            shouldRenderLoadMoreTrigger: () => this.deps.shouldRenderLoadMoreTrigger(),
            addLoadMoreTrigger: () => this.deps.addLoadMoreTrigger(),
            emit: (name, detail) => this.deps.emit(name, detail),
            dispatchAcknowledgedEvent: (name, detail) => this.dispatchAcknowledgedEvent(name, detail),
            handleError: (error) => this.deps.handleError(error),
            latestSnapshot: (fallback) => this.coordinator?.getSnapshot() ?? fallback,
            snapshotDiffersFromLoadedItems: (snapshot) => this.acknowledgedSnapshotDiffersFromLoadedItems(snapshot),
            hasPendingSearchIntent: () => this.pendingSearchQuery !== null,
            consumeClearAfterProjection: () => {
                const clear = this.clearCoordinatorAfterProjection;
                if (clear) {
                    this.coordinator = null;
                    this.searchMode = null;
                    this.clearCoordinatorAfterProjection = false;
                }
                return clear;
            },
            onProjectionSettled: () => this.finishAcknowledgedProjectionSettlement(),
        };
    }
    // ---- read-only accessors (component render pipeline + tests) ----
    get dataRequestCoordinator() { return this.coordinator; }
    get acknowledgedSearchMode() { return this.searchMode; }
    get acknowledgedReady() { return this.ready; }
    get acknowledgedProjectionPending() { return this.projector.projectionPending; }
    get acknowledgedStartTask() { return this.startTask; }
    get acknowledgedPendingSearchQuery() { return this.pendingSearchQuery; }
    set acknowledgedPendingSearchQuery(value) { this.pendingSearchQuery = value; }
    get projectionPending() { return this.projector.projectionPending; }
    get projectionSettling() { return this.projector.projectionSettling; }
    // ---- ensureCoordinator ----
    ensureCoordinator() {
        if (!this.coordinator) {
            try {
                this.coordinator = new DataRequestCoordinator({
                    config: this.deps.createCoordinatorConfig(),
                    initialQuery: this.deps.state().searchQuery,
                    initialItems: this.deps.state().loadedItems,
                    hasMore: this.deps.config().infiniteScroll.enabled || this.deps.config().loadMore.enabled,
                });
            }
            catch (error) {
                const detail = {
                    issues: [{
                            path: 'dataLoading',
                            code: 'invalid-value',
                            message: `Acknowledged data loading could not start: ${error instanceof Error ? error.message : String(error)}`,
                        }],
                };
                this.deps.emit('dataLoadingConfigError', detail);
                try {
                    this.deps.dataLoadingConfigErrorCallback()?.(detail);
                }
                catch (callbackError) {
                    this.deps.handleError(callbackError);
                }
                return null;
            }
        }
        this.searchMode = this.deps.dataLoadingConfig().searchMode;
        return this.coordinator;
    }
    // ---- runStartTask ----
    async runStartTask() {
        const coordinator = this.coordinator;
        const projectionRecoveryOnly = Boolean(coordinator && this.projectionPending);
        if (!coordinator
            || (this.deps.dataLoadingConfig().protocol !== 'acknowledged' && !projectionRecoveryOnly)
            || !this.deps.isConnected())
            return;
        if (this.ready)
            return;
        if (this.projectionPending) {
            const interruptedProjection = this.projector.waitForProjectionTask();
            if (interruptedProjection)
                await interruptedProjection;
            if (!this.deps.isConnected())
                return;
            if (this.projectionPending) {
                await this.retryAcknowledgedProjection();
            }
            if (!this.deps.isConnected() || this.projectionPending)
                return;
        }
        if (this.deps.dataLoadingConfig().protocol !== 'acknowledged'
            || !this.coordinator)
            return;
        if (this.pendingSearchQuery !== null) {
            this.deps.state().searchQuery = this.pendingSearchQuery;
            this.deps.setInputValue(this.pendingSearchQuery);
            this.pendingSearchQuery = null;
        }
        const configUpdate = coordinator.updateConfig(this.deps.createCoordinatorConfig());
        if (configUpdate.status !== 'accepted') {
            this.ready = false;
            return;
        }
        this.configUpdatePending = false;
        this.deferredModeChange = false;
        this.clearCoordinatorAfterProjection = false;
        this.ready = true;
        this.deps.initializeObservers();
        const configActions = configUpdate.actions;
        this.dispatchAcknowledgedActions(configActions);
        const connectionActions = coordinator.connect(this.deps.state().searchQuery);
        this.dispatchAcknowledgedActions(connectionActions);
        if (configActions.length === 0 && connectionActions.length === 0)
            this.deps.renderOptions();
        const readyRenderCycleId = this.deps.currentRenderCycle();
        const readyRenderCompleted = await this.deps.waitForRenderCycle(readyRenderCycleId);
        if (!readyRenderCompleted) {
            this.ready = false;
            throw new Error('Acknowledged readiness render was superseded before completion');
        }
    }
    // ---- dispatchAcknowledgedActions ----
    dispatchAcknowledgedActions(actions) {
        for (const action of actions) {
            if (action.type === 'cancel') {
                this.deps.cancelBusyPresentation();
                const snapshot = this.coordinator?.getSnapshot();
                if (snapshot) {
                    this.deps.state().isBusy = snapshot.busy || this.projectionPending;
                    this.deps.state().isSearching = snapshot.activeRequest?.kind === 'search';
                    this.deps.syncListboxAccessibility();
                }
                this.dispatchAcknowledgedEvent('dataRequestCancel', action.notification);
                try {
                    this.deps.dataRequestCancelCallback()?.(action.notification);
                }
                catch (error) {
                    this.deps.handleError(error);
                }
                continue;
            }
            const request = action.request;
            const coordinator = this.coordinator;
            if (!coordinator || !this.ready)
                continue;
            if (request.kind === 'loadMore') {
                this.deps.state().lastScrollPosition = this.deps.getScrollTop();
                this.projector.setScrollTop(this.deps.state().lastScrollPosition);
                this.deps.state().preserveScrollPosition = true;
                this.deps.state().isSearching = false;
            }
            else {
                this.projector.setScrollTop(0);
                this.deps.state().preserveScrollPosition = false;
                this.deps.state().isSearching = true;
            }
            this.deps.beginBusyPresentation();
            this.deps.state().isBusy = true;
            this.lastRequest = request;
            this.deps.syncListboxAccessibility();
            this.deps.renderOptions();
            if (request.kind === 'loadMore') {
                this.deps.setScrollTop(this.deps.state().lastScrollPosition);
            }
            if (!coordinator.markNotificationsDispatched(request.requestId))
                continue;
            if (request.kind === 'search') {
                const detail = { query: request.query, results: [], count: 0, request };
                this.dispatchAcknowledgedEvent('search', detail);
                try {
                    const callback = this.deps.config().callbacks.onSearch;
                    callback?.(request.query, request);
                }
                catch (error) {
                    this.deps.handleError(error);
                }
            }
            else {
                const page = request.position.mode === 'page'
                    ? request.position.page
                    : request.position.ordinal;
                const detail = { page, items: [], request };
                this.dispatchAcknowledgedEvent('loadMore', detail);
                try {
                    const callback = this.deps.config().callbacks.onLoadMore;
                    callback?.(page, request);
                }
                catch (error) {
                    this.deps.handleError(error);
                }
            }
        }
    }
    // ---- dispatchAcknowledgedEvent ----
    dispatchAcknowledgedEvent(name, detail) {
        this.deps.dispatchEvent(name, detail);
        this.deps.track('event', name, detail);
    }
    // ---- retryAcknowledgedProjection ----
    retryAcknowledgedProjection() {
        const snapshot = this.coordinator?.getSnapshot() ?? null;
        return this.projector.retry(snapshot);
    }
    // ---- refreshItemPresentation (SM-144) ----
    /**
     * Apply a locale/presentation remap to every accepted record through the
     * consumer's resolver, then project the refreshed snapshot through the
     * existing acknowledged projection lifecycle and await settlement.
     *
     * Returns a truthful asynchronous result: `applied` only once this revision's
     * projection has settled; `stale` when a newer revision (or a disconnect)
     * superseded it; `invalid` on resolver error before any mutation; `failed`
     * when a resolved projection fails after authoritative commit.
     */
    async refreshItemPresentation(resolve, options) {
        const coordinator = this.coordinator;
        if (!coordinator || !this.ready) {
            return { status: 'unsupported', reason: 'acknowledged data loading is not active' };
        }
        // Supported scope for 1.24.0: acknowledged local-page pagination only.
        // Remote/hybrid search and cursor pagination refresh/remap are not
        // supported in this increment; reject BEFORE any mutation so an
        // unsupported caller gets a precise result and the dataset is untouched.
        const dl = this.deps.dataLoadingConfig();
        if (dl.searchMode !== 'local' || dl.paginationMode !== 'page') {
            return {
                status: 'unsupported',
                reason: 'refreshItemPresentation supports acknowledged local-page pagination only',
            };
        }
        const revision = options?.revision;
        if (typeof revision !== 'number' || !Number.isFinite(revision)) {
            return { status: 'invalid', errors: ['revision must be a finite number'] };
        }
        // Only a revision strictly above the highest *requested* revision may
        // proceed. Equalling the highest requested (duplicate) or being lower than
        // it is genuinely stale: a newer intent already exists.
        if (revision <= this.lastRequestedRevision) {
            return { status: 'stale' };
        }
        this.lastRequestedRevision = revision;
        // Bounded latest-revision coordination. If a projection for a prior
        // revision is still settling, do NOT discard this newest valid revision.
        // Retain exactly the latest pending request (older pending ones are
        // superseded) and let the settle loop apply it as soon as the in-flight
        // projection releases. A newer request never has to be re-issued by the
        // caller, and a genuinely newer revision always eventually settles.
        if (this.projector.inFlight || this.refreshSettling) {
            this.pendingRefresh = { resolve, options: { revision } };
            return new Promise((resolveResult) => {
                this.pendingRefreshResolvers.set(revision, resolveResult);
                // Drop resolvers for superseded pending revisions as stale.
                for (const [pendingRevision, resolverFn] of this.pendingRefreshResolvers) {
                    if (pendingRevision < revision) {
                        this.pendingRefreshResolvers.delete(pendingRevision);
                        resolverFn({ status: 'stale' });
                    }
                }
            });
        }
        return this.applyRefreshRevision(resolve, revision);
    }
    /**
     * Run one refresh revision end-to-end (stage, commit, detached records,
     * project). Only invoked when no projection is in flight, so the staging
     * snapshot it reads cannot be raced by another revision.
     */
    async applyRefreshRevision(resolve, revision) {
        const coordinator = this.coordinator;
        if (!coordinator)
            return { status: 'stale' };
        const adapter = this.deps.itemAdapter();
        // Canonical identity of a record. Uses the same key derivation as the
        // registry so staging is validated against the identities that will be
        // committed. `getKey` is positional, so we need the record's index in its
        // own snapshot; we look it up by identity from the snapshot we are staging.
        const identityOf = (item) => {
            const key = adapter.getKey(item, -1);
            if (key === undefined || key === null || key === '') {
                throw new Error('item has no derivable canonical identity');
            }
            return key;
        };
        // Per-item resolver outcomes keyed by canonical identity so the remap
        // callback (which the coordinator invokes per record) does not re-run the
        // resolver — preventing reentrancy from committing stale staged data.
        const resolutions = new Map();
        const stagedErrors = [];
        const resolveIdentity = (item, index) => {
            const key = adapter.getKey(item, index);
            if (resolutions.has(key))
                return;
            const record = {
                key,
                value: adapter.getValue(item, index),
                item,
                label: adapter.getLabel(item, index),
                disabled: adapter.isDisabled?.(item, index) === true,
                groupKey: adapter.getGroupKey?.(item, index) ?? null,
            };
            let outcome;
            try {
                outcome = resolve(record);
            }
            catch (error) {
                stagedErrors.push(`resolver threw for key ${String(key)}: ${error instanceof Error ? error.message : String(error)}`);
                return;
            }
            if (outcome && typeof outcome === 'object') {
                if ('error' in outcome && typeof outcome.error === 'string') {
                    stagedErrors.push(outcome.error || `resolver reported an error for key ${String(key)}`);
                    return;
                }
                if ('item' in outcome) {
                    resolutions.set(key, { item: outcome.item });
                    return;
                }
                if ('unchanged' in outcome && outcome.unchanged === true) {
                    resolutions.set(key, { unchanged: true });
                    return;
                }
            }
            stagedErrors.push(`resolver returned an unrecognized result for key ${String(key)}`);
        };
        // Stage the resolvers against the CURRENT accepted items (their own
        // identities) before any authoritative mutation.
        const before = coordinator.getSnapshot();
        before.items.forEach((item, index) => resolveIdentity(item, index));
        if (stagedErrors.length > 0) {
            return { status: 'invalid', errors: Object.freeze(stagedErrors) };
        }
        // Stage the (possibly transformed) replacement for a record: run the
        // resolver result against the record's canonical identity and validate that
        // the replacement preserves identity, value-membership, order and disabled
        // semantics. Both the accepted items AND the retained browse snapshot are
        // re-mapped through this same function against their OWN identities, so no
        // snapshot's staged records can leak into another on equal-length grounds.
        const stageReplacement = (item, index) => {
            const key = adapter.getKey(item, index);
            const outcome = resolutions.get(key);
            if (!outcome || 'unchanged' in outcome)
                return undefined;
            // Validate the replacement record before returning it to the coordinator.
            const replacement = outcome.item;
            const replacementIndex = index;
            const nextKey = adapter.getKey(replacement, replacementIndex);
            if (nextKey !== key) {
                throw new Error(`replacement changed identity for key ${String(key)}`);
            }
            const nextValue = adapter.getValue(replacement, replacementIndex);
            const currentValue = adapter.getValue(item, index);
            if (!Object.is(nextValue, currentValue)) {
                throw new Error(`replacement changed value membership for key ${String(key)}`);
            }
            const currentDisabled = adapter.isDisabled?.(item, index) === true;
            const nextDisabled = adapter.isDisabled?.(replacement, replacementIndex) === true;
            if (nextDisabled !== currentDisabled) {
                throw new Error(`replacement changed disabled-selection semantics for key ${String(key)}`);
            }
            // Group membership must not change (a relabel may not move or merge groups).
            const currentGroup = adapter.getGroupKey?.(item, index) ?? null;
            const nextGroup = adapter.getGroupKey?.(replacement, replacementIndex) ?? null;
            if (currentGroup !== nextGroup) {
                throw new Error(`replacement changed group membership for key ${String(key)}`);
            }
            return replacement;
        };
        // ---- Detached selected-record validation BEFORE commitment ----
        // Genuinely detached selected records are selected identities absent from
        // the current accepted dataset. Their replacements are resolved and
        // validated HERE, before any authoritative mutation, so:
        //   - a resolver error on a detached record rejects the refresh as
        //     `invalid` with NO mutation (never a misleading `applied`), and
        //   - the already-validated replacements can be applied after the commit
        //     without re-running the resolver (no reentrancy divergence).
        const acceptedKeys = new Set(before.items.map((item, index) => adapter.getKey(item, index)));
        const detachedReplacements = new Map();
        let detachedRecords;
        try {
            detachedRecords = this.deps.enumerateDetachedSelectedRecords();
        }
        catch (error) {
            this.deps.handleError(error);
            detachedRecords = [];
        }
        for (const { key, item } of detachedRecords) {
            if (acceptedKeys.has(key))
                continue;
            const record = {
                key,
                value: adapter.getValue(item, -1),
                item,
                label: adapter.getLabel(item, -1),
                disabled: adapter.isDisabled?.(item, -1) === true,
                groupKey: adapter.getGroupKey?.(item, -1) ?? null,
            };
            let outcome;
            try {
                outcome = resolve(record);
            }
            catch (error) {
                stagedErrors.push(`resolver threw for detached key ${String(key)}: ${error instanceof Error ? error.message : String(error)}`);
                continue;
            }
            if (outcome && typeof outcome === 'object') {
                if ('error' in outcome && typeof outcome.error === 'string') {
                    stagedErrors.push(outcome.error || `resolver reported an error for detached key ${String(key)}`);
                    continue;
                }
                if ('unchanged' in outcome && outcome.unchanged === true) {
                    continue;
                }
                if ('item' in outcome) {
                    // Validate identity/value/disabled/group preservation for the
                    // detached record exactly as for accepted records.
                    const nextKey = adapter.getKey(outcome.item, -1);
                    if (nextKey !== key) {
                        stagedErrors.push(`replacement changed identity for detached key ${String(key)}`);
                        continue;
                    }
                    if (!Object.is(adapter.getValue(outcome.item, -1), record.value)) {
                        stagedErrors.push(`replacement changed value membership for detached key ${String(key)}`);
                        continue;
                    }
                    if ((adapter.isDisabled?.(outcome.item, -1) === true) !== record.disabled) {
                        stagedErrors.push(`replacement changed disabled-selection semantics for detached key ${String(key)}`);
                        continue;
                    }
                    if ((adapter.getGroupKey?.(outcome.item, -1) ?? null) !== record.groupKey) {
                        stagedErrors.push(`replacement changed group membership for detached key ${String(key)}`);
                        continue;
                    }
                    detachedReplacements.set(key, outcome.item);
                    continue;
                }
            }
            stagedErrors.push(`resolver returned an unrecognized result for detached key ${String(key)}`);
        }
        // A detached resolver error is a pre-commit failure: no mutation, never
        // reported as applied.
        if (stagedErrors.length > 0) {
            return { status: 'invalid', errors: Object.freeze(stagedErrors) };
        }
        let committed;
        try {
            committed = coordinator.refreshAcceptedItems(stageReplacement, identityOf);
        }
        catch (error) {
            // A staging validation threw (malformed/incompatible replacement). The
            // coordinator rejects on identity drift without throwing, but a bad
            // adapter result can surface here; report as invalid with no mutation.
            return {
                status: 'invalid',
                errors: Object.freeze([error instanceof Error ? error.message : String(error)]),
            };
        }
        if (!committed.committed) {
            // Identity changed, duplicate identities appeared, or a snapshot could not
            // be staged coherently. No authoritative mutation happened.
            return { status: 'invalid', errors: Object.freeze(['presentation refresh could not be staged coherently']) };
        }
        // A successful refresh invalidates any in-flight request issued under the
        // old presentation epoch. Emit the established cancellation envelope so a
        // completion for that prior request (including one carrying old-locale
        // labels) is `stale` rather than overwriting the refreshed set.
        if (committed.actions.length > 0)
            this.dispatchAcknowledgedActions(committed.actions);
        // Record the applied revision only after a successful authoritative commit
        // so a failed/rolled-back attempt never advances the monotonic guard.
        this.lastAppliedRevision = revision;
        // Guard against old asynchronous selected-record lookups: a deferred
        // fetchSelectedItems issued before this refresh must not settle afterwards
        // and restore old-locale records.
        try {
            this.deps.invalidateAsyncSelectionLookups();
        }
        catch (error) {
            this.deps.handleError(error);
        }
        // Apply the pre-validated detached replacements through the single
        // SelectedRecordCache. Resolution + validation already happened BEFORE the
        // commit, so this step only applies known-good items (no resolver re-run)
        // and a failure here cannot produce an `invalid`/misleading result over a
        // committed dataset — it is a presentation best-effort tail.
        try {
            this.deps.refreshDetachedSelectedRecords((key) => detachedReplacements.get(key));
        }
        catch (error) {
            // Detached application is best-effort presentation; a failure here must
            // not roll back the already-committed accepted dataset.
            this.deps.handleError(error);
        }
        return this.settleRefreshProjection(revision);
    }
    async settleRefreshProjection(revision) {
        const result = await this.projectRefreshAndSettle(revision);
        // After this revision settles, drain the single retained latest pending
        // revision (if any). This guarantees the newest valid revision eventually
        // applies even though it arrived while this projection was in flight.
        await this.drainPendingRefresh();
        return result;
    }
    /**
     * Drain the retained latest pending refresh if one exists and no projection
     * or drain is currently active. If a projection task is still in flight
     * (e.g. an ordinary pagination projection that just settled), wait for it to
     * release before draining so the pending refresh never races an in-flight
     * snapshot. Bounded: at most one retained pending refresh is ever drained.
     *
     * This is called from BOTH the refresh path (`settleRefreshProjection`) and
     * the generic acknowledgement of *any* projection settlement
     * (`finishAcknowledgedProjectionSettlement`), so a refresh queued while a
     * pagination projection was in flight is still guaranteed to settle.
     */
    schedulePendingRefreshDrain() {
        if (this.refreshSettling)
            return;
        if (!this.pendingRefresh && this.pendingRefreshResolvers.size === 0)
            return;
        const task = this.projector.waitForProjectionTask();
        if (task) {
            void task.then(() => {
                if (this.refreshSettling)
                    return;
                void this.drainPendingRefresh();
            });
        }
        else {
            void this.drainPendingRefresh();
        }
    }
    async projectRefreshAndSettle(revision) {
        const coordinator = this.coordinator;
        if (!coordinator)
            return { status: 'stale' };
        try {
            await this.projector.project(coordinator.getSnapshot(), null, false);
        }
        catch (error) {
            return {
                status: 'failed',
                phase: 'projection',
                committed: true,
                reason: error instanceof Error ? error.message : String(error),
            };
        }
        // A newer revision replaced ours while settling, or we disconnected.
        if (!this.deps.isConnected())
            return { status: 'stale' };
        if (this.lastAppliedRevision > revision)
            return { status: 'stale' };
        if (this.projector.projectionPending) {
            // Projection failed and remained pending for retry recovery: report the
            // honest failure while leaving the coordinator's committed items intact.
            return { status: 'failed', phase: 'projection', committed: true, reason: 'projection pending recovery' };
        }
        return { status: 'applied', revision };
    }
    /**
     * Apply the single retained latest pending refresh (bounded: at most one is
     * kept). Superseded pending revisions were already resolved `stale` at
     * enqueue time. If the request was invalidated by a disconnect or a newer
     * dataset operation (replacement), its resolver is drained `stale`.
     *
     * Loops until no pending refresh remains so a revision that arrives *while an
     * earlier pending revision is being drained* is still applied (bounded to the
     * single retained latest pending at any instant; it never builds a queue).
     * Every enqueued resolver is guaranteed to settle exactly once.
     */
    async drainPendingRefresh() {
        if (this.refreshSettling)
            return;
        this.refreshSettling = true;
        try {
            while (this.pendingRefresh) {
                const pending = this.pendingRefresh;
                this.pendingRefresh = null;
                const pendingRevision = pending.options.revision;
                const resolveResult = this.pendingRefreshResolvers.get(pendingRevision);
                // Only a revision strictly above the last *applied* revision still
                // applies. A replacement (fresh epoch) or disconnect invalidates it.
                if (!this.deps.isConnected()
                    || !this.coordinator
                    || !this.ready
                    || pendingRevision <= this.lastAppliedRevision) {
                    this.pendingRefreshResolvers.delete(pendingRevision);
                    resolveResult?.({ status: 'stale' });
                    continue;
                }
                let result;
                try {
                    result = await this.applyRefreshRevision(pending.resolve, pendingRevision);
                }
                catch (error) {
                    result = {
                        status: 'failed',
                        phase: 'commit',
                        committed: false,
                        reason: error instanceof Error ? error.message : String(error),
                    };
                }
                this.pendingRefreshResolvers.delete(pendingRevision);
                resolveResult?.(result);
            }
        }
        finally {
            this.refreshSettling = false;
        }
    }
    /**
     * Invalidate every retained/queued refresh as `stale`. Called on disconnect
     * and on any newer dataset operation (replacement) so a queued refresh can
     * never apply on top of a superseding operation.
     */
    invalidatePendingRefresh() {
        this.pendingRefresh = null;
        if (this.pendingRefreshResolvers.size === 0)
            return;
        const resolvers = [...this.pendingRefreshResolvers.values()];
        this.pendingRefreshResolvers.clear();
        for (const resolveResult of resolvers)
            resolveResult({ status: 'stale' });
    }
    // ---- replaceDataSet (SM-144) ----
    /**
     * Atomically replace the accepted dataset for an acknowledged local-page
     * setup, then project it through the existing lifecycle.
     *
     * Selection is intentionally untouched here; the component reconciles
     * selection retention after the new dataset is committed.
     */
    async replaceDataSet(dataset) {
        const coordinator = this.coordinator;
        if (!coordinator || !this.ready) {
            return { status: 'unsupported', reason: 'acknowledged data loading is not active' };
        }
        const dl = this.deps.dataLoadingConfig();
        if (dl.searchMode !== 'local' || dl.paginationMode !== 'page') {
            // Remote/hybrid/cursor replacement is not authorized in this increment.
            return { status: 'unsupported', reason: 'replaceDataSet supports acknowledged local-page pagination only' };
        }
        // Required-field validation before any mutation (A5): `items` must be
        // present. We do not fall back to an empty array — a caller that omitted a
        // required field gets a precise rejection, never a silent empty dataset.
        if (dataset === null || typeof dataset !== 'object' || !('items' in dataset) || !Array.isArray(dataset.items)) {
            return { status: 'invalid', errors: Object.freeze(['items is required and must be an array']) };
        }
        if (this.projector.inFlight || this.refreshSettling) {
            return { status: 'stale' };
        }
        // A replacement is a newer dataset operation: any queued presentation
        // refresh is superseded.
        this.invalidatePendingRefresh();
        const adapter = this.deps.itemAdapter();
        const identify = (item) => {
            const key = adapter.getKey(item, -1);
            if (key === undefined || key === null || key === '') {
                throw new Error('item has no derivable canonical identity');
            }
            return key;
        };
        const result = coordinator.replaceAcceptedDataSet({
            items: dataset.items,
            initialPage: dataset.initialPage,
            hasMore: dataset.hasMore,
        }, identify);
        if (!result.ok) {
            // Invalid or unsupported input performs NO authoritative mutation.
            return { status: 'invalid', errors: result.errors };
        }
        // Emit the established cancellation notification for any request that was
        // in flight across the replacement epoch.
        if (result.actions.length > 0)
            this.dispatchAcknowledgedActions(result.actions);
        try {
            await this.projector.project(coordinator.getSnapshot(), null, false);
        }
        catch (error) {
            return {
                status: 'failed',
                phase: 'projection',
                committed: true,
                reason: error instanceof Error ? error.message : String(error),
            };
        }
        if (!this.deps.isConnected())
            return { status: 'stale' };
        if (this.projector.projectionPending) {
            return { status: 'failed', phase: 'projection', committed: true, reason: 'projection pending recovery' };
        }
        // Verify the coordinator's committed items and the component's projected
        // loaded items agree after replacement — a divergence means the two page
        // projections disagree and the replacement must NOT report applied.
        if (this.acknowledgedSnapshotDiffersFromLoadedItems(coordinator.getSnapshot())) {
            return {
                status: 'failed',
                phase: 'projection',
                committed: true,
                reason: 'component loaded items diverged from the coordinator after replacement',
            };
        }
        return { status: 'applied' };
    }
    // ---- acknowledgedSnapshotDiffersFromLoadedItems ----
    acknowledgedSnapshotDiffersFromLoadedItems(snapshot) {
        const loadedItems = this.deps.state().loadedItems;
        return loadedItems.length !== snapshot.items.length
            || loadedItems.some((item, index) => item !== snapshot.items[index]);
    }
    // ---- reconcileAcknowledgedSnapshot ----
    reconcileAcknowledgedSnapshot(snapshot) {
        this.projector.reconcile(snapshot);
    }
    // ---- projectAcknowledgedSnapshot ----
    projectAcknowledgedSnapshot(snapshot, request, commitPosition) {
        return this.projector.project(snapshot, request, commitPosition);
    }
    // ---- applyAcknowledgedSnapshot ----
    applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems) {
        return this.projector.apply(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
    }
    // ---- recordAcknowledgedProjectionFailure ----
    recordAcknowledgedProjectionFailure(snapshot, request, error) {
        this.projector.recordFailure(snapshot, request, error);
    }
    // ---- dispatchDataProjectionNotification ----
    dispatchDataProjectionNotification(detail) {
        this.projector.dispatchProjectionNotification(detail);
    }
    // ---- dispatchPendingAcknowledgedSearchIntent ----
    dispatchPendingAcknowledgedSearchIntent() {
        const query = this.pendingSearchQuery;
        if (query === null || !this.ready || !this.deps.isConnected())
            return;
        this.pendingSearchQuery = null;
        this.deps.handleSearch(query);
    }
    // ---- finishAcknowledgedProjectionSettlement ----
    finishAcknowledgedProjectionSettlement() {
        const coordinator = this.coordinator;
        const query = this.pendingSearchQuery;
        if (this.deps.dataLoadingConfig().protocol !== 'acknowledged' || !coordinator) {
            this.configUpdatePending = false;
            this.deferredModeChange = false;
            if (this.deps.dataLoadingConfig().protocol === 'legacy' && query !== null && this.deps.isConnected()) {
                this.pendingSearchQuery = null;
                this.deps.handleSearch(query);
            }
            else {
                this.dispatchPendingAcknowledgedSearchIntent();
            }
            return;
        }
        if (!this.deps.isConnected() || !this.ready)
            return;
        // Any projection settlement (including an ordinary pagination projection)
        // is an opportunity to drain a refresh that was queued while that
        // projection was in flight. This is what guarantees a pending refresh
        // settles even when it did not arrive during another *refresh's* projection.
        this.schedulePendingRefreshDrain();
        if (this.configUpdatePending) {
            const requiresSingleLatestQueryRequest = this.deferredModeChange && query !== null;
            if (requiresSingleLatestQueryRequest) {
                // Apply the mode transition while disconnected, set the latest query,
                // then reconnect once. This prevents an intermediate request for the
                // pre-projection query from escaping before the coalesced latest one.
                this.dispatchAcknowledgedActions(coordinator.disconnect());
            }
            const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
            if (update.status !== 'accepted') {
                this.ready = false;
                return;
            }
            this.configUpdatePending = false;
            this.deferredModeChange = false;
            if (requiresSingleLatestQueryRequest && query !== null) {
                this.pendingSearchQuery = null;
                this.deps.state().searchQuery = query;
                this.deps.setInputValue(query);
                this.dispatchAcknowledgedActions(coordinator.setQuery(query));
                this.dispatchAcknowledgedActions(coordinator.connect(query));
                this.deps.syncListboxAccessibility();
                this.deps.handleSearch(query);
                return;
            }
            this.dispatchAcknowledgedActions(update.actions);
            const state = coordinator.getSnapshot();
            this.deps.state().isBusy = state.busy;
            this.deps.state().isSearching = state.activeRequest?.kind === 'search';
            this.deps.syncListboxAccessibility();
            if (update.actions.every((action) => action.type !== 'request')
                && this.acknowledgedSnapshotDiffersFromLoadedItems(state)) {
                this.reconcileAcknowledgedSnapshot(state);
                return;
            }
        }
        this.dispatchPendingAcknowledgedSearchIntent();
        if (this.pendingLocalClear) {
            this.pendingLocalClear = false;
            this.applyLocalSearchClear();
        }
    }
    // ==== Public orchestration (ports of component entry points) ====
    /** Open the acknowledged request lifecycle after the host has installed listeners. */
    start() {
        const projectionRecoveryOnly = Boolean(this.coordinator && this.projectionPending);
        if (this.deps.dataLoadingConfig().protocol !== 'acknowledged' && !projectionRecoveryOnly)
            return;
        if (this.deps.dataLoadingConfig().protocol === 'acknowledged' && !this.ensureCoordinator())
            return;
        if (!this.deps.isConnected()) {
            if (!this.deps.hasEverConnected())
                this.deferredStart = true;
            return;
        }
        if (this.ready)
            return;
        if (this.startTask) {
            // A reconnect can arrive while the previous readiness task is still
            // unwinding an interrupted render. Preserve the restart request so the
            // accepted projection is recovered as soon as that task settles.
            this.deferredStart = true;
            return;
        }
        const task = this.runStartTask();
        this.startTask = task;
        void task.finally(() => {
            if (this.startTask !== task)
                return;
            this.startTask = null;
            if (this.deferredStart && this.deps.isConnected()) {
                this.deferredStart = false;
                this.start();
            }
        }).catch((error) => this.deps.handleError(error));
    }
    /** Teardown invoked from the component's disconnectedCallback. */
    disconnect() {
        if (!this.coordinator)
            return false;
        const actions = this.coordinator.disconnect();
        this.ready = false;
        this.dispatchAcknowledgedActions(actions);
        this.invalidatePendingRefresh();
        this.deps.state().isBusy = false;
        this.deps.state().isSearching = false;
        this.deps.state().preserveScrollPosition = false;
        return true;
    }
    /** Legacy deferred-start reset (consumed by the component on reconnect). */
    consumeDeferredStart() {
        const deferred = this.deferredStart;
        this.deferredStart = false;
        return deferred;
    }
    setDeferredStart() {
        this.deferredStart = true;
    }
    hasCoordinator() {
        return this.coordinator !== null;
    }
    /** Return detached coordinator state without exposing its canonical item storage. */
    getDataLoadingState() {
        const coordinator = this.coordinator;
        if (!coordinator) {
            const dl = this.deps.dataLoadingConfig();
            const cfg = this.deps.config();
            const isRemote = dl.searchMode === 'remote' || dl.searchMode === 'hybrid';
            const nextEligiblePosition = dl.paginationMode === 'cursor'
                ? { mode: 'cursor', ordinal: 1 }
                : {
                    mode: 'page',
                    page: isRemote ? dl.firstPage : (cfg.infiniteScroll.initialPage ?? 1) + 1,
                };
            return {
                status: 'idle',
                connected: this.deps.isConnected(),
                busy: false,
                projectionPending: false,
                queryGeneration: 0,
                activeRequest: null,
                hasMore: dl.protocol === 'acknowledged'
                    && !isRemote
                    && (cfg.infiniteScroll.enabled || cfg.loadMore.enabled),
                nextEligiblePosition,
                error: null,
                resourceLimit: null,
            };
        }
        const snapshot = coordinator.getSnapshot();
        const activeRequest = snapshot.activeRequest
            ? {
                ...snapshot.activeRequest,
                position: { ...snapshot.activeRequest.position },
            }
            : null;
        return {
            status: snapshot.status,
            connected: snapshot.connected,
            busy: snapshot.busy || this.projectionPending,
            projectionPending: this.projectionPending,
            queryGeneration: snapshot.queryGeneration,
            activeRequest,
            hasMore: snapshot.hasMore,
            nextEligiblePosition: { ...snapshot.nextEligiblePosition },
            error: snapshot.error ? { ...snapshot.error } : null,
            resourceLimit: snapshot.resourceLimit ? { ...snapshot.resourceLimit } : null,
        };
    }
    /** Synchronously accept/classify a host completion; DOM projection proceeds asynchronously. */
    completeDataRequest(completion) {
        const coordinator = this.coordinator;
        if (!coordinator) {
            const candidate = completion;
            if (candidate === null
                || typeof candidate !== 'object'
                || !('requestId' in candidate)
                || typeof candidate.requestId !== 'string'
                || candidate.requestId.length === 0
                || !('queryGeneration' in candidate)
                || !Number.isSafeInteger(candidate.queryGeneration)
                || candidate.queryGeneration < 0
                || !('status' in candidate)
                || typeof candidate.status !== 'string'
                || !['succeeded', 'empty', 'exhausted', 'failed', 'cancelled'].includes(candidate.status))
                return 'invalid';
            return 'unknown-request';
        }
        const snapshotBefore = coordinator.getSnapshot();
        const completionRecord = completion && typeof completion === 'object'
            ? completion
            : null;
        const activeRequest = snapshotBefore.activeRequest;
        const request = activeRequest
            && completionRecord?.requestId === activeRequest.requestId
            && completionRecord?.queryGeneration === activeRequest.queryGeneration
            ? activeRequest
            : null;
        const status = completionRecord?.status;
        const advancesPosition = status === 'succeeded'
            || status === 'exhausted'
            || (status === 'empty' && completionRecord?.advance === 'next');
        const result = coordinator.completeDataRequest(completion);
        if (result === 'accepted' && request) {
            this.lastRequest = request;
            this.projector.beginAttempt(request, advancesPosition);
            void this.projectAcknowledgedSnapshot(coordinator.getSnapshot(), request, advancesPosition);
        }
        else if (result === 'resource-limit') {
            const resourceLimit = coordinator.getSnapshot().resourceLimit;
            this.deps.emit('diagnostic', {
                timestamp: Date.now(),
                source: 'event',
                name: 'acknowledgedDataLoadingResourceLimit',
                detail: resourceLimit,
            });
        }
        return result;
    }
    /**
     * Search intent (component's _handleSearch acknowledged branches).
     * Returns true when the intent was handled by the acknowledged path; false
     * when the caller must continue with legacy/local search handling.
     */
    handleSearchIntent(query) {
        const previousQuery = this.pendingSearchQuery ?? this.deps.state().searchQuery;
        const queryPresenceChanged = Boolean(previousQuery) !== Boolean(query);
        if (this.coordinator && (this.projectionPending || this.projectionSettling)) {
            // Keep the committed query/generation stable until the accepted snapshot
            // has been projected. Coalesce input as a latest-wins intent and dispatch
            // exactly one new generation after recovery/projection succeeds.
            this.pendingSearchQuery = query;
            this.deps.setInputValue(query);
            this.deps.syncClearControlState();
            if (queryPresenceChanged)
                this.deps.observeSelectedLabelTooltipTargets();
            this.deps.refreshSelectedLabelTooltipMeasurements();
            return true;
        }
        const dl = this.deps.dataLoadingConfig();
        if (dl.protocol === 'acknowledged' && (dl.searchMode === 'remote' || dl.searchMode === 'hybrid')) {
            const state = this.deps.state();
            const wasEligible = Array.from(state.searchQuery.trim()).length >= dl.minSearchCharacters;
            const isEligible = Array.from(query.trim()).length >= dl.minSearchCharacters;
            if (wasEligible && !isEligible)
                this.deps.cancelBusyPresentation();
            state.searchQuery = query;
            this.deps.syncClearControlState();
            if (queryPresenceChanged)
                this.deps.observeSelectedLabelTooltipTargets();
            this.deps.refreshSelectedLabelTooltipMeasurements();
            state.lastNotifiedQuery = query;
            state.lastNotifiedResultCount = 0;
            if (this.coordinator) {
                const beforeSnapshot = this.coordinator.getSnapshot();
                const actions = this.coordinator.setQuery(query);
                if (this.ready)
                    this.dispatchAcknowledgedActions(actions);
                const startsRequest = actions.some((action) => action.type === 'request');
                if (this.ready && !startsRequest) {
                    const snapshot = this.coordinator.getSnapshot();
                    const restoredDataChanged = beforeSnapshot.items.length !== snapshot.items.length
                        || beforeSnapshot.items.some((item, index) => item !== snapshot.items[index])
                        || beforeSnapshot.hasMore !== snapshot.hasMore
                        || JSON.stringify(beforeSnapshot.nextEligiblePosition) !== JSON.stringify(snapshot.nextEligiblePosition);
                    state.isBusy = snapshot.busy || this.projectionPending;
                    state.isSearching = snapshot.activeRequest?.kind === 'search';
                    this.deps.syncListboxAccessibility();
                    if (actions.some((action) => action.type === 'cancel') || restoredDataChanged) {
                        void this.projectAcknowledgedSnapshot(snapshot, null, false);
                    }
                    else {
                        this.deps.renderOptions();
                    }
                }
                else if (!this.ready) {
                    this.deps.renderOptions();
                }
            }
            else if (!this.deps.isOpen()) {
                this.deps.handleOpen();
            }
            else {
                this.deps.renderOptions();
            }
            return true;
        }
        return false;
    }
    /**
     * Local-page acknowledged clear (Issue #191).
     *
     * Synchronizes the coordinator query to `''` through the existing local
     * dispatch path so its generation advances and a cleared query's in-flight
     * completion becomes `stale`. Unlike routing through the component's
     * `_handleSearch('')`, it does NOT open a closed popup and does NOT emit
     * `onSearch` — preserving the established local clear interaction boundaries.
     * While a snapshot projection is pending/settling the clear is deferred and
     * re-applied on settlement via the existing pending-intent drain (no separate
     * state machine).
     */
    handleLocalSearchClear() {
        if (!this.coordinator || this.deps.dataLoadingConfig().protocol !== 'acknowledged')
            return;
        if (this.projectionPending || this.projectionSettling) {
            this.pendingLocalClear = true;
            return;
        }
        this.applyLocalSearchClear();
    }
    applyLocalSearchClear() {
        const state = this.deps.state();
        const previousQuery = state.searchQuery;
        const queryPresenceChanged = Boolean(previousQuery);
        state.searchQuery = '';
        this.deps.setInputValue('');
        this.deps.syncClearControlState();
        if (queryPresenceChanged)
            this.deps.observeSelectedLabelTooltipTargets();
        this.deps.refreshSelectedLabelTooltipMeasurements();
        this.dispatchLocalSearchQuery('');
        this.deps.renderOptions();
    }
    /** Local acknowledged path: pagination still belongs to the coordinator's generation. */
    dispatchLocalSearchQuery(query) {
        if (this.deps.dataLoadingConfig().protocol === 'acknowledged' && this.coordinator) {
            this.dispatchAcknowledgedActions(this.coordinator.setQuery(query));
        }
    }
    /**
     * Reconcile acknowledged lifecycle after the component applied a new dataLoading
     * config. Ports the acknowledged branches of the component's updateConfig.
     */
    onConfigUpdated(previous, searchEligibilityBecameInactive) {
        const dl = this.deps.dataLoadingConfig();
        this.searchMode = dl.searchMode;
        if (dl.protocol === 'legacy')
            this.deferredStart = false;
        const coordinator = this.coordinator;
        const switchesToLegacy = previous.protocol === 'acknowledged' && dl.protocol === 'legacy';
        const acknowledgedModeChanged = previous.protocol !== dl.protocol
            || previous.searchMode !== dl.searchMode
            || previous.paginationMode !== dl.paginationMode;
        if (searchEligibilityBecameInactive)
            this.deps.cancelBusyPresentation();
        if (coordinator && switchesToLegacy) {
            if (this.ready && !this.projectionPending && !this.projectionSettling) {
                const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
                if (update.status === 'accepted')
                    this.dispatchAcknowledgedActions(update.actions);
            }
            this.ready = false;
            this.dispatchAcknowledgedActions(coordinator.disconnect());
            if (this.projectionPending || this.projectionSettling) {
                this.clearCoordinatorAfterProjection = true;
            }
            else {
                this.coordinator = null;
                this.searchMode = null;
                this.deps.state().isBusy = false;
                this.deps.state().isSearching = false;
                this.deps.syncListboxAccessibility();
                this.deps.renderOptions();
            }
        }
        else if (coordinator && dl.protocol === 'acknowledged') {
            this.clearCoordinatorAfterProjection = false;
            if (this.projectionPending || this.projectionSettling) {
                this.configUpdatePending = true;
                this.deferredModeChange || (this.deferredModeChange = acknowledgedModeChanged);
            }
            else if (this.ready) {
                const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
                if (update.status === 'accepted') {
                    this.dispatchAcknowledgedActions(update.actions);
                    const snapshot = coordinator.getSnapshot();
                    this.deps.state().isBusy = snapshot.busy;
                    this.deps.state().isSearching = snapshot.activeRequest?.kind === 'search';
                    this.deps.syncListboxAccessibility();
                    if (update.actions.every((action) => action.type !== 'request')) {
                        if (this.acknowledgedSnapshotDiffersFromLoadedItems(snapshot)) {
                            this.reconcileAcknowledgedSnapshot(snapshot);
                        }
                        else {
                            this.deps.renderOptions();
                        }
                    }
                }
            }
        }
    }
    /** Manual/sentinel load-more for the acknowledged protocol (and post-config reconnect path). */
    loadMore(trigger) {
        if (!this.coordinator || !this.ready || this.projectionPending || this.projectionSettling)
            return false;
        const actions = this.coordinator.requestLoadMore(trigger);
        this.dispatchAcknowledgedActions(actions);
        return true;
    }
    /** Keyboard boundary / sentinel gating read. */
    hasInFlightProjection() {
        return this.projectionPending || this.projectionSettling;
    }
    // ==== Test seams (public for the harness; mirror the historical members) ====
    enableForTest(config, options = {}) {
        if (this.coordinator) {
            throw new Error('Acknowledged data loading is already enabled for this test instance');
        }
        this.searchMode = config.dataLoading?.searchMode ?? 'local';
        this.coordinator = new DataRequestCoordinator({
            config,
            initialQuery: this.deps.state().searchQuery,
            initialItems: this.deps.state().loadedItems,
            hasMore: options.hasMore,
        });
        this.ready = false;
        if (this.deps.isConnected())
            this.deps.initializeObservers();
    }
    /** Listener installation must precede this private test-only readiness gate. */
    async setReadyForTest() {
        if (!this.coordinator)
            throw new Error('Enable acknowledged data loading before readiness');
        if (!this.deps.isConnected())
            throw new Error('Acknowledged readiness requires a connected test element');
        if (this.ready)
            return;
        if (this.projectionPending) {
            const interruptedProjection = this.projector.waitForProjectionTask();
            if (interruptedProjection)
                await interruptedProjection;
            if (this.projectionPending) {
                await this.retryAcknowledgedProjection();
            }
            if (this.projectionPending) {
                throw new Error('Acknowledged readiness cannot open while snapshot projection is pending');
            }
        }
        if (this.pendingSearchQuery !== null) {
            const query = this.pendingSearchQuery;
            this.deps.state().searchQuery = query;
            this.deps.setInputValue(query);
            this.pendingSearchQuery = null;
        }
        this.ready = true;
        this.deps.initializeObservers();
        const actions = this.coordinator.connect(this.deps.state().searchQuery);
        this.dispatchAcknowledgedActions(actions);
        if (actions.length === 0)
            this.deps.renderOptions();
        const readyRenderCycleId = this.deps.currentRenderCycle();
        const readyRenderCompleted = await this.deps.waitForRenderCycle(readyRenderCycleId);
        if (!readyRenderCompleted) {
            this.ready = false;
            throw new Error('Acknowledged readiness render was superseded before completion');
        }
    }
    async completeForTest(completion) {
        const result = this.completeDataRequest(completion);
        if (result !== 'accepted')
            return result;
        await this.projector.waitForProjectionTask();
        return result;
    }
    /**
     * Non-awaited completion seam: dispatches the completion (which starts the
     * snapshot projection and leaves it in flight) but does NOT await settlement.
     * Lets a test deterministically queue a refresh while an ordinary
     * (pagination) projection is still in flight.
     */
    acceptForTest(completion) {
        return this.completeDataRequest(completion);
    }
    /** Await any currently in-flight projection task (test seam). */
    waitForProjectionForTest() {
        return this.projector.waitForProjectionTask() ?? Promise.resolve();
    }
    failNextProjection(stage = 'before-publish') {
        this.projector.failNextProjection(stage);
    }
    retryProjectionForTest() {
        return this.retryAcknowledgedProjection();
    }
}

/**
 * W1-R6C — Selected-Value Resolution Lifecycle.
 *
 * Single explicit owner of the asynchronous selected-value resolution lifecycle
 * shared by two host flows: loading the initial selected values on connect
 * (`serverSide.initialSelectedValues`) and loading selected items by value via
 * the public `setSelectedValues(values)` API.
 *
 * This collaborator sequences the lookup lifecycle only:
 *   busy-on → generation capture → fetch settlement → stale guard →
 *   materialize + selection replacement (retention ordering) → post-fetch
 *   effects → error handling → busy settle.
 *
 * It is a *sequencer*, not a selection authority. It owns NO selection
 * identity, NO retained-record cache, and NO async-generation counter — those
 * remain the authorities of the selection engine, `SelectedRecordCache`
 * (W1-R3A) and the component's shared `_asyncGeneration` field respectively.
 * The resolver only reads/increments the generation through injected accessors
 * and implements the guard once, preserving single-owner guarantees.
 *
 * The component injects every effect (registry construction, engine mutation,
 * render/emit/scroll, error, busy). Post-fetch effects are grouped into a
 * `mode` so the resolver decides ordering and the component decides what each
 * effect does — initial load is display-only, `setSelectedValues` also renders
 * and emits.
 */
/**
 * Owns the selected-value resolution sequence. Holds no per-instance selection
 * state: each `resolve()` call keeps its own local generation value and guards
 * exclusively through the injected generation accessors.
 */
class SelectedValueResolver {
    constructor(deps) {
        this.deps = deps;
    }
    /**
     * Resolve the given values against the server-side fetcher and apply the
     * resulting selection. Guards:
     *   - a resolved lookup whose generation is superseded before settle is
     *     silently dropped (no replacement, effects, error or busy clear);
     *   - disconnect bumps the generation, invalidating in-flight lookups.
     *
     * `scrollToSelected` is only invoked when both `effects.scrollToSelected` is
     * true and the host's own enabled gate (injected `scrollToSelected`) passes.
     */
    async resolve(values, effects) {
        const { deps } = this;
        deps.setBusy(true);
        const generation = deps.nextGeneration();
        try {
            const items = await deps.fetchSelectedItems(values);
            if (!this.isCurrent(generation))
                return;
            deps.buildRegistryAndReplace(items, effects.context);
            if (effects.render)
                deps.renderOptions();
            if (effects.updateInputDisplay)
                deps.updateInputDisplay();
            if (effects.emitChange)
                deps.emitChange();
            if (effects.scrollToSelected)
                deps.scrollToSelected();
        }
        catch (error) {
            if (!this.isCurrent(generation))
                return;
            deps.handleError(error);
        }
        finally {
            if (this.isCurrent(generation)) {
                deps.setBusy(false);
            }
        }
    }
    /** A generation is current when it has not advanced and the host is connected. */
    isCurrent(generation) {
        return generation === this.deps.currentGeneration() && this.deps.isConnected();
    }
}

const NESTED_FOCUSABLE_SELECTORS = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    '[tabindex]',
    '[contenteditable=""]',
    '[contenteditable="true"]',
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="radio"]',
    '[role="textbox"]',
].join(', ');
/**
 * Normalizes custom option DOM elements and tracks their decoration state.
 */
class CustomOptionRealizer {
    constructor(deps) {
        this.deps = deps;
        this.boundElements = new WeakSet();
        this.normalizedIds = new WeakMap();
        this.normalizedLabels = new WeakMap();
        this.managedActiveClasses = new WeakMap();
    }
    /**
     * Normalize a (possibly freshly rendered) custom option element. A non-element
     * input yields a fresh `<div>` so every branch returns a real HTMLElement.
     */
    normalizeElement(element, meta) {
        const optionEl = element instanceof HTMLElement ? element : document.createElement('div');
        const classNames = this.deps.classNames();
        // Add part attribute for styling
        if (!optionEl.hasAttribute('part')) {
            optionEl.setAttribute('part', 'option');
        }
        // Add both semantic namespaced classes and the legacy internal classes that CSS uses
        optionEl.classList.add('smilodon-option', 'option');
        if (classNames?.option) {
            optionEl.classList.add(...classNames.option.split(' ').filter(Boolean));
        }
        // Toggle state classes using classMap if available
        const isSelected = meta.selected;
        const isActive = meta.active;
        const isDisabled = meta.disabled;
        const isDisabledSelectable = isDisabled && meta.disabledBehavior.selectable;
        const isDisabledHoverable = isDisabled && meta.disabledBehavior.hoverable;
        const isDisabledFocusable = isDisabled && meta.disabledBehavior.focusable;
        const isDisabledInteractive = isDisabled && (isDisabledSelectable || isDisabledHoverable);
        // Resolve classes from classMap or defaults
        const classMap = this.deps.classMap();
        const selectedClasses = (classMap?.selected ?? 'selected sm-selected').split(' ').filter(Boolean);
        const disabledClasses = (classMap?.disabled ?? 'disabled sm-disabled').split(' ').filter(Boolean);
        if (isSelected) {
            optionEl.classList.add(...selectedClasses);
            optionEl.classList.add('smilodon-option--selected');
            if (classNames?.selectedOption) {
                optionEl.classList.add(...classNames.selectedOption.split(' ').filter(Boolean));
            }
        }
        else {
            optionEl.classList.remove(...selectedClasses);
            optionEl.classList.remove('smilodon-option--selected');
            if (classNames?.selectedOption) {
                optionEl.classList.remove(...classNames.selectedOption.split(' ').filter(Boolean));
            }
        }
        this.syncActiveClasses(optionEl, isActive);
        if (isDisabled) {
            optionEl.classList.add(...disabledClasses);
            optionEl.classList.add('smilodon-option--disabled');
            if (classNames?.disabledOption) {
                optionEl.classList.add(...classNames.disabledOption.split(' ').filter(Boolean));
            }
        }
        else {
            optionEl.classList.remove(...disabledClasses);
            optionEl.classList.remove('smilodon-option--disabled');
            if (classNames?.disabledOption) {
                optionEl.classList.remove(...classNames.disabledOption.split(' ').filter(Boolean));
            }
        }
        optionEl.classList.toggle('smilodon-option--disabled-interactive', isDisabledInteractive);
        optionEl.classList.toggle('smilodon-option--disabled-hoverable', isDisabledHoverable);
        optionEl.classList.toggle('smilodon-option--disabled-focusable', isDisabledFocusable);
        optionEl.classList.toggle('smilodon-option--disabled-selectable', isDisabledSelectable);
        // Data Attributes Contract
        const state = [];
        if (isSelected)
            state.push('selected');
        if (isActive)
            state.push('active');
        if (state.length) {
            optionEl.dataset.smState = state.join(' ');
        }
        else {
            delete optionEl.dataset.smState;
        }
        // Legacy data attribute support
        if (!optionEl.hasAttribute('data-selectable')) {
            optionEl.setAttribute('data-selectable', '');
        }
        // New delegation attribute
        if (!optionEl.hasAttribute('data-sm-selectable')) {
            optionEl.setAttribute('data-sm-selectable', '');
        }
        optionEl.dataset.index = String(meta.index);
        optionEl.dataset.value = String(meta.value);
        // New standard attributes
        optionEl.dataset.smIndex = String(meta.index);
        if (meta.value != null) {
            optionEl.dataset.smValue = String(meta.value);
        }
        else {
            delete optionEl.dataset.smValue;
        }
        // Refresh component-generated IDs when a renderer reuses an option node,
        // while preserving an ID that the renderer supplied itself.
        const previousNormalizedId = this.normalizedIds.get(optionEl);
        if (!optionEl.id || (previousNormalizedId !== undefined && optionEl.id === previousNormalizedId)) {
            optionEl.id = meta.id;
            this.normalizedIds.set(optionEl, meta.id);
        }
        else {
            this.normalizedIds.delete(optionEl);
        }
        if (!optionEl.hasAttribute('tabindex')) {
            optionEl.tabIndex = -1;
        }
        if (!this.boundElements.has(optionEl)) {
            // Intentionally NOT binding native option click listeners for custom options!
            // All option interactions are globally handled by _optionsContainer.addEventListener('click', handleOptionEvent);
            // Re-attaching here causes the double-click toggle bug if a child component fails to stopPropagation.
            this.boundElements.add(optionEl);
        }
        this.normalizeAccessibility(optionEl, {
            label: meta.label,
            disabled: meta.disabled,
        });
        return optionEl;
    }
    /**
     * Synchronize the active-state classes and `data-sm-state` active token on a
     * custom option. Shared by normalization and external focus/active management.
     */
    syncActiveClasses(optionEl, active) {
        const classNames = this.deps.classNames();
        const classMap = this.deps.classMap();
        const mapped = (classMap?.active ?? 'active sm-active').split(/\s+/).filter(Boolean);
        const styled = (classNames?.activeOption ?? '').split(/\s+/).filter(Boolean);
        const current = [...new Set([...mapped, ...styled, 'smilodon-option--active'])];
        const previous = this.managedActiveClasses.get(optionEl) ?? [];
        optionEl.classList.remove(...new Set([...previous, ...current, 'active', 'sm-active', 'smilodon-option--active']));
        if (active)
            optionEl.classList.add(...current);
        this.managedActiveClasses.set(optionEl, current);
        const states = new Set((optionEl.dataset.smState ?? '').split(/\s+/).filter(Boolean));
        if (active)
            states.add('active');
        else
            states.delete('active');
        if (states.size)
            optionEl.dataset.smState = [...states].join(' ');
        else
            delete optionEl.dataset.smState;
    }
    normalizeAccessibility(optionEl, meta) {
        const previousNormalizedLabel = this.normalizedLabels.get(optionEl);
        const currentAriaLabel = optionEl.getAttribute('aria-label');
        const canRefreshNormalizedLabel = previousNormalizedLabel !== undefined
            && currentAriaLabel === previousNormalizedLabel;
        if (!optionEl.hasAttribute('aria-labelledby') && (!currentAriaLabel || canRefreshNormalizedLabel)) {
            optionEl.setAttribute('aria-label', meta.label);
            this.normalizedLabels.set(optionEl, meta.label);
        }
        else {
            this.normalizedLabels.delete(optionEl);
        }
        optionEl.querySelectorAll(NESTED_FOCUSABLE_SELECTORS).forEach((child) => {
            if (child === optionEl)
                return;
            child.tabIndex = -1;
            if (!child.hasAttribute('data-smilodon-keep-role')) {
                child.setAttribute('role', 'presentation');
            }
            if ((meta.disabled || child.matches('button, input, select, textarea, summary, a[href]')) && !child.hasAttribute('data-smilodon-keep-aria')) {
                child.setAttribute('aria-hidden', 'true');
            }
        });
    }
}

/**
 * Independent Option Component
 * High cohesion, low coupling - handles its own selection state and events
 */
class SelectOption extends HTMLElement {
    constructor(config) {
        super();
        this._hasRendered = false;
        this._config = config;
        this._shadow = this.attachShadow({ mode: 'open' });
        this._container = document.createElement('div');
        this._container.className = 'option-container';
        this._initializeStyles();
        // NOTE: _render() moved to connectedCallback to comply with Web Components spec
        // (cannot mutate host element attributes/classes in constructor)
        this._attachEventListeners();
        this._shadow.appendChild(this._container);
    }
    connectedCallback() {
        this._ensureRendered();
    }
    _ensureRendered() {
        if (this._hasRendered)
            return;
        this._render();
        this._hasRendered = true;
    }
    /**
     * Ensure option content is rendered. Called by EnhancedSelect after append
     * when connectedCallback timing is unreliable (Vue/Nuxt, jsdom, Teleport).
     */
    ensureRendered() {
        this._ensureRendered();
    }
    _initializeStyles() {
        const style = document.createElement('style');
        style.textContent = `
      :host {
        display: block;
        position: relative;
        z-index: var(--select-option-z-index, auto);
        font: inherit;
        color: var(--select-option-color, var(--select-text-color, #1f2937));
        background: var(--select-option-bg, var(--select-dropdown-bg, var(--select-bg, white)));
        border: var(--select-option-border, none);
        border-bottom: var(--select-option-border-bottom, none);
        border-radius: var(--select-option-border-radius, var(--select-radius-sm, 6px));
        box-shadow: var(--select-option-shadow, none);
        transform: var(--select-option-transform, none);
        transition: var(--select-option-transition, background-color 0.2s ease);
      }

      :host(:hover:not(.smilodon-option--disabled):not([aria-disabled="true"])),
      :host(.smilodon-option--disabled-hoverable:hover) {
        background: var(--select-option-hover-bg, #f0f0f0);
        color: var(--select-option-hover-color, var(--select-option-color, var(--select-text-color, #1f2937)));
        outline: var(--select-option-hover-border, none);
        outline-offset: -1px;
        box-shadow: var(--select-option-hover-shadow, var(--select-option-shadow, none));
      }

      /* Keep the visual surface on the host so external utility classes applied
         through classMap can override selected/active/disabled styles in both
         light and dark themes. */
      :host([aria-selected="true"]),
      :host(.smilodon-option--selected) {
        background: var(--select-option-selected-bg, #e3f2fd);
        color: var(--select-option-selected-color, #1976d2);
        border: var(--select-option-selected-border, var(--select-option-border, none));
        border-bottom: var(--select-option-selected-border-bottom, var(--select-option-border-bottom, none));
        border-radius: var(--select-option-selected-border-radius, var(--select-option-border-radius, 0));
        box-shadow: var(--select-option-selected-shadow, var(--select-option-shadow, none));
        transform: var(--select-option-selected-transform, var(--select-option-transform, none));
      }

      :host([aria-selected="true"]:hover),
      :host(.smilodon-option--selected:hover) {
        background: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, #e3f2fd));
        color: var(--select-option-selected-hover-color, var(--select-option-selected-color, #1976d2));
        outline: var(--select-option-selected-hover-border, var(--select-option-hover-border, none));
        outline-offset: -1px;
        box-shadow: var(--select-option-selected-hover-shadow, var(--select-option-selected-shadow, var(--select-option-shadow, none)));
      }

      :host(.smilodon-option--active):not(.smilodon-option--disabled):not([aria-disabled="true"]),
      :host(.smilodon-option--active.smilodon-option--disabled-focusable) {
        background: var(--select-option-active-bg, var(--select-option-hover-bg, #f0f0f0));
        color: var(--select-option-active-color, var(--select-option-hover-color, var(--select-option-color, var(--select-text-color, #1f2937))));
        border: var(--select-option-active-border, var(--select-option-hover-border, var(--select-option-border, none)));
        box-shadow: var(--select-option-active-shadow, var(--select-option-shadow, none));
        transform: var(--select-option-active-transform, var(--select-option-transform, none));
        outline: var(--select-option-active-outline, none);
        outline-offset: var(--select-option-active-outline-offset, -2px);
      }

      :host(.smilodon-option--disabled),
      :host([aria-disabled="true"]) {
        background: var(--select-option-disabled-bg, var(--select-option-bg, var(--select-dropdown-bg, var(--select-bg, white))));
        color: var(--select-option-disabled-color, var(--select-option-color, var(--select-text-color, #1f2937)));
        border: var(--select-option-disabled-border, var(--select-option-border, none));
        border-bottom: var(--select-option-disabled-border-bottom, var(--select-option-border-bottom, none));
        opacity: var(--select-option-disabled-opacity, 0.5);
        cursor: var(--select-option-disabled-cursor, not-allowed);
        pointer-events: auto;
      }

      :host(.smilodon-option--disabled-interactive) {
        pointer-events: auto;
      }
      
      .option-container {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--select-option-padding, 10px 14px);
        cursor: pointer;
        user-select: none;
        color: inherit;
        background: inherit;
        transition: inherit;
        border: inherit;
        border-bottom: inherit;
        border-radius: inherit;
        box-shadow: inherit;
        transform: inherit;
        font: inherit;
      }
      
      .option-container:hover {
        background: inherit;
        color: inherit;
        border: inherit;
        border-bottom: inherit;
        box-shadow: inherit;
        transform: inherit;
      }
      
      .option-container.selected {
        background: inherit;
        color: inherit;
        border: inherit;
        border-bottom: inherit;
        border-radius: inherit;
        box-shadow: inherit;
        transform: inherit;
      }

      .option-container.selected:hover {
        background: inherit;
        color: inherit;
        border: inherit;
        border-bottom: inherit;
        box-shadow: inherit;
        transform: inherit;
      }
      
      .option-container.active:not(.disabled) {
        background: inherit;
        color: inherit;
        border: inherit;
        box-shadow: inherit;
        transform: inherit;
        outline: none;
        outline-offset: 0;
      }
      
      .option-container.disabled {
        background: inherit;
        color: inherit;
        border: inherit;
        border-bottom: inherit;
        opacity: inherit;
        cursor: inherit;
        pointer-events: auto;
      }
      
      .option-content {
        flex: 1;
        overflow: var(--select-option-content-overflow, hidden);
        text-overflow: var(--select-option-content-text-overflow, ellipsis);
        white-space: var(--select-option-content-white-space, nowrap);
      }

      .checkmark-icon {
        display: none;
        margin-left: var(--select-checkmark-margin-left, 8px);
        color: var(--select-checkmark-color, currentColor);
      }

      :host([dir="rtl"]) .checkmark-icon,
      :host-context([dir="rtl"]) .checkmark-icon {
        margin-left: 0;
        margin-right: var(--select-checkmark-margin-left, 8px);
      }

      :host([aria-selected="true"]) .checkmark-icon,
      .option-container.selected .checkmark-icon {
        display: inline-flex;
      }
      
      .remove-button {
        margin-left: 8px;
        width: var(--select-badge-remove-size, 18px);
        height: var(--select-badge-remove-size, 18px);
        min-width: var(--select-badge-remove-min-width, var(--select-badge-remove-size, 18px));
        min-height: var(--select-badge-remove-min-height, var(--select-badge-remove-size, 18px));
        padding: 0;
        border: none;
        background-color: var(--select-badge-remove-bg, rgba(255, 255, 255, 0.2));
        color: var(--select-badge-remove-color, currentColor);
        cursor: pointer;
        border-radius: var(--select-badge-remove-radius, 50%);
        font-size: var(--select-badge-remove-font-size, 0.7333em);
        font-weight: var(--select-badge-remove-font-weight, 600);
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
      }

      :host([dir="rtl"]) .remove-button,
      :host-context([dir="rtl"]) .remove-button {
        margin-left: 0;
        margin-right: 8px;
      }

      .remove-button-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-icon-size, 10px);
        height: var(--select-badge-remove-icon-size, 10px);
        color: var(--select-badge-remove-icon-color, currentColor);
        font-size: var(--select-badge-remove-icon-font-size, inherit);
        line-height: var(--select-badge-remove-icon-line-height, 1);
        transform: var(--select-badge-remove-icon-transform, none);
        opacity: var(--select-badge-remove-icon-opacity, 1);
        pointer-events: none;
      }

      .remove-button-icon > [data-smilodon-fallback-icon],
      .remove-button-icon > [data-smilodon-react-icon-root] {
        display: contents;
      }

      .remove-button-icon[data-smilodon-icon-owner="react"] > [data-smilodon-fallback-icon] {
        display: none;
      }

      .remove-button-icon svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      
      .remove-button:hover {
        background-color: var(--select-badge-remove-hover-bg, #ffebee);
        color: var(--select-badge-remove-hover-color, #c62828);
      }
      
      .remove-button:focus {
        outline: 2px solid var(--select-remove-btn-focus-outline, #1976d2);
        outline-offset: 2px;
      }
    `;
        this._shadow.appendChild(style);
    }
    _getDisabledBehavior() {
        const behavior = this._config.disabledBehavior ?? {};
        return {
            selectable: behavior.selectable === true,
            hoverable: behavior.hoverable === true,
            focusable: behavior.focusable === true,
            closeOnClick: behavior.closeOnClick === true,
        };
    }
    _isDisabledSelectionBlocked() {
        return Boolean(this._config.disabled) && !this._getDisabledBehavior().selectable;
    }
    _render() {
        const { item, index, selected, disabled, active, render, showRemoveButton, classMap } = this._config;
        const disabledBehavior = this._getDisabledBehavior();
        // Clear container
        this._container.innerHTML = '';
        // Add part attribute
        this._container.setAttribute('part', 'option');
        // Standard styling hook
        this._container.classList.add('smilodon-option');
        // Apply state classes using classMap or defaults
        const selectedClasses = (classMap?.selected ?? 'selected sm-selected').split(' ').filter(Boolean);
        const activeClasses = (classMap?.active ?? 'active sm-active').split(' ').filter(Boolean);
        const disabledClasses = (classMap?.disabled ?? 'disabled sm-disabled').split(' ').filter(Boolean);
        // Apply classes to both the container (internal styling) and the host (external styling/::part)
        // This ensures that utility classes are visible via ::part selectors
        const toggleClasses = (element, classes, add) => {
            if (add) {
                element.classList.add(...classes);
            }
            else {
                element.classList.remove(...classes);
            }
        };
        if (selected) {
            toggleClasses(this._container, [...selectedClasses, 'smilodon-option--selected'], true);
            toggleClasses(this, [...selectedClasses, 'smilodon-option--selected'], true);
        }
        else {
            toggleClasses(this._container, [...selectedClasses, 'smilodon-option--selected'], false);
            toggleClasses(this, [...selectedClasses, 'smilodon-option--selected'], false);
        }
        if (active && (!disabled || disabledBehavior.focusable)) {
            toggleClasses(this._container, [...activeClasses, 'smilodon-option--active'], true);
            toggleClasses(this, [...activeClasses, 'smilodon-option--active'], true); // Make focus ring visible on host
        }
        else {
            toggleClasses(this._container, [...activeClasses, 'smilodon-option--active'], false);
            toggleClasses(this, [...activeClasses, 'smilodon-option--active'], false);
        }
        if (disabled) {
            toggleClasses(this._container, [...disabledClasses, 'smilodon-option--disabled'], true);
            toggleClasses(this, [...disabledClasses, 'smilodon-option--disabled'], true);
        }
        else {
            toggleClasses(this._container, [...disabledClasses, 'smilodon-option--disabled'], false);
            toggleClasses(this, [...disabledClasses, 'smilodon-option--disabled'], false);
        }
        const interactiveDisabled = Boolean(disabled && (disabledBehavior.hoverable || disabledBehavior.selectable));
        const toggleBehaviorClass = (className, add) => {
            toggleClasses(this._container, [className], add);
            toggleClasses(this, [className], add);
        };
        toggleBehaviorClass('smilodon-option--disabled-interactive', interactiveDisabled);
        toggleBehaviorClass('smilodon-option--disabled-hoverable', Boolean(disabled && disabledBehavior.hoverable));
        toggleBehaviorClass('smilodon-option--disabled-focusable', Boolean(disabled && disabledBehavior.focusable));
        toggleBehaviorClass('smilodon-option--disabled-selectable', Boolean(disabled && disabledBehavior.selectable));
        // Custom class name
        if (this._config.className) {
            const classes = this._config.className.split(' ').filter(Boolean);
            this._container.classList.add(...classes);
        }
        // Apply custom styles
        if (this._config.style) {
            Object.assign(this._container.style, this._config.style);
        }
        // Render content
        const contentDiv = document.createElement('div');
        contentDiv.className = 'option-content';
        // contentDiv.setAttribute('part', 'option-content'); // Optional
        if (render) {
            const rendered = render(item, index);
            if (typeof rendered === 'string') {
                contentDiv.innerHTML = rendered;
            }
            else if (rendered instanceof HTMLElement) {
                contentDiv.appendChild(rendered);
            }
        }
        else {
            const label = this._getLabel();
            contentDiv.textContent = label;
        }
        this._container.appendChild(contentDiv);
        // Add remove button if needed
        if (showRemoveButton && selected) {
            this._removeButton = document.createElement('button');
            this._removeButton.className = 'remove-button';
            this._removeButton.setAttribute('part', 'chip-remove');
            this._removeButton.setAttribute('aria-label', 'Remove option');
            this._removeButton.setAttribute('type', 'button');
            const removeIcon = document.createElement('span');
            removeIcon.className = 'remove-button-icon';
            removeIcon.setAttribute('part', 'chip-remove-icon');
            const fallbackIcon = document.createElement('span');
            fallbackIcon.setAttribute('data-smilodon-fallback-icon', '');
            const portalRoot = document.createElement('span');
            portalRoot.setAttribute('data-smilodon-react-icon-root', '');
            const iconMarkup = this._config.removeButtonIcon && this._config.removeButtonIcon.trim()
                ? this._config.removeButtonIcon
                : '×';
            if (iconMarkup.trim().startsWith('<')) {
                fallbackIcon.innerHTML = iconMarkup;
            }
            else {
                fallbackIcon.textContent = iconMarkup;
            }
            removeIcon.append(fallbackIcon, portalRoot);
            this._removeButton.appendChild(removeIcon);
            this._container.appendChild(this._removeButton);
        }
        // Set ARIA attributes and State attributes on Host
        this.setAttribute('role', 'option');
        this.setAttribute('aria-selected', String(selected));
        if (disabled && !disabledBehavior.selectable) {
            this.setAttribute('aria-disabled', 'true');
        }
        else {
            this.removeAttribute('aria-disabled');
        }
        this.id = this._config.id || `select-option-${index}`;
        // Add checkmark (part="checkmark") - standard for object mode
        // Only show if NOT showing remove button (avoid clutter)
        if (!showRemoveButton) {
            const checkmark = document.createElement('div');
            checkmark.setAttribute('part', 'checkmark');
            checkmark.className = 'checkmark-icon';
            checkmark.innerHTML = `
          <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:1em;height:1em;">
            <path d="M4 8.5L6.5 11L12 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        `;
            this._container.appendChild(checkmark);
        }
        // Data Attributes Contract on Host
        const state = [];
        if (selected)
            state.push('selected');
        if (active && (!disabled || disabledBehavior.focusable))
            state.push('active');
        if (state.length) {
            this.dataset.smState = state.join(' ');
        }
        else {
            delete this.dataset.smState;
        }
        this.dataset.smIndex = String(index);
        if (!this.hasAttribute('data-sm-selectable')) {
            this.toggleAttribute('data-sm-selectable', true);
        }
    }
    _attachEventListeners() {
        // One delegated handler survives all SelectOption re-renders. In
        // particular, SVG descendants of the remove icon must remove the option,
        // not accidentally activate the surrounding option.
        this._container.addEventListener('click', (e) => {
            const target = e.target;
            if (this._removeButton
                && target instanceof Node
                && this._removeButton.contains(target)) {
                e.preventDefault();
                e.stopPropagation();
                this._handleRemove();
                return;
            }
            if (!this._isDisabledSelectionBlocked()) {
                this._handleSelect();
            }
        });
        // Keyboard handler
        this.addEventListener('keydown', (e) => {
            if (this._isDisabledSelectionBlocked())
                return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this._handleSelect();
            }
            else if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this._config.selected && this._config.showRemoveButton) {
                    e.preventDefault();
                    this._handleRemove();
                }
            }
        });
    }
    _handleSelect() {
        const detail = {
            item: this._config.item,
            index: this._config.index,
            value: this._getValue(),
            label: this._getLabel(),
            selected: !this._config.selected,
        };
        this.dispatchEvent(new CustomEvent('optionSelect', {
            detail,
            bubbles: true,
            composed: true,
        }));
    }
    _handleRemove() {
        const detail = {
            item: this._config.item,
            index: this._config.index,
            value: this._getValue(),
            label: this._getLabel(),
            selected: false,
        };
        this.dispatchEvent(new CustomEvent('optionRemove', {
            detail,
            bubbles: true,
            composed: true,
        }));
    }
    _getValue() {
        if (this._config.getValue) {
            return this._config.getValue(this._config.item);
        }
        return this._config.item?.value ?? this._config.item;
    }
    _getLabel() {
        if (this._config.getLabel) {
            return this._config.getLabel(this._config.item);
        }
        return this._config.item?.label ?? String(this._config.item);
    }
    /**
     * Update option configuration and re-render
     */
    updateConfig(updates) {
        this._config = { ...this._config, ...updates };
        this._render();
    }
    /**
     * Get current configuration
     */
    getConfig() {
        return this._config;
    }
    /**
     * Get option value
     */
    getValue() {
        return this._getValue();
    }
    /**
     * Get option label
     */
    getLabel() {
        return this._getLabel();
    }
    /**
     * Set selected state
     */
    setSelected(selected) {
        this._config.selected = selected;
        if (this._hasRendered) {
            this._render();
        }
    }
    /**
     * Set active state
     */
    setActive(active) {
        this._config.active = active && (!this._config.disabled || this._getDisabledBehavior().focusable);
        if (this._hasRendered) {
            this._render();
        }
    }
    /**
     * Set disabled state
     */
    setDisabled(disabled) {
        this._config.disabled = disabled;
        if (this._hasRendered) {
            this._render();
        }
    }
}
// Register custom element
if (!customElements.get('select-option')) {
    customElements.define('select-option', SelectOption);
}

/**
 * Builds single option elements (custom-renderer or built-in) into a target.
 */
class OptionRealizer {
    constructor(deps) {
        this.deps = deps;
    }
    /**
     * Build the option for `input` and append it to `target`. Returns the element
     * appended (custom-normalized HTMLElement or the built-in SelectOption).
     */
    renderSingle(input, target) {
        const { item, index, getValue, getLabel } = input;
        const isSelected = this.deps.isSelected(index);
        const isActive = this.deps.isActive(index);
        const isDisabled = Boolean(item?.disabled);
        const uniqueId = this.deps.uniqueId();
        const optionId = `${uniqueId}-option-${index}`;
        const optionRenderer = this.deps.optionRenderer();
        if (optionRenderer) {
            const rendered = optionRenderer(item, index, this.deps.rendererHelpers());
            const optionElement = this.deps.normalizeCustom(rendered, {
                index,
                value: getValue(item),
                label: getLabel(item),
                selected: isSelected,
                active: isActive,
                disabled: isDisabled,
                disabledBehavior: this.deps.disabledBehavior(),
                id: optionId,
            });
            optionElement.setAttribute('dir', this.deps.direction());
            target.appendChild(optionElement);
            return optionElement;
        }
        const classNames = this.deps.classNames();
        const classMap = this.deps.classMap();
        const direction = this.deps.direction();
        const option = new SelectOption({
            item,
            index,
            id: optionId,
            selected: isSelected,
            disabled: isDisabled,
            disabledBehavior: this.deps.disabledBehavior(),
            active: isActive,
            getValue,
            getLabel,
            showRemoveButton: this.deps.showRemoveButton(),
            removeButtonIcon: this.deps.removeButtonIcon(),
            classMap,
            className: classNames?.option,
        });
        decorateBuiltInOption(option, {
            index,
            value: getValue(item),
            optionClassName: classNames?.option,
            selectedOptionClassName: classNames?.selectedOption,
            activeOptionClassName: classNames?.activeOption,
            disabledOptionClassName: classNames?.disabledOption,
            direction,
            selected: isSelected,
            active: isActive,
            disabled: isDisabled,
        });
        // Do NOT bind a native click listener here for SelectOption elements.
        // Like custom rendered options, they are fully handled by the
        // `handleOptionEvent` delegator on the options container. Adding this
        // listener causes the double-click toggle bug since both fire on selection.
        option.addEventListener('optionRemove', (event) => {
            const detail = event.detail;
            const targetIndex = detail?.index ?? index;
            this.deps.handleRemove(targetIndex);
        });
        target.appendChild(option);
        if (option instanceof SelectOption) {
            option.ensureRendered();
        }
        return option;
    }
}

/**
 * W1-R9A — Connection lifecycle coordination.
 *
 * Single explicit owner of the component's *connection-scoped* listener wiring:
 * the `AbortController` connection signal and the document/window/input-content
 * listeners that are acquired on connect and released on disconnect.
 *
 * It coordinates, but does NOT take over, the internal resources of the
 * extracted controllers (request orchestration, render scheduling, guarded
 * virtualization, popup presentation, style mirroring, option realizers). The
 * component supplies narrow callbacks for every component-specific step of the
 * connect/disconnect sequence; this module never receives the component
 * instance and cannot reach state it does not own.
 *
 * There is exactly one connection signal authority here. Reconnecting aborts the
 * previous signal and installs a fresh one, so no listener can outlive its
 * connection and no stale callback can observe a newer connection through an old
 * signal.
 */
/**
 * Acquires and releases the connection-scoped listeners under one abort signal.
 */
class ConnectionLifecycleCoordinator {
    constructor(deps) {
        this.deps = deps;
        this._controller = null;
    }
    /** The active connection signal, or null while disconnected. */
    get signal() {
        return this._controller?.signal ?? null;
    }
    /** Whether the connection listeners are currently installed. */
    get isAttached() {
        return this._controller !== null;
    }
    /**
     * Install the connection listeners. Aborts any previous connection first, so
     * listeners from an older connection can never observe (or be observed by) a
     * newer one.
     */
    attach() {
        this.detach();
        const controller = new AbortController();
        this._controller = controller;
        const { document, window, inputContent } = this.deps.targets();
        const { signal } = controller;
        document.addEventListener('pointerdown', this.deps.onDocumentPointerDown, { signal });
        window.addEventListener('resize', this.deps.onMeasure, { signal, passive: true });
        window.addEventListener('scroll', this.deps.onMeasure, { signal, passive: true, capture: true });
        // The input-content scroll listener is explicit (not signal-scoped) to match
        // the historical registration/removal contract.
        inputContent.addEventListener('scroll', this.deps.onMeasure, { passive: true });
    }
    /** Release the connection listeners (abort signal + explicit listener). */
    detach() {
        const controller = this._controller;
        this._controller = null;
        controller?.abort();
        // Remove the explicit (non-signal) listener. Guarded so a detached call with
        // no prior attach is a no-op.
        if (controller) {
            const { inputContent } = this.deps.targets();
            inputContent.removeEventListener('scroll', this.deps.onMeasure);
        }
    }
}

/**
 * W1-R9B — Interactive event resource ownership.
 *
 * Single explicit owner of the *lifetime* of the component's interactive event
 * listeners: the delegated/control handlers wired onto the stable control
 * elements (shadow root, container, input container, input content, input,
 * options container, clear control, arrow container).
 *
 * It owns WHICH listeners exist and WHEN they are acquired/released — nothing
 * about what they do. Every handler is supplied by the component (as descriptors
 * built from its own closures over its own state), so this module never receives
 * the component instance and cannot reach selection/engine/render/registry
 * authority. Handlers, options and targets are passed explicitly per `bind()`.
 *
 * Symmetric lifetime: `bind()` unbinds any prior set first, then registers the
 * full set; `unbind()` removes exactly the set it registered. This makes the
 * interactive listeners attach/release uniformly (previously only the arrow
 * listener was explicitly removed on disconnect), so a detached element leaves
 * no live interactive handler behind and a re-mount re-binds cleanly.
 */
/**
 * Acquires and releases a set of interactive event listeners under one owner.
 */
class InteractiveEventBinding {
    constructor() {
        this._bindings = [];
    }
    /** Whether any interactive listeners are currently registered by this owner. */
    get isBound() {
        return this._bindings.length > 0;
    }
    /** Number of listeners currently held (for ownership diagnostics/tests). */
    get size() {
        return this._bindings.length;
    }
    /**
     * Register the given listeners. Any previously-bound set is released first, so
     * rebinding never accumulates duplicates on the same targets.
     */
    bind(bindings) {
        this.unbind();
        for (const binding of bindings) {
            binding.target.addEventListener(binding.type, binding.listener, binding.options);
            this._bindings.push(binding);
        }
    }
    /**
     * Release every listener this owner registered. Idempotent: a second call is a
     * no-op because the registry is cleared.
     */
    unbind() {
        if (this._bindings.length === 0)
            return;
        const bound = this._bindings;
        this._bindings = [];
        for (const binding of bound) {
            binding.target.removeEventListener(binding.type, binding.listener, binding.options);
        }
    }
}

/**
 * W1-R9C — Configuration & attribute lifecycle coordination.
 *
 * Single explicit owner of *when* the component reconciles its presentation
 * after configuration and observed-attribute changes:
 *
 *  - `reconcileConfiguration()` runs the ordered, connection-aware sequence of
 *    sync steps that follow a config merge/validation.
 *  - `handleObservedAttribute()` resolves an observed-attribute change to the
 *    reconciliation steps it requires.
 *
 * It owns the ORDER and the connected/disconnected branching — the coordination
 * — and nothing about what each step does. Every step is a narrow delegate
 * supplied by the component; the coordinator never receives the component
 * instance and never reads config, engine, registry or render state itself.
 *
 * Interaction model preserved: the step order equals the historical inline
 * order in `updateConfig`, and the attribute mapping equals the historical
 * `attributeChangedCallback` branches, so behaviour is unchanged; only the
 * orchestration is factored out of the component.
 */
/**
 * Ordered reconciliation owner for configuration and observed-attribute changes.
 */
class ConfigurationLifecycleCoordinator {
    constructor(steps, handlers, isConnected) {
        this.steps = steps;
        this.handlers = handlers;
        this.isConnected = isConnected;
    }
    /**
     * Run every step in declaration order, honouring each step's connection scope.
     * This reproduces the historical inline reconciliation sequence exactly.
     */
    reconcileConfiguration() {
        const connected = this.isConnected();
        for (const step of this.steps) {
            if (step.scope === 'connected' && !connected)
                continue;
            if (step.scope === 'disconnected' && connected)
                continue;
            step.run();
        }
    }
    /**
     * Apply the reconciliation required by a single observed-attribute change.
     * Returns `true` if the attribute is observed by this coordinator. Reproduces
     * the historical `attributeChangedCallback` branch order exactly.
     */
    handleObservedAttribute(name) {
        if (name === 'style' || name === 'class' || name === 'dir') {
            if (this.isConnected())
                this.handlers.syncArrowContainerFlowState();
            return true;
        }
        if (name === 'aria-busy') {
            this.handlers.syncListboxAccessibility();
            return true;
        }
        if (name !== 'aria-label' && name !== 'aria-description')
            return false;
        this.handlers.syncComboboxAccessibility();
        if (name === 'aria-label')
            this.handlers.syncListboxAccessibility();
        return true;
    }
}

/**
 * W1-R10A — Component structure & DOM reference ownership.
 *
 * Narrow browser-platform boundary that owns the *static structural* skeleton of
 * the EnhancedSelect shadow DOM and the acquisition of the structural element
 * references. It is the sole constructor of:
 *
 *   - the container / input-container / input-content / input hierarchy,
 *   - the dropdown + options container,
 *   - the selected-label tooltip + its offscreen text-measure element,
 *   - the arrow container (with its slotchange semantics),
 *   - the clear control button + icon,
 *   - the offscreen live region and error description,
 *   - the local stylesheet injection.
 *
 * It owns ONLY element construction, the fixed assembly order, the `aria-owns`
 * relationship, and the stylesheet insertion. It returns a typed
 * `StructuralRefs` contract so the component keeps a *single authoritative*
 * reference to each element (no duplicated query/creation).
 *
 * It explicitly does NOT own:
 *   - configuration/state reconciliation of those elements (config-classes,
 *     multi-select sizing, clear-control visibility) — those are behavioural and
 *     stay in the component (`_syncInputContainerMode`, `_syncClearControlState`,
 *     etc.),
 *   - option realization (OptionRealizer) or group headers (dom-realizer),
 *   - popup visual lifecycle (PopupPresentation),
 *   - virtualization spacers/window (GuardedVirtualizationController),
 *   - style *mirroring* (GlobalStyleMirroring) — only the local stylesheet is
 *     injected here.
 *
 * The module never receives the EnhancedSelect instance; every input is an
 * explicit construction primitive, following the `dom-realizer.ts` precedent.
 */
/** Shell-like input style keys routed to `.input-container` (single control look). */
const INPUT_SHELL_STYLE_KEYS = [
    'background',
    'backgroundColor',
    'border',
    'borderColor',
    'borderStyle',
    'borderWidth',
    'borderRadius',
    'boxShadow',
    'padding',
    'height',
    'minHeight',
    'maxHeight',
];
const OFFSCREEN_STYLE = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0;';
/**
 * Build the static component structure. Pure construction: deterministic given
 * the config, no reconciliation, no state, no engine access.
 */
function buildStructure(config, onArrowSlotChange, mirroredStylesScopeClass) {
    const parts = {};
    parts.container = createContainer(config);
    parts.inputContainer = createInputContainer(config);
    parts.inputContent = createInputContent();
    parts.input = createInput(config);
    parts.selectedLabelTooltip = createSelectedLabelTooltip(config.uniqueId);
    parts.selectedLabelTooltipTextMeasure = createSelectedLabelTooltipTextMeasure();
    parts.arrowContainer = createArrowContainer(onArrowSlotChange);
    parts.clearControl = createClearControl(config);
    parts.clearControlIcon = parts.clearControl.querySelector('.clear-control-icon');
    parts.dropdown = createDropdown(config);
    parts.optionsContainer = createOptionsContainer(mirroredStylesScopeClass);
    parts.liveRegion = createLiveRegion();
    parts.errorDescription = createErrorDescription(config.uniqueId);
    return parts;
}
/**
 * Assemble the created structure into its fixed shadow hierarchy and wire the
 * listbox `aria-owns` relationship. Separated from construction so the caller
 * can interleave the stylesheet injection (which must precede assembly) without
 * the structure module owning style config.
 */
function assembleStructure(shadow, refs, uniqueId) {
    refs.inputContent.appendChild(refs.input);
    refs.inputContainer.appendChild(refs.inputContent);
    refs.inputContainer.appendChild(refs.clearControl);
    refs.inputContainer.appendChild(refs.arrowContainer);
    refs.container.appendChild(refs.inputContainer);
    refs.dropdown.appendChild(refs.optionsContainer);
    refs.container.appendChild(refs.dropdown);
    shadow.appendChild(refs.container);
    shadow.appendChild(refs.liveRegion);
    shadow.appendChild(refs.errorDescription);
    shadow.appendChild(refs.selectedLabelTooltip);
    shadow.appendChild(refs.selectedLabelTooltipTextMeasure);
    // Set the listbox id contract and the input → listbox ownership relationship.
    const listboxId = `${uniqueId}-listbox`;
    refs.dropdown.id = listboxId;
    refs.input.setAttribute('aria-owns', listboxId);
}
function createContainer(config) {
    const container = document.createElement('div');
    container.className = 'select-container';
    if (config.styles.classNames?.container) {
        container.className += ' ' + config.styles.classNames.container;
    }
    if (config.styles.container) {
        Object.assign(container.style, config.styles.container);
    }
    return container;
}
function createInputContainer(config) {
    const container = document.createElement('div');
    container.className = 'input-container';
    container.setAttribute('part', 'button');
    const inputStyles = config.styles.input;
    if (inputStyles && !config.styles.container) {
        for (const key of INPUT_SHELL_STYLE_KEYS) {
            const value = inputStyles[key];
            if (value != null && value !== '') {
                container.style[key] = value;
            }
        }
    }
    return container;
}
function createInputContent() {
    const content = document.createElement('div');
    content.className = 'input-content';
    return content;
}
function createInput(config) {
    const input = document.createElement('input');
    input.setAttribute('part', 'input');
    input.type = 'text';
    input.className = 'select-input';
    input.id = `${config.uniqueId}-input`;
    input.placeholder = config.placeholder || 'Select an option...';
    input.disabled = !config.enabled;
    input.readOnly = !config.searchable;
    // Direct inline reset so the input is only the writable text layer; the
    // `.input-container` remains the sole visible control shell.
    input.style.all = 'unset';
    input.style.display = 'block';
    input.style.flex = '1 1 auto';
    input.style.width = '100%';
    input.style.maxWidth = '100%';
    input.style.minWidth = '0';
    input.style.minInlineSize = '0';
    input.style.minHeight = '0';
    input.style.padding = '0';
    input.style.margin = '0';
    input.style.border = '0';
    input.style.background = 'transparent';
    input.style.boxSizing = 'border-box';
    input.style.outline = 'none';
    input.style.font = 'inherit';
    input.style.fontFamily = 'inherit';
    input.style.lineHeight = 'inherit';
    input.style.color = 'inherit';
    input.style.alignSelf = 'center';
    input.style.appearance = 'none';
    input.style.webkitAppearance = 'none';
    input.style.boxShadow = 'none';
    input.style.borderRadius = '0';
    input.style.overflow = 'hidden';
    input.style.textOverflow = 'ellipsis';
    input.style.whiteSpace = 'nowrap';
    input.style.cursor = config.searchable ? 'text' : 'default';
    // Update readonly when input is focused if searchable.
    input.addEventListener('focus', () => {
        if (config.searchable) {
            input.readOnly = false;
        }
    });
    if (config.styles.classNames?.input) {
        input.className += ' ' + config.styles.classNames.input;
    }
    if (config.styles.input) {
        const inputStyles = { ...config.styles.input };
        // Route shell-like styling to .input-container so the control appears as a
        // single styled input instead of two visually separate layers.
        delete inputStyles.background;
        delete inputStyles.backgroundColor;
        delete inputStyles.border;
        delete inputStyles.borderColor;
        delete inputStyles.borderStyle;
        delete inputStyles.borderWidth;
        delete inputStyles.borderRadius;
        delete inputStyles.boxShadow;
        delete inputStyles.padding;
        delete inputStyles.height;
        delete inputStyles.minHeight;
        delete inputStyles.maxHeight;
        Object.assign(input.style, inputStyles);
    }
    input.setAttribute('aria-haspopup', 'listbox');
    return input;
}
function createSelectedLabelTooltip(uniqueId) {
    const tooltip = document.createElement('div');
    tooltip.id = `${uniqueId}-selected-label-tooltip`;
    tooltip.className = 'selected-label-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    return tooltip;
}
function createSelectedLabelTooltipTextMeasure() {
    const measure = document.createElement('span');
    measure.setAttribute('aria-hidden', 'true');
    measure.dataset.selectInternal = 'tooltip-measure';
    measure.style.cssText = [
        'all: initial',
        'position: fixed',
        'left: -100000px',
        'top: 0',
        'display: inline-block',
        'width: max-content',
        'height: auto',
        'padding: 0',
        'margin: 0',
        'border: 0',
        'white-space: pre',
        'visibility: hidden',
        'pointer-events: none',
    ].join(';');
    return measure;
}
function createArrowContainer(onArrowSlotChange) {
    const container = document.createElement('div');
    container.className = 'dropdown-arrow-container';
    container.innerHTML = `
      <slot name="arrow">
        <svg class="dropdown-arrow" part="arrow" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </slot>
    `;
    const slot = container.querySelector('slot[name="arrow"]');
    slot?.addEventListener('slotchange', () => {
        // Do not flatten: flattening can expose the built-in SVG fallback as an
        // assigned element after the last custom arrow is removed.
        onArrowSlotChange(slot.assignedElements().length > 0);
    });
    return container;
}
function createClearControl(config) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'clear-control-button';
    button.setAttribute('part', 'clear-button');
    const icon = document.createElement('span');
    icon.className = 'clear-control-icon';
    icon.setAttribute('part', 'clear-icon');
    // Use config icon if provided, otherwise default SVG.
    if (config.clearControl.icon) {
        icon.textContent = config.clearControl.icon;
    }
    else {
        icon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    button.setAttribute('aria-label', config.clearControl.ariaLabel || 'Clear selection and search');
    button.appendChild(icon);
    return button;
}
function createDropdown(config) {
    const dropdown = document.createElement('div');
    dropdown.className = 'select-dropdown';
    dropdown.setAttribute('part', 'listbox');
    dropdown.style.display = 'none';
    if (config.styles.classNames?.dropdown) {
        dropdown.className += ' ' + config.styles.classNames.dropdown;
    }
    return dropdown;
}
function createOptionsContainer(mirroredStylesScopeClass) {
    const container = document.createElement('div');
    container.className = `options-container ${mirroredStylesScopeClass}`;
    return container;
}
function createLiveRegion() {
    const liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.style.cssText = OFFSCREEN_STYLE;
    return liveRegion;
}
function createErrorDescription(uniqueId) {
    const description = document.createElement('div');
    description.id = `${uniqueId}-error`;
    description.style.cssText = OFFSCREEN_STYLE;
    return description;
}

/**
 * W1-R10B — Selected-value (chip) presentation ownership.
 *
 * Narrow presentation boundary that owns the *DOM realization* of the
 * multi-select chip/badge presentation and the *presentation-specific resource
 * lifetime* of chip exit animations. It is a presenter, not a selection
 * authority: it never owns selected identity/records or a selection state
 * machine. The component supplies the already-projected entries (derived from
 * the engine + `SelectedRecordCache` via R3/R6C) and every cross-cutting effect
 * (label lookup, class maps, remove handling, icon rendering) as explicit
 * callbacks.
 *
 * Two pure planning helpers are also exported so the deterministic decisions
 * (what to mount/exit/reorder; whether the placeholder is visible) can be
 * reasoned about and tested without any DOM:
 *
 *   - `planChipRender(currentKeys, desiredKeys)`
 *   - `deriveMultiSelectPlaceholder(input)`
 *
 * The presenter owns exactly the per-chip DOM elements and the exit
 * timers/animations. It does NOT own:
 *   - the selected-value scroll generation (`_latestChipScroll*`) — the
 *     component owns it (interaction/scroll execution),
 *   - focus restoration/movement between chips and the input (interaction
 *     execution — stays in the component, invoked via `beforeBeginExit`),
 *   - the placeholder input element itself (structure owner R10A).
 *
 * W1-R12A: this presenter ALSO owns the selected-label tooltip state machine
 * (trigger tracking, show/hide/dismiss, deferred hide, resize observation,
 * measurement scheduling, and aria-describedby sync). The component supplies
 * the DOM refs and pure resolvers/measurement via `ChipPresenterEffects`; the
 * former R10B deferral ("selected-label tooltip owner behaviour") is resolved.
 */
/**
 * Deterministic chip render plan. Pure: depends only on the currently-mounted
 * key order and the desired (projected) key order.
 */
// ---- W1-R19C.6: keyframe materialisation helpers -------------------------
//
// These pure-ish helpers turn an authored `@keyframes` rule + an element's
// computed style into WAAPI `Keyframe` objects / timing values. They exist so
// the chip presenter can own the enter/exit animation lifecycle deterministically
// on every engine (see ChipPresenter's class doc).
/** Split a comma-separated computed animation list at top level (ignores commas inside parentheses, e.g. cubic-bezier()). */
function splitTopLevelList(value) {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const char of value) {
        if (char === '(')
            depth += 1;
        else if (char === ')')
            depth = Math.max(0, depth - 1);
        if (char === ',' && depth === 0) {
            parts.push(current.trim());
            current = '';
        }
        else {
            current += char;
        }
    }
    if (current.trim() || parts.length === 0)
        parts.push(current.trim());
    return parts;
}
/** Parse a CSS time (`300ms`, `0.3s`) into milliseconds; defaults to 0. */
function parseTimeMs(value) {
    const trimmed = value.trim();
    if (!trimmed)
        return 0;
    if (trimmed.endsWith('ms'))
        return Number.parseFloat(trimmed);
    if (trimmed.endsWith('s'))
        return Number.parseFloat(trimmed) * 1000;
    const numeric = Number.parseFloat(trimmed);
    return Number.isFinite(numeric) ? numeric : 0;
}
/** Parse a CSS `animation-iteration-count` value (`infinite` or a number) for WAAPI. */
function parseIterations(value) {
    const trimmed = value.trim();
    if (!trimmed || trimmed === 'infinite')
        return trimmed === 'infinite' ? Infinity : 1;
    const numeric = Number.parseFloat(trimmed);
    return Number.isFinite(numeric) ? numeric : 1;
}
/**
 * Locate the `@keyframes` rule `name` and return its `cssText`. Searched first in
 * the badge's owning root (ShadowRoot: the built-in `badgeEnter`/`badgeExit`),
 * then in `document.styleSheets` (consumer rules). Returns null when absent.
 */
function findKeyframesCssText(name, root) {
    // CSSRule.KEYFRAMES_RULE === 7. Compare by numeric type rather than the
    // `CSSKeyframesRule` global, which is not defined in every environment
    // (e.g. jsdom exposes the rule object but not the global constructor).
    const KEYFRAMES_RULE = 7;
    const fromSheet = (sheet) => {
        try {
            for (const rule of Array.from(sheet.cssRules)) {
                if (rule.type === KEYFRAMES_RULE && rule.name === name) {
                    return rule.cssText;
                }
            }
        }
        catch {
            // Cross-origin / unreadable sheet — skip.
        }
        return null;
    };
    const rootSheet = root.styleSheets;
    if (rootSheet) {
        for (const sheet of Array.from(rootSheet)) {
            const found = fromSheet(sheet);
            if (found)
                return found;
        }
    }
    // Consumer-authored `@keyframes` live in the document stylesheets. This must
    // be searched even when `root` is a ShadowRoot (a ShadowRoot also exposes a
    // `styleSheets` property, so keying off `root.styleSheets` alone would never
    // look at the document).
    const documentSheets = typeof document !== 'undefined' ? document.styleSheets : undefined;
    if (documentSheets) {
        for (const sheet of Array.from(documentSheets)) {
            const found = fromSheet(sheet);
            if (found)
                return found;
        }
    }
    return null;
}
/** Resolve `var(--x, fallback)` occurrences in a declaration value from the element's computed style. */
function resolveCssVars(value, computed) {
    return value.replace(/var\(\s*(--[^,\s)]+)\s*(?:,\s*([^)]*))?\)/g, (_match, prop, fallback) => {
        const resolved = computed.getPropertyValue(prop).trim();
        if (resolved)
            return resolved;
        return fallback !== undefined ? fallback.trim() : '';
    });
}
/** Convert a CSS declaration property name (kebab-case) to the WAAPI camelCase key. */
function toCamelCaseProperty(prop) {
    return prop.replace(/-([a-z])/g, (_m, letter) => letter.toUpperCase());
}
/**
 * Materialise an `@keyframes` rule's `cssText` into WAAPI `Keyframe` objects,
 * resolving `var()` against the element (so custom-property-driven keyframes run
 * with the same values the CSS engine would have used).
 */
function materializeKeyframes(cssText, computed) {
    const body = cssText.slice(cssText.indexOf('{') + 1, cssText.lastIndexOf('}'));
    const keyframes = [];
    const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
    let block;
    while ((block = blockPattern.exec(body)) !== null) {
        const selector = block[1].trim();
        const declarations = block[2];
        const offset = selector === 'from'
            ? 0
            : selector === 'to'
                ? 1
                : Number.parseFloat(selector.replace('%', '')) / 100;
        const frame = { offset: String(Number.isFinite(offset) ? offset : 0) };
        for (const decl of declarations.split(';')) {
            const colon = decl.indexOf(':');
            if (colon < 0)
                continue;
            const prop = decl.slice(0, colon).trim();
            if (!prop)
                continue;
            const rawValue = decl.slice(colon + 1).trim();
            const value = resolveCssVars(rawValue, computed);
            if (value)
                frame[toCamelCaseProperty(prop)] = value;
        }
        keyframes.push(frame);
    }
    return keyframes;
}
/**
 * Owns chip DOM realization and the chip exit-animation resource lifetime.
 *
 * W1-R19C.6 (Option A): the chip enter/badge enter/exit animations are driven by
 * the presenter itself via the Web Animations API rather than relying on the
 * engine to spontaneously run an *outer-tree* `::part(chip)` / `::part(chip-exiting)`
 * CSS animation on a shadow-internal element. Empirical behaviour of that
 * engine-driven animation is non-portable:
 *
 *   - Chromium creates a projected `::part()` animation on a shadow-internal
 *     element "pending" and commits it non-deterministically — an unrelated
 *     `updateConfig`/`setItems` issued before the first committed frame
 *     re-commits it (a user-visible replay), and the `::part(chip-exiting)`
 *     animation of an exiting chip is *never* instantiated into `getAnimations()`.
 *   - Firefox instantiates the projected exit animation but re-instantiates it
 *     after `cancel()` on the next style recalculation.
 *
 * Such an outer-tree `::part()` rule also outranks a normal inline style, so the
 * only deterministic way to own the lifecycle is to (a) read the *declared*
 * animation, (b) suppress the engine animation with an inline
 * `animation: none !important`, and (c) run a presenter-owned WAAPI animation
 * materialised from the authored `@keyframes`. The presenter:
 *
 *   1. reads the *declared* animation list (computed `animation-*` longhands) on
 *      the badge for the part it is currently presenting, *before* suppressing,
 *   2. for each declared animation resolves its `@keyframes` — first from the
 *      badge's owning `ShadowRoot` stylesheets (the built-in `badgeEnter` /
 *      `badgeExit` live there), then from `document.styleSheets` (consumer
 *      rules) — and materialises the keyframes into WAAPI `Keyframe` objects
 *      (resolving `var()` against the badge's computed custom properties),
 *   3. suppresses the declarative engine animation with
 *      `animation: none !important` and cancels any already-instantiated engine
 *      animation of the same names, then
 *   4. creates one presenter-owned `Animation` per declared animation via
 *      `element.animate(...)`.
 *
 * The owned animations are created exactly once per badge entrance (or per
 * exit), are never re-created by an unrelated render, and their `finished`
 * promises drive removal. When no animation is declared the chip simply
 * appears/disappears without motion. Consumers keep authoring plain
 * `::part(chip)` / `::part(chip-exiting)` CSS (and the `--select-badge-*-animation`
 * tokens); the built-in `badgeEnter`/`badgeExit` keyframes are materialised the
 * same way. Suppressing the engine animation is the key that makes the lifecycle
 * deterministic on every engine: the sole animation driving the chip is the one
 * the presenter created, so nothing can replay it.
 */
class ChipPresenter {
    constructor(effects) {
        this.effects = effects;
        this.elements = new Map();
        this.exitStates = new Map();
        // W1-R19C.6: presenter-owned enter animation per badge (created once on mount,
        // never re-created by an unrelated render). Keyed by element via WeakMap so a
        // removed badge's entry leaks nothing.
        this.enterAnimations = new WeakMap();
        // W1-R19C.6: every presenter-owned Animation per badge (enter + exit), so
        // teardown can cancel them all and `ownDeclaredAnimations` never observes its
        // own output.
        this.ownedAnimations = new WeakMap();
        // W1-R12A: selected-label tooltip state machine. The presenter owns which
        // trigger is showing, pointer/focus tracking, dismissal, the hide timer, the
        // measurement frame and the resize observation lifecycle. Resolution/measure
        // and DOM access are injected (they need input/content/layout context).
        this.tooltipTrigger = null;
        this.tooltipPointerTrigger = null;
        this.tooltipFocusTrigger = null;
        this.tooltipPointerInside = false;
        this.tooltipDismissedTrigger = null;
        this.tooltipHideTimer = null;
        this.tooltipResizeObserver = null;
        this.tooltipMeasureFrame = null;
    }
    /**
     * Number of chips currently in an exit period. Observable invariant used to
     * confirm no exit resources leak when the host disconnects or the selection
     * mode changes. Read-only; the presenter owns the exit-state lifetime.
     */
    get pendingExitCount() {
        return this.exitStates.size;
    }
    /** Active chip badges (excludes exiting / inert) in current DOM order. */
    getActiveBadges(content) {
        return Array.from(content.querySelectorAll('.selection-badge')).filter((badge) => badge.dataset.motion !== 'exiting' && !badge.hasAttribute('inert'));
    }
    /** Active chip remove buttons (enabled only) in current DOM order. */
    getActiveRemoveButtons(content) {
        return this.getActiveBadges(content)
            .map((badge) => badge.querySelector('[part="chip-remove"]'))
            .filter((button) => button !== null && !button.disabled);
    }
    /** Badge currently presenting a logical key (active or exiting), if any. */
    getBadge(key) {
        return this.elements.get(key);
    }
    /** Key for a mounted badge (active or exiting), if any. */
    keyForBadge(badge) {
        for (const [key, candidate] of this.elements) {
            if (candidate === badge)
                return key;
        }
        return null;
    }
    /** Mounted key order as it appears in the DOM (active chips only). */
    mountedOrder(content) {
        return this.getActiveBadges(content)
            .map((badge) => this.keyForBadge(badge))
            .filter((key) => key !== null);
    }
    /**
     * Remove all chip DOM and cancel all exit resources. Does NOT touch tooltip
     * or placeholder state: those are component-owned and handled by the caller.
     */
    clear(content) {
        for (const state of this.exitStates.values()) {
            window.clearTimeout(state.timer);
        }
        for (const badge of this.elements.values()) {
            badge.removeAttribute('inert');
            // Cancels every presenter-owned animation for the badge (enter + exit),
            // so the explicit exit-period cancel is not repeated here.
            this.cancelOwnedAnimations(badge);
            badge.remove();
        }
        // Any lingering '.selection-badge' not tracked in `elements` (already
        // detached but referenced by an exit state) is removed defensively.
        content
            .querySelectorAll('.selection-badge')
            .forEach((badge) => badge.remove());
        this.exitStates.clear();
        this.elements.clear();
    }
    /**
     * Render the desired entries: mount new, update existing, begin exit for the
     * removed, and reorder active badges when the desired order changed.
     */
    render(content, input, entries) {
        const desiredKeys = entries.map((entry) => entry.key);
        const desiredSet = new Set(desiredKeys);
        for (const { key, index, item } of entries) {
            let badge = this.elements.get(key);
            if (!badge)
                badge = this.createChip(key);
            this.cancelExit(key, badge);
            this.updateChip(key, index, item, badge);
        }
        for (const [key, badge] of this.elements) {
            if (!desiredSet.has(key))
                this.beginExit(key, badge);
        }
        // Do not move chips merely because another chip entered its exit period:
        // that keeps an exiting chip in its original layout slot while the active
        // sequence stays correct. Reorder only when the active order differs from
        // the desired order.
        const desiredBadges = entries
            .map(({ key }) => this.elements.get(key))
            .filter((badge) => badge !== undefined);
        const currentBadges = this.getActiveBadges(content);
        const orderChanged = desiredBadges.length !== currentBadges.length
            || desiredBadges.some((badge, position) => badge !== currentBadges[position]);
        if (orderChanged) {
            let nextSibling = input;
            for (let position = desiredBadges.length - 1; position >= 0; position -= 1) {
                const badge = desiredBadges[position];
                if (badge.nextSibling !== nextSibling)
                    content.insertBefore(badge, nextSibling);
                nextSibling = badge;
            }
        }
        // W1-R19C.6 (Option A): project the declared enter animation on each
        // newly-installed chip into a single presenter-owned WAAPI animation. Only
        // chips with no owned enter animation yet are started; an unrelated render
        // never re-creates it, so the animation runs exactly once and cannot replay.
        for (const badge of desiredBadges) {
            if (badge.dataset.motion === 'exiting')
                continue;
            if (this.enterAnimations.has(badge))
                continue;
            this.startOwnedEnterAnimation(badge);
        }
        this.effects.onAfterRender(content, input);
    }
    createChip(key) {
        const badge = document.createElement('span');
        badge.className = 'selection-badge';
        badge.setAttribute('part', 'chip');
        const label = document.createElement('span');
        label.className = 'selection-badge-label';
        label.setAttribute('part', 'chip-label');
        this.effects.onLabelCreated(label, key);
        badge.appendChild(label);
        this.elements.set(key, badge);
        return badge;
    }
    updateChip(key, index, item, badge) {
        const labelText = this.effects.getLabel(item);
        const classNames = this.effects.classNames();
        badge.className = 'selection-badge';
        if (classNames.badge)
            badge.classList.add(...classNames.badge.split(' ').filter(Boolean));
        badge.setAttribute('part', 'chip');
        badge.removeAttribute('aria-hidden');
        badge.removeAttribute('inert');
        badge.removeAttribute('data-motion');
        const label = badge.querySelector('.selection-badge-label');
        label.className = 'selection-badge-label';
        if (classNames.badgeLabel)
            label.classList.add(...classNames.badgeLabel.split(' ').filter(Boolean));
        label.textContent = labelText;
        this.effects.onLabelCreated(label, key);
        if (!this.effects.showRemoveButton()) {
            badge.querySelector('[part="chip-remove"]')?.remove();
            return;
        }
        let removeButton = badge.querySelector('[part="chip-remove"]');
        if (!removeButton) {
            removeButton = document.createElement('button');
            removeButton.type = 'button';
            removeButton.addEventListener('pointerdown', (event) => {
                event.stopPropagation();
                event.preventDefault();
            });
            removeButton.addEventListener('click', (event) => {
                event.stopPropagation();
                event.preventDefault();
                this.effects.onRemove(index, key);
            });
            const removeIcon = document.createElement('span');
            removeIcon.className = 'badge-remove-icon';
            removeIcon.setAttribute('part', 'chip-remove-icon');
            removeButton.appendChild(removeIcon);
            badge.appendChild(removeButton);
        }
        removeButton.className = 'badge-remove';
        if (classNames.removeButton)
            removeButton.classList.add(...classNames.removeButton.split(' ').filter(Boolean));
        if (classNames.badgeRemove)
            removeButton.classList.add(...classNames.badgeRemove.split(' ').filter(Boolean));
        removeButton.setAttribute('part', 'chip-remove');
        removeButton.setAttribute('aria-label', `Remove ${labelText}`);
        removeButton.disabled = false;
        const removeIcon = removeButton.querySelector('[part="chip-remove-icon"]');
        removeIcon.className = 'badge-remove-icon';
        if (classNames.badgeRemoveIcon)
            removeIcon.classList.add(...classNames.badgeRemoveIcon.split(' ').filter(Boolean));
        this.effects.setIconContent(removeIcon, this.effects.removeButtonIcon(), '×');
    }
    cancelExit(key, badge) {
        const state = this.exitStates.get(key);
        if (!state || state.badge !== badge)
            return;
        window.clearTimeout(state.timer);
        this.exitStates.delete(key);
        badge.removeAttribute('data-motion');
        badge.removeAttribute('aria-hidden');
        badge.removeAttribute('inert');
        badge.setAttribute('part', 'chip');
        const removeButton = badge.querySelector('[part="chip-remove"]');
        if (removeButton)
            removeButton.disabled = false;
        // W1-R19C.6: the badge is active again — its exit (and stale enter) owned
        // animations are cancelled and dropped here so the render loop starts a
        // fresh owned enter animation for it. (`cancelOwnedAnimations` cancels the
        // exit animations, so they are not cancelled twice.)
        this.cancelOwnedAnimations(badge);
    }
    beginExit(key, badge) {
        if (this.exitStates.has(key))
            return;
        this.effects.moveFocusOutOfChip(badge);
        const label = badge.querySelector('.selection-badge-label');
        if (label) {
            this.effects.onExitBeginLabel(label);
            label.tabIndex = -1;
        }
        badge.dataset.motion = 'exiting';
        badge.setAttribute('aria-hidden', 'true');
        badge.setAttribute('inert', '');
        badge.setAttribute('part', 'chip-exiting');
        const removeButton = badge.querySelector('[part="chip-remove"]');
        if (removeButton)
            removeButton.disabled = true;
        // W1-R19C.6: stop the active-state enter animation; the exiting part's
        // animations are owned below.
        this.cancelOwnedAnimations(badge);
        // Force style resolution after the exiting part is exposed so the computed
        // animation-name reflects the `::part(chip-exiting)` rule.
        badge.getBoundingClientRect();
        // Project the declared exit animation(s) into presenter-owned WAAPI
        // animations so the lifecycle is deterministic (no pending/commit replay).
        const animations = this.ownDeclaredAnimations(badge);
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        if (reducedMotion || animations.length === 0) {
            animations.forEach((animation) => animation.cancel());
            badge.removeAttribute('data-motion');
            this.exitStates.set(key, { badge, timer: 0 });
            this.finishExit(key, badge);
            return;
        }
        const endTimes = animations.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0));
        const maxEndTime = Math.max(0, ...endTimes);
        const fallbackDelay = Math.min(Number.isFinite(maxEndTime) ? maxEndTime + 100 : 1000, 5000);
        const timer = window.setTimeout(() => this.finishExit(key, badge), fallbackDelay);
        this.exitStates.set(key, { badge, timer });
        void Promise.allSettled(animations.map((animation) => animation.finished))
            .then(() => this.finishExit(key, badge));
    }
    /**
     * W1-R19C.6 (Option A): start a presenter-owned enter animation for a newly
     * mounted chip. Idempotent per badge — once owned animations exist for the
     * badge an unrelated render never calls this again, so the enter animation
     * runs exactly once and cannot replay.
     */
    startOwnedEnterAnimation(badge) {
        const animations = this.ownDeclaredAnimations(badge);
        // Record even an empty set so the render loop does not retry each render;
        // a chip with no declared animation simply appears without motion.
        this.enterAnimations.set(badge, animations);
    }
    /** Cancel and forget any presenter-owned animation for a badge. */
    cancelOwnedAnimations(badge) {
        const owned = this.ownedAnimations.get(badge);
        if (owned)
            owned.forEach((animation) => animation.cancel());
        this.ownedAnimations.delete(badge);
        this.enterAnimations.delete(badge);
        // Restore the declarative animation so a re-mounted / reselect-ed chip again
        // presents its authored enter animation (which is then re-owned on render).
        badge.style.removeProperty('animation');
    }
    /**
     * Read the animations *declared* on a badge for the part it is currently
     * presenting (computed `animation-*` longhands) and re-run each one as a
     * presenter-owned WAAPI `Animation`, materialised from the authored
     * `@keyframes`. The engine's own declarative animation is suppressed first
     * (inline `animation: none !important`, which outranks the outer-tree
     * `::part()` rule) and any already-instantiated engine animation of the same
     * names is cancelled, so the presenter-owned animations are the sole
     * animations on the badge — they cannot be replayed by an unrelated render.
     *
     * Returns the owned animations (possibly empty when nothing animatable is
     * declared, e.g. `animation: none`).
     */
    ownDeclaredAnimations(badge) {
        // `Element.animate` is required to own the lifecycle; without it fall back
        // to the declarative CSS animation (best effort, e.g. very old engines).
        if (typeof badge.animate !== 'function')
            return [];
        const computed = getComputedStyle(badge);
        const names = splitTopLevelList(computed.animationName).filter((name) => name && name !== 'none');
        if (names.length === 0)
            return [];
        const durations = splitTopLevelList(computed.animationDuration);
        const easings = splitTopLevelList(computed.animationTimingFunction);
        const delays = splitTopLevelList(computed.animationDelay);
        const iterationCounts = splitTopLevelList(computed.animationIterationCount);
        const directions = splitTopLevelList(computed.animationDirection);
        const fillModes = splitTopLevelList(computed.animationFillMode);
        const root = badge.getRootNode();
        // Suppress the engine's declarative animation before creating owned ones.
        // The inline `!important` is required because an outer-tree `::part()` rule
        // outranks a normal inline style; without it Firefox re-instantiates the
        // cancelled CSS animation on the next style recalc.
        badge.style.setProperty('animation', 'none', 'important');
        // Cancel any engine animation already instantiated for these names (Firefox
        // may have created one for the projected `::part()` rule) so only the
        // presenter-owned animations remain on the badge.
        if (typeof badge.getAnimations === 'function') {
            const declared = new Set(names);
            for (const animation of badge.getAnimations()) {
                const name = animation.animationName;
                if (typeof name === 'string' && declared.has(name))
                    animation.cancel();
            }
        }
        const owned = [];
        names.forEach((name, index) => {
            const cssText = findKeyframesCssText(name, root);
            if (!cssText)
                return;
            const keyframes = materializeKeyframes(cssText, computed);
            if (keyframes.length === 0)
                return;
            const pick = (list, fallback) => (list.length ? list[index % list.length] : fallback);
            const timing = {
                duration: parseTimeMs(pick(durations, '0s')),
                easing: pick(easings, 'linear'),
                delay: parseTimeMs(pick(delays, '0s')),
                iterations: parseIterations(pick(iterationCounts, '1')),
                direction: pick(directions, 'normal'),
                fill: pick(fillModes, 'none'),
            };
            owned.push(badge.animate(keyframes, timing));
        });
        if (owned.length > 0) {
            let set = this.ownedAnimations.get(badge);
            if (!set) {
                set = new Set();
                this.ownedAnimations.set(badge, set);
            }
            owned.forEach((animation) => set.add(animation));
        }
        return owned;
    }
    finishExit(key, expected) {
        const state = this.exitStates.get(key);
        if (!state || state.badge !== expected)
            return;
        window.clearTimeout(state.timer);
        this.exitStates.delete(key);
        // `cancelOwnedAnimations` cancels every presenter-owned animation for the
        // badge (the exit animations are owned), so they are cancelled exactly once.
        this.elements.delete(key);
        // #142: let the component reserve the chip's width before it leaves layout.
        this.effects.beforeChipRemoved?.(expected);
        expected.remove();
        this.cancelOwnedAnimations(expected);
        if (this.effects.isConnected())
            this.effects.onExitFinished();
    }
    // ---- W1-R12A: selected-label tooltip -----------------------------------
    /** Hidden tooltip popover element (owned by the structure builder). */
    get tooltip() { return this.effects.tooltipElement(); }
    /** True while a tooltip trigger is currently active. */
    get hasActiveTooltip() { return this.tooltipTrigger !== null; }
    /** The element currently owning the tooltip description, if any. */
    get activeTooltipTrigger() { return this.tooltipTrigger; }
    triggerFromTarget(target) {
        if (!(target instanceof HTMLElement))
            return null;
        const input = this.effects.input();
        if (target === input)
            return target;
        const label = target.closest('.selection-badge-label');
        return label && this.effects.inputContent().contains(label) ? label : null;
    }
    handlePointerOver(event) {
        const target = event.target;
        if (target?.closest('.selected-label-tooltip') === this.tooltip) {
            this.tooltipPointerInside = true;
            this.clearHideTimer();
            return;
        }
        const trigger = this.triggerFromTarget(target);
        if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget)))
            return;
        this.tooltipPointerTrigger = trigger;
        this.tooltipDismissedTrigger = null;
        this.show(trigger);
    }
    handlePointerOut(event) {
        const target = event.target;
        if (target === this.tooltip || this.tooltip.contains(target)) {
            if (event.relatedTarget instanceof Node && this.tooltip.contains(event.relatedTarget))
                return;
            this.tooltipPointerInside = false;
            this.scheduleHide();
            return;
        }
        const trigger = this.triggerFromTarget(target);
        if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget)))
            return;
        if (this.tooltipPointerTrigger === trigger) {
            this.tooltipPointerTrigger = null;
            if (this.tooltipDismissedTrigger === trigger) {
                this.tooltipDismissedTrigger = null;
            }
        }
        if (event.relatedTarget === this.tooltip) {
            this.tooltipPointerInside = true;
            this.clearHideTimer();
            return;
        }
        this.scheduleHide();
    }
    handleFocusIn(event) {
        const trigger = this.triggerFromTarget(event.target);
        if (!trigger)
            return;
        this.tooltipFocusTrigger = trigger;
        this.tooltipDismissedTrigger = null;
        this.show(trigger);
    }
    handleFocusOut(event) {
        const trigger = this.triggerFromTarget(event.target);
        if (!trigger || this.tooltipFocusTrigger !== trigger)
            return;
        this.tooltipFocusTrigger = null;
        if (this.tooltipDismissedTrigger === trigger) {
            this.tooltipDismissedTrigger = null;
        }
        this.scheduleHide();
    }
    show(trigger) {
        if (this.tooltipDismissedTrigger === trigger)
            return;
        if (!trigger.isConnected || !this.effects.isLabelVisibleInViewport(trigger)) {
            if (this.tooltipTrigger === trigger)
                this.hide();
            return;
        }
        const content = this.effects.resolveTooltipContent(trigger);
        if (content === null || !this.effects.isTooltipContentTruncated(trigger, content)) {
            if (trigger.classList.contains('selection-badge-label'))
                trigger.tabIndex = -1;
            if (this.tooltipTrigger === trigger)
                this.hide();
            return;
        }
        if (trigger.classList.contains('selection-badge-label'))
            trigger.tabIndex = 0;
        if (this.tooltipTrigger !== trigger) {
            this.removeDescription(this.tooltipTrigger);
            this.tooltipTrigger = trigger;
        }
        const tooltip = this.tooltip;
        tooltip.textContent = content.text;
        tooltip.hidden = false;
        this.position(trigger);
        this.syncDescription();
        this.clearHideTimer();
    }
    position(trigger) {
        const tooltip = this.tooltip;
        if (tooltip.hidden || !trigger.isConnected)
            return;
        const triggerRect = trigger.getBoundingClientRect();
        tooltip.style.maxWidth = `min(24rem, calc(100vw - 16px))`;
        tooltip.style.direction = getComputedStyle(trigger).direction;
        const tooltipRect = tooltip.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
        const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
        const rtl = getComputedStyle(trigger).direction === 'rtl';
        const desiredLeft = rtl ? triggerRect.right - tooltipRect.width : triggerRect.left;
        const left = Math.max(8, Math.min(desiredLeft, viewportWidth - tooltipRect.width - 8));
        const above = triggerRect.top - tooltipRect.height - 6;
        const top = above >= 8 ? above : Math.min(triggerRect.bottom + 6, viewportHeight - tooltipRect.height - 8);
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${Math.max(8, top)}px`;
    }
    syncDescription() {
        const trigger = this.tooltipTrigger;
        this.removeDescription(trigger);
        if (trigger && !this.tooltip.hidden) {
            const id = this.tooltip.id;
            const ids = new Set((trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
            ids.add(id);
            trigger.setAttribute('aria-describedby', [...ids].join(' '));
        }
    }
    /** Remove the tooltip's id from a trigger's aria-describedby. */
    removeDescription(trigger) {
        if (!trigger)
            return;
        const id = this.tooltip.id;
        const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        const remaining = ids.filter((candidate) => candidate !== id);
        if (remaining.length)
            trigger.setAttribute('aria-describedby', remaining.join(' '));
        else
            trigger.removeAttribute('aria-describedby');
    }
    dismiss() {
        this.tooltipDismissedTrigger = this.tooltipFocusTrigger
            ?? this.tooltipTrigger
            ?? this.tooltipPointerTrigger;
        this.hide();
    }
    hide(clearInteractionState = false) {
        this.clearHideTimer();
        this.removeDescription(this.tooltipTrigger);
        this.tooltipTrigger = null;
        const tooltip = this.tooltip;
        tooltip.hidden = true;
        this.effects.tooltipMeasureElement().textContent = '';
        if (clearInteractionState) {
            this.tooltipPointerTrigger = null;
            this.tooltipFocusTrigger = null;
            this.tooltipPointerInside = false;
            this.tooltipDismissedTrigger = null;
        }
    }
    clearHideTimer() {
        if (this.tooltipHideTimer === null)
            return;
        this.effects.clearTimer(this.tooltipHideTimer);
        this.tooltipHideTimer = null;
    }
    scheduleHide() {
        this.clearHideTimer();
        this.tooltipHideTimer = this.effects.setTimer(() => {
            this.tooltipHideTimer = null;
            if (this.tooltipPointerInside)
                return;
            const trigger = this.tooltipTrigger;
            if (trigger && (this.tooltipFocusTrigger === trigger
                || this.tooltipPointerTrigger === trigger))
                return;
            const focusedTrigger = this.tooltipFocusTrigger;
            if (focusedTrigger && focusedTrigger !== this.tooltipDismissedTrigger
                && focusedTrigger.isConnected
                && this.effects.isLabelVisibleInViewport(focusedTrigger)) {
                this.show(focusedTrigger);
                return;
            }
            this.hide();
        }, 180);
    }
    observeTargets() {
        if (typeof ResizeObserver === 'undefined')
            return;
        // Faithful to the former inline logic: observe the input when single-select
        // has a selection OR the input content is a committed/pending search query;
        // observe every active chip label. If neither applies, disconnect.
        const shouldObserveInput = this.effects.shouldObserveInput();
        const chipLabels = this.effects.activeChipBadges()
            .map((badge) => badge.querySelector('.selection-badge-label'))
            .filter((label) => label !== null);
        if (!shouldObserveInput && chipLabels.length === 0) {
            this.tooltipResizeObserver?.disconnect();
            this.tooltipResizeObserver = null;
            return;
        }
        if (!this.tooltipResizeObserver) {
            this.tooltipResizeObserver = new ResizeObserver(() => this.scheduleMeasure());
        }
        this.tooltipResizeObserver.disconnect();
        if (shouldObserveInput)
            this.tooltipResizeObserver.observe(this.effects.input());
        chipLabels.forEach((label) => {
            this.tooltipResizeObserver?.observe(label);
        });
    }
    /** Disconnect the resize observer and cancel pending measure/hide resources. */
    disconnectObservation() {
        this.tooltipResizeObserver?.disconnect();
        this.tooltipResizeObserver = null;
        if (this.tooltipMeasureFrame !== null) {
            this.effects.clearTimer(this.tooltipMeasureFrame);
            this.tooltipMeasureFrame = null;
        }
        this.clearHideTimer();
    }
    /** Clear a dismissed-input latch (called when the user edits the query). */
    clearDismissedInput() {
        const input = this.effects.input();
        if (this.tooltipDismissedTrigger === input)
            this.tooltipDismissedTrigger = null;
    }
    /** True if any tooltip trigger is contained by one of the given badges. */
    hasTriggerWithin(badges) {
        return this.tooltipTriggers().some((trigger) => trigger !== null
            && Array.from(badges).some((badge) => badge.contains(trigger)));
    }
    tooltipTriggers() {
        return [this.tooltipTrigger, this.tooltipPointerTrigger, this.tooltipFocusTrigger, this.tooltipDismissedTrigger];
    }
    /** Re-show on the input if the input is a focus/pointer trigger (post-focus reconciliation). */
    showIfInputTrigger() {
        const input = this.effects.input();
        if (this.tooltipFocusTrigger === input || this.tooltipPointerTrigger === input) {
            this.show(input);
        }
    }
    /** Public seam: resolve the tooltip trigger for an event target (test/observability). */
    resolveTrigger(target) {
        return this.triggerFromTarget(target);
    }
    /** Public seam: schedule the deferred tooltip hide (test/observability). */
    requestHide() {
        this.scheduleHide();
    }
    /** Whether the input is the active focus or pointer tooltip trigger. */
    inputIsTrigger() {
        const input = this.effects.input();
        return this.tooltipFocusTrigger === input || this.tooltipPointerTrigger === input;
    }
    scheduleMeasure() {
        if (this.tooltipMeasureFrame !== null || !this.effects.isConnected())
            return;
        this.tooltipMeasureFrame = this.effects.requestFrame(() => {
            this.tooltipMeasureFrame = null;
            this.refreshMeasurements();
        });
    }
    refreshMeasurements() {
        this.effects.activeChipBadges().forEach((badge) => {
            const label = badge.querySelector('.selection-badge-label');
            if (!label)
                return;
            label.tabIndex = this.effects.isLabelTruncated(label) ? 0 : -1;
        });
        const currentTrigger = this.tooltipTrigger;
        if (currentTrigger?.classList.contains('selection-badge-label')
            && !this.effects.isLabelVisibleInViewport(currentTrigger)) {
            if (this.tooltipPointerTrigger === currentTrigger) {
                this.tooltipPointerTrigger = null;
            }
            this.hide();
        }
        const trigger = this.tooltipTrigger
            ?? this.tooltipFocusTrigger
            ?? this.tooltipPointerTrigger;
        if (!trigger)
            return;
        if (!trigger.isConnected || !this.effects.isLabelVisibleInViewport(trigger)) {
            if (this.tooltipPointerTrigger === trigger) {
                this.tooltipPointerTrigger = null;
            }
            if (this.tooltipTrigger === trigger)
                this.hide();
            return;
        }
        const content = this.effects.resolveTooltipContent(trigger);
        if (content === null || !this.effects.isTooltipContentTruncated(trigger, content)) {
            if (this.tooltipTrigger === trigger)
                this.hide();
            return;
        }
        this.show(trigger);
    }
    /**
     * Called when a chip begins exiting: drop any tooltip trigger state bound to
     * its label and hide the tooltip if it is currently showing that label.
     */
    beginExitLabel(label) {
        this.removeDescription(label);
        if (this.tooltipPointerTrigger === label)
            this.tooltipPointerTrigger = null;
        if (this.tooltipFocusTrigger === label)
            this.tooltipFocusTrigger = null;
        if (this.tooltipDismissedTrigger === label)
            this.tooltipDismissedTrigger = null;
        if (this.tooltipTrigger === label)
            this.hide();
    }
    /** Hidden tooltip element (read-only accessor for the component's reset paths). */
    get tooltipElement() { return this.tooltip; }
}

/**
 * W1-R10C — Popup geometry coordination ownership.
 *
 * Owns the *geometric coordination* that makes the dropdown render above its
 * stacked ancestors and chooses a bottom/top placement:
 *
 *   - dropdown placement resolution (config mode + viewport fit), and the
 *     `data-placement` attribute that reflects it,
 *   - stacking-context ancestor lifting/restoring (inline position/z-index
 *     promotion for open ancestors, with faithful restoration).
 *
 * This module is a geometry/DOM-presentation coordinator, NOT a popup state
 * authority. The engine owns open/closed state; `PopupPresentation` (R4B) owns
 * the popup's visual display lifecycle; `GuardedVirtualizationController` owns
 * the virtual window/spacers. This coordinator only decides *where/how* the
 * already-decided popup is stacked and placed, and it mutates only:
 *   - the dropdown's `data-placement` attribute,
 *   - the lifted ancestors' inline `position`/`zIndex` and marker attribute.
 *
 * It does NOT own:
 *   - open-selected scroll orchestration (`_scheduleOpenSelectedScroll`) —
 *     deeply entangled with component lifecycle timers, engine state
 *     (`isOpen`, selectedKeys), the render plan, and virtualization authority;
 *   - dropdown visibility/display (PopupPresentation R4B);
 *   - multi-select horizontal drag scroll (interaction execution);
 *   - `_scrollToSelected` / option-in-container scrolling (interaction
 *     execution against the render plan + virtualization).
 */
const ANCESTOR_MARKER = 'data-smilodon-open-ancestor';
const ANCESTOR_OPEN_Z_INDEX = 'var(--select-ancestor-open-z-index, var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000)))';
/**
 * Pure predicate: does this computed style establish a stacking context?
 * Exported so the rule set can be unit-tested without a live layout.
 */
function createsStackingContext(style) {
    if (style.position === 'fixed' || style.position === 'sticky')
        return true;
    if (style.zIndex !== 'auto' && style.zIndex !== undefined && style.position !== 'static')
        return true;
    if (style.opacity !== undefined && style.opacity !== '1')
        return true;
    if (style.transform !== undefined && style.transform !== 'none')
        return true;
    if (style.filter !== undefined && style.filter !== 'none')
        return true;
    if (style.backdropFilter && style.backdropFilter !== 'none')
        return true;
    if (style.perspective !== undefined && style.perspective !== 'none')
        return true;
    if (style.mixBlendMode !== undefined && style.mixBlendMode !== 'normal')
        return true;
    if (style.isolation === 'isolate')
        return true;
    const contain = style.contain ?? '';
    if (contain.includes('paint') || contain.includes('layout'))
        return true;
    const willChange = style.willChange ?? '';
    if (willChange.includes('transform') || willChange.includes('opacity') || willChange.includes('filter'))
        return true;
    return false;
}
/**
 * Pure-ish placement resolution. Reads browser geometry (viewport height, rects,
 * computed max-height/scrollHeight) but holds no state.
 */
function resolveDropdownPlacement(mode, geometry) {
    const placementMode = mode ?? 'bottom';
    if (placementMode === 'bottom' || placementMode === 'top') {
        return placementMode;
    }
    const hostRect = geometry.container.getBoundingClientRect();
    const availableBelow = window.innerHeight - hostRect.bottom;
    const computedDropdown = window.getComputedStyle(geometry.dropdown);
    const maxHeight = Number.parseFloat(computedDropdown.maxHeight || '0');
    const desiredHeight = Number.isFinite(maxHeight) && maxHeight > 0
        ? Math.min(geometry.dropdown.scrollHeight, maxHeight)
        : geometry.dropdown.scrollHeight;
    return availableBelow >= desiredHeight ? 'bottom' : 'top';
}
/**
 * Owns placement state + lifted-ancestor (stacking promotion) resource lifetime.
 */
class PopupGeometryCoordinator {
    constructor(deps) {
        this.deps = deps;
        this.resolvedPlacement = 'bottom';
        this.liftedAncestors = [];
    }
    /** The most recently resolved placement (bottom/top). */
    get placement() {
        return this.resolvedPlacement;
    }
    /** Number of ancestors currently lifted (observable resource invariant). */
    get liftedCount() {
        return this.liftedAncestors.length;
    }
    /**
     * Resolve placement from the current config + geometry and reflect it on the
     * dropdown's `data-placement`. Returns the resolved placement.
     */
    syncPlacement() {
        const dropdown = this.deps.dropdown();
        if (!dropdown)
            return this.resolvedPlacement;
        this.resolvedPlacement = resolveDropdownPlacement(this.deps.placementMode(), {
            container: this.deps.container(),
            dropdown,
        });
        dropdown.setAttribute('data-placement', this.resolvedPlacement);
        return this.resolvedPlacement;
    }
    /** Re-assert the last resolved placement attribute (used on close). */
    applyPlacementAttribute() {
        const dropdown = this.deps.dropdown();
        if (dropdown)
            dropdown.setAttribute('data-placement', this.resolvedPlacement);
    }
    /**
     * Lift stacking-context ancestors so the open dropdown escapes their clipping
     * contexts. Always restores any previously lifted set first. Mutates only
     * inline position/z-index + marker attribute; records originals for restore.
     */
    liftStackingAncestors() {
        this.restore();
        const host = this.deps.host();
        if (!host)
            return;
        let ancestor = host.parentElement;
        while (ancestor && ancestor !== document.body) {
            if (createsStackingContext(getComputedStyle(ancestor))) {
                const hadMarker = ancestor.hasAttribute(ANCESTOR_MARKER);
                this.liftedAncestors.push({
                    element: ancestor,
                    position: ancestor.style.position,
                    zIndex: ancestor.style.zIndex,
                    hadMarker,
                });
                if (getComputedStyle(ancestor).position === 'static') {
                    ancestor.style.position = 'relative';
                }
                ancestor.style.zIndex = ANCESTOR_OPEN_Z_INDEX;
                ancestor.setAttribute(ANCESTOR_MARKER, 'true');
            }
            ancestor = ancestor.parentElement;
        }
    }
    /** Restore all lifted ancestors to their original inline styles/marker. */
    restore() {
        for (const lifted of this.liftedAncestors) {
            lifted.element.style.position = lifted.position;
            lifted.element.style.zIndex = lifted.zIndex;
            if (!lifted.hadMarker) {
                lifted.element.removeAttribute(ANCESTOR_MARKER);
            }
        }
        this.liftedAncestors = [];
    }
}

/**
 * W1-R11A — Open-selected scroll orchestration ownership.
 *
 * Owns the *deferred one-shot selected-option positioning operation* that runs
 * when the popup opens: the operation generation, the entrance-settling
 * scheduling (animation finish/cancel listeners, bounded fallback timer,
 * animation frames), user-interaction and user-scroll cancellation, and the
 * bounded cleanup of every scroll-specific resource.
 *
 * It does NOT own:
 *   - logical popup state (engine `POPUP_OPEN_REQUEST`/`CLOSE`) — the controller
 *     reads an `isOpen` predicate supplied by the component;
 *   - selected / active identity (engine + registry) — the controller never
 *     resolves or mutates identity; it invokes an injected `runScroll` effect;
 *   - render-cycle identity (RenderScheduler) — the controller is scheduled by
 *     the component after options render;
 *   - the virtualization window (`GuardedVirtualizationController`);
 *   - popup geometry (`PopupGeometryCoordinator`);
 *   - connection identity — it reads an injected `isConnected` predicate; it
 *     does not create a connection signal.
 *
 * Deterministic scroll-target decisions live in `resolveSelectedTargetKey`
 * (utils) and in the injected scroll effects. This module owns only the
 * *temporal* orchestration: when the deferred operation is allowed to run, and
 * how to supersede/cancel it safely.
 *
 * Generation authority: this controller owns a single monotonic
 * `openSelectedScrollGeneration`, matching the component's historical
 * `_openSelectedScrollGeneration`. It additionally consults the component's
 * existing keyboard-active-change generation (a predicate) so a keyboard
 * navigation that occurred after the open still supersedes the scheduled
 * scroll — but it does not own or advance that generation.
 */
const MAX_LISTENER_BOUND_MS = 10000;
const FALLBACK_SETTLE_SLACK_MS = 34;
const ANIMATION_SETTLE_SLACK_MS = 50;
/**
 * Owns the deferred open-selected scroll operation. One operation is live at a
 * time; scheduling a new one supersedes the previous.
 */
class OpenSelectedScrollController {
    constructor(deps) {
        this.deps = deps;
        this.generationId = 0;
        this.cleanup = null;
    }
    /** Number of resources currently retained by the live operation (tests/diagnostics). */
    get active() {
        return this.cleanup !== null;
    }
    /** Monotonic operation generation (tests/diagnostics). Advanced on every cancel/schedule. */
    get generation() {
        return this.generationId;
    }
    /** Invalidate any scheduled operation and release its resources. */
    cancel() {
        this.generationId += 1;
        this.cleanup?.();
        this.cleanup = null;
    }
    /**
     * Schedule the deferred open-selected positioning. Always supersedes the
     * previous operation first. No-op when the config disables scrolling.
     */
    schedule(config) {
        this.cancel();
        if (!config.enabled)
            return;
        const { deps } = this;
        const generation = this.generationId;
        const keyboardGeneration = deps.keyboardGeneration();
        const container = deps.optionsContainer();
        const initialScrollTop = container.scrollTop;
        const animations = [];
        const frameIds = new Set();
        let timerId = null;
        let completed = false;
        const isCurrent = () => generation === this.generationId
            && deps.isOpen()
            && deps.isConnected()
            && deps.scrollEnabled()
            && keyboardGeneration === deps.keyboardGeneration();
        const removeListeners = () => {
            container.removeEventListener('wheel', cancelForUserInput);
            container.removeEventListener('touchstart', cancelForUserInput);
            container.removeEventListener('pointerdown', cancelForUserInput);
            container.removeEventListener('scroll', cancelForUserScroll);
            for (const animation of animations) {
                animation.removeEventListener('finish', onAnimationStateChange);
                animation.removeEventListener('cancel', onAnimationStateChange);
            }
        };
        const cleanup = () => {
            removeListeners();
            for (const id of frameIds)
                cancelAnimationFrame(id);
            frameIds.clear();
            if (timerId !== null) {
                window.clearTimeout(timerId);
                deps.unregisterTimer(timerId);
                timerId = null;
            }
            if (this.cleanup === cleanup) {
                this.cleanup = null;
            }
        };
        const cancelForUserInput = () => this.cancel();
        const cancelForUserScroll = () => {
            if (Math.abs(container.scrollTop - initialScrollTop) > 1) {
                this.cancel();
            }
        };
        const finish = () => {
            if (completed)
                return;
            completed = true;
            cleanup();
            if (!isCurrent())
                return;
            const frameId = requestAnimationFrame(() => {
                frameIds.delete(frameId);
                cleanup();
                if (!isCurrent())
                    return;
                deps.runScroll(config.onOpen);
            });
            frameIds.add(frameId);
            this.cleanup = cleanup;
        };
        const onAnimationStateChange = () => {
            if (animations.every((animation) => animation.playState === 'finished' || animation.playState === 'idle'))
                finish();
        };
        const begin = () => {
            if (!isCurrent()) {
                cleanup();
                return;
            }
            const dropdown = deps.dropdown();
            const getAnimations = dropdown.getAnimations;
            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
            if (!reducedMotion && typeof getAnimations === 'function') {
                for (const animation of getAnimations.call(dropdown)) {
                    const timing = animation.effect?.getComputedTiming();
                    if (!timing || timing.iterations === Infinity || animation.playState === 'finished'
                        || animation.playState === 'idle')
                        continue;
                    animations.push(animation);
                }
            }
            if (animations.length === 0) {
                if (!reducedMotion && typeof getAnimations !== 'function') {
                    const fallbackWait = deps.entranceFallbackDurationMs();
                    if (fallbackWait > 0) {
                        timerId = window.setTimeout(finish, fallbackWait + FALLBACK_SETTLE_SLACK_MS);
                        deps.registerTimer(timerId);
                        return;
                    }
                }
                finish();
                return;
            }
            for (const animation of animations) {
                animation.addEventListener('finish', onAnimationStateChange);
                animation.addEventListener('cancel', onAnimationStateChange);
            }
            const remainingMs = Math.max(...animations.map((animation) => {
                const timing = animation.effect?.getComputedTiming();
                const endTime = Number(timing?.endTime);
                const currentTime = Number(animation.currentTime ?? 0);
                return Number.isFinite(endTime) ? Math.max(0, endTime - currentTime) : 0;
            }));
            const boundedWait = Math.min(MAX_LISTENER_BOUND_MS, remainingMs + ANIMATION_SETTLE_SLACK_MS);
            timerId = window.setTimeout(finish, boundedWait);
            deps.registerTimer(timerId);
        };
        container.addEventListener('wheel', cancelForUserInput, { passive: true });
        container.addEventListener('touchstart', cancelForUserInput, { passive: true });
        container.addEventListener('pointerdown', cancelForUserInput, { passive: true });
        container.addEventListener('scroll', cancelForUserScroll, { passive: true });
        this.cleanup = cleanup;
        const frameId = requestAnimationFrame(() => {
            frameIds.delete(frameId);
            begin();
        });
        frameIds.add(frameId);
    }
}

/**
 * W1-R12C — Busy presentation ownership.
 *
 * Owns the *derived visible busy presentation state machine*: whether the busy
 * bucket is currently shown, its start timestamp, a monotonic generation, and
 * the deferred minimum-display-time hide timer. It derives visibility from the
 * logical busy state (engine authority), the `busyBucket.enabled` config, and
 * `busyBucket.minDisplayTime`, and it applies the visible effect by requesting
 * a (component-owned) render — it does not own rendering, the busy bucket DOM,
 * or any request/snapshot/selection state.
 *
 * It does NOT own:
 *   - logical busy state (`_state.isBusy`) — the engine / acknowledged request
 *     controller owns it; the owner reads an injected `isBusy()` predicate;
 *   - the busy-bucket DOM element or content observer — render-owned by the
 *     component; the owner only signals via `onShow`/`onHide` effects and a
 *     `requestRender` callback;
 *   - render scheduling (`RenderScheduler`) or the option render plan;
 *   - lifecycle timer bookkeeping — it injects `scheduleTimeout`/`clearTimeout`
 *     operating on the component's existing lifecycle-timer set;
 *   - request / snapshot / selected-loading authority.
 *
 * The `visible`/`startedAt`/`generation`/`hideTimer` fields replace the
 * component's historical `_busyPresentation*` fields one-for-one; the hide
 * callback reproduces the former inline reset (render reset + re-render),
 * routed through the injected `onHideCompleted` effect.
 */
class BusyPresentationOwner {
    constructor(effects) {
        this.effects = effects;
        this._visible = false;
        this._startedAt = null;
        this._generation = 0;
        this._hideTimer = null;
    }
    /** Whether the busy bucket should currently be visible (render read). */
    get visible() {
        return this._visible;
    }
    /** Start/refresh the visible busy presentation (shows immediately). */
    begin() {
        this._generation += 1;
        this.clearHideTimer();
        this._visible = this.effects.isEnabled();
        this._startedAt = this.effects.now();
    }
    /** Reconcile the visible presentation with the current logical busy state. */
    sync() {
        if (!this.effects.isEnabled()) {
            this.cancel();
            return;
        }
        if (this.effects.isBusy()) {
            if (!this._visible || this._hideTimer !== null) {
                this.begin();
            }
            return;
        }
        if (!this._visible || this._hideTimer !== null)
            return;
        const configured = Number(this.effects.minimumDisplayTime());
        const minimum = Number.isFinite(configured) ? Math.max(0, configured) : 0;
        if (this._startedAt === null)
            this._startedAt = this.effects.now();
        const shownAt = this._startedAt;
        const remaining = minimum - Math.max(0, this.effects.now() - shownAt);
        if (remaining <= 0) {
            this._generation += 1;
            this._visible = false;
            this._startedAt = null;
            return;
        }
        const generation = this._generation;
        this._hideTimer = this.effects.scheduleTimeout(() => {
            if (generation !== this._generation || this.effects.isBusy())
                return;
            this._hideTimer = null;
            this._visible = false;
            this._startedAt = null;
            this.effects.onHideCompleted();
            this.effects.requestRender();
        }, remaining);
    }
    /** Cancel the presentation and drop the hide timer (e.g. on disable/disconnect). */
    cancel() {
        this._generation += 1;
        this.clearHideTimer();
        this._visible = false;
        this._startedAt = null;
        this.effects.onCancel();
    }
    clearHideTimer() {
        if (this._hideTimer === null)
            return;
        this.effects.clearTimeout(this._hideTimer);
        this._hideTimer = null;
    }
}

/**
 * W1-R11B — Navigation execution dispatch ownership.
 *
 * Owns the *dispatch* of a resolved keyboard intent to the component's existing
 * execution helpers. This is a thin, stateless command router: it maps each
 * `KeyboardIntent` produced by the R4A keyboard-intent resolver to a single
 * injected effect callback.
 *
 * It does NOT:
 *   - resolve keyboard intents — `resolveKeyboardIntent` (R4A) remains the sole
 *     deterministic interpretation authority; the component still calls it before
 *     invoking this executor;
 *   - own active/selected identity — the engine remains authoritative; the
 *     injected effects delegate to the component's `_moveActive` / `_setActive` /
 *     `_selectKeyboardRange` / `_selectAll` etc.;
 *   - own a focus state machine — focus effects delegate to the component;
 *   - own accessibility state — ARIA is derived/applied by the component's
 *     accessibility subsystem; the executor never writes ARIA;
 *   - schedule scrolling — `OpenSelectedScrollController` and the interaction
 *     scroll helpers own that;
 *   - mutate engine state, touch the DOM, or read `KeyboardEvent`/`window`.
 *
 * Boundary rule (B2): the executor coordinates existing intents and effects. It
 * introduces no second active-index authority, keyboard resolver, focus machine,
 * accessibility representation, or scroll scheduler.
 */
/**
 * Stateless executor. Returns true when the intent was dispatched to an effect,
 * false when the intent is intentionally inert here (the caller handles any
 * remaining work, e.g. native space or tooltip dismissal decided upstream).
 */
class NavigationExecutor {
    constructor(effects) {
        this.effects = effects;
    }
    execute(intent, modifiers) {
        switch (intent.type) {
            case 'open':
                this.effects.open();
                return true;
            case 'move':
                this.effects.move(intent.delta, modifiers);
                return true;
            case 'boundary':
                this.effects.boundary(intent.boundary, modifiers);
                return true;
            case 'activate':
                this.effects.activate(modifiers);
                return true;
            case 'select-all':
                this.effects.selectAll();
                return true;
            case 'close-escape':
                this.effects.closeEscape();
                return true;
            case 'close-tab':
                this.effects.closeTab();
                return true;
            case 'type-ahead':
                this.effects.typeAhead(intent.char);
                return true;
            case 'dismiss-tooltip':
            case 'native-space':
            case 'none':
            default:
                return false;
        }
    }
}

/**
 * Enhanced Select Component
 * Implements all advanced features: infinite scroll, load more, busy state,
 * server-side selection, and full customization
 *
 * Redesigned with formal elegance, refined microinteractions, and polished UX
 */
const DROPDOWN_BORDER_LONGHANDS = [
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat',
];
const LEGACY_DATA_LOADING_CONFIG = {
    protocol: 'legacy',
    searchMode: 'local',
    paginationMode: 'page',
    firstPage: 1,
    minSearchCharacters: 0,
};
const DATA_LOADING_CONFIG_FIELDS = [
    'protocol', 'searchMode', 'paginationMode', 'firstPage', 'fetchLimit', 'minSearchCharacters',
];
const INVALID_OBJECT_VALUE = Object.freeze({ kind: 'object' });
const INVALID_ARRAY_VALUE = Object.freeze({ kind: 'array' });
const INVALID_FUNCTION_VALUE = Object.freeze({ kind: 'function' });
function invalidConfigValueSignature(value) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function'))
        return value;
    if (typeof value === 'function')
        return INVALID_FUNCTION_VALUE;
    return Array.isArray(value) ? INVALID_ARRAY_VALUE : INVALID_OBJECT_VALUE;
}
function createInvalidDataLoadingCandidateSignature(candidate, issues) {
    const candidatePrototype = candidate !== null && typeof candidate === 'object'
        ? Object.getPrototypeOf(candidate)
        : undefined;
    const isRecord = candidate !== null
        && typeof candidate === 'object'
        && !Array.isArray(candidate)
        && (candidatePrototype === Object.prototype || candidatePrototype === null);
    const recordCandidate = isRecord ? candidate : undefined;
    const rootKind = isRecord
        ? 'record'
        : candidate === null
            ? 'null'
            : Array.isArray(candidate)
                ? 'array'
                : typeof candidate;
    return {
        rootKind,
        rootValue: candidate === null || typeof candidate !== 'object' ? candidate : undefined,
        // Compare at most five supported field values. Unknown fields are represented by their
        // validation issues below; their values are invalid regardless of shape. Signature work is
        // therefore independent of nested-value depth (and linear only in the already-built issue list).
        fieldValues: recordCandidate
            ? DATA_LOADING_CONFIG_FIELDS.map((field) => invalidConfigValueSignature(recordCandidate[field]))
            : [],
        issues: issues.map(({ path, code, message }) => [path, code, message]),
    };
}
function invalidDataLoadingSignaturesEqual(left, right) {
    if (left.rootKind !== right.rootKind || !Object.is(left.rootValue, right.rootValue))
        return false;
    if (left.fieldValues.length !== right.fieldValues.length || left.issues.length !== right.issues.length)
        return false;
    for (let index = 0; index < left.fieldValues.length; index += 1) {
        if (!Object.is(left.fieldValues[index], right.fieldValues[index]))
            return false;
    }
    for (let index = 0; index < left.issues.length; index += 1) {
        const leftIssue = left.issues[index];
        const rightIssue = right.issues[index];
        if (leftIssue[0] !== rightIssue[0] || leftIssue[1] !== rightIssue[1] || leftIssue[2] !== rightIssue[2]) {
            return false;
        }
    }
    return true;
}
class EnhancedSelect extends HTMLElement {
    static get observedAttributes() {
        return ['aria-label', 'aria-description', 'aria-busy', 'style', 'class', 'dir'];
    }
    // Compatibility accessors for the established private lifecycle test contract.
    // State is single-owned by `_guarded`; these expose it under the historical
    // private field names without duplicating storage.
    get _guardedVirtualizer() {
        return this._guarded.virtualizerInstance;
    }
    set _guardedVirtualizer(value) {
        this._guarded.setVirtualizerForTest(value);
    }
    get _guardedVirtualWindow() {
        return this._guarded.currentWindow;
    }
    get _guardedVirtualWindowRafId() {
        return this._guarded.currentWindowRafId;
    }
    get _guardedOptionResizeObserver() {
        return this._guarded.currentOptionResizeObserver;
    }
    get _guardedScrollListenerAttached() {
        return this._guarded.isScrollListenerAttached;
    }
    // Compatibility accessors: the historical private members remain reachable
    // at the same member path for the render pipeline and the test harness.
    get _dataRequestCoordinator() { return this._acknowledged.dataRequestCoordinator; }
    get _acknowledgedReady() { return this._acknowledged.acknowledgedReady; }
    get _acknowledgedProjectionPending() { return this._acknowledged.acknowledgedProjectionPending; }
    get _acknowledgedProjectionSettling() { return this._acknowledged.hasInFlightProjection() && !this._acknowledged.acknowledgedProjectionPending; }
    get _acknowledgedStartTask() { return this._acknowledged.acknowledgedStartTask; }
    get _acknowledgedSearchMode() { return this._acknowledged.acknowledgedSearchMode; }
    get _acknowledgedPendingSearchQuery() { return this._acknowledged.acknowledgedPendingSearchQuery; }
    set _acknowledgedPendingSearchQuery(value) { this._acknowledged.acknowledgedPendingSearchQuery = value; }
    /** Live coordination view; the controller writes these fields directly. */
    _acknowledgedStateView() {
        return this._state;
    }
    get classMap() {
        return this._classMap;
    }
    set classMap(map) {
        if (this._areClassMapsEqual(this._classMap, map))
            return;
        this._invalidateGuardedMeasurements();
        this._classMap = map;
        this._setGlobalStylesMirroring(Boolean(this._optionRenderer || map || this._groupHeaderRenderer));
        this._track('style', 'classMapChanged', {
            hasClassMap: Boolean(map),
            keys: map ? Object.keys(map) : [],
        });
        if (!this.isConnected)
            return;
        this._renderOptions();
    }
    /**
     * DOM-based renderer for group headers.  When provided, the component will
     * call this function for each group during rendering.  The returned element
     * will receive `.group-header` and `part="group-header"` automatically.
     */
    get groupHeaderRenderer() {
        return this._groupHeaderRenderer;
    }
    set groupHeaderRenderer(renderer) {
        if (this._groupHeaderRenderer === renderer)
            return;
        this._groupHeaderRenderer = renderer;
        this._setGlobalStylesMirroring(Boolean(this._optionRenderer || this._classMap || renderer));
        this._track('style', 'groupHeaderRendererChanged', { enabled: Boolean(renderer) });
        if (!this.isConnected)
            return;
        this._renderOptions();
    }
    constructor() {
        super();
        this._dataLoadingConfig = { ...LEGACY_DATA_LOADING_CONFIG };
        this._hasLastInvalidDataLoadingCandidate = false;
        // W1-R12A: the selected-label tooltip state machine (triggers, pointer/focus
        // tracking, dismissal, hide timer, measure frame, resize observation) is
        // owned by the ChipPresenter (selected-presentation.ts). The DOM element refs
        // above remain here (structure owner R10A) and are supplied to the presenter
        // via accessors. No tooltip state fields remain on the component.
        this._selectedLabelKeys = new WeakMap();
        this._dropdownConfigInlineStyles = new Map();
        this._managedLoaderClasses = new Set();
        // W1-R12C: the deferred min-display-time visible busy presentation state
        // machine is owned by the instance below (derived effect of logical busy +
        // config). Render-owned buckets/observers stay in the component.
        this._busyPresentation = new BusyPresentationOwner({
            isBusy: () => this._state.isBusy,
            isEnabled: () => this._config.busyBucket.enabled,
            minimumDisplayTime: () => Number(this._config.busyBucket.minDisplayTime ?? 0),
            now: () => Date.now(),
            scheduleTimeout: (cb, delay) => this._setLifecycleTimeout(cb, delay),
            clearTimeout: (id) => {
                window.clearTimeout(id);
                this._lifecycleTimers.delete(id);
            },
            requestRender: () => this._renderOptions(),
            onHideCompleted: () => {
                this._busyBucket = undefined;
                this._clearBusyBucketContentObserver();
            },
            onCancel: () => {
                this._clearBusyBucketContentObserver();
                this._busyBucket = undefined;
                this._optionsContainer?.querySelector('.busy-bucket')?.remove();
            },
        });
        this._engine = new SelectEngineBridge();
        this._virtualizationScope = {
            dataKeys: [],
            filteredKeys: [],
            registeredKeys: [],
            windowKeys: [],
            mountedKeys: [],
            selectedKeys: new Set(),
            activeKey: null,
        };
        this._renderPlan = {
            mode: 'legacy-full',
            filteredIndices: [],
            filteredKeys: [],
            intendedRenderKeys: [],
            displayIndexByKey: new Map(),
            sourceIndexByKey: new Map(),
            filteredIndexByKey: new Map(),
            groupedPresentation: [],
        };
        // Presentation policy and membership are snapshotted when the dropdown opens
        // so selection/config updates cannot reorder an active list.
        this._selectedOptionsSelectionAtOpen = null;
        this._selectedOptionsConfigAtOpen = {
            placement: 'original',
            groupedPlacement: 'within-group',
        };
        this._scrollToSelectedConfigAtOpen = {
            enabled: true,
            multiSelectTarget: 'first',
            onOpen: 'reveal',
            behavior: 'smooth',
            block: 'nearest',
        };
        this._closedOptionsViewportAnchor = null;
        this._openOptionsViewportAnchor = null;
        this._emptyStateContext = null;
        // Guarded virtualization is private and disabled by default. The public/
        // default renderer stays on its legacy full path; this controller is only
        // used through a private test activation seam. One explicit lifecycle owner
        // (instance, scroll listener, ResizeObserver, generations, RAF, spacers,
        // cleanup) — see GuardedVirtualizationController.
        this._guarded = new GuardedVirtualizationController({
            getOptionsContainer: () => this._optionsContainer,
            getFilteredKeys: () => this._renderPlan.filteredKeys,
            getFilteredIndex: (key) => this._renderPlan.filteredIndexByKey.get(key),
            getIndexToKey: () => this._itemRegistry.indexToKey,
            getEstimatedItemHeight: () => this._config.estimatedItemHeight,
            requestFrame: (callback) => this._requestLifecycleFrame(callback),
            cancelFrame: (id) => {
                cancelAnimationFrame(id);
                this._lifecycleRafs.delete(id);
            },
            onRequestRender: () => this._renderOptions(),
            onGuardedScroll: () => this._scheduleGuardedVirtualWindowUpdate(),
        });
        this._effectRunner = new DefaultSelectEffectRunner();
        this._itemAdapter = this._createEngineItemAdapter();
        this._itemRegistry = createItemRegistry([], this._itemAdapter);
        // Engine selectedKeys owns identity. The registry resolves current records;
        // SelectedRecordCache (single owner) keeps the last known record available
        // while a selected key is detached. Owned here, logic in selection-compatibility.
        this._selectedRecordCache = new SelectedRecordCache();
        this._registryItemsRef = [];
        this._pageCache = {};
        // W1-R6A: acknowledged request orchestration lives in a dedicated controller.
        // The DataRequestCoordinator remains the authority for identity/generations/
        // pagination/cancellation; the controller sequences its actions and owns the
        // deferred/coalesced intent lifecycle. The public protocol stays opt-in.
        this._hasEverConnected = false;
        this._acknowledged = new AcknowledgedRequestController({
            state: () => this._acknowledgedStateView(),
            config: () => this._config,
            dataLoadingConfig: () => this._dataLoadingConfig,
            createCoordinatorConfig: () => this._createCoordinatorConfig(),
            itemAdapter: () => this._itemAdapter,
            isConnected: () => this.isConnected,
            hasEverConnected: () => this._hasEverConnected,
            isOpen: () => this._state.isOpen,
            isActivelyEditingSearchInput: () => this._isActivelyEditingSearchInput(),
            currentRenderCycle: () => this._renderScheduler.current,
            renderPlanFilteredKeys: () => this._renderPlan.filteredKeys,
            getScrollTop: () => this._optionsContainer.scrollTop,
            busyPresentationVisible: () => this._busyPresentation.visible,
            dataRequestCancelCallback: () => this._dataRequestCancelCallback,
            dataProjectionCallback: () => this._dataProjectionCallback,
            dataLoadingConfigErrorCallback: () => this._dataLoadingConfigErrorCallback,
            setInputValue: (value) => { this._input.value = value; },
            setScrollTop: (value) => { this._optionsContainer.scrollTop = value; },
            rebuildItemRegistry: (items, staged) => this._rebuildItemRegistry(items, staged),
            groupItemsByProperty: (items) => this._groupItemsByProperty(items),
            getDuplicateKeyPolicy: () => this._getDuplicateKeyPolicy(),
            initializeObservers: () => this._initializeObservers(),
            renderOptions: () => this._renderOptions(),
            waitForRenderCycle: (cycleId) => this._waitForRenderCycle(cycleId),
            updateInputDisplay: () => this._updateInputDisplay(),
            syncClearControlState: () => this._syncClearControlState(),
            syncListboxAccessibility: () => this._syncListboxAccessibility(),
            syncRenderedOptionAccessibility: () => this._syncRenderedOptionAccessibility(),
            syncLegacyActiveAria: () => this._syncLegacyActiveAria(),
            syncBusyPresentation: () => this._busyPresentation.sync(),
            beginBusyPresentation: () => this._busyPresentation.begin(),
            cancelBusyPresentation: () => this._busyPresentation.cancel(),
            shouldRenderLoadMoreTrigger: () => this._shouldRenderLoadMoreTrigger(),
            addLoadMoreTrigger: () => this._addLoadMoreTrigger(),
            removeBusyBucket: () => { this._optionsContainer.querySelector('.busy-bucket')?.remove(); },
            observeSelectedLabelTooltipTargets: () => this._chipPresenter.observeTargets(),
            refreshSelectedLabelTooltipMeasurements: () => this._chipPresenter.refreshMeasurements(),
            refreshDetachedSelectedRecords: (relabel) => this._refreshDetachedSelectedRecords(relabel),
            enumerateDetachedSelectedRecords: () => this._enumerateDetachedSelectedRecords(),
            invalidateAsyncSelectionLookups: () => { this._asyncGeneration += 1; },
            handleSearch: (query) => this._handleSearch(query),
            handleOpen: () => this._handleOpen(),
            handleError: (error) => this._handleError(error),
            emit: (name, detail) => this._emit(name, detail),
            track: (type, name, detail) => this._track(type, name, detail),
            dispatchEvent: (name, detail) => {
                this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
            },
        });
        // W1-R6C: asynchronous selected-value resolution lives in a dedicated
        // resolver. It sequences lookup/stale/error/disconnect/retention ordering;
        // the component remains the selection authority (engine + SelectedRecordCache)
        // and owns the shared `_asyncGeneration` counter, exposed here as accessors.
        this._selectedResolver = new SelectedValueResolver({
            nextGeneration: () => ++this._asyncGeneration,
            currentGeneration: () => this._asyncGeneration,
            isConnected: () => this.isConnected,
            fetchSelectedItems: (values) => this._config.serverSide.fetchSelectedItems(values),
            buildRegistryAndReplace: (items, context) => this._buildSelectedRegistryAndReplace(items, context),
            setBusy: (busy) => this._setBusy(busy),
            renderOptions: () => this._renderOptions(),
            updateInputDisplay: () => this._updateInputDisplay(),
            emitChange: () => this._emitChange(),
            scrollToSelected: () => this._scrollToSelected(),
            handleError: (error) => this._handleError(error),
        });
        this._typeBuffer = '';
        this._hasError = false;
        this._errorMessage = '';
        this._boundArrowClick = null;
        this._arrowPositionAncestorObserver = null;
        this._pendingFirstRenderMark = false;
        this._pendingSearchRenderMark = false;
        this._rangeAnchorKey = null;
        /** Chip identity is tracked independently of dropdown option positions. */
        this._lastRenderedChipKeys = null;
        // R10B: chip presentation nodes and exit-animation resources are owned by
        // the ChipPresenter (constructed below). The component no longer keeps a
        // parallel element/exit-state map.
        this._latestChipScrollGeneration = 0;
        this._latestChipScrollFrame = null;
        // #142: the single active horizontal range-reduction scroll correction (at
        // most one per component). Component-owned because it reads host geometry and
        // writes the viewport scroll offset; it never touches chip DOM/selection.
        this._chipRemovalScroll = null;
        // #142: the pending prediction captured before render, consumed at detach.
        this._pendingRemovalCapture = null;
        // #142: set by a genuine user scroll gesture (not by our own scroll writes or
        // the browser's native clamp). A newer manual intent supersedes a pending
        // smooth correction.
        this._chipRemovalScrollUserInteracting = false;
        // W1-R7: custom option DOM normalization (part/class/data/id/aria + active
        // class sync) lives in a dedicated realizer. It owns the per-element WeakMap
        // bookkeeping only; identity/selection/active authority stays with the engine
        // and render scheduler. Reads classMap/classNames via injected accessors.
        this._customOptions = new CustomOptionRealizer({
            classMap: () => this._classMap,
            classNames: () => this._config.styles.classNames,
        });
        // W1-R8: per-option element construction (custom-renderer vs built-in
        // SelectOption + decorateBuiltInOption + optionRemove wiring) lives in a
        // dedicated realizer. It owns no identity/state authority; every input is
        // supplied via read-only accessors. Click toggling stays container-delegated.
        this._optionRealizer = new OptionRealizer({
            uniqueId: () => this._uniqueId,
            optionRenderer: () => this._optionRenderer,
            rendererHelpers: () => this._rendererHelpers,
            normalizeCustom: (element, meta) => this._customOptions.normalizeElement(element, meta),
            disabledBehavior: () => this._getDisabledOptionBehavior(),
            isSelected: (index) => this._state.selectedIndices.has(index),
            isActive: (index) => this._state.activeIndex === index,
            classMap: () => this._classMap,
            direction: () => this._config.direction ?? 'ltr',
            classNames: () => this._config.styles.classNames,
            showRemoveButton: () => this._config.selection.mode === 'multi' && Boolean(this._config.selection.showRemoveButton),
            removeButtonIcon: () => this._config.selection.removeButtonIcon,
            handleRemove: (index) => this._handleOptionRemove(index),
        });
        // W1-R10B: selected-value (chip) presentation. Owns chip DOM realization and
        // chip exit-animation resource lifetime only. Reads projected entries and
        // all cross-cutting effects via injected accessors; scroll generation,
        // focus restoration, tooltip/tab-stop measurement and the placeholder input
        // remain component-owned.
        this._chipPresenter = new ChipPresenter({
            getLabel: (item) => this._getItemLabel(item),
            showRemoveButton: () => this._config.selection.showRemoveButton !== false,
            isMultiMode: () => this._config.selection.mode === 'multi',
            classNames: () => this._config.styles.classNames ?? {},
            removeButtonIcon: () => this._config.selection.removeButtonIcon,
            setIconContent: (target, markup, fallback) => this._setIconContent(target, markup, fallback),
            onLabelCreated: (label, key) => this._selectedLabelKeys.set(label, key),
            onRemove: (index, key) => this._handleOptionRemove(index, key),
            isConnected: () => this.isConnected,
            onExitFinished: () => {
                this._syncMultiSelectPlaceholderVisibility();
                this._chipPresenter.observeTargets();
                this._chipPresenter.refreshMeasurements();
            },
            beforeChipRemoved: (badge) => this._beforeChipRemoved(badge),
            moveFocusOutOfChip: (badge) => this._moveFocusOutOfChip(badge),
            onExitBeginLabel: (label) => this._chipPresenter.beginExitLabel(label),
            onAfterRender: () => this._syncMultiSelectPlaceholderVisibility(),
            // W1-R12A: selected-label tooltip ownership deps.
            tooltipElement: () => this._selectedLabelTooltip,
            tooltipMeasureElement: () => this._selectedLabelTooltipTextMeasure,
            inputContent: () => this._inputContent,
            input: () => this._input,
            resolveTooltipContent: (trigger) => this._getSelectedLabelTooltipContent(trigger),
            isTooltipContentTruncated: (trigger, content) => this._isSelectedLabelTooltipContentTruncated(trigger, content),
            isLabelTruncated: (trigger) => this._isSelectedLabelTruncated(trigger),
            isLabelVisibleInViewport: (trigger) => this._isSelectedLabelVisibleInViewport(trigger),
            shouldObserveInput: () => this._shouldObserveSelectedLabelTooltipInput(),
            activeChipBadges: () => this._getActiveChipBadges(),
            setTimer: (callback, delay) => this._setLifecycleTimeout(callback, delay),
            clearTimer: (id) => {
                window.clearTimeout(id);
                this._lifecycleTimers.delete(id);
            },
            requestFrame: (callback) => this._requestLifecycleFrame(callback),
        });
        // W1-R10C: popup geometry coordination. Owns dropdown bottom/top placement
        // resolution and stacking-context ancestor lift/restore. Reads host/dropdown/
        // container geometry only; owns no popup state authority.
        this._popupGeometry = new PopupGeometryCoordinator({
            host: () => this,
            dropdown: () => this._dropdown,
            container: () => this._container,
            placementMode: () => this._config.dropdownPlacement?.mode,
        });
        // W1-R11A: deferred open-selected scroll orchestration. Owns the operation
        // generation, entrance-settling scheduling, user-interaction/scroll
        // cancellation, and bounded scroll-resource cleanup. Reads popup/connection
        // state and the keyboard-active generation as predicates; owns no logical
        // state, selected/active identity, render-cycle identity, or geometry.
        this._openSelectedScroll = new OpenSelectedScrollController({
            optionsContainer: () => this._optionsContainer,
            dropdown: () => this._dropdown,
            isOpen: () => this._state.isOpen,
            isConnected: () => this.isConnected,
            scrollEnabled: () => this._config.scrollToSelected.enabled,
            keyboardGeneration: () => this._keyboardActiveChangeGeneration,
            entranceFallbackDurationMs: () => this._getDropdownEntranceFallbackDurationMs(),
            runScroll: (onOpen) => this._runOpenSelectedScroll(onOpen),
            registerTimer: (id) => this._lifecycleTimers.add(id),
            unregisterTimer: (id) => this._lifecycleTimers.delete(id),
        });
        // W1-R11B: navigation execution dispatch. Given an intent resolved by R4A,
        // it routes to the component's existing execution helpers. It owns no active/
        // selected identity, focus, accessibility, or scroll state; it is a stateless
        // router over injected effects. Boundary/activation bodies (formerly inline in
        // the keydown switch) are restored as `_handleBoundaryIntent` /
        // `_handleActivateIntent` so the executor introduces no second authority.
        this._navigationExecutor = new NavigationExecutor({
            open: () => this._handleOpen(),
            move: (delta, modifiers) => this._moveActive(delta, modifiers),
            boundary: (boundary, modifiers) => this._handleBoundaryIntent(boundary, modifiers),
            activate: (modifiers) => this._handleActivateIntent(modifiers),
            selectAll: () => this._selectAll(),
            closeEscape: () => this._handleClose('escape'),
            closeTab: () => this._handleClose(),
            typeAhead: (char) => this._handleTypeAhead(char),
        });
        // W1-R9A: connection-scoped listener acquisition/release (the abort signal and
        // the document/window/input-content listeners) lives in a dedicated
        // coordinator. It coordinates ONLY the connection lifecycle; each extracted
        // controller keeps ownership of its own internal resources.
        this._connectionLifecycle = new ConnectionLifecycleCoordinator({
            targets: () => ({
                document,
                window,
                inputContent: this._inputContent,
            }),
            onDocumentPointerDown: (event) => this._onDocumentPointerDown(event),
            onMeasure: () => {
                // #142: a genuine user scroll supersedes a pending smooth correction. The
                // input-content scroll listener (owned by this coordinator) is reused here
                // so no additional scroll listener is registered. Our own writes and the
                // browser's native clamp land on the expected offset and are ignored.
                const removal = this._chipRemovalScroll;
                if (removal !== null
                    && Math.abs(this._inputContent.scrollLeft - removal.expectedOffset) >= 1.5) {
                    this._noteChipRemovalScrollUserIntent();
                }
                this._chipPresenter.scheduleMeasure();
            },
        });
        this._asyncGeneration = 0;
        this._lifecycleTimers = new Set();
        this._lifecycleRafs = new Set();
        // W1-R9B: interactive event listener lifetime (delegated/control handlers on
        // the stable control elements) is owned by a dedicated coordinator. Handler
        // logic stays in the component; this owner holds only acquisition/release.
        this._interactiveEvents = new InteractiveEventBinding();
        // W1-R9C: configuration-change reconciliation ORDER and connected/disconnected
        // branching are owned by this coordinator. Each step maps to a private method;
        // the coordinator only sequences them and never reads component state itself.
        this._configurationLifecycle = new ConfigurationLifecycleCoordinator([
            { name: 'inputState', scope: 'always', run: () => this._reconcileInputState() },
            { name: 'clearControlAria', scope: 'always', run: () => this._reconcileClearControlAria() },
            { name: 'clearControlIcon', scope: 'always', run: () => this._reconcileClearControlIcon() },
            { name: 'styleVariables', scope: 'always', run: () => this._syncStyleConfigVariables() },
            { name: 'dropdownInlineStyles', scope: 'always', run: () => this._syncDropdownConfigInlineStyles() },
            { name: 'listboxAccessibility', scope: 'always', run: () => this._syncListboxAccessibility() },
            { name: 'direction', scope: 'connected', run: () => this._syncDirectionConfig() },
            { name: 'inputContainerMode', scope: 'always', run: () => this._syncInputContainerMode() },
            { name: 'multiSelectDisplay', scope: 'always', run: () => this._syncMultiSelectDisplayConfig() },
            { name: 'dropdownPlacement', scope: 'connected', run: () => this._syncDropdownPlacement() },
            { name: 'observers', scope: 'connected', run: () => this._initializeObservers() },
            { name: 'clearControlState', scope: 'always', run: () => this._syncClearControlState() },
            { name: 'inputDisplay', scope: 'always', run: () => this._reconcileInputDisplay() },
            { name: 'renderOptions', scope: 'connected', run: () => this._renderOptions() },
        ], {
            syncArrowContainerFlowState: () => this._syncArrowContainerFlowState(),
            syncListboxAccessibility: () => this._syncListboxAccessibility(),
            syncComboboxAccessibility: () => this._syncComboboxAccessibility(),
        }, () => this.isConnected);
        this._keyboardActiveChangeGeneration = 0;
        this._tracking = { events: [], styles: [], limitations: [] };
        this._suppressBlurClose = false;
        // W1-R5B: render-cycle generations, waiters, timeouts, and supersession are
        // owned by RenderScheduler. The component reads `current` for guards.
        this._renderScheduler = new RenderScheduler();
        this._suppressNextOpenClick = false;
        this._multiScrollDrag = {
            active: false,
            moved: false,
            pointerId: -1,
            startX: 0,
            startScrollLeft: 0,
        };
        // R10C: lifted-ancestor stacking promotion state is owned by PopupGeometryCoordinator.
        this._onDocumentPointerDown = (e) => {
            const path = (e.composedPath && e.composedPath()) || [];
            let clickedInside = false;
            for (const node of path) {
                if (node === this || node === this._container) {
                    clickedInside = true;
                    break;
                }
                if (node instanceof Node) {
                    try {
                        if (this._shadow && this._shadow.contains(node)) {
                            clickedInside = true;
                            break;
                        }
                    }
                    catch (err) {
                        // ignore
                    }
                }
                if (node instanceof Element) {
                    try {
                        if (node.matches('[data-sm-selectable], [data-selectable], [data-sm-state], .input-container, .select-container, .dropdown-arrow-container, .clear-control-button')) {
                            clickedInside = true;
                            break;
                        }
                    }
                    catch (err) {
                        // ignore
                    }
                }
            }
            if (!clickedInside) {
                this._handleClose('outside-pointer');
            }
        };
        this._shadow = this.attachShadow({ mode: 'open' });
        this._uniqueId = `enhanced-select-${Math.random().toString(36).substr(2, 9)}`;
        this._rendererHelpers = this._buildRendererHelpers();
        // Merge global config with component-level config
        this._config = selectConfig.getConfig();
        this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled });
        this._syncEngineSelectionConfig();
        // Initialize state
        const host = this;
        this._state = {
            get isOpen() {
                return host._engine.state.popup === 'open';
            },
            isBusy: false,
            isSearching: false,
            currentPage: this._config.infiniteScroll.initialPage || 1,
            totalPages: 1,
            selectedIndices: new Set(),
            selectedItems: new Map(),
            activeIndex: -1,
            searchQuery: '',
            loadedItems: [],
            groupedItems: [],
            preserveScrollPosition: false,
            lastScrollPosition: 0,
            lastNotifiedQuery: null,
            lastNotifiedResultCount: 0,
            isExpanded: false,
        };
        // Create DOM structure (W1-R10A: static structure built by the structure
        // owner; the component keeps a single authoritative reference to each part).
        const structure = buildStructure({
            uniqueId: this._uniqueId,
            placeholder: this._config.placeholder,
            enabled: this._config.enabled,
            searchable: this._config.searchable,
            styles: this._config.styles,
            clearControl: {
                icon: this._config.clearControl.icon,
                ariaLabel: this._config.clearControl.ariaLabel,
            },
        }, (hasCustomArrow) => {
            // Host-level marker reflecting custom-arrow presence (never flattens the
            // built-in fallback SVG).
            if (hasCustomArrow) {
                this.setAttribute('data-custom-arrow', 'true');
            }
            else {
                this.removeAttribute('data-custom-arrow');
            }
        }, EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS);
        this._structure = structure;
        this._container = structure.container;
        this._inputContainer = structure.inputContainer;
        this._inputContent = structure.inputContent;
        this._input = structure.input;
        this._selectedLabelTooltip = structure.selectedLabelTooltip;
        this._selectedLabelTooltipTextMeasure =
            structure.selectedLabelTooltipTextMeasure;
        this._arrowContainer = structure.arrowContainer;
        this._clearControl = structure.clearControl;
        this._clearControlIcon = structure.clearControlIcon;
        this._dropdown = structure.dropdown;
        this._syncDropdownConfigInlineStyles();
        this._optionsContainer = structure.optionsContainer;
        this._liveRegion = structure.liveRegion;
        this._errorDescription = structure.errorDescription;
        // Initialize styles BEFORE assembling DOM (order matters in shadow DOM)
        this._initializeStyles();
        this._syncStyleConfigVariables();
        // NOTE: _syncDirectionConfig moved to connectedCallback to comply with Web Components spec
        // (cannot call setAttribute on host element in constructor)
        this._assembleDOM();
        // W1-R2: construct the global-style mirroring lifecycle owner. It needs
        // the host, shadow root and options container (all present post-assembly).
        // Pass a minimal host adapter (only the members the subsystem needs), not
        // the whole component, so the module stays decoupled from the selection engine.
        const mirrorHost = this;
        this._globalStyleMirroring = new GlobalStyleMirroring({
            host: {
                hostElement: mirrorHost,
                get isConnected() { return mirrorHost.isConnected; },
                get shadowRoot() { return mirrorHost.shadowRoot; },
                matches: (selectors) => mirrorHost.matches(selectors),
                closest: (selectors) => mirrorHost.closest(selectors),
                getOptionsContainer: () => mirrorHost._optionsContainer ?? null,
            },
            cache: EnhancedSelect._mirroredStylesheetTextCache,
            cacheLimit: EnhancedSelect._MIRRORED_STYLESHEET_CACHE_LIMIT,
            onChanged: (detail) => this._track('style', 'globalStylesMirroringChanged', detail),
        });
        // W1-R4B: popup presentation subsystem. It owns only the dropdown's DOM
        // presentational lifecycle; it receives the element plus a narrow predicate
        // (the engine remains authoritative for open/closed state), never `this`.
        this._popupPresentation = new PopupPresentation({
            popup: this._dropdown,
            isSemanticallyClosed: () => !this._state.isOpen,
        });
        // W1-R9B: interactive listeners are (re)acquired on connect, not at
        // construction, so their lifetime is symmetric with disconnect.
        this._initializeObservers();
        this._syncComboboxAccessibility();
        this._syncListboxAccessibility();
    }
    connectedCallback() {
        this._hasEverConnected = true;
        // Adapter capability marker without adding a field to the public class
        // declaration. React-node remove icons require the isolated root contract.
        this.setAttribute('data-smilodon-react-icon-portals', 'isolated-v1');
        // register instance
        EnhancedSelect._instances.add(this);
        this._runEngineEffects(this._engine.dispatch({ type: 'CONNECT' }));
        this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled }));
        this._chipPresenter.observeTargets();
        this._connectionLifecycle.attach();
        // W1-R9B: acquire interactive listeners on every connect (bind is idempotent).
        this._attachEventListeners();
        // WORKAROUND: Force display style on host element for Angular compatibility
        // Angular's rendering seems to not apply :host styles correctly in some cases
        // Must be done in connectedCallback when element is attached to DOM
        this.style.display = 'block';
        // Sync direction attribute (must be in connectedCallback, not constructor)
        this._syncDirectionConfig();
        this._syncArrowContainerFlowState();
        this._observeArrowPositionAncestors();
        this._syncComboboxAccessibility();
        if (this._dataRequestCoordinator || this._dataLoadingConfig.protocol === 'acknowledged') {
            // Acknowledged dispatch remains behind the explicit readiness
            // gate; reconnect only restores observer ownership here.
            this._initializeObservers();
        }
        if (this._optionRenderer || this._classMap || this._groupHeaderRenderer) {
            this._setGlobalStylesMirroring(true);
        }
        // Load initial data if server-side is enabled
        if (this._config.serverSide.enabled && this._config.serverSide.initialSelectedValues) {
            this._loadInitialSelectedItems();
        }
        // Re-render options after connect so SelectOption instances created while
        // disconnected (common in Vue/Nuxt client mounting) receive connectedCallback.
        if (this._state.loadedItems.length > 0 || this._state.groupedItems.length > 0) {
            this._renderOptions();
            this._updateInputDisplay();
        }
        // Emit open event if configured to start open
        if (this._config.callbacks.onOpen) {
            this._config.callbacks.onOpen();
        }
        if (this._acknowledged.consumeDeferredStart()) {
            this.startDataLoading();
        }
    }
    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue === newValue)
            return;
        // W1-R9C: observed-attribute → reconciliation mapping is owned by the
        // configuration lifecycle coordinator (branch order preserved).
        this._configurationLifecycle.handleObservedAttribute(name);
    }
    disconnectedCallback() {
        this._arrowPositionAncestorObserver?.disconnect();
        this._arrowPositionAncestorObserver = null;
        this.removeAttribute('data-smilodon-arrow-in-flow');
        this._cancelOpenSelectedScroll();
        this._cancelLatestChipScroll();
        this._cancelChipRemovalScroll();
        this._chipRemovalScrollUserInteracting = false;
        this._clearChipPresentation();
        this._busyPresentation.cancel();
        this._acknowledged.disconnect();
        // A disconnected popup must not retain a visual exit or a live timer.
        this._popupPresentation.hideImmediately();
        // unregister instance
        EnhancedSelect._instances.delete(this);
        if (this._state.isOpen) {
            this._handleClose('disconnect');
        }
        this._runEngineEffects(this._engine.dispatch({ type: 'DISCONNECT' }));
        this._connectionLifecycle.detach();
        this._chipPresenter.hide(true);
        this._chipPresenter.disconnectObservation();
        this._asyncGeneration += 1;
        this._cancelGuardedVirtualWindowUpdate();
        this._clearLifecycleTasks();
        this._destroyGuardedVirtualizer(true);
        this._virtualizationScope = {
            ...this._virtualizationScope,
            mountedKeys: [],
        };
        Array.from(this._optionsContainer.children)
            .filter((element) => element.hasAttribute('data-index') || element.hasAttribute('data-virtual-spacer'))
            .forEach((element) => element.remove());
        // Cleanup observers
        this._resizeObserver?.disconnect();
        this._intersectionObserver?.disconnect();
        if (this._busyTimeout)
            clearTimeout(this._busyTimeout);
        if (this._typeTimeout)
            clearTimeout(this._typeTimeout);
        if (this._searchTimeout)
            clearTimeout(this._searchTimeout);
        this._endMultiScrollDrag();
        // W1-R9B: release ALL interactive listeners (delegated/control handlers),
        // not just the arrow click, so a detached element keeps no live handler.
        this._interactiveEvents.unbind();
        this._renderScheduler.reset();
        this._globalStyleMirroring?.teardown();
    }
    _setGlobalStylesMirroring(enabled) {
        // Policy stays here; execution + lifecycle + diagnostics wiring live in the
        // mirroring subsystem (which emits globalStylesMirroringChanged via onChanged).
        this._globalStyleMirroring.setEnabled(enabled);
    }
    /** Narrow host adapter for the mirroring subsystem (theme projection target). */
    getOptionsContainer() {
        return this._optionsContainer ?? null;
    }
    /** Lifecycle-observability proxies: delegate to the mirroring subsystem. */
    get _globalStylesObserver() {
        return this._globalStyleMirroring?.globalStylesObserver ?? null;
    }
    get _themeContextObserver() {
        return this._globalStyleMirroring?.themeContextObserver ?? null;
    }
    get _globalStylesContainer() {
        return this._globalStyleMirroring?.globalStylesContainer ?? null;
    }
    _areClassMapsEqual(left, right) {
        if (left === right)
            return true;
        if (!left || !right)
            return false;
        const leftKeys = Object.keys(left);
        const rightKeys = Object.keys(right);
        if (leftKeys.length !== rightKeys.length)
            return false;
        return leftKeys.every((key) => left[key] === right[key]);
    }
    _setLifecycleTimeout(callback, delay = 0) {
        const id = window.setTimeout(() => {
            this._lifecycleTimers.delete(id);
            if (!this.isConnected)
                return;
            callback();
        }, delay);
        this._lifecycleTimers.add(id);
        return id;
    }
    _requestLifecycleFrame(callback) {
        const id = requestAnimationFrame(() => {
            this._lifecycleRafs.delete(id);
            if (!this.isConnected)
                return;
            callback();
        });
        this._lifecycleRafs.add(id);
        return id;
    }
    _clearLifecycleTasks() {
        for (const id of this._lifecycleTimers) {
            clearTimeout(id);
        }
        this._lifecycleTimers.clear();
        for (const id of this._lifecycleRafs) {
            cancelAnimationFrame(id);
        }
        this._lifecycleRafs.clear();
    }
    _setCssVariable(name, value) {
        if (value == null || value === '') {
            this.style.removeProperty(name);
            return;
        }
        this.style.setProperty(name, String(value));
    }
    _applyStyleVariableMap(styleConfig, variableMap) {
        Object.entries(variableMap).forEach(([styleKey, variableName]) => {
            this._setCssVariable(variableName, styleConfig?.[styleKey]);
        });
    }
    _getDisabledOptionBehavior() {
        const behavior = this._config.selection.disabledOptionBehavior ?? {};
        return {
            selectable: behavior.selectable === true,
            hoverable: behavior.hoverable === true,
            focusable: behavior.focusable === true,
            closeOnClick: behavior.closeOnClick === true,
        };
    }
    _isDisabledOptionSelectable(item) {
        return Boolean(item?.disabled) && this._getDisabledOptionBehavior().selectable;
    }
    _isOptionSelectionBlocked(item) {
        return Boolean(item?.disabled) && !this._isDisabledOptionSelectable(item);
    }
    _isPhase2DevRuntime() {
        const env = globalThis.process?.env?.NODE_ENV;
        return env !== 'production';
    }
    _getDuplicateKeyPolicy() {
        return this._isPhase2DevRuntime() ? 'throw' : 'warn';
    }
    _warnPhase2(message) {
        if (this._isPhase2DevRuntime() && typeof console !== 'undefined') {
            console.warn(message);
        }
    }
    _getItemValue(item) {
        return this._config.serverSide.getValueFromItem?.(item) ?? item?.value ?? item;
    }
    _getItemLabel(item) {
        return this._config.serverSide.getLabelFromItem?.(item) ?? item?.label ?? String(item);
    }
    _createEngineItemAdapter() {
        return createDefaultItemAdapter({
            getValue: (item) => this._getItemValue(item),
            getLabel: (item) => this._getItemLabel(item),
            isDisabled: (item) => Boolean(item?.disabled),
            getGroupKey: (item) => {
                const group = item?.group;
                return group == null ? null : String(group);
            },
            onIndexFallback: (message) => this._warnPhase2(message),
        });
    }
    _getBlockedDisabledKeys() {
        const keys = this._itemRegistry.records
            .filter((record) => record.disabled && this._isOptionSelectionBlocked(record.item))
            .map((record) => record.key);
        for (const entry of this._getSelectedEntries()) {
            if (this._isOptionSelectionBlocked(entry.item))
                keys.push(entry.key);
        }
        return keys;
    }
    _syncEngineSelectionConfig() {
        const required = Boolean(this._input?.hasAttribute('required'));
        const disabledKeys = this._getBlockedDisabledKeys();
        this._engine.dispatch({
            type: 'SELECTION_CONFIG_CHANGED',
            multiple: this._config.selection.mode === 'multi',
            required,
            allowDeselect: this._config.selection.allowDeselect === true,
            maxSelections: this._config.selection.maxSelections ?? 0,
            disabledKeys,
        });
        if (this._state) {
            this._syncLegacySelectionFromEngine();
            this._syncLegacyActiveFromEngine();
            this._assertSelectionProjection('selection config');
            this._assertActiveProjection('selection config');
        }
    }
    _rebuildItemRegistry(items = this._state.loadedItems, stagedRegistry) {
        // Build first so duplicate-key rejection leaves the previous runtime intact.
        const registry = stagedRegistry ?? createItemRegistry(items, this._itemAdapter, {
            duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
        });
        const activeKey = this._engine.state.activeKey;
        const anchorKey = this._rangeAnchorKey;
        this._itemRegistry = registry;
        this._state.loadedItems = items;
        this._registryItemsRef = items;
        const disabledKeys = this._getBlockedDisabledKeys();
        this._rangeAnchorKey = anchorKey !== null && registry.keyToRecord.has(anchorKey) ? anchorKey : null;
        this._engine.dispatch({
            type: 'ITEMS_REGISTERED',
            keys: registry.records.map((record) => record.key),
            disabledKeys,
        });
        if (activeKey !== null && registry.keyToRecord.get(activeKey)?.disabled) {
            this._dispatchActiveKey(null, 'programmatic', 'items registered with disabled active key');
        }
        else {
            this._syncLegacyActiveFromEngine();
        }
        // Selection projection + consistency assertion for the post-registration
        // snapshot are published exactly once, by _syncEngineSelectionConfig (which
        // always re-projects and asserts once _state exists — true for every real
        // _rebuildItemRegistry call; the constructor's pre-_state call is a no-op).
        this._syncEngineSelectionConfig();
    }
    _ensureRegistryCurrent() {
        if (this._registryItemsRef !== this._state.loadedItems
            || this._itemRegistry.records.length !== this._state.loadedItems.length
            || this._itemRegistry.records.some((record, index) => record.item !== this._state.loadedItems[index])) {
            this._rebuildItemRegistry();
            return;
        }
        this._syncLegacySelectionFromEngine();
        this._syncLegacyActiveFromEngine();
        this._assertSelectionProjection('registry read');
        this._assertActiveProjection('registry read');
    }
    _getRecordByIndex(index) {
        const key = this._itemRegistry.indexToKey.get(index);
        return key === undefined ? null : this._itemRegistry.keyToRecord.get(key) ?? null;
    }
    _getSelectedEntries() {
        if (!this._state)
            return [];
        return resolveSelectedEntries(this._engine.state.selectedKeys, this._itemRegistry, this._selectedRecordCache);
    }
    _syncLegacySelectionFromEngine() {
        const selectedKeys = this._engine.state.selectedKeys;
        // Prune/refresh the retained cache and project legacy indices/items in a
        // single pass over selectedKeys (parity with the pre-extraction loop count).
        const projection = this._selectedRecordCache.reconcileAndProject(selectedKeys, this._itemRegistry);
        this._state.selectedIndices = projection.selectedIndices;
        this._state.selectedItems = projection.selectedItems;
    }
    /**
     * SM-144 — refresh genuinely detached selected records through the single
     * `SelectedRecordCache`. A detached record is a selected identity ABSENT from
     * the current accepted dataset (not merely an unmounted option). `relabel`
     * returns the refreshed item for a key, or `undefined` to leave it unchanged.
     * Only keys retained by the cache are touched; the accepted dataset is the
     * coordinator's authority and is never mutated here.
     */
    _refreshDetachedSelectedRecords(relabel) {
        let changed = false;
        for (const key of [...this._selectedRecordCache.keys()]) {
            const entry = this._getSelectedEntries().find((candidate) => candidate.key === key);
            const current = entry ?? this._selectedRecordCache.resolve(key, this._itemRegistry);
            if (!current)
                continue;
            const nextItem = relabel(key, current.item);
            if (nextItem === undefined)
                continue;
            const refreshed = buildRetainedRecord({ key, index: current.index, item: nextItem }, this._getItemLabel(nextItem), this._getItemValue(nextItem));
            this._selectedRecordCache.retain(key, refreshed);
            changed = true;
        }
        if (!changed)
            return;
        // Re-render chips/input and refresh tooltip measurements for new labels.
        this._updateInputDisplay();
        this._chipPresenter.observeTargets();
        this._chipPresenter.refreshMeasurements();
    }
    /**
     * Read-only enumeration of genuinely detached selected records: selected
     * identities that are absent from the current accepted item registry. Mirrors
     * the lookup used by `_refreshDetachedSelectedRecords` without mutating any
     * state, so the controller can validate detached replacements before the
     * authoritative presentation-refresh commit.
     */
    _enumerateDetachedSelectedRecords() {
        const detached = [];
        const selectedEntries = this._getSelectedEntries();
        for (const key of [...this._selectedRecordCache.keys()]) {
            if (this._itemRegistry.keyToRecord.has(key))
                continue;
            const entry = selectedEntries.find((candidate) => candidate.key === key);
            const current = entry ?? this._selectedRecordCache.resolve(key, this._itemRegistry);
            if (!current)
                continue;
            detached.push({ key, item: current.item });
        }
        return detached;
    }
    _projectedSelectedKeysSnapshot() {
        return projectedSelectedKeysSnapshot(this._state.selectedIndices, this._itemRegistry);
    }
    _assertSelectionProjection(context) {
        if (!this._isPhase2DevRuntime())
            return;
        assertSelectionProjection({ selectedIndices: this._state.selectedIndices, selectedItems: this._state.selectedItems }, this._engine.state.selectedKeys, this._itemRegistry, context);
    }
    _projectedActiveKeySnapshot() {
        return projectedActiveKeySnapshot(this._state.activeIndex, this._itemRegistry);
    }
    _syncLegacyActiveFromEngine() {
        this._state.activeIndex = projectActive(this._engine.state.activeKey, this._itemRegistry).activeIndex;
        this._syncLegacyActiveAria();
    }
    _assertActiveProjection(context) {
        if (!this._isPhase2DevRuntime())
            return;
        assertActiveProjection({ activeIndex: this._state.activeIndex }, this._engine.state.activeKey, this._itemRegistry, context);
    }
    _dispatchActiveKey(key, reason, context) {
        const effects = this._engine.dispatch({ type: 'ACTIVE_KEY_CHANGED', key, reason });
        this._runEngineEffects(effects);
        this._syncLegacyActiveFromEngine();
        this._assertActiveProjection(context);
    }
    _clearDisabledEngineActive(context) {
        const activeKey = this._engine.state.activeKey;
        if (activeKey !== null && this._itemRegistry.keyToRecord.get(activeKey)?.disabled) {
            this._dispatchActiveKey(null, 'programmatic', context);
        }
        else {
            this._syncLegacyActiveFromEngine();
            this._assertActiveProjection(context);
        }
    }
    /**
     * @deprecated Test/backward-compatibility shim. Production active-state authority is engine.activeKey.
     * Kept for existing renderer tests; component mutation paths dispatch by key.
     */
    _mirrorLegacyActive(reason, context) {
        this._dispatchActiveKey(this._projectedActiveKeySnapshot(), reason, context);
    }
    _dispatchSelection(event, context) {
        this._engine.dispatch(event);
        this._syncLegacySelectionFromEngine();
        this._assertSelectionProjection(context);
    }
    /**
     * @deprecated Test/backward-compatibility shim. Production selection authority is engine.selectedKeys.
     * Kept for existing styling tests; dispatches to engine authority.
     */
    _mirrorLegacySelection(event, context) {
        this._dispatchSelection(event, context);
    }
    _requestSelectionReplacement(entries, reason, context) {
        for (const entry of entries) {
            const record = this._itemRegistry.keyToRecord.get(entry.key)
                ?? this._selectedRecordCache.resolve(entry.key, this._itemRegistry)
                ?? buildRetainedRecord(entry, this._getItemLabel(entry.item), this._getItemValue(entry.item));
            this._selectedRecordCache.retain(entry.key, record);
        }
        this._dispatchSelection({ type: 'REPLACE_SELECTION_REQUEST', keys: entries.map(({ key }) => key), reason }, context);
    }
    _registerShadowItems(indices) {
        const keys = indices.map((index) => this._itemRegistry.indexToKey.get(index)).filter((key) => key !== undefined);
        this._engine.dispatch({ type: 'ITEMS_REGISTERED', keys, disabledKeys: this._getBlockedDisabledKeys() });
        this._clearDisabledEngineActive('visible items');
        this._assertSelectionProjection('visible items');
    }
    _syncLegacyActiveAria() {
        this._syncComboboxAccessibility();
    }
    _syncStyleConfigVariables() {
        const styles = this._config.styles;
        if (!styles)
            return;
        this._syncLoaderClassNames();
        this._applyStyleVariableMap(styles.option, {
            background: '--select-option-bg',
            backgroundColor: '--select-option-bg',
            color: '--select-option-color',
            border: '--select-option-border',
            borderBottom: '--select-option-border-bottom',
            borderRadius: '--select-option-border-radius',
            boxShadow: '--select-option-shadow',
            transform: '--select-option-transform',
            padding: '--select-option-padding',
            margin: '--select-option-margin',
            fontSize: '--select-option-font-size',
            fontWeight: '--select-option-font-weight',
            lineHeight: '--select-option-line-height',
            textAlign: '--select-option-text-align',
            zIndex: '--select-option-z-index',
        });
        this._applyStyleVariableMap(styles.selectedOption, {
            background: '--select-option-selected-bg',
            backgroundColor: '--select-option-selected-bg',
            color: '--select-option-selected-color',
            border: '--select-option-selected-border',
            borderBottom: '--select-option-selected-border-bottom',
            borderRadius: '--select-option-selected-border-radius',
            boxShadow: '--select-option-selected-shadow',
            transform: '--select-option-selected-transform',
            fontWeight: '--select-option-selected-weight',
        });
        this._applyStyleVariableMap(styles.hoverOption, {
            background: '--select-option-hover-bg',
            backgroundColor: '--select-option-hover-bg',
            color: '--select-option-hover-color',
            border: '--select-option-hover-border',
            borderBottom: '--select-option-hover-border-bottom',
            boxShadow: '--select-option-hover-shadow',
            transform: '--select-option-hover-transform',
        });
        this._applyStyleVariableMap(styles.activeOption, {
            background: '--select-option-active-bg',
            backgroundColor: '--select-option-active-bg',
            color: '--select-option-active-color',
            border: '--select-option-active-border',
            outline: '--select-option-active-outline',
            outlineOffset: '--select-option-active-outline-offset',
            boxShadow: '--select-option-active-shadow',
            transform: '--select-option-active-transform',
        });
        this._applyStyleVariableMap(styles.disabledOption, {
            background: '--select-option-disabled-bg',
            backgroundColor: '--select-option-disabled-bg',
            color: '--select-option-disabled-color',
            border: '--select-option-disabled-border',
            borderBottom: '--select-option-disabled-border-bottom',
            opacity: '--select-option-disabled-opacity',
            cursor: '--select-option-disabled-cursor',
        });
        this._applyStyleVariableMap(styles.selectedIndicator, {
            width: '--select-option-selected-indicator-width',
            height: '--select-option-selected-indicator-height',
            background: '--select-option-selected-indicator-bg',
            backgroundColor: '--select-option-selected-indicator-bg',
            borderRadius: '--select-option-selected-indicator-radius',
            left: '--select-option-selected-indicator-left',
            right: '--select-option-selected-indicator-right',
            top: '--select-option-selected-indicator-top',
            transform: '--select-option-selected-indicator-transform',
            animation: '--select-option-selected-indicator-animation',
        });
        this._setCssVariable('--select-option-selected-indicator-display', this._config.selection.showSelectedIndicator === false
            ? 'none'
            : styles.selectedIndicator?.display);
        this._applyStyleVariableMap(styles.badge, {
            width: '--select-badge-width',
            minWidth: '--select-badge-min-width',
            maxWidth: '--select-badge-max-width',
            height: '--select-badge-height',
            minHeight: '--select-badge-min-height',
            padding: '--select-badge-padding',
            margin: '--select-badge-margin',
            gap: '--select-badge-gap',
            background: '--select-badge-bg',
            backgroundColor: '--select-badge-bg',
            color: '--select-badge-color',
            border: '--select-badge-border',
            borderRadius: '--select-badge-border-radius',
            boxShadow: '--select-badge-shadow',
            fontSize: '--select-badge-font-size',
            fontWeight: '--select-badge-font-weight',
            lineHeight: '--select-badge-line-height',
            letterSpacing: '--select-badge-letter-spacing',
        });
        this._applyStyleVariableMap(styles.badgeHover, {
            background: '--select-badge-hover-bg',
            backgroundColor: '--select-badge-hover-bg',
            color: '--select-badge-hover-color',
            border: '--select-badge-hover-border',
            boxShadow: '--select-badge-hover-shadow',
            transform: '--select-badge-hover-transform',
        });
        this._applyStyleVariableMap(styles.badgeActive, {
            background: '--select-badge-active-bg',
            backgroundColor: '--select-badge-active-bg',
            color: '--select-badge-active-color',
            border: '--select-badge-active-border',
            boxShadow: '--select-badge-active-shadow',
            transform: '--select-badge-active-transform',
        });
        this._applyStyleVariableMap(styles.badgeLabel, {
            color: '--select-badge-label-color',
            fontSize: '--select-badge-label-font-size',
            fontWeight: '--select-badge-label-font-weight',
            lineHeight: '--select-badge-label-line-height',
            letterSpacing: '--select-badge-label-letter-spacing',
            textAlign: '--select-badge-label-text-align',
        });
        this._applyStyleVariableMap(styles.badgeRemove, {
            width: '--select-badge-remove-size',
            height: '--select-badge-remove-size',
            minWidth: '--select-badge-remove-min-width',
            minHeight: '--select-badge-remove-min-height',
            marginLeft: '--select-badge-remove-margin-left',
            background: '--select-badge-remove-bg',
            backgroundColor: '--select-badge-remove-bg',
            border: '--select-badge-remove-border',
            borderRadius: '--select-badge-remove-radius',
            color: '--select-badge-remove-color',
            fontSize: '--select-badge-remove-font-size',
            fontWeight: '--select-badge-remove-font-weight',
        });
        this._applyStyleVariableMap(styles.badgeRemoveIcon, {
            width: '--select-badge-remove-icon-size',
            height: '--select-badge-remove-icon-size',
            color: '--select-badge-remove-icon-color',
            fontSize: '--select-badge-remove-icon-font-size',
            lineHeight: '--select-badge-remove-icon-line-height',
            transform: '--select-badge-remove-icon-transform',
            opacity: '--select-badge-remove-icon-opacity',
        });
        this._applyStyleVariableMap(styles.badgeRemoveHover, {
            background: '--select-badge-remove-hover-bg',
            backgroundColor: '--select-badge-remove-hover-bg',
            color: '--select-badge-remove-hover-color',
            border: '--select-badge-remove-hover-border',
            boxShadow: '--select-badge-remove-hover-shadow',
            transform: '--select-badge-remove-hover-transform',
        });
        this._applyStyleVariableMap(styles.badgeRemoveActive, {
            background: '--select-badge-remove-active-bg',
            backgroundColor: '--select-badge-remove-active-bg',
            color: '--select-badge-remove-active-color',
            border: '--select-badge-remove-active-border',
            boxShadow: '--select-badge-remove-active-shadow',
            transform: '--select-badge-remove-active-transform',
        });
        this._applyStyleVariableMap(styles.groupHeader, {
            padding: '--select-group-header-padding',
            margin: '--select-group-header-margin',
            color: '--select-group-header-color',
            background: '--select-group-header-bg',
            backgroundColor: '--select-group-header-bg',
            border: '--select-group-header-border',
            borderBottom: '--select-group-header-border-bottom',
            borderRadius: '--select-group-header-border-radius',
            boxShadow: '--select-group-header-shadow',
            textAlign: '--select-group-header-text-align',
            fontSize: '--select-group-header-font-size',
            fontWeight: '--select-group-header-weight',
            textTransform: '--select-group-header-text-transform',
            letterSpacing: '--select-group-header-letter-spacing',
            position: '--select-group-header-position',
            top: '--select-group-header-top',
            zIndex: '--select-group-header-z-index',
        });
        this._applyStyleVariableMap(styles.loader, {
            gap: '--select-loader-gap',
            padding: '--select-loader-padding',
            color: '--select-loader-color',
            background: '--select-loader-bg',
            backgroundColor: '--select-loader-bg',
            fontSize: '--select-loader-font-size',
            textAlign: '--select-loader-text-align',
            alignItems: '--select-loader-align-items',
            justifyContent: '--select-loader-justify-content',
        });
    }
    _syncLoaderClassNames(additionalTarget) {
        const classNames = new Set((this._config.styles.classNames?.loader ?? '').split(/\s+/).filter(Boolean));
        const targets = [
            this._busyBucket,
            this._optionsContainer?.querySelector('.searching-state'),
            additionalTarget,
        ].filter((element) => Boolean(element));
        for (const target of targets) {
            target.classList.remove(...this._managedLoaderClasses);
            target.classList.add(...classNames);
        }
        this._managedLoaderClasses = classNames;
    }
    _syncDropdownPlacement() {
        // R10C: placement resolution + data-placement reflection owned by the
        // PopupGeometryCoordinator.
        this._popupGeometry.syncPlacement();
    }
    _syncDirectionConfig() {
        if (!this.isConnected)
            return;
        this.setAttribute('dir', this._config.direction ?? 'ltr');
    }
    _setIconContent(target, markup, fallback) {
        const content = markup && markup.trim() ? markup : fallback;
        let fallbackTarget = target.querySelector(':scope > [data-smilodon-fallback-icon]');
        if (!fallbackTarget) {
            fallbackTarget = document.createElement('span');
            fallbackTarget.setAttribute('data-smilodon-fallback-icon', '');
            target.prepend(fallbackTarget);
        }
        if (!target.querySelector(':scope > [data-smilodon-react-icon-root]')) {
            const portalRoot = document.createElement('span');
            portalRoot.setAttribute('data-smilodon-react-icon-root', '');
            target.append(portalRoot);
        }
        // Only Core's fallback subtree is replaceable. React may reconcile a
        // separate portal root beneath this stable icon target.
        fallbackTarget.replaceChildren();
        if (content.trim().startsWith('<')) {
            fallbackTarget.innerHTML = content;
            return;
        }
        fallbackTarget.textContent = content;
    }
    _syncInputContainerMode() {
        if (!this._inputContainer || !this._input)
            return;
        const isMulti = this._config.selection.mode === 'multi';
        this._inputContainer.classList.toggle('input-container--multi', isMulti);
        this._inputContainer.classList.toggle('input-container--single', !isMulti);
        if (isMulti) {
            this._input.style.flex = '1 0 var(--select-multi-input-min-width, 96px)';
            this._input.style.width = 'auto';
            this._input.style.minWidth = 'var(--select-multi-input-min-width, 96px)';
        }
        else {
            this._input.style.flex = '1 1 auto';
            this._input.style.width = '100%';
            this._input.style.minWidth = '0';
        }
        this._syncMultiSelectDisplayConfig();
    }
    _syncMultiSelectDisplayConfig() {
        if (!this._inputContainer || !this._input)
            return;
        const isMulti = this._config.selection.mode === 'multi';
        const mode = this._config.multiSelectDisplay?.mode ?? 'wrap';
        const dragEnabled = this._config.multiSelectDisplay?.dragScroll !== false;
        if (!isMulti) {
            this._inputContainer.removeAttribute('data-multi-scroll-mode');
            this._inputContainer.removeAttribute('data-drag-scroll');
            this._inputContainer.classList.remove('is-dragging-scroll');
            this._inputContainer.style.removeProperty('--select-multi-input-max-height-config');
            this._inputContainer.style.removeProperty('--select-multi-input-overflow-x-config');
            this._inputContainer.style.removeProperty('--select-multi-input-overflow-y-config');
            this._inputContainer.style.removeProperty('--select-multi-input-flex-wrap-config');
            this._inputContainer.style.removeProperty('--select-multi-input-align-content-config');
            return;
        }
        const configuredMaxHeight = this._config.multiSelectDisplay?.maxHeight;
        const defaultMaxHeight = '160px';
        let maxHeight = configuredMaxHeight ?? 'none';
        let overflowX = this._config.multiSelectDisplay?.overflowX ?? 'hidden';
        let overflowY = this._config.multiSelectDisplay?.overflowY ?? 'hidden';
        let flexWrap = 'wrap';
        let alignContent = 'flex-start';
        if (mode === 'vertical') {
            maxHeight = configuredMaxHeight ?? defaultMaxHeight;
            overflowY = this._config.multiSelectDisplay?.overflowY ?? 'auto';
        }
        else if (mode === 'horizontal') {
            maxHeight = configuredMaxHeight ?? defaultMaxHeight;
            overflowX = this._config.multiSelectDisplay?.overflowX ?? 'auto';
            overflowY = this._config.multiSelectDisplay?.overflowY ?? 'hidden';
            flexWrap = 'nowrap';
            alignContent = 'center';
        }
        this._inputContainer.setAttribute('data-multi-scroll-mode', mode);
        this._inputContainer.setAttribute('data-drag-scroll', String(dragEnabled && mode === 'horizontal'));
        this._inputContainer.style.setProperty('--select-multi-input-max-height-config', maxHeight);
        this._inputContainer.style.setProperty('--select-multi-input-overflow-x-config', overflowX);
        this._inputContainer.style.setProperty('--select-multi-input-overflow-y-config', overflowY);
        this._inputContainer.style.setProperty('--select-multi-input-flex-wrap-config', flexWrap);
        this._inputContainer.style.setProperty('--select-multi-input-align-content-config', alignContent);
    }
    _canUseHorizontalMultiScroll(target) {
        if (this._config.selection.mode !== 'multi')
            return false;
        if ((this._config.multiSelectDisplay?.mode ?? 'wrap') !== 'horizontal')
            return false;
        if (this._config.multiSelectDisplay?.dragScroll === false)
            return false;
        if (!target)
            return true;
        if (target.closest('.dropdown-arrow-container, .clear-control-button, .badge-remove'))
            return false;
        if (target.matches('.select-input'))
            return false;
        return true;
    }
    _isScrollableMultiSelectMode() {
        if (this._config.selection.mode !== 'multi')
            return false;
        const mode = this._config.multiSelectDisplay?.mode ?? 'wrap';
        return mode === 'vertical' || mode === 'horizontal';
    }
    _isPointerOnInputScrollbar(event) {
        if (!this._isScrollableMultiSelectMode())
            return false;
        const rect = this._inputContent.getBoundingClientRect();
        const verticalScrollbarWidth = this._inputContent.offsetWidth - this._inputContent.clientWidth;
        const horizontalScrollbarHeight = this._inputContent.offsetHeight - this._inputContent.clientHeight;
        if (verticalScrollbarWidth > 0
            && event.clientX >= rect.right - verticalScrollbarWidth
            && event.clientX <= rect.right
            && event.clientY >= rect.top
            && event.clientY <= rect.bottom) {
            return true;
        }
        if (horizontalScrollbarHeight > 0
            && event.clientY >= rect.bottom - horizontalScrollbarHeight
            && event.clientY <= rect.bottom
            && event.clientX >= rect.left
            && event.clientX <= rect.right) {
            return true;
        }
        return false;
    }
    _beginMultiScrollDrag(e) {
        const scrollHost = this._inputContent;
        this._noteChipRemovalScrollUserIntent();
        this._multiScrollDrag.active = true;
        this._multiScrollDrag.moved = false;
        this._multiScrollDrag.pointerId = e.pointerId;
        this._multiScrollDrag.startX = e.clientX;
        this._multiScrollDrag.startScrollLeft = scrollHost.scrollLeft;
        this._inputContainer.classList.add('is-dragging-scroll');
        try {
            scrollHost.setPointerCapture(e.pointerId);
        }
        catch (_error) {
            // ignore pointer capture issues
        }
    }
    _updateMultiScrollDrag(e) {
        if (!this._multiScrollDrag.active || this._multiScrollDrag.pointerId !== e.pointerId)
            return;
        const deltaX = e.clientX - this._multiScrollDrag.startX;
        if (Math.abs(deltaX) > 3) {
            this._multiScrollDrag.moved = true;
        }
        this._inputContent.scrollLeft = this._multiScrollDrag.startScrollLeft - deltaX;
    }
    _endMultiScrollDrag(pointerId) {
        if (!this._multiScrollDrag.active)
            return;
        if (pointerId != null && this._multiScrollDrag.pointerId !== pointerId)
            return;
        try {
            if (this._multiScrollDrag.pointerId >= 0) {
                this._inputContent.releasePointerCapture(this._multiScrollDrag.pointerId);
            }
        }
        catch (_error) {
            // ignore pointer capture issues
        }
        this._multiScrollDrag.active = false;
        this._multiScrollDrag.pointerId = -1;
        this._inputContainer.classList.remove('is-dragging-scroll');
    }
    _syncDropdownConfigInlineStyles() {
        if (!this._dropdown)
            return;
        const toCssProperty = (property) => {
            if (property.startsWith('--'))
                return property;
            if (property === 'cssFloat')
                return 'float';
            return property.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`);
        };
        const configured = new Map();
        for (const [property, value] of Object.entries(this._config.styles.dropdown ?? {})) {
            if (value === undefined || value === null || String(value).trim() === '')
                continue;
            configured.set(toCssProperty(property), String(value));
        }
        const style = this._dropdown.style;
        const readValue = (property) => style.getPropertyValue(property).trim();
        const readSnapshot = (property) => ({
            value: readValue(property),
            priority: style.getPropertyPriority(property),
        });
        const sameSnapshot = (left, right) => left.value === right.value && left.priority === right.priority;
        const readBorderParts = () => new Map(DROPDOWN_BORDER_LONGHANDS.map((part) => [part, readSnapshot(part)]));
        const restoreValue = (property, value, priority) => {
            if (value)
                style.setProperty(property, value, priority);
            else
                style.removeProperty(property);
        };
        for (const [property, previousOwnership] of this._dropdownConfigInlineStyles) {
            const currentValue = readValue(property);
            const currentPriority = style.getPropertyPriority(property);
            const isStillCoreOwned = currentValue === previousOwnership.appliedValue
                && currentPriority === previousOwnership.appliedPriority;
            const previousValue = isStillCoreOwned ? previousOwnership.previousValue : currentValue;
            const previousPriority = isStillCoreOwned ? previousOwnership.previousPriority : currentPriority;
            const nextValue = configured.get(property);
            const relatedBorderParts = previousOwnership.relatedBorderParts;
            if (nextValue === undefined) {
                const borderPartRestorations = relatedBorderParts
                    ? [...relatedBorderParts].map(([part, ownership]) => {
                        const current = readSnapshot(part);
                        return [part, sameSnapshot(current, ownership.applied) ? ownership.previous : current];
                    })
                    : [];
                if (isStillCoreOwned)
                    restoreValue(property, previousValue, previousPriority);
                for (const [part, restore] of borderPartRestorations) {
                    restoreValue(part, restore.value, restore.priority);
                }
                // A shorthand and a longhand can both own the same border components.
                // When one layer is released, rebase any still-active layer whose saved
                // baseline came from the released layer's applied value. Otherwise the
                // final release can resurrect an intermediate Core value instead of
                // the consumer-authored declaration.
                if (relatedBorderParts) {
                    for (const [otherProperty, otherOwnership] of this._dropdownConfigInlineStyles) {
                        if (otherProperty === property || !otherOwnership.relatedBorderParts)
                            continue;
                        for (const [part, released] of relatedBorderParts) {
                            const other = otherOwnership.relatedBorderParts.get(part);
                            if (!other)
                                continue;
                            const current = readSnapshot(part);
                            if (sameSnapshot(current, other.applied) && sameSnapshot(other.previous, released.applied)) {
                                otherOwnership.relatedBorderParts.set(part, {
                                    ...other,
                                    previous: released.previous,
                                });
                            }
                        }
                    }
                }
                this._dropdownConfigInlineStyles.delete(property);
                continue;
            }
            const tracksBorderParts = property === 'border' || property === 'border-width';
            const beforeBorderParts = tracksBorderParts ? readBorderParts() : undefined;
            style.setProperty(property, nextValue);
            const afterBorderParts = tracksBorderParts ? readBorderParts() : undefined;
            let nextRelatedBorderParts;
            if (beforeBorderParts && afterBorderParts) {
                nextRelatedBorderParts = new Map();
                for (const part of DROPDOWN_BORDER_LONGHANDS) {
                    const before = beforeBorderParts.get(part);
                    const after = afterBorderParts.get(part);
                    const previous = relatedBorderParts?.get(part);
                    if (previous || !sameSnapshot(before, after)) {
                        nextRelatedBorderParts.set(part, {
                            previous: previous && sameSnapshot(before, previous.applied) ? previous.previous : before,
                            applied: after,
                        });
                    }
                }
            }
            this._dropdownConfigInlineStyles.set(property, {
                appliedValue: readValue(property),
                appliedPriority: style.getPropertyPriority(property),
                previousValue,
                previousPriority,
                ...(nextRelatedBorderParts ? { relatedBorderParts: nextRelatedBorderParts } : {}),
            });
            configured.delete(property);
        }
        for (const [property, value] of configured) {
            const previousValue = readValue(property);
            const previousPriority = style.getPropertyPriority(property);
            const tracksBorderParts = property === 'border' || property === 'border-width';
            const beforeBorderParts = tracksBorderParts ? readBorderParts() : undefined;
            style.setProperty(property, value);
            const afterBorderParts = tracksBorderParts ? readBorderParts() : undefined;
            let relatedBorderParts;
            if (beforeBorderParts && afterBorderParts) {
                relatedBorderParts = new Map();
                for (const part of DROPDOWN_BORDER_LONGHANDS) {
                    const before = beforeBorderParts.get(part);
                    const after = afterBorderParts.get(part);
                    if (!sameSnapshot(before, after))
                        relatedBorderParts.set(part, { previous: before, applied: after });
                }
            }
            this._dropdownConfigInlineStyles.set(property, {
                appliedValue: readValue(property),
                appliedPriority: style.getPropertyPriority(property),
                previousValue,
                previousPriority,
                ...(relatedBorderParts ? { relatedBorderParts } : {}),
            });
        }
    }
    _syncArrowContainerFlowState() {
        if (!this._arrowContainer)
            return;
        const position = getComputedStyle(this._arrowContainer).position;
        const shouldMarkInFlow = position === 'static' || position === 'relative';
        if (this.hasAttribute('data-smilodon-arrow-in-flow') === shouldMarkInFlow)
            return;
        if (shouldMarkInFlow)
            this.setAttribute('data-smilodon-arrow-in-flow', '');
        else
            this.removeAttribute('data-smilodon-arrow-in-flow');
    }
    /**
     * A position token can be inherited from a layout ancestor. Observe only
     * that existing ancestor chain so class/style changes resync the marker;
     * no polling or document-wide subtree observer is needed.
     */
    _observeArrowPositionAncestors() {
        this._arrowPositionAncestorObserver?.disconnect();
        this._arrowPositionAncestorObserver = null;
        if (typeof MutationObserver === 'undefined')
            return;
        const ancestors = [];
        let ancestor = this.parentElement;
        while (ancestor) {
            ancestors.push(ancestor);
            ancestor = ancestor.parentElement;
        }
        if (ancestors.length === 0)
            return;
        const observer = new MutationObserver(() => {
            if (this.isConnected)
                this._syncArrowContainerFlowState();
        });
        for (const node of ancestors) {
            observer.observe(node, { attributes: true, attributeFilter: ['class', 'style'] });
        }
        this._arrowPositionAncestorObserver = observer;
    }
    _assembleDOM() {
        // W1-R10A: fixed assembly order + listbox/aria-owns wiring is owned by the
        // structure module; the behavioural post-assembly sync stays here.
        assembleStructure(this._shadow, this._structure, this._uniqueId);
        this._syncInputContainerMode();
        this._syncClearControlState();
    }
    _initializeStyles() {
        const style = document.createElement('style');
        style.textContent = DEFAULT_ENHANCED_SELECT_STYLES;
        // Insert as first child to ensure styles are processed first
        if (this._shadow.firstChild) {
            this._shadow.insertBefore(style, this._shadow.firstChild);
        }
        else {
            this._shadow.appendChild(style);
        }
    }
    _isArrowOrClearControlEvent(event) {
        const path = event.composedPath();
        return ((this._arrowContainer != null && path.includes(this._arrowContainer)) ||
            (this._clearControl != null && path.includes(this._clearControl)));
    }
    _attachEventListeners() {
        // W1-R9B: the interactive listeners are declared here as descriptors and
        // their acquisition/release is owned by `_interactiveEvents`. Handler logic
        // stays in this component; the owner only holds the listener lifetime.
        const bindings = [];
        const shadow = this._shadow;
        bindings.push({ target: shadow, type: 'pointerover', listener: (event) => this._chipPresenter.handlePointerOver(event) });
        bindings.push({ target: shadow, type: 'pointerout', listener: (event) => this._chipPresenter.handlePointerOut(event) });
        bindings.push({ target: shadow, type: 'focusin', listener: (event) => this._chipPresenter.handleFocusIn(event) });
        bindings.push({ target: shadow, type: 'focusout', listener: (event) => this._chipPresenter.handleFocusOut(event) });
        bindings.push({ target: shadow, type: 'keydown', listener: (event) => {
                const keyboardEvent = event;
                if (keyboardEvent.key !== 'Escape' || this._selectedLabelTooltip.hidden)
                    return;
                keyboardEvent.preventDefault();
                keyboardEvent.stopPropagation();
                this._chipPresenter.dismiss();
            } });
        // Arrow click handler
        if (this._arrowContainer) {
            // SM-ARROW-REOPEN-01: the arrow container is a plain <div> (not a focus
            // sink), and the input-container pointerdown handler deliberately returns
            // early for arrow targets (`_isArrowOrClearControlEvent`). Nothing then
            // prevents the browser's default pointerdown focus transfer, so pressing
            // the arrow (including slotted SVG/path) blurs the focused input and
            // moves focus to <body>. The input blur handler schedules a delayed
            // close; when the click handler reopens the popup, that schedule is still
            // live and, once the original input has lost focus to <body>, it closes
            // the freshly reopened popup. Preserve focus on the trigger at
            // pointerdown time, exactly like the clear control and option paths do.
            // The click handler below remains the sole owner of open/close intent.
            // Primary button only; middle/right buttons and non-primary pointers
            // fall through unchanged.
            bindings.push({ target: this._arrowContainer, type: 'pointerdown', listener: (event) => {
                    if (this._config.enabled && event.button === 0) {
                        event.preventDefault();
                    }
                } });
            this._boundArrowClick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                // delegate to the existing open/close helpers so we don't accidentally
                // drift out of sync with the logic in those methods (focus, events,
                // scroll-to-selected, etc.)
                if (this._state.isOpen && this._config.selection.toggleOnTriggerClick !== false) {
                    this._handleClose();
                }
                else if (!this._state.isOpen) {
                    this._handleOpen('pointer');
                }
            };
            bindings.push({ target: this._arrowContainer, type: 'click', listener: this._boundArrowClick });
        }
        if (this._clearControl) {
            const clearControl = this._clearControl;
            bindings.push({ target: clearControl, type: 'pointerdown', listener: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                } });
            bindings.push({ target: clearControl, type: 'click', listener: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    this._handleClearControlClick();
                } });
        }
        // Input container click - focus input and open dropdown
        // Prevent the original pointer event from bubbling/causing default focus behavior
        // which can interfere with option click handling when opening the dropdown
        bindings.push({ target: this._inputContainer, type: 'pointerdown', listener: (e) => {
                // Prevent propagation to document click listener but do NOT preventDefault.
                // Allow default so browser events (click) on newly opened options still fire.
                // e.stopPropagation(); // BUG: By stopping propagation here, the document click listener doesn't see it, which is fine for not closing it. But be very careful.
                if (!this._config.enabled)
                    return;
                if (this._isArrowOrClearControlEvent(e))
                    return;
                const target = e.target;
                if (this._isPointerOnInputScrollbar(e)) {
                    this._suppressNextOpenClick = true;
                    return;
                }
                const isHorizontalMultiMode = this._config.selection.mode === 'multi'
                    && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal';
                const enableHorizontalDrag = this._canUseHorizontalMultiScroll(target);
                if (enableHorizontalDrag && e.button === 0) {
                    this._beginMultiScrollDrag(e);
                    this._suppressNextOpenClick = false;
                    e.preventDefault();
                    return;
                }
                // If we clicked the container, but not the input itself, we must prevent default
                // otherwise the browser moves focus from our input to the body, immediately triggering blur.
                if (target && !target.matches('.select-input')) {
                    e.preventDefault();
                }
                const clickedInput = Boolean(target && target.matches('.select-input'));
                if (this._state.isOpen &&
                    this._config.selection.toggleOnTriggerClick !== false &&
                    !isHorizontalMultiMode &&
                    !enableHorizontalDrag &&
                    !(clickedInput && this._config.searchable)) {
                    this._handleClose();
                    return;
                }
                const wasClosed = !this._state.isOpen;
                if (wasClosed) {
                    this._handleOpen('pointer');
                }
                // Focus the input (do not prevent default behavior for input itself)
                this._applyFocusIntent('input', 'input-container-trigger');
                // If we just opened the dropdown, transfer pointer capture to the
                // options container so the subsequent pointerup lands there instead of
                // staying with the input container (which would swallow the event).
                if (wasClosed && this._optionsContainer && typeof e.pointerId === 'number') {
                    try {
                        this._optionsContainer.setPointerCapture(e.pointerId);
                    }
                    catch (_err) {
                        // Some browsers may throw if element is not yet "connected"; ignore
                    }
                }
            } });
        bindings.push({ target: this._inputContainer, type: 'click', listener: (e) => {
                const isHorizontalMultiMode = this._config.selection.mode === 'multi'
                    && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal';
                if (!this._config.enabled || !isHorizontalMultiMode) {
                    this._suppressNextOpenClick = false;
                    this._multiScrollDrag.moved = false;
                    return;
                }
                if (this._isArrowOrClearControlEvent(e)) {
                    this._suppressNextOpenClick = false;
                    this._multiScrollDrag.moved = false;
                    return;
                }
                if (this._suppressNextOpenClick || this._multiScrollDrag.moved || this._isPointerOnInputScrollbar(e)) {
                    this._suppressNextOpenClick = false;
                    this._multiScrollDrag.moved = false;
                    return;
                }
                this._suppressNextOpenClick = false;
                this._multiScrollDrag.moved = false;
                if (!this._state.isOpen) {
                    this._handleOpen('pointer');
                }
                this._applyFocusIntent('input', 'input-container-activation');
            } });
        bindings.push({ target: this._inputContent, type: 'pointermove', listener: (e) => {
                this._updateMultiScrollDrag(e);
            } });
        bindings.push({ target: this._inputContent, type: 'pointerup', listener: (e) => {
                this._endMultiScrollDrag(e.pointerId);
            } });
        bindings.push({ target: this._inputContent, type: 'pointercancel', listener: (e) => {
                this._endMultiScrollDrag(e.pointerId);
            } });
        bindings.push({ target: this._inputContent, type: 'wheel', options: { passive: false }, listener: (e) => {
                if (this._config.selection.mode === 'multi'
                    && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal') {
                    const primaryDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                    if (primaryDelta !== 0) {
                        this._noteChipRemovalScrollUserIntent();
                        this._inputContent.scrollLeft += primaryDelta;
                    }
                    e.preventDefault();
                }
            } });
        // Input container click - prevent event from reaching document listener
        bindings.push({ target: this._container, type: 'click', listener: (e) => {
                e.stopPropagation();
            } });
        // Input focus/blur
        bindings.push({ target: this._input, type: 'focus', listener: () => {
                this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_GAINED' }));
                this._handleOpen();
            } });
        // When the input loses focus we normally close the dropdown, but
        // clicking an option will blur the input before the option's click
        // handler executes. To avoid the blur timer closing the dropdown
        // prematurely we use a short-lived flag that is set whenever we start
        // interacting with the options container. The close callback checks this
        // flag and skips closing if the user is about to click an option.
        bindings.push({ target: this._input, type: 'blur', listener: (e) => {
                this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_LOST' }));
                const related = e.relatedTarget;
                if (related && (this._shadow.contains(related) || this._container.contains(related))) {
                    return;
                }
                // Delay to allow option click/focus transitions
                this._setLifecycleTimeout(() => {
                    if (this._suppressBlurClose) {
                        // another pointerdown inside options is in progress; keep open
                        return;
                    }
                    const active = document.activeElement;
                    if (active && (this._shadow.contains(active) || this._container.contains(active))) {
                        return;
                    }
                    this._handleClose('blur');
                }, 150);
            } });
        // Input search
        bindings.push({ target: this._input, type: 'input', listener: (e) => {
                if (!this._config.searchable)
                    return;
                const query = e.target.value;
                this._chipPresenter.clearDismissedInput();
                this._handleSearch(query);
            } });
        const findOptionElement = (event) => {
            const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
            for (const node of path) {
                if (!(node instanceof Element))
                    continue;
                if (node.matches('select-option[data-sm-index], [data-sm-selectable][data-sm-index], [data-selectable][data-index]')) {
                    return node;
                }
            }
            return null;
        };
        const resolveOptionRecord = (event, option = findOptionElement(event)) => {
            if (!option)
                return null;
            const index = Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index'));
            if (!Number.isSafeInteger(index) || index < 0)
                return null;
            this._ensureRegistryCurrent();
            const record = this._getRecordByIndex(index);
            return record ? { option, record } : null;
        };
        // Option presses happen inside the options container, which is a sibling of
        // the input container. Without preventing the default mousedown focus
        // transition, the browser moves focus from the focused input to <body>,
        // firing the input blur. The delayed blur-close then races the 150ms
        // suppress flag; under slow frames (heavily loaded CI) the flag expires
        // first and the popup closes spuriously mid multi-select interaction
        // (Issue #143 / #169). Preventing the default keeps focus on the input and
        // removes the race entirely. The delegated click still selects the option;
        // wheel/scroll on the list is unaffected.
        bindings.push({ target: this._optionsContainer, type: 'pointerdown', listener: (event) => {
                this._suppressBlurClose = true;
                this._setLifecycleTimeout(() => {
                    this._suppressBlurClose = false;
                }, 150); // Increased timeout to ensure click finishes before blur checks
                // Preserve input focus for pointer interaction with an option. Primary
                // button only; secondary buttons and non-option targets fall through.
                // This mirrors the input-container pointerdown guard that stops focus
                // moving to <body> when the container (not the input) is pressed.
                if (event.button === 0 && findOptionElement(event)) {
                    event.preventDefault();
                }
                const option = findOptionElement(event);
                if (!option?.matches('[aria-disabled="true"], .smilodon-option--disabled, .disabled'))
                    return;
                const resolved = resolveOptionRecord(event, option);
                if (!resolved || !resolved.record.disabled)
                    return;
                if (this._getDisabledOptionBehavior().selectable)
                    return;
                event.preventDefault();
            } });
        // Delegated click listener for improved event handling (robust across shadow DOM)
        const handleOptionEvent = (e) => {
            const resolved = resolveOptionRecord(e);
            if (!resolved)
                return;
            const behavior = this._getDisabledOptionBehavior();
            if (resolved.record.disabled && !behavior.selectable) {
                e.preventDefault();
                if (behavior.closeOnClick)
                    this._handleClose('disabled-option-click');
                return;
            }
            this._selectOption(resolved.record.index, {
                shiftKey: e.shiftKey,
                toggleKey: e.ctrlKey || e.metaKey,
            });
        };
        bindings.push({ target: this._optionsContainer, type: 'click', listener: handleOptionEvent });
        // Keyboard navigation
        bindings.push({ target: this._input, type: 'keydown', listener: (e) => this._handleKeydown(e) });
        this._interactiveEvents.bind(bindings);
    }
    _initializeObservers() {
        // Disconnect existing observer if any
        if (this._intersectionObserver) {
            this._intersectionObserver.disconnect();
            this._intersectionObserver = undefined;
        }
        if (this._dataLoadingConfig.protocol === 'acknowledged'
            && (!this._dataRequestCoordinator || !this._acknowledgedReady))
            return;
        // Intersection observer for infinite scroll
        if (this._config.infiniteScroll.enabled) {
            const acknowledged = Boolean(this._dataRequestCoordinator && this._dataLoadingConfig.protocol === 'acknowledged');
            if (acknowledged && typeof IntersectionObserver === 'undefined')
                return;
            let observer;
            try {
                observer = new IntersectionObserver((entries) => {
                    if (this._intersectionObserver !== observer)
                        return;
                    entries.forEach((entry) => {
                        if (acknowledged) {
                            if (!this._acknowledgedReady || !this.isConnected || entry.target !== this._loadMoreTrigger)
                                return;
                            if (!entry.isIntersecting) {
                                this._dataRequestCoordinator?.setSentinelIntersecting(false);
                                return;
                            }
                            if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling)
                                return;
                            const actions = this._dataRequestCoordinator?.setSentinelIntersecting(true) ?? [];
                            this._dispatchAcknowledgedActions(actions);
                            return;
                        }
                        if (entry.isIntersecting && !this._state.isBusy) {
                            this._loadMoreItems();
                        }
                    });
                }, acknowledged
                    ? { root: this._optionsContainer, threshold: 0.1 }
                    : { threshold: 0.1 });
                this._intersectionObserver = observer;
            }
            catch (error) {
                this._intersectionObserver = undefined;
                if (!acknowledged)
                    throw error;
            }
        }
    }
    async _loadInitialSelectedItems() {
        if (!this._config.serverSide.fetchSelectedItems || !this._config.serverSide.initialSelectedValues) {
            return;
        }
        // Display-only resolution: no render/emit/scroll (the connect path renders
        // after all initial loads settle).
        await this._selectedResolver.resolve(this._config.serverSide.initialSelectedValues, {
            context: 'initial selected items',
            render: false,
            updateInputDisplay: true,
            emitChange: false,
            scrollToSelected: false,
        });
    }
    /**
     * Materialize fetched selected items into the registry and request selection
     * replacement (which performs the SelectedRecordCache retention ordering).
     * Called by the resolver so this collaborator doesn't depend on registry
     * internals; the resolver only sequences the lifecycle around it.
     */
    _buildSelectedRegistryAndReplace(items, context) {
        const fetchedRegistry = createItemRegistry(items, this._itemAdapter, {
            duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
        });
        this._requestSelectionReplacement(fetchedRegistry.records, 'external-value-sync', context);
    }
    _runEngineEffects(effects) {
        this._effectRunner.run(effects, {
            focusTrigger: () => {
                this._applyFocusIntent('input', 'engine-focus-trigger');
            },
            syncAria: () => {
                this._syncPopupAria();
            },
        });
    }
    _syncPopupAria() {
        if (!this._input)
            return;
        this._syncComboboxAccessibility();
    }
    _syncComboboxAccessibility() {
        if (!this._input || !this._engine || !this._state)
            return;
        const accessibilityState = deriveAccessibilityState(this._engine.state, {
            searchable: this._config.searchable,
            readonly: !this._config.searchable,
            invalid: this._hasError,
            label: {
                ariaLabel: this.getAttribute('aria-label')?.trim() || null,
                ariaDescription: this.getAttribute('aria-description')?.trim() || null,
            },
            errorMessage: this._errorMessage,
            errorDescriptionId: this._hasError && this._errorMessage ? this._errorDescription?.id ?? null : null,
        });
        const effects = computeAccessibilityEffects(accessibilityState, {
            controlsId: this._dropdown?.id || null,
            optionKeys: [],
        }).filter((effect) => effect.type === 'SYNC_COMBOBOX_ARIA');
        applyAccessibilityEffects(effects, {
            combobox: this._input,
            getOptionByKey: (key) => {
                if (!this._state.isOpen)
                    return null;
                const index = this._itemRegistry.keyToIndex.get(key);
                return index === undefined ? null : this._getOptionElementByIndex(index);
            },
        });
        this._chipPresenter.refreshMeasurements();
    }
    _getSelectedLabelForTrigger(trigger) {
        const entries = this._getSelectedEntries();
        if (trigger === this._input) {
            if (this._config.selection.mode !== 'single')
                return null;
            const item = entries[0]?.item;
            if (item === undefined)
                return null;
            const label = this._getItemLabel(item);
            return this._input.value === label ? label : null;
        }
        if (!trigger.classList.contains('selection-badge-label'))
            return null;
        const key = this._selectedLabelKeys.get(trigger);
        if (key === undefined)
            return null;
        const entry = entries.find((candidate) => candidate.key === key);
        if (!entry)
            return null;
        const label = this._getItemLabel(entry.item);
        return trigger.textContent === label ? label : null;
    }
    _isSelectedLabelTruncated(trigger) {
        if (!trigger.isConnected)
            return false;
        return trigger.clientWidth > 0 && trigger.scrollWidth > trigger.clientWidth + 1;
    }
    _getSelectedLabelTooltipContent(trigger) {
        if (trigger === this._input && this._config.searchable) {
            const visibleText = this._input.value;
            const pendingQuery = this._acknowledgedPendingSearchQuery;
            const committedQuery = this._state.searchQuery;
            const isPendingQuery = pendingQuery !== null && pendingQuery.length > 0 && visibleText === pendingQuery;
            const isCommittedQuery = committedQuery.length > 0 && visibleText === committedQuery;
            if (visibleText.length > 0 && (isPendingQuery || isCommittedQuery)) {
                return { kind: 'search-query', text: visibleText };
            }
        }
        const selectedLabel = this._getSelectedLabelForTrigger(trigger);
        return selectedLabel === null ? null : { kind: 'selected-label', text: selectedLabel };
    }
    _isSelectedLabelTooltipContentTruncated(trigger, content) {
        if (trigger !== this._input)
            return this._isSelectedLabelTruncated(trigger);
        if (!trigger.isConnected || !content.text)
            return false;
        const style = getComputedStyle(this._input);
        const measure = this._selectedLabelTooltipTextMeasure;
        measure.textContent = content.text;
        const mirroredProperties = [
            'font',
            'font-family',
            'font-size',
            'font-style',
            'font-weight',
            'font-stretch',
            'font-variant',
            'font-kerning',
            'font-feature-settings',
            'font-variation-settings',
            'letter-spacing',
            'word-spacing',
            'text-transform',
            'direction',
            'unicode-bidi',
        ];
        for (const property of mirroredProperties) {
            const value = style.getPropertyValue(property);
            if (value)
                measure.style.setProperty(property, value);
        }
        const contentWidth = measure.getBoundingClientRect().width;
        const inputStyle = style;
        const horizontalPadding = Number.parseFloat(inputStyle.paddingLeft) + Number.parseFloat(inputStyle.paddingRight);
        const textIndent = Number.parseFloat(inputStyle.textIndent) || 0;
        const availableWidth = this._input.clientWidth - (Number.isFinite(horizontalPadding) ? horizontalPadding : 0) - textIndent;
        return availableWidth > 0 && contentWidth > availableWidth + 1;
    }
    _isSelectedLabelVisibleInViewport(trigger) {
        if (!trigger.classList.contains('selection-badge-label'))
            return true;
        const viewport = this._inputContent;
        const triggerRect = trigger.getBoundingClientRect();
        const viewportRect = viewport.getBoundingClientRect();
        // DOM-only test environments do not calculate layout rectangles. Leave
        // visibility indeterminate there; browser measurement handles real layout.
        if (triggerRect.width === 0 && triggerRect.height === 0
            && viewportRect.width === 0 && viewportRect.height === 0)
            return true;
        const left = viewportRect.left + viewport.clientLeft;
        const top = viewportRect.top + viewport.clientTop;
        const right = left + viewport.clientWidth;
        const bottom = top + viewport.clientHeight;
        return triggerRect.right > left && triggerRect.left < right
            && triggerRect.bottom > top && triggerRect.top < bottom;
    }
    // W1-R12A: whether the input is a tooltip observation target. Faithful to the
    // former `_observeSelectedLabelTooltipTargets` predicate.
    _shouldObserveSelectedLabelTooltipInput() {
        const hasSingleSelection = this._config.selection.mode === 'single'
            && this._getSelectedEntries().length > 0;
        const inputContent = this._getSelectedLabelTooltipContent(this._input);
        return hasSingleSelection || inputContent?.kind === 'search-query';
    }
    _syncListboxAccessibility() {
        if (!this._dropdown || !this._engine || !this._state)
            return;
        const derivedState = deriveAccessibilityState(this._engine.state, {
            label: { ariaLabel: this.getAttribute('aria-label')?.trim() || null },
        });
        const accessibilityState = {
            ...derivedState,
            // The component's existing busy lifecycle is not yet mirrored to engine dataStatus.
            // Host presentation busy is additive only for the accepted acknowledged
            // protocol; legacy host attributes remain inert for listbox semantics.
            busy: this._state.isBusy || (this._dataLoadingConfig.protocol === 'acknowledged'
                && this.getAttribute('aria-busy') === 'true'),
        };
        const effects = computeAccessibilityEffects(accessibilityState, {
            controlsId: this._dropdown.id || null,
            optionKeys: [],
        }).filter((effect) => effect.type === 'SYNC_LISTBOX_ARIA');
        applyAccessibilityEffects(effects, { listbox: this._dropdown });
    }
    _syncRenderedOptionAccessibility() {
        if (!this._optionsContainer || !this._engine || !this._state)
            return;
        const optionTargets = new Map();
        this._optionsContainer.querySelectorAll('[data-index]').forEach((option) => {
            const index = Number(option.getAttribute('data-index'));
            if (!Number.isFinite(index))
                return;
            const key = this._itemRegistry.indexToKey.get(index);
            if (key !== undefined)
                optionTargets.set(key, option);
        });
        if (optionTargets.size === 0)
            return;
        const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
            controlsId: this._dropdown?.id || null,
            optionKeys: [...optionTargets.keys()],
        }).filter((effect) => effect.type === 'SYNC_OPTION_ARIA');
        applyAccessibilityEffects(effects, {
            getOptionByKey: (key) => optionTargets.get(key) ?? null,
        });
    }
    _applyFocusIntent(target, reason, focusTarget) {
        const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
            optionKeys: [],
            focusIntents: [{ target, reason }],
        }).filter((effect) => effect.type === 'FOCUS_INTENT');
        applyAccessibilityEffects(effects, {
            focusTargets: {
                input: target === 'input' ? this._input : null,
                clearButton: target === 'clear-button' ? this._clearControl : null,
                getActiveOption: () => target === 'active-option' ? focusTarget ?? null : null,
            },
        }, { applyFocus: true });
    }
    _handleOpen(intent = 'default') {
        if (!this._config.enabled) {
            this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: true }));
            return;
        }
        if (this._state.isOpen)
            return;
        // close any other open selects before proceeding
        EnhancedSelect._instances.forEach(inst => {
            if (inst !== this)
                inst._handleClose();
        });
        const effects = this._engine.dispatch({ type: 'OPEN_REQUEST' });
        if (!effects.some((effect) => effect.type === 'POPUP_OPENED'))
            return;
        this._runEngineEffects(effects);
        // Reopening during exit cancels the old finish callback and restores interactivity.
        this._popupPresentation.presentOpen();
        this._markOpenStart();
        this._scrollToSelectedConfigAtOpen = { ...this._config.scrollToSelected };
        this._openOptionsViewportAnchor = this._scrollToSelectedConfigAtOpen.onOpen === 'preserve'
            ? (this._closedOptionsViewportAnchor ?? this._captureOptionsViewportAnchor())
            : null;
        this._closedOptionsViewportAnchor = null;
        this._selectedOptionsConfigAtOpen = { ...this._config.selectedOptions };
        this._selectedOptionsSelectionAtOpen = this._config.selectedOptions.placement === 'selected-first'
            ? new Set(this._engine.state.selectedKeys)
            : null;
        this.setAttribute('data-open', 'true');
        this._liftStackingAncestors();
        this._updateArrowRotation();
        // Pointer opening must not turn the previous selection or stale active key
        // into a synthetic hover-like highlight. Clear engine identity before the
        // options are rendered so built-in and custom renderers share the same state.
        if (intent === 'pointer') {
            this._dispatchActiveKey(null, 'open', 'pointer dropdown open');
        }
        // Render options when opening
        this._renderOptions();
        this._syncDropdownPlacement();
        if (intent !== 'pointer')
            this._setInitialActiveOption();
        this._emit('open', {});
        this._config.callbacks.onOpen?.();
        this._announce('Options expanded');
        this._scheduleOpenSelectedScroll();
    }
    _handleClose(reason = 'programmatic') {
        if (this._state.isOpen) {
            this._closedOptionsViewportAnchor = this._captureOptionsViewportAnchor();
        }
        const effects = this._engine.dispatch({ type: 'CLOSE_REQUEST', reason });
        if (!effects.some((effect) => effect.type === 'POPUP_CLOSED'))
            return;
        this._cancelOpenSelectedScroll();
        this._selectedOptionsSelectionAtOpen = null;
        this.removeAttribute('data-open');
        this._restoreLiftedAncestors();
        this._popupGeometry.applyPlacementAttribute();
        this._updateArrowRotation();
        // Engine + ARIA close immediately. Only the visual panel waits for exit.
        this._runEngineEffects(effects);
        this._popupPresentation.beginExit(reason === 'disconnect' || !this.isConnected);
        this._emit('close', {});
        this._config.callbacks.onClose?.();
        this._announce('Options collapsed');
    }
    /**
     * Defer the one automatic selected-option positioning operation until the
     * dropdown's own entrance geometry has settled. Logical active/ARIA state
     * remains synchronous in _setInitialActiveOption().
     *
     * W1-R11A: the deferred operation lifecycle (generation, entrance-settling
     * scheduling, user-interaction/scroll cancellation, bounded cleanup) is owned
     * by the OpenSelectedScrollController. This method only supplies the current
     * opening config and delegates.
     */
    _scheduleOpenSelectedScroll() {
        this._openSelectedScroll.schedule({
            enabled: this._scrollToSelectedConfigAtOpen.enabled,
            onOpen: this._scrollToSelectedConfigAtOpen.onOpen,
        });
    }
    _cancelOpenSelectedScroll() {
        this._openSelectedScroll.cancel();
    }
    /** Executes the deferred scroll target in the current open-selected operation. */
    _runOpenSelectedScroll(onOpen) {
        if (onOpen === 'preserve') {
            this._restorePreservedOptionsViewport();
        }
        else {
            this._scrollToSelected({
                onlyIfNeeded: onOpen === 'reveal',
                setActive: false,
                config: this._scrollToSelectedConfigAtOpen,
            });
        }
    }
    _captureOptionsViewportAnchor() {
        const scroller = this._optionsContainer;
        const scrollTop = scroller.scrollTop;
        const order = this._renderPlan.filteredKeys.slice();
        const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
        const viewportBottom = viewportTop + scroller.clientHeight;
        const visible = Array.from(scroller.querySelectorAll('[data-sm-selectable], [data-selectable]'))
            .map((option) => ({ option, rect: option.getBoundingClientRect() }))
            .filter(({ rect }) => rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom)
            .sort((left, right) => left.rect.top - right.rect.top)[0];
        if (visible) {
            const sourceIndex = Number(visible.option.getAttribute('data-sm-index') ?? visible.option.getAttribute('data-index'));
            const key = Number.isInteger(sourceIndex) ? this._itemRegistry.indexToKey.get(sourceIndex) ?? null : null;
            if (key !== null) {
                return { key, offset: visible.rect.top - viewportTop, scrollTop, order };
            }
        }
        const anchorVirtualizer = this._guarded.virtualizerInstance;
        if (anchorVirtualizer && order.length > 0
            && typeof anchorVirtualizer.computeWindow === 'function') {
            const viewportHeight = this._resolveGuardedViewportHeight();
            const index = anchorVirtualizer.computeWindow(scrollTop, viewportHeight).startIndex;
            const key = order[index] ?? null;
            if (key !== null) {
                return {
                    key,
                    offset: anchorVirtualizer.cumulativeOffset(index) - scrollTop,
                    scrollTop,
                    order,
                };
            }
        }
        return { key: null, offset: 0, scrollTop, order };
    }
    /** Restore the previous visible option only when this opening changed order. */
    _restorePreservedOptionsViewport() {
        const anchor = this._openOptionsViewportAnchor;
        this._openOptionsViewportAnchor = null;
        if (!anchor)
            return;
        const nextOrder = this._renderPlan.filteredKeys;
        const nextPositionByKey = new Map(nextOrder.map((key, index) => [key, index]));
        const orderChanged = anchor.order.some((key, oldIndex) => {
            const nextIndex = nextPositionByKey.get(key);
            return nextIndex !== undefined && nextIndex !== oldIndex;
        });
        if (!orderChanged)
            return;
        const scroller = this._optionsContainer;
        const viewportHeight = this._resolveGuardedViewportHeight() || scroller.clientHeight;
        let targetScrollTop = null;
        if (anchor.key !== null) {
            const displayIndex = this._renderPlan.displayIndexByKey.get(anchor.key);
            if (displayIndex !== undefined) {
                const sourceIndex = this._renderPlan.sourceIndexByKey.get(anchor.key);
                const option = sourceIndex === undefined ? null : this._getOptionElementByIndex(sourceIndex);
                const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
                const optionTop = option?.getBoundingClientRect().top;
                if (option && option.getBoundingClientRect().height > 0 && Number.isFinite(optionTop)) {
                    targetScrollTop = scroller.scrollTop + optionTop - viewportTop - anchor.offset;
                }
                else if (this._guarded.virtualizerInstance) {
                    targetScrollTop = this._guarded.virtualizerInstance.cumulativeOffset(displayIndex) - anchor.offset;
                }
            }
        }
        if (targetScrollTop === null)
            targetScrollTop = anchor.scrollTop;
        let maxScrollTop = Number.POSITIVE_INFINITY;
        if (this._guarded.virtualizerInstance) {
            maxScrollTop = Math.max(0, this._guarded.virtualizerInstance.cumulativeOffset(nextOrder.length) - viewportHeight);
        }
        else if (scroller.scrollHeight > 0 && scroller.clientHeight > 0) {
            maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        }
        targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
        if (Math.abs(targetScrollTop - scroller.scrollTop) < 1)
            return;
        // The coordinator owns this single restoration write. The virtualizer may
        // update its mounted window in response, but it must not issue a second
        // physical positioning correction for this transaction.
        this._guarded.setScrollTop(targetScrollTop);
        scroller.scrollTop = targetScrollTop;
    }
    /** Used only when Element.getAnimations() is unavailable. */
    _getDropdownEntranceFallbackDurationMs() {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
            return 0;
        const style = getComputedStyle(this._dropdown);
        const parseTime = (value) => {
            const trimmed = value.trim();
            const parsed = Number.parseFloat(trimmed);
            if (!Number.isFinite(parsed))
                return 0;
            return trimmed.endsWith('ms') ? parsed : trimmed.endsWith('s') ? parsed * 1000 : 0;
        };
        const animationDurations = style.animationDuration.split(',');
        const animationDelays = style.animationDelay.split(',');
        const animationIterations = style.animationIterationCount.split(',');
        const maxAnimation = Math.max(0, ...animationDurations.map((duration, index) => {
            const count = Number.parseFloat(animationIterations[index % animationIterations.length] ?? '1');
            if (!Number.isFinite(count))
                return 0;
            return parseTime(duration)
                * Math.max(0, count)
                + parseTime(animationDelays[index % animationDelays.length] ?? '0s');
        }));
        const transitionDurations = style.transitionDuration.split(',');
        const transitionDelays = style.transitionDelay.split(',');
        const maxTransition = Math.max(0, ...transitionDurations.map((duration, index) => parseTime(duration) + parseTime(transitionDelays[index % transitionDelays.length] ?? '0s')));
        return Math.min(10000, Math.max(maxAnimation, maxTransition));
    }
    _updateDropdownVisibility() {
        if (this._state.isOpen) {
            this.setAttribute('data-open', 'true');
            this._liftStackingAncestors();
            this._dropdown.style.display = 'block';
            this._syncDropdownPlacement();
        }
        else {
            this.removeAttribute('data-open');
            this._restoreLiftedAncestors();
            this._dropdown.style.display = 'none';
        }
        this._syncComboboxAccessibility();
    }
    _liftStackingAncestors() {
        // R10C: stacking-context ancestor promotion owned by PopupGeometryCoordinator.
        this._popupGeometry.liftStackingAncestors();
    }
    _restoreLiftedAncestors() {
        this._popupGeometry.restore();
    }
    _updateArrowRotation() {
        if (this._arrowContainer) {
            const arrow = this._arrowContainer.querySelector('.dropdown-arrow');
            if (arrow) {
                if (this._state.isOpen) {
                    arrow.classList.add('open');
                }
                else {
                    arrow.classList.remove('open');
                }
            }
        }
    }
    _isPerfEnabled() {
        return typeof globalThis !== 'undefined'
            && globalThis.__SMILODON_DEV__ === true
            && typeof performance !== 'undefined'
            && typeof performance.mark === 'function'
            && typeof performance.measure === 'function';
    }
    _perfMark(name) {
        if (!this._isPerfEnabled())
            return;
        performance.mark(name);
    }
    _perfMeasure(name, start, end) {
        if (!this._isPerfEnabled())
            return;
        performance.measure(name, start, end);
        performance.clearMarks(start);
        performance.clearMarks(end);
        performance.clearMeasures(name);
    }
    _markOpenStart() {
        if (!this._isPerfEnabled())
            return;
        this._pendingFirstRenderMark = true;
        this._perfMark('smilodon-dropdown-open-start');
    }
    _finalizePerfMarks() {
        if (!this._isPerfEnabled()) {
            this._pendingFirstRenderMark = false;
            this._pendingSearchRenderMark = false;
            return;
        }
        if (this._pendingFirstRenderMark) {
            this._pendingFirstRenderMark = false;
            this._perfMark('smilodon-first-render-complete');
            this._perfMeasure('smilodon-dropdown-to-first-render', 'smilodon-dropdown-open-start', 'smilodon-first-render-complete');
        }
        if (this._pendingSearchRenderMark) {
            this._pendingSearchRenderMark = false;
            this._perfMark('smilodon-search-render-complete');
            this._perfMeasure('smilodon-search-to-render', 'smilodon-search-input-last', 'smilodon-search-render-complete');
        }
    }
    /**
     * Filter items by search query (optimized hot path)
     * Uses for-loop with hoisted invariants for better performance
     */
    _filterItemsByQuery(items, query) {
        // Early return for empty query
        if (!query?.trim())
            return items;
        // PERF: Hoist invariants outside loop
        const lowerQuery = query.toLowerCase().trim();
        const getLabelFn = this._config.serverSide.getLabelFromItem
            ?? ((item) => item?.label ?? item?.text ?? String(item));
        const results = [];
        const len = items.length;
        // PERF: for-loop instead of filter (no closure allocation)
        for (let i = 0; i < len; i++) {
            const item = items[i];
            if (item == null)
                continue;
            try {
                const label = getLabelFn(item);
                if (label == null)
                    continue;
                const labelStr = String(label).toLowerCase();
                if (labelStr.includes(lowerQuery)) {
                    results.push(item);
                }
            }
            catch (e) {
                // Silent fail for robustness with external data
                continue;
            }
        }
        return results;
    }
    _handleSearch(query) {
        // W1-R6A: acknowledged branches are owned by the request controller, which
        // preserves latest-wins coalescing, deferred re-dispatch and the local
        // acknowledged setQuery path. Legacy/local-only behavior stays below.
        if (this._acknowledged.handleSearchIntent(query))
            return;
        const previousQuery = this._state.searchQuery;
        const queryPresenceChanged = Boolean(previousQuery) !== Boolean(query);
        this._state.searchQuery = query;
        this._syncClearControlState();
        if (queryPresenceChanged)
            this._chipPresenter.observeTargets();
        this._chipPresenter.refreshMeasurements();
        if (this._dataLoadingConfig.protocol === 'acknowledged') {
            // Local acknowledged search has no remote request, but pagination still
            // belongs to the coordinator's current query generation.
            this._acknowledged.dispatchLocalSearchQuery(query);
        }
        if (query.length > 0) {
            this._perfMark('smilodon-search-input-last');
            this._pendingSearchRenderMark = true;
        }
        else {
            this._pendingSearchRenderMark = false;
        }
        // Clear previous search timeout
        if (this._searchTimeout) {
            clearTimeout(this._searchTimeout);
        }
        // Search immediately - no debouncing for better responsiveness
        // Users expect instant feedback as they type
        this._state.isSearching = false;
        // Ensure dropdown is open when searching
        if (!this._state.isOpen) {
            this._handleOpen();
        }
        else {
            // Filter and render options immediately
            this._renderOptions();
        }
        // PERF: Use optimized filter function
        const filteredItems = this._filterItemsByQuery(this._state.loadedItems, query);
        const count = filteredItems.length;
        // Announce search results for accessibility
        const trimmedQuery = query.trim();
        if (trimmedQuery) {
            this._announce(`${count} result${count !== 1 ? 's' : ''} found for "${query}"`);
        }
        // Only notify if query or result count changed to prevent infinite loops
        if (query !== this._state.lastNotifiedQuery || count !== this._state.lastNotifiedResultCount) {
            this._state.lastNotifiedQuery = query;
            this._state.lastNotifiedResultCount = count;
            // Use setTimeout to avoid synchronous state updates during render
            this._setLifecycleTimeout(() => {
                this._emit('search', { query, results: filteredItems, count });
                this._config.callbacks.onSearch?.(query);
            }, 0);
        }
    }
    _handleKeydown(e) {
        const decision = resolveKeyboardIntent({
            key: e.key,
            modifiers: {
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                metaKey: e.metaKey,
                altKey: e.altKey,
            },
            enabled: this._config.enabled,
            isOpen: this._state.isOpen,
            searchable: this._config.searchable === true,
            selectionMode: this._config.selection.mode,
            targetIsInput: e.target === this._input,
            tooltipVisible: !this._selectedLabelTooltip.hidden,
        });
        if (decision.stopPropagation)
            e.stopPropagation();
        if (decision.preventDefault)
            e.preventDefault();
        const intent = decision.intent;
        if (!intent)
            return;
        const toggleKey = e.ctrlKey || e.metaKey;
        const shiftKey = e.shiftKey;
        // W1-R11B: intent dispatch is owned by NavigationExecutor; the pre-execution
        // tooltip dismissal stays here (it is not a navigation effect). Native Space
        // is intentionally inert (the keydown was shielded from ancestors above).
        if (intent.type === 'dismiss-tooltip') {
            this._chipPresenter.dismiss();
            return;
        }
        this._navigationExecutor.execute(intent, { shiftKey, toggleKey });
    }
    // W1-R11B: boundary execution (first/last). Restored verbatim from the former
    // inline keydown switch case so navigation semantics are unchanged.
    _handleBoundaryIntent(boundary, opts) {
        const { shiftKey, toggleKey } = opts;
        if (this._usesSelectedFirstVisualOrder()) {
            this._moveToVisualBoundary(boundary, { shiftKey, toggleKey });
            return;
        }
        const selectableIndices = this._getSelectableOptionIndices();
        const targetIndex = boundary === 'first'
            ? selectableIndices[0]
            : selectableIndices[selectableIndices.length - 1];
        if (targetIndex === undefined)
            return;
        this._setActive(targetIndex);
        if (this._config.selection.mode === 'multi' && shiftKey) {
            const targetKey = this._itemRegistry.indexToKey.get(targetIndex);
            if (targetKey !== undefined) {
                this._selectKeyboardRange(this._rangeAnchorKey ?? targetKey, targetKey, { clear: !toggleKey });
            }
        }
    }
    // W1-R11B: activation execution. Restored verbatim from the former inline
    // keydown switch case so activation semantics are unchanged.
    _handleActivateIntent(opts) {
        const { shiftKey, toggleKey } = opts;
        const activeKey = this._engine.state.activeKey;
        const currentIndex = activeKey === null ? -1 : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
        if (currentIndex >= 0) {
            this._selectOption(currentIndex, { shiftKey, toggleKey, reason: 'keyboard' });
        }
    }
    _moveActive(delta, opts) {
        if (this._usesSelectedFirstVisualOrder()) {
            const model = this._getVisualNavigationModel();
            if (model.selectableKeys.length === 0)
                return;
            const activeKey = this._engine.state.activeKey;
            const currentPosition = activeKey === null ? undefined : model.selectablePositionByKey.get(activeKey);
            // Load-more is only requested after movement reaches the actual visual end.
            if (delta === 1 && currentPosition === model.selectableKeys.length - 1 && this._requestKeyboardLoadMore())
                return;
            const nextKey = resolveVisualMovement(model, activeKey, delta);
            if (nextKey === null)
                return;
            this._setActiveForVisualKey(nextKey);
            if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
                const anchorKey = this._rangeAnchorKey ?? activeKey ?? nextKey;
                this._rangeAnchorKey = anchorKey;
                this._selectKeyboardRange(anchorKey, nextKey, { clear: !opts.toggleKey });
            }
            return;
        }
        const selectableIndices = this._getSelectableOptionIndices();
        if (selectableIndices.length === 0)
            return;
        const activeKey = this._engine.state.activeKey;
        const currentIndex = activeKey === null ? -1 : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
        const currentPosition = selectableIndices.indexOf(currentIndex);
        const basePosition = currentPosition >= 0
            ? currentPosition
            : delta >= 0
                ? -1
                : selectableIndices.length;
        // The final selectable option is the keyboard pagination boundary.
        // Keep the active option stable while the coordinator requests more data.
        if (delta === 1
            && currentPosition === selectableIndices.length - 1
            && this._requestKeyboardLoadMore())
            return;
        const nextPosition = Math.max(0, Math.min(selectableIndices.length - 1, basePosition + delta));
        const next = selectableIndices[nextPosition];
        this._setActive(next);
        if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
            const nextKey = this._itemRegistry.indexToKey.get(next);
            if (nextKey === undefined)
                return;
            const anchorKey = this._rangeAnchorKey ?? (currentIndex >= 0 ? this._itemRegistry.indexToKey.get(currentIndex) : undefined) ?? nextKey;
            this._rangeAnchorKey = anchorKey;
            this._selectKeyboardRange(anchorKey, nextKey, { clear: !opts?.toggleKey });
        }
    }
    _usesSelectedFirstVisualOrder() {
        return this._selectedOptionsConfigAtOpen.placement === 'selected-first';
    }
    _getVisualNavigationModel() {
        this._ensureRegistryCurrent();
        return createVisualNavigationModel(this._renderPlan.filteredKeys, (key) => {
            const record = this._itemRegistry.keyToRecord.get(key);
            if (!record || record.disabled)
                return false;
            const option = this._getOptionElementByIndex(record.index);
            return option?.getAttribute('aria-disabled') !== 'true';
        });
    }
    _setActiveForVisualKey(key, reason = 'keyboard', options = {}) {
        const sourceIndex = this._renderPlan.sourceIndexByKey.get(key)
            ?? this._itemRegistry.keyToIndex.get(key);
        if (sourceIndex === undefined)
            return;
        this._setActive(sourceIndex, reason, options);
    }
    _moveToVisualBoundary(boundary, opts) {
        const model = this._getVisualNavigationModel();
        const targetKey = resolveVisualBoundary(model, boundary);
        if (targetKey === null)
            return;
        const currentKey = this._engine.state.activeKey;
        this._setActiveForVisualKey(targetKey);
        if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
            const anchorKey = this._rangeAnchorKey ?? currentKey ?? targetKey;
            this._rangeAnchorKey = anchorKey;
            this._selectKeyboardRange(anchorKey, targetKey, { clear: !opts.toggleKey });
        }
    }
    _selectKeyboardRange(anchorKey, targetKey, opts) {
        if (this._usesSelectedFirstVisualOrder()) {
            const model = this._getVisualNavigationModel();
            const resolvedAnchor = model.selectablePositionByKey.has(anchorKey) ? anchorKey : targetKey;
            this._rangeAnchorKey = resolvedAnchor;
            this._selectVisualRange(resolvedAnchor, targetKey, opts);
            return;
        }
        const start = this._itemRegistry.keyToIndex.get(anchorKey);
        const end = this._itemRegistry.keyToIndex.get(targetKey);
        if (start !== undefined && end !== undefined)
            this._selectRange(start, end, opts);
    }
    _selectVisualRange(anchorKey, targetKey, opts) {
        if (this._config.selection.mode !== 'multi')
            return;
        this._ensureRegistryCurrent();
        const model = this._getVisualNavigationModel();
        const rangeKeys = resolveVisualRange(model, anchorKey, targetKey);
        if (rangeKeys.length === 0)
            return;
        const selectedEntries = this._getSelectedEntries();
        const entries = opts?.clear
            ? selectedEntries.filter((entry) => !this._itemRegistry.keyToRecord.has(entry.key))
            : selectedEntries;
        for (const key of rangeKeys) {
            const record = this._itemRegistry.keyToRecord.get(key);
            if (!record || this._isOptionSelectionBlocked(record.item))
                continue;
            entries.push(record);
        }
        this._requestSelectionReplacement(entries, opts?.reason ?? 'keyboard', 'select visual range');
        this._renderOptions();
        this._updateInputDisplay();
        const target = this._itemRegistry.keyToRecord.get(targetKey);
        const selectDetail = target ? this._getSelectEventDetail(target) : null;
        if (selectDetail)
            this._emit('select', selectDetail);
        this._emitChange();
        this._announce(`${this._state.selectedIndices.size} items selected`);
        if (selectDetail)
            this._config.callbacks.onSelect?.(selectDetail);
    }
    /** Return true only when boundary navigation is held for an in-flight/new page. */
    _requestKeyboardLoadMore() {
        if (!this._state.isOpen
            || !this._config.infiniteScroll.enabled
            || this._dataLoadingConfig.protocol !== 'acknowledged'
            || !this._dataRequestCoordinator
            || !this._acknowledgedReady)
            return false;
        if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling)
            return true;
        const snapshot = this._dataRequestCoordinator.getSnapshot();
        if (!snapshot.connected)
            return false;
        if (snapshot.busy)
            return true;
        if (!snapshot.hasMore
            || snapshot.error !== null
            || snapshot.resourceLimit !== null
            || (snapshot.status !== 'succeeded' && snapshot.status !== 'empty'))
            return false;
        // Delegate identity, pagination, and in-flight protection to the coordinator.
        const actions = this._dataRequestCoordinator.requestLoadMore('manual');
        if (actions.length === 0)
            return false;
        this._dispatchAcknowledgedActions(actions);
        return true;
    }
    _setActive(index, reason = 'keyboard', options = {}) {
        this._ensureRegistryCurrent();
        const record = this._getRecordByIndex(index);
        let option = this._getOptionElementByIndex(index);
        if (!option && record && this._guarded.hasVirtualizer) {
            this._materializeGuardedVirtualKey(record.key);
            option = this._getOptionElementByIndex(index);
        }
        if (!record || record.disabled || !option || option.getAttribute('aria-disabled') === 'true') {
            return;
        }
        if (reason === 'keyboard' || reason === 'search') {
            this._keyboardActiveChangeGeneration += 1;
            this._cancelOpenSelectedScroll();
        }
        const previousIndex = this._state.activeIndex;
        this._dispatchActiveKey(record.key, reason, 'set active');
        if (this._state.activeIndex !== index)
            return;
        // Clear previous active state
        if (previousIndex >= 0 && previousIndex !== index) {
            const prevOption = this._getOptionElementByIndex(previousIndex);
            if (prevOption) {
                // Check if it's a custom SelectOption or a lightweight DOM element
                if ('setActive' in prevOption && typeof prevOption.setActive === 'function') {
                    prevOption.setActive(false);
                }
                else {
                    this._syncCustomOptionActiveClasses(prevOption, false);
                }
            }
        }
        // Set new active state
        if (option) {
            // Check if it's a custom SelectOption or a lightweight DOM element
            if ('setActive' in option && typeof option.setActive === 'function') {
                option.setActive(true);
            }
            else {
                this._syncCustomOptionActiveClasses(option, true);
            }
            if (options.scroll !== false && typeof option.scrollIntoView === 'function') {
                option.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
            // Announce position for screen readers
            const total = this._state.loadedItems.length;
            this._announce(`Item ${index + 1} of ${total}`);
            // Update aria-activedescendant using the actual option id when available
            this._syncLegacyActiveAria();
        }
    }
    _getOptionElementByIndex(index) {
        return this._optionsContainer.querySelector(`[data-index="${index}"]`);
    }
    _getSelectableOptions() {
        // Filter out group headers and other non-selectable elements
        // Only return elements with data-index or data-sm-selectable attributes
        return Array.from(this._optionsContainer.children).filter((child) => {
            return (child.hasAttribute('data-index') || child.hasAttribute('data-sm-selectable'))
                && child.getAttribute('aria-disabled') !== 'true';
        });
    }
    _getSelectableOptionIndices() {
        if (this._guarded.hasVirtualizer) {
            return this._renderPlan.filteredKeys.flatMap((key) => {
                const record = this._itemRegistry.keyToRecord.get(key);
                return record && !record.disabled ? [record.index] : [];
            });
        }
        return this._getSelectableOptions()
            .map((option) => Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index')))
            .filter((index) => Number.isFinite(index));
    }
    _buildRendererHelpers() {
        return {
            onSelect: (_item, index) => this._selectOption(index),
            getIndex: (node) => {
                const el = node?.closest?.('[data-selectable]');
                if (!el)
                    return null;
                const idx = Number(el.dataset.index);
                return Number.isFinite(idx) ? idx : null;
            },
            keyboardFocus: (index) => {
                this._setActive(index);
                const el = this._getOptionElementByIndex(index);
                this._applyFocusIntent('active-option', 'renderer-keyboard-focus', el);
            },
        };
    }
    _handleTypeAhead(char) {
        if (this._typeTimeout)
            clearTimeout(this._typeTimeout);
        this._typeBuffer += char.toLowerCase();
        this._typeTimeout = window.setTimeout(() => {
            this._typeBuffer = '';
        }, 500);
        // Type-ahead uses the displayed candidate order when a presentation projection is active.
        const getValue = this._config.serverSide.getLabelFromItem || ((item) => item?.label ?? String(item));
        if (this._usesSelectedFirstVisualOrder()) {
            const model = this._getVisualNavigationModel();
            const matchKey = model.selectableKeys.find((key) => {
                const record = this._itemRegistry.keyToRecord.get(key);
                return record !== undefined && getValue(record.item).toLowerCase().startsWith(this._typeBuffer);
            });
            if (matchKey !== undefined) {
                const sourceIndex = this._renderPlan.sourceIndexByKey.get(matchKey)
                    ?? this._itemRegistry.keyToIndex.get(matchKey);
                if (sourceIndex !== undefined)
                    this._setActive(sourceIndex, 'search');
            }
            return;
        }
        const matchIndex = this._state.loadedItems.findIndex((item) => getValue(item).toLowerCase().startsWith(this._typeBuffer));
        if (matchIndex >= 0) {
            this._setActive(matchIndex, 'search');
        }
    }
    _selectAll() {
        if (this._config.selection.mode !== 'multi')
            return;
        this._ensureRegistryCurrent();
        const options = this._getSelectableOptions();
        const entries = this._getSelectedEntries();
        options.forEach((option) => {
            const optionIndex = Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index'));
            if (!Number.isFinite(optionIndex))
                return;
            const record = this._getRecordByIndex(optionIndex);
            if (record && !this._isOptionSelectionBlocked(record.item))
                entries.push(record);
        });
        this._requestSelectionReplacement(entries, 'keyboard', 'select all');
        this._renderOptions();
        this._updateInputDisplay();
        this._emitChange();
        this._announce(`Selected all ${options.length} items`);
    }
    _selectRange(start, end, opts) {
        if (this._config.selection.mode !== 'multi')
            return;
        this._ensureRegistryCurrent();
        const [min, max] = start < end ? [start, end] : [end, start];
        const selectedEntries = this._getSelectedEntries();
        const entries = opts?.clear
            ? selectedEntries.filter((entry) => !this._itemRegistry.keyToRecord.has(entry.key))
            : selectedEntries;
        for (let i = min; i <= max; i += 1) {
            const record = this._getRecordByIndex(i);
            const optionEl = this._getOptionElementByIndex(i);
            if (optionEl?.getAttribute('aria-disabled') === 'true' && !optionEl.classList.contains('smilodon-option--disabled-selectable'))
                continue;
            if (!record || this._isOptionSelectionBlocked(record.item))
                continue;
            entries.push(record);
        }
        this._requestSelectionReplacement(entries, opts?.reason ?? 'keyboard', 'select range');
        this._renderOptions();
        this._updateInputDisplay();
        const target = this._getRecordByIndex(end);
        const selectDetail = target ? this._getSelectEventDetail(target) : null;
        if (selectDetail)
            this._emit('select', selectDetail);
        this._emitChange();
        this._announce(`${this._state.selectedIndices.size} items selected`);
        if (selectDetail)
            this._config.callbacks.onSelect?.(selectDetail);
    }
    _getSelectEventDetail(record) {
        const getValue = this._config.serverSide.getValueFromItem || ((item) => item?.value ?? item);
        const getLabel = this._config.serverSide.getLabelFromItem || ((item) => item?.label ?? String(item));
        return {
            item: record.item,
            index: record.index,
            value: getValue(record.item),
            label: getLabel(record.item),
            selected: this._engine.state.selectedKeys.has(record.key),
            multi: this._config.selection.mode === 'multi',
        };
    }
    _setInitialActiveOption() {
        if (this._usesSelectedFirstVisualOrder()) {
            const model = this._getVisualNavigationModel();
            const selectedKey = model.selectableKeys.find((key) => this._engine.state.selectedKeys.has(key));
            if (selectedKey === undefined) {
                this._dispatchActiveKey(null, 'open', 'initial active option');
                return;
            }
            // Resolve via stable identity so the open-time projection remains authoritative.
            this._setActiveForVisualKey(selectedKey, 'open', { scroll: false });
            return;
        }
        const selectableIndices = this._getSelectableOptionIndices();
        const selected = Array.from(this._state.selectedIndices).sort((a, b) => a - b);
        // Opening an empty select must not implicitly assign an active descendant.
        // Keyboard navigation and option interaction establish active identity.
        if (selectableIndices.length === 0 || selected.length === 0) {
            this._dispatchActiveKey(null, 'open', 'initial active option');
            return;
        }
        const target = selected.find((index) => selectableIndices.includes(index)) ?? selectableIndices[0];
        // Set logical active state and ARIA immediately. The open-time coordinator
        // owns any physical positioning after the dropdown's entrance settles.
        this._setActive(target, 'open', { scroll: false });
    }
    _announce(message) {
        const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
            optionKeys: [],
            announcements: [{ politeness: 'polite', message }],
        }).filter((effect) => effect.type === 'ANNOUNCE');
        applyAccessibilityEffects(effects, { liveRegion: this._liveRegion });
        if (!this._liveRegion)
            return;
        this._setLifecycleTimeout(() => {
            const clearEffects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
                optionKeys: [],
                announcements: [{ politeness: 'polite', message: '' }],
            }).filter((effect) => effect.type === 'ANNOUNCE');
            applyAccessibilityEffects(clearEffects, { liveRegion: this._liveRegion });
        }, 1000);
    }
    _selectOption(index, opts) {
        // FIX: Do not rely on this._optionsContainer.children[index] because filtering changes the children
        // Instead, use the index to update state directly
        this._ensureRegistryCurrent();
        const record = this._getRecordByIndex(index);
        if (!record)
            return;
        index = record.index;
        const item = record.item;
        if (this._isOptionSelectionBlocked(item)) {
            return;
        }
        const isCurrentlySelected = this._engine.state.selectedKeys.has(record.key);
        const reason = opts?.reason ?? 'pointer';
        const isMultiSelect = this._config.selection.mode !== 'single';
        // Issue #143: a pointer-driven multi-select selection/deselection must not
        // persist a Core-managed active highlight on the clicked option after the
        // pointer leaves. Keyboard/programmatic activation still establishes the
        // active key so keyboard navigation has a target.
        const pointerMultiSelection = isMultiSelect && reason === 'pointer';
        if (!record.disabled) {
            if (pointerMultiSelection) {
                // Clear the active key through the engine dispatch (no manual class edits).
                // A null active key projects activeIndex=-1 and no aria-activedescendant.
                if (this._engine.state.activeKey !== null) {
                    this._dispatchActiveKey(null, 'pointer', 'pointer multi-select selection');
                }
            }
            else {
                // Keep active/focus styling aligned with the most recently interacted option.
                // Without this, a previously selected item may retain active classes/styles
                // after selecting a different option.
                this._dispatchActiveKey(record.key, reason === 'keyboard' ? 'keyboard' : 'pointer', 'option selection');
            }
        }
        if (this._config.selection.mode === 'single') {
            this._dispatchSelection({
                type: isCurrentlySelected && this._config.selection.allowDeselect ? 'TOGGLE_KEY_REQUEST' : 'SELECT_KEY_REQUEST',
                key: record.key,
                reason,
            }, 'single option selection');
            // Re-render to update all option styles
            this._renderOptions();
            if (this._config.selection.closeOnSelect) {
                this._handleClose('selection');
            }
        }
        else {
            const toggleKey = Boolean(opts?.toggleKey);
            const shiftKey = Boolean(opts?.shiftKey);
            if (shiftKey) {
                const targetKey = record.key;
                const anchorKey = this._rangeAnchorKey ?? targetKey;
                this._selectKeyboardRange(anchorKey, targetKey, { clear: !toggleKey, reason });
                this._rangeAnchorKey = anchorKey;
                return;
            }
            // Multi select with toggle
            const maxSelections = this._config.selection.maxSelections || 0;
            if (!isCurrentlySelected && maxSelections > 0 && this._engine.state.selectedKeys.size >= maxSelections) {
                this._announce(`Maximum ${maxSelections} selections allowed`);
                this._renderOptions();
                return;
            }
            this._dispatchSelection({ type: 'TOGGLE_KEY_REQUEST', key: record.key, reason }, 'multi option selection');
            // Re-render to update styles (safer than trying to find the element in filtered list)
            this._renderOptions();
        }
        this._rangeAnchorKey = record.key;
        this._updateInputDisplay();
        const selectDetail = this._getSelectEventDetail(record);
        this._emit('select', selectDetail);
        this._emitChange();
        const label = selectDetail.label;
        if (this._config.selection.mode === 'single') {
            this._announce(`Selected ${label}`);
        }
        else {
            const selectedCount = this._state.selectedIndices.size;
            const action = isCurrentlySelected ? 'Deselected' : 'Selected';
            this._announce(`${action} ${label}. ${selectedCount} selected`);
        }
        this._config.callbacks.onSelect?.(selectDetail);
    }
    _handleOptionRemove(index, key) {
        this._ensureRegistryCurrent();
        const entry = this._getSelectedEntries().find((selected) => key === undefined
            ? selected.index === index
            : selected.key === key);
        if (!entry)
            return;
        const item = entry.item;
        const activeElement = this._shadow.activeElement;
        const focusedBadge = activeElement instanceof HTMLButtonElement
            && activeElement.getAttribute('part') === 'chip-remove'
            ? activeElement.closest('.selection-badge')
            : null;
        const hadFocusedChipRemove = focusedBadge !== null;
        const focusedBadgeIndex = focusedBadge
            ? this._getActiveChipBadges().indexOf(focusedBadge)
            : -1;
        const option = this._itemRegistry.keyToRecord.has(entry.key)
            ? this._getOptionElementByIndex(entry.index)
            : null;
        this._dispatchSelection({ type: 'DESELECT_KEY_REQUEST', key: entry.key, reason: 'pointer' }, 'remove selected item');
        if (option && 'setSelected' in option && typeof option.setSelected === 'function') {
            option.setSelected(false);
        }
        else if (option) {
            option.classList.remove('selected', 'sm-selected', 'smilodon-option--selected');
            const stateTokens = (option.dataset.smState || '')
                .split(' ')
                .map(token => token.trim())
                .filter(token => token && token !== 'selected');
            if (stateTokens.length > 0) {
                option.dataset.smState = stateTokens.join(' ');
            }
            else {
                delete option.dataset.smState;
            }
        }
        this._updateInputDisplay();
        this._renderOptions();
        this._emitChange();
        if (hadFocusedChipRemove && this.isConnected) {
            const removeButtons = this._getActiveChipRemoveButtons();
            if (removeButtons.length > 0) {
                const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
                removeButtons[nextFocusIndex].focus();
            }
            else {
                this._applyFocusIntent('input', 'selected-chip-removed');
            }
        }
        const config = option && 'getConfig' in option && typeof option.getConfig === 'function'
            ? option.getConfig()
            : undefined;
        this._emit('remove', { item: config?.item ?? item, index: entry.index });
    }
    _getActiveChipBadges() {
        // R10B: chip DOM realization order/visibility is owned by the presenter.
        return this._chipPresenter.getActiveBadges(this._inputContent);
    }
    _getActiveChipRemoveButtons() {
        return this._chipPresenter.getActiveRemoveButtons(this._inputContent);
    }
    _clearChipPresentation() {
        // R10B: cancel exit resources + detach chip DOM via the presenter. The
        // tooltip-trigger cleanup and placeholder reconciliation below remain
        // component-owned (selected-label tooltip + placeholder authority).
        const badges = new Set();
        for (const key of this._chipPresenter.mountedOrder(this._inputContent)) {
            const badge = this._chipPresenter.getBadge(key);
            if (badge)
                badges.add(badge);
        }
        if (this._chipPresenter.hasTriggerWithin(badges)) {
            this._chipPresenter.hide(true);
        }
        this._chipPresenter.clear(this._inputContent);
    }
    _moveFocusOutOfChip(badge) {
        const activeElement = this._shadow.activeElement;
        if (!(activeElement instanceof HTMLElement) || !badge.contains(activeElement))
            return;
        const badges = this._getActiveChipBadges().filter((candidate) => candidate !== badge);
        const oldIndex = Array.from(this._inputContent.querySelectorAll('.selection-badge')).indexOf(badge);
        const buttons = badges
            .map((candidate) => candidate.querySelector('[part="chip-remove"]'))
            .filter((button) => button !== null && !button.disabled);
        const next = buttons[Math.min(Math.max(oldIndex, 0), buttons.length - 1)];
        if (next)
            next.focus({ preventScroll: true });
        else
            this._input.focus({ preventScroll: true });
    }
    _renderSelectedChips(entries) {
        // R10B: mount/update/exit/reorder of chip DOM lives in the presenter. The
        // projected entries are supplied here; the presenter invokes the injected
        // effects (label/class/remove/icon/label-key registration) and reconciles
        // the placeholder on completion. Scroll generation stays component-owned
        // and is handled by _updateInputDisplay around this call.
        this._chipPresenter.render(this._inputContent, this._input, entries);
    }
    _syncMultiSelectPlaceholderVisibility() {
        if (this._config.selection.mode !== 'multi')
            return;
        const hasLogicalSelection = this._getSelectedEntries().length > 0;
        const hasMountedChipPresentation = this._inputContent.querySelector('.selection-badge') !== null;
        const isEmpty = !hasLogicalSelection && !hasMountedChipPresentation;
        this._input.placeholder = isEmpty
            ? (this._config.placeholder || 'Select an option...')
            : '';
        if (isEmpty
            && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal') {
            this._inputContent.scrollLeft = 0;
        }
    }
    _updateInputDisplay() {
        const selectedEntries = this._getSelectedEntries();
        const focusedElement = this._shadow.activeElement;
        const focusedSelectedKey = focusedElement?.classList.contains('selection-badge-label')
            ? this._selectedLabelKeys.get(focusedElement) ?? null
            : null;
        const focusedBadge = focusedElement?.closest('.selection-badge');
        const focusedChipKey = focusedBadge
            ? this._chipPresenter.keyForBadge(focusedBadge)
            : null;
        const focusedBadgeIndex = focusedBadge ? this._getActiveChipBadges().indexOf(focusedBadge) : -1;
        const selectedItems = selectedEntries.map(({ item }) => item);
        const nextKeys = new Set(selectedEntries.map(({ key }) => key));
        const previousKeys = this._lastRenderedChipKeys;
        let newlyAddedKey;
        if (previousKeys) {
            for (const key of nextKeys) {
                if (!previousKeys.has(key))
                    newlyAddedKey = key;
            }
        }
        this._lastRenderedChipKeys = nextKeys;
        const previousChipScrollLeft = this._inputContent.scrollLeft;
        // #142: capture the pre-removal geometry and desired offset BEFORE render
        // mutates chip layout, so a range-reduction correction can animate toward
        // the nearest valid offset instead of letting the browser clamp abruptly.
        let removalScroll = null;
        if (this._config.selection.mode === 'multi') {
            removalScroll = this._beginRemovalScrollCorrection(previousChipScrollLeft, nextKeys, previousKeys);
        }
        // Only a newly added selected key can initiate auto-scroll.
        this._cancelLatestChipScroll();
        const getLabel = this._config.serverSide.getLabelFromItem || ((item) => item?.label ?? String(item));
        if (this._config.selection.mode === 'multi') {
            this._input.value = '';
            this._input.placeholder = '';
            this._renderSelectedChips(selectedEntries);
        }
        else {
            // A mode switch ends visual exits immediately; a single-select has no chip presentation.
            this._clearChipPresentation();
            if (selectedItems.length === 0) {
                this._input.value = '';
                this._input.placeholder = this._config.placeholder || 'Select an option...';
            }
            else {
                this._input.value = getLabel(selectedItems[0]);
            }
        }
        // A query typed during an accepted-snapshot projection is a pending user
        // intent, not part of the committed projection state. Keep it visible even
        // when selection/display synchronization runs during that transaction.
        if (this._acknowledgedPendingSearchQuery !== null) {
            this._input.value = this._acknowledgedPendingSearchQuery;
        }
        // Preserve manual scrolling. Only a newly selected key can request auto-scroll.
        if (this._config.selection.mode === 'multi') {
            const hasMountedChipPresentation = this._inputContent.querySelector('.selection-badge') !== null;
            this._inputContent.scrollLeft = selectedEntries.length === 0 && !hasMountedChipPresentation
                ? 0
                : previousChipScrollLeft;
            if (newlyAddedKey !== undefined)
                this._scheduleLatestChipScroll(newlyAddedKey);
        }
        // #142: kick any active correction after the DOM update. An animated exit
        // reserves + kicks later from `_beforeChipRemoved`; an instant removal has
        // already detached during `render()`, so flush it on the next frame.
        if (removalScroll)
            this._scheduleRemovalScrollCorrection(removalScroll);
        this._syncClearControlState();
        this._chipPresenter.observeTargets();
        this._chipPresenter.refreshMeasurements();
        if (focusedChipKey !== null && !nextKeys.has(focusedChipKey)) {
            const removeButtons = this._getActiveChipRemoveButtons();
            if (removeButtons.length > 0) {
                const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
                removeButtons[nextFocusIndex].focus({ preventScroll: true });
            }
            else {
                this._input.focus({ preventScroll: true });
            }
        }
        else if (focusedChipKey !== null && focusedElement && !focusedElement.isConnected) {
            const badge = this._chipPresenter.getBadge(focusedChipKey);
            const removeButton = badge?.querySelector('[part="chip-remove"]');
            if (removeButton && !removeButton.disabled)
                removeButton.focus({ preventScroll: true });
            else
                this._input.focus({ preventScroll: true });
        }
        else if (focusedSelectedKey !== null) {
            const replacement = this._getActiveChipBadges()
                .map((badge) => badge.querySelector('.selection-badge-label'))
                .find((label) => label && this._selectedLabelKeys.get(label) === focusedSelectedKey);
            if (!replacement) {
                const removeButtons = this._getActiveChipRemoveButtons();
                if (removeButtons.length > 0) {
                    const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
                    removeButtons[nextFocusIndex].focus({ preventScroll: true });
                }
                else {
                    this._input.focus({ preventScroll: true });
                }
            }
            else if (this._isSelectedLabelTruncated(replacement)) {
                // The measurement pass assigns the tab stop before focus restoration.
                replacement.tabIndex = 0;
                replacement.focus({ preventScroll: true });
            }
            else {
                this._input.focus({ preventScroll: true });
            }
        }
        this._chipPresenter.showIfInputTrigger();
    }
    // ---- #142: horizontal range-reduction scroll correction ----------------
    //
    // Removing chips shrinks the chip viewport's scrollable width. If the current
    // `scrollLeft` exceeds the new maximum, the browser clamps it abruptly in one
    // frame. The correction runs *at the moment the range shrinks* (when the
    // exiting chip's DOM node is detached), so it works identically for instant
    // removals and animated exits:
    //   1. `_beginRemovalScrollCorrection` predicts the post-removal range from
    //      pre-removal geometry (before render) and remembers it when a deficit
    //      will occur;
    //   2. when the presenter is about to detach an exiting chip, the component
    //      inserts a temporary noninteractive spacer reserving that chip's width,
    //      so the range does not shrink in the removal frame;
    //   3. after the removal, it animates `scrollLeft` from the still-valid offset
    //      to the future maximum (smooth, or instant for `'auto'` / reduced
    //      motion), then releases the reservation in the same frame it reaches the
    //      new offset — so releasing the width never exposes a second jump.
    //
    // At most one correction is active per component; a newer intent (manual
    // scroll, an addition, a later removal, disconnect, config/mode change)
    // supersedes it and releases all resources.
    /** #142: true when the range-reduction correction applies at all. */
    _removalScrollCorrectionEnabled() {
        return this.isConnected
            && this._config.selection.mode === 'multi'
            && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal'
            && (this._config.multiSelectDisplay?.overflowX ?? 'hidden') !== 'hidden';
    }
    /** Inline-end offset magnitude of the scroll host (always >= 0). */
    _scrollRange(host) {
        return Math.max(0, host.scrollWidth - host.clientWidth);
    }
    /** Signed inline-start sign: +1 LTR, -1 RTL. */
    _inlineSign() {
        return (this._config.direction ?? 'ltr') === 'rtl' ? -1 : 1;
    }
    /**
     * #142: capture pre-removal geometry (BEFORE the chip DOM is re-rendered) and
     * decide whether the range will shrink below the current offset. Stores the
     * pending capture on the active correction; no DOM is mutated here (the
     * reservation is inserted at detach time in `_beforeChipRemoved`).
     */
    _beginRemovalScrollCorrection(origin, nextKeys, previousKeys) {
        if (!this._removalScrollCorrectionEnabled() || !previousKeys)
            return null;
        let removalCount = 0;
        const removedWidth = this._measureRemovingChipWidth(nextKeys, previousKeys, (n) => { removalCount = n; });
        if (removalCount === 0)
            return null;
        const host = this._inputContent;
        const preScrollWidth = host.scrollWidth;
        const clientWidth = host.clientWidth;
        const postScrollWidth = preScrollWidth - removedWidth;
        const offsetFromEnd = Math.abs(origin) - Math.max(0, postScrollWidth - clientWidth);
        const willDeficit = offsetFromEnd > 0.5;
        // A new removal supersedes any previous correction.
        this._cancelChipRemovalScroll();
        const capture = {
            origin,
            preScrollWidth,
            clientWidth,
            postScrollWidth,
            willDeficit,
            preActiveCount: this._getActiveChipBadges().length,
        };
        // Stash the prediction so `_beforeChipRemoved` can reserve the right amount
        // when the exiting node is actually detached (which may be later, for an
        // animated exit, or synchronously, for an instant removal).
        this._pendingRemovalCapture = willDeficit ? capture : null;
        return capture;
    }
    /** Layout width (not animated transform) of every chip about to exit. */
    _measureRemovingChipWidth(nextKeys, previousKeys, onCount) {
        this._inputContent;
        let width = 0;
        let count = 0;
        for (const key of previousKeys) {
            if (nextKeys.has(key))
                continue;
            count += 1;
            const badge = this._chipPresenter.getBadge(key);
            if (badge && badge.isConnected)
                width += badge.offsetWidth;
        }
        onCount?.(count);
        return width;
    }
    /**
     * #142: invoked synchronously by the presenter immediately before detaching an
     * exiting chip. Insert a temporary spacer reserving the chip's width so the
     * scroll range does not shrink (and clamp the offset) in the removal frame.
     * If no correction was predicted, this is a no-op.
     */
    _beforeChipRemoved(badge) {
        if (!this._removalScrollCorrectionEnabled())
            return;
        const pending = this._pendingRemovalCapture;
        if (!pending || !pending.willDeficit)
            return;
        // Reserve the chip's width *plus* the flex gap it occupies, so the row's
        // scrollable width is fully preserved until the animation completes.
        const width = badge.offsetWidth + this._chipRowGap();
        if (width <= 0)
            return;
        let state = this._chipRemovalScroll;
        if (state === null) {
            const host = this._inputContent;
            const reservation = this._createReservation(width);
            host.insertBefore(reservation, host.querySelector('input'));
            state = {
                origin: pending.origin,
                frame: null,
                resizeObserver: null,
                tweenTimer: null,
                expectedOffset: pending.origin,
                animating: false,
                reservation,
                reservedWidth: width,
            };
            this._chipRemovalScroll = state;
            if (typeof ResizeObserver !== 'undefined') {
                state.resizeObserver = new ResizeObserver(() => this._flushChipRemovalScroll());
                state.resizeObserver.observe(host);
            }
        }
        else {
            // Grow the existing reservation by the newly removed chip's width.
            state.reservedWidth += width;
            if (state.reservation) {
                state.reservation.style.flex = `0 0 ${state.reservedWidth}px`;
                state.reservation.style.width = `${state.reservedWidth}px`;
            }
        }
        // Detach-time kick: (re)schedule the flush on the next frame. This covers
        // both the instant path (called synchronously inside render()) and the
        // animated path (called from the presenter's finishExit).
        this._kickChipRemovalScroll();
    }
    /** #142: (re)schedule the deferred correction flush on the next frame. */
    _kickChipRemovalScroll() {
        const state = this._chipRemovalScroll;
        if (state === null)
            return;
        if (state.frame !== null)
            cancelAnimationFrame(state.frame);
        state.frame = this._requestLifecycleFrame(() => {
            state.frame = null;
            this._flushChipRemovalScroll();
        });
    }
    /** #142: the flex gap between chips in horizontal mode (px). */
    _chipRowGap() {
        try {
            const cs = getComputedStyle(this._inputContent);
            const gap = parseFloat(cs.columnGap || cs.gap || '0');
            return Number.isFinite(gap) ? gap : 0;
        }
        catch {
            return 0;
        }
    }
    _createReservation(width) {
        const reservation = document.createElement('span');
        reservation.setAttribute('aria-hidden', 'true');
        reservation.setAttribute('data-chip-removal-reservation', '');
        reservation.style.cssText = [
            `flex: 0 0 ${width}px`,
            `width: ${width}px`,
            'pointer-events: none',
            'visibility: hidden',
            'align-self: stretch',
        ].join(';');
        return reservation;
    }
    /**
     * #142: after the chip DOM update, start the correction if one was predicted.
     * Keeps the still-valid origin, then animates toward the future maximum on
     * the next frame. Runs once per update even when multiple chips exit.
     */
    _scheduleRemovalScrollCorrection(capture) {
        // The correction is driven from `_beforeChipRemoved` at detach time; this
        // hook exists so callers can flush an already-active correction after a DOM
        // update (e.g. an instant removal that detached during render()).
        if (!capture.willDeficit)
            return;
        if (this._chipRemovalScroll !== null)
            this._kickChipRemovalScroll();
    }
    /**
     * #142: evaluate and execute the correction. The reservation keeps the range
     * wide; the desired offset is the future maximum (current range minus the
     * reserved width). Animate origin -> desired (smooth/instant), then release.
     */
    _flushChipRemovalScroll() {
        const state = this._chipRemovalScroll;
        if (!state)
            return;
        // A running tween owns the offset; ignore ResizeObserver/frame re-entrancy.
        if (state.animating)
            return;
        if (!this.isConnected) {
            this._cancelChipRemovalScroll();
            return;
        }
        if (this._chipRemovalScrollUserInteracting) {
            this._cancelChipRemovalScroll();
            return;
        }
        if (state.reservation === null) {
            this._finishChipRemovalScroll(state);
            return;
        }
        const host = this._inputContent;
        const sign = this._inlineSign();
        const currentRange = this._scrollRange(host);
        const futureRange = Math.max(0, currentRange - state.reservedWidth);
        const desired = sign * futureRange;
        const current = host.scrollLeft;
        // Any native shift already caused by the removal (or a scroll event still in
        // flight for it) is not user intent; adopt the current offset as expected so
        // the scroll-intent listener does not mistake it for a manual scroll.
        state.expectedOffset = current;
        if (Math.abs(current - desired) <= 0.5) {
            this._finishChipRemovalScroll(state);
            return;
        }
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        const behavior = reducedMotion || (this._config.multiSelectDisplay?.scrollOnChipRemovalBehavior ?? 'smooth') === 'auto'
            ? 'auto'
            : 'smooth';
        if (behavior === 'auto') {
            host.scrollLeft = desired;
            state.expectedOffset = desired;
            this._finishChipRemovalScroll(state);
            return;
        }
        this._animateChipRemovalScroll(state, current, desired);
    }
    /**
     * #142: animate `scrollLeft` from `from` to `to` over ~220ms with an explicit
     * rAF tween (observable intermediate frames on every engine). The reservation
     * keeps the range wide throughout, so no intermediate value is clamped.
     */
    _animateChipRemovalScroll(state, from, to) {
        const host = this._inputContent;
        state.animating = true;
        state.resizeObserver?.disconnect();
        state.resizeObserver = null;
        // Wall-clock tween driven by ``setTimeout`` (not chained rAF). Headless
        // engines without a vsync clock coalesce chained rAF callbacks into one
        // frame, collapsing the whole tween to a single jump. A timer advances on
        // the real event loop, so every step emits an observable intermediate
        // offset in both headed and headless environments. ~12 steps @16ms ~ 200ms.
        const steps = 12;
        const stepMs = 16;
        const duration = steps * stepMs;
        const startedAt = Date.now();
        let step = 0;
        const tick = () => {
            if (this._chipRemovalScroll !== state || !this.isConnected)
                return;
            if (this._chipRemovalScrollUserInteracting) {
                this._cancelChipRemovalScroll();
                return;
            }
            const elapsed = Date.now() - startedAt;
            // Always advance by at least one step so slow timers still terminate.
            step = Math.max(step + 1, Math.min(steps, Math.round((elapsed / duration) * steps)));
            const progress = Math.min(1, step / steps);
            const eased = 1 - Math.pow(1 - progress, 3);
            const value = from + (to - from) * eased;
            // The reservation keeps the live range wide, so clamp only against that
            // live range (and never below `to`) — no intermediate value is clamped
            // until the reservation is released at completion.
            const liveRange = this._scrollRange(host);
            const capRange = Math.sign(value) * Math.max(Math.abs(to), liveRange);
            const clamped = Math.sign(value) * Math.min(Math.abs(value), Math.abs(capRange));
            host.scrollLeft = clamped;
            state.expectedOffset = clamped;
            if (progress < 1) {
                state.tweenTimer = this._setLifecycleTimeout(tick, stepMs);
                return;
            }
            host.scrollLeft = to;
            state.expectedOffset = to;
            this._finishChipRemovalScroll(state);
        };
        state.tweenTimer = this._setLifecycleTimeout(tick, stepMs);
    }
    _finishChipRemovalScroll(state) {
        if (state === null)
            return;
        if (this._chipRemovalScroll !== state) {
            this._releaseReservation(state);
            this._releaseChipRemovalScrollResources(state);
            return;
        }
        const host = this._inputContent;
        const sign = this._inlineSign();
        this._releaseReservation(state);
        // Post-release, clamp the offset to the (now final) range so releasing the
        // reserved width never exposes a native clamp.
        const newRange = this._scrollRange(host);
        const desired = sign * Math.min(Math.abs(host.scrollLeft), newRange);
        if (Math.abs(host.scrollLeft - desired) > 0.5)
            host.scrollLeft = desired;
        this._releaseChipRemovalScrollResources(state);
        this._chipRemovalScroll = null;
    }
    _releaseReservation(state) {
        // Remove even from a detached subtree: on disconnect the host is no longer
        // `isConnected`, but the temporary node must still be released.
        if (state.reservation && state.reservation.parentNode) {
            state.reservation.parentNode.removeChild(state.reservation);
        }
        state.reservation = null;
    }
    _releaseChipRemovalScrollResources(state) {
        if (state.frame !== null) {
            cancelAnimationFrame(state.frame);
            state.frame = null;
        }
        if (state.tweenTimer !== null) {
            clearTimeout(state.tweenTimer);
            this._lifecycleTimers.delete(state.tweenTimer);
            state.tweenTimer = null;
        }
        state.resizeObserver?.disconnect();
        state.resizeObserver = null;
    }
    /** Supersede/tear down the active correction; releases the reservation. */
    _cancelChipRemovalScroll() {
        const state = this._chipRemovalScroll;
        this._pendingRemovalCapture = null;
        if (!state)
            return;
        this._releaseReservation(state);
        this._releaseChipRemovalScrollResources(state);
        this._chipRemovalScroll = null;
    }
    /**
     * #142: mark a genuine user scroll gesture. A newer manual intent supersedes
     * a pending smooth correction so the user's offset is never overwritten.
     */
    _noteChipRemovalScrollUserIntent() {
        if (this._chipRemovalScroll === null)
            return;
        this._chipRemovalScrollUserInteracting = true;
        this._cancelChipRemovalScroll();
        this._requestLifecycleFrame(() => { this._chipRemovalScrollUserInteracting = false; });
    }
    _cancelLatestChipScroll() {
        this._latestChipScrollGeneration += 1;
        if (this._latestChipScrollFrame !== null) {
            cancelAnimationFrame(this._latestChipScrollFrame);
            this._latestChipScrollFrame = null;
        }
    }
    // #142 note: an addition (latest-chip scroll) is a newer scroll intent than a
    // pending removal correction, so `_scheduleLatestChipScroll` intentionally
    // supersedes it via `_cancelChipRemovalScroll()` before scrolling to the new
    // chip.
    _scheduleLatestChipScroll(key) {
        if (!this.isConnected
            || this._config.selection.mode !== 'multi'
            || this._config.multiSelectDisplay.mode !== 'horizontal'
            || this._config.multiSelectDisplay.scrollToLatestChip !== true
            || this._config.multiSelectDisplay.overflowX === 'hidden')
            return;
        const generation = this._latestChipScrollGeneration;
        this._latestChipScrollFrame = requestAnimationFrame(() => {
            this._latestChipScrollFrame = null;
            if (generation !== this._latestChipScrollGeneration
                || !this.isConnected
                || this._multiScrollDrag.active
                || this._config.selection.mode !== 'multi'
                || this._config.multiSelectDisplay.mode !== 'horizontal'
                || this._config.multiSelectDisplay.scrollToLatestChip !== true)
                return;
            // Match the canonical selected-key sequence, not option indices:
            // selected items may be reordered or detached from the loaded page.
            const entries = this._getSelectedEntries();
            const index = entries.findIndex((entry) => entry.key === key);
            if (index < 0)
                return;
            const chip = this._getActiveChipBadges()[index];
            if (!chip)
                return;
            const hostBounds = this._inputContent.getBoundingClientRect();
            const chipBounds = chip.getBoundingClientRect();
            const leftEdge = hostBounds.left + this._inputContent.clientLeft;
            const rightEdge = leftEdge + this._inputContent.clientWidth;
            let delta;
            if (chip.parentElement === this._inputContent && chip.offsetWidth > 0) {
                // getBoundingClientRect() includes the chip's entry animation transform.
                // Use layout dimensions so the scroll target remains correct while the
                // chip scales into its final size. In RTL layouts, offsetLeft and
                // scrollLeft are both negative relative to the inline-start origin, so
                // the same subtraction maps the chip into the viewport's coordinates.
                const chipLeft = chip.offsetLeft - this._inputContent.scrollLeft;
                const chipRight = chipLeft + chip.offsetWidth;
                delta = chipRight > this._inputContent.clientWidth
                    ? chipRight - this._inputContent.clientWidth
                    : chipLeft < 0
                        ? chipLeft
                        : 0;
            }
            else {
                // DOM test environments without layout use the measurable rectangle.
                delta = chipBounds.right > rightEdge
                    ? chipBounds.right - rightEdge
                    : chipBounds.left < leftEdge
                        ? chipBounds.left - leftEdge
                        : 0;
            }
            if (Math.abs(delta) < 0.5)
                return;
            // #142: an addition scroll is a newer intent than any pending removal
            // correction; supersede it so the two never fight over `scrollLeft`.
            this._cancelChipRemovalScroll();
            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
            const behavior = reducedMotion ? 'auto' : (this._config.multiSelectDisplay.scrollToLatestChipBehavior ?? 'smooth');
            if (typeof this._inputContent.scrollBy === 'function') {
                this._inputContent.scrollBy({ left: delta, behavior });
            }
            else {
                this._inputContent.scrollLeft += delta;
            }
        });
    }
    _isActivelyEditingSearchInput() {
        return this._config.searchable === true
            && this._state.isOpen
            && this._shadow.activeElement === this._input;
    }
    _renderOptionsWithAnimation() {
        // Add fade-out animation
        this._optionsContainer.style.opacity = '0';
        this._optionsContainer.style.transition = 'opacity 0.15s ease-out';
        this._setLifecycleTimeout(() => {
            this._renderOptions();
            // Fade back in
            this._optionsContainer.style.opacity = '1';
            this._optionsContainer.style.transition = 'opacity 0.2s ease-in';
        }, 150);
    }
    _scrollToSelected(options = {}) {
        const config = options.config ?? this._config.scrollToSelected;
        if (!config.enabled)
            return;
        const targetKey = resolveSelectedTargetKey(this._renderPlan.filteredKeys, this._engine.state.selectedKeys, config.multiSelectTarget);
        if (targetKey === null)
            return;
        const targetIndex = this._renderPlan.sourceIndexByKey.get(targetKey)
            ?? this._itemRegistry.keyToIndex.get(targetKey);
        if (targetIndex === undefined)
            return;
        // Resolve against the current eligible render plan first. A selected key
        // outside the filtered projection must never trigger materialization.
        let option = this._getOptionElementByIndex(targetIndex);
        if (!option && this._guarded.hasVirtualizer) {
            this._materializeGuardedVirtualKey(targetKey);
            option = this._getOptionElementByIndex(targetIndex);
        }
        if (option) {
            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
            this._scrollOptionWithinOptionsContainer(option, config.block || 'nearest', reducedMotion && config.behavior === 'smooth' ? 'auto' : (config.behavior || 'smooth'), options.onlyIfNeeded === true);
            if (options.setActive !== false) {
                // Active/ARIA synchronization must not start a second physical scroll.
                this._setActive(targetIndex, 'programmatic', { scroll: false });
            }
        }
    }
    _scrollOptionWithinOptionsContainer(option, block, behavior, onlyIfNeeded) {
        const scroller = this._optionsContainer;
        const scrollerRect = scroller.getBoundingClientRect();
        const viewportTop = scrollerRect.top + scroller.clientTop;
        const viewportBottom = viewportTop + scroller.clientHeight;
        const optionRect = option.getBoundingClientRect();
        if (onlyIfNeeded && optionRect.top >= viewportTop && optionRect.bottom <= viewportBottom)
            return;
        if (scroller.clientHeight <= 0 || optionRect.height <= 0)
            return;
        let targetScrollTop = scroller.scrollTop;
        if (block === 'start') {
            targetScrollTop += optionRect.top - viewportTop;
        }
        else if (block === 'center') {
            targetScrollTop += (optionRect.top + optionRect.bottom - viewportTop - viewportBottom) / 2;
        }
        else if (block === 'end') {
            targetScrollTop += optionRect.bottom - viewportBottom;
        }
        else if (optionRect.top < viewportTop) {
            targetScrollTop += optionRect.top - viewportTop;
        }
        else if (optionRect.bottom > viewportBottom) {
            targetScrollTop += optionRect.bottom - viewportBottom;
        }
        else {
            return;
        }
        const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
        if (Math.abs(targetScrollTop - scroller.scrollTop) < 1)
            return;
        if (typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: targetScrollTop, behavior });
        }
        else {
            scroller.scrollTop = targetScrollTop;
        }
    }
    async _loadMoreItems(trigger = 'manual') {
        if (this._dataLoadingConfig.protocol === 'acknowledged') {
            if (!this._dataRequestCoordinator
                || !this._acknowledgedReady
                || this._acknowledgedProjectionPending
                || this._acknowledgedProjectionSettling)
                return;
            const actions = this._dataRequestCoordinator.requestLoadMore(trigger);
            this._dispatchAcknowledgedActions(actions);
            return;
        }
        if (this._dataRequestCoordinator) {
            if (!this._acknowledgedReady || this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling)
                return;
            const actions = this._dataRequestCoordinator.requestLoadMore(trigger);
            this._dispatchAcknowledgedActions(actions);
            return;
        }
        if (this._state.isBusy)
            return;
        this._setBusy(true);
        // Save scroll position before loading
        if (this._dropdown) {
            this._state.lastScrollPosition = this._dropdown.scrollTop;
            this._state.preserveScrollPosition = true;
            // Update dropdown to show loading indicator but keep the
            // same scrollTop so the visible items don't move.
            this._renderOptions();
            this._dropdown.scrollTop = this._state.lastScrollPosition;
        }
        try {
            // Emit event for parent to handle
            this._state.currentPage++;
            this._emit('loadMore', { page: this._state.currentPage, items: [] });
            this._config.callbacks.onLoadMore?.(this._state.currentPage);
            // NOTE: We do NOT set isBusy = false here.
            // The parent component MUST call setItems() or similar to clear the busy state.
            // This prevents the sentinel from reappearing before new items are loaded.
        }
        catch (error) {
            this._handleError(error);
            this._setBusy(false); // Only clear on error
        }
    }
    _setBusy(busy) {
        if (busy)
            this._busyPresentation.begin();
        this._state.isBusy = busy;
        this._syncListboxAccessibility();
        // Trigger re-render to show/hide busy indicator
        // We use _renderOptions to handle the UI update
        this._renderOptions();
    }
    _handleError(error) {
        this._emit('error', { message: error.message, cause: error });
        this._config.callbacks.onError?.(error);
    }
    _emit(name, detail) {
        this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
        if (name !== 'diagnostic') {
            this._track('event', String(name), detail);
        }
    }
    _track(source, name, detail) {
        const cfg = this._config.tracking;
        if (!cfg?.enabled)
            return;
        if (source === 'event' && !cfg.events)
            return;
        if (source === 'style' && !cfg.styling)
            return;
        if (source === 'limitation' && !cfg.limitations)
            return;
        const entry = {
            timestamp: Date.now(),
            source,
            name,
            detail,
        };
        const bucket = source === 'event'
            ? this._tracking.events
            : source === 'style'
                ? this._tracking.styles
                : this._tracking.limitations;
        bucket.push(entry);
        const maxEntries = Math.max(10, cfg.maxEntries || 200);
        if (bucket.length > maxEntries) {
            bucket.splice(0, bucket.length - maxEntries);
        }
        if (cfg.emitDiagnostics) {
            this.dispatchEvent(new CustomEvent('diagnostic', {
                detail: entry,
                bubbles: true,
                composed: true,
            }));
        }
    }
    _getKnownLimitationDefinitions() {
        return [
            {
                id: 'variableItemHeight',
                title: 'Variable item height',
                description: 'Virtualization assumes fixed or estimated item heights; fully dynamic heights are not yet supported.',
                workaround: 'Use consistent item heights or set estimatedItemHeight to your dominant row size.',
            },
            {
                id: 'builtInFetchPaginationApi',
                title: 'Built-in fetch/pagination API',
                description: 'Core does not include a built-in fetchUrl/searchUrl pagination transport.',
                workaround: 'Use onSearch/onLoadMore callbacks and update data via setItems().',
            },
            {
                id: 'virtualizationOverheadSmallLists',
                title: 'Virtualization overhead for small lists',
                description: 'Virtualization can add slight overhead on very small lists.',
                workaround: 'Disable virtualization for tiny datasets when micro-latency is critical.',
            },
            {
                id: 'runtimeModeSwitching',
                title: 'Runtime single/multi mode switching',
                description: 'Switching between single and multi mode can require state reset for consistency.',
                workaround: 'Enable autoMitigateRuntimeModeSwitch or recreate/reset component state when toggling modes.',
            },
            {
                id: 'legacyBrowserSupport',
                title: 'Legacy browser support',
                description: 'Official support targets modern evergreen browsers.',
            },
            {
                id: 'webkitArchLinux',
                title: 'Playwright WebKit on Arch-based Linux',
                description: 'Native WebKit Playwright bundle depends on unavailable legacy system libraries on Arch-based distros.',
                workaround: 'Run WebKit E2E tests via Playwright Docker image.',
            },
        ];
    }
    _evaluateLimitationStatus(id) {
        const policyMode = this._config.limitations?.policies?.[id]?.mode ?? 'default';
        if (policyMode === 'suppress')
            return 'suppressed';
        if (id === 'runtimeModeSwitching' && this._config.limitations?.autoMitigateRuntimeModeSwitch) {
            return 'mitigated';
        }
        return 'active';
    }
    getKnownLimitations() {
        return this._getKnownLimitationDefinitions().map((limitation) => {
            const mode = this._config.limitations?.policies?.[limitation.id]?.mode ?? 'default';
            return {
                ...limitation,
                mode,
                status: this._evaluateLimitationStatus(limitation.id),
            };
        });
    }
    setLimitationPolicies(policies) {
        const next = {
            ...(this._config.limitations?.policies || {}),
            ...policies,
        };
        this.updateConfig({
            limitations: {
                ...(this._config.limitations || { autoMitigateRuntimeModeSwitch: true, policies: {} }),
                policies: next,
            },
        });
        this._track('limitation', 'policiesUpdated', { policies: next });
    }
    getTrackingSnapshot() {
        return {
            events: [...this._tracking.events],
            styles: [...this._tracking.styles],
            limitations: [...this._tracking.limitations],
        };
    }
    clearTracking(source) {
        if (!source || source === 'all') {
            this._tracking.events = [];
            this._tracking.styles = [];
            this._tracking.limitations = [];
            return;
        }
        if (source === 'event')
            this._tracking.events = [];
        if (source === 'style')
            this._tracking.styles = [];
        if (source === 'limitation')
            this._tracking.limitations = [];
    }
    getCapabilities() {
        return {
            styling: {
                classMap: true,
                optionRenderer: true,
                groupHeaderRenderer: true,
                emptyStateSlot: true,
                cssCustomProperties: true,
                shadowParts: true,
                globalStyleMirroring: true,
            },
            events: {
                emitted: ['select', 'open', 'close', 'search', 'change', 'loadMore', 'remove', 'clear', 'emptyStateChange', 'error', 'diagnostic'],
                diagnosticEvent: true,
            },
            functionality: {
                multiSelect: true,
                searchable: true,
                infiniteScroll: true,
                loadMore: true,
                clearControl: true,
                groupedItems: true,
                serverSideSelection: true,
                runtimeModeSwitchMitigation: Boolean(this._config.limitations?.autoMitigateRuntimeModeSwitch),
            },
            limitations: this.getKnownLimitations(),
        };
    }
    /** Return a detached immutable snapshot of the currently rendered empty state. */
    getEmptyStateContext() {
        const context = this._emptyStateContext;
        return context ? Object.freeze({ query: context.query, reason: context.reason }) : null;
    }
    _syncEmptyStateContext(context) {
        const current = this._emptyStateContext;
        if (current?.query === context?.query
            && current?.reason === context?.reason
            && Boolean(current) === Boolean(context))
            return;
        this._emptyStateContext = context
            ? Object.freeze({ query: context.query, reason: context.reason })
            : null;
        const detail = Object.freeze({ context: this.getEmptyStateContext() });
        this._emit('emptyStateChange', detail);
    }
    _appendEmptyState(context) {
        const empty = document.createElement('div');
        empty.setAttribute('part', 'no-results');
        empty.className = 'empty-state';
        const slot = document.createElement('slot');
        slot.name = 'empty-state';
        slot.appendChild(document.createTextNode(context.reason === 'no-results'
            ? `No results found for "${context.query}"`
            : 'No options available'));
        empty.appendChild(slot);
        this._optionsContainer.appendChild(empty);
        this._syncEmptyStateContext(context);
    }
    _emitChange() {
        const selectedEntries = this._getSelectedEntries();
        const selectedItems = selectedEntries.map(({ item }) => item);
        const getValue = this._config.serverSide.getValueFromItem || ((item) => item?.value ?? item);
        const selectedValues = selectedItems.map(getValue);
        const selectedIndices = selectedEntries.map(({ index }) => index).filter((index) => index >= 0);
        this._emit('change', { selectedItems, selectedValues, selectedIndices });
        this._config.callbacks.onChange?.(selectedItems, selectedValues);
    }
    // Public API
    get optionRenderer() {
        return this._optionRenderer;
    }
    set optionRenderer(renderer) {
        if (this._optionRenderer === renderer)
            return;
        this._invalidateGuardedMeasurements();
        this._optionRenderer = renderer;
        this._setGlobalStylesMirroring(Boolean(renderer || this._classMap || this._groupHeaderRenderer));
        this._track('style', 'optionRendererChanged', { enabled: Boolean(renderer) });
        this._renderOptions();
    }
    /**
     * Set items to display in the select
     */
    setItems(items) {
        this._invalidateGuardedMeasurements();
        const previousLength = this._state.loadedItems.length;
        this._rebuildItemRegistry(items);
        this._state.groupedItems = this._groupItemsByProperty(items);
        if (!this._state.searchQuery && !this._isActivelyEditingSearchInput())
            this._updateInputDisplay();
        const newLength = this._state.loadedItems.length;
        if (this._dataRequestCoordinator) {
            const acknowledgedBusy = this._dataRequestCoordinator.getSnapshot().busy
                || this._acknowledgedProjectionPending;
            this._state.isSearching = false;
            this._state.isBusy = acknowledgedBusy;
            if (this._state.preserveScrollPosition && this._dropdown) {
                const targetScrollTop = this._state.lastScrollPosition;
                this._renderOptions();
                this._optionsContainer.scrollTop = targetScrollTop;
                this._requestLifecycleFrame(() => {
                    if (this._optionsContainer)
                        this._optionsContainer.scrollTop = targetScrollTop;
                });
                if (!acknowledgedBusy)
                    this._state.preserveScrollPosition = false;
            }
            else {
                this._renderOptions();
            }
            return;
        }
        // When infinite scroll is active (preserveScrollPosition = true),
        // we need to maintain scroll position during the update
        if (this._state.preserveScrollPosition && this._dropdown) {
            const targetScrollTop = this._state.lastScrollPosition;
            // Only clear loading if we actually got more items
            if (newLength > previousLength) {
                this._state.isBusy = false;
            }
            this._renderOptions();
            // Restore the exact scrollTop we had before loading
            // so the previously visible items stay in place and
            // new ones simply appear below.
            this._dropdown.scrollTop = targetScrollTop;
            // Ensure it sticks after layout
            this._requestLifecycleFrame(() => {
                if (this._dropdown) {
                    this._dropdown.scrollTop = targetScrollTop;
                }
            });
            // Only clear preserveScrollPosition if we got new items
            if (newLength > previousLength) {
                this._state.preserveScrollPosition = false;
            }
        }
        else {
            // Normal update - just render normally
            this._state.isBusy = false;
            this._renderOptions();
        }
    }
    _groupItemsByProperty(items) {
        const hasGroupData = items.some((item, index) => this._itemAdapter.getGroupKey?.(item, index) !== null);
        if (!hasGroupData) {
            return [];
        }
        const groups = new Map();
        items.forEach((item, index) => {
            const rawGroup = this._itemAdapter.getGroupKey?.(item, index);
            const label = rawGroup == null ? 'Ungrouped' : String(rawGroup);
            const options = groups.get(label);
            if (options) {
                options.push(item);
            }
            else {
                groups.set(label, [item]);
            }
        });
        return Array.from(groups.entries()).map(([label, options]) => ({ label, options }));
    }
    /**
     * Set grouped items
     */
    setGroupedItems(groupedItems) {
        this._destroyGuardedVirtualizer();
        this._rebuildItemRegistry(groupedItems.flatMap(group => group.options));
        this._state.groupedItems = groupedItems;
        this._renderOptions();
        if (!this._state.searchQuery && !this._isActivelyEditingSearchInput())
            this._updateInputDisplay();
    }
    /**
     * Get currently selected items
     */
    getSelectedItems() {
        this._ensureRegistryCurrent();
        return this._getSelectedEntries().map((entry) => entry.item);
    }
    /**
     * Get all loaded items
     */
    get loadedItems() {
        return this._state.loadedItems;
    }
    /**
     * Get currently selected values
     */
    getSelectedValues() {
        return this.getSelectedItems().map((item) => this._getItemValue(item));
    }
    /**
     * Set selected items by value
     */
    async setSelectedValues(values) {
        if (this._config.serverSide.enabled && this._config.serverSide.fetchSelectedItems) {
            await this._loadSelectedItemsByValues(values);
        }
        else {
            this._ensureRegistryCurrent();
            const selected = this._itemRegistry.records
                .filter((record) => arrayIncludesValue(values, record.value) && !this._isOptionSelectionBlocked(record.item));
            this._requestSelectionReplacement(selected, 'external-value-sync', 'setSelectedValues');
            this._renderOptions();
            this._updateInputDisplay();
            this._emitChange();
        }
    }
    /**
     * Load and select items by their values (for infinite scroll scenario)
     */
    async _loadSelectedItemsByValues(values) {
        if (!this._config.serverSide.fetchSelectedItems)
            return;
        // Full resolution: render + input display + emit, and scroll when configured.
        await this._selectedResolver.resolve(values, {
            context: 'fetched selected items',
            render: true,
            updateInputDisplay: true,
            emitChange: true,
            scrollToSelected: this._config.scrollToSelected.enabled,
        });
    }
    /**
     * Clear all selections
     */
    clear() {
        this._ensureRegistryCurrent();
        this._dispatchSelection({ type: 'CLEAR_SELECTION_REQUEST', reason: 'programmatic' }, 'clear');
        this._renderOptions();
        this._updateInputDisplay();
        this._emitChange();
        this._syncClearControlState();
    }
    /**
     * Clear search query and restore full option list
     */
    clearSearch() {
        if (this._dataLoadingConfig.protocol === 'acknowledged') {
            if (this._acknowledged.acknowledgedSearchMode === 'local') {
                // Local-page acknowledged clear (Issue #191): synchronize the
                // coordinator query through the existing local dispatch path so its
                // generation advances and a cleared query's in-flight completion becomes
                // `stale`, WITHOUT routing through `_handleSearch('')`. `_handleSearch`
                // opens the popup when closed and emits `onSearch`, which the previous
                // local clear never did; this preserves both interaction boundaries. A
                // pending projection defers the clear through the existing settlement
                // mechanism (no separate state machine).
                this._acknowledged.handleLocalSearchClear();
                return;
            }
            if (this._dataRequestCoordinator) {
                // Remote/hybrid acknowledged search: route through the canonical search
                // path (owned by the acknowledged controller); it restores the retained
                // browse snapshot and never falls through to the popup-opening path.
                this._input.value = '';
                this._handleSearch('');
                return;
            }
        }
        this._state.searchQuery = '';
        if (this._config.searchable) {
            this._input.value = '';
            if (this._state.selectedIndices.size > 0) {
                this._updateInputDisplay();
            }
        }
        this._renderOptions();
        this._syncClearControlState();
        this._chipPresenter.observeTargets();
        this._chipPresenter.refreshMeasurements();
    }
    /**
     * Open dropdown
     */
    open() {
        this._handleOpen();
    }
    /**
     * Close dropdown
     */
    close() {
        this._handleClose();
    }
    /**
     * Update component configuration
     */
    // W1-R9C configuration reconciliation steps (bodies preserved from the former
    // inline block in updateConfig; orchestration now lives in the coordinator).
    _reconcileInputState() {
        if (this._input) {
            this._input.readOnly = !this._config.searchable;
            this._syncComboboxAccessibility();
            if (this._config.selection.mode === 'multi') {
                this._syncMultiSelectPlaceholderVisibility();
            }
            else if (this._state.selectedIndices.size === 0) {
                this._input.placeholder = this._config.placeholder || 'Select an option...';
            }
        }
    }
    _reconcileClearControlAria() {
        if (this._clearControl) {
            this._clearControl.setAttribute('aria-label', this._config.clearControl.ariaLabel || 'Clear selection and search');
        }
    }
    _reconcileClearControlIcon() {
        if (this._clearControlIcon) {
            // Use config icon if provided, otherwise default SVG
            if (this._config.clearControl.icon) {
                this._clearControlIcon.textContent = this._config.clearControl.icon;
            }
            else {
                this._clearControlIcon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            }
        }
    }
    _reconcileInputDisplay() {
        if (!this._isActivelyEditingSearchInput())
            this._updateInputDisplay();
    }
    updateConfig(config) {
        this._invalidateGuardedMeasurements();
        const previousMode = this._config.selection.mode;
        const previousEnabled = this._config.enabled;
        const previousOpenScrollEnabled = this._config.scrollToSelected.enabled;
        const previousDataLoadingConfig = this._dataLoadingConfig;
        let searchEligibilityBecameInactive = false;
        const { dataLoading, callbacks, selectedOptions, scrollToSelected, ...legacyConfig } = config;
        const legacyUpdate = { ...legacyConfig };
        if (selectedOptions !== undefined) {
            const validation = validateSelectedOptionsConfig(selectedOptions);
            if (validation.valid)
                legacyUpdate.selectedOptions = validation.value;
        }
        if (scrollToSelected !== undefined) {
            const validation = validateScrollToSelectedConfig(scrollToSelected);
            if (validation.valid)
                legacyUpdate.scrollToSelected = validation.value;
        }
        let configErrorDetail;
        if (callbacks !== undefined && callbacks !== null) {
            const callbackInput = callbacks;
            if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataLoadingConfigError')) {
                this._dataLoadingConfigErrorCallback = callbackInput.onDataLoadingConfigError;
            }
            if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataRequestCancel')) {
                this._dataRequestCancelCallback = callbackInput.onDataRequestCancel;
            }
            if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataProjection')) {
                this._dataProjectionCallback = callbackInput.onDataProjection;
            }
            const legacyCallbacks = { ...callbackInput };
            delete legacyCallbacks.onDataLoadingConfigError;
            delete legacyCallbacks.onDataRequestCancel;
            delete legacyCallbacks.onDataProjection;
            legacyUpdate.callbacks = legacyCallbacks;
        }
        this._config = this._mergeConfig(this._config, legacyUpdate);
        if (previousOpenScrollEnabled && !this._config.scrollToSelected.enabled) {
            this._openOptionsViewportAnchor = null;
            this._cancelOpenSelectedScroll();
        }
        if (dataLoading !== undefined) {
            const dataLoadingPrototype = dataLoading !== null && typeof dataLoading === 'object'
                ? Object.getPrototypeOf(dataLoading)
                : undefined;
            const candidate = dataLoadingPrototype === Object.prototype || dataLoadingPrototype === null
                ? { ...this._dataLoadingConfig, ...dataLoading }
                : dataLoading;
            const validation = validateDataLoadingConfig(candidate);
            if (validation.valid) {
                const wasRemoteEligible = previousDataLoadingConfig.protocol === 'acknowledged'
                    && (previousDataLoadingConfig.searchMode === 'remote' || previousDataLoadingConfig.searchMode === 'hybrid')
                    && Array.from(this._state.searchQuery.trim()).length >= previousDataLoadingConfig.minSearchCharacters;
                const becomesRemoteEligible = validation.value.protocol === 'acknowledged'
                    && (validation.value.searchMode === 'remote' || validation.value.searchMode === 'hybrid')
                    && Array.from(this._state.searchQuery.trim()).length >= validation.value.minSearchCharacters;
                searchEligibilityBecameInactive = wasRemoteEligible && !becomesRemoteEligible;
                this._dataLoadingConfig = validation.value;
                this._hasLastInvalidDataLoadingCandidate = false;
                this._lastInvalidDataLoadingCandidate = undefined;
            }
            else {
                const candidateSignature = createInvalidDataLoadingCandidateSignature(candidate, validation.issues);
                if (!this._hasLastInvalidDataLoadingCandidate ||
                    !this._lastInvalidDataLoadingCandidate ||
                    !invalidDataLoadingSignaturesEqual(this._lastInvalidDataLoadingCandidate, candidateSignature)) {
                    this._hasLastInvalidDataLoadingCandidate = true;
                    this._lastInvalidDataLoadingCandidate = candidateSignature;
                    configErrorDetail = { issues: validation.issues };
                }
            }
        }
        this._rebuildItemRegistry();
        if (previousEnabled !== this._config.enabled) {
            this._input.disabled = !this._config.enabled;
            if (!this._config.enabled && this._state.isOpen) {
                this._handleClose('disabled');
            }
            this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled }));
        }
        if (previousMode !== this._config.selection.mode &&
            this._config.limitations?.autoMitigateRuntimeModeSwitch) {
            this.clear();
            this._track('limitation', 'runtimeModeSwitchMitigated', {
                from: previousMode,
                to: this._config.selection.mode,
            });
        }
        else if (previousMode !== this._config.selection.mode) {
            this._track('limitation', 'runtimeModeSwitchDetected', {
                from: previousMode,
                to: this._config.selection.mode,
            });
        }
        this._configurationLifecycle.reconcileConfiguration();
        this._acknowledged.onConfigUpdated(previousDataLoadingConfig, searchEligibilityBecameInactive);
        this._chipPresenter.observeTargets();
        this._chipPresenter.refreshMeasurements();
        if (configErrorDetail) {
            this._emit('dataLoadingConfigError', configErrorDetail);
            try {
                this._dataLoadingConfigErrorCallback?.(configErrorDetail);
            }
            catch (error) {
                this._handleError(error);
            }
        }
    }
    /** Open the acknowledged request lifecycle after the host has installed listeners. */
    startDataLoading() {
        this._acknowledged.start();
    }
    /** Return detached coordinator state without exposing its canonical item storage. */
    getDataLoadingState() {
        return this._acknowledged.getDataLoadingState();
    }
    /** Synchronously accept/classify a host completion; DOM projection proceeds asynchronously. */
    completeDataRequest(completion) {
        return this._acknowledged.completeDataRequest(completion);
    }
    /**
     * SM-144 — Refresh the localized presentation (labels, etc.) of the currently
     * accepted dataset without changing identity, order, pagination or selection.
     * Routes through the coordinator (the sole authority over accepted items),
     * never a bare registry rebuild, so cumulative acknowledged pages are
     * preserved and detached selected records refresh in place.
     *
     * Resolves once the requested revision's projection has settled (`applied`),
     * or reports `stale` / `invalid` / `unsupported` / `failed` honestly.
     */
    async refreshItemPresentation(resolve, options) {
        const result = await this._acknowledged.refreshItemPresentation(resolve, options);
        if (result.status === 'applied') {
            // _syncLegacySelectionFromEngine (reconcileAndProject) refreshes retained
            // detached-selected records whose key is now present in the refreshed
            // registry, then re-renders selected presentation.
            this._syncLegacySelectionFromEngine();
            if (!this._state.searchQuery && !this._isActivelyEditingSearchInput())
                this._updateInputDisplay();
        }
        return result;
    }
    /**
     * SM-144 — Atomically replace the accepted dataset (acknowledged local-page
     * only) with an explicit page seed and `hasMore`, resetting pagination and
     * invalidating in-flight requests/projections. Selection is retained per the
     * documented identity contract.
     */
    async replaceDataSet(dataset) {
        const result = await this._acknowledged.replaceDataSet(dataset);
        if (result.status === 'applied') {
            // Reconcile retained selected records against the new registry.
            this._syncLegacySelectionFromEngine();
            if (!this._state.searchQuery && !this._isActivelyEditingSearchInput())
                this._updateInputDisplay();
        }
        return result;
    }
    _createCoordinatorConfig() {
        return {
            dataLoading: { ...this._dataLoadingConfig },
            infiniteScroll: {
                pageSize: this._config.infiniteScroll.pageSize,
                initialPage: this._config.infiniteScroll.initialPage,
            },
        };
    }
    _ensureDataRequestCoordinator() {
        return this._acknowledged.ensureCoordinator();
    }
    async _startAcknowledgedDataLoading() {
        return this._acknowledged.runStartTask();
    }
    _mergeConfig(target, source) {
        const result = { ...target };
        // PERF: Avoid for...in, use Object.keys for predictable iteration
        const keys = Object.keys(source);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (!Object.prototype.hasOwnProperty.call(source, key))
                continue;
            const sourceValue = source[key];
            if (sourceValue === undefined)
                continue;
            const targetValue = result[key];
            // Optional adapter props are commonly forwarded as undefined. Preserve
            // the existing/default config in that case instead of erasing a section.
            if (sourceValue === undefined)
                continue;
            if (sourceValue && typeof sourceValue === 'object' && !Array.isArray(sourceValue)) {
                result[key] = this._mergeConfig(targetValue && typeof targetValue === 'object' ? targetValue : {}, sourceValue);
            }
            else {
                result[key] = sourceValue;
            }
        }
        return result;
    }
    _handleClearControlClick() {
        const shouldClearSelection = this._config.clearControl.clearSelection !== false;
        const shouldClearSearch = this._config.clearControl.clearSearch !== false;
        const hadSelection = this._state.selectedIndices.size > 0;
        const hadSearch = this._state.searchQuery.length > 0;
        if (shouldClearSelection && hadSelection) {
            this.clear();
        }
        if (shouldClearSearch && hadSearch) {
            this.clearSearch();
        }
        this._emit('clear', {
            clearedSelection: shouldClearSelection && hadSelection,
            clearedSearch: shouldClearSearch && hadSearch,
        });
        this._config.callbacks.onClear?.({
            clearedSelection: shouldClearSelection && hadSelection,
            clearedSearch: shouldClearSearch && hadSearch,
        });
        this._applyFocusIntent('input', 'clear-control-complete');
    }
    _syncClearControlState() {
        if (!this._clearControl || !this._inputContainer || !this._arrowContainer)
            return;
        const enabled = this._config.clearControl.enabled === true;
        const hasSelection = this._state.selectedIndices.size > 0;
        const visibleSearchQuery = this._acknowledgedPendingSearchQuery ?? this._state.searchQuery;
        const hasSearch = visibleSearchQuery.length > 0;
        const clearSelection = this._config.clearControl.clearSelection !== false;
        const clearSearch = this._config.clearControl.clearSearch !== false;
        const hasSomethingToClear = (clearSelection && hasSelection) || (clearSearch && hasSearch);
        const hideWhenEmpty = this._config.clearControl.hideWhenEmpty !== false;
        const visible = enabled && (!hideWhenEmpty || hasSomethingToClear);
        // Reserve the action area only while the clear control is actually visible.
        this._inputContainer.classList.toggle('has-clear-control', visible);
        this._arrowContainer.classList.toggle('with-clear-control', visible);
        this._clearControl.hidden = !visible;
        this._clearControl.disabled = !hasSomethingToClear;
        this._clearControl.setAttribute('aria-hidden', String(!visible));
    }
    /**
     * Set error state
     */
    setError(message) {
        this._hasError = true;
        this._errorMessage = message;
        if (this._errorDescription)
            this._errorDescription.textContent = message;
        this._syncComboboxAccessibility();
        this._announce(`Error: ${message}`);
    }
    /**
     * Clear error state
     */
    clearError() {
        this._hasError = false;
        this._errorMessage = '';
        if (this._errorDescription)
            this._errorDescription.textContent = '';
        this._syncComboboxAccessibility();
    }
    /**
     * Set required state
     */
    setRequired(required) {
        if (required) {
            this._input.setAttribute('required', '');
        }
        else {
            this._input.removeAttribute('required');
        }
        this._syncEngineSelectionConfig();
        this._syncComboboxAccessibility();
    }
    /**
     * Validate selection (for required fields)
     */
    validate() {
        const isRequired = this._input.hasAttribute('required');
        if (isRequired && this._state.selectedIndices.size === 0) {
            this.setError('Selection is required');
            return false;
        }
        this.clearError();
        return true;
    }
    /**
     * Render options based on current state
     */
    _deriveVirtualizationScope(filteredIndices) {
        const keyForIndex = (index) => this._itemRegistry.indexToKey.get(index);
        const filteredKeys = filteredIndices
            .map(keyForIndex)
            .filter((key) => key !== undefined);
        return {
            dataKeys: this._itemRegistry.records.map((record) => record.key),
            filteredKeys,
            registeredKeys: Array.from(this._engine.state.registeredKeys),
            // The current chunked path schedules all filtered items for rendering;
            // this scaffold records that target set until bounded windows are wired.
            windowKeys: this._renderPlan.intendedRenderKeys.slice(),
            mountedKeys: this._getMountedVirtualizationKeys(this._optionsContainer.children),
            selectedKeys: new Set(this._engine.state.selectedKeys),
            activeKey: this._engine.state.activeKey,
        };
    }
    _getMountedVirtualizationKeys(targets) {
        const keyForIndex = (index) => this._itemRegistry.indexToKey.get(index);
        return Array.from(targets)
            .filter((target) => target instanceof HTMLElement
            && (target.hasAttribute('data-sm-selectable') || target.hasAttribute('data-selectable')))
            .map((target) => Number(target.getAttribute('data-sm-index') ?? target.getAttribute('data-index')))
            .filter(Number.isInteger)
            .map(keyForIndex)
            .filter((key) => key !== undefined);
    }
    _refreshMountedVirtualizationScope() {
        this._virtualizationScope = {
            ...this._virtualizationScope,
            mountedKeys: this._getMountedVirtualizationKeys(this._optionsContainer.children),
            registeredKeys: Array.from(this._engine.state.registeredKeys),
            selectedKeys: new Set(this._engine.state.selectedKeys),
            activeKey: this._engine.state.activeKey,
        };
    }
    _appendMountedVirtualizationTargets(targets) {
        const mountedKeys = this._getMountedVirtualizationKeys(targets);
        this._virtualizationScope = {
            ...this._virtualizationScope,
            mountedKeys: [...new Set([...this._virtualizationScope.mountedKeys, ...mountedKeys])],
            registeredKeys: Array.from(this._engine.state.registeredKeys),
            selectedKeys: new Set(this._engine.state.selectedKeys),
            activeKey: this._engine.state.activeKey,
        };
    }
    _createLegacyRenderPlan(filteredIndices, groupedPresentation = []) {
        return buildLegacyRenderPlan({
            filteredIndices,
            groupedPresentation,
            indexToKey: this._itemRegistry.indexToKey,
            keyToIndex: this._itemRegistry.keyToIndex,
            selectedKeys: this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys,
            projectSelectedFirst: this._usesSelectedFirstVisualOrder(),
        });
    }
    _createVirtualRenderPlan(startIndex, endIndex) {
        return buildVirtualRenderPlan(this._renderPlan, startIndex, endIndex, this._itemRegistry.keyToIndex);
    }
    _ensureGuardedVirtualizer(_filteredKeys) {
        return this._guarded.ensureVirtualizer();
    }
    _resolveGuardedEstimatedItemHeight() {
        return this._guarded.resolveEstimatedItemHeight();
    }
    _resolveGuardedViewportHeight() {
        return this._guarded.resolveViewportHeight();
    }
    _clampGuardedScrollPosition(itemCount, viewportHeight) {
        return this._guarded.clampScrollPosition(itemCount, viewportHeight);
    }
    _appendGuardedTopSpacer() {
        this._guarded.appendTopSpacer();
    }
    _appendGuardedBottomSpacer() {
        this._guarded.appendBottomSpacer();
    }
    _applyGuardedWindowUpdate(update, overscan = 0) {
        return this._guarded.applyWindowUpdate(update, overscan);
    }
    _scheduleGuardedVirtualWindowUpdate() {
        this._guarded.scheduleWindowUpdate();
    }
    _cancelGuardedVirtualWindowUpdate() {
        this._guarded.cancelWindowUpdate();
    }
    _applyGuardedScrollResult(result) {
        return this._guarded.applyScrollResult(result);
    }
    /** Test-only activation seam; deliberately absent from public config/types. */
    _enableAcknowledgedDataLoadingForTest(config, options = {}) {
        if (this._dataRequestCoordinator) {
            throw new Error('Acknowledged data loading is already enabled for this test instance');
        }
        const dataLoading = config.dataLoading;
        this._dataLoadingConfig = {
            protocol: dataLoading?.protocol ?? 'acknowledged',
            searchMode: dataLoading?.searchMode ?? 'local',
            paginationMode: dataLoading?.paginationMode ?? 'page',
            firstPage: dataLoading?.firstPage ?? 1,
            minSearchCharacters: dataLoading?.minSearchCharacters ?? 0,
            ...(dataLoading?.fetchLimit === undefined ? {} : { fetchLimit: dataLoading.fetchLimit }),
        };
        this._acknowledged.enableForTest(config, options);
    }
    /** Listener installation must precede this private test-only readiness gate. */
    async _setAcknowledgedDataLoadingReadyForTest() {
        return this._acknowledged.setReadyForTest();
    }
    _dispatchAcknowledgedActions(actions) {
        this._acknowledged.dispatchAcknowledgedActions(actions);
    }
    _dispatchAcknowledgedEvent(name, detail) {
        this._acknowledged.dispatchAcknowledgedEvent(name, detail);
    }
    /** Test-only completion seam; accepted snapshots are projected from coordinator state. */
    async _completeDataRequestForTest(completion) {
        return this._acknowledged.completeForTest(completion);
    }
    /** Test-only NON-awaited completion seam (leaves the projection in flight). */
    _acceptDataRequestForTest(completion) {
        return this._acknowledged.acceptForTest(completion);
    }
    _waitForAcknowledgedProjectionForTest() {
        return this._acknowledged.waitForProjectionForTest();
    }
    _failNextAcknowledgedProjectionForTest(stage = 'before-publish') {
        this._acknowledged.failNextProjection(stage);
    }
    /** Retries only from the canonical accepted coordinator snapshot, never a host payload. */
    _retryAcknowledgedProjectionForTest() {
        return this._acknowledged.retryProjectionForTest();
    }
    _retryAcknowledgedProjection() {
        return this._acknowledged.retryAcknowledgedProjection();
    }
    _acknowledgedSnapshotDiffersFromLoadedItems(snapshot) {
        return this._acknowledged.acknowledgedSnapshotDiffersFromLoadedItems(snapshot);
    }
    _reconcileAcknowledgedSnapshot(snapshot) {
        this._acknowledged.reconcileAcknowledgedSnapshot(snapshot);
    }
    _projectAcknowledgedSnapshot(snapshot, request, commitPosition) {
        return this._acknowledged.projectAcknowledgedSnapshot(snapshot, request, commitPosition);
    }
    _applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems) {
        return this._acknowledged.applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
    }
    _recordAcknowledgedProjectionFailure(snapshot, request, error) {
        this._acknowledged.recordAcknowledgedProjectionFailure(snapshot, request, error);
    }
    _dispatchDataProjectionNotification(detail) {
        this._acknowledged.dispatchDataProjectionNotification(detail);
    }
    _dispatchPendingAcknowledgedSearchIntent() {
        this._acknowledged.dispatchPendingAcknowledgedSearchIntent();
    }
    /** Apply config/query changes coalesced while an accepted snapshot projected. */
    _finishAcknowledgedProjectionSettlement() {
        this._acknowledged.finishAcknowledgedProjectionSettlement();
    }
    _updateGuardedVirtualWindow(scrollTop, viewportHeight) {
        return this._guarded.updateWindow(scrollTop, viewportHeight);
    }
    _destroyGuardedVirtualizer(preserveRequestedMode = false) {
        this._guarded.destroy(preserveRequestedMode);
    }
    _invalidateGuardedMeasurements() {
        this._guarded.invalidateMeasurements();
    }
    _syncGuardedOptionResizeTargets() {
        this._guarded.syncOptionResizeTargets();
    }
    _materializeGuardedVirtualKey(key) {
        return this._guarded.materializeKey(key);
    }
    _refreshVirtualizationScope(filteredIndices) {
        this._virtualizationScope = this._deriveVirtualizationScope(filteredIndices);
    }
    _clearBusyBucketContentObserver() {
        this._busyBucketContentObserver?.disconnect();
        this._busyBucketContentObserver = undefined;
    }
    _hasAccessibleBusyContent(nodes) {
        return nodes.some((node) => {
            if (node.nodeType === Node.TEXT_NODE)
                return Boolean(node.textContent?.trim());
            if (!(node instanceof Element))
                return false;
            if (node.hasAttribute('hidden')
                || node.hasAttribute('inert')
                || node.getAttribute('aria-hidden')?.toLowerCase() === 'true')
                return false;
            if (['aria-label', 'aria-labelledby', 'alt', 'title'].some((name) => Boolean(node.getAttribute(name)?.trim()))) {
                return true;
            }
            return this._hasAccessibleBusyContent(Array.from(node.childNodes));
        });
    }
    _syncBusyBucketContent(bucket) {
        if (bucket !== this._busyBucket)
            return;
        const contentSlot = bucket.querySelector('slot[name="loading-content"]');
        const iconSlot = bucket.querySelector('slot[name="loading-icon"]');
        if (!contentSlot || !iconSlot)
            return;
        const contentNodes = contentSlot.assignedNodes({ flatten: true });
        const iconNodes = iconSlot.assignedNodes({ flatten: true });
        const hasContent = contentNodes.length > 0;
        const hasAccessibleContent = this._hasAccessibleBusyContent(contentNodes);
        const icon = bucket.querySelector('.busy-icon');
        icon?.toggleAttribute('hidden', this._config.busyBucket.showSpinner === false && iconNodes.length === 0);
        const content = bucket.querySelector('.busy-content');
        content?.toggleAttribute('hidden', !hasContent);
        bucket.classList.toggle('busy-bucket--replace', this._config.busyBucket.contentMode === 'replace' && hasAccessibleContent);
        const message = bucket.querySelector('.busy-message');
        if (message) {
            const needsAccessibleFallback = this._config.busyBucket.contentMode === 'replace' && !hasAccessibleContent;
            message.toggleAttribute('hidden', this._config.busyBucket.showMessage === false && !needsAccessibleFallback);
            if (needsAccessibleFallback && !message.textContent?.trim()) {
                message.textContent = this._config.busyBucket.message || 'Loading...';
            }
        }
    }
    _createBusyBucket() {
        const bucket = document.createElement('div');
        bucket.setAttribute('part', 'loading');
        bucket.setAttribute('role', 'status');
        bucket.setAttribute('aria-live', 'polite');
        bucket.setAttribute('aria-atomic', 'true');
        bucket.className = 'busy-bucket';
        this._busyBucket = bucket;
        this._syncLoaderClassNames();
        const icon = document.createElement('div');
        icon.className = 'busy-icon';
        icon.setAttribute('part', 'loading-icon');
        icon.setAttribute('aria-hidden', 'true');
        const iconSlot = document.createElement('slot');
        iconSlot.name = 'loading-icon';
        if (this._config.busyBucket.showSpinner !== false) {
            const spinner = document.createElement('div');
            spinner.className = 'spinner';
            spinner.setAttribute('part', 'loading-spinner');
            spinner.setAttribute('aria-hidden', 'true');
            iconSlot.appendChild(spinner);
        }
        icon.appendChild(iconSlot);
        bucket.appendChild(icon);
        const message = document.createElement('div');
        message.className = 'busy-message';
        message.setAttribute('part', 'loading-message');
        message.textContent = this._config.busyBucket.message ?? 'Loading...';
        message.toggleAttribute('hidden', this._config.busyBucket.showMessage === false);
        bucket.appendChild(message);
        const content = document.createElement('div');
        content.className = 'busy-content';
        content.setAttribute('part', 'loading-content');
        const contentSlot = document.createElement('slot');
        contentSlot.name = 'loading-content';
        content.appendChild(contentSlot);
        bucket.appendChild(content);
        const syncContent = () => this._syncBusyBucketContent(bucket);
        contentSlot.addEventListener('slotchange', syncContent);
        iconSlot.addEventListener('slotchange', syncContent);
        syncContent();
        if (typeof MutationObserver !== 'undefined') {
            this._clearBusyBucketContentObserver();
            this._busyBucketContentObserver = new MutationObserver(syncContent);
            this._busyBucketContentObserver.observe(this, { childList: true, subtree: true, characterData: true });
        }
        return bucket;
    }
    _appendBusyBucket() {
        const bucket = this._createBusyBucket();
        this._optionsContainer.appendChild(bucket);
        this._syncBusyBucketContent(bucket);
        return bucket;
    }
    _createSearchingState() {
        const searching = document.createElement('div');
        searching.className = 'searching-state';
        searching.setAttribute('part', 'loading searching');
        searching.setAttribute('role', 'status');
        searching.setAttribute('aria-live', 'polite');
        searching.setAttribute('aria-atomic', 'true');
        const spinner = document.createElement('span');
        spinner.className = 'searching-spinner';
        spinner.setAttribute('part', 'searching-spinner');
        spinner.setAttribute('aria-hidden', 'true');
        const message = document.createElement('span');
        message.className = 'searching-message';
        message.setAttribute('part', 'searching-message');
        message.textContent = this._config.searchingMessage ?? 'Searching...';
        searching.append(spinner, message);
        this._syncLoaderClassNames(searching);
        return searching;
    }
    _renderOptions() {
        this._busyPresentation.sync();
        this._clearBusyBucketContentObserver();
        this._busyBucket = undefined;
        this._ensureRegistryCurrent();
        const scrollTopBeforeRender = this._optionsContainer.scrollTop;
        const { id: renderCycleId } = this._renderScheduler.begin();
        this._guarded.captureScrollTop(this._optionsContainer.scrollTop);
        // Cleanup observer
        if (this._loadMoreTrigger && this._intersectionObserver) {
            this._intersectionObserver.unobserve(this._loadMoreTrigger);
        }
        if (this._dataRequestCoordinator)
            this._loadMoreTrigger = undefined;
        this._unobserveGuardedOptionResizeTargets();
        // Clear options container
        this._optionsContainer.innerHTML = '';
        let filteredIndicesForScope = [];
        let guardedScrollTopToRestore = null;
        let renderedEmptyStateContext = null;
        // Ensure dropdown only contains options container (cleanup legacy direct children)
        // We need to preserve optionsContainer, so we can't just clear dropdown.innerHTML
        // But we can check if there are other children and remove them
        Array.from(this._dropdown.children).forEach(child => {
            if (child !== this._optionsContainer) {
                this._dropdown.removeChild(child);
            }
        });
        // Ensure dropdown is visible if we are rendering options
        if (this._state.isOpen && this._dropdown.style.display === 'none') {
            this._dropdown.style.display = 'block';
        }
        // Show searching state (exclusive state)
        if (this._state.isSearching) {
            this._registerShadowItems([]);
            this._renderPlan = this._createLegacyRenderPlan([]);
            this._refreshVirtualizationScope(filteredIndicesForScope);
            this._syncLegacyActiveAria();
            const searching = this._createSearchingState();
            this._optionsContainer.appendChild(searching);
            this._syncEmptyStateContext(null);
            this._resolveRenderCycle(renderCycleId, true);
            return;
        }
        const getValue = this._config.serverSide.getValueFromItem || ((item) => item?.value ?? item);
        const getLabel = this._config.serverSide.getLabelFromItem || ((item) => item?.label ?? String(item));
        // Filter items by search query. Trim to match the search/notification
        // lifecycle (_filterItemsByQuery and the minSearchCharacters gate both trim).
        // Without the trim, a query carrying leading/trailing whitespace (common when
        // pasting clipboard text) passes _handleSearch's trimmed filter and notifies a
        // non-zero count, but the render filter below matches on the untrimmed string
        // and renders an empty popup. See SM-1.25.1-CLIPBOARD-01.
        const query = this._acknowledgedSearchMode === 'remote'
            ? ''
            : this._state.searchQuery.toLowerCase().trim();
        if (this._guarded.measurementQuery !== null && this._guarded.measurementQuery !== query) {
            this._invalidateGuardedMeasurements();
        }
        this._guarded.setMeasurementQuery(query);
        // Handle Grouped Items Rendering (when no search query)
        if (this._state.groupedItems.length > 0 && !query) {
            this._destroyGuardedVirtualizer();
            const groupedPresentation = buildGroupedSource(this._state.groupedItems, this._state.loadedItems, this._itemRegistry.indexToKey, this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys, this._usesSelectedFirstVisualOrder());
            const groupedIndices = groupedPresentation.flatMap(({ orderedKeys }) => orderedKeys
                .map((key) => this._itemRegistry.keyToIndex.get(key))
                .filter((index) => index !== undefined));
            this._renderPlan = this._createLegacyRenderPlan(groupedIndices, groupedPresentation);
            filteredIndicesForScope = this._renderPlan.filteredIndices;
            this._registerShadowItems(filteredIndicesForScope);
            this._refreshVirtualizationScope(filteredIndicesForScope);
            this._renderPlan.groupedPresentation.forEach(({ group, groupIndex, orderedKeys }) => {
                const header = buildGroupHeader(group, groupIndex, {
                    renderer: this.groupHeaderRenderer,
                    customClassName: this._config.styles.classNames?.groupHeader,
                });
                this._optionsContainer.appendChild(header);
                orderedKeys.forEach((key) => {
                    const index = this._itemRegistry.keyToIndex.get(key);
                    if (index !== undefined) {
                        const item = this._state.loadedItems[index];
                        this._renderSingleOption(item, index, getValue, getLabel);
                    }
                });
            });
        }
        else {
            // Normal rendering (flat list or filtered)
            const computedFilteredIndices = [];
            this._state.loadedItems.forEach((item, index) => {
                if (query) {
                    try {
                        const label = String(getLabel(item)).toLowerCase();
                        if (!label.includes(query))
                            return;
                    }
                    catch (_e) {
                        return;
                    }
                }
                computedFilteredIndices.push(index);
            });
            this._renderPlan = this._createLegacyRenderPlan(computedFilteredIndices);
            filteredIndicesForScope = this._renderPlan.filteredIndices;
            this._registerShadowItems(filteredIndicesForScope);
            if (this._guarded.isActive && !this._guarded.hasVirtualizer) {
                this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
                this._guarded.setViewportHeight(this._resolveGuardedViewportHeight());
                // A data reorder/filter may have invalidated the old virtualizer, but
                // the physical position is still available before the DOM is cleared.
                this._guarded.setScrollTop(scrollTopBeforeRender);
            }
            const guardedVirtualizer = this._guarded.virtualizerInstance;
            if (guardedVirtualizer) {
                const measuredViewportHeight = this._resolveGuardedViewportHeight();
                if (measuredViewportHeight > 0) {
                    this._guarded.setViewportHeight(measuredViewportHeight);
                }
                const scrollTop = this._clampGuardedScrollPosition(this._renderPlan.filteredKeys.length, this._guarded.virtualViewportHeight);
                guardedScrollTopToRestore = scrollTop;
                const update = guardedVirtualizer.updateWindow(scrollTop, this._guarded.virtualViewportHeight);
                if (update) {
                    this._applyGuardedWindowUpdate(update, this._guarded.currentOverscan);
                }
                else {
                    this._guarded.clearWindow();
                }
            }
            const guardedWindow = this._guarded.currentWindow;
            if (guardedWindow) {
                this._renderPlan = this._createVirtualRenderPlan(guardedWindow.startIndex, guardedWindow.endIndex);
            }
            const filteredIndices = this._renderPlan.filteredIndices;
            this._refreshVirtualizationScope(filteredIndicesForScope);
            this._appendGuardedTopSpacer();
            if (this._renderPlan.filteredKeys.length === 0 && !this._state.isBusy) {
                renderedEmptyStateContext = this._state.searchQuery
                    ? { query: this._state.searchQuery, reason: 'no-results' }
                    : { query: '', reason: 'no-options' };
                this._appendEmptyState(renderedEmptyStateContext);
            }
            else {
                const shouldIncrementalRender = !this._guarded.hasVirtualizer
                    && this._config.virtualize !== false
                    && this._state.groupedItems.length === 0
                    && filteredIndices.length > 300;
                if (shouldIncrementalRender) {
                    const chunkSize = 80;
                    let cursor = 0;
                    let maxRenderTarget = 0;
                    if (this._state.isOpen
                        && this._config.scrollToSelected.enabled
                        && this._scrollToSelectedConfigAtOpen.enabled
                        && this._scrollToSelectedConfigAtOpen.onOpen !== 'preserve') {
                        const targetKey = resolveSelectedTargetKey(this._renderPlan.filteredKeys, this._engine.state.selectedKeys, this._scrollToSelectedConfigAtOpen.multiSelectTarget);
                        const targetPosition = targetKey === null
                            ? undefined
                            : this._renderPlan.displayIndexByKey.get(targetKey);
                        if (targetPosition !== undefined)
                            maxRenderTarget = targetPosition + 20;
                    }
                    const renderChunk = () => {
                        if (!this._renderScheduler.isCurrent(renderCycleId)) {
                            this._resolveRenderCycle(renderCycleId, false);
                            return;
                        }
                        const fragment = document.createDocumentFragment();
                        const chunkEnd = Math.min(Math.max(cursor + chunkSize, maxRenderTarget), filteredIndices.length);
                        maxRenderTarget = 0; // Reset after fast-forwarding
                        for (; cursor < chunkEnd; cursor += 1) {
                            const itemIndex = filteredIndices[cursor];
                            const item = this._state.loadedItems[itemIndex];
                            this._renderSingleOption(item, itemIndex, getValue, getLabel, fragment);
                        }
                        const renderedTargets = Array.from(fragment.children);
                        const existingBusyBucket = this._optionsContainer.querySelector('.busy-bucket');
                        if (existingBusyBucket)
                            this._optionsContainer.insertBefore(fragment, existingBusyBucket);
                        else
                            this._optionsContainer.appendChild(fragment);
                        this._appendMountedVirtualizationTargets(renderedTargets);
                        this._syncRenderedOptionAccessibility();
                        this._syncLegacyActiveAria();
                        if (cursor < filteredIndices.length) {
                            if (this._busyPresentation.visible
                                && this._config.busyBucket.enabled
                                && !this._optionsContainer.querySelector('.busy-bucket')) {
                                this._appendBusyBucket();
                            }
                            this._requestLifecycleFrame(renderChunk);
                        }
                        else {
                            if (!this._renderScheduler.isCurrent(renderCycleId)) {
                                this._resolveRenderCycle(renderCycleId, false);
                                return;
                            }
                            if (!this._state.isBusy && this._shouldRenderLoadMoreTrigger()) {
                                this._addLoadMoreTrigger();
                            }
                            this._finalizePerfMarks();
                            this._resolveRenderCycle(renderCycleId, true);
                        }
                    };
                    renderChunk();
                    this._syncEmptyStateContext(null);
                    return;
                }
                filteredIndices.forEach((itemIndex) => {
                    const item = this._state.loadedItems[itemIndex];
                    this._renderSingleOption(item, itemIndex, getValue, getLabel);
                });
            }
            this._appendGuardedBottomSpacer();
        }
        this._refreshMountedVirtualizationScope();
        if (this._busyPresentation.visible && this._config.busyBucket.enabled) {
            this._appendBusyBucket();
        }
        // The load-more trigger follows logical busy state, not any optional
        // visual minimum-display hold after a request has already completed.
        if ((!this._dataRequestCoordinator || !this._state.isBusy) && this._shouldRenderLoadMoreTrigger()) {
            this._addLoadMoreTrigger();
        }
        // Rebuilding the list temporarily removes its spacer geometry. Browsers
        // clamp scrollTop during that interval, so restore the logical position
        // only after the new top/bottom spacers and mounted rows are present.
        if (guardedScrollTopToRestore !== null) {
            this._optionsContainer.scrollTop = guardedScrollTopToRestore;
        }
        this._syncEmptyStateContext(renderedEmptyStateContext);
        this._syncRenderedOptionAccessibility();
        this._syncLegacyActiveAria();
        this._syncGuardedOptionResizeTargets();
        this._finalizePerfMarks();
        this._resolveRenderCycle(renderCycleId, true);
    }
    _waitForRenderCycle(renderCycleId) {
        return this._renderScheduler.waitFor(renderCycleId);
    }
    _resolveRenderCycle(renderCycleId, completed) {
        this._renderScheduler.complete(renderCycleId, completed);
    }
    _resolvePendingRenderCycles(completed, beforeCycleId = Number.POSITIVE_INFINITY) {
        this._renderScheduler.resolvePending(completed, beforeCycleId);
    }
    _unobserveGuardedOptionResizeTargets() {
        this._guarded.unobserveOptionResizeTargets();
    }
    _renderSingleOption(item, index, getValue, getLabel, targetContainer = this._optionsContainer) {
        this._optionRealizer.renderSingle({ item, index, getValue, getLabel }, targetContainer);
    }
    /** Keep custom option active classes aligned with the engine, including previous class maps. */
    _syncCustomOptionActiveClasses(option, active) {
        this._customOptions.syncActiveClasses(option, active);
    }
    _normalizeCustomOptionElement(element, meta) {
        return this._customOptions.normalizeElement(element, meta);
    }
    _addLoadMoreTrigger() {
        const container = document.createElement('div');
        container.className = 'load-more-container';
        container.setAttribute('part', 'load-more-container');
        if (this._dataRequestCoordinator) {
            const shouldObserve = this._config.infiniteScroll.enabled
                && Boolean(this._intersectionObserver)
                && this._acknowledgedReady;
            let sentinel;
            if (shouldObserve) {
                sentinel = this._acknowledgedSentinel ?? document.createElement('div');
                sentinel.className = 'infinite-scroll-sentinel';
                sentinel.style.height = '10px';
                sentinel.style.width = '100%';
                sentinel.style.opacity = '0';
                sentinel.setAttribute('aria-hidden', 'true');
                this._acknowledgedSentinel = sentinel;
                this._loadMoreTrigger = sentinel;
                container.appendChild(sentinel);
            }
            // Keep an explicit keyboard-accessible path even when automatic
            // observation is enabled, and use it as the fallback if IO is absent.
            if (this._config.loadMore.enabled || this._config.infiniteScroll.enabled) {
                const button = document.createElement('button');
                button.className = 'load-more-button';
                button.setAttribute('part', 'load-more-button');
                button.textContent = this._config.loadMore.label ?? `Load ${this._config.loadMore.itemsPerLoad} more`;
                button.addEventListener('click', () => this._loadMoreItems('manual'));
                container.appendChild(button);
                if (!sentinel)
                    this._loadMoreTrigger = button;
            }
            this._optionsContainer.appendChild(container);
            if (sentinel && this._intersectionObserver) {
                try {
                    this._intersectionObserver.observe(sentinel);
                }
                catch (_error) {
                    this._intersectionObserver.disconnect();
                    this._intersectionObserver = undefined;
                    sentinel.remove();
                    this._loadMoreTrigger = container.querySelector('.load-more-button') ?? undefined;
                }
            }
            return;
        }
        if (this._config.infiniteScroll.enabled) {
            // Infinite Scroll: Render an invisible sentinel
            // It must have some height to be intersected
            const sentinel = document.createElement('div');
            sentinel.className = 'infinite-scroll-sentinel';
            sentinel.style.height = '10px';
            sentinel.style.width = '100%';
            sentinel.style.opacity = '0'; // Invisible
            sentinel.setAttribute('aria-hidden', 'true');
            this._loadMoreTrigger = sentinel;
            container.appendChild(sentinel);
        }
        else {
            // Manual Load More: Render a button
            const button = document.createElement('button');
            button.className = 'load-more-button';
            button.setAttribute('part', 'load-more-button');
            button.textContent = this._config.loadMore.label ?? `Load ${this._config.loadMore.itemsPerLoad} more`;
            button.addEventListener('click', () => this._loadMoreItems());
            this._loadMoreTrigger = button;
            container.appendChild(button);
        }
        this._optionsContainer.appendChild(container);
        // Setup intersection observer for auto-load
        if (this._intersectionObserver && this._loadMoreTrigger) {
            this._intersectionObserver.observe(this._loadMoreTrigger);
        }
    }
    _shouldRenderLoadMoreTrigger() {
        if (!this._config.loadMore.enabled && !this._config.infiniteScroll.enabled)
            return false;
        if (this._dataLoadingConfig.protocol === 'acknowledged'
            && (!this._dataRequestCoordinator || !this._acknowledgedReady))
            return false;
        if (!this._dataRequestCoordinator)
            return this._state.loadedItems.length > 0;
        const snapshot = this._dataRequestCoordinator.getSnapshot();
        if (snapshot.status === 'resource-limited')
            return false;
        return snapshot.hasMore
            || snapshot.error !== null
            || snapshot.status === 'empty'
            || snapshot.status === 'failed'
            || snapshot.status === 'cancelled';
    }
}
/** live set of all connected instances; used to auto-close siblings */
EnhancedSelect._instances = new Set();
// W1-R2: scope class + cache limit + shared text cache are defined by the
// mirroring subsystem module. They remain reachable here for the established
// internal observability contract (perf/lifecycle probes) and for
// _createOptionsContainer's scope-class application.
EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS = MIRRORED_STYLES_SCOPE_CLASS;
EnhancedSelect._MIRRORED_STYLESHEET_CACHE_LIMIT = MIRRORED_STYLESHEET_CACHE_LIMIT;
EnhancedSelect._mirroredStylesheetTextCache = new Map();
// Register custom element
if (!customElements.get('enhanced-select')) {
    customElements.define('enhanced-select', EnhancedSelect);
}

/**
 * Web Worker protocol types for off-main-thread processing.
 * Supports heavy transforms, fuzzy search, and data processing.
 */
/**
 * Worker manager for handling off-main-thread processing.
 * Automatically falls back if workers not available or blocked by COOP/COEP.
 */
class WorkerManager {
    constructor() {
        this.worker = null;
        this.pending = new Map();
        this.supportsWorkers = false;
        this.supportsSharedArrayBuffer = false;
        this.nextId = 0;
        /**
         * Operation handlers for fallback execution
         */
        this._fallbackOperations = {
            'transform': (payload) => {
                const { items, transformer } = payload;
                const fn = new Function('item', 'index', `return (${transformer})(item, index)`);
                return items.map((item, i) => fn(item, i));
            },
            'search': (payload) => {
                const { items, query, fuzzy } = payload;
                const lowerQuery = query.toLowerCase();
                const results = [];
                // Use for-loop instead of forEach for better performance (no closure allocation)
                for (let index = 0; index < items.length; index++) {
                    const item = items[index];
                    // PERF: Check for label/value properties first before converting entire object
                    const itemAny = item;
                    const itemText = itemAny?.label ?? itemAny?.value ?? item;
                    const itemStr = String(itemText).toLowerCase();
                    if (fuzzy) {
                        // Simple fuzzy match - check if all query chars appear in order
                        let queryIndex = 0;
                        for (let i = 0; i < itemStr.length && queryIndex < lowerQuery.length; i++) {
                            if (itemStr[i] === lowerQuery[queryIndex]) {
                                queryIndex++;
                            }
                        }
                        if (queryIndex === lowerQuery.length) {
                            results.push({ item, index });
                        }
                    }
                    else {
                        // Exact substring match
                        if (itemStr.includes(lowerQuery)) {
                            results.push({ item, index });
                        }
                    }
                }
                return results;
            },
            'filter': (payload) => {
                const { items, predicate } = payload;
                const fn = new Function('item', 'index', `return (${predicate})(item, index)`);
                return items.filter((item, i) => fn(item, i));
            },
            'sort': (payload) => {
                const { items, comparator } = payload;
                const fn = new Function('a', 'b', `return (${comparator})(a, b)`);
                return [...items].sort(fn);
            },
        };
        this.detectFeatures();
        this.initWorker();
    }
    /**
     * Detect browser capabilities
     */
    detectFeatures() {
        this.supportsWorkers = typeof Worker !== 'undefined';
        this.supportsSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
    }
    /**
     * Initialize worker (inline blob URL for simplicity)
     */
    initWorker() {
        if (!this.supportsWorkers)
            return;
        try {
            const workerCode = this.generateWorkerCode();
            const blob = new Blob([workerCode], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            this.worker = new Worker(url);
            this.worker.onmessage = this.handleMessage.bind(this);
            this.worker.onerror = this.handleError.bind(this);
            // Cleanup blob URL after worker loads
            URL.revokeObjectURL(url);
        }
        catch (err) {
            console.warn('Worker initialization failed, falling back to main thread', err);
            this.worker = null;
        }
    }
    /**
     * Generate worker code as string
     */
    generateWorkerCode() {
        return `
      // Worker code
      self.onmessage = function(e) {
        const start = performance.now();
        const { id, type, payload } = e.data;
        
        // Lookup object for O(1) operation dispatch
        const operations = {
          'transform': handleTransform,
          'search': handleSearch,
          'filter': handleFilter,
          'sort': handleSort,
        };
        
        try {
          const handler = operations[type];
          if (!handler) {
            throw new Error('Unknown operation: ' + type);
          }
          
          const result = handler(payload);
          const duration = performance.now() - start;
          
          self.postMessage({
            id,
            success: true,
            data: result,
            duration,
          });
        } catch (error) {
          self.postMessage({
            id,
            success: false,
            error: error.message,
          });
        }
      };
      
      function handleTransform({ items, transformer }) {
        const fn = new Function('item', 'index', 'return (' + transformer + ')(item, index)');
        return items.map((item, i) => fn(item, i));
      }
      
      function handleSearch({ items, query, fuzzy, maxResults }) {
        const lowerQuery = query.toLowerCase();
        const results = [];
        
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const text = String(item).toLowerCase();
          
          if (fuzzy) {
            if (fuzzyMatch(text, lowerQuery)) {
              results.push({ item, index: i, score: fuzzyScore(text, lowerQuery) });
            }
          } else {
            if (text.includes(lowerQuery)) {
              results.push({ item, index: i });
            }
          }
          
          if (maxResults && results.length >= maxResults) break;
        }
        
        if (fuzzy) {
          results.sort((a, b) => b.score - a.score);
        }
        
        return results;
      }
      
      function handleFilter({ items, predicate }) {
        const fn = new Function('item', 'index', 'return (' + predicate + ')(item, index)');
        return items.filter((item, i) => fn(item, i));
      }
      
      function handleSort({ items, comparator }) {
        const fn = new Function('a', 'b', 'return (' + comparator + ')(a, b)');
        return [...items].sort(fn);
      }
      
      // Simple fuzzy matching (Levenshtein-inspired)
      function fuzzyMatch(text, query) {
        let qi = 0;
        for (let ti = 0; ti < text.length && qi < query.length; ti++) {
          if (text[ti] === query[qi]) qi++;
        }
        return qi === query.length;
      }
      
      function fuzzyScore(text, query) {
        let score = 0;
        let qi = 0;
        for (let ti = 0; ti < text.length && qi < query.length; ti++) {
          if (text[ti] === query[qi]) {
            score += 100 - ti; // Earlier matches score higher
            qi++;
          }
        }
        return score;
      }
    `;
    }
    /**
     * Handle worker message
     */
    handleMessage(e) {
        const { id, success, data, error } = e.data;
        const pending = this.pending.get(id);
        if (!pending)
            return;
        clearTimeout(pending.timeout);
        this.pending.delete(id);
        if (success) {
            pending.resolve(data);
        }
        else {
            pending.reject(new Error(error || 'Worker error'));
        }
    }
    /**
     * Handle worker error
     */
    handleError(err) {
        console.error('Worker error:', err);
        // Reject all pending requests
        for (const [id, pending] of this.pending) {
            clearTimeout(pending.timeout);
            pending.reject(new Error('Worker crashed'));
        }
        this.pending.clear();
    }
    /**
     * Execute operation (worker or fallback)
     */
    async execute(type, payload, timeout = 5000) {
        // Fallback to main thread if no worker
        if (!this.worker) {
            return this.executeFallback(type, payload);
        }
        const id = `req_${this.nextId++}`;
        return new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error('Worker timeout'));
            }, timeout);
            this.pending.set(id, { resolve, reject, timeout: timeoutId });
            this.worker.postMessage({ id, type, payload });
        });
    }
    /**
     * Fallback to main thread execution
     */
    async executeFallback(type, payload) {
        const handler = this._fallbackOperations[type];
        if (!handler) {
            throw new Error(`Unknown operation: ${type}`);
        }
        return handler(payload);
    }
    /**
     * Transform items with custom function
     */
    async transform(items, transformer) {
        return this.execute('transform', {
            items,
            transformer: transformer.toString(),
        });
    }
    /**
     * Search items with optional fuzzy matching
     */
    async search(items, query, fuzzy = false) {
        return this.execute('search', { items, query, fuzzy });
    }
    /**
     * Filter items with predicate
     */
    async filter(items, predicate) {
        return this.execute('filter', {
            items,
            predicate: predicate.toString(),
        });
    }
    /**
     * Sort items with comparator
     */
    async sort(items, comparator) {
        return this.execute('sort', {
            items,
            comparator: comparator.toString(),
        });
    }
    /**
     * Check if workers are supported
     */
    get hasWorkerSupport() {
        return this.supportsWorkers && this.worker !== null;
    }
    /**
     * Check if SharedArrayBuffer is supported
     */
    get hasSharedArrayBuffer() {
        return this.supportsSharedArrayBuffer;
    }
    /**
     * Terminate worker
     */
    destroy() {
        if (this.worker) {
            // Reject all pending
            for (const [id, pending] of this.pending) {
                clearTimeout(pending.timeout);
                pending.reject(new Error('Worker terminated'));
            }
            this.pending.clear();
            this.worker.terminate();
            this.worker = null;
        }
    }
}
/**
 * Singleton instance
 */
let workerManager = null;
function getWorkerManager() {
    if (!workerManager) {
        workerManager = new WorkerManager();
    }
    return workerManager;
}

/**
 * Performance telemetry module for tracking frame timing and performance metrics.
 * Uses PerformanceObserver for precise measurements.
 *
 * Tracks:
 * - Frame time (should be < 16.67ms for 60fps)
 * - Main thread work per frame (target < 8ms, ideal 4-6ms)
 * - Long tasks (> 50ms blocks)
 * - Memory usage (if available)
 */
class PerformanceTelemetry {
    constructor() {
        this.frameTimes = [];
        this.longTasks = 0;
        this.lastFrameTime = 0;
        this.rafId = 0;
        this.measuring = false;
        this.observer = null;
        this.workTotal = 0;
        this.workCount = 0;
        /**
         * Measure frame timing via requestAnimationFrame
         */
        this.measureFrame = () => {
            if (!this.measuring)
                return;
            const now = performance.now();
            const frameTime = now - this.lastFrameTime;
            this.frameTimes.push(frameTime);
            // Keep last 60 frames (1 second at 60fps)
            if (this.frameTimes.length > 60) {
                this.frameTimes.shift();
            }
            this.lastFrameTime = now;
            this.rafId = requestAnimationFrame(this.measureFrame);
        };
    }
    /**
     * Setup PerformanceObserver for long tasks
     */
    setupObserver() {
        if (typeof PerformanceObserver === 'undefined')
            return;
        try {
            this.observer = new PerformanceObserver((list) => {
                if (!this.measuring)
                    return;
                for (const entry of list.getEntries()) {
                    if (entry.entryType === 'longtask' && entry.duration > 50) {
                        this.longTasks++;
                    }
                    if (entry.entryType === 'measure') {
                        this.workTotal += entry.duration;
                        this.workCount += 1;
                    }
                }
            });
            // Observe long tasks if supported
            try {
                this.observer.observe({ entryTypes: ['longtask', 'measure'] });
            }
            catch {
                // Fallback to just measure if longtask not supported
                this.observer.observe({ entryTypes: ['measure'] });
            }
        }
        catch (err) {
            console.warn('PerformanceObserver not available', err);
        }
    }
    /**
     * Start measuring frame performance
     */
    start() {
        if (this.measuring)
            return;
        this.measuring = true;
        this.frameTimes = [];
        this.workTotal = 0;
        this.workCount = 0;
        this.longTasks = 0;
        this.lastFrameTime = performance.now();
        this.setupObserver();
        this.measureFrame();
    }
    /**
     * Stop measuring
     */
    stop() {
        this.measuring = false;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = 0;
        }
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
    }
    /**
     * Mark start of work for custom measurement
     */
    markStart(label) {
        performance.mark(`${label}-start`);
    }
    /**
     * Mark end of work and measure duration
     */
    markEnd(label) {
        const startMark = `${label}-start`;
        const endMark = `${label}-end`;
        performance.mark(endMark);
        const measure = performance.measure(label, startMark, endMark);
        const duration = measure ? measure.duration : 0;
        performance.clearMarks(startMark);
        performance.clearMarks(endMark);
        performance.clearMeasures(label);
        return duration;
    }
    /**
     * Get current metrics snapshot
     */
    getMetrics() {
        const avgFrameTime = this.frameTimes.length > 0
            ? this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length
            : 0;
        const fps = avgFrameTime > 0 ? 1000 / avgFrameTime : 0;
        const longFrames = this.frameTimes.filter(t => t > 16.67).length;
        const droppedFrames = this.frameTimes.filter(t => t > 33.33).length; // > 2 frames
        const avgMainThreadWork = this.workCount > 0
            ? this.workTotal / this.workCount
            : 0;
        const metrics = {
            frames: {
                frameTime: avgFrameTime,
                fps,
                longTasks: longFrames,
                droppedFrames,
            },
            mainThreadWork: avgMainThreadWork,
            longTaskCount: this.longTasks,
        };
        // Add memory info if available
        if ('memory' in performance && performance.memory) {
            const mem = performance.memory;
            metrics.memory = {
                usedJSHeapSize: mem.usedJSHeapSize,
                totalJSHeapSize: mem.totalJSHeapSize,
                jsHeapSizeLimit: mem.jsHeapSizeLimit,
            };
        }
        return metrics;
    }
    /**
     * Check if performance is acceptable
     */
    isPerformanceGood() {
        const metrics = this.getMetrics();
        // Target: 60fps (16.67ms), < 8ms main thread work, minimal long tasks
        return (metrics.frames.fps >= 55 && // Allow some variance
            metrics.mainThreadWork < 8 &&
            metrics.frames.longTasks < 3 // Max 5% long frames
        );
    }
    /**
     * Get detailed report as string
     */
    getReport() {
        const metrics = this.getMetrics();
        let report = '=== Performance Report ===\n';
        report += `FPS: ${metrics.frames.fps.toFixed(2)}\n`;
        report += `Avg Frame Time: ${metrics.frames.frameTime.toFixed(2)}ms\n`;
        report += `Long Frames (>16.67ms): ${metrics.frames.longTasks}\n`;
        report += `Dropped Frames (>33ms): ${metrics.frames.droppedFrames}\n`;
        report += `Avg Main Thread Work: ${metrics.mainThreadWork.toFixed(2)}ms\n`;
        report += `Long Tasks (>50ms): ${metrics.longTaskCount}\n`;
        if (metrics.memory) {
            const usedMB = (metrics.memory.usedJSHeapSize / 1024 / 1024).toFixed(2);
            const limitMB = (metrics.memory.jsHeapSizeLimit / 1024 / 1024).toFixed(2);
            report += `Memory: ${usedMB}MB / ${limitMB}MB\n`;
        }
        report += `Status: ${this.isPerformanceGood() ? '✓ GOOD' : '✗ POOR'}\n`;
        return report;
    }
    /**
     * Reset all metrics
     */
    reset() {
        this.frameTimes = [];
        this.workTotal = 0;
        this.workCount = 0;
        this.longTasks = 0;
    }
    /**
     * Cleanup
     */
    destroy() {
        this.stop();
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
    }
}
/**
 * Singleton instance
 */
let telemetry = null;
function getTelemetry() {
    if (!telemetry) {
        telemetry = new PerformanceTelemetry();
    }
    return telemetry;
}
/**
 * Helper to measure async function execution
 */
async function measureAsync(label, fn) {
    const start = performance.now();
    const result = await fn();
    const duration = performance.now() - start;
    return { result, duration };
}
/**
 * Helper to measure sync function execution
 */
function measureSync(label, fn) {
    const start = performance.now();
    const result = fn();
    const duration = performance.now() - start;
    return { result, duration };
}

/**
 * Security utilities for CSP-compliant environments.
 * All utilities are opt-in and do not run by default.
 */
/**
 * No-op sanitizer - DOES NOT sanitize HTML.
 * Used by default to avoid forcing a dependency on sanitizer libraries.
 * Developers using untrusted data MUST provide a real sanitizer.
 */
class NoOpSanitizer {
    sanitize(html) {
        return html;
    }
}
/**
 * Registry for custom sanitizer implementation.
 * Defaults to no-op - developers must explicitly set a sanitizer.
 */
let globalSanitizer = new NoOpSanitizer();
/**
 * Set a custom HTML sanitizer (e.g., DOMPurify).
 *
 * @example
 * import DOMPurify from 'dompurify';
 * setHTMLSanitizer({
 *   sanitize: (html) => DOMPurify.sanitize(html)
 * });
 */
function setHTMLSanitizer(sanitizer) {
    globalSanitizer = sanitizer;
}
/**
 * Get the current HTML sanitizer.
 */
function getHTMLSanitizer() {
    return globalSanitizer;
}
/**
 * Sanitize HTML using the registered sanitizer.
 * WARNING: Default is no-op! Set a real sanitizer for untrusted content.
 *
 * @param html - HTML string to sanitize
 * @returns Sanitized HTML string
 */
function sanitizeHTML(html) {
    return globalSanitizer.sanitize(html);
}
/**
 * Create a text node (CSP-safe alternative to innerHTML for text content).
 *
 * @param text - Text content
 * @returns Text node
 */
function createTextNode(text) {
    return document.createTextNode(text);
}
/**
 * Set text content safely (CSP-compliant).
 *
 * @param element - Target element
 * @param text - Text content
 */
function setTextContent(element, text) {
    element.textContent = text;
}
/**
 * Create an element with attributes (CSP-safe).
 * No inline styles or event handlers.
 *
 * @param tagName - HTML tag name
 * @param attributes - Element attributes (excluding style and on* handlers)
 * @param textContent - Optional text content
 * @returns Created element
 */
function createElement(tagName, attributes, textContent) {
    const el = document.createElement(tagName);
    if (attributes) {
        for (const [key, value] of Object.entries(attributes)) {
            // Block dangerous attributes
            if (key.startsWith('on') || key === 'style') {
                console.warn(`[NativeSelect Security] Blocked attribute: ${key}`);
                continue;
            }
            el.setAttribute(key, value);
        }
    }
    if (textContent !== undefined) {
        el.textContent = textContent;
    }
    return el;
}
/**
 * Set CSS custom properties (CSP-safe way to style elements).
 *
 * @param element - Target element
 * @param properties - CSS custom properties (e.g., { '--color': 'red' })
 */
function setCSSProperties(element, properties) {
    for (const [key, value] of Object.entries(properties)) {
        if (!key.startsWith('--')) {
            console.warn(`[NativeSelect Security] CSS property must start with --: ${key}`);
            continue;
        }
        element.style.setProperty(key, value);
    }
}
/**
 * Feature detection utilities for CSP-restricted environments.
 */
const CSPFeatures = {
    /**
     * Check if inline scripts are allowed (CSP: script-src 'unsafe-inline').
     */
    hasInlineScripts() {
        try {
            // Try to create a function (blocked by CSP: script-src without 'unsafe-eval')
            new Function('return true');
            return true;
        }
        catch {
            return false;
        }
    },
    /**
     * Check if eval is allowed (CSP: script-src 'unsafe-eval').
     */
    hasEval() {
        try {
            eval('true');
            return true;
        }
        catch {
            return false;
        }
    },
    /**
     * Check if SharedArrayBuffer is available.
     * Required for some Worker features, blocked without COOP/COEP headers.
     */
    hasSharedArrayBuffer() {
        return typeof SharedArrayBuffer !== 'undefined';
    },
    /**
     * Check if Web Workers are available and functional.
     */
    hasWorkers() {
        try {
            return typeof Worker !== 'undefined';
        }
        catch {
            return false;
        }
    },
    /**
     * Check if we're in a sandboxed iframe.
     */
    isSandboxed() {
        try {
            // Sandboxed iframes may not have access to parent
            return window !== window.parent && !window.parent;
        }
        catch {
            return true;
        }
    },
    /**
     * Check CSP policy via meta tag or SecurityPolicyViolationEvent.
     */
    getCSPDirectives() {
        const metaTags = document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
        const directives = [];
        metaTags.forEach((meta) => {
            const content = meta.getAttribute('content');
            if (content) {
                directives.push(content);
            }
        });
        return directives;
    }
};
/**
 * Detect environment capabilities once at initialization.
 */
function detectEnvironment() {
    return {
        canUseWorkers: CSPFeatures.hasWorkers(),
        canUseSharedArrayBuffer: CSPFeatures.hasSharedArrayBuffer(),
        canUseInlineScripts: CSPFeatures.hasInlineScripts(),
        canUseEval: CSPFeatures.hasEval(),
        isSandboxed: CSPFeatures.isSandboxed(),
        cspDirectives: CSPFeatures.getCSPDirectives()
    };
}
/**
 * Validation for untrusted HTML in templates.
 * Logs warning if no sanitizer is configured.
 */
function validateTemplate(html, source) {
    if (globalSanitizer instanceof NoOpSanitizer) {
        console.warn(`[NativeSelect Security] Template from "${source}" contains HTML but no sanitizer is configured. ` +
            `This may be unsafe if the content is untrusted. ` +
            `Call setHTMLSanitizer() with a sanitizer like DOMPurify.`);
    }
    return sanitizeHTML(html);
}
/**
 * Check if a string looks like it might contain executable code.
 */
function containsSuspiciousPatterns(str) {
    const patterns = [
        /<script/i,
        /javascript:/i,
        /on\w+\s*=/i, // event handlers like onclick=
        /eval\s*\(/i,
        /Function\s*\(/i,
        /setTimeout\s*\(/i,
        /setInterval\s*\(/i
    ];
    return patterns.some(pattern => pattern.test(str));
}
/**
 * Escape HTML entities for text content.
 */
function escapeHTML(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
/**
 * Escape attribute values.
 */
function escapeAttribute(attr) {
    return attr
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * CSP-compliant styling utilities.
 * No inline styles or runtime style tag injection.
 * Uses CSS custom properties and class names only.
 */
/**
 * Detect development mode without assuming a Node `process` global.
 * Reads `NODE_ENV` through the browser-safe `globalThis.process?.env` idiom
 * used across the core package, so browser consumers that do not define a
 * `process` global never throw a `ReferenceError`/`TypeError`.
 */
function isDevelopmentRuntime() {
    const env = globalThis.process?.env?.NODE_ENV;
    return env !== 'production';
}
/**
 * Apply CSS classes to an element (CSP-safe).
 */
function applyClasses(element, classes) {
    element.className = classes.filter(Boolean).join(' ');
}
/**
 * Toggle a CSS class (CSP-safe).
 */
function toggleClass(element, className, force) {
    element.classList.toggle(className, force);
}
/**
 * Set CSS custom properties (CSP-safe dynamic styling).
 * All properties must start with -- (CSS variables).
 *
 * @example
 * setCustomProperties(element, {
 *   '--item-height': '48px',
 *   '--selected-bg': '#0066cc'
 * });
 */
function setCustomProperties(element, properties) {
    for (const [key, value] of Object.entries(properties)) {
        if (!key.startsWith('--')) {
            if (isDevelopmentRuntime()) {
                console.warn(`[NativeSelect CSP] Custom property must start with --: "${key}". Skipping.`);
            }
            continue;
        }
        element.style.setProperty(key, value);
    }
}
/**
 * Get a CSS custom property value.
 */
function getCustomProperty(element, propertyName) {
    return getComputedStyle(element).getPropertyValue(propertyName).trim();
}
/**
 * Remove a CSS custom property.
 */
function removeCustomProperty(element, propertyName) {
    element.style.removeProperty(propertyName);
}
/**
 * Predefined theme as CSS custom properties.
 * Can be overridden by consumers via CSS.
 */
const defaultTheme = {
    '--ns-item-height': '40px',
    '--ns-item-padding': '8px 12px',
    '--ns-item-bg': 'transparent',
    '--ns-item-hover-bg': 'rgba(0, 0, 0, 0.05)',
    '--ns-item-selected-bg': 'rgba(0, 102, 204, 0.1)',
    '--ns-item-active-bg': 'rgba(0, 102, 204, 0.2)',
    '--ns-item-color': 'inherit',
    '--ns-item-selected-color': '#0066cc',
    '--ns-border-color': '#ccc',
    '--ns-border-radius': '4px',
    '--ns-focus-outline': '2px solid #0066cc',
    '--ns-font-size': '14px',
    '--ns-font-family': 'system-ui, -apple-system, sans-serif'
};
/**
 * Apply the default theme to an element.
 */
function applyDefaultTheme(element) {
    setCustomProperties(element, defaultTheme);
}
/**
 * Static CSS for shadow DOM (no runtime injection).
 * This CSS is CSP-safe because it's defined at build time as a string constant,
 * not generated at runtime.
 */
const shadowDOMStyles = `
:host {
  display: block;
  box-sizing: border-box;
  font-family: var(--ns-font-family, system-ui, -apple-system, sans-serif);
  font-size: var(--ns-font-size, 14px);
}

* {
  box-sizing: border-box;
}

.ns-list {
  position: relative;
  overflow: auto;
  max-height: var(--ns-max-height, 300px);
  border: 1px solid var(--ns-border-color, #ccc);
  border-radius: var(--ns-border-radius, 4px);
  background: var(--ns-bg, white);
  outline: none;
}

.ns-list:focus {
  outline: var(--ns-focus-outline, 2px solid #0066cc);
  outline-offset: -2px;
}

.ns-item {
  padding: var(--ns-item-padding, 8px 12px);
  min-height: var(--ns-item-height, 40px);
  color: var(--ns-item-color, inherit);
  background: var(--ns-item-bg, transparent);
  cursor: pointer;
  user-select: none;
  display: flex;
  align-items: center;
  transition: background-color 0.15s ease;
}

.ns-item:hover {
  background: var(--ns-item-hover-bg, rgba(0, 0, 0, 0.05));
}

.ns-item[aria-selected="true"] {
  background: var(--ns-item-selected-bg, rgba(0, 102, 204, 0.1));
  color: var(--ns-item-selected-color, #0066cc);
}

.ns-item[data-active="true"]:not([aria-selected="true"]) {
  background: var(--ns-item-active-bg, rgba(0, 102, 204, 0.2));
}

.ns-item[aria-selected="true"][data-active="true"] {
  background: var(--ns-item-selected-active-bg, var(--ns-item-selected-bg, rgba(0, 102, 204, 0.1)));
  color: var(--ns-item-selected-active-color, var(--ns-item-selected-color, #0066cc));
  outline: var(--ns-item-selected-active-outline, 2px solid #0066cc);
  outline-offset: -2px;
}

.ns-item[aria-disabled="true"] {
  opacity: 0.5;
  cursor: not-allowed;
}

.ns-viewport {
  position: relative;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
}

.ns-spacer {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  pointer-events: none;
}

/* Screen reader only */
.ns-sr-only {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

/* Portal mode (teleported outside shadow DOM) */
.ns-portal {
  position: fixed;
  z-index: var(--ns-portal-z-index, 9999);
}

/* CSP warning banner (only shown in development) */
.ns-csp-warning {
  padding: 8px;
  background: #fff3cd;
  border: 1px solid #ffc107;
  border-radius: 4px;
  color: #856404;
  font-size: 12px;
  margin-bottom: 8px;
}
`;
/**
 * Inject static styles into shadow root (CSP-safe).
 * Only called once during component initialization.
 */
function injectShadowStyles(shadowRoot) {
    const style = document.createElement('style');
    style.textContent = shadowDOMStyles;
    shadowRoot.appendChild(style);
}
/**
 * Check if element has overflow:hidden ancestors (portal fallback detection).
 */
function hasOverflowHiddenAncestor(element) {
    let current = element.parentElement;
    while (current && current !== document.body) {
        const overflow = getComputedStyle(current).overflow;
        if (overflow === 'hidden' || overflow === 'clip') {
            return true;
        }
        current = current.parentElement;
    }
    return false;
}
/**
 * Runtime warning for CSP violations (development only).
 */
function warnCSPViolation(feature, fallback) {
    if (isDevelopmentRuntime()) {
        console.warn(`[NativeSelect CSP] Feature "${feature}" blocked by Content Security Policy. ` +
            `Falling back to "${fallback}".`);
    }
}

export { CSPFeatures, CustomOptionPool, DOMPool, DefaultSelectEffectRunner, EnhancedSelect, FenwickTree, NativeSelectElement, OptionRenderer, PerformanceTelemetry, SelectEngineBridge, SelectOption, Virtualizer, WorkerManager, applyClasses, applyDefaultTheme, applySelectionRequest, arrayIncludesValue, arraysEqualByValue, configureSelect, containsSuspiciousPatterns, createDefaultItemAdapter, createElement, createInitialSelectState, createItemRegistry, createRendererHelpers, createTextNode, defaultTheme, detectEnvironment, escapeAttribute, escapeHTML, getActiveKey, getCustomProperty, getDefaultDuplicateKeyPolicy, getHTMLSanitizer, getSelectedKeys, getTelemetry, getWorkerManager, hasOverflowHiddenAncestor, hasSelection, injectShadowStyles, isDisabled, isFocused, isOpen, isRegisteredKey, isSelected, measureAsync, measureSync, removeCustomProperty, renderTemplate, resetSelectConfig, sanitizeHTML, selectConfig, setCSSProperties, setCustomProperties, setHTMLSanitizer, setTextContent, shadowDOMStyles, toggleClass, transition, validateDataLoadingConfig, validateScrollToSelectedConfig, validateSelectedOptionsConfig, validateSelectedOptionsConfigUpdate, validateTemplate, valuesEqual, warnCSPViolation };
//# sourceMappingURL=index.js.map
