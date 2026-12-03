import { test, expect, Locator } from '@playwright/test';

/**
 * Basic Selection E2E Test
 * 
 * Tests the fundamental selection behavior using vanilla demo
 * 
 * @all - Core functionality test
 * @critical - Critical path test
 */

// Helper to open dropdown by focusing input in shadow DOM
async function openDropdown(select: Locator) {
  await select.evaluate((el: any) => {
    const shadow = el.shadowRoot;
    const input = shadow?.querySelector('input');
    input?.focus();
  });
  await select.page().waitForTimeout(100);
}

async function startKeyboardDiagnostics(select: Locator) {
  await select.evaluate((el: any) => {
    const root = el.shadowRoot as ShadowRoot;
    const input = root.querySelector('input') as HTMLInputElement;
    const readState = (phase: string, key: string | null, defaultPrevented: boolean | null) => {
      const activeIndex = el._state?.activeIndex ?? -1;
      const activeKey = el._engine?.state?.activeKey ?? null;
      const activeDescendant = input.getAttribute('aria-activedescendant');
      const activeTarget = activeDescendant ? root.getElementById(activeDescendant) : null;
      const activeTargetIndex = activeTarget ? Number(activeTarget.getAttribute('data-index')) : null;
      const options = Array.from(root.querySelectorAll<HTMLElement>('select-option'));
      const selected = Array.from(el._state?.selectedItems?.values?.() ?? [], (item: any) => ({
        label: item?.label ?? null,
        value: item?.value ?? null,
      }));
      const listbox = root.querySelector('[role="listbox"]') as HTMLElement | null;
      return {
        phase,
        key,
        defaultPrevented,
        focusedDocumentElement: document.activeElement?.tagName ?? null,
        focusedShadowElement: root.activeElement?.tagName ?? null,
        inputFocused: root.activeElement === input,
        popupOpen: Boolean(el._state?.isOpen),
        popupDisplay: listbox ? getComputedStyle(listbox).display : null,
        activeIndex,
        activeKey: activeKey === null ? null : String(activeKey),
        ariaActiveDescendant: activeDescendant,
        activeTargetIndex: Number.isFinite(activeTargetIndex) ? activeTargetIndex : null,
        activeTargetValue: activeTarget?.getAttribute('data-value') ?? null,
        activeTargetLabel: activeTarget?.shadowRoot?.querySelector('.option-content')?.textContent?.trim() ?? null,
        activeTargetMarked: Boolean(activeTarget?.classList.contains('smilodon-option--active')),
        activeStateMatchesRenderedDom: activeIndex < 0
          ? activeDescendant === null
          : activeTargetIndex === activeIndex && Boolean(activeTarget?.classList.contains('smilodon-option--active')),
        renderedOptionIndexes: options.map((option) => Number(option.getAttribute('data-index'))),
        selected,
        renderCycleId: el._renderCycleId ?? null,
        pendingLifecycleRafs: el._lifecycleRafs?.size ?? null,
        time: performance.now(),
      };
    };

    const events: ReturnType<typeof readState>[] = [];
    input.addEventListener('keydown', (event) => {
      events.push(readState('keydown-after-component-handler', event.key, event.defaultPrevented));
    });
    input.addEventListener('keyup', (event) => {
      events.push(readState('keyup', event.key, event.defaultPrevented));
    });
    el.__keyboardNavigationDiagnostics = {
      before: readState('before-key-sequence', null, null),
      events,
      readFinal: () => readState('after-key-sequence', null, null),
    };
  });
}

async function attachKeyboardDiagnostics(select: Locator) {
  const diagnostics = await select.evaluate((el: any) => ({
    before: el.__keyboardNavigationDiagnostics.before,
    events: el.__keyboardNavigationDiagnostics.events,
    after: el.__keyboardNavigationDiagnostics.readFinal(),
  }));
  await test.info().attach('keyboard-navigation-sequence.json', {
    body: JSON.stringify(diagnostics, null, 2),
    contentType: 'application/json',
  });
  console.info('[keyboard-navigation-sequence]', JSON.stringify(diagnostics));
}

async function holdLifecycleAnimationFrames(select: Locator) {
  await select.evaluate((el: any) => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      const id = ++nextFrameId;
      callbacks.set(id, callback);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      callbacks.delete(id);
    }) as typeof window.cancelAnimationFrame;
    el.__pendingLifecycleAnimationFrames = () => callbacks.size;
    el.__flushLifecycleAnimationFrames = () => {
      let frameCount = 0;
      while (callbacks.size > 0 && frameCount < 10) {
        const frameCallbacks = Array.from(callbacks.values());
        callbacks.clear();
        frameCallbacks.forEach((callback) => callback(performance.now()));
        frameCount += 1;
      }
      return { frameCount, pendingCallbacks: callbacks.size };
    };
  });
}

test.describe('Basic Selection', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('http://localhost:5173/vanilla-demo.html');
    await page.waitForLoadState('networkidle');
  });
  
  test('@all @critical should render select component', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    await expect(select).toBeVisible();
  });
  
  test('@all @critical should open dropdown on click', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    
    // Focus the input to open dropdown
    await openDropdown(select);
    
    // Check if dropdown is visible
    const isVisible = await select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const dropdown = shadow?.querySelector('[role="listbox"]') as HTMLElement;
      return dropdown && window.getComputedStyle(dropdown).display !== 'none';
    });
    
    expect(isVisible).toBe(true);
  });
  
  test('@all @critical should select item on click', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    
    // Open dropdown
    await openDropdown(select);
    
    // Click the second option (Banana - index 1) by clicking its container
    const clicked = await select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const options = shadow?.querySelectorAll('select-option');
      if (options && options.length > 1) {
        const optionShadow = options[1].shadowRoot;
        const container = optionShadow?.querySelector('.option-container');
        if (container) {
          (container as HTMLElement).click();
          return true;
        }
      }
      return false;
    });
    
    expect(clicked).toBe(true);
    
    // Verify selection by checking the selected value
    const selectedValue = await select.evaluate((el: any) => {
      return el._state?.selectedItems?.values().next().value?.value;
    });
    
    expect(selectedValue).toBe('banana');
  });
  
  test('@all should close dropdown after selection', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    
    // Open and select
    await openDropdown(select);
    
    await select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const option = shadow?.querySelector('select-option');
      const optionShadow = option?.shadowRoot;
      const container = optionShadow?.querySelector('.option-container');
      (container as HTMLElement)?.click();
    });
    
    // Verify dropdown closes. The popup closes *logically* immediately
    // (isOpen:false, aria-expanded:false, data-open removed) but is kept
    // visually mounted (display:block, data-motion="closing") until the exit
    // animation completes; display becomes 'none' only on animationend (or the
    // bounded exit fallback). Wait for that real closure completion instead of
    // sampling at a fixed delay shorter than the exit animation.
    await expect.poll(() => select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const dropdown = shadow?.querySelector('[role="listbox"]') as HTMLElement | null;
      return dropdown ? window.getComputedStyle(dropdown).display === 'none' : false;
    })).toBe(true);
  });
  
  test('@all should emit change event on selection', async ({ page }) => {
    // Set up event listener
    await page.evaluate(() => {
      (window as any).selectionEvents = [];
      document.querySelector('enhanced-select')?.addEventListener('change', (e: any) => {
        (window as any).selectionEvents.push(e.detail);
      });
    });
    
    const select = page.locator('enhanced-select').first();
    await openDropdown(select);
    
    // Click third option (Cherry - index 2) by clicking its container
    await select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const options = shadow?.querySelectorAll('select-option');
      if (options && options.length > 2) {
        const optionShadow = options[2].shadowRoot;
        const container = optionShadow?.querySelector('.option-container');
        (container as HTMLElement)?.click();
      }
    });
    
    await page.waitForTimeout(100);
    
    // Verify event was fired
    const events = await page.evaluate(() => (window as any).selectionEvents);
    expect(events).toHaveLength(1);
    expect(events[0].selectedValues).toContain('cherry');
  });

  test('@all should emit the option select event before the aggregate change event', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    await select.evaluate((element: any) => {
      element.__selectionEventTrace = [];
      element.addEventListener('select', (event: CustomEvent) => {
        element.__selectionEventTrace.push({
          type: 'select',
          index: event.detail.index,
          value: event.detail.value,
          label: event.detail.label,
          selected: event.detail.selected,
          multi: event.detail.multi,
        });
      });
      element.addEventListener('change', (event: CustomEvent) => {
        element.__selectionEventTrace.push({
          type: 'change',
          selectedValues: event.detail.selectedValues,
        });
      });
    });

    await openDropdown(select);
    await select.evaluate((element: any) => {
      const option = element.shadowRoot?.querySelector('[part="option"][data-index="0"]') as HTMLElement | null;
      option?.click();
    });

    await expect.poll(() => select.evaluate((element: any) => element.__selectionEventTrace.length)).toBe(2);
    const trace = await select.evaluate((element: any) => element.__selectionEventTrace);
    expect(trace[0]).toMatchObject({
      type: 'select',
      index: 0,
      value: 'apple',
      label: 'Apple',
      selected: true,
      multi: false,
    });
    expect(trace[1]).toMatchObject({ type: 'change', selectedValues: ['apple'] });
  });
  
  test('@all @critical should navigate with keyboard', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    const input = select.locator('input');

    // K1/K2 (passive open, two-stage keyboard interaction — R19B f8a9a72,
    // superseding the pre-#74 "focus pre-activates the first option"
    // expectation): focusing an unselected control opens it WITHOUT assigning
    // an active option. No aria-activedescendant reference exists while open
    // and inactive (K1 — no dangling idref), and selection is unchanged until
    // an explicit selection action.
    await select.evaluate((el: any) => {
      const shadow = el.shadowRoot;
      const input = shadow?.querySelector('input');
      input?.focus();
    });
    await expect.poll(() => select.evaluate((el: any) => el._state?.isOpen)).toBe(true);
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex ?? -1)).toBe(-1);
    await expect.poll(() => select.evaluate((el: any) => el._input?.getAttribute('aria-activedescendant'))).toBeNull();
    await expect.poll(() => select.evaluate((el: any) => el._state?.selectedItems?.size ?? 0)).toBe(0);
    await startKeyboardDiagnostics(select);

    // The first ArrowDown while open establishes the first eligible option (K2).
    await input.press('ArrowDown');
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex)).toBe(0);
    await expect.poll(() => select.evaluate((el: any) => el._input?.getAttribute('aria-activedescendant'))).toBeTruthy();

    // Navigation moves by one eligible step; destinations are preserved (0 -> 1 -> 2).
    await input.press('ArrowDown');
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex)).toBe(1);
    await input.press('ArrowDown');
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex)).toBe(2);

    // Selection occurs only on the explicit Enter action, not on open/navigation.
    await input.press('Enter');
    await attachKeyboardDiagnostics(select);
    await expect.poll(() => select.evaluate((el: any) => el._state?.selectedItems?.values().next().value?.label))
      .toBe('Cherry');

    const selectedValue = await select.evaluate((el: any) => el._state?.selectedItems?.values().next().value?.label);
    expect(selectedValue).toBe('Cherry');
  });

  test('@critical keeps the active option stable when deferred selected-item scrolling completes', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    const input = select.locator('input');

    // K1/K2 (passive open, two-stage interaction): focusing an unselected
    // control opens it WITHOUT pre-activating the first option. The obsolete
    // setup relied on focus pre-activating Apple and on Enter selecting that
    // pre-active option; under K2, Enter on an open-inactive control is inert.
    await input.focus();
    await expect.poll(() => select.evaluate((el: any) => el._state?.isOpen)).toBe(true);
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex ?? -1)).toBe(-1);
    await expect.poll(() => select.evaluate((el: any) => el._lifecycleRafs.size)).toBe(0);
    await startKeyboardDiagnostics(select);

    // Invariant 1: establish a valid selected option through explicit keyboard
    // navigation (K2: first navigation establishes the first eligible option)
    // followed by an explicit Enter selection action.
    await input.press('ArrowDown'); // active 0 = Apple
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex)).toBe(0);
    await input.press('Enter'); // select Apple + close
    await expect.poll(() => select.evaluate((el: any) => ({
      open: el._state?.isOpen,
      selected: el._state?.selectedItems?.values().next().value?.label ?? null,
    }))).toEqual({ open: false, selected: 'Apple' });

    // Invariant 2: closing and reopening (ArrowDown) schedules the intended
    // deferred selected-item positioning. Hold the patched animation frames so
    // the deferred scroll callback cannot run before keyboard navigation can
    // occur; the deferred scroll runs through the patched requestAnimationFrame.
    await holdLifecycleAnimationFrames(select);
    // Reopen with ArrowDown. The deferred scroll does not overwrite keyboard
    // intent (the invariant under test): keyboard navigation happened before
    // the deferred scroll callback. Flushing only the deferred scroll callback
    // verifies it cannot override the newer keyboard intent.
    await input.press('ArrowDown');
    await expect(select).toHaveAttribute('data-open', 'true');
    await expect.poll(() => select.evaluate((el: any) => el._state?.isOpen)).toBe(true);
    // Confirm the reopened session has actually scheduled its deferred
    // selected-item positioning frame (held by the patched rAF) before any
    // keyboard navigation occurs. This proves fixture readiness, not a fixed
    // delay used as correctness evidence: the frame stays pending until flushed.
    await expect.poll(() => select.evaluate((el: any) => el.__pendingLifecycleAnimationFrames()), {
      timeout: 5000,
    }).toBeGreaterThan(0);

    // Record the deferred frame that is pending at the moment of keyboard
    // navigation. Under invariant 6 the newer navigation must supersede the
    // older deferred positioning; the deferred frame therefore either still
    // executes as a no-op (its generation check fails) OR is correctly
    // cancelled. Both are valid; overwriting the newer navigation is not.
    const pendingBeforeNavigation = await select.evaluate((el: any) => el.__pendingLifecycleAnimationFrames());
    expect(pendingBeforeNavigation).toBeGreaterThan(0);

    // Invariant 3: keyboard navigation establishes a newer active identity.
    await input.press('ArrowDown');
    const afterKeyboardMove = await select.evaluate((el: any) => ({
      activeIndex: el._state?.activeIndex,
      activeKey: el._engine?.state?.activeKey,
      ariaActiveDescendant: el._input.getAttribute('aria-activedescendant'),
    }));

    // Invariant 4: the deferred positioning executes or is correctly cancelled
    // but does not overwrite keyboard intent (Invariant 6). Flush held frames.
    const pendingAfterNavigation = await select.evaluate((el: any) => el.__pendingLifecycleAnimationFrames());
    const flushedFrames = await select.evaluate((el: any) => el.__flushLifecycleAnimationFrames());
    const afterDeferredScroll = await select.evaluate((el: any) => ({
      activeIndex: el._state?.activeIndex,
      activeKey: el._engine?.state?.activeKey,
      ariaActiveDescendant: el._input.getAttribute('aria-activedescendant'),
    }));
    await attachKeyboardDiagnostics(select);

    // Invariant 5: active key, active index and ARIA identity remain consistent.
    expect(afterKeyboardMove.activeIndex).toBe(1);
    expect(afterKeyboardMove.activeKey).toBe('banana');
    expect(afterKeyboardMove.ariaActiveDescendant).toBeTruthy();
    // Invariant 4 (disposition): the previously-pending deferred frame was
    // either executed on flush (frameCount > 0) or cancelled by the newer
    // navigation before flush (frameCount === 0 with the pending set already
    // drained, pendingAfterNavigation === 0). Pending must fully drain either
    // way so no orphan can fire later and overwrite newer intent.
    const deferredFrameDisposition = flushedFrames.frameCount > 0
      ? 'executed'
      : pendingAfterNavigation === 0 ? 'cancelled' : null;
    expect(['executed', 'cancelled']).toContain(deferredFrameDisposition);
    expect(flushedFrames.pendingCallbacks).toBe(0);
    // Invariant 6: older positioning work cannot overwrite newer navigation intent.
    expect(afterDeferredScroll).toEqual(afterKeyboardMove);

    // Continue navigation and confirm selection still uses the newer identity.
    await input.press('ArrowDown');
    await expect.poll(() => select.evaluate((el: any) => el._state?.activeIndex)).toBe(2);
    await input.press('Enter');
    await expect.poll(() => select.evaluate((el: any) => el._state?.selectedItems?.values().next().value?.label))
      .toBe('Cherry');
  });
  
  test('@all should close dropdown with Escape', async ({ page }) => {
    const select = page.locator('enhanced-select').first();
    
    // Open dropdown
    await openDropdown(select);
    
    // Verify it's open
    let isOpen = await select.evaluate((el: any) => el._state?.isOpen);
    expect(isOpen).toBe(true);
    
    // Press Escape
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    
    // Verify closed
    isOpen = await select.evaluate((el: any) => el._state?.isOpen);
    expect(isOpen).toBe(false);
  });
});
