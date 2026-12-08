<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { Select } from '@smilodon/vue';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './block-01';

const props = defineProps<{ revision: DatasetRevision }>();

const dh = createDataHub('tenant-42', 'customers');
const items = ref<{ value: string; label: string }[]>([]);
const selected = ref<string | number>('');
const loading = ref(false);
const error = ref<string | null>(null);

async function load(rev: DatasetRevision) {
  loading.value = true;
  error.value = null;
  try {
    const res = await dh.page(rev);          // dataset + revision access
    items.value = res.items;                 // Select binding
  } catch (e) {
    error.value = (e as Error).message;      // error handling
  } finally {
    loading.value = false;                   // loading state
  }
}

watch(() => props.revision, (rev) => void load(rev), { immediate: true }); // revision refresh

onBeforeUnmount(() => dh.dispose());         // mount/unmount cleanup
</script>

<template>
  <!-- selection handling: v-model binds the selection back into `selected` -->
  <Select
    v-model="selected"
    :items="items"
    searchable
    :error="error !== null"
    placeholder="Search customers…"
  />
  <p v-if="loading">Loading…</p>
  <p v-else-if="error" role="alert">{{ error }}</p>
</template>
