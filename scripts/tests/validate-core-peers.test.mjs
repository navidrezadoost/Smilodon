import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  loadWorkspaceManifests,
  validateCorePeers,
} from '../validate-core-peers.mjs';

const NPM = 'https://registry.npmjs.org/';

function core(version) {
  return { name: '@smilodon/core', version, publishConfig: { registry: NPM } };
}

function adapter(name, peer, extra = {}) {
  return {
    name: `@smilodon/${name}`,
    version: extra.version ?? '1.0.0',
    peerDependencies: peer === undefined ? undefined : { '@smilodon/core': peer },
    publishConfig: { registry: NPM },
  };
}

test('accepts a core caret range that is semantically satisfied (^1.23.0 @ 1.23.3)', () => {
  const manifests = [core('1.23.3'), adapter('react', '^1.23.0')];
  assert.deepEqual(validateCorePeers({ coreVersion: '1.23.3', manifests }), { validated: 1 });
});

test('accepts a future same-minor core version against ^1.23.0 (1.23.4)', () => {
  const manifests = [core('1.23.4'), adapter('vue', '^1.23.0')];
  assert.deepEqual(validateCorePeers({ coreVersion: '1.23.4', manifests }), { validated: 1 });
});

test('accepts an adapter tracking its own version line (react-native ^1.10.0 @ 1.23.4)', () => {
  const manifests = [core('1.23.4'), adapter('react-native', '^1.10.0')];
  assert.deepEqual(validateCorePeers({ coreVersion: '1.23.4', manifests }), { validated: 1 });
});

test('accepts multiple legitimate adapter ranges at once', () => {
  const manifests = [
    core('1.23.3'),
    adapter('react', '^1.23.0'),
    adapter('react-native', '^1.10.0'),
    adapter('vue', '^1.23.0'),
    adapter('svelte', '^1.23.0'),
    adapter('solid', '^1.23.0'),
    adapter('vanilla', '^1.23.0'),
  ];
  assert.deepEqual(validateCorePeers({ coreVersion: '1.23.3', manifests }), { validated: 6 });
});

test('rejects a core version outside the declared range (^1.24.0 @ 1.23.4)', () => {
  const manifests = [core('1.23.4'), adapter('react', '^1.24.0')];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /@smilodon\/react: @smilodon\/core 1\.23\.4 does not satisfy peer range \^1\.24\.0/,
  );
});

test('rejects a major-incompatible range (^2.0.0 @ 1.23.4)', () => {
  const manifests = [core('1.23.4'), adapter('solid', '^2.0.0')];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /does not satisfy peer range \^2\.0\.0/,
  );
});

test('rejects a missing @smilodon/core peer declaration', () => {
  const manifests = [core('1.23.4'), adapter('svelte', undefined)];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /@smilodon\/svelte: missing @smilodon\/core peer dependency/,
  );
});

test('rejects an invalid @smilodon/core peer range', () => {
  const manifests = [core('1.23.4'), adapter('vanilla', 'not-a-range')];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /@smilodon\/vanilla: invalid @smilodon\/core peer range "not-a-range"/,
  );
});

test('rejects an invalid core version', () => {
  const manifests = [core('garbage'), adapter('react', '^1.23.0')];
  assert.throws(
    () => validateCorePeers({ coreVersion: 'garbage', manifests }),
    /Invalid @smilodon\/core version: "garbage"/,
  );
});

test('rejects an unexpected package name', () => {
  const manifests = [core('1.23.4'), { ...adapter('react', '^1.23.0'), name: '@other/react' }];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /unexpected package name @other\/react/,
  );
});

test('rejects a manifest whose registry is not public npm', () => {
  const manifests = [
    core('1.23.4'),
    { ...adapter('react', '^1.23.0'), publishConfig: { registry: 'https://npm.pkg.github.com/' } },
  ];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4', manifests }),
    /@smilodon\/react: public npm registry declaration is missing/,
  );
});

test('accepts a same-patch prerelease core version inside a caret range (1.23.0-rc.2 @ ^1.23.0-rc.0)', () => {
  // Unlike the previous strict string check, a prerelease within the same
  // patch line is satisfied and must not be rejected on identity mismatch.
  // (semver: prereleases match only the same MAJOR.MINOR.PATCH, so 1.23.4-rc.1
  // is NOT in ^1.23.0-rc.0 — see the corresponding rejection test below.)
  const manifests = [core('1.23.0-rc.2'), adapter('react', '^1.23.0-rc.0')];
  assert.deepEqual(
    validateCorePeers({ coreVersion: '1.23.0-rc.2', manifests }),
    { validated: 1 },
  );
});

test('rejects a prerelease core version on a different patch/minor line (1.23.4-rc.1 @ ^1.23.0-rc.0)', () => {
  // Mirrors npm/semver semantics: a prerelease only satisfies a range for the
  // same MAJOR.MINOR.PATCH tuple, so this must still be rejected.
  const manifests = [core('1.23.4-rc.1'), adapter('vue', '^1.23.0-rc.0')];
  assert.throws(
    () => validateCorePeers({ coreVersion: '1.23.4-rc.1', manifests }),
    /@smilodon\/vue: @smilodon\/core 1\.23\.4-rc\.1 does not satisfy peer range \^1\.23\.0-rc\.0/,
  );
});

test('real published workspace manifests validate against the current core version', () => {
  const root = path.resolve(process.cwd());
  const manifests = loadWorkspaceManifests(root);
  const coreManifest = manifests.find(({ name }) => name === '@smilodon/core');
  assert.ok(coreManifest, 'core manifest present');
  // Uses the live versions in the repo at the time this test runs.
  assert.deepEqual(
    validateCorePeers({ coreVersion: coreManifest.version, manifests }),
    { validated: manifests.length - 1 },
  );
});
