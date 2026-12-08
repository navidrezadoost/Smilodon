/**
 * §4.3 — React Select + Data Hub integration (Mode A standalone + Mode B hook, StrictMode-safe).
 *
 * Renders the REAL `@smilodon/react` `<Select>` fed by the shipped Data Hub under jsdom:
 *   Mode A: app reads a hub page and passes `items={rows}` to Select.
 *   Mode B: `useDataHubSelect({ hub, ref, revision })` drives `items`/`onSearch`/`onLoadMore`,
 *           wrapped in React 18 StrictMode (double-invoke) to prove no duplicated first page.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { StrictMode, createElement } from 'react';
import '@smilodon/core';
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '../../../packages/data-hub-react/src/index';
import type { ScopedHub, DatasetRef, DatasetRevision } from '../../../packages/data-hub/src/index';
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

function ModeB(props: { hub: ScopedHub; ref: DatasetRef; revision: DatasetRevision }) {
  const { items } = useDataHubSelect({ hub: props.hub, ref: props.ref, revision: props.revision });
  return createElement(Select as any, { items });
}

describe('React Select ⇐ Data Hub', () => {
  it('Mode A — standalone: hub page passed as items renders options', async () => {
    fixture = await makeHub(12);
    const items = await modeAItems(fixture);
    expect(items).toHaveLength(12);

    const { container } = render(createElement(Select as any, { items }));
    await waitFor(() => expect(countOptions(container)).toBe(12));
  });

  it('Mode B — useDataHubSelect under StrictMode converges on a single first page', async () => {
    fixture = await makeHub(12);
    const { container } = render(
      createElement(StrictMode, null,
        createElement(ModeB, { hub: fixture.hub, ref: fixture.ref, revision: fixture.revision })),
    );
    await waitFor(() => expect(countOptions(container)).toBe(12));
  });
});
