/**
 * §4.3 — Vanilla Select + Data Hub integration (Mode A standalone + Mode B adapter).
 *
 * Renders the REAL vanilla `@smilodon/vanilla` `enhanced-select` element fed by the shipped
 * Data Hub, under jsdom (fake-indexeddb), to prove the documented Vanilla recipe:
 *   Mode A: app reads a hub page and calls `setItems(element, items)`.
 *   Mode B: `attachDataHubSelect({ host: element, source })` — adapter accumulates pages.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { waitFor } from '@testing-library/dom';
import '@smilodon/core';
import { createSelect } from '@smilodon/vanilla';
import { createDataHubItemSource, attachDataHubSelect } from '../../../packages/data-hub-vanilla/src/index';
import { makeHub, modeAItems, type Fixture } from './hub-fixture';

let fixture: Fixture | undefined;

afterEach(async () => {
  await fixture?.dispose();
  fixture = undefined;
});

describe('Vanilla Select ⇐ Data Hub', () => {
  it('Mode A — standalone: hub page feeds setItems() and the Select shows the options', async () => {
    fixture = await makeHub(12);
    const items = await modeAItems(fixture);
    expect(items).toHaveLength(12);

    const element = createSelect({ items }) as any;
    document.body.appendChild(element);

    await waitFor(() => {
      expect(element?._state?.loadedItems).toHaveLength(12);
    });
    expect(element._state.loadedItems.map((i: { value: string }) => i.value)).toEqual(fixture.keys);
    element.remove();
  });

  it('Mode B — legacy adapter: attachDataHubSelect paginates and the Select accumulates rows', async () => {
    fixture = await makeHub(25);
    const element = createSelect({ items: [] }) as any;
    document.body.appendChild(element);

    const source = createDataHubItemSource({ hub: fixture.hub, ref: fixture.ref, pageSize: 10 });
    // Pin the source to the installed revision BEFORE attaching (documented Mode B recipe).
    source.refresh(fixture.revision);
    const binding = attachDataHubSelect({ host: element, source });

    // attachDataHubSelect loads the first page immediately; then drive loadMore to gather all 25.
    const first = await binding.search('');
    expect(first.items).toHaveLength(10);
    await binding.loadMore();
    await binding.loadMore();

    await waitFor(() => {
      expect(element?._state?.loadedItems).toHaveLength(25);
    });
    expect(element._state.loadedItems.map((i: { value: string }) => i.value)).toEqual(fixture.keys);
    binding.detach();
    element.remove();
  });
});
