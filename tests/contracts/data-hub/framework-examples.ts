/**
 * §4.3 — Framework integration examples (consumer-facing, typechecked against the shippable
 * Data Hub surface). These mirror what the README "three modes" section shows for each
 * framework and are exercised structurally by tests/contracts/data-hub/*.integration.spec.ts.
 *
 * Rule (§4.3): no new framework npm packages and no Angular / React Native here. Vue, Svelte,
 * and Solid consume the hub through Mode A (feed a Select `items`/prop array) — they have no
 * dedicated data-hub adapter package, which is the documented scope decision.
 */
import type { DatasetRef, DatasetRevision, ScopedHub } from '@smilodon/data-hub';

/** The Select item shape (matches @smilodon/(vue|svelte|solid|vanilla) SelectItem loosely). */
export interface SelectItem {
  value: string | number;
  label: string;
  [key: string]: unknown;
}

// ---- Mode A (Vanilla / Vue / Svelte / Solid): read a page, hand the Select an array --------
export async function modeAReadPage(
  hub: ScopedHub,
  ref: DatasetRef,
  revision: DatasetRevision,
  limit = 50,
): Promise<SelectItem[]> {
  const page = await hub.readPage(ref, revision, { limit });
  return page.records.map((r) => ({
    value: r.optionKey,
    label: (r.value as { name?: string } | undefined)?.name ?? r.optionKey,
  }));
}

/*
 * Vanilla (Mode A):
 *   const element = createSelect({ items: [] });
 *   element.setItems(await modeAReadPage(hub, ref, revision)); // replacement-only: pass ALL items
 *
 * Vue 3 (Mode A):
 *   <Select :items="items" searchable v-model="sel" />
 *   const items = ref(await modeAReadPage(hub, ref, revision));
 *
 * Svelte 5 (Mode A):
 *   <Select items={items} />
 *   let items = $state(await modeAReadPage(hub, ref, revision));
 *
 * Solid (Mode A):
 *   <Select items={items()} />
 *   const [items, setItems] = createSignal(await modeAReadPage(hub, ref, revision));
 *
 * React (Mode A) and React/vanilla adapters (Mode B) use the adapter packages; see
 * tests/contracts/data-hub/react.integration.spec.ts and vanilla.integration.spec.ts.
 */
