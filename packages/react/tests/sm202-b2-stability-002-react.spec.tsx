/**
 * TL-SM202-B2-STABILITY-002 — Step B (diagnostic, NOT a permanent identity).
 *
 * Controlled React acceptance/rejection during an INCOMPLETE chunked render.
 * Uses the real React wrapper (`@smilodon/react` Select, source) driving the
 * real `enhanced-select` Core element in jsdom, with a deterministic frame
 * model for `requestAnimationFrame` (simulated rendering environment, not a
 * hosted browser certification).
 *
 * Environment: Vitest + jsdom. No production code is touched. Run with:
 *   npx vitest run --config packages/react/vitest.config.ts \
 *     packages/react/tests/sm202-b2-stability-002-react.spec.tsx
 */
import React, { useState } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Select, type SelectItem } from "../src/index";

const ITEM_COUNT = 450; // 6 chunks: 450 -> 80,160,240,320,400,450
const INITIAL_VALUE = "value-2";

function makeItems(): SelectItem[] {
  return Array.from({ length: ITEM_COUNT }, (_, i) => ({
    value: `value-${i}`,
    label: `Option ${i}`,
    disabled: i === 4,
  }));
}

/** Independent oracle: derived ONLY from externally supplied items + selected value. */
function expectedRowAria(index: number, selectedValue: string): { role: string; selected: string } {
  return { role: "option", selected: String(`value-${index}` === selectedValue) };
}

/**
 * The subset of the real `enhanced-select` host element this diagnostic uses.
 * Typing it (instead of `any`) keeps shadow-root queries generic-typeable and
 * makes the host contract explicit without touching production code.
 */
interface EnhancedSelectHost extends HTMLElement {
  readonly shadowRoot: ShadowRoot;
  getSelectedValues(): unknown[];
  open(): void;
}

function element(container: HTMLElement): EnhancedSelectHost {
  const el = container.querySelector("enhanced-select");
  if (!el) throw new Error("enhanced-select not rendered");
  return el as EnhancedSelectHost;
}

function optionRows(el: EnhancedSelectHost): HTMLElement[] {
  return Array.from(el.shadowRoot.querySelectorAll<HTMLElement>("[data-index]"));
}

function rowAt(el: EnhancedSelectHost, index: number): HTMLElement | null {
  return el.shadowRoot.querySelector<HTMLElement>(`[data-index="${index}"]`);
}

function ariaOf(row: HTMLElement): { role: string | null; selected: string | null; disabled: string | null } {
  return {
    role: row.getAttribute("role"),
    selected: row.getAttribute("aria-selected"),
    disabled: row.getAttribute("aria-disabled"),
  };
}

function selectedRows(el: EnhancedSelectHost): number[] {
  return optionRows(el)
    .filter((r) => r.getAttribute("aria-selected") === "true")
    .map((r) => Number(r.getAttribute("data-index")));
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("TL-SM202-B2-STABILITY-002 Step B — controlled React during incomplete chunk realization", () => {
  let originalRaf: typeof globalThis.requestAnimationFrame;
  let originalCancelRaf: typeof globalThis.cancelAnimationFrame;
  let nextFrame: Array<{ id: number; cb: FrameRequestCallback }>;
  let rafSeq: number;
  let cancelled: Set<number>;

  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  beforeEach(() => {
    nextFrame = [];
    rafSeq = 0;
    cancelled = new Set();
    originalRaf = globalThis.requestAnimationFrame;
    originalCancelRaf = globalThis.cancelAnimationFrame;
    // The polyfill installs native-stub functions; capture and replace both.
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafSeq += 1;
      nextFrame.push({ id: rafSeq, cb });
      return rafSeq;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => {
      cancelled.add(id);
    }) as typeof cancelAnimationFrame;
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  async function advanceOneFrame(): Promise<number> {
    const frame = nextFrame;
    nextFrame = [];
    let ran = 0;
    await act(async () => {
      for (const entry of frame) {
        if (cancelled.has(entry.id)) continue;
        entry.cb(0);
        ran += 1;
      }
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return ran;
  }

  async function advanceToCompletion(maxFrames = 40): Promise<number[]> {
    const sizes: number[] = [];
    let frames = 0;
    while (nextFrame.length > 0 && frames < maxFrames) {
      await advanceOneFrame();
      sizes.push(optionRows(element(document.body)).length);
      frames += 1;
    }
    return sizes;
  }

  function clickMountedRow(el: EnhancedSelectHost, index: number): void {
    const row = rowAt(el, index);
    if (!row) throw new Error(`row ${index} is not mounted`);
    act(() => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    });
  }

  function assertAllMountedRowsMatchOracle(el: EnhancedSelectHost, selectedValue: string, label: string): void {
    for (const row of optionRows(el)) {
      const index = Number(row.getAttribute("data-index"));
      const expected = expectedRowAria(index, selectedValue);
      const actual = ariaOf(row);
      if (actual.role !== expected.role || actual.selected !== expected.selected) {
        throw new Error(
          `${label}: index ${index} actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`,
        );
      }
    }
  }

  it("ACCEPTED controlled update during incomplete ranking: selection, event ownership, ARIA at intermediate and final boundaries", async () => {
    const onChange = vi.fn();
    let setValue: (v: string | number) => void = () => {};
    const items = makeItems();

    function Parent() {
      const [value, update] = useState<string | number>(INITIAL_VALUE);
      setValue = update;
      return (
        <Select
          items={items}
          value={value}
          virtualized
          selectionConfig={{ closeOnSelect: false }}
          onChange={(v) => {
            onChange(v);
            // Accept: commit the proposed value as the external controlled value.
            update(v as string | number);
          }}
        />
      );
    }

    const { container } = render(<Parent />);
    const el = element(container);
    // Initial controlled value applied to native.
    await flushMicrotasks();
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);

    act(() => el.open());
    await flushMicrotasks();

    // Incomplete: only chunk 1 (80) is mounted; remaining frames pending.
    expect(optionRows(el).length).toBe(80);
    expect(nextFrame.length).toBeGreaterThan(0);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "after first chunk");

    // Trigger a selection request against a row mounted in chunk 1, while the
    // rest of the list is not yet realized. Index 10 is in item range > initial
    // value but mounted; the parent accepts.
    clickMountedRow(el, 10);
    await flushMicrotasks();

    // Event ownership: exactly one onChange call, payload is the proposed value.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("value-10");

    // The controlled value was accepted; Core committed it and started a new
    // render cycle whose chunk 1 (80 rows) is mounted while the rest is pending.
    expect(el.getSelectedValues()).toEqual(["value-10"]);
    expect(optionRows(el).length).toBe(80);
    expect(nextFrame.length).toBeGreaterThan(0);
    assertAllMountedRowsMatchOracle(el, "value-10", "after accepted selection");

    // After an accepted controlled update the Core performs a fresh render
    // cycle; record the exact boundary after one frame and verify it is
    // consistent, not only the terminal state.
    const pendingAtAcceptance = nextFrame.length;
    const runOne = await advanceOneFrame();
    const rowsAfterOneFrame = optionRows(el).length;
    assertAllMountedRowsMatchOracle(el, "value-10", "after first frame post-acceptance");
    const sizes = [rowsAfterOneFrame, ...(await advanceToCompletion())];
    expect(sizes).toEqual([160, 240, 320, 400, 450]);
    expect(rowsAfterOneFrame).toBe(160);
    expect(runOne).toBeGreaterThan(0);
    expect(pendingAtAcceptance).toBeGreaterThan(0);
    expect(optionRows(el).length).toBe(ITEM_COUNT);

    // Final boundaries: selected identity, single selection, ARIA vs oracle.
    expect(el.getSelectedValues()).toEqual(["value-10"]);
    expect(selectedRows(el)).toEqual([10]);
    assertAllMountedRowsMatchOracle(el, "value-10", "terminal");
    expect(onChange).toHaveBeenCalledTimes(1);
    const disabledRow = rowAt(el, 4);
    const enabledRow = rowAt(el, 5);
    if (!disabledRow || !enabledRow) {
      throw new Error("expected rows 4 and 5 to be mounted after completion");
    }
    expect(disabledRow.getAttribute("aria-disabled")).toBe("true");
    expect(enabledRow.hasAttribute("aria-disabled")).toBe(false);
  });

  it("REJECTED controlled update during incomplete rendering: previous external value retained, unaccepted choice not kept, Core and React projections agree", async () => {
    const onChange = vi.fn();
    const items = makeItems();

    function Parent() {
      // Parent never updates `value`: every proposal is rejected.
      const [value] = useState<string | number>(INITIAL_VALUE);
      return (
        <Select
          items={items}
          value={value}
          virtualized
          selectionConfig={{ closeOnSelect: false }}
          onChange={(v) => onChange(v)}
        />
      );
    }

    const { container } = render(<Parent />);
    const el = element(container);
    await flushMicrotasks();
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);

    act(() => el.open());
    await flushMicrotasks();
    expect(optionRows(el).length).toBe(80);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "after first chunk");

    // Selection request during incomplete rendering; parent rejects.
    clickMountedRow(el, 10);
    await flushMicrotasks();

    // The proposal was forwarded once; the previous controlled value is restored.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("value-10");
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "after rejection reconciliation");

    // Continue to completion.
    await advanceToCompletion();
    expect(optionRows(el).length).toBe(ITEM_COUNT);

    // Unaccepted choice is NOT retained; final Core and React projections agree.
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);
    expect(selectedRows(el)).toEqual([2]);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "terminal");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("REJECTED controlled update with deferred parent decision (child value stable) converges", async () => {
    const onChange = vi.fn();
    const items = makeItems();
    function Parent() {
      const [value] = useState<string | number>(INITIAL_VALUE);
      return (
        <Select
          items={items}
          value={value}
          virtualized
          selectionConfig={{ closeOnSelect: false }}
          onChange={(v) => onChange(v)}
        />
      );
    }
    const { container } = render(<Parent />);
    const el = element(container);
    await flushMicrotasks();
    act(() => el.open());
    await flushMicrotasks();
    expect(optionRows(el).length).toBe(80);

    // Reject a request on a row near the end of chunk 1 boundary (index 79).
    clickMountedRow(el, 79);
    await flushMicrotasks();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("value-79");
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);

    await advanceOneFrame();
    expect(optionRows(el).length).toBe(160);
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "after one chunk post-rejection");

    await advanceToCompletion();
    expect(optionRows(el).length).toBe(ITEM_COUNT);
    expect(el.getSelectedValues()).toEqual([INITIAL_VALUE]);
    expect(selectedRows(el)).toEqual([2]);
    assertAllMountedRowsMatchOracle(el, INITIAL_VALUE, "terminal");
  });
});
