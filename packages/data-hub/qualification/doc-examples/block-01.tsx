import { useEffect, useMemo, useState } from 'react';
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './block-01';

export function CustomersSelect({ revision }: { revision: DatasetRevision }) {
  const dh = useMemo(() => createDataHub('tenant-42', 'customers'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => dh.dispose(), [dh]);                  // cleanup on unmount

  const { items, onSearch, onLoadMore, loading, error: loadError } = useDataHubSelect({
    hub: dh.hub, ref: dh.ref, revision,                         // dataset + revision access + refresh
    onError: (e) => setError((e as Error).message),             // error handling
  });

  useEffect(() => { if (loadError) setError((loadError as Error).message); }, [loadError]);

  return (
    <>
      <Select
        items={items}                                           // Select binding
        searchable
        loading={loading}                                       // loading state
        error={error ? true : undefined}
        value={selected ?? undefined}
        onChange={(v) => setSelected(String(v))}                 // selection handling
        onSearch={onSearch}
        onLoadMore={onLoadMore}
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
}
