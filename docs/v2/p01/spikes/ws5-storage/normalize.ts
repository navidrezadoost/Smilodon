/**
 * P01 / WS5 — Text normalization for search/index (ADR-005 SPI).
 *
 * Deterministic, environment-free, applied identically when indexing and when
 * querying so that normalized exact/prefix lookups are consistent. Covers the
 * three target scripts: Persian (fa), Arabic (ar), English (en).
 *
 * Design notes:
 *  - Normalization is a pure function string -> string; no locale APIs required
 *    (avoids ICU dependence and matches across environments).
 *  - We do NOT fold Persian/Arabic into Latin; we canonicalize within each script.
 *  - Diacritics (Arabic harakat) and tatweel are stripped.
 *  - Arabic/Persian letter variants are unified to a canonical form.
 */

// Arabic/Persian letter-variant canonicalization.
//  إ أ آ ٱ  -> ا      (alef variants)
//  ی (U+06CC fa) -> ي (U+064A ar)  -- or unify both to one; we pick Arabic yeh
//  ك (U+0643 ar) and ک (U+06A9 fa) -> unify to U+06A9 (Persian keheh) is also an
//    option; we unify to U+0643 (Arabic kaf) for a single canonical. The choice is
//    arbitrary but MUST be consistent; documented so both scripts map identically.
//  ة -> ه ,  ى -> ي
//  Zero-width non-joiner (ZWNJ U+200C) and ZWJ (U+200D) removed for search.
const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g; // harakat + superscript alef
const TATWEEL = /\u0640/g;
const ZW = /[\u200B-\u200D\uFEFF]/g;

const LETTER_FOLD: ReadonlyArray<[RegExp, string]> = [
  [/[إأآٱا]/g, 'ا'], // alef variants -> bare alef
  [/[ىيی]/g, 'ي'], // alef maksura / yeh variants -> arabic yeh
  [/[كک]/g, 'ك'], // arabic kaf / persian keheh -> arabic kaf
  [/ة/g, 'ه'], // teh marbuta -> heh
  [/ؤ/g, 'و'], // waw with hamza -> waw
  [/ئ/g, 'ي'], // yeh with hamza -> yeh
];

/** Strip Arabic diacritics + tatweel + zero-width marks. */
export function stripMarks(s: string): string {
  return s.replace(ARABIC_DIACRITICS, '').replace(TATWEEL, '').replace(ZW, '');
}

/** Canonicalize Arabic/Persian letter variants. */
export function foldLetters(s: string): string {
  let out = s;
  for (const [re, to] of LETTER_FOLD) out = out.replace(re, to);
  return out;
}

/**
 * Full search normalization: strip marks, fold script variants, Unicode NFC,
 * collapse whitespace to single spaces, trim. Optionally lowercase (folds
 * English case; harmless for Arabic/Persian which have no case).
 */
export function normalizeSearch(s: string, opts: { lower?: boolean } = {}): string {
  const lower = opts.lower ?? true;
  let out = stripMarks(s.normalize('NFC'));
  out = foldLetters(out);
  out = out.replace(/\s+/g, ' ').trim();
  if (lower) out = out.toLowerCase();
  return out;
}

/** Is the normalized query a prefix of the normalized text? */
export function isPrefixMatch(text: string, query: string): boolean {
  const t = normalizeSearch(text);
  const q = normalizeSearch(query);
  if (q.length === 0) return true;
  return t.startsWith(q) || t.split(' ').some((tok) => tok.startsWith(q));
}

/** Exact (token) match after normalization. */
export function isExactMatch(text: string, query: string): boolean {
  const t = normalizeSearch(text);
  const q = normalizeSearch(query);
  if (q.length === 0) return true;
  return t === q || t.split(' ').includes(q);
}
