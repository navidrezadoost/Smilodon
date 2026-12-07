/**
 * Data Hub module worker entry (P02-W05).
 *
 * CSP-safe: this is a real ES module worker (loaded by URL, not Blob, no eval / new Function).
 * It owns IndexedDB access and (where allowed) network fetch so the main thread never handles
 * full datasets. Communication is over {@link WorkerRequest}/{@link WorkerResponse}.
 *
 * Security: the worker never receives credentials. When it performs fetches it uses a host
 * transport bridge forwarded by the main thread; when the host forbids worker fetch, the host
 * drives a main-thread-stream instead and the worker only persists chunks.
 *
 * NOTE: This file references worker globals (`self`). It is built into its own bundle and is
 * only ever instantiated as a Worker; it is not imported by the main bundle.
 */

import { IdbStore } from '../storage/idb-store';
import { SnapshotInstaller } from '../storage/installer';
import { CURRENT_SCHEMA_VERSION } from '../storage/schema';
import type { DatasetRef, SnapshotChunk } from '../types';
import { DataHubError } from '../errors';
import type { WorkerRequest, WorkerResponse } from '../transport/protocol';
import { runScanQuery, type WorkerScanRequest } from '../search/worker-scan';
import { runBuildNavProjectionRequest, type SerializableNavBuildRequest } from '../sparse/offthread-build';

interface WorkerInit {
  databaseName: string;
  schemaVersion: number;
}

let store: IdbStore | null = null;
let installer: SnapshotInstaller | null = null;

function ensureStore(init: WorkerInit): { store: IdbStore; installer: SnapshotInstaller } {
  if (!store) {
    store = new IdbStore({ databaseName: init.databaseName, schemaVersion: init.schemaVersion });
  }
  if (!installer) {
    installer = new SnapshotInstaller(store, { schemaVersion: init.schemaVersion });
  }
  return { store, installer };
}

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage: (msg: WorkerResponse) => void;
  close: () => void;
};

function reply(msg: WorkerResponse): void {
  scope.postMessage(msg);
}

scope.onmessage = (ev: MessageEvent) => {
  const req = ev.data as WorkerRequest & { init?: WorkerInit };
  void handle(req).catch((e) => {
    const err =
      e instanceof DataHubError
        ? { code: e.code, message: e.message }
        : { code: 'WORKER_FAILED', message: e instanceof Error ? e.message : String(e) };
    reply({ id: req.id, ok: false, error: err });
  });
};

async function handle(req: WorkerRequest & { init?: WorkerInit }): Promise<void> {
  const init = req.init ?? { databaseName: 'smilodon-data-hub', schemaVersion: CURRENT_SCHEMA_VERSION };
  const { store: s, installer: inst } = ensureStore(init);

  switch (req.type) {
    case 'ping':
      reply({ id: req.id, ok: true, result: 'pong' });
      return;
    case 'getActiveManifest': {
      const ref = req.payload as DatasetRef;
      const active = await s.getActiveManifest(ref);
      reply({ id: req.id, ok: true, result: active });
      return;
    }
    case 'resolveByKeys': {
      const p = req.payload as { ref: DatasetRef; revision: number; keys: string[] };
      const map = await s.resolveByKeys(p.ref, p.revision, p.keys);
      // Map is structured-clone-safe; send as array of pairs for portability.
      reply({ id: req.id, ok: true, result: Array.from(map.entries()) });
      return;
    }
    case 'recover': {
      const ref = req.payload as DatasetRef;
      const n = await inst.recover(ref);
      reply({ id: req.id, ok: true, result: n });
      return;
    }
    case 'installSnapshot': {
      // payload: { ref, chunks: SnapshotChunk[] } — chunks are transferred in batches by the bridge.
      const p = req.payload as { ref: DatasetRef; chunks: SnapshotChunk[] };
      const result = await inst.install(p.ref, p.chunks);
      reply({ id: req.id, ok: true, result });
      return;
    }
    case 'scanQuery': {
      // P03 search runtime: the SAME pure scan used inline, executed off the main thread. The
      // payload is a self-contained `{ id, kind:'query', payload }`-shaped request carrying the
      // already-materialized normalized records + query params (structured-clone-safe).
      const scanReq = req.payload as WorkerScanRequest;
      const result = runScanQuery(scanReq.payload);
      reply({ id: req.id, ok: true, result });
      return;
    }
    case 'buildNavProjection': {
      // P04-S3 W00: the O(N) navigation projection build, off the main thread. The payload carries
      // the materialized source records + a serializable predicate config; the SAME phase machine
      // as the inline build runs here, so output is identical (structured-clone-safe both ways).
      const buildReq = req.payload as SerializableNavBuildRequest;
      const projection = runBuildNavProjectionRequest(buildReq);
      reply({ id: req.id, ok: true, result: projection });
      return;
    }
    default:
      reply({
        id: req.id,
        ok: false,
        error: { code: 'WORKER_FAILED', message: `unknown request type ${String(req.type)}` },
      });
  }
}
