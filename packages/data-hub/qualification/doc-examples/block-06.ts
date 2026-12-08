import { createSelect, setItems, setError } from '@smilodon/vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './block-01';

export function mountVanilla(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  let selected: string | undefined;
  let disposed = false;

  const element = createSelect({
    items: [],
    searchable: true,
    placeholder: 'Search customers…',
    onChange: (value) => { selected = String(value); },       // selection handling
  });
  container.appendChild(element);

  const setBusy = (busy: boolean) => element.setAttribute('aria-busy', String(busy));

  async function load(rev: DatasetRevision) {
    setBusy(true);
    try {
      const { items } = await dh.page(rev);                    // dataset + revision access
      if (disposed) return;
      setItems(element, items);                                // Select binding (replacement model)
    } catch (err) {
      if (!disposed) setError(element, `Failed to load: ${(err as Error).message}`); // error handling
    } finally {
      if (!disposed) setBusy(false);                           // loading state
    }
  }

  void load(revision);

  return {
    get selected() { return selected; },
    refresh(next: DatasetRevision) { void load(next); },       // revision refresh
    unmount() {                                                // mount/unmount + cleanup
      disposed = true;
      dh.dispose();
      element.remove();
    },
  };
}
