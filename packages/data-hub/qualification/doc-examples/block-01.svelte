<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Select } from '@smilodon/svelte';
  import type { DatasetRevision } from '@smilodon/data-hub';
  import { createDataHub } from './block-01';

  let { revision }: { revision: DatasetRevision } = $props();

  const dh = createDataHub('tenant-42', 'customers');
  let items = $state<{ value: string; label: string }[]>([]);
  let selected = $state<string | number>('');
  let loading = $state(false);
  let error = $state<string | null>(null);

  async function load(rev: DatasetRevision) {
    loading = true;
    error = null;
    try {
      const res = await dh.page(rev);        // dataset + revision access
      items = res.items;                     // Select binding
    } catch (e) {
      error = (e as Error).message;          // error handling
    } finally {
      loading = false;                       // loading state
    }
  }

  $effect(() => { void load(revision); });   // revision refresh (re-runs when `revision` changes)

  onMount(() => {});
  onDestroy(() => dh.dispose());             // mount/unmount cleanup
</script>

<Select
  bind:value={selected}
  {items}
  searchable
  error={error !== null}
  placeholder="Search customers…"
/>
{#if loading}<p>Loading…</p>{:else if error}<p role="alert">{error}</p>{/if}
