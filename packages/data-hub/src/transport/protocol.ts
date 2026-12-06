/**
 * Worker message protocol (P02-W05). Shared between the main-thread bridge and the module
 * worker. Plain structured-clone-able messages; no `eval`, no Blob code (CSP-safe, T3).
 */

export type WorkerRequestType =
  | 'ping'
  | 'resolveByKeys'
  | 'installSnapshot'
  | 'recover'
  | 'getActiveManifest'
  | 'scanQuery'
  | 'buildNavProjection';

export interface WorkerRequest {
  readonly id: number;
  readonly type: WorkerRequestType;
  readonly payload: unknown;
}

export interface WorkerSuccess {
  readonly id: number;
  readonly ok: true;
  readonly result: unknown;
}

export interface WorkerFailure {
  readonly id: number;
  readonly ok: false;
  readonly error: { readonly code: string; readonly message: string };
}

/** A chunk pushed from the main thread to the worker during a streamed install. */
export interface WorkerChunkMessage {
  readonly id: number;
  readonly ok: true;
  readonly result: { readonly done: false; readonly index: number };
}

export type WorkerResponse = WorkerSuccess | WorkerFailure | WorkerChunkMessage;
