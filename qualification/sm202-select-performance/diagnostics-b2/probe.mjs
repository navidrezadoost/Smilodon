/**
 * SM-202-B2-001 — DIAGNOSTIC residual-cost probe (NOT qualification evidence).
 *
 * Wraps the real methods of the built `enhanced-select` prototype in the page
 * (via the element class) so the sub-steps of the SM-202-B1 render path are
 * timed:
 *   _renderOptions (reuse/full branch), _createLegacyRenderPlan,
 *   _registerShadowItems, _syncRenderedOptionAccessibility,
 *   _syncLegacyActiveAria, _renderSingleOption (per-option realization),
 *   _computeRealizedOptionStateKey, _appendMountedVirtualizationTargets.
 *
 * Each wrapper calls the original, so the measured work is the true work.
 * Self time is exclusive of nested wrapped calls by subtraction.
 */

export const INSTALL_PROBE_SOURCE = `
(() => {
  const Ctor = customElements.get('enhanced-select');
  if (!Ctor || Ctor.__sm202ProbeInstalled) return;
  Ctor.__sm202ProbeInstalled = true;
  const proto = Ctor.prototype;
  const names = [
    '_renderOptions', '_createLegacyRenderPlan', '_registerShadowItems',
    '_syncRenderedOptionAccessibility', '_syncLegacyActiveAria', '_syncComboboxAccessibility',
    '_renderSingleOption', '_computeRealizedOptionStateKey', '_appendMountedVirtualizationTargets',
    '_refreshMountedVirtualizationScope', '_refreshVirtualizationScope', '_finalizePerfMarks',
    '_resolveRenderCycle', '_handleOpen', '_handleClose', '_selectOption',
    '_handleOptionRemove', '_handleSearch', '_syncEmptyStateContext', '_appendMountedVirtualizationTargets',
  ];
  const stats = { counts: {}, inclusiveMs: {}, selfMs: {}, stack: [], renderCalls: [], enabled: false };
  const reset = () => {
    stats.counts = {}; stats.inclusiveMs = {}; stats.selfMs = {}; stats.renderCalls = [];
    for (const n of names) { stats.counts[n] = 0; stats.inclusiveMs[n] = 0; stats.selfMs[n] = 0; }
  };
  window.__sm202Probe = {
    reset,
    start() { reset(); stats.enabled = true; },
    stop() { stats.enabled = false; return this.snapshot(); },
    snapshot() {
      const out = {};
      for (const n of names) out[n] = { count: stats.counts[n], inclusiveMs: +stats.inclusiveMs[n].toFixed(3), selfMs: +stats.selfMs[n].toFixed(3) };
      out.renderCalls = stats.renderCalls.slice();
      return out;
    },
  };
  reset();
  for (const name of names) {
    const orig = proto[name];
    if (typeof orig !== 'function') continue;
    proto[name] = function (...args) {
      if (!stats.enabled) return orig.apply(this, args);
      const parent = stats.stack.length ? stats.stack[stats.stack.length - 1] : null;
      const frame = { name, childMs: 0 };
      stats.stack.push(frame);
      const t0 = performance.now();
      let out;
      try { out = orig.apply(this, args); } finally {
        const dt = performance.now() - t0;
        stats.stack.pop();
        stats.counts[name] += 1;
        stats.inclusiveMs[name] += dt;
        stats.selfMs[name] += Math.max(0, dt - frame.childMs);
        if (parent) parent.childMs += dt;
      }
      return out;
    };
  }
  // Render-call ledger: reuse branch vs rebuild (same first child node kept).
  const origRender = proto._renderOptions;
  proto._renderOptions = function (...args) {
    if (!stats.enabled) return origRender.apply(this, args);
    const c = this._optionsContainer;
    const beforeCount = c ? c.children.length : 0;
    const beforeFirst = c ? c.children[0] : undefined;
    const out = origRender.apply(this, args);
    const afterCount = c ? c.children.length : 0;
    const afterFirst = c ? c.children[0] : undefined;
    const reused = beforeCount > 0 && beforeFirst === afterFirst && beforeCount === afterCount;
    stats.renderCalls.push({ reused, beforeCount, afterCount, keyAfter: this._realizedOptionStateKey !== null });
    return out;
  };
})();
`;
