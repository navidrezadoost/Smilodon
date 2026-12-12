import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import type { ChangeEventDetail } from '../src/types';

/**
 * SM-201 — `change` event provenance.
 *
 * Core must describe *who* produced each `change` without the host inferring it
 * from the payload: `reason` for every emission, plus `operationId` when a
 * programmatic `setSelectedValues(values, { operationId })` completes — even
 * asynchronously after a server-side lookup. Superseded operations never emit.
 */

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestItem = { id: string; value: string; label: string; disabled?: boolean };

const makeItems = (): TestItem[] => [
  { id: 'a', value: 'APL', label: 'Apple' },
  { id: 'b', value: 'BAN', label: 'Banana' },
  { id: 'c', value: 'CHR', label: 'Cherry' },
];

function clickOption(select: EnhancedSelect, index: number): void {
  const option = select.shadowRoot?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  expect(option, `expected option at index ${index}`).toBeTruthy();
  option!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

function dispatchKey(select: EnhancedSelect, key: string): void {
  const input = select.shadowRoot?.querySelector<HTMLInputElement>('[part="input"]');
  expect(input).toBeTruthy();
  input!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function recordChanges(select: EnhancedSelect): ChangeEventDetail[] {
  const changes: ChangeEventDetail[] = [];
  select.addEventListener('change', (event) => changes.push((event as CustomEvent<ChangeEventDetail>).detail));
  return changes;
}

/** A promise plus its openers so a test can open a single gate deterministically. */
function makeGate(): {
  promise: Promise<void>;
  release: () => void;
} {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe('SM-201 change event provenance', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
  });

  it('pointer proposals carry reason=pointer and no operationId', async () => {
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    clickOption(select, 1);

    expect(changes.length).toBeGreaterThan(0);
    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('pointer');
    expect(detail.operationId).toBeUndefined();
    expect('operationId' in detail).toBe(false);
  });

  it('keyboard proposals carry reason=keyboard', async () => {
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    (select as any).open();
    dispatchKey(select, 'ArrowDown');
    dispatchKey(select, 'Enter');

    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('keyboard');
    expect(detail.operationId).toBeUndefined();
  });

  it('keyboard range and select-all carry reason=keyboard', async () => {
    select.updateConfig({ selection: { mode: 'multi' } });
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    (select as any)._selectRange?.(0, 1);
    expect(changes.at(-1)!.reason).toBe('keyboard');
    expect(changes.at(-1)!.operationId).toBeUndefined();

    (select as any)._selectAll?.();
    expect(changes.at(-1)!.reason).toBe('keyboard');
    expect(changes.at(-1)!.operationId).toBeUndefined();
  });

  it('removing a selected chip carries reason=pointer', async () => {
    select.updateConfig({ selection: { mode: 'multi' } });
    select.setItems(makeItems());
    await select.setSelectedValues(['APL']);
    const changes = recordChanges(select);

    (select as any)._handleOptionRemove?.(0);

    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('pointer');
    expect(detail.operationId).toBeUndefined();
  });

  it('local setSelectedValues carries reason=external-value-sync and the supplied operationId', async () => {
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    await select.setSelectedValues(['BAN'], { operationId: 'op-local-1' });

    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('external-value-sync');
    expect(detail.operationId).toBe('op-local-1');
  });

  it('local setSelectedValues without an operationId omits the field entirely', async () => {
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    await select.setSelectedValues(['BAN']);

    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('external-value-sync');
    expect('operationId' in detail).toBe(false);
  });

  it('clear() carries reason=programmatic', async () => {
    select.setItems(makeItems());
    await select.setSelectedValues(['APL']);
    const changes = recordChanges(select);

    select.clear();

    const detail = changes.at(-1)!;
    expect(detail.reason).toBe('programmatic');
    expect(detail.operationId).toBeUndefined();
  });

  it('server-side hydration carries the operationId through the async continuation', async () => {
    const gate = makeGate();
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: async (values) => {
          await gate.promise;
          return [{ value: values[0], label: String(values[0]) }];
        },
      },
    });
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    const pending = select.setSelectedValues(['BAN'], { operationId: 'op-async-1' });
    // Not yet settled: no change yet.
    expect(changes).toHaveLength(0);
    gate.release();
    await pending;

    const detail = changes.at(-1)!;
    expect(detail.selectedValues).toEqual(['BAN']);
    expect(detail.reason).toBe('external-value-sync');
    expect(detail.operationId).toBe('op-async-1');
  });

  it('a superseded async operation never emits its operationId', async () => {
    const first = makeGate();
    const second = makeGate();
    let call = 0;
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: async (values) => {
          call += 1;
          const gate = call === 1 ? first : second;
          await gate.promise;
          return [{ value: values[0], label: String(values[0]) }];
        },
      },
    });
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    const pendingA = select.setSelectedValues(['BAN'], { operationId: 'op-A' });
    const pendingB = select.setSelectedValues(['CHR'], { operationId: 'op-B' });

    // Complete the *newer* op first, then the superseded one.
    second.release();
    await pendingB;
    first.release();
    await pendingA;

    const opIds = changes.map((c) => c.operationId);
    expect(opIds).toEqual(['op-B']);
    expect(changes.at(-1)!.selectedValues).toEqual(['CHR']);
  });

  it('a disconnect invalidates an in-flight operation so it never emits', async () => {
    const gate = makeGate();
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: async (values) => {
          await gate.promise;
          return [{ value: values[0], label: String(values[0]) }];
        },
      },
    });
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    const pending = select.setSelectedValues(['BAN'], { operationId: 'op-gone' });
    select.remove();
    gate.release();
    await pending;

    expect(changes).toHaveLength(0);
  });

  it('a genuine proposal after an async operation keeps a reason but no operationId', async () => {
    const gate = makeGate();
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: async (values) => {
          await gate.promise;
          return [{ value: values[0], label: String(values[0]) }];
        },
      },
    });
    select.updateConfig({ selection: { mode: 'multi' } });
    select.setItems(makeItems());
    const changes = recordChanges(select);
    await Promise.resolve();

    const pending = select.setSelectedValues(['BAN'], { operationId: 'op-1' });
    gate.release();
    await pending;
    clickOption(select, 2);

    const proposal = changes.at(-1)!;
    expect(proposal.reason).toBe('pointer');
    expect(proposal.operationId).toBeUndefined();
  });
});
