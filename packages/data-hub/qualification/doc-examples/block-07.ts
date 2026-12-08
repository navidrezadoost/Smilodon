import { createDataHubItemSource, attachDataHubSelect, type SelectHost } from '@smilodon/data-hub-vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createSelect, setItems, setError } from '@smilodon/vanilla';
import { createDataHub } from './block-01';

export function mountVanillaModeB(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  const element = createSelect({ items: [], searchable: true, infiniteScroll: true });

  // Adapt the vanilla element to the `SelectHost` interface the adapter expects. `setItems` is
  // replacement-model, so the adapter re-sends the full accumulated list on every update.
  const host: SelectHost = {
    setItems: (items) => setItems(element, items),
    addEventListener: (type, listener) => element.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) => element.removeEventListener(type, listener as EventListener),
  };

  const source = createDataHubItemSource({ hub: dh.hub, ref: dh.ref });
  source.refresh(revision); // pin the source to `revision`
  const binding = attachDataHubSelect({
    host,
    source,
    onPage: () => element.setAttribute('aria-busy', 'false'),
    onError: (err) => setError(element, `Load failed: ${(err as Error).message}`), // error handling
  });
  container.appendChild(element);
  return { binding, unmount() { binding.detach(); dh.dispose(); element.remove(); } };
}
