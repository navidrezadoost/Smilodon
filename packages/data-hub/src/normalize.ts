/**
 * Deterministic text normalization for search/index (P02; ADR-005 SPI, D9 amended).
 *
 * Normalization is applied identically when indexing and when querying, so normalized
 * exact/prefix lookups are consistent. It is:
 *  - deterministic and environment-free (no Intl/ICU, no locale APIs) so results are
 *    byte-identical across runtimes;
 *  - versioned: a named policy id (e.g. `fa@1`) is carried on every result so persisted
 *    indexes can be invalidated/rebuilt when the policy changes (never silently);
 *  - configurable: callers may supply the canonical kaf target and other toggles.
 *
 * D9 canonical-kaf decision (V2-GATE-002 amendment):
 * The Persian (`fa`) preset folds BOTH Arabic kaf U+0643 and Persian keheh U+06A9 to
 * U+06A9 (Persian keheh) as the canonical form. Golden tests cover both source forms.
 */

export type ScriptPreset = 'fa' | 'ar' | 'en';

/** Canonical kaf target: Persian keheh U+06A9 (default, D9) or Arabic kaf U+0643. */
export type KafCanonical = '\u06A9' | '\u0643';

export interface NormalizationPolicy {
  readonly id: string;
  readonly preset: ScriptPreset;
  readonly kaf: KafCanonical;
  readonly lowercase: boolean;
  readonly stripDiacritics: boolean;
  readonly stripJoiners: boolean;
  readonly foldLetters: boolean;
  readonly nfc: boolean;
  readonly collapseWhitespace: boolean;
}

export interface NormalizedText {
  readonly value: string;
  readonly policyId: string;
}

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g;
const TATWEEL = /\u0640/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;

const ALEF_VARIANTS = /[\u0622\u0623\u0625\u0671\u0627]/g;
const ALEF = '\u0627';
const YEH_VARIANTS = /[\u0649\u064A\u06CC]/g;
const YEH = '\u064A';
const TEH_MARBUTA = /\u0629/g;
const HEH = '\u0647';
const WAW_HAMZA = /\u0624/g;
const WAW = '\u0648';
const YEH_HAMZA = /\u0626/g;
const KAF_ANY = /[\u0643\u06A9]/g;

/** Build a policy for a script preset (versioned; defaults honor D9). */
export function policyFor(
  preset: ScriptPreset = 'fa',
  overrides: Partial<Omit<NormalizationPolicy, 'id' | 'preset'>> = {},
): NormalizationPolicy {
  const base: NormalizationPolicy = {
    id: `${preset}@1`,
    preset,
    kaf: '\u06A9',
    lowercase: true,
    stripDiacritics: true,
    stripJoiners: true,
    foldLetters: preset !== 'en',
    nfc: true,
    collapseWhitespace: true,
  };
  if (Object.keys(overrides).length === 0) return base;
  const merged = { ...base, ...overrides };
  const kafTag = merged.kaf === '\u0643' ? 'arf-kaf' : 'fa-kaf';
  return { ...merged, id: `${preset}@1.${kafTag}` };
}

export const FA_POLICY: NormalizationPolicy = policyFor('fa');
export const AR_POLICY: NormalizationPolicy = policyFor('ar');
export const EN_POLICY: NormalizationPolicy = policyFor('en');

function foldLettersWith(s: string, policy: NormalizationPolicy): string {
  let out = s;
  out = out.replace(ALEF_VARIANTS, ALEF);
  out = out.replace(YEH_VARIANTS, YEH);
  out = out.replace(KAF_ANY, policy.kaf);
  out = out.replace(TEH_MARBUTA, HEH);
  out = out.replace(WAW_HAMZA, WAW);
  out = out.replace(YEH_HAMZA, YEH);
  return out;
}

export function normalize(input: string, policy: NormalizationPolicy = FA_POLICY): NormalizedText {
  if (typeof input !== 'string') {
    throw new TypeError('normalize() expects a string');
  }
  let out = policy.nfc ? input.normalize('NFC') : input;
  if (policy.stripDiacritics) out = out.replace(ARABIC_DIACRITICS, '');
  if (policy.stripJoiners) out = out.replace(TATWEEL, '').replace(ZERO_WIDTH, '');
  if (policy.foldLetters) out = foldLettersWith(out, policy);
  if (policy.collapseWhitespace) out = out.replace(/\s+/g, ' ').trim();
  if (policy.lowercase) out = out.toLowerCase();
  return { value: out, policyId: policy.id };
}

export function normalizeString(input: string, policy: NormalizationPolicy = FA_POLICY): string {
  return normalize(input, policy).value;
}

export function isPrefixMatch(
  text: string,
  query: string,
  policy: NormalizationPolicy = FA_POLICY,
): boolean {
  const t = normalizeString(text, policy);
  const q = normalizeString(query, policy);
  if (q.length === 0) return true;
  return t.startsWith(q) || t.split(' ').some((tok) => tok.startsWith(q));
}

export function isExactMatch(
  text: string,
  query: string,
  policy: NormalizationPolicy = FA_POLICY,
): boolean {
  const t = normalizeString(text, policy);
  const q = normalizeString(query, policy);
  if (q.length === 0) return true;
  return t === q || t.split(' ').includes(q);
}

/** True if a previously-built index (by policy id) is stale under the current policy. */
export function isIndexStale(indexedPolicyId: string, policy: NormalizationPolicy): boolean {
  return indexedPolicyId !== policy.id;
}
