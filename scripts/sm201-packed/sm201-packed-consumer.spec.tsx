/**
 * SM-201 Step 9 — Packed-candidate behavioral qualification.
 *
 * This spec is copied into an ISOLATED consumer project that installs the
 * packed `@smilodon/core` and `@smilodon/react` tarballs (no workspace, no
 * source aliasing). It drives the eight Issue #201 controlled-ownership
 * scenarios against the PUBLISHED API surface only. It must pass against the
 * candidate archives and fail (the three bug signatures) against the published
 * baseline archives.
 *
 * The driver `scripts/sm201-packed/run.mjs` writes this file into the isolated
 * project and reports the pass/fail count, so the same body demonstrates both
 * fail-before (published) and pass-after (candidate).
 */
import React, { useState } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Select, type SelectItem } from "@smilodon/react";

const items: SelectItem[] = [
  { value: "alpha", label: "Alpha" },
  { value: "beta", label: "Beta" },
  { value: "gamma", label: "Gamma" },
];

function getElement(container: HTMLElement) {
  const element = container.querySelector("enhanced-select") as any;
  if (!element) throw new Error("enhanced-select not rendered");
  return element;
}

function clickOption(element: any, index: number) {
  const option = element.shadowRoot.querySelector(`[data-index="${index}"]`) as HTMLElement | null;
  if (!option) throw new Error(`option ${index} not present`);
  act(() => {
    option.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  });
}

function removeChip(element: any, index: number) {
  const chip = element.shadowRoot.querySelectorAll(".selection-badge")[index] as HTMLElement | null;
  if (!chip) throw new Error(`chip ${index} not present`);
  const button = chip.querySelector("[part='remove-button'], button, [role='button']") as HTMLElement | null;
  act(() => {
    (button ?? chip).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  });
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("SM-201 packed candidate — controlled ownership (Issue #201)", () => {
  it("1. silent rejection restores the committed value", async () => {
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    clickOption(element, 1);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("2. equal-payload genuine proposal is forwarded exactly once", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    clickOption(element, 0);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("3. superseded controlled commit does not diverge", async () => {
    const onChange = vi.fn();
    let setValue!: (v: string) => void;
    function Parent() {
      const [value, update] = useState<string>("alpha");
      setValue = update;
      return <Select items={items} value={value} onChange={onChange} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    act(() => setValue("gamma"));
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
    await settle();
    expect(element.getSelectedValues()).toEqual(["gamma"]);
  });

  it("4. controlled imperative clear is rejected -> restores, forwards one empty proposal", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    act(() => element.clear());
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("");
    await settle();
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("5. controlled imperative clear is accepted -> commits empty", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value, update] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => { onChange(v); update(v as string | number); }} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    act(() => element.clear());
    await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
    await settle();
    expect(element.getSelectedValues()).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("6. multiple rejected addition restores committed set", async () => {
    const multiItems: SelectItem[] = [
      { value: "m1", label: "M1" },
      { value: "m2", label: "M2" },
      { value: "m3", label: "M3" },
    ];
    function Parent() {
      const [value] = useState<Array<string | number>>(["m1", "m2"]);
      return <Select items={multiItems} value={value} multiple />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["m1", "m2"]));
    clickOption(element, 2);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["m1", "m2"]));
    await settle();
    expect(element.getSelectedValues()).toEqual(["m1", "m2"]);
  });

  it("7. multiple accepted addition commits the new set", async () => {
    const multiItems: SelectItem[] = [
      { value: "m1", label: "M1" },
      { value: "m2", label: "M2" },
      { value: "m3", label: "M3" },
    ];
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["m1"]);
      return <Select items={multiItems} value={value} multiple onChange={(v) => update(v as Array<string | number>)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["m1"]));
    clickOption(element, 1);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["m1", "m2"]));
    await settle();
    expect(element.getSelectedValues()).toEqual(["m1", "m2"]);
  });

  it("8. multiple rejected chip removal restores committed set", async () => {
    const multiItems: SelectItem[] = [
      { value: "m1", label: "M1" },
      { value: "m2", label: "M2" },
      { value: "m3", label: "M3" },
    ];
    function Parent() {
      const [value] = useState<Array<string | number>>(["m1", "m2"]);
      return <Select items={multiItems} value={value} multiple />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["m1", "m2"]));
    removeChip(element, 0);
    await settle();
    expect([...element.getSelectedValues()].sort()).toEqual(["m1", "m2"]);
  });
});
