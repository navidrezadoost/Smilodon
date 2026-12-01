# W1-R2 Ownership Map

## Ownership assignment
| Resource or decision | Owner |
|---|---|
| Whether custom rendering requires mirroring (policy) | EnhancedSelect |
| `_track('style','globalStylesMirroringChanged',...)` diagnostics | EnhancedSelect (public boundary) |
| Observer construction/disconnection (global + theme) | Mirroring subsystem |
| Mirrored stylesheet container (`_globalStylesContainer`) | Mirroring subsystem |
| Theme observation and projection (`_syncMirroredThemeContext`) | Mirroring subsystem |
| CSS transformation (scope/serialize/fallback) | Internal pure CSS helpers |
| Shared stylesheet text cache (bounded 32, LRU) | Narrow internal module scope |
| Async sync generation (`_globalStylesSyncToken`) | Mirroring instance |
| Default static stylesheet installation | Existing W1-R1 (`_initializeStyles` / default-styles.ts) |
| `_MIRRORED_STYLES_SCOPE_CLASS` (also used by `_createOptionsContainer`) | Exported from mirroring module; imported by component |

## Call sites (EnhancedSelect -> subsystem)
- optionRenderer setter (l.5409): policy -> delegate.enable/disable
- classMap setter (l.516)
- groupHeaderRenderer setter (l.539)
- connectedCallback (l.652): policy -> delegate enable(true)
- disconnectedCallback (l.760): delegate.teardown()

## Direct field accesses to relocate (into subsystem)
- _mirrorGlobalStylesForCustomOptions, _globalStylesObserver, _globalStylesContainer,
  _themeContextObserver, _globalStylesSyncToken
- static _MIRRORED_STYLES_SCOPE_CLASS, _MIRRORED_STYLESHEET_CACHE_LIMIT, _mirroredStylesheetTextCache

## Host/shadow dependencies the subsystem needs (passed in, NOT the whole component)
- host element (for matches/closest, theme host observation)
- shadowRoot (append container)
- optionsContainer (theme projection target; retrieved lazily)
- isConnected (for re-arm policy check) -> pass a `getIsConnected()` callback OR pass host and read host.isConnected
- document access guard

## Interface (smallest correct)
The component keeps deciding WHEN. The subsystem does HOW + cleanup:
  class GlobalStyleMirroring {
    constructor(host: EnhancedSelect-host-like, deps)
    setEnabled(enabled): void   // mirrors flag; tracks via injected onChanged(cb); setup/teardown
    teardown(): void            // disconnect observers, remove container (keeps enabled flag)
    // internal: _setup, _mirrorDocumentStylesIntoShadow, _setupThemeContextMirroring, _sync...
  }
Diagnostics (track) injected as a callback to preserve public event boundary on component.

## Observability preservation (established internal contract used by perf tests)
tests/performance read: host._globalStylesObserver, host._themeContextObserver,
  EnhancedSelect._mirroredStylesheetTextCache, EnhancedSelect._MIRRORED_STYLESHEET_CACHE_LIMIT
DECISION: keep the SHARED cache + limit as STATIC members on EnhancedSelect (narrow module
  scope would break these). The cache holds only {promise,lastUsed} text — no instance/DOM refs
  (Risk 4 satisfied: DOM ownership stays instance-local inside the subsystem).
  Keep `_globalStylesObserver`/`_themeContextObserver` accessible via getters on the component that
  proxy to the subsystem instance, preserving Boolean()/simplicity for existing probes.
