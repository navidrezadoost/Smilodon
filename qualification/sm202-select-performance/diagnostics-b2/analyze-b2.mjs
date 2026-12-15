#!/usr/bin/env node
/**
 * SM-202-B2-001 — DIAGNOSTIC summary of the raw bounded residual-cost samples.
 * Reads diagnostics-b2/raw/*.jsonl and prints, per (browser, cell, workload):
 * elapsed median/p95 (stats.mjs computeStats), and per-method mean count /
 * inclusive ms / self ms over the measured (non-warmup) samples, plus the
 * render-branch ledger (reuse vs rebuild). All numbers DIAGNOSTIC.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeStats } from '../fixtures/stats.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = join(HERE, 'raw');
const METHODS = ['_renderOptions', '_createLegacyRenderPlan', '_registerShadowItems', '_syncRenderedOptionAccessibility', '_syncLegacyActiveAria', '_syncComboboxAccessibility', '_renderSingleOption', '_computeRealizedOptionStateKey', '_appendMountedVirtualizationTargets', '_refreshMountedVirtualizationScope', '_refreshVirtualizationScope', '_handleOpen'];

const rows = [];
for (const f of readdirSync(RAW).filter((x) => x.endsWith('.jsonl'))) {
  for (const line of readFileSync(join(RAW, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    rows.push(JSON.parse(line));
  }
}
const groups = new Map();
for (const r of rows) {
  const k = `${r.browser}|${r.cell}|${r.workload}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
for (const [k, rs] of [...groups.entries()].sort()) {
  const m = rs.filter((r) => r.warmup === false);
  const st = computeStats(m.map((r) => r.elapsedMs));
  const proc = Math.round(m[0]?.elapsedMs ? (st.median / 16.667) : 0);
  console.log(`\n## ${k}  n=${st.count} median=${st.median}ms p95=${st.p95} min=${st.min} max=${st.max} (~${proc} frames @60Hz) rows=${m[0]?.rows}/${m[0]?.expected}`);
  for (const meth of METHODS) {
    const cnt = mean(m.map((r) => r.probe?.[meth]?.count ?? 0));
    const inc = mean(m.map((r) => r.probe?.[meth]?.inclusiveMs ?? 0));
    const slf = mean(m.map((r) => r.probe?.[meth]?.selfMs ?? 0));
    if (cnt > 0) console.log(`   ${meth}: count=${cnt.toFixed(2)} incl=${inc.toFixed(2)}ms self=${slf.toFixed(2)}ms`);
  }
  const calls = m.flatMap((r) => r.probe?.__renderCalls ?? []);
  console.log(`   renderCalls: reuse=${calls.filter((c) => c.reused).length} rebuild=${calls.filter((c) => !c.reused).length} over ${m.length} samples`);
}
