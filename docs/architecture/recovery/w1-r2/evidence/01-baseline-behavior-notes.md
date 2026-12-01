# W1-R2 Baseline Behavior Characterization (pre-edit, @ c3509b7)

## Activation timing (Risk 1) — DO NOT ASSUME
- Constructor builds `_shadow`, `_optionsContainer`, calls `_initializeStyles()`.
- Setting `optionRenderer`/`groupHeaderRenderer`/`classMap` BEFORE connection:
  - setter -> `_setGlobalStylesMirroring(true)`
  - `_mirrorGlobalStylesForCustomOptions` was false -> becomes true -> `_track('style','globalStylesMirroringChanged',{enabled:true})`
  - -> `_setupGlobalStylesMirroring()` runs IMMEDIATELY, even when not connected.
  - That method guards only `typeof document === 'undefined'` and the mirroring flag.
  - Therefore OBSERVERS ARE CREATED and `_mirrorDocumentStylesIntoShadow()` IS INVOKED before connection
    (unless SSR/no-document). Theme observer also attaches to host/documentElement/body/ancestors.
  - CONCLUSION: existing implementation does NOT defer all work until connection. Baseline preserved.

## Setter / lifecycle call graph
- optionRenderer setter   -> _setGlobalStylesMirroring(Boolean(renderer||classMap||groupHeaderRenderer))
- classMap setter         -> _setGlobalStylesMirroring(Boolean(optionRenderer||map||groupHeaderRenderer))
- groupHeaderRenderer set-> _setGlobalStylesMirroring(Boolean(optionRenderer||classMap||renderer))
- connectedCallback       -> if any of the three set: _setGlobalStylesMirroring(true)
- disconnectedCallback    -> _teardownGlobalStylesMirroring()  (does NOT clear _mirrorGlobalStylesForCustomOptions)

## _setGlobalStylesMirroring semantics
- If flag already == enabled:
    - if enabled && isConnected && !_globalStylesObserver -> _setupGlobalStylesMirroring() (re-arm after teardown)
    - return
- else set flag; _track('style','globalStylesMirroringChanged',{enabled})
    - enabled -> _setupGlobalStylesMirroring() else _teardownGlobalStylesMirroring()

## _setupGlobalStylesMirroring
- guard document; guard flag
- _setupThemeContextMirroring(); _mirrorDocumentStylesIntoShadow();
- if _globalStylesObserver return (idempotent observer creation)
- MutationObserver on document.head {childList,subtree,attributes,characterData} -> _mirrorDocumentStylesIntoShadow()

## _teardownGlobalStylesMirroring
- disconnect+null _globalStylesObserver
- disconnect+null _themeContextObserver
- remove+null _globalStylesContainer

## _mirrorDocumentStylesIntoShadow
- guard document; guard flag
- lazily create _globalStylesContainer div[data-smilodon-global-styles] appended to _shadow
- syncToken = ++_globalStylesSyncToken
- styleNodes = document.querySelectorAll('style,link[rel="stylesheet"]')
- Promise.all(map(_createScopedGlobalStyleNode)) then:
    - if !_globalStylesContainer OR syncToken !== _globalStylesSyncToken -> DROP (stale guard)
    - container.replaceChildren(...filtered); _syncMirroredThemeContext()

## _setupThemeContextMirroring
- guard document; _syncMirroredThemeContext()
- if _themeContextObserver return
- observer -> _syncMirroredThemeContext()
- observe targets: this, documentElement, body, all ancestors; attributeFilter ['class','dark-mode','darkmode','data-theme','theme']

## _syncMirroredThemeContext
- scopeTarget = _optionsContainer (guard return if null)
- isDark = matches/closest on host OR documentElement OR body for:
    .dark-mode .dark [dark-mode] [darkmode] [data-theme="dark"] [theme="dark"]
- toggle class 'dark','dark-mode' on _optionsContainer
- if dark set attrs dark-mode=""/data-theme=dark/theme=dark else remove

## CSS scoping (preserve exactly)
- _scopeMirroredCssText: CSSStyleSheet.replaceSync -> _serializeScopedCssRules; catch -> _scopeMirroredCssTextFallback
- _serializeScopedCssRule: StyleRule / MediaRule / SupportsRule / FontFace|Keyframes(verbatim) / Layer / Container
- _scopeMirroredSelector: rewrite :root|html|body -> .smilodon-mirrored-styles-scope; append scope to theme selectors; else prefix scope
- fallback parser: regex-based (approx; documented limitation)

## Caching
- static _mirroredStylesheetTextCache Map<string,{promise,lastUsed}>; limit 32; LRU prune; key `${href}|${credentials}`
- credentials: crossOrigin==='use-credentials' ? 'include' : 'same-origin'; fetch mode cors
- failed fetch (null) -> delete cache entry

## Shared constant
- _MIRRORED_STYLES_SCOPE_CLASS also applied to _optionsContainer in _createOptionsContainer()

## Diagnostics
- _track('style','globalStylesMirroringChanged',{enabled}) emitted at the component boundary (kept on component)
