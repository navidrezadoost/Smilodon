/**
 * Vitest setup: install IndexedDB globals (fake-indexeddb) so tests exercise REAL transaction
 * semantics (commit/abort/oncomplete). Without `fake-indexeddb/auto`, `IDBKeyRange` and other
 * globals are undefined in the Node environment.
 */
import 'fake-indexeddb/auto';
