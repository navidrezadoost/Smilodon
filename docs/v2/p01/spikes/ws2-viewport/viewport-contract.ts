/**
 * P01 / WS2 — ADR-002 candidate interfaces (strictly compilable spike).
 * Types only + pure helpers. No production import, no I/O.
 */

export type Revision = number & { readonly __brand: 'Revision' };

export function asRevision(n: number): Revision {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Invalid revision: ${n}`);
  return n as Revision;
}

export type RowKind = 'option' | 'group-header';

export interface ViewportRow {
  readonly rowKey: string;
  readonly kind: RowKind;
  readonly optionIndex: number | null;
  readonly optionKey: string | null;
  readonly groupKey: string | null;
}

export interface ViewportSnapshot {
  readonly revision: Revision;
  readonly totalOptions: number;
  readonly totalRows: number;
}

export class StaleRevisionError extends Error {
  constructor(readonly requested: Revision, readonly current: Revision) {
    super(`Stale revision ${requested}; current is ${current}`);
    this.name = 'StaleRevisionError';
  }
}

export interface RowMeasurement {
  readonly rowKey: string;
  readonly heightPx: number;
}

export interface ViewportDataSource {
  snapshot(): ViewportSnapshot | null;
  getRowWindow(revision: Revision, offset: number, limit: number): Promise<readonly ViewportRow[]>;
  locateOption(revision: Revision, optionKey: string): Promise<number | null>;
  optionIndexToRowIndex(revision: Revision, optionIndex: number): Promise<number | null>;
  measureRows?(revision: Revision, rows: readonly RowMeasurement[]): void;
}
