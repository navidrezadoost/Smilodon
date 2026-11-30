import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { AcknowledgedSnapshotProjector } from '../src/components/enhanced/acknowledged-snapshot-projector';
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

function enableAcknowledged(select: EnhancedSelect, options: { hasMore?: boolean } = {}): void {
  (select as any)._enableAcknowledgedDataLoadingForTest(
    {
      dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 2 },
      infiniteScroll: { pageSize: 2 },
    },
    options,
  );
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

function projectorOf(select: EnhancedSelect): AcknowledgedSnapshotProjector {
  return (controllerOf(select) as any).projector as AcknowledgedSnapshotProjector;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('W1-R6B acknowledged snapshot projector ownership', () => {
  it('is the single owner of the projection lifecycle (controller holds no projection fields)', () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);

    const controller = controllerOf(select);
    const projector = projectorOf(select);
    expect(projector).toBeInstanceOf(AcknowledgedSnapshotProjector);

    // Controller no longer owns the projection-internal fields directly.
    for (const field of [
      'projectionRunning',
      'projectionTask',
      'projectionAttempt',
      'projectionRequest',
      'projectionDiagnostic',
      'projectionScrollTop',
      'projectionFailureStageForTest',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(controller, field)).toBe(false);
    }

    // Pending/attempt identity is surfaced through the projector.
    expect(controller.acknowledgedProjectionPending).toBe(projector.projectionPending);
    expect((select as any)._acknowledgedProjectionPending).toBe(projector.projectionPending);
  });

  it('owns projection attempt identity (attempt increments through the projector)', async () => {
    const select = createSelect();
    const projections: any[] = [];
    select.addEventListener('dataProjection', (event) => projections.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    await markReady(select);
    const request = searches[0].request;

    await complete(select, request, { status: 'succeeded', items: [items[0]], hasMore: true });
    expect(projections[projections.length - 1]).toMatchObject({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      attempt: 1,
      status: 'complete',
    });
  });

  it('owns failure + retry through the projector (before-publish failure stays pending, retry completes)', async () => {
    const select = createSelect();
    const projections: any[] = [];
    select.addEventListener('dataProjection', (event) => projections.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    await markReady(select);
    const request = searches[0].request;

    (select as any)._failNextAcknowledgedProjectionForTest('before-publish');
    await complete(select, request, { status: 'succeeded', items: [items[0]], hasMore: true });

    expect(projections[0].status).toBe('failed');
    // The failed projection remains pending (recovery is required).
    expect(controllerOf(select).acknowledgedProjectionPending).toBe(true);

    await (select as any)._retryAcknowledgedProjectionForTest();
    const recovered = projections.find((p) => p.status === 'complete');
    expect(recovered).toMatchObject({ requestId: request.requestId, status: 'complete' });
    expect(controllerOf(select).acknowledgedProjectionPending).toBe(false);
  });

  it('invalidates a superseded render cycle (projection stays pending, no publication)', async () => {
    const select = createSelect();
    const projections: any[] = [];
    select.addEventListener('dataProjection', (event) => projections.push((event as CustomEvent).detail));
    document.body.appendChild(select);
    enableAcknowledged(select);
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    await markReady(select);
    const request = searches[0].request;

    // Force the render-cycle wait to report supersession on the next projection.
    const projector = projectorOf(select);
    const originalWait = (projector as any).deps.waitForRenderCycle;
    (projector as any).deps.waitForRenderCycle = () => Promise.resolve(false);
    try {
      await complete(select, request, { status: 'succeeded', items: [items[0]], hasMore: true });
    } finally {
      (projector as any).deps.waitForRenderCycle = originalWait;
    }

    // A superseded render is treated as a failure: projection remains pending.
    expect(controllerOf(select).acknowledgedProjectionPending).toBe(true);
    expect(projections.some((p) => p.status === 'complete')).toBe(false);
  });

  it('preserves the coordinator as the request authority during projection', async () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);
    const searches: any[] = [];
    select.addEventListener('search', (event) => searches.push((event as CustomEvent).detail));
    await markReady(select);
    const request = searches[0].request;
    const coordinator = controllerOf(select).dataRequestCoordinator!;
    expect(coordinator.getSnapshot().activeRequest?.requestId).toBe(request.requestId);

    await complete(select, request, { status: 'succeeded', items: [items[0], items[1]], hasMore: true });
    const after = coordinator.getSnapshot();
    expect(after.activeRequest).toBeNull();
    expect(after.items).toEqual([items[0], items[1]]);
    expect(after.nextEligiblePosition).toEqual({ mode: 'page', page: 2 });
  });

  it('has no second request or selection state machine (projector exposes none)', () => {
    const select = createSelect();
    document.body.appendChild(select);
    enableAcknowledged(select);
    const projector: any = projectorOf(select);
    // The projector must not own coordinator/engine/selection state.
    for (const forbidden of ['coordinator', 'engine', 'itemRegistry', 'selectedKeys', 'activeKey', 'selectedRecordCache']) {
      expect(Object.prototype.hasOwnProperty.call(projector, forbidden)).toBe(false);
    }
  });
});
