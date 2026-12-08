import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { Select } from '@smilodon/solid';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './block-01';

export function CustomersSelect(props: { revision: DatasetRevision }) {
  const dh = createDataHub('tenant-42', 'customers');
  const [items, setItems] = createSignal<{ value: string; label: string }[]>([]);
  // `SelectValue` is `string | number | Array<string | number>`; mirror it so `value`/`onChange` typecheck.
  const [selected, setSelected] = createSignal<string | number | Array<string | number>>('');
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function load(rev: DatasetRevision) {
    setLoading(true);
    setError(null);
    try {
      const res = await dh.page(rev);        // dataset + revision access
      setItems(res.items);                   // Select binding
    } catch (e) {
      setError((e as Error).message);        // error handling
    } finally {
      setLoading(false);                     // loading state
    }
  }

  // revision refresh — tracks props.revision
  createEffect(() => { void load(props.revision); });

  onMount(() => {});
  onCleanup(() => dh.dispose());             // mount/unmount cleanup

  return (
    <>
      <Select
        items={items()}
        value={selected()}
        onChange={(v) => setSelected(v)}     // selection handling
        searchable
        placeholder="Search customers…"
      />
      {loading() ? <p>Loading…</p> : error() ? <p role="alert">{error()}</p> : null}
    </>
  );
}
