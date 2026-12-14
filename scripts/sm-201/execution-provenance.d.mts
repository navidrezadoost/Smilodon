/** Type declarations for scripts/sm-201/execution-provenance.mjs (Q2-R1 helper). */

export interface CheckoutObservation {
  commitSha: string;
  treeSha: string;
  parentShas: string[];
}

export type CheckoutPolicy = 'synthetic-pr-merge' | 'main-commit' | 'local-diagnostic';

/**
 * Classification outcome. `invalid` is NEVER a hosted provenance policy: it means
 * a hosted run's event context could not be verified (fail-closed) and therefore
 * can never certify.
 */
export type CheckoutClassification = CheckoutPolicy | 'invalid';

export const TRUSTED_REPOSITORY: string;
export const TRUSTED_MAIN_REF: string;

export interface EventContext {
  hosted: boolean;
  eventName?: string | null;
  ref?: string | null;
  repository?: string | null;
  headSha?: string | null;
  event?: Record<string, unknown>;
}

export function classifyCheckoutFromEventContext(ctx?: EventContext): {
  policy: CheckoutClassification;
  reasons: string[];
};

export interface CheckoutIntegrity {
  trackedClean: boolean;
  stagedClean: boolean;
  untracked: number;
  dirtyPaths: string[];
}

export interface ProvenanceEnvironment {
  platform: string;
  architecture: string;
  hosted: boolean;
}

export interface QualificationProvenanceV1 {
  schemaVersion: 1;
  checkoutPolicy: CheckoutPolicy;
  checkoutCommitSha: string;
  checkoutTreeSha: string;
  checkoutParentShas: string[];
  prHeadSha: string | null;
  prBaseSha: string | null;
  workflowRunId: string | null;
  workflowRunAttempt: number | null;
  playwrightVersion: string;
  nodeVersion: string;
  environment: ProvenanceEnvironment;
}

export function observeCheckout(opts?: {
  cwd?: string;
  git?: (cmd: string, args: string[], opts: { cwd?: string }) => string;
}): CheckoutObservation;

export function inferCheckoutPolicy(
  checkout: { commitSha?: string; parentShas: string[] },
  env?: EventContext,
): CheckoutClassification;

export function buildProvenance(input: {
  checkout: CheckoutObservation;
  checkoutPolicy: CheckoutClassification;
  prHeadSha?: string | null;
  prBaseSha?: string | null;
  workflowRunId?: string | null;
  workflowRunAttempt?: number | null;
  playwrightVersion: string;
  nodeVersion: string;
  environment: ProvenanceEnvironment;
}): QualificationProvenanceV1;

export function readPlaywrightVersion(
  installedPackageJson: string,
  rootPackageJson?: string,
): string | null;

export function isFullSha(value: unknown): boolean;

export function observeCheckoutIntegrity(opts?: {
  cwd?: string;
  git?: (cmd: string, args: string[], opts: { cwd?: string }) => string;
}): CheckoutIntegrity;
