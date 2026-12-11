// SM-199 buggy-baseline reproduction — runs in an ISOLATED child process.
//
// Reproduces the DEFECT as shipped in @smilodon/data-hub@1.0.0: the default timer is a REPEATING
// `setInterval`, and the scheduler re-arms inside its own callback. Every tick therefore schedules a
// new interval while the previous one keeps its own period — the scheduler's single `timer` slot holds
// only the most recently created handle, so `stop()` (clearInterval of one handle) leaves the ORIGINAL
// interval alive. It keeps firing, and each fire re-enters the tick → passes keep running after stop.
//
// The child is intentionally self-contained (no imports of the package) so it can never be masked by
// later source changes. It reports GC PASS COUNTS before/after stop and exits 0 on its own; the parent
// asserts the leaked passes. A bounded timeout in the parent kills it if anything hangs.
//
// To avoid the negative control leaking real intervals beyond this process, the child clears every
// handle it created before exiting (recorded by an observational wrapper that still DELEGATES) — but
// it reports the counts from the DEFECTIVE interval(s) first.

const realSetInterval = globalThis.setInterval.bind(globalThis);
const realClearInterval = globalThis.clearInterval.bind(globalThis);

const createdIntervals = [];

// Faithful observational wrapper: return the REAL handle, delegate cancellation to native, and record
// every interval created so we can clean up before exit. Native semantics (incl. unref) are preserved.
globalThis.setInterval = (fn, ms, ...args) => {
  const h = realSetInterval(fn, ms, ...args);
  createdIntervals.push(h);
  return h;
};
globalThis.clearInterval = (h) => realClearInterval(h);

let passes = 0;
const tick = () => {
  passes += 1; // one automatic GC pass per tick
};

// The defective scheduler shape: repeating interval + re-arm INSIDE the callback.
let timer = null;
const arm = () => {
  timer = globalThis.setInterval(() => {
    tick();
    arm(); // re-arm inside the callback → orphan the previous interval (the bug)
  }, 2);
};
arm();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await sleep(30); // let several ticks accumulate (each orphaning an interval)
const passesAtStop = passes;
const executedAtStop = passes; // pass-execution count observed before stop

// BUGGY stop(): clears only the CURRENT slot's handle; older orphaned intervals keep firing.
if (timer !== null) {
  realClearInterval(timer);
  timer = null;
}

await sleep(40); // observe what runs after "stop"
const passesAfterStop = passes;
const executedAfterStop = passesAfterStop - executedAtStop;

// Clean up every interval ever created so this isolated process exits promptly and leaks nothing
// outside itself (the leaked ones are exactly what the parent measured above).
for (const h of createdIntervals) realClearInterval(h);

process.stdout.write(
  JSON.stringify({ passesAtStop, passesAfterStop, executedAfterStop }) + '\n',
);
process.exit(0);
