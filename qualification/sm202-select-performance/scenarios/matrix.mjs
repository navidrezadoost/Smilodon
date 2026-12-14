/**
 * SM-202 benchmark scenario matrix (A-R1) — data-only inventory.
 *
 * The runner iterates these; the validator cross-references mandatory ids. Each
 * scenario names a target adapter (`native` | `react`), what to mount, and which
 * workloads to exercise. The inventory is declared BEFORE execution (§5) so the
 * matrix is fixed and reviewable.
 *
 * A-R1 adds (§8/§9):
 *   - three DISTINCT React controlled models (stable-reference items with
 *     value-only updates; equivalent new arrays; source replacement) so source
 *     replacement / redundant ingest is never attributed to controlled selection;
 *   - secondary workloads: controlled multi, multiple mounted instances, grouped
 *     options, selected-first ordering, LTR vs RTL, React incremental on/off.
 *
 * Workload ids: mount, coldOpen, warmReopen, select, keyboard, remove, domGrowth.
 * Interaction workloads use the TRUSTED input path (real Playwright pointer/
 * keyboard) and a programmatic diagnostic path; both are recorded per §3.
 */

/** Primary flat-list sizes for scaling comparison. */
export const SIZES = [100, 1000, 10000];

/** Workload ids run for every primary scenario. */
export const PRIMARY_WORKLOADS = ['mount', 'coldOpen', 'warmReopen', 'select', 'keyboard', 'domGrowth'];

/** The mandatory (primary) scenario ids, per browser, in canonical order. */
export const MANDATORY_SCENARIO_IDS = [
  'native-single-100',
  'native-single-1000',
  'native-single-10000',
  'native-multi-1000',
  'native-multi-10000',
  'react-single-100',
  'react-single-1000',
  'react-single-10000',
  'react-multi-1000',
  'react-multi-10000',
];

/**
 * The full scenario inventory. `secondary: true` marks non-primary scenarios
 * run only when explicitly requested. `kind` distinguishes controlled models.
 */
export const SCENARIOS = [
  // ---- Native Core, single-select, chunked/incremental (virtualize:true) ----
  ...SIZES.map((size) => ({
    id: `native-single-${size}`,
    target: 'native',
    secondary: false,
    mount: { size, multiple: false, virtualize: true, searchable: false },
    workloads: PRIMARY_WORKLOADS,
  })),

  // ---- Native Core, single-select, legacy full synchronous ----
  ...SIZES.map((size) => ({
    id: `native-single-${size}-legacyfull`,
    target: 'native',
    secondary: true,
    rationale: 'Isolates the legacy full synchronous realization path (virtualize:false).',
    mount: { size, multiple: false, virtualize: false, searchable: false },
    workloads: ['mount', 'coldOpen', 'select'],
  })),

  // ---- Native Core, multiple-select, chunked (chip workloads) ----
  ...SIZES.map((size) => ({
    id: `native-multi-${size}`,
    target: 'native',
    secondary: false,
    mount: { size, multiple: true, virtualize: true, searchable: false },
    workloads: ['mount', 'coldOpen', 'select', 'remove', 'domGrowth'],
  })),

  // ---- Native secondary: selected-first ordering, RTL, grouped -----------
  {
    id: 'native-single-1000-selectedfirst',
    target: 'native',
    secondary: true,
    rationale: 'Selected-first ordering changes sibling re-ordering cost on open.',
    mount: { size: 1000, multiple: false, virtualize: true, selectedFirst: true },
    workloads: ['coldOpen', 'select'],
  },
  {
    id: 'native-single-1000-rtl',
    target: 'native',
    secondary: true,
    rationale: 'RTL direction may change layout/style cost.',
    mount: { size: 1000, multiple: false, virtualize: true, direction: 'rtl' },
    workloads: ['coldOpen', 'select'],
  },
  {
    id: 'native-grouped-1000',
    target: 'native',
    secondary: true,
    rationale: 'Grouped options add group headers; verifies option/header split.',
    mount: { size: 1000, multiple: false, virtualize: true, grouped: { groupCount: 20, perGroup: 50 } },
    workloads: ['coldOpen', 'select'],
  },

  // ---- React adapter, single-select, uncontrolled ----
  ...SIZES.map((size) => ({
    id: `react-single-${size}`,
    target: 'react',
    secondary: false,
    mount: { size, multiple: false, virtualized: true, model: 'uncontrolled' },
    workloads: PRIMARY_WORKLOADS,
  })),

  // ---- React controlled models (DISTINCT, §8) ----
  ...SIZES.map((size) => ({
    id: `react-single-${size}-controlled-stableref`,
    target: 'react',
    secondary: true,
    rationale: 'Controlled: stable items ref, value-only updates (isolates React commit).',
    controlledModel: 'controlled-stable-ref',
    mount: { size, multiple: false, virtualized: true, model: 'controlled-stable-ref' },
    workloads: ['mount', 'coldOpen', 'select'],
  })),
  ...SIZES.map((size) => ({
    id: `react-single-${size}-controlled-equivarrays`,
    target: 'react',
    secondary: true,
    rationale: 'Controlled: NEW equivalent array each render (identity churn).',
    controlledModel: 'controlled-equiv-arrays',
    mount: { size, multiple: false, virtualized: true, model: 'controlled-equiv-arrays' },
    workloads: ['mount', 'coldOpen', 'select'],
  })),
  {
    id: 'react-single-1000-controlled-sourcereplacement',
    target: 'react',
    secondary: true,
    rationale: 'Controlled: SOURCE replacement (genuinely new data). Measured separately, NOT attributed to controlled selection.',
    controlledModel: 'controlled-source-replacement',
    mount: { size: 1000, multiple: false, virtualized: true, model: 'controlled-source-replacement' },
    workloads: ['coldOpen', 'select'],
  },

  // ---- React multi uncontrolled ----
  ...SIZES.map((size) => ({
    id: `react-multi-${size}`,
    target: 'react',
    secondary: false,
    mount: { size, multiple: true, virtualized: true, model: 'uncontrolled' },
    workloads: ['mount', 'coldOpen', 'select', 'remove'],
  })),
  // ---- React multi controlled (stable-ref) ----
  {
    id: 'react-multi-1000-controlled-stableref',
    target: 'react',
    secondary: true,
    rationale: 'Controlled multi: chip remove under controlled ownership.',
    controlledModel: 'controlled-stable-ref',
    mount: { size: 1000, multiple: true, virtualized: true, model: 'controlled-stable-ref' },
    workloads: ['coldOpen', 'select', 'remove'],
  },

  // ---- React incremental on/off (§9) ----
  ...SIZES.map((size) => ({
    id: `react-single-${size}-eager`,
    target: 'react',
    secondary: true,
    rationale: 'React incremental OFF (virtualized=false -> legacy full sync).',
    mount: { size, multiple: false, virtualized: false, model: 'uncontrolled' },
    workloads: ['coldOpen', 'select'],
  })),
];

/**
 * Sampling discipline per workload (§7). Every timed workload uses >= 5 warm-up
 * and >= 30 valid measured samples; the principal 1,000 cold-open/warm-reopen/
 * select workload uses >= 100. Sampling is applied per scenario; the runner may
 * batch the 100-count workloads into isolated processes and records batch
 * boundaries (cold/warm semantics are preserved across batches).
 */
export const SAMPLING = {
  mount: { warmup: 5, iterations: 30 },
  coldOpen: { warmup: 5, iterations: 30, principalIterations: 100 },
  warmReopen: { warmup: 5, iterations: 30, principalIterations: 100 },
  select: { warmup: 5, iterations: 30, principalIterations: 100 },
  keyboard: { warmup: 5, iterations: 30 },
  remove: { warmup: 5, iterations: 30 },
  domGrowth: { warmup: 0, iterations: 1 }, // one-shot lifecycle snapshot
};

/** The principal dataset size (§7). */
export const PRINCIPAL_SIZE = 1000;
/** Workloads that require >= 100 valid samples at the principal size (§7). */
export const PRINCIPAL_WORKLOADS = ['coldOpen', 'warmReopen', 'select'];
