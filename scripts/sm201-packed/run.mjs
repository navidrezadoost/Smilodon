/**
 * SM-201 Step 9 — packed-candidate qualification driver.
 *
 * Builds an isolated consumer project and installs either:
 *   --mode candidate  : `npm pack` of the workspace @smilodon/core + @smilodon/react
 *   --mode published  : the registry `@smilodon/core@<core>` + `@smilodon/react@<react>`
 *
 * Then runs `scripts/sm201-packed/sm201-packed-consumer.spec.tsx` under
 * vitest + jsdom in that isolated project. The tarballs/dist are never aliased
 * to the workspace, so the test exercises the actual published artifact surface.
 *
 * Output: prints `SM201_PACKED_RESULT {"mode":..,"passed":N,"failed":M}` and
 * exits non-zero if the run's expectation is not met:
 *   - candidate: all 8 must pass
 *   - published: at least one must fail (proves fail-before / the bug is real)
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import semver from 'semver';

const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, '..', '..');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const mode = arg('mode', 'candidate');
if (!['candidate', 'published'].includes(mode)) {
  throw new Error(`Unknown --mode ${mode}`);
}
const coreVersion = arg('core', '1.25.2');
const reactVersion = arg('react', '1.16.0');

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, stdio: 'inherit' });
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Explicit peer-dependency checks for the isolated consumer, replacing the
 * peer resolution that npm 10's arborist cannot complete on Node 20/22 here.
 *
 *   - the installed @smilodon/core version is the version the run targets
 *     (the workspace manifest in `candidate` mode, `coreVersion` otherwise);
 *   - every installed @smilodon/* adapter that declares a @smilodon/core peer
 *     range is satisfied by that installed core version;
 *   - the installed adapters' declared peers on react / react-dom (when
 *     present) are satisfied by the installed react / react-dom versions.
 */
async function assertInstalledCorePeers(fixture, mode) {
  const modulesRoot = join(fixture, 'node_modules');
  const readInstalled = async (name) => {
    try {
      return JSON.parse(await readFile(join(modulesRoot, ...name.split('/'), 'package.json'), 'utf8'));
    } catch {
      return null;
    }
  };
  const expectedCoreVersion = mode === 'candidate'
    ? JSON.parse(await readFile(join(repositoryRoot, 'packages', 'core', 'package.json'), 'utf8')).version
    : coreVersion;
  const installedCore = await readInstalled('@smilodon/core');
  if (!installedCore) throw new Error('Peer check: @smilodon/core is not installed in the isolated consumer');
  if (installedCore.version !== expectedCoreVersion) {
    throw new Error(`Peer check: installed @smilodon/core ${installedCore.version} != expected ${expectedCoreVersion}`);
  }
  const scopeRoot = join(modulesRoot, '@smilodon');
  const scopeEntries = await readdir(scopeRoot);
  const checked = [];
  for (const entry of scopeEntries) {
    if (entry === 'core') continue;
    const manifest = await readInstalled(`@smilodon/${entry}`);
    const range = manifest?.peerDependencies?.['@smilodon/core'];
    if (typeof range !== 'string' || range.length === 0) continue;
    if (!semver.validRange(range) || !semver.satisfies(installedCore.version, range)) {
      throw new Error(`Peer check: @smilodon/${entry} requires @smilodon/core ${range}, installed ${installedCore.version}`);
    }
    checked.push(`@smilodon/${entry}(${range})`);
  }
  const react = await readInstalled('react');
  const reactDom = await readInstalled('react-dom');
  for (const entry of scopeEntries) {
    if (entry === 'core') continue;
    const manifest = await readInstalled(`@smilodon/${entry}`);
    for (const [peer, installed] of [['react', react], ['react-dom', reactDom]]) {
      const range = manifest?.peerDependencies?.[peer];
      if (typeof range !== 'string' || range.length === 0 || !installed) continue;
      if (!semver.validRange(range) || !semver.satisfies(installed.version, range)) {
        throw new Error(`Peer check: @smilodon/${entry} requires ${peer} ${range}, installed ${installed.version}`);
      }
    }
  }
  console.log(`SM201_PEER_CHECK ${JSON.stringify({ mode, coreVersion: installedCore.version, adapters: checked })}`);
}

const fixtureRoot = await mkdtemp(join(tmpdir(), `smilodon-sm201-packed-${mode}-`));

try {
  await mkdir(join(fixtureRoot, 'tests'), { recursive: true });

  const dependencies = {
    react: '18.3.1',
    'react-dom': '18.3.1',
  };

  if (mode === 'candidate') {
    const tarballDirectory = join(fixtureRoot, 'tarballs');
    await mkdir(tarballDirectory, { recursive: true });
    const archives = {};
    for (const packageName of ['core', 'react']) {
      run('npm', ['pack', '--workspace', `@smilodon/${packageName}`, '--pack-destination', tarballDirectory], repositoryRoot);
      const manifest = JSON.parse(await readFile(join(repositoryRoot, 'packages', packageName, 'package.json'), 'utf8'));
      const archiveName = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
      dependencies[manifest.name] = `file:./tarballs/${archiveName}`;
      archives[manifest.name] = join(tarballDirectory, archiveName);
    }
    // Confirm the packed Core archive actually carries the R1 provenance.
    const coreExtract = join(fixtureRoot, 'core-extract');
    await mkdir(coreExtract, { recursive: true });
    run('tar', ['-xzf', archives['@smilodon/core'], '-C', coreExtract], repositoryRoot);
    const coreDist = await readFile(join(coreExtract, 'package', 'dist', 'index.js'), 'utf8');
    if (!coreDist.includes('external-value-sync')) {
      throw new Error('Packed candidate Core dist is missing the R1 provenance marker (external-value-sync)');
    }
  } else {
    dependencies['@smilodon/core'] = coreVersion;
    dependencies['@smilodon/react'] = reactVersion;
  }

  await writeJson(join(fixtureRoot, 'package.json'), {
    name: `smilodon-sm201-packed-${mode}`,
    private: true,
    type: 'module',
    dependencies,
    devDependencies: {
      '@testing-library/react': '^16.0.0',
      '@testing-library/dom': '^10.4.0',
      '@types/react': '18.3.24',
      '@types/react-dom': '18.3.7',
      jsdom: '^24.1.3',
      typescript: '5.9.3',
      vitest: '4.1.12',
    },
  });

  await writeFile(join(fixtureRoot, 'vitest.config.mjs'), `
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.spec.tsx'],
    setupFiles: [],
  },
  oxc: { jsx: { runtime: 'automatic' } },
});
`);
  await writeFile(join(fixtureRoot, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      jsx: 'react-jsx',
      strict: true,
      skipLibCheck: true,
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      noEmit: true,
    },
    include: ['tests/**/*.tsx'],
  }, null, 2)}\n`);

  await cp(join(here, 'sm201-packed-consumer.spec.tsx'), join(fixtureRoot, 'tests', 'sm201-packed-consumer.spec.tsx'));

  // `--legacy-peer-deps`: npm 10's arborist crashes placing the peer graph for
  // vitest 4.1.12 + @testing-library/react 16 (edgesOut on a reified node), and
  // npm 11 on Node 24 installs it without help. The peer contract is asserted
  // explicitly below so nothing is left unchecked by skipping peer resolution.
  run('npm', ['install', '--no-audit', '--no-fund', '--legacy-peer-deps'], fixtureRoot);
  await assertInstalledCorePeers(fixtureRoot, mode);

  let output = '';
  let exitCode = 0;
  try {
    output = execFileSync('npx', ['vitest', 'run', '--reporter=json', '--outputFile=report.json'], {
      cwd: fixtureRoot,
      encoding: 'utf8',
      stdio: ['inherit', 'pipe', 'inherit'],
    });
  } catch (error) {
    exitCode = error.status ?? 1;
    output = (error.stdout ?? '') + (error.stderr ?? '');
  }

  const reportText = await readFile(join(fixtureRoot, 'report.json'), 'utf8');
  const report = JSON.parse(reportText);
  const passed = report.numPassedTests ?? 0;
  const failed = report.numFailedTests ?? 0;
  const total = report.numTotalTests ?? 0;
  const failures = (report.testResults ?? [])
    .flatMap((file) => file.assertionResults ?? [])
    .filter((a) => a.status === 'failed')
    .map((a) => a.title);

  console.log(`SM201_PACKED_RESULT ${JSON.stringify({ mode, passed, failed, total, failures })}`);

  if (mode === 'candidate' && (failed > 0 || passed !== 8 || total !== 8)) {
    console.error(`Candidate packed run must pass 8/8; got ${passed}/${total} with ${failed} failed.`);
    process.exitCode = 1;
  }
  if (mode === 'published' && failed === 0) {
    console.error('Published baseline packed run unexpectedly passed every scenario; fail-before not demonstrated.');
    process.exitCode = 1;
  }
  void output;
  void exitCode;
} finally {
  await rm(fixtureRoot, { recursive: true, force: true });
}
