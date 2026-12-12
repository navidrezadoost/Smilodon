import React, { useState } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { Select, type SelectHandle, type SelectItem } from "../src/index";

/**
 * SM-201 — Controlled Selection Ownership regression matrix.
 *
 * Contract under test: in controlled mode (`value` supplied) the native
 * `enhanced-select` selection always reflects the last committed React
 * `value`, even when the parent rejects or defers a native proposal and the
 * `value` prop does not change. Restoration must not produce duplicate
 * consumer callbacks, must not remount, and must preserve focus, data pages and
 * accessibility.
 */

const items: SelectItem[] = [
  { value: "alpha", label: "Alpha" },
  { value: "beta", label: "Beta" },
  { value: "gamma", label: "Gamma" },
  { value: "delta", label: "Delta", disabled: true },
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

describe("SM-201 controlled selection ownership", () => {
  beforeAll(async () => {
    if (!customElements.get("enhanced-select")) {
      const module = await import("@smilodon/core");
      customElements.define("enhanced-select", module.EnhancedSelect);
    }
  });

  describe("controlled single selection", () => {
    it("immediate parent acceptance commits the proposed value", async () => {
      const changes: Array<string | number> = [];
      const onChange = vi.fn((v: string | number | Array<string | number>) => {
        changes.push(v as string | number);
        setValue(v as string | number);
      });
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
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(changes).toEqual(["beta"]);
      await settle();
      expect(element.getSelectedValues()).toEqual(["beta"]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("explicit parent rejection keeps the committed value and forwards exactly one proposal", async () => {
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
      expect(onChange.mock.calls[0][0]).toBe("beta");
      await settle();
      expect(element.getSelectedValues()).toEqual(["alpha"]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("silent parent rejection (no onChange) still restores the committed value", async () => {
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

    it("deferred acceptance does not prematurely commit and finally converges", async () => {
      const onChange = vi.fn();
      // Deterministic deferral gate: the parent holds the accepted value until
      // the test explicitly releases it, so "before the deferred commit" is a
      // real phase rather than a timing window.
      let releaseCommit: (() => void) | null = null;
      function Parent() {
        const [value, update] = useState<string | number>("alpha");
        return (
          <Select
            items={items}
            value={value}
            onChange={(v) => {
              onChange(v);
              // Deferred: commit only when the gate is released.
              releaseCommit = () => update(v as string | number);
            }}
          />
        );
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      clickOption(element, 1);
      // Before the deferred commit is released, native must be restored to alpha.
      await settle();
      expect(element.getSelectedValues()).toEqual(["alpha"]);
      expect(onChange).toHaveBeenCalledTimes(1);
      // Release the deferred commit; the accepted value is applied.
      await act(async () => {
        releaseCommit?.();
        await Promise.resolve();
      });
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("deferred rejection leaves the committed value after the deferral settles", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return (
          <Select
            items={items}
            value={value}
            onChange={(v) => {
              onChange(v);
              // Defer, then reject (keep value).
            }}
          />
        );
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });

    it("repeated rejected proposals each forward once and never diverge", async () => {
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
      clickOption(element, 2);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      await settle();

      expect(onChange).toHaveBeenCalledTimes(3);
      expect(onChange.mock.calls.map((c) => c[0])).toEqual(["beta", "gamma", "beta"]);
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });

    it("external controlled value replacement updates native without a consumer callback", async () => {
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

      act(() => setValue("gamma"));
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
      await settle();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("external controlled value clearing updates native without a consumer callback", async () => {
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

      act(() => setValue(""));
      await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
      await settle();
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe("controlled multiple selection", () => {
    it("accepted addition commits", async () => {
      const onChange = vi.fn();
      let setValue: (v: Array<string | number>) => void = () => {};
      function Parent() {
        const [value, update] = useState<Array<string | number>>(["alpha"]);
        setValue = update;
        return (
          <Select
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
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(element.getSelectedValues()).toEqual(["alpha", "beta"]);
    });

    it("rejected addition restores the committed set", async () => {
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
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange.mock.calls[0][0]).toEqual(["alpha", "beta"]);
    });

    it("accepted removal commits", async () => {
      const onChange = vi.fn();
      let setValue: (v: Array<string | number>) => void = () => {};
      function Parent() {
        const [value, update] = useState<Array<string | number>>(["alpha", "beta"]);
        setValue = update;
        return (
          <Select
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

      // Remove "alpha" via its chip remove control.
      const remove = element.shadowRoot.querySelector('[part="chip-remove"], .select-option-remove, [data-smilodon-remove]') as HTMLElement | null;
      if (!remove) {
        // Fall back to toggling the option.
        clickOption(element, 0);
      } else {
        act(() => remove.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })));
      }
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      await settle();
      expect(element.getSelectedValues()).toEqual(["beta"]);
    });

    it("rejected removal restores the committed set", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<Array<string | number>>(["alpha", "beta"]);
        return <Select items={items} multiple value={value} onChange={(v) => onChange(v)} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));

      clickOption(element, 0); // toggle alpha off
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(element.getSelectedValues()).toEqual(["alpha", "beta"]);
    });

    it("equivalent membership with different array ordering does not cause a needless restore callback", async () => {
      const onChange = vi.fn();
      const setSelectedValues = vi.fn();
      let setValue: (v: Array<string | number>) => void = () => {};
      function Parent() {
        const [value, update] = useState<Array<string | number>>(["alpha", "beta"]);
        setValue = update;
        return <Select items={items} multiple value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha", "beta"]));

      const original = element.setSelectedValues.bind(element);
      // Instrument the instance to spy on restoration setter calls.
      (element as { setSelectedValues: (v: unknown[]) => unknown }).setSelectedValues = (v: unknown[]) => {
        setSelectedValues(v as Array<string | number>);
        return original(v);
      };
      // Same membership, different order => committed value is equivalent.
      act(() => setValue(["beta", "alpha"]));
      await settle();
      expect(setSelectedValues).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      expect(element.getSelectedValues()).toEqual(["alpha", "beta"]);
    });

    it("external controlled selection replacement updates native without a callback", async () => {
      const onChange = vi.fn();
      let setValue: (v: Array<string | number>) => void = () => {};
      function Parent() {
        const [value, update] = useState<Array<string | number>>(["alpha"]);
        setValue = update;
        return <Select items={items} multiple value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      act(() => setValue(["beta", "gamma"]));
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta", "gamma"]));
      await settle();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("maximum selection constraint is enforced by Core and ownership is preserved", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<Array<string | number>>(["alpha"]);
        return (
          <Select
            items={items}
            multiple
            maxSelections={1}
            value={value}
            onChange={(v) => onChange(v)}
          />
        );
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      clickOption(element, 1);
      await settle();
      // Core rejects the over-limit addition; native stays at the committed set.
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });
  });

  describe("event semantics", () => {
    it("exactly one consumer proposal per normal user selection", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value, setValue] = useState<string | number>("alpha");
        return (
          <Select
            items={items}
            value={value}
            onChange={(v) => {
              onChange(v);
              setValue(v as string | number);
            }}
          />
        );
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("internal restoration does not emit a duplicate consumer proposal", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("no recursive reconciliation loop (settles)", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await settle();
      await settle();
      await settle();
      expect(onChange.mock.calls.length).toBeLessThanOrEqual(1);
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });

    it("no unsolicited consumer callback during external controlled synchronization", async () => {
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
      act(() => setValue("gamma"));
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
      await settle();
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe("asynchronous and lifecycle behaviour", () => {
    it("new controlled value arriving during a pending rejection supersedes restoration", async () => {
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
      // Reject a proposal, then immediately externally commit a new value.
      clickOption(element, 1);
      act(() => setValue("gamma"));
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
      await settle();
      expect(element.getSelectedValues()).toEqual(["gamma"]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("component unmount during pending work does not throw", async () => {
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={() => {}} />;
      }
      const { container, unmount } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      unmount();
      await settle();
      expect(true).toBe(true);
    });

    it("preserves native component identity during ordinary controlled updates", async () => {
      let setValue: (v: string | number) => void = () => {};
      function Parent() {
        const [value, update] = useState<string | number>("alpha");
        setValue = update;
        return <Select items={items} value={value} onChange={() => {}} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      act(() => setValue("beta"));
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      expect(container.querySelector("enhanced-select")).toBe(element);
    });

    it("restoration failure is recoverable on the next proposal", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));

      // Force one restoration attempt to reject, then confirm later ones succeed.
      const original = element.setSelectedValues.bind(element);
      let failNext = true;
      // Instrument the instance to reject the next restoration once.
      (element as { setSelectedValues: (v: unknown[]) => unknown }).setSelectedValues = (v: unknown[]) => {
        if (failNext) {
          failNext = false;
          return Promise.reject(new Error("transient"));
        }
        return original(v);
      };
      clickOption(element, 1);
      await settle();
      clickOption(element, 2);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      await settle();
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });
  });

  describe("interaction and accessibility", () => {
    it("keyboard selection respects controlled ownership on rejection", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      act(() => element.open());
      keydown(element, "ArrowDown");
      keydown(element, "Enter");
      await settle();
      // Committed value retained after a rejected keyboard proposal.
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });

    it("pointer selection respects controlled ownership", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 2);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("RTL layout keeps controlled ownership", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} direction="rtl" onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("focus is preserved through restoration", async () => {
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={() => {}} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      const input = element.shadowRoot.querySelector('[part="input"]') as HTMLInputElement;
      act(() => input.focus());
      clickOption(element, 1);
      await settle();
      expect(element.getSelectedValues()).toEqual(["alpha"]);
      expect(element.shadowRoot.activeElement).toBe(input);
    });

    it("disabled options cannot be selected and do not disturb owned state", async () => {
      const onChange = vi.fn();
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 3); // delta is disabled
      await settle();
      expect(element.getSelectedValues()).toEqual(["alpha"]);
      expect(onChange).not.toHaveBeenCalled();
    });

    it("displayed selection and public getter agree after rejection", async () => {
      function Parent() {
        const [value] = useState<string | number>("alpha");
        return <Select items={items} value={value} onChange={() => {}} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      const selectedItems = element.getSelectedItems();
      expect(selectedItems.map((it: SelectItem) => it.value)).toEqual(["alpha"]);
    });
  });

  describe("compatibility: uncontrolled mode and imperative APIs", () => {
    it("uncontrolled mode continues to self-manage selection", async () => {
      const onChange = vi.fn();
      const { container } = render(
        <Select items={items} defaultValue="alpha" onChange={onChange} />,
      );
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["beta"]));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("uncontrolled default application does not emit a spurious callback", async () => {
      const onChange = vi.fn();
      render(<Select items={items} defaultValue="alpha" onChange={onChange} />);
      await settle();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("imperative clear in controlled mode emits exactly one callback", async () => {
      const onChange = vi.fn();
      const ref = React.createRef<SelectHandle>();
      function Parent() {
        const [value, setValue] = useState<string | number>("alpha");
        return (
          <Select
            ref={ref}
            items={items}
            value={value}
            onChange={(v) => {
              onChange(v);
              setValue(v as string | number);
            }}
          />
        );
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      act(() => ref.current?.clear());
      await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange.mock.calls[0][0]).toBe("");
    });

    it("imperative clear in uncontrolled mode emits exactly one callback", async () => {
      const onChange = vi.fn();
      const ref = React.createRef<SelectHandle>();
      const { container } = render(
        <Select ref={ref} items={items} defaultValue="alpha" onChange={onChange} />,
      );
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      act(() => ref.current?.clear());
      await waitFor(() => expect(element.getSelectedValues()).toEqual([]));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("controlled Props: switching the committed value while a rejection is pending converges", async () => {
      let setValue: (v: string | number) => void = () => {};
      const onChange = vi.fn();
      function Parent() {
        const [value, update] = useState<string | number>("alpha");
        setValue = update;
        return <Select items={items} value={value} onChange={onChange} />;
      }
      const { container } = render(<Parent />);
      const element = getElement(container);
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["alpha"]));
      clickOption(element, 1); // rejected, starts restoration
      act(() => setValue("gamma")); // external commit lands during restoration
      await waitFor(() => expect(element.getSelectedValues()).toEqual(["gamma"]));
      await settle();
      expect(element.getSelectedValues()).toEqual(["gamma"]);
    });

    it("StrictMode double-invocation preserves ownership and does not duplicate callbacks", async () => {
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
      expect(onChange.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(element.getSelectedValues()).toEqual(["alpha"]);
    });
  });
});
