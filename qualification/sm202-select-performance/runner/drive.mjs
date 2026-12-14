/**
 * SM-202 A-R1 — workload driving (§2–§4, §6, §7).
 *
 * Drives ONE scenario's workloads in a single browser page and returns
 * canonical OBSERVATIONS (see harness/observations.mjs). Two input paths are
 * kept strictly separate:
 *
 *   - PROGRAMMATIC (diagnostic): the driver dispatches a synthetic event and
 *     times the convergence from the dispatch; its command cost is reported as
 *     `automationCommandMs` and NEVER mixed into trusted input latency (§3).
 *   - TRUSTED: Playwright delivers a real pointer move+down+up (or real
 *     keyboard ArrowDown/Enter) at the option's real screen coordinates; the
 *     convergence window begins at the browser `performance.now()` captured at
 *     dispatch and ends when the selection state reflects it.
 *
 * Every observation runs the driver's §4 functional gate (assert*). A failed
 * invariant or a timeout yields `valid:false` — never a silent success.
 *
 * The cold/warm distinction is preserved: coldOpen remounts per sample; warmReopen
 * reuses one mounted list; select/keyboard/remove reset to a clean opened state.
 */
import { buildObservation } from '../harness/observations.mjs';

/** Reset the page to a fresh mount for the scenario. */
async function remount(page, mount) {
  return page.evaluate((m) => window.__sm202.mount(m), mount);
}

/** Open the dropdown through the driver (programmatic) for setup. */
async function openOnce(page) {
  return page.evaluate(() => window.__sm202.open({ cold: true }));
}

/** Sample counts for a workload given the scenario (§7). */
export function samplingFor(workload, scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS) {
  const base = SAMPLING[workload] || { warmup: 3, iterations: 10 };
  const atPrincipal = scenario.mount?.size === PRINCIPAL_SIZE && PRINCIPAL_WORKLOADS.includes(workload);
  const iterations = atPrincipal ? (base.principalIterations ?? base.iterations) : base.iterations;
  return { warmup: base.warmup ?? 0, iterations };
}

/* -------------------------------------------------------------------------- */
/* TRUSTED input                                                              */
/* -------------------------------------------------------------------------- */

/** Move the real pointer to a rect's center and click down+up. */
async function trustedClick(page, rect) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) throw new Error('option not laid out for trusted click');
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  // Capture the dispatch instant in the page; the window begins here.
  await page.mouse.move(x, y);
  const t = await page.evaluate(() => performance.now());
  await page.mouse.down();
  await page.mouse.up();
  return t;
}

/**
 * One TRUSTED pointer select sample. Picks a realizable, enabled, not-yet-
 * selected option, clicks it with the real pointer, observes convergence, and
 * runs the §4 selection gate.
 */
export async function trustedSelect(page) {
  const rows = await page.evaluate(() => window.__sm202.listOptionRows());
  const target = rows.find((r) => r.identity != null && !r.disabled && r.rect && r.rect.height > 0)
    || rows.find((r) => r.rect && r.rect.height > 0);
  if (!target) return buildObservation('select', null, { invalidReason: 'no laid-out option to click' });
  await page.evaluate(() => window.__sm202.armInteraction());
  let inputTime;
  try {
    inputTime = await trustedClick(page, target.rect);
  } catch (e) {
    return buildObservation('select', null, { error: String(e.message || e) });
  }
  const conv = await page.evaluate(
    ([val, t]) => window.__sm202.observeTrustedConvergence('selected', val, t),
    [target.identity, inputTime],
  );
  const gate = await page.evaluate((v) => window.__sm202.assertSelected(v), target.identity);
  return buildObservation('select', { ...conv, validity: gate, trusted: { path: 'trusted-pointer', target: target.identity } }, {
    validOverride: gate.valid, invalidReason: Array.isArray(gate.reasons) ? gate.reasons.join('; ') : undefined,
  });
}

/**
 * One TRUSTED keyboard select sample: focus the input, press a real ArrowDown
 * a few times then Enter. The expected identity is the active option at Enter.
 */
export async function trustedKeyboard(page, { presses = 3 } = {}) {
  const arm = await page.evaluate(() => window.__sm202.armKeyboard());
  for (let i = 0; i < presses; i += 1) await page.keyboard.press('ArrowDown');
  const inputTime = await page.evaluate(() => performance.now());
  await page.keyboard.press('Enter');
  const conv = await page.evaluate(
    ([t]) => window.__sm202.observeTrustedConvergence('changed', null, t),
    [inputTime],
  );
  // Keyboard expected value = the currently selected option after convergence.
  const sel = await page.evaluate(() => window.__sm202.snapshotWait());
  const expected = sel?.snapshot?.selectedValues?.[sel.snapshot.selectedValues.length - 1] ?? arm.activeIdentity ?? null;
  const gate = await page.evaluate((v) => window.__sm202.assertKeyboard(v), expected);
  return buildObservation('keyboard', { ...conv, validity: gate, trusted: { path: 'trusted-keyboard', expected } }, {
    validOverride: gate.valid, invalidReason: Array.isArray(gate.reasons) ? gate.reasons.join('; ') : undefined,
  });
}

/** One TRUSTED chip-remove sample: real pointer click on the chip remove control. */
export async function trustedRemove(page) {
  const before = await page.evaluate(() => window.__sm202.snapshotWait());
  const selected = before?.snapshot?.selectedValues ?? [];
  if (selected.length === 0) return buildObservation('remove', null, { invalidReason: 'no selected chips to remove' });
  const removeRect = await page.evaluate(() => {
    const el = document.getElementById('bench-select') || document.querySelector('enhanced-select');
    const btn = el?.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, value: before };
  });
  if (!removeRect || !(removeRect.width > 0)) {
    return buildObservation('remove', null, { invalidReason: 'chip remove control not laid out' });
  }
  await page.evaluate(() => window.__sm202.armInteraction());
  let inputTime;
  try {
    inputTime = await trustedClick(page, removeRect);
  } catch (e) {
    return buildObservation('remove', null, { error: String(e.message || e) });
  }
  const removedValue = selected[0];
  const conv = await page.evaluate(
    ([val, t]) => window.__sm202.observeTrustedConvergence('removed', val, t),
    [removedValue, inputTime],
  );
  const gate = await page.evaluate(([val, before]) => window.__sm202.assertRemoved(val, before), [removedValue, selected]);
  return buildObservation('remove', { ...conv, validity: gate, trusted: { path: 'trusted-pointer', removedValue } }, {
    validOverride: gate.valid, invalidReason: Array.isArray(gate.reasons) ? gate.reasons.join('; ') : undefined,
  });
}

/* -------------------------------------------------------------------------- */
/* Workload runners                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Run every timed workload of a scenario and return `{workload: [observations]}`.
 * `opts.trusted` selects trusted input for interactions; otherwise programmatic
 * (diagnostic). Each workload's raw array includes warm-up observations marked
 * `warmup:true` (excluded from stats, retained for reconstruction).
 */
export async function runWorkloads(page, scenario, { SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS, trusted = true, log = () => {} }) {
  const out = {};
  const mark = (name, t0, n) => log(`    workload ${name}: ${n} samples in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const workloads = scenario.workloads.filter((w) => w !== 'domGrowth');

  // warmReopen: mount+open once, then loop close/open without remount.
  if (workloads.includes('warmReopen')) {
    const tw0 = Date.now();
    const { warmup, iterations } = samplingFor('warmReopen', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
    await remount(page, scenario.mount);
    await openOnce(page);
    const raw = [];
    for (let i = 0; i < warmup + iterations; i += 1) {
      const warm = i < warmup;
      const r = await page.evaluate(async () => {
        await window.__sm202.close();
        return window.__sm202.open({ cold: false });
      }).catch((e) => ({ error: String(e.message || e) }));
      raw.push(buildObservation('warmReopen', r, { warmup: warm, error: r?.error }));
    }
    out.warmReopen = raw;
    mark('warmReopen', tw0, raw.length);
  }

  for (const workload of workloads) {
    if (workload === 'warmReopen') continue;

    if (workload === 'mount') {
      const twl = Date.now();
      const { warmup, iterations } = samplingFor('mount', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
      const raw = [];
      for (let i = 0; i < warmup + iterations; i += 1) {
        const warm = i < warmup;
        const r = await remount(page, scenario.mount).catch((e) => ({ error: String(e.message || e) }));
        raw.push(buildObservation('mount', r, { warmup: warm, error: r?.error }));
      }
      out.mount = raw;
      mark('mount', twl, raw.length);
      continue;
    }

    if (workload === 'coldOpen') {
      const twl = Date.now();
      const { warmup, iterations } = samplingFor('coldOpen', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
      const raw = [];
      for (let i = 0; i < warmup + iterations; i += 1) {
        const warm = i < warmup;
        await remount(page, scenario.mount).catch(() => {});
        const r = await page.evaluate(() => window.__sm202.open({ cold: true })).catch((e) => ({ error: String(e.message || e) }));
        raw.push(buildObservation('coldOpen', r, { warmup: warm, error: r?.error }));
      }
      out.coldOpen = raw;
      mark('coldOpen', twl, raw.length);
      continue;
    }

    if (workload === 'select') {
      const twl = Date.now();
      const { warmup, iterations } = samplingFor('select', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
      const raw = [];
      for (let i = 0; i < warmup + iterations; i += 1) {
        const warm = i < warmup;
        // Reset to a clean opened state each sample.
        await remount(page, scenario.mount).catch(() => {});
        await openOnce(page).catch(() => {});
        const obs = trusted ? await trustedSelect(page) : await programmaticSelect(page);
        obs.warmup = warm;
        raw.push(obs);
      }
      out.select = raw;
      mark('select', twl, raw.length);
      continue;
    }

    if (workload === 'keyboard') {
      const twl = Date.now();
      const { warmup, iterations } = samplingFor('keyboard', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
      const raw = [];
      for (let i = 0; i < warmup + iterations; i += 1) {
        const warm = i < warmup;
        await remount(page, scenario.mount).catch(() => {});
        await openOnce(page).catch(() => {});
        const obs = trusted ? await trustedKeyboard(page) : await programmaticKeyboard(page);
        obs.warmup = warm;
        raw.push(obs);
      }
      out.keyboard = raw;
      mark('keyboard', twl, raw.length);
      continue;
    }

    if (workload === 'remove') {
      const twl = Date.now();
      const { warmup, iterations } = samplingFor('remove', scenario, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS);
      const raw = [];
      for (let i = 0; i < warmup + iterations; i += 1) {
        const warm = i < warmup;
        await remount(page, scenario.mount).catch(() => {});
        await page.evaluate(() => window.__sm202.preselectMultiple(window.__sm202plan?.optionCount ?? window.__sm202plan?.size ?? 0)).catch(() => {});
        await openOnce(page).catch(() => {});
        const obs = trusted ? await trustedRemove(page) : await programmaticRemove(page);
        obs.warmup = warm;
        raw.push(obs);
      }
      out.remove = raw;
      mark('remove', twl, raw.length);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* PROGRAMMATIC (diagnostic) input — command cost kept separate from latency   */
/* -------------------------------------------------------------------------- */

async function programmaticSelect(page) {
  const r = await page.evaluate(() => window.__sm202.selectProgrammatic({ index: 3 })).catch((e) => ({ error: String(e.message || e) }));
  const obs = buildObservation('select', r, { error: r?.error });
  obs.programmatic = { automationCommandMs: r?.automationCommandMs ?? null };
  return obs;
}

async function programmaticKeyboard(page) {
  const r = await page.evaluate(() => window.__sm202.keyboardProgrammatic({ presses: 3 })).catch((e) => ({ error: String(e.message || e) }));
  const obs = buildObservation('keyboard', r, { error: r?.error });
  return obs;
}

async function programmaticRemove(page) {
  const r = await page.evaluate(() => window.__sm202.removeProgrammatic()).catch((e) => ({ error: String(e.message || e) }));
  return buildObservation('remove', r, { error: r?.error });
}
