/**
 * §4.3 — Vue Select + Data Hub integration (Mode A standalone).
 *
 * Renders the REAL `@smilodon/vue` `<Select>` fed by the shipped Data Hub under jsdom.
 * Vue/Svelte/Solid have no first-class data-hub adapter package (§4.3 scope), so the
 * integration is the documented Mode A: the app reads a gated hub page and passes it as
 * the `items` prop (the Select accumulates/replaces internally as Core does).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/vue';
import { waitFor } from '@testing-library/dom';
import '@smilodon/core';
import { Select } from '@smilodon/vue';
import { makeHub, modeAItems, type Fixture } from './hub-fixture';

let fixture: Fixture | undefined;

afterEach(async () => {
  await fixture?.dispose();
  fixture = undefined;
});

function countOptions(container: HTMLElement): number {
  const element = container.querySelector('enhanced-select') as any;
  return element?._state?.loadedItems?.length ?? 0;
}

describe('Vue Select ⇐ Data Hub', () => {
  it('Mode A — standalone: hub page passed as :items renders options', async () => {
    fixture = await makeHub(12);
    const items = await modeAItems(fixture);
    expect(items).toHaveLength(12);

    const { container } = render(Select as any, { props: { items } });
    await waitFor(() => expect(countOptions(container)).toBe(12));
  });
});
