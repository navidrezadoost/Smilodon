/**
 * P01 / WS5 — normalization vectors (Persian / Arabic / English).
 * Run: npx vitest run docs/v2/p01/spikes/ws5-storage
 *
 * These vectors pin the canonicalization contract so both index-time and
 * query-time normalization agree, and so cross-script search behaves predictably.
 */
import { describe, it, expect } from 'vitest';
import {
  normalizeSearch,
  stripMarks,
  foldLetters,
  isPrefixMatch,
  isExactMatch,
} from './normalize';

describe('WS5 normalization — marks', () => {
  it('strips Arabic harakat and tatweel', () => {
    // كَتَبَ (kaf-fatha-tah-...-fatha) with tatweel
    expect(stripMarks('كَـتَبَ')).toBe('كتب');
  });

  it('removes ZWNJ (Persian non-joiner)', () => {
    // می‌خواهم contains ZWNJ between ی and خ
    expect(stripMarks('می\u200Cخواهم')).toBe('میخواهم');
  });
});

describe('WS5 normalization — letter folding', () => {
  const vectors: Array<[string, string]> = [
    // alef variants -> bare alef
    ['أحمد', 'احمد'],
    ['إسلام', 'اسلام'],
    ['آب', 'اب'],
    // persian yeh / arabic yeh / alef maksura unified
    ['علي', 'علي'],
    ['علی', 'علي'], // persian yeh -> arabic yeh
    ['مصطفى', 'مصطفي'], // alef maksura -> yeh
    // kaf variants
    ['كتاب', 'كتاب'],
    ['کتاب', 'كتاب'], // persian keheh -> arabic kaf
    // teh marbuta -> heh
    ['مدرسة', 'مدرسه'],
  ];
  it.each(vectors)('%s -> %s', (input, expected) => {
    expect(foldLetters(input)).toBe(expected);
  });
});

describe('WS5 normalization — cross-script query matching', () => {
  it('Persian query matches Arabic-indexed text (kaf variant)', () => {
    // Index "كتاب" (arabic kaf); query "کتاب" (persian keheh) should match.
    expect(isPrefixMatch('كتاب', 'کتاب')).toBe(true);
    expect(isExactMatch('كتاب', 'کتاب')).toBe(true);
  });

  it('alefty variants match', () => {
    expect(isExactMatch('آدم', 'ادم')).toBe(true);
    expect(isExactMatch('أحمد', 'احمد')).toBe(true);
  });

  it('diacritics-insensitive', () => {
    expect(isExactMatch('مُحَمَّد', 'محمد')).toBe(true);
  });
});

describe('WS5 normalization — English', () => {
  it('lowercases and matches case-insensitively', () => {
    expect(normalizeSearch('Hello World')).toBe('hello world');
    expect(isPrefixMatch('Hello World', 'hello')).toBe(true);
    expect(isExactMatch('Hello', 'HELLO')).toBe(true);
  });

  it('prefix matches any token', () => {
    expect(isPrefixMatch('the quick brown fox', 'qui')).toBe(true);
    expect(isPrefixMatch('the quick brown fox', 'bro')).toBe(true);
    expect(isPrefixMatch('the quick brown fox', 'zzz')).toBe(false);
  });

  it('collapses whitespace', () => {
    expect(normalizeSearch('  a   b\t c ')).toBe('a b c');
  });
});

describe('WS5 normalization — properties', () => {
  it('idempotent: normalize(normalize(x)) === normalize(x)', () => {
    for (const s of ['أحمد', 'کتاب مُحَمَّد', '  Hello  World ', 'می\u200Cخواهم', 'مدرسة']) {
      const once = normalizeSearch(s);
      expect(normalizeSearch(once)).toBe(once);
    }
  });

  it('deterministic across calls', () => {
    const s = 'مُحَمَّد کتاب Hello';
    expect(normalizeSearch(s)).toBe(normalizeSearch(s));
  });
});
