/**
 * SM-202-B2-001 — DIAGNOSTIC two-stage source-position resolver (NOT
 * qualification evidence).
 *
 *   Vite harness bundle line/col  --(bundle .map)-->  packages/core/dist/index.js line
 *   packages/core/dist line       --(core .map)----->  original TS source/line
 *
 * The bundle's own `.map` carries only 4 flattened sources, one of which is
 * `packages/core/dist/index.js` (Vite/rolldown re-emits it, so the dist text in
 * `sourcesContent` is the flattened bundle-side copy, not byte-identical to
 * the on-disk dist). Stage 1 is therefore exact via VLQ decoding of the bundle
 * map. Stage 2 decodes `packages/core/dist/index.js.map` (55 TS sources with
 * sourcesContent) to map a dist generated line to a TS source line.
 */
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeVLQSegment(str) {
  const out = [];
  let i = 0;
  while (i < str.length) {
    let result = 0;
    let shift = 0;
    let digit;
    do {
      digit = B64.indexOf(str[i++]);
      if (digit === -1) return null;
      result += (digit & 31) << shift;
      shift += 5;
    } while (digit & 32);
    out.push((result & 1) ? -(result >> 1) : (result >> 1));
  }
  return out;
}

/** Decode a source map's mappings into rows: line -> [{genCol, srcIdx, srcLine, srcCol}] (1-based lines/cols). */
function decodeMappings(map) {
  const rows = [];
  let src = 0; let srcLine = 0; let srcCol = 0; let name = 0;
  map.mappings.split(';').forEach((lineStr, idx) => {
    const segs = [];
    let genCol = 0;
    if (lineStr) {
      for (const seg of lineStr.split(',')) {
        if (!seg) continue;
        const v = decodeVLQSegment(seg);
        if (!v || v.length < 1) continue;
        genCol += v[0];
        if (v.length >= 4) {
          src += v[1]; srcLine += v[2]; srcCol += v[3];
          if (v.length >= 5) name += v[4];
          segs.push({ genCol, srcIdx: src, srcLine: srcLine + 1, srcCol: srcCol + 1 });
        } else {
          segs.push({ genCol, srcIdx: null, srcLine: null, srcCol: null });
        }
      }
    }
    rows[idx + 1] = segs;
  });
  return rows;
}

export function createResolver({
  bundlePath = join(REPO_ROOT(), '.sm202-consumer-b2/dist-native/assets/index-DhcBUGmu.js'),
  bundleMapPath = `${bundlePath}.map`,
  coreDistMapPath = join(REPO_ROOT(), 'packages/core/dist/index.js.map'),
} = {}) {
  const bundleMap = JSON.parse(readFileSync(bundleMapPath, 'utf8'));
  const bundleRows = decodeMappings(bundleMap);
  const coreSrcIdx = bundleMap.sources.findIndex((s) => s.endsWith('packages/core/dist/index.js'));
  if (coreSrcIdx === -1) throw new Error('core dist source not in bundle map');
  const coreMap = JSON.parse(readFileSync(coreDistMapPath, 'utf8'));
  const coreRows = decodeMappings(coreMap);

  /**
   * Resolve bundle (1-based) line/col -> { coreDistLine, tsFile, tsLine, tsText }.
   * Stage 1 picks the bundle-map segment on that line with genCol <= col
   * (or the first segment); stage 2 looks up the same dist line in the core map.
   */
  function resolve(bundleLine, bundleCol = 1) {
    const segs = bundleRows[bundleLine] || [];
    let pick = null;
    for (const s of segs) if (s.srcIdx === coreSrcIdx && s.genCol <= bundleCol) pick = s;
    if (!pick) pick = segs.find((s) => s.srcIdx === coreSrcIdx) || null;
    if (!pick || pick.srcIdx !== coreSrcIdx) return { ok: false, reason: 'no-core-segment' };
    const distLine = pick.srcLine;
    const coreSegs = coreRows[distLine] || [];
    if (!coreSegs.length) return { ok: false, reason: 'no-core-map-segment', distLine };
    // Use the first mapped segment of that dist line (function-level attribution
    // is line-granular; column precision within a line is not needed here).
    const cs = coreSegs.find((s) => s.srcIdx != null) || coreSegs[0];
    if (cs.srcIdx == null) return { ok: false, reason: 'unmapped-core-segment', distLine };
    const file = coreMap.sources[cs.srcIdx];
    const text = (coreMap.sourcesContent[cs.srcIdx] || '').split('\n')[cs.srcLine - 1] || '';
    return {
      ok: true,
      bundleLine,
      coreDistLine: distLine,
      tsFile: file.replace(/^.*?src\//, 'packages/core/src/'),
      tsLine: cs.srcLine,
      tsCol: cs.srcCol,
      tsText: text.trim().slice(0, 140),
    };
  }

  return { resolve };
}

function REPO_ROOT() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}
