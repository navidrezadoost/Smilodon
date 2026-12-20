#!/usr/bin/env node
/**
 * CycloneDX 1.5 SBOM generator for the Smilodon workspace.
 *
 * Replaces the stale hand-written `sbom.json` (which described a single
 * `smilodon@1.0.0` component dated 2025-12-07). This generator reads the
 * actual workspace manifests and emits one CycloneDX component per published
 * package, with:
 *   - the product component itself (`@smilodon/<pkg>`),
 *   - its declared runtime `dependencies` (resolved from package-lock.json
 *     when available, otherwise the declared range),
 *   - its declared `peerDependencies` (marked as optional peer components),
 *   - the workspace-level dependency edges.
 *
 * Usage:
 *   node scripts/generate-sbom.mjs            # writes ./sbom.json
 *   node scripts/generate-sbom.mjs --out x.json
 *
 * Notes:
 *   - No network access; everything is derived from files in the repo.
 *   - The output is deterministic apart from the generation timestamp and
 *     serial number, which can be pinned with SBOM_TIMESTAMP / SBOM_SERIAL.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 && args[outIdx + 1]
  ? resolve(process.cwd(), args[outIdx + 1])
  : join(repoRoot, 'sbom.json');

const packageLockPath = join(repoRoot, 'package-lock.json');
const lockfile = existsSync(packageLockPath)
  ? JSON.parse(readFileSync(packageLockPath, 'utf8'))
  : null;

function resolveLockedVersion(name) {
  if (!lockfile?.packages) return null;
  const entry = lockfile.packages[`node_modules/${name}`];
  return entry?.version ?? null;
}

function purl(name, version) {
  // Scoped names use URL-encoded slash in a purl.
  const encoded = name.startsWith('@')
    ? `%40${name.slice(1).replace('/', '%2F')}`
    : name;
  return `pkg:npm/${encoded}@${version}`;
}

function readWorkspacePackages() {
  const packagesDir = join(repoRoot, 'packages');
  return readdirSync(packagesDir)
    .map((dir) => join(packagesDir, dir, 'package.json'))
    .filter((p) => existsSync(p))
    .map((p) => ({ manifestPath: p, manifest: JSON.parse(readFileSync(p, 'utf8')) }))
    .filter(({ manifest }) => manifest.name)
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

const workspace = readWorkspacePackages();
const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));

const components = [];
const seen = new Set();

function addComponent({ name, version, description, license, scope, kind }) {
  const key = `${name}@${version}`;
  if (seen.has(key)) return;
  seen.add(key);
  const component = {
    type: kind ?? 'library',
    'bom-ref': purl(name, version),
    name,
    version,
    purl: purl(name, version),
    scope,
    licenses: [{ license: { id: license ?? 'MIT' } }],
  };
  if (description) component.description = description;
  components.push(component);
}

for (const { manifest } of workspace) {
  const version = manifest.version ?? '0.0.0';
  addComponent({
    name: manifest.name,
    version,
    description: manifest.description,
    license: manifest.license,
    scope: 'required',
  });

  for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
    const locked = resolveLockedVersion(dep);
    // If the dependency is another workspace package, use its manifest version.
    const ws = workspace.find(({ manifest: m }) => m.name === dep);
    if (ws) {
      addComponent({
        name: dep,
        version: ws.manifest.version,
        description: ws.manifest.description,
        license: ws.manifest.license,
        scope: 'required',
      });
    } else {
      addComponent({
        name: dep,
        version: locked ?? (range.replace(/^[\^~>=<\s]+/, '') || range),
        scope: 'required',
      });
    }
  }

  for (const [dep, range] of Object.entries(manifest.peerDependencies ?? {})) {
    const ws = workspace.find(({ manifest: m }) => m.name === dep);
    if (ws) {
      addComponent({
        name: dep,
        version: ws.manifest.version,
        description: ws.manifest.description,
        license: ws.manifest.license,
        scope: 'optional',
      });
    } else {
      addComponent({
        name: dep,
        version: resolveLockedVersion(dep) ?? range,
        scope: 'optional',
      });
    }
  }
}

// Dependency graph edges for in-repo relationships.
const dependencies = workspace.map(({ manifest }) => {
  const ref = purl(manifest.name, manifest.version ?? '0.0.0');
  const deps = new Set();
  for (const dep of [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]) {
    const ws = workspace.find(({ manifest: m }) => m.name === dep);
    if (ws) deps.add(purl(dep, ws.manifest.version));
  }
  return { ref, dependsOn: [...deps].sort() };
});

const generatedAt = process.env.SBOM_TIMESTAMP ?? new Date().toISOString();
const serialSeed = process.env.SBOM_SERIAL ?? `${rootPkg.version}-${generatedAt}`;
const uuidLike = createHash('sha256').update(serialSeed).digest('hex');
const serialNumber = `urn:uuid:${uuidLike.slice(0, 8)}-${uuidLike.slice(8, 12)}-${uuidLike.slice(12, 16)}-${uuidLike.slice(16, 20)}-${uuidLike.slice(20, 32)}`;

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber,
  version: 1,
  metadata: {
    timestamp: generatedAt,
    tools: [
      {
        vendor: 'Smilodon',
        name: 'scripts/generate-sbom.mjs',
        version: '1.0.0',
        externalReferences: [
          {
            type: 'vcs',
            url: 'https://github.com/navidrezadoost/Smilodon',
          },
        ],
      },
    ],
    component: {
      type: 'application',
      'bom-ref': `smilodon-monorepo@${rootPkg.version}`,
      name: rootPkg.name ?? '@smilodon/monorepo',
      version: rootPkg.version ?? '0.0.0',
      description: rootPkg.description,
      licenses: [{ license: { id: rootPkg.license ?? 'MIT' } }],
      externalReferences: [
        { type: 'vcs', url: 'https://github.com/navidrezadoost/Smilodon' },
        { type: 'issue-tracker', url: 'https://github.com/navidrezadoost/Smilodon/issues' },
        { type: 'website', url: 'https://navidrezadoost.github.io/Smilodon/' },
      ],
    },
    supplier: {
      name: 'Smilodon',
      url: ['https://github.com/navidrezadoost/Smilodon'],
    },
    properties: [
      { name: 'smilodon:generator', value: 'scripts/generate-sbom.mjs' },
      { name: 'smilodon:source', value: 'workspace package manifests + package-lock.json' },
      { name: 'smilodon:scope', value: 'published workspace packages and declared runtime/peer dependencies' },
    ],
  },
  components,
  dependencies,
};

writeFileSync(outPath, `${JSON.stringify(sbom, null, 2)}\n`);
console.log(
  `Wrote CycloneDX SBOM to ${outPath}: ${components.length} components, ${dependencies.length} workspace dependency nodes`,
);
