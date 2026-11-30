import { describe, expect, it, vi } from 'vitest';
import { BusyPresentationOwner, type BusyPresentationEffects } from '../src/components/enhanced/busy-presentation';

/**
 * W1-R12C characterization of the busy-presentation state machine.
 * The owner is a pure derived-effect state machine over injected effects; these
 * tests drive it directly (fake timers, controllable clock) to pin the exact
 * transition semantics previously inline in EnhancedSelect.
 */
function makeOwner(overrides: Partial<{
  isBusy: boolean;
  isEnabled: boolean;
  minimumDisplayTime: number;
  clock: { now: number };
}> = {}) {
  const state = { isBusy: false, isEnabled: true, minimumDisplayTime: 0, now: 0 };
  if (overrides.isBusy !== undefined) state.isBusy = overrides.isBusy;
  if (overrides.isEnabled !== undefined) state.isEnabled = overrides.isEnabled;
  if (overrides.minimumDisplayTime !== undefined) state.minimumDisplayTime = overrides.minimumDisplayTime;
  const timers = new Map<number, () => void>();
  let nextId = 1;
  const calls = { render: 0, hideCompleted: 0, cancel: 0 };
  const effects: BusyPresentationEffects = {
    isBusy: () => state.isBusy,
    isEnabled: () => state.isEnabled,
    minimumDisplayTime: () => state.minimumDisplayTime,
    now: () => state.now,
    scheduleTimeout: (cb) => { const id = nextId++; timers.set(id, cb); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    requestRender: () => { calls.render += 1; },
    onHideCompleted: () => { calls.hideCompleted += 1; },
    onCancel: () => { calls.cancel += 1; },
  };
  const owner = new BusyPresentationOwner(effects);
  const flush = (advance = 0) => { state.now += advance; for (const [id, cb] of [...timers]) { timers.delete(id); cb(); } };
  return { owner, state, timers, calls, flush };
}

describe('W1-R12C BusyPresentationOwner', () => {
  it('begin shows immediately when enabled and stamps the start time', () => {
    const { owner, state } = makeOwner({ isEnabled: true });
    expect(owner.visible).toBe(false);
    state.now = 100;
    owner.begin();
    expect(owner.visible).toBe(true);
  });

  it('begin hides immediately when the bucket is disabled', () => {
    const { owner } = makeOwner({ isEnabled: false });
    owner.begin();
    expect(owner.visible).toBe(false);
  });

  it('sync cancels (drops visibility + notifies cancel) when disabled', () => {
    const { owner, state, calls, timers } = makeOwner({ isEnabled: true });
    owner.begin();
    expect(owner.visible).toBe(true);
    state.isEnabled = false;
    owner.sync();
    expect(owner.visible).toBe(false);
    expect(calls.cancel).toBe(1);
    expect(timers.size).toBe(0);
  });

  it('sync begins when logical busy and not already visible', () => {
    const { owner, state } = makeOwner({ isBusy: true });
    expect(owner.visible).toBe(false);
    owner.sync();
    expect(owner.visible).toBe(true);
  });

  it('sync with busy=false and no minimum keeps visibility (already hidden)', () => {
    const { owner } = makeOwner({ isBusy: false, minimumDisplayTime: 0 });
    owner.sync();
    expect(owner.visible).toBe(false);
  });

  it('holds visibility until the minimum display time elapses, then hides and completes', () => {
    const { owner, state, calls, timers, flush } = makeOwner({ isBusy: true, minimumDisplayTime: 200 });
    state.now = 0;
    owner.begin();
    expect(owner.visible).toBe(true);
    state.isBusy = false;
    state.now = 50; // 150ms remaining
    owner.sync();
    expect(timers.size).toBe(1);
    expect(owner.visible).toBe(true);
    flush(150);
    expect(owner.visible).toBe(false);
    expect(calls.hideCompleted).toBe(1);
    expect(calls.render).toBe(1);
    expect(timers.size).toBe(0);
  });

  it('hides immediately (no timer) when the minimum has already elapsed', () => {
    const { owner, state, timers } = makeOwner({ isBusy: true, minimumDisplayTime: 100 });
    state.now = 0;
    owner.begin();
    state.isBusy = false;
    state.now = 500;
    owner.sync();
    expect(timers.size).toBe(0);
    expect(owner.visible).toBe(false);
  });

  it('a pending hide timer is superseded by a new begin (generation guard)', () => {
    const { owner, state, calls, flush } = makeOwner({ isBusy: true, minimumDisplayTime: 200 });
    state.now = 0;
    owner.begin();
    state.isBusy = false;
    state.now = 40;
    owner.sync(); // schedules hide
    state.isBusy = true;
    owner.begin(); // supersede
    expect(owner.visible).toBe(true);
    flush(1000);
    // Superseded callback must not hide nor complete.
    expect(calls.hideCompleted).toBe(0);
  });

  it('the hide callback no-ops if logical busy resumed before firing', () => {
    const { owner, state, calls, flush } = makeOwner({ isBusy: true, minimumDisplayTime: 200 });
    state.now = 0;
    owner.begin();
    state.isBusy = false;
    state.now = 10;
    owner.sync();
    state.isBusy = true; // busy again without begin
    flush(1000);
    expect(calls.hideCompleted).toBe(0);
  });

  it('cancel hides, clears the timer, and notifies the component', () => {
    const { owner, state, calls, timers } = makeOwner({ isBusy: true, minimumDisplayTime: 200 });
    owner.begin();
    state.isBusy = false;
    owner.sync();
    expect(timers.size).toBe(1);
    owner.cancel();
    expect(owner.visible).toBe(false);
    expect(timers.size).toBe(0);
    expect(calls.cancel).toBe(1);
  });

  it('a queued stale hide callback cannot hide a freshly re-begun presentation (generation guard)', () => {
    // Model a timer that already fired and is queued, where clearTimeout cannot
    // un-queue it: a subsequent begin() bumps generation, so the stale callback
    // must be a no-op (this is the only case where the generation guard, not the
    // timer-clearing, is decisive).
    const state = { isBusy: true, isEnabled: true, minimumDisplayTime: 100, now: 0 };
    const queued: Array<() => void> = [];
    const owner = new BusyPresentationOwner({
      isBusy: () => state.isBusy,
      isEnabled: () => state.isEnabled,
      minimumDisplayTime: () => state.minimumDisplayTime,
      now: () => state.now,
      scheduleTimeout: (cb) => { queued.push(cb); return queued.length; },
      clearTimeout: () => { /* cannot un-queue an already-fired timer */ },
      requestRender: () => {}, onHideCompleted: () => {}, onCancel: () => {},
    });
    state.now = 0; owner.begin();
    state.isBusy = false; state.now = 10; owner.sync(); // queues hide (gen N)
    const stale = queued[queued.length - 1];
    state.isBusy = true; owner.begin(); // new gen, visible again
    expect(owner.visible).toBe(true);
    state.isBusy = false; // request completed again, no new begin yet
    stale(); // the already-queued stale callback fires
    expect(owner.visible).toBe(true); // generation guard protects it
  });

  it('treats a non-finite/negative minimum as zero', () => {
    const { owner, state, timers } = makeOwner({ isBusy: true, minimumDisplayTime: Number.NaN });
    owner.begin();
    state.isBusy = false;
    state.now = 1;
    owner.sync();
    expect(timers.size).toBe(0);
    expect(owner.visible).toBe(false);
  });
});
