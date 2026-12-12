/* eslint-env node */
/**
 * Type declarations for `provenance.mjs` (SM-200-SPARSE-PROJECTION-01-R2 §7).
 *
 * The provenance module is authored as dependency-free ESM JavaScript so it can be imported by the
 * browser harness and the small control scripts without pulling in Playwright. TypeScript callers
 * (the fail-closed aggregator regression tests and the native-worker spec) import `buildProvenance`
 * at type level, so this declaration file gives that import a precise shape instead of an implicit
 * `any` (which `noImplicitAny`/`strict` rejects as TS7016).
 *
 * Keep this in lockstep with `provenance.mjs`.
 */

export const REPO: string;

export interface ProvenanceWorkflow {
  provider: 'github-actions' | 'local';
  workflow: string | null;
  runId: string | null;
  runAttempt: string | null;
  runUrl: string | null;
  job: string | null;
  matrixEngine: string | null;
}

export interface ProvenanceRuntime {
  node: string;
  platform: string;
  arch: string;
  osRelease: string;
  runnerImage: string | null;
  runnerLabels: string | null;
}

export interface ProvenanceResources {
  cpuCount: number;
  cpuModel: string | null;
  totalMemBytes: number;
  totalMemGb: number;
  freeMemBytes: number;
}

export interface ProvenancePlaywright {
  version: string | null;
  browser: string | null;
  revision: string | null;
  browserVersion: string | null;
}

export interface Provenance {
  candidateSha: string | null;
  workflow: ProvenanceWorkflow;
  runtime: ProvenanceRuntime;
  resources: ProvenanceResources;
  playwright: ProvenancePlaywright;
}

export interface BrowserRevision {
  revision: string;
  browserVersion: string | null;
}

export function playwrightBrowserRevision(engine: string): BrowserRevision | null;

export function buildProvenance(engine?: string): Provenance;

export function provenanceGaps(prov: Provenance | null | undefined): string[];
