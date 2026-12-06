/**
 * P02 — Text normalization golden tests (ADR-005 SPI, D9 amended).
 *
 * Verifies deterministic, environment-free normalization for fa/ar/en, the versioned policy
 * pin, configurability, exact/prefix matching, and — critically for D9 — that BOTH Arabic kaf
 * (U+0643) and Persian keheh (U+06A9) fold to the canonical U+06A9 in the fa preset.
 */
import { describe, it, expect } from 'vitest';
import {
  FA_POLICY,
  AR_POLICY,
  EN_POLICY,
  normalize,
  normalizeString,
  policyFor,
  isPrefixMatch,
  isExactMatch,
  isIndexStale,
} from '../src/normalize';

const AR_KAF = '\u0643'; // ك  Arabic kaf
const FA_KAF = '\u06A9'; // ک  Persian keheh (canonical, D9)

describe('P02 normalization — D9 canonical kaf', () => {
  it('folds Arabic kaf (U+0643) to Persian keheh (U+06A9) in the fa preset', () => {
    const out = normalizeString(`باز${AR_KAF}`); // بازار with Arabic kaf
    expect(out).toContain(FA_KAF);
    expect(out).not.toContain(AR_KAF);
  });

  it('keeps Persian keheh (U+06A9) as-is in the fa preset', () => {
    const out = normalizeString(`باز${FA_KAF}`);
    expect(out).toContain(FA_KAF);
    expect(out).not.toContain(AR_KAF);
  });

  it('BOTH source forms normalize to the SAME string (golden equality)', () => {
    expect(normalizeString(`باز${AR_KAF}`)).toBe(normalizeString(`باز${FA_KAF}`));
    expect(normalizeString(`باز${AR_KAF}`)).toBe(`باز${FA_KAF}`);
  });

  it('the canonical kaf is configurable (policy override to Arabic kaf)', () => {
    const arKafPolicy = policyFor('fa', { kaf: AR_KAF });
    expect(arKafPolicy.id).toContain('arf-kaf');
    const out = normalizeString(`باز${FA_KAF}`, arKafPolicy);
    expect(out).toContain(AR_KAF);
    expect(out).not.toContain(FA_KAF);
  });
});

describe('P02 normalization — fa/ar/en presets', () => {
  it('fa: strips diacritics, folds alef/yeh/teh-marbuta variants', () => {
    // أ -> ا, ي/ی -> ي, ة -> ه, harakat stripped
    expect(normalizeString('أَحْمَد')).toBe(normalizeString('احمد'));
    expect(normalizeString('مَدْرَسَة')).toBe(normalizeString('مدرسه'));
    expect(normalizeString('كتاب')).toBe(normalizeString('کتـاب')); // tatweel + kaf
  });

  it('fa: removes zero-width non-joiner and tatweel', () => {
    expect(normalizeString('می\u200Cخواهم')).toBe(normalizeString('میخواهم'));
    expect(normalizeString('کــتاب')).toBe(normalizeString('کتاب'));
  });

  it('en: lowercases and collapses whitespace, no Arabic folding', () => {
    expect(normalizeString('  Hello   World ', EN_POLICY)).toBe('hello world');
  });

  it('collapseWhitespace trims and single-spaces', () => {
    expect(normalizeString(' a\t b\n c ')).toBe('a b c');
  });
});

describe('P02 normalization — versioning & staleness', () => {
  it('each preset carries a versioned policy id', () => {
    expect(normalize('x').policyId).toBe('fa@1');
    expect(normalize('x', AR_POLICY).policyId).toBe('ar@1');
    expect(normalize('x', EN_POLICY).policyId).toBe('en@1');
  });

  it('isIndexStale detects a policy-version change (no silent reuse of a stale index)', () => {
    expect(isIndexStale('fa@1', FA_POLICY)).toBe(false);
    expect(isIndexStale('fa@0', FA_POLICY)).toBe(true);
    const arKaf = policyFor('fa', { kaf: AR_KAF });
    expect(isIndexStale('fa@1', arKaf)).toBe(true);
  });
});

describe('P02 normalization — matching', () => {
  it('isPrefixMatch works across kaf variants and token boundaries', () => {
    expect(isPrefixMatch(`باز${AR_KAF}`, `باز${FA_KAF}`)).toBe(true);
    expect(isPrefixMatch('hello world', 'wor')).toBe(true);
    expect(isPrefixMatch('hello', 'zzz')).toBe(false);
    expect(isPrefixMatch('anything', '')).toBe(true);
  });

  it('isExactMatch matches whole string or a token', () => {
    expect(isExactMatch('hello world', 'world')).toBe(true);
    expect(isExactMatch('hello world', 'hello world')).toBe(true);
    expect(isExactMatch('hello', 'hell')).toBe(false);
  });

  it('normalize throws on non-string input', () => {
    // @ts-expect-error deliberate wrong type
    expect(() => normalize(123)).toThrow(TypeError);
  });
});
