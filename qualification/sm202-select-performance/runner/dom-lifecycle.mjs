/**
 * SM-202 A-R1 — DOM lifecycle by node identity (§14).
 *
 * Tracks the realized option rows through the open lifecycle using NODE
 * IDENTITY (a WeakRef token assigned to each row on first sight), not counts.
 * This distinguishes:
 *   - retained nodes (reused from a previous equal count) — same identity, or
 *   - recreated nodes (a new identity for the same option) — a full rebuild.
 *
 * Recorded states: before open, at first usable presentation, at realization
 * completion, after scroll, after close, after reopen — plus the peak realized
 * count. A retained-count leak is reported as the rows that remain after close
 * relative to before open.
 */
import { buildObservation } from '../harness/observations.mjs';

/**
 * Snapshot the current realized option rows with a stable per-node identity
 * token. Runs in-page. Returns identities (as smIndex values) so the runner can
 * compare across states without holding node refs across evaluations.
 */
async function snapshotRows(page) {
  return page.evaluate(() => {
    const el = document.getElementById('bench-select') || document.querySelector('enhanced-select');
    const container = el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
    if (!container) return { rows: [] };
    const all = [...container.querySelectorAll('*')];
    const rows = all.filter((n) => {
      const tag = n.tagName.toLowerCase();
      return tag.includes('option') || n.getAttribute('role') === 'option';
    });
    return {
      rows: rows.map((n) => {
        if (!n.__sm202NodeId) n.__sm202NodeId = `n-${Math.random().toString(36).slice(2)}`;
        const raw = n.dataset?.smIndex ?? n.getAttribute?.('data-sm-index') ?? n.getAttribute?.('value');
        return { nodeId: n.__sm202NodeId, identity: raw == null ? null : Number(raw) };
      }),
      totalNodes: all.length,
    };
  });
}

/** Compute retained-vs-recreated between two snapshots keyed by option identity. */
function diffByIdentity(a, b) {
  const byIdentA = new Map((a.rows || []).filter((r) => r.identity != null).map((r) => [r.identity, r.nodeId]));
  const byIdentB = new Map((b.rows || []).filter((r) => r.identity != null).map((r) => [r.identity, r.nodeId]));
  let retained = 0;
  let recreated = 0;
  for (const [ident, nodeIdB] of byIdentB) {
    if (byIdentA.has(ident)) {
      if (byIdentA.get(ident) === nodeIdB) retained += 1; else recreated += 1;
    }
  }
  return { retained, recreated, compared: byIdentB.size };
}

/**
 * Capture the full DOM lifecycle for a scenario. Returns an object with each
 * boundary snapshot and the retained/recreated analysis (§14). Also emits a
 * canonical `domGrowth` observation (final realized count) for the validator.
 */
export async function captureDomLifecycle(page, scenario) {
  await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
  const beforeOpen = await snapshotRows(page);

  const openResult = await page.evaluate(() => window.__sm202.open({ cold: true }));
  const atFirstUsable = await snapshotRows(page);
  const atCompletion = await snapshotRows(page);

  // Scroll the options container and re-snapshot.
  const afterScroll = await page.evaluate(() => {
    const el = document.getElementById('bench-select') || document.querySelector('enhanced-select');
    const c = el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
    if (c) c.scrollTop = c.scrollHeight;
    return Boolean(c);
  });
  await page.waitForTimeout(100);
  const afterScrollSnap = await snapshotRows(page);

  const closeResult = await page.evaluate(() => window.__sm202.close());
  const afterClose = await snapshotRows(page);

  const reopenResult = await page.evaluate(() => window.__sm202.open({ cold: false }));
  const afterReopen = await snapshotRows(page);

  const peak = [beforeOpen, atFirstUsable, atCompletion, afterScrollSnap, afterReopen]
    .reduce((m, s) => Math.max(m, (s.rows || []).length), 0);

  const growth = {
    beforeOpen: beforeOpen.rows.length,
    atFirstUsable: atFirstUsable.rows.length,
    atCompletion: atCompletion.rows.length,
    afterScroll: afterScrollSnap.rows.length,
    afterClose: afterClose.rows.length,
    afterReopen: afterReopen.rows.length,
    peak,
    // Retained/recreated analysis from before-open to reopen, and completion→close.
    usableVsCompletion: diffByIdentity(atFirstUsable, atCompletion),
    completionVsReopen: diffByIdentity(atCompletion, afterReopen),
    // Leak signal: rows that remain after close relative to before open, and any
    // rows the reopened DOM did NOT reuse from completion (a full rebuild).
    retainedAfterClose: afterClose.rows.length - beforeOpen.rows.length,
    reopenedNotReused: diffByIdentity(atCompletion, afterReopen).recreated,
    outcomes: {
      openComplete: openResult?.complete ?? null,
      closeRows: closeResult?.rowsAfterClose ?? null,
      reopenComplete: reopenResult?.complete ?? null,
      scrolled: afterScroll,
    },
  };

  const observation = buildObservation('domGrowth', {
    rows: growth.atCompletion,
    validity: { valid: growth.atCompletion > 0 && growth.atCompletion === growth.peak },
    dom: growth,
  });
  return { growth, observation };
}
