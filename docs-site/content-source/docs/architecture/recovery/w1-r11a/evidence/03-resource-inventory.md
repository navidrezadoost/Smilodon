# W1-R11A — Resource ownership (A6)

All scroll-specific resources are owned by `OpenSelectedScrollController` per
operation. Each `schedule()` first `cancel()`s the previous operation, and each
`cancel()` invokes the operation's `cleanup()`.

## Resources acquired by one operation

| Resource | Acquisition | Release / cancellation | Supersession |
|----------|-------------|------------------------|--------------|
| `wheel` listener on optionsContainer | `schedule()` | `removeListeners()` in cleanup | any cancel |
| `touchstart` listener | `schedule()` | `removeListeners()` | any cancel |
| `pointerdown` listener | `schedule()` | `removeListeners()` | any cancel |
| `scroll` listener | `schedule()` | `removeListeners()` | any cancel |
| animation `finish`/`cancel` listeners (per entrance Animation) | `begin()` | `removeListeners()` | any cancel |
| begin frame (`requestAnimationFrame`) | `schedule()` | `cancelAnimationFrame` in cleanup | any cancel |
| finish frame (`requestAnimationFrame`) | `finish()` | `cancelAnimationFrame` in cleanup | any cancel |
| bounded fallback `setTimeout` | `begin()` (no getAnimations) / animation completion timer | `clearTimeout` + host `unregisterTimer` | any cancel |
| host lifecycle-timer registration | `registerTimer(id)` | `unregisterTimer(id)` | any cancel |

## Rules

- **Acquisition**: exactly one operation is ever live (`schedule` → `cancel` → arm).
- **Cancellation**: `cancel()` advances `generationId` and runs `cleanup()`, which
  removes all listeners, cancels all frames, clears the timer, and nulls the slot.
- **Release**: all resources in the cleanup set; nothing survives a `cancel()`.
- **Supersession**: a new `schedule()` cancels the old first, so an obsolete
  operation can never affect a newer open session.
- **Disconnect**: `_cancelOpenSelectedScroll()` (delegating) runs on
  `disconnectedCallback`; additionally every scroll timer is in the host
  `_lifecycleTimers` set, cleared by `_clearLifecycleTasks()`.

## Guards preventing obsolete execution

Even if a continuation fires, `isCurrent()` requires: same generation, `isOpen()`,
`isConnected()`, `scrollEnabled()`, and unchanged `keyboardGeneration()`. (The
generation check is defense-in-depth on top of resource cleanup — see
mutation classification M1 = equivalent.)

## Non-interference

The controller cancels only its own frames/timers/listeners. It does not touch
RenderScheduler generations, virtualization spacers, or popup presentation
resources. `_scrollToSelected` continues to be the sole caller of
`_materializeGuardedVirtualKey` for the selected target, so virtualization work is
not started or cancelled by this controller.
