#!/usr/bin/env node
// Validate that every published adapter declares a @smilodon/core peer range
// that is semantically satisfied by the current @smilodon/core version.
//
// This replaces the previous strict-string comparison
//   manifest.peerDependencies['@smilodon/core'] !== `^${core.version}`
// which incorrectly rejected any range that was semantically compatible but
// not textually identical (for example `^1.23.0` vs a core version of 1.23.3).
//
// The adapter (secondary) peer may legitimately track its own version line
// (react-native declares `^1.10.0`) rather than the core version line, so the
// check is expressed as a semver range satisfaction test rather than an
// equality test. See PEER-DEPENDENCY-COMPATIBILITY.md for the rationale.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

// Packages published through the GitHub Packages workflow. Keep in sync with
// the `workspaces` list in .github/workflows/publish-github-packages.yml.
export const PUBLISHED_WORKSPACES = [
  'core',
  'react',
  'react-native',
  'vue',
  'svelte',
  'solid',
  'vanilla',
];

/**
 * Validate a set of adapter manifests against a core version.
 *
 * @param {object} options
 * @param {string} options.coreVersion The current @smilodon/core version.
 * @param {Array<{name: string, version?: string, peerDependencies?: Record<string,string>, publishConfig?: {registry?: string}}>} options.manifests
 *   Adapter manifests (may include the core manifest; it is validated for name/version and skipped for the peer check).
 * @returns {{validated: number}} Throws on the first violation.
 */
export function validateCorePeers({ coreVersion, manifests }) {
  if (typeof coreVersion !== 'string' || !semver.valid(coreVersion)) {
    throw new Error(`Invalid @smilodon/core version: ${JSON.stringify(coreVersion)}`);
  }

  for (const manifest of manifests) {
    const workspace = String(manifest.name || '').replace(/^@smilodon\//, '');
    if (manifest.name !== `@smilodon/${workspace}` || workspace.length === 0) {
      throw new Error(`${workspace || manifest.name}: unexpected package name ${manifest.name}`);
    }
    if (!manifest.version) {
      throw new Error(`${manifest.name}: version declaration is missing`);
    }
    if (manifest.publishConfig?.registry !== 'https://registry.npmjs.org/') {
      throw new Error(`${manifest.name}: public npm registry declaration is missing`);
    }
  }

  const core = manifests.find(({ name }) => name === '@smilodon/core');
  if (!core) {
    throw new Error('Missing @smilodon/core manifest in validation set');
  }

  let validated = 0;
  for (const manifest of manifests) {
    if (manifest.name === '@smilodon/core') {
      continue;
    }

    const range = manifest.peerDependencies?.['@smilodon/core'];
    if (typeof range !== 'string' || range.length === 0) {
      throw new Error(`${manifest.name}: missing @smilodon/core peer dependency`);
    }
    if (!semver.validRange(range)) {
      throw new Error(`${manifest.name}: invalid @smilodon/core peer range ${JSON.stringify(range)}`);
    }
    if (!semver.satisfies(coreVersion, range)) {
      throw new Error(
        `${manifest.name}: @smilodon/core ${coreVersion} does not satisfy peer range ${range}`,
      );
    }
    validated += 1;
  }

  return { validated };
}

/**
 * Load the published workspace manifests from a repo root.
 *
 * @param {string} root Absolute path to the repository root.
 * @returns {Array<object>} Manifest objects.
 */
export function loadWorkspaceManifests(root) {
  return PUBLISHED_WORKSPACES.map((workspace) =>
    JSON.parse(readFileSync(path.join(root, 'packages', workspace, 'package.json'), 'utf8')),
  );
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(scriptDir, '..');
  const manifests = loadWorkspaceManifests(root);
  const core = manifests.find(({ name }) => name === '@smilodon/core');
  const { validated } = validateCorePeers({ coreVersion: core.version, manifests });

  console.log(
    `Validated ${manifests.length} package names, versions, and npmjs manifest destinations; ` +
      `${validated} adapter peer ranges satisfied @smilodon/core ${core.version}.`,
  );
  console.log(
    'This workflow explicitly overrides the manifest destination and publishes only to https://npm.pkg.github.com/.',
  );
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
