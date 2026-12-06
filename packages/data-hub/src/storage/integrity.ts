/**
 * Deterministic, dependency-free integrity helpers (P02-W03).
 *
 * FNV-1a 32-bit over UTF-8 bytes. Not cryptographic — it detects accidental corruption /
 * truncation and enforces completeness. Where SubtleCrypto is available, a caller MAY layer a
 * SHA-256 digest on top (see `digest` option), but the built-in path never depends on crypto.
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit over the UTF-8 bytes of `input`, returned as 8-char hex. */
export function fnv1a32(input: string): string {
  let hash = FNV_OFFSET >>> 0;
  // Encode to UTF-8 deterministically.
  const bytes = utf8Bytes(input);
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    // Multiply by FNV prime with 32-bit wraparound via Math.imul.
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function utf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  // Fallback: manual UTF-8 encoding (no TextEncoder).
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
      i++;
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return Uint8Array.from(out);
}

/**
 * Deterministic serialization of a chunk's records for hashing. Records are hashed in the
 * order supplied; the key and value are both hashed to detect key/value substitution.
 */
export function digestChunk(records: readonly { key: string; value: unknown }[]): string {
  let acc = '';
  for (const r of records) {
    acc += `${r.key}\u0001${stableStringify(r.value)}\u0002`;
  }
  return fnv1a32(acc);
}

/** Aggregate digest over ordered per-chunk digests. */
export function digestChunks(chunkDigests: readonly string[]): string {
  return fnv1a32(chunkDigests.join('\u0003'));
}

/**
 * One logical operation in a delta change set (P05-R1 delta integrity).
 * `delete` carries no value; `upsert` carries the value to store.
 */
export interface DeltaIntegrityOp {
  readonly key: string;
  readonly deleted: boolean;
  readonly value?: unknown;
}

/**
 * Content-distinguishing digest for a DELTA revision's change set (P05-R1).
 *
 * This is intentionally NOT the digest of the resulting full logical dataset (that requires the
 * whole resolved state). It covers the base identity the delta was applied onto plus the canonical,
 * key-sorted set of operations, so:
 *  - two distinct deltas cannot collide merely because both have "empty" metadata;
 *  - replaying the same change set onto the same base yields the same digest (idempotent);
 *  - an empty change set still digests its base identity, so a no-op delta at base R differs from a
 *    no-op delta at base R+1.
 *
 * `baseRevision` is the revision the delta was applied on top of (the overlay's `origin`).
 */
export function digestDelta(
  baseRevision: number | string,
  ops: readonly DeltaIntegrityOp[],
): string {
  const sorted = [...ops].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let acc = `base\u0001${String(baseRevision)}\u0004`;
  for (const op of sorted) {
    acc += `${op.deleted ? 'D' : 'U'}\u0001${op.key}\u0001${
      op.deleted ? '' : stableStringify(op.value)
    }\u0002`;
  }
  return fnv1a32(acc);
}

/** Deterministic JSON stringify with sorted object keys (so equality is stable). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
