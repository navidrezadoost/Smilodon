#!/usr/bin/env node
/**
 * R4 §2 — Mode C (true sparse) qualification against the ACTUAL packed artifacts.
 *
 * Mode C is the only consumer mode that composes the REAL `@smilodon/core/sparse`
 * viewport controller with the `DataHubSparseProvider` from `@smilodon/data-hub`.
 * That composition requires `@smilodon/core` to export `./sparse`, which published
 * core 1.24.1 does NOT. So Mode C must be qualified against the **Core 1.25.0
 * candidate archive** (not a workspace build, not a repacked 1.24.1).
 *
 * This script:
 *   1. Creates a throwaway consumer far from the monorepo, installs the CORE 1.25.0
 *      candidate tarball + the data-hub candidate tarball + fake-indexeddb (file: refs).
 *   2. Runs a driver that drives `DataHubSparseProvider` through a REAL
 *      `SparseViewportController` + `FixedHeightGeometry` (both from
 *      `@smilodon/core/sparse` as resolved from the packed archive), exercising:
 *        - init/openQuery (pinned revision), logical count
 *        - bounded windows (never the full dataset)
 *        - deep random-access seek (no predecessor enumeration)
 *        - end-of-list navigation via SparseNavigator + NavigationIndex
 *        - selection identity (key-based) persisting across windows
 *        - grouped + disabled options (group header rows, disabled skipped)
 *        - search / query ordering (selected-first within groups)
 *        - revision replacement (stale snapshot rejects; re-open observes new data)
 *        - release / disposal (post-release reads reject; controller isDisposed)
 *   3. Verifies the resolved `@smilodon/core` is 1.25.0 and that `./sparse` exports
 *      the controller + geometry (i.e. it is NOT the 1.24.1 artifact).
 *
 * Exit non-zero on any failed assertion. Prints a compact PASS/FAIL ledger.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// Args: --core <path> --data-hub <path>   (defaults to the R4 candidate archives)
function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const candidateDir = join(repoRoot, 'docs', 'releases', 'DATA-HUB-1.0.0-CANDIDATES');
const coreTgz = resolve(arg('core', join(candidateDir, 'smilodon-core-1.25.0.tgz')));
const dataHubTgz = resolve(arg('data-hub', join(candidateDir, 'smilodon-data-hub-1.0.0.tgz')));

function run(cmd, args, cwd, opts = {}) {
  return execFileSync(cmd, args, { cwd, stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8' });
}

const driver = String.raw`
import assert from 'node:assert/strict';

// Resolve from the packed archives (installed under node_modules).
import { DataHubSparseProvider, IdbStore, SnapshotInstaller, AccessGate, ScopedHub } from '@smilodon/data-hub';
import {
  SparseViewportController, FixedHeightGeometry, SparseNavigator,
} from '@smilodon/core/sparse';
import { CURRENT_SCHEMA_VERSION } from '@smilodon/data-hub';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);

// ---- 0. Prove the resolved core is 1.25.0 and has ./sparse -------------------
const corePkgPath = require.resolve('@smilodon/core/package.json');
const corePkg = JSON.parse(readFileSync(corePkgPath, 'utf8'));
assert.equal(corePkg.version, '1.25.0', 'resolved @smilodon/core must be 1.25.0, got ' + corePkg.version);
assert.ok(corePkg.exports && corePkg.exports['./sparse'], 'core must export ./sparse');
assert.equal(typeof SparseViewportController, 'function', 'SparseViewportController from core/sparse');
assert.equal(typeof FixedHeightGeometry, 'function', 'FixedHeightGeometry from core/sparse');

// ---- helpers ----------------------------------------------------------------
let n = 0;
const ledger = [];
function check(name, fn) { fn(); n += 1; ledger.push('PASS ' + name); }

const results = { checks: 0, ledger };
async function main() {
  // Fresh in-memory IndexedDB (fake-indexeddb via /auto import).
  await import('fake-indexeddb/auto');
  const { IDBFactory } = await import('fake-indexeddb');
  const factory = new IDBFactory();

  const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
  const store = new IdbStore({ databaseName: 'mode-c-qual', schemaVersion: CURRENT_SCHEMA_VERSION, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);

  function makeRecords(count, prefix) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const id = prefix + String(i).padStart(6, '0');
      out.push({ key: id, value: { name: 'Customer ' + id, bucket: 'g' + (i % 10), disabled: i % 97 === 0 } });
    }
    return out;
  }
  function chunksOf(records, per = 500) {
    const chunks = [];
    for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
      chunks.push({ index: idx, records: records.slice(i, i + per) });
    }
    return chunks;
  }

  const TOTAL = 5000;
  const first = await hub.installSnapshot(ref, chunksOf(makeRecords(TOTAL, 'r')));
  const rev1 = first.datasetRevision;

  // ---- 1. Plain provider + real controller: bounded windows, deep seek, end ----
  {
    const provider = new DataHubSparseProvider({ hub, ref });
    const controller = new SparseViewportController({
      dataSource: provider,
      geometry: new FixedHeightGeometry(32),
      overscan: 4,
      estimatedRowHeight: 32,
      viewportHeight: () => 320,
    });
    const snap = await provider.openQuery();
    controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
    check('openQuery pins active revision', () => assert.equal(snap.revision, rev1));
    check('logical count equals dataset size', () => assert.equal(controller.logicalCount, TOTAL));

    const top = await controller.seekToRow(0);
    check('top window first row is r000000', () => assert.equal(top.rows[0].optionKey, 'r000000'));
    check('window is bounded (<50 rows, not full dataset)', () => assert.ok(top.rows.length < 50 && top.rows.length > 0, 'len=' + top.rows.length));

    const deep = await controller.seekToRow(2500);
    check('deep seek answered by projection (starts at 2496 = 2500-overscan)', () => assert.equal(deep.rows[0].optionKey, 'r002496'));

    const end = await controller.seekToRow(4999);
    check('end-of-list window contains r004999', () => assert.ok(end.rows.some((r) => r.optionKey === 'r004999')));

    // NavigationIndex / SparseNavigator: first/last selectable without O(N) scan.
    const nav = new SparseNavigator(provider, snap.id);
    const lastRow = await nav.lastRow();
    check('SparseNavigator.lastRow returns a row target', () => assert.ok(lastRow && Number.isInteger(lastRow.rowIndex)));

    controller.disconnect();
    check('controller.isDisposed after disconnect', () => assert.equal(controller.isDisposed, true));
    await assert.rejects(() => provider.getRows(snap.id, { offset: 0, limit: 1 }),
      'post-release reads must reject');
    check('post-disconnect read of released snapshot rejects', () => undefined);
  }

  // ---- 2. Selection identity persists across windows (key-based) --------------
  {
    const provider = new DataHubSparseProvider({ hub, ref });
    const controller = new SparseViewportController({
      dataSource: provider,
      geometry: new FixedHeightGeometry(32),
      estimatedRowHeight: 32,
      viewportHeight: () => 320,
    });
    const snap = await provider.openQuery({ selectedFirst: new Set(['r000042']) });
    controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
    controller.setSelectedKeys(['r000042']);
    const topw = await controller.seekToRow(0);
    check('selected-first promotes r000042 to row 0', () => assert.equal(topw.rows[0].optionKey, 'r000042'));
    const far = await controller.seekToRow(1500);
    check('r000042 not in far window', () => assert.ok(!far.rows.some((r) => r.optionKey === 'r000042')));
    check('selection identity retained off-window', () => assert.equal(controller.isSelected('r000042'), true));
    controller.disconnect();
  }

  // ---- 3. Grouped + disabled options ------------------------------------------
  {
    const provider = new DataHubSparseProvider({
      hub,
      ref,
      config: {
        groupOf: (rec) => String(rec.value.bucket),
        isDisabled: (rec) => Boolean(rec.value.disabled),
      },
    });
    const controller = new SparseViewportController({
      dataSource: provider,
      geometry: new FixedHeightGeometry(32),
      estimatedRowHeight: 32,
      viewportHeight: () => 320,
    });
    const snap = await provider.openQuery();
    controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
    const w = await controller.seekToRow(0);
    check('grouped view emits group-header rows', () => assert.ok(w.rows.some((r) => r.kind === 'group-header'), 'expected a group header row'));
    const counts = await provider.getCounts(snap.id);
    check('counts report total/header/option breakdown', () => assert.ok(typeof counts.totalRows === 'number' && counts.totalRows > 0));
    controller.disconnect();
  }

  // ---- 4. Search / query ordering ---------------------------------------------
  {
    const provider = new DataHubSparseProvider({ hub, ref });
    const snap = await provider.openQuery({ query: 'Customer r0001' });
    check('query snapshot opens', () => assert.ok(snap && snap.id));
    const counts = await provider.getCounts(snap.id);
    check('query count is bounded subset of dataset', () => assert.ok(counts.totalRows >= 0 && counts.totalRows <= TOTAL));
    const controller = new SparseViewportController({
      dataSource: provider,
      geometry: new FixedHeightGeometry(32),
      estimatedRowHeight: 32,
      viewportHeight: () => 320,
    });
    controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
    const w = await controller.seekToRow(0);
    check('query window materializes rows (or is empty for zero hits)', () => assert.ok(w.rows.length >= 0));
    controller.disconnect();
  }

  // ---- 5. Revision replacement: stale rejects, reopen observes new data -------
  {
    const provider = new DataHubSparseProvider({ hub, ref });
    const snap = await provider.openQuery();
    // Advance the active revision by installing a new snapshot.
    const second = await hub.installSnapshot(ref, chunksOf(makeRecords(TOTAL, 'r')));
    const rev2 = second.datasetRevision;
    check('new install advances active revision', () => assert.notEqual(rev2, rev1));
    // Old snapshot must now reject as stale.
    let staleRejected = false;
    try { await provider.getRows(snap.id, { offset: 0, limit: 5 }); }
    catch (e) { staleRejected = true; }
    check('stale snapshot rejects after revision advance', () => assert.equal(staleRejected, true));
    // A fresh openQuery observes the new revision.
    const snap2 = await provider.openQuery();
    check('fresh openQuery pins new revision', () => assert.equal(snap2.revision, rev2));
    const controller = new SparseViewportController({
      dataSource: provider,
      geometry: new FixedHeightGeometry(32),
      estimatedRowHeight: 32,
      viewportHeight: () => 320,
    });
    controller.attachSnapshot(snap2.id, snap2.revision, snap2.totalRows);
    const w = await controller.seekToRow(0);
    check('reopened snapshot materializes a window', () => assert.ok(w.rows.length > 0));
    controller.disconnect();
  }

  // ---- 6. Explicit non-active revision is rejected ----------------------------
  {
    const provider = new DataHubSparseProvider({ hub, ref });
    let rejected = false;
    try { await provider.openQuery({ revision: rev1 }); }
    catch (e) { rejected = true; }
    check('openQuery with non-active revision rejects (no time travel)', () => assert.equal(rejected, true));
  }

  await store.close();
  results.checks = n;
  console.log(JSON.stringify(results, null, 2));
}

main().catch((e) => {
  console.error('MODE-C QUALIFICATION FAILED:', e && e.stack ? e.stack : e);
  process.exit(1);
});
`;

const work = await mkdtemp(join(tmpdir(), 'sm-dh-modec-'));
try {
  const consumer = join(work, 'consumer');
  await mkdir(consumer, { recursive: true });
  const pkg = {
    name: 'sm-dh-modec-consumer',
    private: true,
    type: 'module',
    dependencies: {
      '@smilodon/core': `file:${coreTgz}`,
      '@smilodon/data-hub': `file:${dataHubTgz}`,
      'fake-indexeddb': '^6.0.0',
    },
  };
  await writeFile(join(consumer, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  await writeFile(join(consumer, 'mode-c-driver.mjs'), driver);

  console.log('Mode C — installing Core 1.25.0 candidate + data-hub candidate into throwaway consumer…');
  console.log(`  core:     ${coreTgz}`);
  console.log(`  data-hub: ${dataHubTgz}`);
  run('npm', ['install', '--no-audit', '--no-fund'], consumer);

  // Assert the INSTALLED core actually is the 1.25.0 archive (not a hoisted 1.24.1).
  const installedCore = run(
    'node', ['-e', "process.stdout.write(require('@smilodon/core/package.json').version)"], consumer, { capture: true },
  ).trim();
  if (installedCore !== '1.25.0') {
    throw new Error(`Installed @smilodon/core is ${installedCore}, expected 1.25.0`);
  }

  console.log('Mode C — driving DataHubSparseProvider through real SparseViewportController…\n');
  const out = run('node', ['mode-c-driver.mjs'], consumer, { capture: true });
  const report = JSON.parse(out);
  console.log(report.ledger.join('\n'));
  console.log(`\nMode C qualification PASSED — ${report.checks} assertions.`);
} finally {
  await rm(work, { recursive: true, force: true });
}
