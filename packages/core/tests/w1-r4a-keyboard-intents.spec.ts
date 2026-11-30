import { describe, it, expect } from 'vitest';
import {
  resolveKeyboardIntent,
  type KeyboardContext,
  type KeyboardDecision,
  type KeyboardModifiers,
} from '../src/components/enhanced/keyboard-intents.js';

/**
 * W1-R4A Step 7 — deterministic decision matrix for the pure keyboard-intent
 * interpreter. Expectations are written literally from the documented contract
 * (evidence/02-step3-matrix.md), independent of the implementation.
 *
 * These tests import the module directly and never touch the DOM.
 */

const NO_MODS: KeyboardModifiers = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

function ctx(overrides: Partial<KeyboardContext> = {}): KeyboardContext {
  return {
    key: 'x',
    modifiers: NO_MODS,
    enabled: true,
    isOpen: true,
    searchable: false,
    selectionMode: 'single',
    targetIsInput: false,
    tooltipVisible: false,
    ...overrides,
  };
}

const IGNORE: KeyboardDecision = { intent: null, preventDefault: false, stopPropagation: false };

describe('resolveKeyboardIntent — tooltip pre-guard & enabled', () => {
  it('Escape with visible tooltip dismisses tooltip, PD+SP, even when disabled', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Escape', tooltipVisible: true, enabled: false })))
      .toEqual({ intent: { type: 'dismiss-tooltip' }, preventDefault: true, stopPropagation: true });
  });

  it('disabled component ignores non-tooltip keys entirely', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'ArrowDown', enabled: false }))).toEqual(IGNORE);
    expect(resolveKeyboardIntent(ctx({ key: 'Enter', enabled: false }))).toEqual(IGNORE);
    expect(resolveKeyboardIntent(ctx({ key: 'Tab', enabled: false }))).toEqual(IGNORE);
  });
});

describe('resolveKeyboardIntent — open/close via arrows & activation', () => {
  it('ArrowDown closed => open, PD, no SP', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'ArrowDown', isOpen: false })))
      .toEqual({ intent: { type: 'open' }, preventDefault: true, stopPropagation: false });
  });
  it('ArrowDown open => move +1, PD', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'ArrowDown', isOpen: true })))
      .toEqual({ intent: { type: 'move', delta: 1 }, preventDefault: true, stopPropagation: false });
  });
  it('ArrowUp closed => open; open => move -1', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'ArrowUp', isOpen: false })).intent).toEqual({ type: 'open' });
    expect(resolveKeyboardIntent(ctx({ key: 'ArrowUp', isOpen: true })).intent).toEqual({ type: 'move', delta: -1 });
  });
  it('Enter open => activate (PD); closed => open', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Enter', isOpen: true })))
      .toEqual({ intent: { type: 'activate' }, preventDefault: true, stopPropagation: false });
    expect(resolveKeyboardIntent(ctx({ key: 'Enter', isOpen: false })).intent).toEqual({ type: 'open' });
  });
});

describe('resolveKeyboardIntent — Home/End/Page* (PD preserved even when closed)', () => {
  it('Home open => boundary first (PD)', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Home', isOpen: true })))
      .toEqual({ intent: { type: 'boundary', boundary: 'first' }, preventDefault: true, stopPropagation: false });
  });
  it('End open => boundary last (PD)', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'End', isOpen: true })).intent).toEqual({ type: 'boundary', boundary: 'last' });
  });
  it('PageDown open => move +10; PageUp open => move -10', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'PageDown', isOpen: true })).intent).toEqual({ type: 'move', delta: 10 });
    expect(resolveKeyboardIntent(ctx({ key: 'PageUp', isOpen: true })).intent).toEqual({ type: 'move', delta: -10 });
  });
  it('Home/End/Page* CLOSED => intent none BUT preventDefault=true (baseline parity)', () => {
    for (const key of ['Home', 'End', 'PageDown', 'PageUp']) {
      expect(resolveKeyboardIntent(ctx({ key, isOpen: false })))
        .toEqual({ intent: { type: 'none' }, preventDefault: true, stopPropagation: false });
    }
  });
});

describe('resolveKeyboardIntent — Space (native insertion contract)', () => {
  it('Space in searchable input => native-space, PD=false, SP=true', () => {
    expect(resolveKeyboardIntent(ctx({ key: ' ', searchable: true, targetIsInput: true, isOpen: true })))
      .toEqual({ intent: { type: 'native-space' }, preventDefault: false, stopPropagation: true });
  });
  it('Space in searchable but target NOT input => activate/open (PD)', () => {
    expect(resolveKeyboardIntent(ctx({ key: ' ', searchable: true, targetIsInput: false, isOpen: true })))
      .toEqual({ intent: { type: 'activate' }, preventDefault: true, stopPropagation: false });
  });
  it('Space non-searchable open => activate; closed => open (PD)', () => {
    expect(resolveKeyboardIntent(ctx({ key: ' ', searchable: false, isOpen: true })).intent).toEqual({ type: 'activate' });
    expect(resolveKeyboardIntent(ctx({ key: ' ', searchable: false, isOpen: false })).intent).toEqual({ type: 'open' });
  });
});

describe('resolveKeyboardIntent — Escape / Tab', () => {
  it('Escape (no tooltip) => close-escape, PD only', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Escape', tooltipVisible: false, isOpen: true })))
      .toEqual({ intent: { type: 'close-escape' }, preventDefault: true, stopPropagation: false });
  });
  it('Tab open => close-tab, NO PD (native traversal)', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Tab', isOpen: true })))
      .toEqual({ intent: { type: 'close-tab' }, preventDefault: false, stopPropagation: false });
  });
  it('Tab closed => none, no PD', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Tab', isOpen: false }))).toEqual(IGNORE);
  });
});

describe('resolveKeyboardIntent — Ctrl/Cmd+A select-all gating', () => {
  it('Ctrl+A multi non-searchable => select-all (PD)', () => {
    expect(resolveKeyboardIntent(ctx({
      key: 'a', selectionMode: 'multi', searchable: false,
      modifiers: { ...NO_MODS, ctrlKey: true },
    }))).toEqual({ intent: { type: 'select-all' }, preventDefault: true, stopPropagation: false });
  });
  it('Meta+A multi non-searchable => select-all; uppercase A too', () => {
    expect(resolveKeyboardIntent(ctx({
      key: 'A', selectionMode: 'multi', modifiers: { ...NO_MODS, metaKey: true },
    })).intent).toEqual({ type: 'select-all' });
  });
  it('Ctrl+A single => none', () => {
    expect(resolveKeyboardIntent(ctx({
      key: 'a', selectionMode: 'single', modifiers: { ...NO_MODS, ctrlKey: true },
    }))).toEqual(IGNORE);
  });
  it('Ctrl+A searchable => none', () => {
    expect(resolveKeyboardIntent(ctx({
      key: 'a', selectionMode: 'multi', searchable: true, modifiers: { ...NO_MODS, ctrlKey: true },
    }))).toEqual(IGNORE);
  });
  it('Ctrl+Alt+A => none (alt disqualifies)', () => {
    expect(resolveKeyboardIntent(ctx({
      key: 'a', selectionMode: 'multi', modifiers: { ...NO_MODS, ctrlKey: true, altKey: true },
    }))).toEqual(IGNORE);
  });
});

describe('resolveKeyboardIntent — type-ahead gating', () => {
  it('plain printable char => type-ahead (no PD/SP)', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'b' })))
      .toEqual({ intent: { type: 'type-ahead', char: 'b' }, preventDefault: false, stopPropagation: false });
  });
  it('modified printable char (ctrl/alt/meta) => none', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'b', modifiers: { ...NO_MODS, ctrlKey: true } }))).toEqual(IGNORE);
    expect(resolveKeyboardIntent(ctx({ key: 'b', modifiers: { ...NO_MODS, altKey: true } }))).toEqual(IGNORE);
    expect(resolveKeyboardIntent(ctx({ key: 'b', modifiers: { ...NO_MODS, metaKey: true } }))).toEqual(IGNORE);
  });
  it('shifted printable char is still type-ahead (shift is allowed)', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'B', modifiers: { ...NO_MODS, shiftKey: true } })).intent)
      .toEqual({ type: 'type-ahead', char: 'B' });
  });
  it('multi-character non-special key => none', () => {
    expect(resolveKeyboardIntent(ctx({ key: 'Shift' }))).toEqual(IGNORE);
    expect(resolveKeyboardIntent(ctx({ key: 'F1' }))).toEqual(IGNORE);
  });
});

describe('resolveKeyboardIntent — determinism', () => {
  it('identical inputs yield identical decisions', () => {
    const input = ctx({ key: 'ArrowDown', isOpen: true });
    expect(resolveKeyboardIntent(input)).toEqual(resolveKeyboardIntent(input));
  });
  it('does not mutate the context object', () => {
    const input = ctx({ key: 'Home', isOpen: true });
    const snapshot = JSON.stringify(input);
    resolveKeyboardIntent(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
