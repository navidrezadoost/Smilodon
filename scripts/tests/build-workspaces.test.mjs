import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { orderForBuild, resolveWorkspaces } from '../build-workspaces.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('build order places @smilodon/core before every other workspace', () => {
  const workspaces = resolveWorkspaces(REPO_ROOT);
  const ordered = orderForBuild(workspaces);
  const names = ordered.map((w) => w.name);

  const coreIndex = names.indexOf('@smilodon/core');
  assert.notEqual(coreIndex, -1, '@smilodon/core must be present in the workspace set');
  assert.equal(coreIndex, 0, '@smilodon/core must be built first');

  // The core-package consumers (@smilodon/angular resolves @smilodon/core
  // through its published `types`/`exports`, so it must build AFTER core).
  const angularIndex = names.indexOf('@smilodon/angular');
  if (angularIndex !== -1) {
    assert.ok(angularIndex > coreIndex, '@smilodon/angular must build after @smilodon/core');
  }
});

test('leaf apps (playground) build after every adapter package', () => {
  const workspaces = resolveWorkspaces(REPO_ROOT);
  const names = orderForBuild(workspaces).map((w) => w.name);
  const playgroundIndex = names.indexOf('@smilodon/playground');
  if (playgroundIndex === -1) return;
  for (const adapter of [
    '@smilodon/angular',
    '@smilodon/react',
    '@smilodon/react-native',
    '@smilodon/vue',
    '@smilodon/svelte',
    '@smilodon/solid',
    '@smilodon/vanilla',
  ]) {
    const adapterIndex = names.indexOf(adapter);
    if (adapterIndex !== -1) {
      assert.ok(
        playgroundIndex > adapterIndex,
        `${adapter} must build before @smilodon/playground`,
      );
    }
  }
});

test('resolves all declared workspaces (packages/* and playground)', () => {
  const workspaces = resolveWorkspaces(REPO_ROOT);
  const names = workspaces.map((w) => w.name);
  for (const required of [
    '@smilodon/core',
    '@smilodon/angular',
    '@smilodon/react',
    '@smilodon/react-native',
    '@smilodon/vue',
    '@smilodon/svelte',
    '@smilodon/solid',
    '@smilodon/vanilla',
  ]) {
    assert.ok(names.includes(required), `missing workspace ${required}`);
  }
  assert.equal(new Set(names).size, names.length, 'no duplicate workspaces');
});

test('orderForBuild is deterministic and stable', () => {
  const workspaces = resolveWorkspaces(REPO_ROOT);
  const first = orderForBuild(workspaces).map((w) => w.name);
  const second = orderForBuild(workspaces).map((w) => w.name);
  assert.deepEqual(first, second);
});

test('orderForBuild throws when core is missing', () => {
  assert.throws(
    () => orderForBuild([{ name: '@smilodon/react' }]),
    /Expected exactly one @smilodon\/core/,
  );
});

test('orderForBuild throws when core is duplicated', () => {
  assert.throws(
    () => orderForBuild([{ name: '@smilodon/core' }, { name: '@smilodon/core' }]),
    /Expected exactly one @smilodon\/core/,
  );
});
