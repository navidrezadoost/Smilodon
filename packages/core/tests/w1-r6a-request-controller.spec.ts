import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { AcknowledgedRequestController } from '../src/components/enhanced/acknowledged-request-controller';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestItem = { id: string; value: string; label: string };

const items: TestItem[] = [
  { id: 'a', value: 'a', label: 'Apple' },
  { id: 'b', value: 'b', label: 'Banana' },
  { id: 'c', value: 'c', label: 'Cherry' },
];

function createSelect(seed = items): EnhancedSelect {
  const select = document.createElement('enhanced-select') as EnhancedSelect;
  select.updateConfig({
    searchable: true,
    selection: { mode: 'multi', closeOnSelect: false },
    loadMore: { enabled: true, itemsPerLoad: 2 },
    infiniteScroll: { enabled: false, pageSize: 2 },
  });
  select.setItems(seed.slice());
  return select;
}

function enableAcknowledged(
  select: EnhancedSelect,
  config: Record<string, unknown> = {
    dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 2 },
    infiniteScroll: { pageSize: 2 },
  },
  options: { hasMore?: boolean } = {},
): void {
  (select as any)._enableAcknowledgedDataLoadingForTest(config, options);
}

function markReady(select: EnhancedSelect): Promise<void> {
  return (select as any)._setAcknowledgedDataLoadingReadyForTest();
}

function complete(select: EnhancedSelect, request: any, completion: Record<string, unknown>): Promise<string> {
  return (select as any)._completeDataRequestForTest({
    requestId: request.requestId,
    queryGeneration: request.queryGeneration,
    ...completion,
  });
}

function controllerOf(select: EnhancedSelect): AcknowledgedRequestController {
  return (select as any)._acknowledged as AcknowledgedRequestController;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('W1-R6A acknowledged request controller ownership', () => {
  it('is the single owner of the coordinator handle (no component-side field)', () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);

    const controller = controllerOf(select);
    expect(controller).toBeInstanceOf(AcknowledgedRequestController);

    // The compatibility accessor returns the controller-owned coordinator.
    expect((select as any)._dataRequestCoordinator).toBe(controller.dataRequestCoordinator);
    expect(controller.dataRequestCoordinator).not.toBeNull();

    // No leftover private coordinator field on the element itself.
    expect(Object.prototype.hasOwnProperty.call(select, '_dataRequestCoordinator')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(select, '_acknowledgedProjectionPending')).toBe(false);
  });

  it('keeps the coordinator as the authority for identity/generation/pagination', async () => {
    const select = createSelect();
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);
    await markReady(select);

    const request = searches[0].request;
    const coordinator = controllerOf(select).dataRequestCoordinator!;
    const snapshot = coordinator.getSnapshot();
    expect(snapshot.activeRequest?.requestId).toBe(request.requestId);
    expect(snapshot.queryGeneration).toBe(request.queryGeneration);

    await complete(select, request, {
      status: 'succeeded',
      items: [items[0], items[1]],
      hasMore: true,
    });

    const after = coordinator.getSnapshot();
    expect(after.activeRequest).toBeNull();
    expect(after.items).toEqual([items[0], items[1]]);
    expect(after.nextEligiblePosition).toEqual({ mode: 'page', page: 2 });
  });

  it('preserves readiness + projection-pending compatibility accessors through the controller', async () => {
    const select = createSelect();
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);

    expect((select as any)._acknowledgedReady).toBe(false);
    await markReady(select);
    expect((select as any)._acknowledgedReady).toBe(true);
    expect(controllerOf(select).acknowledgedReady).toBe(true);

    const request = searches[0].request;
    const completion = complete(select, request, {
      status: 'succeeded',
      items: [items[0]],
      hasMore: true,
    });
    // Projection lifecycle flags are owned by the controller and surfaced via accessors.
    expect((select as any)._acknowledgedProjectionPending).toBe(controllerOf(select).acknowledgedProjectionPending);
    await completion;
    expect((select as any)._acknowledgedProjectionPending).toBe(false);
  });

  it('preserves latest-wins pending-search-query coalescing across the boundary', async () => {
    const select = createSelect();
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);
    await markReady(select);

    const request = searches[0].request;
    const completion = complete(select, request, {
      status: 'succeeded',
      items: [items[0], items[1]],
      hasMore: true,
    });

    // While the accepted snapshot is projecting, a new query becomes a
    // latest-wins intent owned by the controller (surfaced via the accessor).
    const input = select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
    input.value = 'Cherry';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect((select as any)._acknowledgedPendingSearchQuery).toBe('Cherry');
    expect(controllerOf(select).acknowledgedPendingSearchQuery).toBe('Cherry');

    await completion;

    // After settlement the coalesced intent dispatches exactly one new search
    // generation for the latest query through the same coordinator.
    await vi.waitFor(() => {
      expect(searches.length).toBeGreaterThanOrEqual(2);
    });
    const latest = searches[searches.length - 1].request;
    expect(latest.kind).toBe('search');
    expect(latest.query).toBe('Cherry');
    expect(controllerOf(select).dataRequestCoordinator!.getSnapshot().query).toBe('Cherry');
  });

  it('tears the coordinator down deterministically on disconnect through the controller', async () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);
    await markReady(select);
    const controller = controllerOf(select);
    expect(controller.dataRequestCoordinator).not.toBeNull();

    select.remove();

    expect(controller.acknowledgedReady).toBe(false);
    expect((select as any)._acknowledgedReady).toBe(false);
  });

  it('rejects double-enable through the controller seam', () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);
    expect(() => enableAcknowledged(select)).toThrow(/already enabled/);
  });
});
