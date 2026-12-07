/**
 * B5 — Storage and schema production lifecycle.
 *
 * Reconciles DEFAULT_CONFIG.schemaVersion with CURRENT_SCHEMA_VERSION and proves the additive
 * v1 -> v2 upgrade creates the `nav` store without touching existing data. These are the
 * regressions that guard against the previous inconsistency (default 1 vs current 2) which left a
 * fresh/older DB without the `nav` object store that the sparse viewport depends on.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../src/storage/idb-store';
import { SnapshotInstaller } from '../src/storage/installer';
import { resolveConfig, DEFAULT_CONFIG } from '../src/config';
import { CURRENT_SCHEMA_VERSION } from '../src/storage/schema';
import { freshFactory, uniqueDbName, toChunks, makeRecords, REF } from './helpers';

describe('B5 — schema version reconciliation', () => {
  it('DEFAULT_CONFIG.schemaVersion equals CURRENT_SCHEMA_VERSION', () => {
    expect(DEFAULT_CONFIG.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('resolveConfig({}) carries the current schema version (no contradictory default)', () => {
    const cfg = resolveConfig({});
    expect(cfg.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('a fresh DB opened at the default version has the nav store (fresh install)', async () => {
    const factory = freshFactory();
    const name = uniqueDbName();
    const store = new IdbStore({
      databaseName: name,
      schemaVersion: resolveConfig({}).schemaVersion,
      factory,
    });
    const db = await store.open();
    expect(db.version).toBe(CURRENT_SCHEMA_VERSION);
    expect(db.objectStoreNames.contains('nav')).toBe(true);
    await store.close();
  });

  it('opening an existing v1 DB at v2 additively creates nav and preserves data', async () => {
    const factory = freshFactory();
    const name = uniqueDbName();

    // 1. Create the DB at schema version 1 and publish a revision.
    const v1 = new IdbStore({ databaseName: name, schemaVersion: 1, factory });
    const installerV1 = new SnapshotInstaller(v1, { schemaVersion: 1 });
    const installed = await installerV1.install(REF, toChunks(makeRecords(120), 40));
    await v1.close();

    // 2. Reopen the SAME database at the current (v2) version: additive upgrade (nav created if
    //    missing). Existing manifest/records must be intact.
    const v2 = new IdbStore({ databaseName: name, schemaVersion: CURRENT_SCHEMA_VERSION, factory });
    const db = await v2.open();
    expect(db.version).toBe(CURRENT_SCHEMA_VERSION);
    expect(db.objectStoreNames.contains('nav')).toBe(true);

    expect(await v2.countRecords(REF, installed.datasetRevision)).toBe(120);
    const active = await v2.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(installed.datasetRevision);
    await v2.close();
  });

  it('the default schema version always creates nav (the defect the fix prevents)', async () => {
    expect(DEFAULT_CONFIG.schemaVersion).toBeGreaterThanOrEqual(2);
    const factory = freshFactory();
    const name = uniqueDbName();
    const v1 = new IdbStore({ databaseName: name, schemaVersion: 1, factory });
    await v1.open();
    await v1.close();
    const v2 = new IdbStore({ databaseName: name, schemaVersion: CURRENT_SCHEMA_VERSION, factory });
    const db = await v2.open();
    expect(db.objectStoreNames.contains('nav')).toBe(true);
    await v2.close();
  });
});

describe('B5 — downgrade guard remains intact', () => {
  it('downgrade protection still rejects a newer on-disk version', async () => {
    const factory = freshFactory();
    const name = uniqueDbName();
    const high = new IdbStore({
      databaseName: name,
      schemaVersion: CURRENT_SCHEMA_VERSION + 3,
      factory,
    });
    await high.open();
    await high.close();
    const low = new IdbStore({
      databaseName: name,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      factory,
      blockedTimeoutMs: 300,
    });
    await expect(low.open()).rejects.toBeTruthy();
    await low.close();
  });
});
