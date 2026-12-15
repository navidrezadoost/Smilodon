/**
 * TL-SM202-B2-STABILITY-002 — Step A experiment (diagnostic, NOT a permanent identity).
 *
 * Reconciles the Scenario 8 observation (external ARIA drift on an already
 * mounted row) with the actual B2 predecessor. This single file is written to
 * be executed unchanged against BOTH revisions:
 *
 *   pre-B2  : c5e8d0ed020119906fae7f470f326e395d9893e5 (PR #229 merge; chunked
 *             path performed a full-container `_syncRenderedOptionAccessibility()`
 *             after every appended chunk)
 *   post-B2 : 56e65bcb0a67c06bf8aec676e98cd269b5d08262 (current verified main;
 *             chunked path syncs only the chunk's newly appended targets, no
 *             terminal full re-scan on that path)
 *
 * Deterministic sequence (identical on both revisions):
 *   1. Mount more than 300 flat options.
 *   2. Allow the first chunk (80 rows) to mount.
 *   3. Externally mutate `aria-selected` and `role` on an already-mounted row
 *      (index 10) that has never been synced as "selected".
 *   4. Advance EXACTLY ONE additional rendering chunk (one controlled frame).
 *   5. Inspect the mutated row.
 *   6. Continue to completion and inspect it again.
 *
 * The test asserts the sequence mechanics (chunk boundaries, the exact mutation
 * applied) and records the observed value of the mutated row at step 5 and
 * step 6. It does not assert the drift outcome, because the outcome is the
 * measurement. Run with:
 *   npx vitest run --config packages/core/vitest.config.ts \
 *     packages/core/tests/sm202-b2-stability-002-experiment.spec.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type Item = { value: string; label: string; disabled?: boolean };

function makeItems(count: number): Item[] {
  return Array.from({ length: count }, (_, i) => ({
    value: `value-${i}`,
    label: `Option ${i}`,
    disabled: i === 4,
  }));
}

function rows(select: EnhancedSelect): HTMLElement[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[data-index]'));
}

function row(select: EnhancedSelect, index: number): HTMLElement {
  const el = select.shadowRoot!.querySelector<HTMLElement>(`[data-index="${index}"]`);
  if (!el) throw new Error(`row ${index} not mounted`);
  return el;
}

function snapshot(el: HTMLElement): { role: string | null; ariaSelected: string | null; ariaDisabled: string | null } {
  return {
    role: el.getAttribute('role'),
    ariaSelected: el.getAttribute('aria-selected'),
    ariaDisabled: el.getAttribute('aria-disabled'),
  };
}

describe('TL-SM202-B2-STABILITY-002 Step A — external ARIA drift, pre-B2 vs post-B2', () => {
  let select: EnhancedSelect;
  let originalRaf: typeof globalThis.requestAnimationFrame;
  let originalCancelRaf: typeof globalThis.cancelAnimationFrame;
  let nextFrame: Array<{ id: number; cb: FrameRequestCallback }>;
  let rafSeq: number;
  let cancelled: Set<number>;

  beforeEach(() => {
    nextFrame = [];
    rafSeq = 0;
    cancelled = new Set();
    originalRaf = globalThis.requestAnimationFrame;
    originalCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafSeq += 1;
      nextFrame.push({ id: rafSeq, cb });
      return rafSeq;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => {
      cancelled.add(id);
    }) as typeof cancelAnimationFrame;
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  /** Advance exactly one browser frame (callbacks queued before this call only). */
  function advanceOneFrame(): number {
    const frame = nextFrame;
    nextFrame = [];
    let ran = 0;
    for (const entry of frame) {
      if (cancelled.has(entry.id)) continue;
      entry.cb(0);
      ran += 1;
    }
    return ran;
  }

  function advanceToCompletion(maxFrames = 40): number[] {
    const sizes: number[] = [];
    let frames = 0;
    while (nextFrame.length > 0 && frames < maxFrames) {
      advanceOneFrame();
      sizes.push(rows(select).length);
      frames += 1;
    }
    return sizes;
  }

  it('records the mutated row after exactly one later chunk and at completion', async () => {
    // Step 1 + 2: >300 flat options; first chunk mounts synchronously on open.
    select.setItems(makeItems(400));
    select.open();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(rows(select).length).toBe(80);
    expect(nextFrame.length).toBeGreaterThan(0);

    // Step 3: mutate an already-mounted, already-synced row (index 10).
    const target = row(select, 10);
    const beforeMutation = snapshot(target);
    expect(beforeMutation).toEqual({ role: 'option', ariaSelected: 'false', ariaDisabled: null });

    target.setAttribute('aria-selected', 'true');
    target.removeAttribute('role');
    const afterMutation = snapshot(target);
    expect(afterMutation).toEqual({ role: null, ariaSelected: 'true', ariaDisabled: null });

    // Step 4 + 5: advance exactly one additional rendering chunk.
    const framesRan = advanceOneFrame();
    expect(framesRan).toBeGreaterThan(0);
    expect(rows(select).length).toBe(160);
    // Same node is still mounted at the same position.
    expect(row(select, 10)).toBe(target);
    const afterOneChunk = snapshot(target);

    // Step 6: continue to completion and inspect again.
    const sizes = advanceToCompletion();
    expect(rows(select).length).toBe(400);
    expect(row(select, 10)).toBe(target);
    const afterCompletion = snapshot(target);

    // The unmutated neighbour in the SAME first chunk, and a row from the
    // second chunk, are the controls: they must carry the canonical ARIA on
    // both revisions (the mutation is scoped to one row).
    const neighbour = snapshot(row(select, 11));
    const secondChunkRow = snapshot(row(select, 81));
    expect(neighbour).toEqual({ role: 'option', ariaSelected: 'false', ariaDisabled: null });
    expect(secondChunkRow).toEqual({ role: 'option', ariaSelected: 'false', ariaDisabled: null });

    // eslint-disable-next-line no-console
    console.log(
      'STABILITY-002-STEP-A-RESULT ' +
        JSON.stringify({
          mountedAfterFirstChunk: 80,
          framesAfterMutation: sizes,
          afterOneChunk,
          afterCompletion,
          neighbour,
          secondChunkRow,
        }),
    );
  });

  it('records the same sequence with a role-only mutation and an aria-selected-only mutation', async () => {
    select.setItems(makeItems(400));
    select.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rows(select).length).toBe(80);

    const roleOnly = row(select, 20);
    roleOnly.removeAttribute('role');
    const selectedOnly = row(select, 30);
    selectedOnly.setAttribute('aria-selected', 'true');

    advanceOneFrame();
    expect(rows(select).length).toBe(160);
    const afterOneChunk = {
      roleOnly: snapshot(roleOnly),
      selectedOnly: snapshot(selectedOnly),
    };

    advanceToCompletion();
    expect(rows(select).length).toBe(400);
    const afterCompletion = {
      roleOnly: snapshot(roleOnly),
      selectedOnly: snapshot(selectedOnly),
    };

    // eslint-disable-next-line no-console
    console.log(
      'STABILITY-002-STEP-A-VARIANTS ' + JSON.stringify({ afterOneChunk, afterCompletion }),
    );
  });
});
