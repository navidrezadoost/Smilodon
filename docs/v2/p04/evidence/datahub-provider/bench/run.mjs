// P04-S2 benchmarks runner: bundles bench/bench.ts (source imports, fake-indexeddb) to CJS and
// runs it under Node. Writes JSON + a human table to bench-result.txt.
//
//   node docs/v2/p04/evidence/datahub-provider/bench/run.mjs
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP = join(REPO, `.bench-entry-${process.pid}.ts`);
const OUT = join(REPO, `.bench-bundle-${process.pid}.cjs`);

await writeFile(TMP, await readFile(join(HERE, 'bench.ts')));
try {
  const b = spawnSync(
    ESBUILD,
    [TMP, '--bundle', '--format=cjs', '--platform=node',
     '--tsconfig=' + join(REPO, 'packages/data-hub/tsconfig.build.json'),
     `--outfile=${OUT}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (b.status !== 0) throw new Error('esbuild failed:\n' + (b.stderr || b.stdout));

  const r = spawnSync(process.execPath, [OUT], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
  if (r.status !== 0) throw new Error('bench run failed:\n' + (r.stderr || r.stdout));
  const out = r.stdout;
  const start = out.indexOf('BENCH_JSON_START');
  const end = out.indexOf('BENCH_JSON_END');
  if (start < 0 || end < 0) throw new Error('no bench JSON in output:\n' + out);
  const json = out.slice(start + 'BENCH_JSON_START'.length, end).trim();
  const parsed = JSON.parse(json);

  const header = 'size | installMs | coldBuildMs | warmLoadMs | deepSeekMs | hydrateMs | streamOrders | resolveBatches | navReads | navWrites | projBytes | keyBytes | repeatSnapMs';
  const lines = [header, '-----|-----------|-------------|------------|------------|-----------|--------------|----------------|----------|-----------|-----------|----------|-------------'];
  for (const m of parsed.metrics) {
    lines.push([
      m.size, m.installMs, m.coldBuildMs, m.warmLoadMs, m.deepSeekMs, m.hydrateMs,
      m.streamOrderedPages, m.resolveByKeysBatches, m.navReads, m.navWrites,
      m.retainedProjectionBytes, m.retainedKeyBytes, m.repeatSnapshotCreateDisposeMs,
    ].join(' | '));
  }
  const text = [
    `P04-S2 provider benchmarks — Node ${parsed.node} — ${parsed.ts}`,
    'Environment: Node fake-indexeddb (deterministic in-memory IDB); single process; measured wall-clock.',
    '',
    ...lines,
    '',
    'Raw JSON:',
    JSON.stringify(parsed, null, 2),
  ].join('\n');
  await writeFile(join(HERE, 'bench-result.txt'), text + '\n');
  console.log(lines.join('\n'));
} finally {
  await unlink(TMP).catch(() => {});
  await unlink(OUT).catch(() => {});
}
