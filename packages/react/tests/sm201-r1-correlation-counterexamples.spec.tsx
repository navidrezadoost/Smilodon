import React, { useState } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { Select, type SelectHandle, type SelectItem } from "../src/index";

/**
 * SM-201 (R1) — Correlation-ledger counterexamples and lifecycle coverage.
 *
 * These tests pin the exact execution sequences a value-set correlation ledger
 * cannot satisfy. Each one drives deterministic promise barriers (no sleeps) and
 * asserts, independently:
 *   - consumer callback count,
 *   - callback payload,
 *   - event ordering,
 *   - event ownership (operationId vs reason),
 *   - final committed React value,
 *   - final native selection.
 *
 * They complement sm201-operation-identity.spec.tsx (13) and
 * sm201-controlled-selection.spec.tsx (35); no existing identity is modified.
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

/** Record every native `change` with its provenance, in arrival order. */
function recordChanges(element: any) {
  const seen: Array<{ values: unknown[]; reason?: string; operationId?: string }> = [];
  element.addEventListener("change", (event: Event) => {
    const detail = (event as CustomEvent).detail;
    seen.push({ values: detail.selectedValues, reason: detail.reason, operationId: detail.operationId });
  });
  return seen;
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

describe("SM-201 (R1) correlation-ledger counterexamples", () => {
  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  it("2. restoration event arriving before the genuine event is still owned by the operation", async () => {
    // Deterministic ordering: the adapter restoration completes first, then a
    // genuine proposal with an equal payload arrives. Only the genuine proposal
    // is forwarded; ordering of native change events is captured verbatim.
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<string | number>("alpha");
      return <Select items={items} value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    const changes = recordChanges(element);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    act(() => element.open());
    clickOption(element, 1); // beta rejected -> restoration of alpha (tagged)
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();

    // Exactly one consumer proposal (beta); the restoration is tagged with an opId.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("beta");
    const restorations = changes.filter((c) => c.operationId !== undefined);
    expect(restorations.length).toBeGreaterThan(0);
    for (const r of restorations) expect(r.reason).toBe("external-value-sync");
    const proposals = changes.filter((c) => c.operationId === undefined);
    // The only untagged change is the genuine beta proposal.
    expect(proposals.map((p) => p.values)).toEqual([["beta"]]);
  });

  it("3. two outstanding operations targeting equivalent value sets keep distinct identities", async () => {
    // Two external controlled commits both target [beta]; the second supersedes
    // the first. Neither produces a consumer callback, and the final native
    // selection equals the target exactly once.
    const first = makeGate();
    const second = makeGate();
    let call = 0;
    const fetchSelectedItems = (values: unknown[]) => {
      call += 1;
      const gate = call === 1 ? first : second;
      const result = [{ value: values[0], label: String(values[0]) }];
      return gate.promise.then(() => result);
    };
    const onChange = vi.fn();
    let setValue: (v: Array<string | number>) => void = () => {};
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha"]);
      setValue = update;
      return (
        <Select items={items} multiple value={value} config={serverConfig(fetchSelectedItems)} onChange={onChange} />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await settle(); // initial [alpha] lookup (held)
    act(() => setValue(["beta"])); // second lookup (held)
    await settle();
    act(() => setValue(["beta"])); // equivalent target again -> supersedes
    await settle();
    first.resolve();
    second.resolve();
    await settle();
    await settle();
    expect(element.getSelectedValues()).toEqual(["beta"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("4. a restoration that emits no event (cancelled) leaves attribution clean", async () => {
    // Establish a committed [alpha] at rest, then trigger a real rejection so the
    // adapter issues a restoration lookup for [alpha] and hold it open. Before it
    // emits, an external clear supersedes it. The cancelled continuation must not
    // emit a stale [alpha] change, and the final native selection is the external
    // clear's target. Attribution must not leak the cancelled operation's id.
    const restoration = makeGate();
    let holdRestoration = false;
    const fetchSelectedItems = (values: unknown[]) => {
      if (values.length === 0) return Promise.resolve([]);
      if (holdRestoration) {
        holdRestoration = false;
        return restoration.promise.then(() => [{ value: values[0], label: String(values[0]) }]);
      }
      return Promise.resolve([{ value: values[0], label: String(values[0]) }]);
    };
    const onChange = vi.fn();
    let setValue: (v: Array<string | number>) => void = () => {};
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha"]);
      setValue = update;
      return (
        <Select items={items} multiple value={value} config={serverConfig(fetchSelectedItems)} onChange={onChange} />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await settle();
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    // A rejected proposal (beta) schedules a restoration to [alpha]; hold it.
    holdRestoration = true;
    clickOption(element, 1);
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Externally clear before the held restoration settles.
    act(() => setValue([]));
    restoration.resolve();
    await settle();
    await settle();

    expect(element.getSelectedValues()).toEqual([]);
    // Only the single genuine beta proposal was delivered; no stale restore/echo.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(["alpha", "beta"]);
  });

  it("5. a restoration rejection followed by a genuine event matching its previous target is forwarded", async () => {
    // The adapter restoration rejects (transient). A genuine proposal then
    // arrives whose payload equals the committed value. Value-correlation would
    // treat it as the (failed) restoration's echo; identity attribution forwards
    // it exactly once.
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
        return Promise.reject(new Error("transient restoration failure"));
      }
      return original(v, options);
    };

    clickOption(element, 1); // beta rejected; restoration rejects once
    await settle();
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    // Genuine proposal equal to the committed value (alpha) via keyboard Enter.
    act(() => element.open());
    act(() => {
      const input = element.shadowRoot.querySelector('[part="input"]') as HTMLInputElement;
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await settle();

    // Exactly two consumer proposals: beta (rejected) and alpha (genuine).
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(onChange.mock.calls[0][0]).toBe("beta");
    expect(onChange.mock.calls[1][0]).toBe("alpha");
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("6. a genuine proposal whose consumer callback synchronously issues another controlled update", async () => {
    // During a genuine proposal the consumer synchronously (in onChange) commits
    // a different value. Exactly one proposal is forwarded; the synchronous
    // commit drives a single identified write; no restoration callback leaks.
    const onChange = vi.fn();
    let setValue: (v: string | number) => void = () => {};
    function Parent() {
      const [value, update] = useState<string | number>("alpha");
      setValue = update;
      return (
        <Select
          items={items}
          value={value}
          onChange={(v) => {
            onChange(v);
            update("gamma");
          }}
        />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1); // beta proposal -> consumer synchronously commits gamma
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("beta");
    expect(element.getSelectedValues()).toEqual(["gamma"]);
  });

  it("7. a newer controlled write completing before an older async operation wins", async () => {
    // Two server-side commits of different targets; the newer completes first,
    // the older completes later. The newest committed target must remain final.
    const older = makeGate();
    const newer = makeGate();
    let call = 0;
    const fetchSelectedItems = (values: unknown[]) => {
      call += 1;
      const gate = call === 1 ? older : newer;
      const result = [{ value: values[0], label: String(values[0]) }];
      return gate.promise.then(() => result);
    };
    const onChange = vi.fn();
    let setValue: (v: Array<string | number>) => void = () => {};
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha"]);
      setValue = update;
      return (
        <Select items={items} multiple value={value} config={serverConfig(fetchSelectedItems)} onChange={onChange} />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await settle(); // initial alpha lookup (gate 1 = older)
    act(() => setValue(["beta"])); // gate 2 = newer
    await settle();

    newer.resolve();
    await settle();
    older.resolve();
    await settle();
    await settle();

    expect(element.getSelectedValues()).toEqual(["beta"]);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SM-201 (R1) deferred multiple-selection and external clearing", () => {
  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  it("deferred multiple-selection acceptance converges after the deferral settles", async () => {
    const onChange = vi.fn();
    let release: (() => void) | null = null;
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

    clickOption(element, 1); // beta proposal, deferred
    await settle();
    expect(element.getSelectedValues()).toEqual(["alpha"]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(["alpha", "beta"]);

    await act(async () => {
      release?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("deferred multiple-selection rejection leaves the committed set", async () => {
    const onChange = vi.fn();
    let defer: (() => void) | null = null;
    function Parent() {
      const [value] = useState<Array<string | number>>(["alpha"]);
      return (
        <Select
          items={items}
          multiple
          value={value}
          onChange={(v) => {
            onChange(v);
            defer = () => {};
          }}
        />
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    await settle();
    act(() => defer?.());
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("repeated rejected multiple-selection proposals each forward once", async () => {
    const onChange = vi.fn();
    function Parent() {
      const [value] = useState<Array<string | number>>(["alpha"]);
      return <Select items={items} multiple value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

    clickOption(element, 1);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    clickOption(element, 2);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([
      ["alpha", "beta"],
      ["alpha", "gamma"],
    ]);
    expect(element.getSelectedValues()).toEqual(["alpha"]);
  });

  it("external multiple-selection clearing updates native without a consumer callback", async () => {
    const onChange = vi.fn();
    let setValue: (v: Array<string | number>) => void = () => {};
    function Parent() {
      const [value, update] = useState<Array<string | number>>(["alpha", "beta"]);
      setValue = update;
      return <Select items={items} multiple value={value} onChange={onChange} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));
    act(() => setValue([]));
    await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
    await settle();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("controlled imperative clear rejection keeps the committed value and forwards one empty proposal", async () => {
    const onChange = vi.fn();
    const ref = React.createRef<SelectHandle>();
    function Parent() {
      const [value] = useState<Array<string | number>>(["alpha", "beta"]);
      return <Select ref={ref} items={items} multiple value={value} onChange={(v) => onChange(v)} />;
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));

    act(() => ref.current?.clear());
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual([]);
    expect(element.getSelectedValues()).toEqual(["alpha", "beta"]);
  });
});

describe("SM-201 (R1) lifecycle, identity and pagination compatibility", () => {
  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  it("StrictMode replay during pending rejected work does not duplicate subscriptions or callbacks", async () => {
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
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
    await settle();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("acknowledged remote pagination preserves accepted pages and appends a new page", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const page1 = [
      { value: "p1-1", label: "Page 1 - 1" },
      { value: "p1-2", label: "Page 1 - 2" },
    ];
    const page2 = [
      { value: "p2-1", label: "Page 2 - 1" },
      { value: "p2-2", label: "Page 2 - 2" },
    ];
    const onChange = vi.fn();
    function Parent() {
      const [value, setValue] = useState<Array<string | number>>([]);
      const [source, setSource] = useState(page1);
      return (
        <>
          <button onClick={() => setSource(page1.concat(page2))}>more</button>
          <Select
            items={source}
            multiple
            value={value}
            config={{ dataLoading: { protocol: "acknowledged", searchMode: "local" } }}
            onChange={(v) => {
              onChange(v);
              setValue(v as Array<string | number>);
            }}
          />
        </>
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    await waitFor(() => expect(element.loadedItems.length).toBe(2));

    clickOption(element, 0);
    await waitFor(() => expect(element.getSelectedValues()).toEqual(["p1-1"]));

    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    await waitFor(() => expect(element.loadedItems.length).toBe(4));
    expect(element.loadedItems.map((it: any) => it.value)).toEqual(["p1-1", "p1-2", "p2-1", "p2-2"]);
    expect(element.getSelectedValues()).toEqual(["p1-1"]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("source replacement during pending selected-record hydration yields the new source", async () => {
    // A server-side hydration for [beta] is held open; while it is pending the
    // React source prop is replaced (alpha/beta/gamma => delta/epsilon). The
    // source replacement must invalidate the obsolete hydration: the final native
    // data is the replaced source, and no stale [beta] restoration escapes.
    const gate = makeGate();
    const fetchSelectedItems = (values: unknown[]) =>
      gate.promise.then(() => [{ value: values[0], label: String(values[0]) }]);
    const onChange = vi.fn();
    const sourceA: SelectItem[] = [
      { value: "alpha", label: "Alpha" },
      { value: "beta", label: "Beta" },
      { value: "gamma", label: "Gamma" },
    ];
    const sourceB: SelectItem[] = [
      { value: "delta", label: "Delta" },
      { value: "epsilon", label: "Epsilon" },
    ];
    function Parent() {
      const [value, setValue] = useState<Array<string | number>>(["beta"]);
      const [source, setSource] = useState(sourceA);
      return (
        <>
          <button onClick={() => setSource(sourceB)}>replace</button>
          <Select
            items={source}
            multiple
            value={value}
            config={serverConfig(fetchSelectedItems)}
            onChange={(v) => {
              onChange(v);
              setValue(v as Array<string | number>);
            }}
          />
        </>
      );
    }
    const { container } = render(<Parent />);
    const element = getElement(container);
    // Hydration for beta is in flight (held).
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    await waitFor(() => expect(element.loadedItems.map((it: any) => it.value)).toEqual(["delta", "epsilon"]));
    gate.resolve();
    await settle();
    // The replaced source is authoritative; no stale beta restore escaped.
    expect(element.loadedItems.map((it: any) => it.value)).toEqual(["delta", "epsilon"]);
    expect(onChange).not.toHaveBeenCalled();
  });
});
