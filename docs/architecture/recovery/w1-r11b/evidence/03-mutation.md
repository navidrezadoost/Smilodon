W1-R11B — mutation qualification

Method: apply a single minimal mutation, run the R11B spec; restore sources and
verify byte-identical (sha256) after every mutation.
Source orig sha256:
  navigation-executor.ts : 9691e3b7106f9f0c8c9e63fd5854926f2e05839c23b0fe70e7499463e1f96fa2
  enhanced-select.ts     : 2c52cb72b82bcab70769df3c29eac4b790e232e08bfe737338b7da2d203dee67

M1  move effect ignores delta (always +1)                  -> KILLED
M2  boundary always 'first'                                -> KILLED
M3  activate effect no-op                                  -> KILLED
M4  select-all effect no-op                                -> KILLED
M5  closeEscape passes no reason ('escape'->default)       -> EQUIVALENT
M6  type-ahead effect no-op                                -> KILLED
M7  boundary multi+shift range skipped (if false)          -> KILLED
M8  activate resolves currentIndex = -1 (never activates)  -> KILLED
M9  open effect no-op                                      -> KILLED
M10 executor drops boundary dispatch (returns w/o effect)  -> KILLED

Result: 9/10 decisive detections.

M5 equivalence justification:
  `_handleClose(reason)` uses `reason` only as the engine `CLOSE_REQUEST` reason;
  the resulting `POPUP_CLOSED.reason` is checked ONLY for existence (line 2847),
  never its value, in the close path. `_popupPresentation.beginExit` consumes the
  derived boolean `reason === 'disconnect' || !isConnected`; 'escape' and the
  default 'programmatic' both yield `false`. The emitted `close` detail is `{}`
  (P1.3-D01: escape vs tab are indistinguishable from the event). Therefore changing
  the escape reason to the default is observationally identical -> equivalent mutant.
