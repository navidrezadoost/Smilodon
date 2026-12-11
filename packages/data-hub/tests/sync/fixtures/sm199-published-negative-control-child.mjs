// SM-199-IDLE-GC-01-R2 §5 — published-package negative control (ISOLATED child process).
//
// This replaces the earlier HANDWRITTEN buggy model (which omitted the published `started` guard and
// conflated native callback delivery with reclamation, yielding a misleading ~242k figure).
//
// Instead of modelling the defect by hand, this child drives the REAL published
// `@smilodon/data-hub@1.0.0` archive through the verified, bounded negative-control harness
// (`qualification/sm199-published-negative-control/run-published-negative-control.mjs`), which:
//
//   - downloads the exact published archive with `npm pack` and verifies its integrity + identity
//     BEFORE running anything (so this is genuinely the shipped artifact, not a stand-in);
//   - installs faithful instrumentation returning real handles and delegating every clear;
//   - reports SEPARATELY: native timers created, max live handles, live after stop/dispose, native
//     callback entries after shutdown, new pass initiations, and actual reclamation invocations;
//   - guarantees cleanup in a `finally` block, and runs inside a child process the parent kills on a
//     bounded timeout, so a leaked repeating interval cannot pollute the vitest worker.
//
// The child just forwards the harness's JSON line so the parent vitest worker can assert the
// truthful, separated metrics (leaked timers, but ZERO new passes / reclamations after stop).
//
// Usage: node sm199-published-negative-control-child.mjs [--archive path/to/data-hub-1.0.0.tgz]
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const harness = resolve(here, '../../../qualification/sm199-published-negative-control/run-published-negative-control.mjs');

// Forward an optional pre-downloaded archive; otherwise the harness fetches + verifies itself.
const passthrough = process.argv.slice(2);

const res = spawnSync(process.execPath, [harness, ...passthrough], {
  encoding: 'utf8',
  timeout: 120_000, // bounded: downloading/packing one small tarball + bounded observation windows
});

if (res.error) {
  process.stderr.write('child spawn error: ' + res.error.message + '\n');
  process.exit(2);
}
if (res.status !== 0) {
  process.stderr.write('harness failed (exit ' + res.status + '):\n' + res.stderr + '\n');
  process.exit(res.status ?? 2);
}
// Emit the harness's JSON line verbatim for the parent to parse.
process.stdout.write(res.stdout);
process.exit(0);
