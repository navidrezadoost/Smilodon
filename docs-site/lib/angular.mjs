import * as i0 from '@angular/core';
import { EventEmitter, inject, ElementRef, forwardRef, ViewChild, Output, Input, CUSTOM_ELEMENTS_SCHEMA, ChangeDetectionStrategy, Component } from '@angular/core';
import { NG_VALUE_ACCESSOR } from '@angular/forms';

/**
 * Adapter-owned types and metadata for @smilodon/angular (S1 scaffold).
 *
 * This module is intentionally free of any `@angular/*` or `@smilodon/core`
 * runtime import. It contains only:
 *   - a framework-neutral item type the adapter will accept, and
 *   - a frozen descriptor identifying the adapter (used by S2+ and by tests to
 *     assert the package shape without importing Angular or core).
 *
 * Keeping this module dependency-free means the S1 runtime bundle has no
 * value import of `@smilodon/core` (see src/index.ts and the S1 gate).
 */
/**
 * Frozen adapter descriptor. Safe to import in any environment (no runtime
 * dependency on Angular or the core web components).
 */
const SMILODON_ANGULAR_ADAPTER = Object.freeze({
    packageName: '@smilodon/angular',
    integration: 'custom-element',
    framework: 'angular',
    coreLoading: 'browser-deferred',
    stage: 'S1-scaffold',
});

/**
 * Browser-deferred core loader for @smilodon/angular.
 *
 * The `@smilodon/core` package entry cannot be imported in a no-DOM process:
 * the components extend `HTMLElement` and self-register via an unguarded
 * `customElements.get(...)` at module top-level, which throws under SSR/Node
 * (recorded API-075 Partial). We therefore NEVER statically import core here.
 * Instead we `import()` it lazily, only in the browser, and await the custom
 * element definition before the host component touches the element.
 *
 * This module is the single place that is allowed to reference the core
 * runtime. Everything else must consume it through `ensureEnhancedSelectDefined`.
 */
/** Custom element tag this adapter drives. */
const ENHANCED_SELECT_TAG = 'enhanced-select';
let loadPromise = null;
/** True when a real browser DOM + Custom Elements registry is present. */
function isBrowserEnvironment() {
    return (typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof customElements !== 'undefined');
}
/**
 * Ensure `<enhanced-select>` is defined, loading `@smilodon/core` on demand in
 * the browser. Idempotent and cached: concurrent callers share one promise.
 *
 * Rejects (without defining anything) when called outside a browser, so callers
 * can stay safe on the server. If the element is already defined (for example
 * by another Smilodon adapter on the same page) we resolve immediately without
 * loading a second copy of core.
 */
function ensureEnhancedSelectDefined() {
    if (!isBrowserEnvironment()) {
        return Promise.reject(new Error('@smilodon/angular: enhanced-select can only be loaded in a browser environment'));
    }
    if (customElements.get(ENHANCED_SELECT_TAG)) {
        return Promise.resolve();
    }
    if (loadPromise) {
        return loadPromise;
    }
    // Dynamic import is intentionally browser-guarded above; bundlers keep this
    // as a runtime chunk so SSR bundles never evaluate the core entry.
    loadPromise = import('@smilodon/core')
        .then((module) => {
        const core = module;
        if (!customElements.get(ENHANCED_SELECT_TAG)) {
            customElements.define(ENHANCED_SELECT_TAG, core.EnhancedSelect);
        }
        return customElements.whenDefined(ENHANCED_SELECT_TAG);
    })
        .then(() => undefined)
        .catch((error) => {
        // Allow a later retry after a transient failure.
        loadPromise = null;
        throw error;
    });
    return loadPromise;
}

/**
 * @smilodon/angular — typed event bridge contract (S3).
 *
 * The `<enhanced-select>` custom element (driven by `@smilodon/core`) emits a
 * fixed set of bubbling, composed `CustomEvent`s — one per selection/interaction
 * behavior. This module is the SINGLE source of truth mapping those core event
 * names to the Angular `@Output()` payload types the `SmilodonSelectComponent`
 * exposes.
 *
 * Design principles (S3 directive):
 *  1. **No second state machine.** The bridge forwards the element's own
 *     `CustomEvent`s verbatim — the element detail (`event.detail`) IS the output
 *     payload. No reinterpretation, no re-derivation, no aliasing of names.
 *  2. **Type-only core coupling.** Every reference to `@smilodon/core` here is a
 *     `import type` / `export type`. Type imports are erased at build time, so
 *     this module adds NO runtime value edge to core and preserves the API-075
 *     SSR import-safety that S1/S2 established. The mapping table below is a
 *     plain `const` string array — it never touches core at runtime.
 *  3. **Exact names.** `SMILODON_SELECT_EVENT_NAMES` uses the element's wire
 *     names unchanged (`select`, `change`, `emptyStateChange`, …). The bridge
 *     does not rename events; the only deviation is at the component's
 *     TypeScript member level: the `error` output's property is `coreError`
 *     (because `@Input() error` owns the `error` identifier) but its binding
 *     name is the wire name `error`. See `select.component.ts` and the S3
 *     evidence for the documented justification.
 *
 * @packageDocumentation
 */
// ── Wire-event names (exact, unchanged from the element) ──────────────────────
/**
 * The element's emitted event names, in the order they are documented by core
 * (`SelectCapabilitiesReport.events.emitted`). These are the literal
 * `CustomEvent` `type`s the adapter listens for — NOT altered.
 *
 * `diagnostic` is included: it is emitted only when core tracking has
 * `emitDiagnostics` enabled, but it is a first-class member of
 * `SelectEventsDetailMap`, so the bridge forwards it like the rest.
 */
const SMILODON_SELECT_EVENT_NAMES = [
    'select',
    'change',
    'open',
    'close',
    'search',
    'loadMore',
    'remove',
    'clear',
    'pageLoaded',
    'error',
    'emptyStateChange',
    'diagnostic',
];

/**
 * @smilodon/angular — selection-change provenance (S4).
 *
 * ## The problem S4 must solve
 *
 * The `<enhanced-select>` element emits a `change` `CustomEvent` for EVERY
 * selection mutation, whether it came from the user (a pointer click on an
 * option, a keyboard selection, removing a chip, clicking the clear control) or
 * from code (applying an initial `value`, a parent writing the Angular form
 * model, or the adapter reconciling an input). The payload is
 * `{ selectedItems, selectedValues, selectedIndices }` — it does NOT carry the
 * reason.
 *
 * A `ControlValueAccessor` must call `onChange` ONLY for GENUINE user edits. If
 * the adapter forwarded every `change` to `onChange`, `writeValue()`/init would
 * echo straight back into the form model — a feedback loop, and a spurious
 * "value changed" on a pristine control. So the adapter needs a reliable way to
 * tell the two apart.
 *
 * ## Why core's internal reason is not reachable here
 *
 * Inside core every mutation flows through the engine as a `SelectionReason`
 * (`packages/core/src/engine/selection-policy.ts`): `pointer`, `keyboard`,
 * `programmatic`, `form-reset`, `external-value-sync`. That reason reaches only
 * core's private `_effectRunner` (`SELECTION_CHANGED` effect); it is NOT exposed
 * on the DOM, on a public callback, or on the `change` payload. An out-of-tree
 * adapter therefore cannot read it. (Exposing it is a core change and is
 * explicitly out of S4 scope per the directive.)
 *
 * ## The provenance model (established by the adapter)
 *
 * The adapter establishes provenance from the DOM, in two layers that combine
 * into a single origin per selection sync:
 *
 *  1. **User-gesture probes** (capture-phase `click`/`keydown` listeners on the
 *     element's shadow root) bump a monotonic user-gesture sequence
 *     (`currentUserSeq`) for every gesture that CAN mutate selection (an option
 *     click, a chip-remove click, a clear-control click, or a selection key while
 *     the listbox is open).
 *
 *  2. **A `change` sentinel** (a delegated, non-bubbling listener on the host)
 *     consumes a pending gesture when a `change` lands: it records that gesture
 *     as consumed (`lastUserSeq`).
 *
 * A `change` is a **user edit** iff a user gesture was observed AFTER the last
 * consumed one (`currentUserSeq > lastUserSeq`). Programmatic applications
 * (writeValue / init / reconcile) happen with NO pending gesture, so
 * `currentUserSeq === lastUserSeq` → `programmatic`. This model naturally handles
 * (a) a single gesture emitting several events (select-all: one keydown →
 * `select` + `change`), and (b) stale gestures that produced no selection change
 * (an arrow key that only moved the active option), because only the gesture
 * immediately preceding the change is consumed.
 *
 * The user-initiated **clear control** is a special case: core's
 * `_handleClearControlClick` calls `clear()` with reason `programmatic`, but the
 * action IS a user click. The clear-control click is a tracked gesture, so the
 * standard model already classifies it as a user edit — no special-casing needed.
 *
 * ## Pure, testable core
 *
 * This module contains NO Angular and NO core runtime import — only the
 * classification logic. It is unit-tested directly (`provenance.spec.ts`) and
 * consumed by `select.component.ts`.
 *
 * @packageDocumentation
 */
/**
 * Keys that perform a selection while the listbox is open. A `keydown` on one of
 * these, with the popup open, is a user gesture that can mutate the selection.
 * (Escape/Arrow keys only move or close and are excluded.)
 */
const SELECTION_KEYS = new Set([
    'Enter',
    ' ',
    'Spacebar', // legacy browsers
    'a', // Ctrl/Cmd+A select-all
]);
/**
 * Classify a `change` as a user edit or a programmatic mutation.
 *
 * Rules (in order):
 *   1. Inside a programmatic application → `programmatic` (hard veto).
 *   2. A user gesture occurred after the last consumed gesture
 *      (`userInputSeq > lastUserSeq`) → `user`.
 *   3. Otherwise → `programmatic` (safe default: suppression).
 *
 * The default is suppression because wrongly forwarding a programmatic change to
 * `onChange` corrupts the form model, whereas wrongly suppressing a user change
 * merely delays a write the user caused (recoverable).
 */
function classifyChange(provenance) {
    if (provenance.programmaticApplication) {
        return 'programmatic';
    }
    if (provenance.userInputSeq > provenance.lastUserSeq) {
        return 'user';
    }
    return 'programmatic';
}

/**
 * @smilodon/angular — Angular host component over `<enhanced-select>`.
 *
 * A thin Angular host over the `<enhanced-select>` custom element. It owns NO
 * rendering or selection logic: the element (driven by `@smilodon/core`) owns
 * all of that. This component:
 *   1. renders a single `<enhanced-select>` host in its template;
 *   2. after the view initialises (browser only), loads core on demand via a
 *      browser-guarded dynamic `import()` (never a static top-level import, so
 *      SSR bundles do not evaluate the core entry — API-075 safety);
 *   3. applies items / selected values / configuration by calling the element's
 *      imperative API (NOT attributes — only `aria-*` are observed by the
 *      element, so attribute binding would silently no-op);
 *   4. reconciles later @Input() changes once the element is ready;
 *   5. ignores any pending async init after destroy (safe async lifecycle);
 *   6. forwards the element's `CustomEvent`s to typed `@Output()`s via a single
 *      listener set installed before init and removed on destroy (S3 bridge);
 *   7. integrates with Angular forms as a `ControlValueAccessor` (S4): it
 *      adapts itself to `ngModel` / `formControl` / `formControlName`, calling
 *      `onChange` ONLY for genuine user edits (never for `writeValue`/init/
 *      reconciliation) and marking `onTouched` only at a user focus-loss
 *      boundary. See `provenance.ts` for why core's reason signal is not
 *      reachable by an adapter and how provenance is established instead.
 *
 * Out of scope (later slices): SSR rendering/hydration qualification (S5).
 */
/**
 * Find the first element nested inside `root` that has its own `shadowRoot`, so
 * provenance probes can follow the shadow-DOM chain under the select host. Core
 * renders into one open shadow root; this handles any future nesting too.
 */
function findShadowRootHost(root) {
    for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.shadowRoot) {
            return el;
        }
    }
    return null;
}
/**
 * Minimal browser-deferred Angular select host.
 *
 * @example
 * ```html
 * <smilodon-angular-select
 *   [items]="items"
 *   [value]="selectedValues"
 *   [multiple]="true"
 *   (change)="onChange($event)">
 * </smilodon-angular-select>
 * ```
 */
class SmilodonSelectComponent {
    /** Flat list of selectable items (ignored when `groupedItems` is set). */
    items = null;
    /** Grouped items; takes precedence over `items` when provided. */
    groupedItems = null;
    /**
     * Selected values. Applied via the async `setSelectedValues()`.
     *
     * Contract for controlled value:
     *  - an ARRAY (including `[]`) is an explicit selection request, so `[]`
     *    clears the selection;
     *  - `null` is an EXPLICIT empty selection (clears the selection) once the
     *    input has actually been bound at least once;
     *  - an `undefined` (or never-assigned) value means the adapter should NOT
     *    touch selection — this preserves the distinction between "no value
     *    supplied" and "explicitly clear".
     *
     * The default is `undefined` (not `null`) precisely so a consumer that never
     * binds `[value]` does not get a spurious clear.
     *
     * ## Relationship to Angular forms (S4)
     *
     * This `[value]` input and Angular forms are two ways to set the SAME thing.
     * They never both own selection:
     *  - When the component is used inside a form control (its `writeValue()` has
     *    been called — i.e. `ngModel`/`formControl`/`formControlName` is attached),
     *    the FORM MODEL is the single source of truth. `[value]` is then IGNORED for
     *    reconciliation so a stale `[value]` binding can never fight the form and
     *    create a write/feedback loop. The form model is applied unchanged through
     *    the exact same controlled-value path (`undefined`/`null`/`[]` semantics are
     *    preserved: `null` clears, an array sets).
     *  - Outside a form (no `writeValue()` ever received), `[value]` behaves exactly
     *    as documented above — unchanged from S2/S3.
     *
     * The forms value representation is therefore IDENTICAL to `[value]`: a single
     * select maps to a **scalar** (`string | number | null`), a multi select maps
     * to an **array** (`Array<string | number> | null`). See `README.md`.
     */
    value = undefined;
    /** Multi-select toggle. Maps to `selection.mode`. */
    multiple = false;
    /** Enable the search box. */
    searchable = false;
    /** Disable the whole control. Maps to `enabled: !disabled`. */
    disabled = false;
    /** Mark the field required (adds native `required` on the element input). */
    required = false;
    /** Error message. Non-empty sets the error; empty clears it. */
    error = null;
    /** Placeholder text. */
    placeholder = undefined;
    /**
     * Full instance configuration passthrough. Layered on top of the flags above
     * via a single `updateConfig()` call, mirroring the other adapters.
     */
    config = null;
    // ── S3: typed event bridge ──────────────────────────────────────────────────
    // Every output forwards the element's own `CustomEvent` verbatim: the emitted
    // value is `event.detail` (payload identity preserved) typed by the exact
    // core detail shape. Output names are IDENTICAL to the element wire names —
    // no aliasing — so a consumer's `(change)="…"` maps 1:1 to core's `change`.
    // The adapter does NOT re-emit or reinterpret; it only forwards. In particular
    // a `change` produced by a programmatic `setSelectedValues()` is forwarded
    // as-is and is NEVER written back into the `value` input here (no feedback
    // loop): controlled reconciliation stays parent-driven.
    /** Fired when an option is selected (core `select`). */
    select = new EventEmitter();
    /** Fired whenever the selection set changes (core `change`). */
    change = new EventEmitter();
    /** Fired when the listbox opens (core `open`). */
    open = new EventEmitter();
    /** Fired when the listbox closes (core `close`). */
    close = new EventEmitter();
    /** Fired on search query change (core `search`). */
    search = new EventEmitter();
    /** Fired when more data is requested (core `loadMore`). */
    loadMore = new EventEmitter();
    /** Fired when a selection badge is removed (core `remove`). */
    remove = new EventEmitter();
    /** Fired when the control is cleared (core `clear`). */
    clear = new EventEmitter();
    /** Fired when a page of items has loaded (core `pageLoaded`). */
    pageLoaded = new EventEmitter();
    /**
     * Fired on an internal error (core `error` event).
     *
     * ALIAS (documented, justified): the output **property** is named
     * `coreError`, but its **template binding / public output name** is the wire
     * name `error` (`@Output('error')`). The property cannot literally be named
     * `error` because the existing `@Input() error` (a validation message string)
     * owns that identifier — a class member cannot be both a string input and an
     * EventEmitter. The alias affects only the TypeScript member name; the emitted
     * event name (`error`) and the payload (`ErrorEventDetail`) are the element's
     * own, unchanged, so a consumer still writes `(error)="onError($event)"` and
     * receives the untouched core detail. This is the only aliased output; every
     * other output's property name equals its wire name.
     */
    coreError = new EventEmitter();
    /** Fired when the terminal empty-state transitions (core `emptyStateChange`). */
    emptyStateChange = new EventEmitter();
    /** Fired for tracking diagnostics when core tracking emits them (core `diagnostic`). */
    diagnostic = new EventEmitter();
    /**
     * The currently-registered `[eventName, handler]` pairs on the element, so
     * `ngOnDestroy()` can remove EXACTLY what `attachEventListeners()` added
     * (identical function references). This is the single-listener authority: the
     * element is (re)bound at most once per install, and every listener is removed
     * on teardown — no duplicate delivery, no leak.
     */
    eventBindings = [];
    hostRef;
    destroyed = false;
    /** Bumped on each init attempt; stale attempts compare against it to bail. */
    initGeneration = 0;
    /** True once core is loaded and the element is upgraded and configured. */
    ready = false;
    initPromise = null;
    /** Set when init fails, so we surface it without throwing into Angular. */
    initError = null;
    /**
     * Monotonic counter incremented on every selection application AND on destroy.
     * The element's `setSelectedValues()` is async (it may fetch selected items
     * server-side), so a slow earlier call could settle after a later one or after
     * teardown. Each request is tagged; only the LATEST tag on a still-live
     * component is authoritative for adapter error state — a stale rejection cannot
     * clobber the current value error, a stale success cannot resurrect an outdated
     * selection, and a post-destroy settle cannot mutate adapter state.
     */
    valueGeneration = 0;
    /** Set when the most recent selection application rejected. */
    valueError = null;
    // ── S4: ControlValueAccessor + selection provenance ─────────────────────────
    /**
     * The form model's change callback (supplied by Angular via `registerOnChange`).
     * Invoked ONLY for genuine user edits — never for `writeValue`/init/reconcile.
     */
    onChangeFn = () => { };
    /** The form model's touch callback (supplied via `registerOnTouched`). */
    onTouchedFn = () => { };
    /**
     * The last value delivered by Angular's form machinery (`writeValue`, or
     * mirrored on a user edit). This — not the `[value]` input — is the literal
     * form model value while the component is form-controlled. Kept so a
     * user-edit `onChange` reports the same representation the form supplied.
     */
    currentFormValue = null;
    /**
     * True once `writeValue()` has been called at least once — i.e. the component
     * is used inside a form control (`ngModel`/`formControl`/`formControlName`).
     * While form-controlled, the FORM MODEL owns selection and the `[value]` input
     * is ignored for reconciliation (single source of truth — see `value` docs).
     */
    isFormControlled = false;
    /**
     * A pending `writeValue()` received before the element was ready. Applied at
     * init through the same controlled-value path. `undefined` = none pending (it
     * is never a valid "apply" request because form-init with `undefined` is a
     * no-op that must not clear).
     */
    pendingFormValue = undefined;
    /**
     * Why a programmatic application is in progress (see `openProgrammaticChange`).
     * Gates whether it may be adjudicated synchronously (`null` = none).
     */
    programmaticReason = null;
    /**
     * S4-R (S4-F02): the number of programmatic `setSelectedValues()` applications
     * that are IN FLIGHT — incremented before the call, decremented when its
     * promise settles. For the SYNCHRONOUS path the `change` is emitted inside the
     * call (before the decrement), so it is naturally inside this window. For the
     * ASYNC (server-backed) path the call RETURNS before the fetch resolves, but
     * this counter stays > 0 until the fetch settles — so the programmatic
     * completion `change` still arrives while `pendingProgrammaticApplications > 0`.
     * Any `change` observed while this is > 0 is treated as PROGRAMMATIC (the
     * conservative rule: we never echo a programmatic completion into the form
     * model, even if a stale user gesture was armed in the await gap). This does
     * not affect a genuine user edit made when NO application is in flight.
     */
    pendingProgrammaticApplications = 0;
    // ── S4-R: touched state (focus-loss boundary) ───────────────────────────────
    /**
     * True once a user edit has been reported to the form model via `onChange`,
     * OR the control has been focused. Angular forms marks a control touched when
     * the user has "interacted and left" — we model that at the focus-loss
     * boundary (see `handleFocusOut`), NOT on selection. This is the S4-F01 fix.
     */
    focusWithin = false;
    /**
     * True once the current focus SESSION has already fired `onTouched`, so a
     * single focus-loss fires it at most once. Re-armed on the next `focusin`.
     */
    touchedThisSession = false;
    /** The DOM host (`smilodon-angular-select`) focus-in/out listener references. */
    focusBindings = [];
    /**
     * Deepest shadow roots the adapter has attached its capture-phase user-input
     * probes to. Cleared on destroy.
     */
    patrolRoots = [];
    element = inject(ElementRef);
    ngAfterViewInit() {
        if (!isBrowserEnvironment()) {
            // Server / non-DOM: render the placeholder host only, never touch core.
            return;
        }
        // Attach the event bridge BEFORE any initialization operation that may emit
        // events. The target element exists as soon as the view is initialised
        // (even before core upgrades it): events dispatched later bubble from it, and
        // our listeners are registered on that exact element, so nothing emitted
        // during initialization (e.g. the `change` from an initial `value`) is lost.
        this.attachEventListeners();
        // S4: attach capture-phase user-input probes on the element's shadow root so
        // the adapter can establish provenance (user vs programmatic) independently
        // of core's internal selection reason. Installed per shadow root; see
        // `installProvenanceProbes()`.
        this.installProvenanceProbes();
        // S4-R: attach focus-in/out tracking on the component HOST element so that
        // `onTouched` fires at a real focus-loss boundary of the whole control
        // (shadow DOM + popup included) — not on a selection change.
        this.installFocusTracking();
        this.initialize();
    }
    ngOnChanges(changes) {
        if (!this.ready) {
            // Pre-ready changes are captured by the fields above and applied once the
            // element finishes initialising; nothing to do yet.
            return;
        }
        this.applyInputs();
    }
    ngOnDestroy() {
        // Invalidate any in-flight init so it does not configure a torn-down view.
        this.destroyed = true;
        this.initGeneration += 1;
        // Invalidate any in-flight selection application too. `setSelectedValues()`
        // may still be pending (e.g. a server-backed fetch); bumping the generation
        // makes every outstanding completion fail its `generation === valueGeneration`
        // check, so a late resolve/reject cannot mutate adapter state after teardown.
        this.valueGeneration += 1;
        // Remove every event listener added by `attachEventListeners()`. Uses the
        // captured function references so removal is exact; idempotent for the
        // never-initialised / already-detached cases.
        this.detachEventListeners();
        // S4: tear down the provenance probes.
        this.removeProvenanceProbes();
        // S4-R: tear down the focus-tracking listeners.
        this.removeFocusTracking();
    }
    /** Exposed for tests/inspection: true once the element is ready. */
    get isReady() {
        return this.ready;
    }
    /** Exposed for tests/inspection: any initialization error, if one occurred. */
    get initializationError() {
        return this.initError;
    }
    /**
     * Exposed for tests/inspection: the rejection from the most recent
     * `setSelectedValues()` application, if it failed. Stale rejections (superseded
     * by a newer value) are swallowed rather than surfaced here.
     */
    get lastValueError() {
        return this.valueError;
    }
    /** Await the in-flight initialization (or resolve immediately once ready). */
    whenReady() {
        return this.initPromise ?? Promise.resolve();
    }
    initialize() {
        const generation = ++this.initGeneration;
        const element = this.getSelectElement();
        if (!element) {
            return;
        }
        this.initPromise = ensureEnhancedSelectDefined()
            .then(() => {
            if (this.isStale(generation)) {
                return;
            }
            this.ready = true;
            // Apply the latest inputs (which may have changed during loading).
            this.applyInputs();
        })
            .catch((error) => {
            if (this.isStale(generation)) {
                return;
            }
            this.initError = error;
        });
    }
    /** True when this generation is stale (destroyed or superseded). */
    isStale(generation) {
        return this.destroyed || generation !== this.initGeneration;
    }
    getSelectElement() {
        // Prefer the template host; fall back to the component host element so the
        // contract still holds in simplified/standalone test setups.
        const host = this.hostRef?.nativeElement ??
            this.element?.nativeElement?.querySelector?.(ENHANCED_SELECT_TAG);
        if (!host) {
            return null;
        }
        if (host.tagName.toLowerCase() === ENHANCED_SELECT_TAG) {
            return host;
        }
        return host.querySelector?.(ENHANCED_SELECT_TAG) ?? null;
    }
    /**
     * Register exactly one listener per forwarded event on THIS component's own
     * `<enhanced-select>` element (single-listener authority). Idempotent: a second
     * call (or any post-destroy call) is a no-op when bindings already exist, and
     * is skipped when the component is destroyed. Each handler forwards the
     * element's `CustomEvent.detail` verbatim to the matching `@Output()`.
     */
    attachEventListeners() {
        if (this.destroyed || this.eventBindings.length > 0) {
            return;
        }
        const element = this.getSelectElement();
        if (!element) {
            return;
        }
        for (const name of SMILODON_SELECT_EVENT_NAMES) {
            const handler = (event) => {
                // Guard: never deliver to consumers after teardown, even if a listener
                // somehow outlives detach (defensive; detach removes all bindings).
                if (this.destroyed) {
                    return;
                }
                // S4: classify a `change` for the ControlValueAccessor BEFORE dispatch.
                // The provenance snapshot is read here, synchronously inside the
                // element's own dispatch, so it is still current for THIS change. See
                // `handleChangeForValueAccessor()`.
                if (name === 'change') {
                    this.handleChangeForValueAccessor(event.detail);
                }
                // Single-delivery guard: the element's events bubble (bubbles + composed)
                // and several of their names (`change`, `select`, `open`, `close`, …)
                // collide with the `@Output()` names on this component's host element.
                // Angular binds `(change)` on the host to BOTH the `@Output()` AND a
                // native DOM listener for a bubbling `change` of that name — which would
                // deliver every event TWICE (once as `detail`, once as the raw event).
                // Stop propagation at the element boundary so the ONLY delivery path is
                // our own `@Output()` forwarding below.
                event.stopPropagation();
                this.emitEvent(name, event.detail);
            };
            element.addEventListener(name, handler);
            this.eventBindings.push([name, handler]);
        }
    }
    /** Remove every listener registered by {@link attachEventListeners}. */
    detachEventListeners() {
        if (this.eventBindings.length === 0) {
            return;
        }
        const element = this.getSelectElement();
        if (element) {
            for (const [name, handler] of this.eventBindings) {
                element.removeEventListener(name, handler);
            }
        }
        this.eventBindings = [];
    }
    /**
     * Forward one element event detail to its `@Output()`. The detail is passed
     * through unchanged (payload identity preserved). The switch is exhaustive over
     * `SMILODON_SELECT_EVENT_NAMES`; the default is a defensive no-op.
     */
    emitEvent(name, detail) {
        switch (name) {
            case 'select':
                this.select.emit(detail);
                break;
            case 'change':
                this.change.emit(detail);
                break;
            case 'open':
                this.open.emit(detail);
                break;
            case 'close':
                this.close.emit(detail);
                break;
            case 'search':
                this.search.emit(detail);
                break;
            case 'loadMore':
                this.loadMore.emit(detail);
                break;
            case 'remove':
                this.remove.emit(detail);
                break;
            case 'clear':
                this.clear.emit(detail);
                break;
            case 'pageLoaded':
                this.pageLoaded.emit(detail);
                break;
            case 'error':
                this.coreError.emit(detail);
                break;
            case 'emptyStateChange':
                this.emptyStateChange.emit(detail);
                break;
            case 'diagnostic':
                this.diagnostic.emit(detail);
                break;
            default:
                break;
        }
    }
    /** Push the current input state into the element via its imperative API. */
    applyInputs() {
        const element = this.getSelectElement();
        if (!element) {
            return;
        }
        // Ensure provenance probes are attached to the (now upgraded) element before
        // ANY selection is applied, so the initial programmatic sync is classified
        // correctly (and is never mistaken for a user edit).
        this.installProvenanceProbes();
        // 1. Items (grouped takes precedence).
        if (this.groupedItems && this.groupedItems.length > 0) {
            element.setGroupedItems(this.groupedItems);
        }
        else {
            element.setItems(this.items ?? []);
        }
        // 2. Configuration (single reconciled update).
        element.updateConfig(this.buildConfig());
        // 3. Required / error flags.
        element.setRequired(this.required);
        if (this.error) {
            element.setError(this.error);
        }
        else {
            element.clearError();
        }
        // 4. Selected values. Two mutually-exclusive sources of truth:
        //    (a) FORM-CONTROLLED (`writeValue()` received): the form model owns
        //        selection. `[value]` is ignored so it cannot fight the form.
        //    (b) STANDALONE: the `[value]` input owns selection.
        //    Both apply through the SAME controlled path (`undefined`/`null`/`[]`
        //    semantics preserved): `undefined` leaves selection untouched, `null`
        //    or `[]` clears, an array sets. Applications are generation-guarded.
        let controlledAvailable = false;
        let controlledRequest = [];
        if (this.isFormControlled) {
            if (this.pendingFormValue !== undefined) {
                // A writeValue() arrived before the element was ready.
                controlledAvailable = true;
                controlledRequest = this.moduleValueToRequest(this.pendingFormValue);
                this.pendingFormValue = undefined;
            }
        }
        else if (this.value !== undefined) {
            controlledAvailable = true;
            controlledRequest = (this.value ?? []);
        }
        if (controlledAvailable) {
            this.applySelectedValues(element, controlledRequest);
            // The apply closed synchronously: consume the synchronous change(s) it may
            // have produced and restore the origin to programmatic until a real gesture.
            this.closeProgrammaticChange();
        }
    }
    /**
     * Apply a controlled selection to the element under a generation guard.
     *
     * `setSelectedValues()` is asynchronous. This method closes three adapter-side
     * hazards (it does NOT re-implement selection ordering — the engine owns that):
     *  1. Rejection: the returned promise is `.catch`-ed so it never becomes an
     *     unhandled rejection; the error is recorded in `valueError`.
     *  2. Destroy-safety: any completion (resolve or reject) that settles after
     *     `ngOnDestroy` is ignored, so a late settle cannot mutate adapter state.
     *  3. Adapter-level error supersession: rapid input changes can start
     *     overlapping async calls. Each call is tagged; only the LATEST live tag
     *     may write `valueError`, so a stale rejection is swallowed and does not
     *     overwrite the current error state.
     *
     * Scope of the "latest wins" guarantee: this method guarantees that the
     * ADAPTER's error state reflects the latest request. SELECTION supersession —
     * which selection ultimately lands in the element — is owned by the engine:
     * the non-server `setSelectedValues()` path applies the replacement
     * synchronously, and the server-backed fetch path guards its own completion
     * with `isConnected` + a private `_asyncGeneration`, so a superseded fetch is
     * discarded. The adapter relies on (and does not duplicate) that behavior.
     */
    applySelectedValues(element, values) {
        const generation = ++this.valueGeneration;
        // Only the current, non-destroyed generation may mutate adapter state. A
        // completion is stale when the component was destroyed or a newer value
        // was requested; both cases are rejected here so late settle-ups (resolve
        // or reject) after teardown are ignored.
        const isCurrent = () => !this.destroyed && generation === this.valueGeneration;
        // S4 provenance: open a programmatic-application window around the call. The
        // non-server `setSelectedValues()` path applies synchronously and emits
        // `change` DURING this call; inside the window the origin is
        // `'programmatic'`, so those changes are recorded as programmatic (never a
        // user edit) and consumed by the change budget. `closeProgrammaticChange()`
        // is called by the caller once the synchronous apply has returned.
        this.openProgrammaticChange();
        let result;
        try {
            result = element.setSelectedValues(values);
        }
        catch (error) {
            // Defensive: a synchronous throw must not escape into Angular.
            if (isCurrent()) {
                this.valueError = error;
            }
            this.closeProgrammaticChange();
            return;
        }
        // S4-R (S4-F02): mark this application in flight BEFORE its promise can
        // settle, so an ASYNC (server-backed) completion is still covered by the
        // conservative "programmatic while in flight" rule when its `change` arrives
        // after the fetch resolves. Decremented exactly once on settle.
        this.pendingProgrammaticApplications += 1;
        Promise.resolve(result).then(() => {
            this.pendingProgrammaticApplications = Math.max(0, this.pendingProgrammaticApplications - 1);
            if (isCurrent()) {
                this.valueError = null;
            }
        }, (error) => {
            this.pendingProgrammaticApplications = Math.max(0, this.pendingProgrammaticApplications - 1);
            // Only the latest, live application reports its failure; stale or
            // post-destroy ones are ignored.
            if (isCurrent()) {
                this.valueError = error;
            }
        });
    }
    // ── S4: ControlValueAccessor (Angular forms integration) ────────────────────
    /**
     * Angular forms hook: write a model value INTO the component.
     *
     * This is ALWAYS a programmatic sync — it must never call `onChange`, or the
     * form model would echo back into itself. It:
     *  1. marks the component form-controlled (the form model becomes the single
     *     source of truth and the `[value]` input stops being reconciled);
     *  2. records the literal model value (`currentFormValue`) so a later user
     *     edit reports the same representation;
     *  3. applies it through the shared controlled path — but ONLY when the element
     *     is ready; before that it is stored in `pendingFormValue` and applied at
     *     init. This ordering matters: if the model is `undefined` at first write
     *     (form-init) and a real value arrives later, the write is not lost.
     *
     * `undefined` = no value yet → never clears (matches Angular's "uninitialized
     * control" behavior); `null` / `[]` = explicit clear; an array or a scalar
     * selects values.
     */
    writeValue(value) {
        // Record form-control ownership + the latest model value unconditionally.
        this.isFormControlled = true;
        this.currentFormValue = value;
        // `undefined` = "no value yet" (Angular's uninitialized control). It must be a
        // true no-op: it must not clear, AND it must not even reach
        // `setSelectedValues([])` (which would, as a trailing application, WIN the
        // race and wipe a selection that another source — e.g. the async init that
        // applies a deferred model value — is about to land). So we NEVER queue
        // `undefined` and never discard a pending real write with it.
        if (value === undefined) {
            return;
        }
        const element = this.getSelectElement();
        if (!this.ready || !element) {
            // Element not ready (or pre-init): defer to init.
            this.pendingFormValue = value;
            return;
        }
        this.installProvenanceProbes();
        this.applySelectedValues(element, this.moduleValueToRequest(value));
        this.closeProgrammaticChange();
    }
    /** Angular forms hook: register the callback fired on a genuine user edit. */
    registerOnChange(fn) {
        // Angular passes a no-op during teardown; store it verbatim.
        this.onChangeFn = typeof fn === 'function' ? fn : () => { };
    }
    /** Angular forms hook: register the callback fired at a user focus-loss boundary. */
    registerOnTouched(fn) {
        this.onTouchedFn = typeof fn === 'function' ? fn : () => { };
    }
    /**
     * Angular forms hook: enable/disable the control.
     *
     * Reconciles with the `disabled` @Input WITHOUT conflicting config writes.
     * The constructor flag and this method feed ONE derived disabled state:
     *   - `disabled = disabledInput || formDisabled`
     * The form's own disabled state wins while the control is form-controlled
     * (Angular's `ControlValueAccessor` contract: the DISABLED flag is exactly the
     * model-driven disabled state), so `setDisabledState(true/false)` reflects it.
     * The `disabled` input is still honoured for standalone use and still applies
     * when the control is not form-controlled. The resulting state is applied via a
     * single `updateConfig()` — never a second, competing write.
     */
    setDisabledState(isDisabled) {
        this.formDisabled = Boolean(isDisabled);
        this.applyDisabledState();
    }
    /** The form-driven disabled state (from `setDisabledState`). */
    formDisabled = false;
    /** Apply the reconciled disabled state as a single config update. */
    applyDisabledState() {
        const element = this.getSelectElement();
        if (!this.ready || !element) {
            // Pre-ready: `applyInputs()` will fold the derived state in at init.
            return;
        }
        element.updateConfig(this.buildConfig());
    }
    /**
     * Normalise an Angular model / `[value]` input into the array request that
     * `setSelectedValues()` accepts (the ELEMENT always takes an array; the ADAPTER
     * exposes `null`/scalar for single and `null`/array for multi at the value
     * boundary — see `buildModelValue`).
     *
     *  - `null`            → `[]`  (explicit clear)
     *  - array (incl. `[]`)→ as-is
     *  - scalar (string/number) → `[scalar]` (single-select convenience)
     *  - `undefined` / other → `[]` (defensive empty request; callers that must NOT
     *                          clear short-circuit on `undefined` before calling)
     */
    moduleValueToRequest(value) {
        if (value === null) {
            return [];
        }
        if (Array.isArray(value)) {
            return value.slice();
        }
        if (typeof value === 'string' || typeof value === 'number') {
            return [value];
        }
        return [];
    }
    /**
     * Build the value reported to the FORM MODEL from the element's current
     * selection, in the representation appropriate to the mode (the canonical
     * forms representation documented on `value`):
     *   - single → scalar (`value`) or `null` when empty
     *   - multi  → array of values (`[]` when empty)
     *
     * This is derived from the ELEMENT's authoritative selection (not re-derived
     * in the adapter), so the form and the element can never disagree.
     */
    buildModelValue(element) {
        const raw = element.getSelectedValues?.() ?? [];
        const values = raw;
        if (this.isMultiSelect()) {
            return values.slice();
        }
        return values.length > 0 ? values[0] : null;
    }
    /**
     * True when the active selection mode is multi. Prefers the explicit
     * `multiple` input; falls back to the element's live config once known (so a
     * `config.selection.mode` override is honoured). Defaults to single, matching
     * core.
     */
    isMultiSelect() {
        if (this.multiple) {
            return true;
        }
        const element = this.getSelectElement();
        const mode = element?._config
            ?.selection?.mode;
        return mode === 'multi';
    }
    /**
     * S4: classify one element `change` and, for a GENUINE user edit, notify the
     * form model exactly once. Programmatic changes (writeValue / init /
     * reconcile / stale async) are structural no-ops: they update nothing here.
     * (Touched is NOT fired here — see `handleFocusOut`, the S4-F01 focus-loss
     * boundary.)
     *
     * Provenance (see `provenance.ts`): the element records the origin of every
     * selection sync via the capture-phase probes in `installProvenanceProbes`.
     * The recorded origin is still current when this runs because we are inside
     * the element's synchronous `dispatchEvent` for this very `change`.
     */
    handleChangeForValueAccessor(detail) {
        const element = this.getSelectElement();
        if (!element) {
            return;
        }
        // (A) CONSERVATIVE RULE (S4-R / S4-F02): while ANY programmatic
        //     `setSelectedValues()` application is in flight (its promise has not yet
        //     settled), treat this `change` as programmatic. This covers BOTH:
        //       - the SYNCHRONOUS path (change emitted inside the call, before the
        //         promise settles), and
        //       - the ASYNC / server-backed path (the call returned, but the fetch is
        //         still pending, so its completion `change` arrives with the counter
        //         still > 0 even if a stale user gesture was armed in the gap).
        //     We consume any armed gesture here so it cannot leak into a later change,
        //     and we never echo the completion into the form model. A genuine user
        //     edit made during a server fetch is (conservatively) NOT reported — see
        //     the documented limitation; this is strictly safer than a false echo.
        if (this.pendingProgrammaticApplications > 0) {
            this.lastUserSeq = this.currentUserSeq;
            this.origin = 'programmatic';
            void detail;
            return;
        }
        // (B) A programmatic application is in progress synchronously (init / the
        //     non-server writeValue path — `programmaticReason !== null`). This is
        //     also caught by (A) via the in-flight counter, but kept for the brief
        //     window between `openProgrammaticChange()` and the counter increment (a
        //     synchronous `change` emitted before `pendingProgrammaticApplications`
        //     is bumped). Adjudicate it programmatically.
        if (this.origin === 'programmatic') {
            this.lastUserSeq = this.currentUserSeq;
            this.programmaticReason = null;
            return;
        }
        // (C) The origin is 'user'. Only a gesture observed AFTER the last consumed
        //     one is a genuine, unconsumed user edit; a stale gesture (already
        //     consumed by a prior change) is not.
        const origin = classifyChange({
            userInputSeq: this.currentUserSeq,
            lastUserSeq: this.lastUserSeq,
            programmaticApplication: false,
        });
        if (origin !== 'user') {
            this.origin = 'programmatic';
            return;
        }
        // Consume this gesture so a follow-up change from the same gesture (e.g.
        // select-all's extra event) is not reported twice.
        this.lastUserSeq = this.currentUserSeq;
        this.origin = 'programmatic';
        // Exactly one user edit → exactly one onChange. Touched is NOT fired here:
        // per the S4-R directive, `onTouched` is a FOCUS-LOSS boundary, established
        // in `handleFocusOut()` (a user can select and keep focus; or focus and leave
        // without selecting — both must touch only at focus loss).
        const modelValue = this.buildModelValue(element);
        this.currentFormValue = modelValue;
        this.onChangeFn(modelValue);
        // Keep the payload available to tests/consumers that inspect the detail.
        void detail;
    }
    /** Fire the form-model touched callback once (guarded by destroy). */
    fireTouched() {
        if (this.destroyed) {
            return;
        }
        this.onTouchedFn();
    }
    // ── S4-R: focus tracking (touched at a real focus-loss boundary) ────────────
    /**
     * Attach `focusin`/`focusout` listeners on the component's HOST element (the
     * `smilodon-angular-select` wrapper). Because the whole control — the combobox input,
     * popup, chips, clear button — lives inside the host's shadow tree, a
     * `focusout` whose `relatedTarget` is still inside the host is an INTERNAL
     * move (must NOT touch), while a `focusout` to anything outside the host is a
     * real focus-loss (must touch, once). Idempotent.
     *
     * `focusin`/`focusout` are used (not `focus`/`blur`) because they BUBBLE and
     * are `composed`, so they cross shadow boundaries and are observable on the
     * host regardless of which internal element held focus.
     */
    installFocusTracking() {
        if (!isBrowserEnvironment() || this.focusBindings.length > 0) {
            return;
        }
        const host = this.getHostElement();
        if (!host) {
            return;
        }
        const onFocusIn = () => {
            if (this.destroyed) {
                return;
            }
            this.focusWithin = true;
            // A new focus session re-arms the one-shot touch guard.
            this.touchedThisSession = false;
        };
        const onFocusOut = (event) => {
            if (this.destroyed) {
                return;
            }
            this.handleFocusOut(event);
        };
        host.addEventListener('focusin', onFocusIn);
        host.addEventListener('focusout', onFocusOut);
        this.focusBindings.push(['focusin', onFocusIn], ['focusout', onFocusOut]);
    }
    /** Remove the focus-tracking listeners. */
    removeFocusTracking() {
        if (this.focusBindings.length === 0) {
            return;
        }
        const host = this.getHostElement();
        if (host) {
            for (const [name, handler] of this.focusBindings) {
                host.removeEventListener(name, handler);
            }
        }
        this.focusBindings = [];
    }
    /**
     * Handle a `focusout` on the host. Fire `onTouched` ONCE if focus truly left
     * the control. "Left" means the new focus target (`relatedTarget`) is NOT
     * within the host. When `relatedTarget` is null (focus moved to the document /
     * body, or the browser did not report it), fall back to the document's
     * `activeElement`: if it is still inside the host, the control still has focus;
     * otherwise focus genuinely left.
     */
    handleFocusOut(event) {
        const host = this.getHostElement();
        if (!host) {
            return;
        }
        const related = event.relatedTarget;
        if (related) {
            // Internal move (focus went to another element inside the control) → no
            // touch. `contains` crosses shadow boundaries only via the host, so we also
            // accept a related target that is (or is inside) a shadow descendant of the
            // host through the composed path.
            if (this.isWithinControl(host, related)) {
                return;
            }
        }
        else {
            // relatedTarget unknown (common for programmatic blur / body focus). Consult
            // the document's active element as the authoritative "where did focus go".
            const active = this.getRootNodeFor(host)?.activeElement ?? null;
            if (active && this.isWithinControl(host, active)) {
                return;
            }
        }
        // Focus left the whole control.
        this.focusWithin = false;
        if (this.touchedThisSession) {
            return;
        }
        this.touchedThisSession = true;
        this.fireTouched();
    }
    /**
     * True if `node` is the host, contained by the host, or reachable from the host
     * through the shadow-DOM chain (i.e. inside the control's composed subtree).
     */
    isWithinControl(host, node) {
        if (node === host || host.contains(node)) {
            return true;
        }
        // `node` may be inside a shadow root nested under the host; walk down the
        // host's shadow chain and test containment in each root.
        let current = host;
        while (current && current.shadowRoot) {
            const root = current.shadowRoot;
            if (node === root || root.contains(node)) {
                return true;
            }
            current = findShadowRootHost(root);
        }
        return false;
    }
    /** The component host element (the `smilodon-angular-select` wrapper). */
    getHostElement() {
        return this.element?.nativeElement ?? null;
    }
    /** The root node (document or shadow root) that hosts the given element. */
    getRootNodeFor(node) {
        const root = node.getRootNode?.();
        if (root && (root.nodeType === 9 /* Document */ || root.host)) {
            return root;
        }
        return typeof document !== 'undefined' ? document : null;
    }
    // ── S4: provenance (user-input probes on the element's shadow root) ─────────
    /**
     * The recorded origin of the element's most recent SELECTION SYNC. A user
     * gesture (click / keyboard) that mutates selection sets it to `'user'`; an
     * adapter programmatic application sets it to `'programmatic'`. It starts
     * `'programmatic'` so nothing is ever mistaken for a user edit before the
     * first real gesture.
     */
    origin = 'programmatic';
    /**
     * Monotonic counter of user gestures observed (keyboard activation while open,
     * option click, chip-remove click, clear-control click). `currentUserSeq`
     * identifies the most recent gesture; `lastUserSeq` is the last gesture that was
     * CONSUMED by a `change`. A `change` is a user edit iff a user gesture occurred
     * after the last consumed one — this naturally covers single gestures that emit
     * several events (e.g. select-all: one keydown → `select` + `change`) AND
     * ignores stale gestures (a gesture that produced no selection change).
     */
    currentUserSeq = 0;
    lastUserSeq = 0;
    /**
     * Attach capture-phase user-input probes to every shadow root of the element
     * (deepest-first), ONCE. Idempotent.
     *
     * The probes record a user gesture on `click` / `keydown` within the shadow
     * tree. Programmatic-vs-user for each `change` is then resolved by the gesture
     * sequence + the programmatic-application window in
     * `handleChangeForValueAccessor` — no `change` sentinel is needed, keeping the
     * S3 event-listener ownership boundary intact.
     */
    installProvenanceProbes() {
        if (!isBrowserEnvironment()) {
            return;
        }
        const element = this.getSelectElement();
        if (!element) {
            return;
        }
        // Walk the shadow DOM chain deepest-first and attach a probe to each shadow
        // root not yet probed, so a click anywhere in the (nested) shadow tree is
        // captured during the capture phase, before any handler.
        let node = element;
        while (node && node.shadowRoot) {
            const root = node.shadowRoot;
            if (!this.probedRoots.has(root)) {
                root.addEventListener('click', this.provenanceUserGesture, true);
                root.addEventListener('keydown', this.provenanceUserGesture, true);
                this.probedRoots.add(root);
                this.patrolRoots.push(root);
            }
            node = findShadowRootHost(root);
        }
    }
    /** Shadow roots already probed (prevents duplicate capture listeners). */
    probedRoots = new Set();
    /** Capture-phase probe: any click/keydown in the shadow tree is a user gesture. */
    provenanceUserGesture = (event) => {
        if (this.destroyed) {
            return;
        }
        this.noteUserGesture(event);
    };
    /**
     * Record a user gesture. Only the gestures that can cause a SELECTION mutation
     * count: a `keydown` on an interactive key while the popup is open, a click on
     * an option, or a click on a chip-remove button / the clear control. (A plain
     * `click` that merely opens the list, or an arrow-key navigation, must NOT arm
     * a phantom user edit.) We classify here so `origin` is precise.
     */
    noteUserGesture(event) {
        const target = event.target;
        // Correct core part/attribute hooks: clear control = `part="clear-button"`,
        // chip remove = `part="chip-remove"`, option = `[data-index]` / `role=option`.
        const isClearControl = !!target?.closest?.('.clear-control-button, [part~="clear-button"]');
        const isChipRemove = !!target?.closest?.('[part~="chip-remove"], .badge-remove');
        const isOption = !!target?.closest?.('[data-index], [role="option"]');
        if (event.type === 'click') {
            // Option click, chip-remove click, or clear-control click = user edit.
            if (isOption || isChipRemove || isClearControl) {
                this.currentUserSeq += 1;
                this.origin = 'user';
            }
            return;
        }
        // keydown: only selection-performing keys while the listbox is open.
        if (event.type === 'keydown' && this.isOpen()) {
            const key = event.key;
            if (SELECTION_KEYS.has(key)) {
                this.currentUserSeq += 1;
                this.origin = 'user';
            }
        }
    }
    /**
     * Open a programmatic-application window. Set the origin to `'programmatic'`
     * so a `change` produced synchronously by the application is never a user edit,
     * and record WHY the application is in progress (`'init'` / `'write'`). Only
     * those synchronous reasons are adjudicated synchronously by
     * `handleChangeForValueAccessor`; an asynchronous application leaves
     * `programmaticReason === null` so a real user gesture in the await gap is not
     * swallowed.
     */
    openProgrammaticChange() {
        this.origin = 'programmatic';
        this.programmaticReason = this.ready ? 'write' : 'init';
    }
    /**
     * Close the programmatic-application window once the (synchronous part of the)
     * `setSelectedValues()` call has returned. Because a synchronous application's
     * change(s) are fully delivered before `setSelectedValues()` returns, a still
     * `'programmatic'` origin at this point means no change came from it. We then
     * CONSUME any pending gesture: a no-op writeValue (e.g. current model ===
     * element selection) must not leave a stale gesture armed that would later be
     * mis-attributed to an unrelated programmatic change.
     */
    closeProgrammaticChange() {
        if (this.origin === 'programmatic') {
            this.lastUserSeq = this.currentUserSeq;
        }
        this.programmaticReason = null;
    }
    /** True when the element's popup is open (best-effort, structural + DOM). */
    isOpen() {
        const element = this.getSelectElement();
        if (!element) {
            return false;
        }
        if (typeof element._state?.isOpen === 'boolean') {
            return element._state.isOpen;
        }
        // DOM fallback: the combobox is `aria-expanded="true"` while open.
        const input = element.shadowRoot?.querySelector('[role="combobox"]');
        return input?.getAttribute('aria-expanded') === 'true';
    }
    /** Detach every probe added by `installProvenanceProbes`. */
    removeProvenanceProbes() {
        for (const root of this.patrolRoots) {
            root.removeEventListener('click', this.provenanceUserGesture, true);
            root.removeEventListener('keydown', this.provenanceUserGesture, true);
        }
        this.patrolRoots = [];
        this.probedRoots.clear();
    }
    /** Build a single config object from the flags + passthrough config. */
    buildConfig() {
        const base = {
            enabled: !this.isDisabled(),
            searchable: this.searchable,
            selection: { mode: this.multiple ? 'multi' : 'single' },
        };
        if (this.placeholder !== undefined) {
            base.placeholder = this.placeholder;
        }
        return this.mergeConfig(base, this.config);
    }
    /**
     * Derived disabled state: form-driven disabled wins when the control is in a
     * form; otherwise the `disabled` input governs. (A single source for the two.)
     */
    isDisabled() {
        return this.isFormControlled ? this.formDisabled : this.formDisabled || this.disabled;
    }
    mergeConfig(base, override) {
        if (!override) {
            return base;
        }
        return {
            ...base,
            ...override,
            selection: { ...base.selection, ...override.selection },
        };
    }
    static ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "21.2.26", ngImport: i0, type: SmilodonSelectComponent, deps: [], target: i0.ɵɵFactoryTarget.Component });
    static ɵcmp = i0.ɵɵngDeclareComponent({ minVersion: "14.0.0", version: "21.2.26", type: SmilodonSelectComponent, isStandalone: true, selector: "smilodon-angular-select", inputs: { items: "items", groupedItems: "groupedItems", value: "value", multiple: "multiple", searchable: "searchable", disabled: "disabled", required: "required", error: "error", placeholder: "placeholder", config: "config" }, outputs: { select: "select", change: "change", open: "open", close: "close", search: "search", loadMore: "loadMore", remove: "remove", clear: "clear", pageLoaded: "pageLoaded", coreError: "error", emptyStateChange: "emptyStateChange", diagnostic: "diagnostic" }, providers: [
            {
                provide: NG_VALUE_ACCESSOR,
                useExisting: forwardRef(() => SmilodonSelectComponent),
                multi: true,
            },
        ], viewQueries: [{ propertyName: "hostRef", first: true, predicate: ["host"], descendants: true, static: true }], usesOnChanges: true, ngImport: i0, template: '<enhanced-select #host></enhanced-select>', isInline: true, styles: [":host{display:block}:host enhanced-select{display:block}\n"], changeDetection: i0.ChangeDetectionStrategy.OnPush });
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "21.2.26", ngImport: i0, type: SmilodonSelectComponent, decorators: [{
            type: Component,
            args: [{ selector: 'smilodon-angular-select', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: '<enhanced-select #host></enhanced-select>', schemas: [CUSTOM_ELEMENTS_SCHEMA], providers: [
                        {
                            provide: NG_VALUE_ACCESSOR,
                            useExisting: forwardRef(() => SmilodonSelectComponent),
                            multi: true,
                        },
                    ], styles: [":host{display:block}:host enhanced-select{display:block}\n"] }]
        }], propDecorators: { items: [{
                type: Input
            }], groupedItems: [{
                type: Input
            }], value: [{
                type: Input
            }], multiple: [{
                type: Input
            }], searchable: [{
                type: Input
            }], disabled: [{
                type: Input
            }], required: [{
                type: Input
            }], error: [{
                type: Input
            }], placeholder: [{
                type: Input
            }], config: [{
                type: Input
            }], select: [{
                type: Output
            }], change: [{
                type: Output
            }], open: [{
                type: Output
            }], close: [{
                type: Output
            }], search: [{
                type: Output
            }], loadMore: [{
                type: Output
            }], remove: [{
                type: Output
            }], clear: [{
                type: Output
            }], pageLoaded: [{
                type: Output
            }], coreError: [{
                type: Output,
                args: ['error']
            }], emptyStateChange: [{
                type: Output
            }], diagnostic: [{
                type: Output
            }], hostRef: [{
                type: ViewChild,
                args: ['host', { static: true }]
            }] } });

/**
 * @smilodon/angular — Angular Wave 2 adapter (S1 scaffold).
 *
 * S1 establishes only the package foundation and the PUBLIC TYPE SURFACE that
 * the browser-deferred standalone adapter (S2) will consume. There is no
 * Angular component, directive, ControlValueAccessor, event bridge, or runtime
 * behavior in S1.
 *
 * SSR / import-safety note (discipline enforced from S1):
 * every re-export of `@smilodon/core` here is TYPE-ONLY (`export type`). Type
 * imports are erased at build time, so the emitted runtime chunk contains NO
 * `require`/`import` of `@smilodon/core`. This is what lets S2 add runtime
 * loading via a browser-guarded dynamic `import('@smilodon/core')` without a
 * static top-level import that would re-introduce the API-075 SSR import throw.
 *
 * Do NOT add a value import of `@smilodon/core` to this entry (or any S1 file).
 *
 * @packageDocumentation
 */

/**
 * Generated bundle index. Do not edit.
 */

export { ENHANCED_SELECT_TAG, SMILODON_ANGULAR_ADAPTER, SMILODON_SELECT_EVENT_NAMES, SmilodonSelectComponent, ensureEnhancedSelectDefined, isBrowserEnvironment };
//# sourceMappingURL=smilodon-angular.mjs.map
