/**
 * SM-202 benchmark scenario matrix (data-only inventory).
 *
 * The runner iterates these; the report cross-references them by `id`. Each
 * scenario names a target adapter (`native` | `react`), what to mount, and which
 * workloads to exercise. Sizes are the primary flat-list comparison points.
 *
 * Inventory is declared here BEFORE execution (§5) so the matrix is fixed and
 * reviewable; any post-hoc scenario is added explicitly with a rationale field.
 */

/** Primary flat-list sizes for scaling comparison. */
export const SIZES = [100, 1000, 10000];

/** Workload ids run for every primary scenario. */
export const PRIMARY_WORKLOADS = ['mount', 'coldOpen', 'warmReopen', 'select', 'keyboard', 'domGrowth'];

/**
 * The full scenario inventory. `secondary: true` marks non-primary workloads
 * run only when explicitly requested (grouped, multi-instance, RTL,
 * incremental on/off, controlled-react).
 */
export const SCENARIOS = [
  // ---- Native Core, single-select, chunked/incremental (virtualize:true default) ----
  ...SIZES.map((size) => ({
    id: `native-single-${size}`,
    target: 'native',
    secondary: false,
    mount: { size, multiple: false, virtualize: true },
    workloads: PRIMARY_WORKLOADS,
  })),

  // ---- Native Core, single-select, legacy full synchronous (virtualize:false) ----
  ...SIZES.map((size) => ({
    id: `native-single-${size}-legacyfull`,
    target: 'native',
    secondary: true,
    rationale: 'Isolates the legacy full synchronous realization path (virtualize:false) from the chunked path.',
    mount: { size, multiple: false, virtualize: false },
    workloads: ['mount', 'coldOpen', 'select'],
  })),

  // ---- Native Core, multiple-select, chunked (chip workloads) ----
  ...SIZES.map((size) => ({
    id: `native-multi-${size}`,
    target: 'native',
    secondary: false,
    mount: { size, multiple: true, virtualize: true },
    workloads: ['mount', 'coldOpen', 'select', 'remove', 'domGrowth'],
  })),

  // ---- React adapter, single-select, uncontrolled ----
  ...SIZES.map((size) => ({
    id: `react-single-${size}`,
    target: 'react',
    secondary: false,
    mount: { size, multiple: false, virtualized: true, controlled: false },
    workloads: PRIMARY_WORKLOADS,
  })),

  // ---- React adapter, single-select, controlled (re-render feedback) ----
  ...SIZES.map((size) => ({
    id: `react-single-${size}-controlled`,
    target: 'react',
    secondary: true,
    rationale: 'Controlled mode adds a host re-render per selection; isolates the React commit cost.',
    mount: { size, multiple: false, virtualized: true, controlled: true },
    workloads: ['mount', 'coldOpen', 'select'],
  })),

  // ---- React adapter, multiple-select, uncontrolled ----
  ...SIZES.map((size) => ({
    id: `react-multi-${size}`,
    target: 'react',
    secondary: false,
    mount: { size, multiple: true, virtualized: true, controlled: false },
    workloads: ['mount', 'coldOpen', 'select', 'remove'],
  })),
];

/** Sampling discipline per workload kind. */
export const SAMPLING = {
  // Cheap, noisy-and-varied: many iterations.
  mount: { warmup: 5, iterations: 30 },
  coldOpen: { warmup: 5, iterations: 100 },
  warmReopen: { warmup: 5, iterations: 100 },
  select: { warmup: 5, iterations: 100 },
  keyboard: { warmup: 5, iterations: 50 },
  remove: { warmup: 5, iterations: 50 },
  domGrowth: { warmup: 1, iterations: 1 }, // snapshot, not timed
};

/** Sizes at which the principal 1000-item open/select must use 100 iterations. */
export const PRINCIPAL_SIZE = 1000;
