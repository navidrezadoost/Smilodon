/**
 * §4.3 — Solid Select + Data Hub integration (Mode A standalone).
 *
 * Renders the REAL `@smilodon/solid` `<Select>` fed by the shipped Data Hub under jsdom.
 * Solid has no first-class data-hub adapter package (§4.3 scope); integration is the
 * documented Mode A: the app reads a gated hub page and passes it as the `items` prop.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { waitFor } from '@testing-library/dom';
import { createComponent, type Component } from 'solid-js';
import { render as renderSolid } from 'solid-js/web';
import '@smilodon/core';
import { Select } from '@smilodon/solid';
import { makeHub, modeAItems, type Fixture } from './hub-fixture';

let fixture: Fixture | undefined;
let cleanup: (() => void) | undefined;

afterEach(async () => {
  cleanup?.();
  cleanup = undefined;
  await fixture?.dispose();
  fixture = undefined;
});

function countOptions(container: HTMLElement): number {
  const element = container.querySelector('enhanced-select') as any;
  return element?._state?.loadedItems?.length ?? 0;
}

function mount(props: Record<string, unknown>): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  const SolidSelect = Select as unknown as Component<Record<string, unknown>>;
  const dispose = renderSolid(() => createComponent(SolidSelect, props), host);
  cleanup = () => {
    dispose();
    host.remove();
  };
  return host;
}

describe('Solid Select ⇐ Data Hub', () => {
  it('Mode A — standalone: hub page passed as items renders options', async () => {
    fixture = await makeHub(12);
    const items = await modeAItems(fixture);
    expect(items).toHaveLength(12);

    const host = mount({ items });
    await waitFor(() => expect(countOptions(host)).toBe(12));
  });
});
