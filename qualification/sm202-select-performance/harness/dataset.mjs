/**
 * SM-202 performance harness — deterministic dataset construction.
 *
 * Produces stable, reproducible option records used by BOTH the published-SDK
 * and current-upstream benchmarks. Records have stable identities (numeric
 * `value`/`key`), deterministic labels and a deterministic disabled subset, so
 * every run over the same dataset size generates identical input.
 *
 * This module is browser-safe (no Node APIs) so it can be bundled into the
 * benchmark page.
 */

/**
 * Build `size` static option records.
 * @param {number} size number of records (100 / 1000 / 10000 ...)
 * @returns {{value:number,label:string,disabled:boolean}[]}
 */
export function buildDataset(size) {
  const out = new Array(size);
  for (let i = 0; i < size; i += 1) {
    out[i] = {
      value: i,
      label: `Option ${i} — item ${String(i).padStart(5, '0')}`,
      // Deterministic disabled subset (every 17th) to exercise disabled-option
      // enforcement without distorting the flat-list primary comparison.
      disabled: i % 17 === 0,
    };
  }
  return out;
}

/**
 * Deterministic grouped dataset: `groupCount` groups of `perGroup` options.
 * Used only for the secondary grouped workload.
 */
export function buildGroupedDataset(groupCount, perGroup) {
  const groups = [];
  let value = 0;
  for (let g = 0; g < groupCount; g += 1) {
    const options = [];
    for (let i = 0; i < perGroup; i += 1) {
      options.push({ value, label: `G${g} Option ${value}`, disabled: false });
      value += 1;
    }
    groups.push({ label: `Group ${g}`, options });
  }
  return groups;
}

/** Deterministic selected values for a dataset size (multiple mode). */
export function selectedForSize(size) {
  // 5 stable selections spread across the dataset.
  const picks = [];
  for (let k = 0; k < 5; k += 1) picks.push(Math.floor((size / 6) * (k + 1)));
  return picks;
}

/**
 * Flatten a grouped dataset (from `buildGroupedDataset`) into the option
 * identity order the DOM will realize (option values in document order) and the
 * header count. Used by completion verification (§2.4).
 */
export function flattenGrouped(groups) {
  const indices = [];
  for (const g of groups) for (const o of g.options) indices.push(o.value);
  return { indices, headerCount: groups.length, optionCount: indices.length };
}
