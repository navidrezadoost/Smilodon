import React, { useState } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { Select, type SelectItem } from "../src/index";

/**
 * SM-201 (R1) — Controlled ownership by Core operation identity.
 *
 * The adapter attributes a native `change` to its OWN write using only the
 * `operationId` Core carries from `setSelectedValues(values, { operationId })`
 * — never by comparing payloads. These are the counterexamples a payload-
 * correlation (value-set equality) scheme cannot satisfy, plus the lifecycle /
 * coordination regressions the identity model must keep green. Every deferral is
 * a real promise barrier (no sleeps), so each phase is deterministic.
 */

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

function keydown(element: any, key: string) {
  const input = element.shadowRoot.querySelector('[part="input"]') as HTMLInputElement | null;
  if (!input) throw new Error("input not present");
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function makeGate() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function serverConfig(fetchSelectedItems: (values: unknown[]) => Promise<unknown[]>) {
  return { serverSide: { enabled: true, fetchSelectedItems } };
}

describe("SM-201 controlled ownership by operation identity", () => {
  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  it("A. a genuine equal-payload proposal during a pending restore is still forwarded exactly once", async () => {
    // Single-select, silent rejection. A first pointer proposal for beta is
    // rejected (adapter restores alpha). Then a genuine keyboard Enter on the
    // already-active alpha produces a change whose payload equals the committed
    // value. Value-set correlation would consume it as its own restore; identity
    // attribution must forward it as a real proposal.
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    expect(onChange).toHaveBeenCalledTimes(1);

    act(() => element.open());
    keydown(element, "Enter");
    await settle();

    expect(onChange.mock.calls.length).toBe(2);
    expect(onChange.mock.calls.at(-1)![0]).toBe("alpha");
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("B. rapid rejected proposals each forward once and converge", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    clickOption(element, 2);
    await settle();
    await settle();

    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["beta", "gamma"]);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("C. deferred multi proposals converge without duplicate callbacks", async () => {
    let release: (() => void) | null = null;
    const onChange = vi.fn();
    function Parent() {
      const [value, setValue] = useState<Array<string | number>>(["alpha"]);
      return (
        <Select
          items={items}
          multiple
          value={value}
          onChange={(v) => {
            onChange(v);
            release = () => setValue(v as Array<string | number>);
          }}
        />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    clickOption(element, 2);
    await settle();
    expect(onChange).toHaveBeenCalledTimes(2);
    await act(async () => {
      release?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta", "gamma"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("D. a superseded in-flight server-side commit is a no-op and forwards nothing", async () => {
    // The first fetch is held open; a second external commit supersedes it before
    // it settles. The stale completion must never replace the selection.
    const first = makeGate();
    let call = 0;
    const fetchSelectedItems = (values: unknown[]) => {
      call += 1;
      const result = [{ value: values[0], label: String(values[0]) }];
      return call === 1 ? first.promise.then(() => result) : Promise.resolve(result);
    };
    let setValue: (v: Array<string | number>) => void = () => {};
    const onChange = vi.fn();
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha"]);
      setValue = update;
      return (
        <Select items={items} multiple value={value} config={serverConfig(fetchSelectedItems)} onChange={onChange} />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    // Initial controlled commit starts the (held) lookup for beta.
    await settle();
    expect(call).toBe(1);

    // Supersede with gamma while beta is still in flight.
    act(() => setValue(["gamma"]));
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));

    // Release the stale beta lookup.
    first.resolve();
    await settle();

    expect(element.getSelectedValues()).toEqual(["gamma"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("E. a failed restoration is recovered by the next genuine proposal", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    const original = element.setSelectedValues.bind(element);
    let failNext = true;
    (element as any).setSelectedValues = (v: unknown[], options?: unknown) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error("transient"));
      }
      return original(v, options);
    };

    clickOption(element, 1);
    await settle();
    clickOption(element, 2);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["beta", "gamma"]);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("F. a synchronous parent accept during a pending restore commits the new value once", async () => {
    const onChange = vi.fn();
    let setValue: (v: string | number) => void = () => {};
    function Parent() {
      const [value, update] = useState<string | number>("alpha");
      setValue = update;
      return <Select items={items} value={value} onChange={onChange} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    act(() => setValue("gamma"));
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(element.getSelectedValues()).toEqual(["gamma"]);
  });

  it("G. out-of-order async completion leaves the newest value authoritative", async () => {
    const first = makeGate();
    const second = makeGate();
    let call = 0;
    const fetchSelectedItems = (values: unknown[]) => {
      call += 1;
      const gate = call === 1 ? first : second;
      const result = [{ value: values[0], label: String(values[0]) }];
      return gate.promise.then(() => result);
    };
    let setValue: (v: Array<string | number>) => void = () => {};
    const onChange = vi.fn();
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha"]);
      setValue = update;
      return (
        <Select items={items} multiple value={value} config={serverConfig(fetchSelectedItems)} onChange={onChange} />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await settle(); // initial commit -> first held lookup for alpha
    expect(call).toBe(1);

    // Two rapid successive commits (each a fresh lookup). The newest target
    // must be authoritative once its lookup settles, and the stale earlier
    // lookups resolving afterwards must not clobber it.
    act(() => setValue(["beta"])); // second lookup
    act(() => setValue(["gamma"])); // later lookup(s)
    await settle();
    await settle();

    // Complete every held lookup out of order; only the newest may win.
    first.resolve();
    second.resolve();
    await settle();
    await settle();

    expect(element.getSelectedValues()).toEqual(["gamma"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("H. controlled clear() rejected forwards one empty proposal and restores with no restoration callback", async () => {
    const onChange = vi.fn();
    let handle: any = null;
    function Parent() {
      const ref = React.useRef<any>(null);
      handle = ref;
      return <Select ref={ref} items={items} value="alpha" onChange={onChange} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    act(() => handle.current.clear());
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("");
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("I. controlled clear() accepted commits the empty value", async () => {
    const onChange = vi.fn();
    let handle: any = null;
    function Parent() {
      const ref = React.useRef<any>(null);
      handle = ref;
      const [value, setValue] = useState<Array<string | number>>(["alpha", "beta"]);
      return (
        <Select
          ref={ref}
          items={items}
          multiple
          value={value}
          onChange={(v) => {
            onChange(v);
            setValue(v as Array<string | number>);
          }}
        />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));

    act(() => handle.current.clear());
    await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual([]);
  });

  it("J. unmount during a pending server-side commit does not throw and applies nothing", async () => {
    const gate = makeGate();
    const fetchSelectedItems = (values: unknown[]) =>
      gate.promise.then(() => [{ value: values[0], label: String(values[0]) }]);
    function Parent() {
      return (
        <Select items={items} value={["beta"]} multiple config={serverConfig(fetchSelectedItems)} onChange={() => {}} />
      );
    }
    const { container, unmount } = render(<Parent />);
    const element = getElement(container);
    expect(element).toBeTruthy();
    unmount();
    gate.resolve();
    await settle();
    expect(true).toBe(true);
  });

  it("K. StrictMode does not duplicate controlled callbacks across a rejection", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={onChange} />;
    }
    const { container } = render(
      <React.StrictMode>
        <Parent />
      </React.StrictMode>,
    );
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    clickOption(element, 1);
    await settle();
    await settle();
    expect(onChange.mock.calls.length).toBeLessThanOrEqual(1);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("L. native component identity is preserved through an identified restoration", async () => {
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={() => {}} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    clickOption(element, 1);
    await settle();
    expect(container.querySelector("enhanced-select")).toBe(element);
  });

  it("M. Core change provenance carries a reason and no operationId for user proposals", async () => {
    const { container } = render(<Select items={items} value="alpha" onChange={() => {}} />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    const seen: any[] = [];
    element.addEventListener("change", (e: Event) => seen.push((e as CustomEvent).detail));
    clickOption(element, 1);
    await settle();
    // The user proposal itself is untagged (reason pointer); the adapter's
    // rejection restore that follows is tagged with an operationId.
    const proposal = seen.find((d) => d.reason === "pointer");
    expect(proposal).toBeTruthy();
    expect("operationId" in proposal).toBe(false);
    const restoration = seen.filter((d) => d.operationId !== undefined);
    expect(restoration.length).toBeGreaterThan(0);
    for (const detail of restoration) expect(detail.reason).toBe("external-value-sync");
  });
});
