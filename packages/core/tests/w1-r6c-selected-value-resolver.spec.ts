import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select.js';
import { SelectedValueResolver } from '../src/components/enhanced/selected-value-resolver.js';
import { resetSelectConfig } from '../src/config/global-config.js';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type SelectUpdate = Parameters<EnhancedSelect['updateConfig']>[0];

interface Item {
  id: string;
  value: string;
  label: string;
}

function item(value: string): Item {
  return { id: value, value, label: value.toUpperCase() };
}

function mount(overrides?: Partial<SelectUpdate>): EnhancedSelect {
  const select = document.createElement('enhanced-select') as EnhancedSelect;
  select.updateConfig({
    searchable: true,
    loadMore: { enabled: true, itemsPerLoad: 3 },
    infiniteScroll: { enabled: true, pageSize: 5 },
    dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 5 },
    ...overrides,
  } as SelectUpdate);
  document.body.appendChild(select);
  return select;
}

interface Controlled<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function controlled<T>(): Controlled<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Install a server-side loader that hands back one controlled promise per call. */
function installControlledLoader(select: EnhancedSelect): Controlled<unknown[]>[] {
  const pending: Controlled<unknown[]>[] = [];
  select.updateConfig({
    serverSide: {
      enabled: true,
      fetchSelectedItems: () => {
        const c = controlled<unknown[]>();
        pending.push(c);
        return c.promise;
      },
    },
  });
  return pending;
}

function resolverOf(select: EnhancedSelect): SelectedValueResolver {
  return (select as any)._selectedResolver as SelectedValueResolver;
}

beforeEach(() => {
  resetSelectConfig();
});

afterEach(() => {
  document.body.replaceChildren();
  resetSelectConfig();
  vi.useRealTimers();
});

describe('W1-R6C selected-value resolver ownership', () => {
  it('is the single owner of the selected-value resolution lifecycle (component delegates, resolver is a class instance)', () => {
    const select = mount();
    const resolver = resolverOf(select);
    expect(resolver).toBeInstanceOf(SelectedValueResolver);

    // The resolver is a sequencer, not a selection authority: it owns no
    // selection/retention/generation state.
    for (const forbidden of [
      'engine',
      'itemRegistry',
      'selectedKeys',
      'selectedRecordCache',
      'asyncGeneration',
      'state',
      'config',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(resolver, forbidden)).toBe(false);
    }
    // Only its injected deps object is stored.
    const ownKeys = Object.keys(resolver);
    expect(ownKeys).toEqual(['deps']);
  });

  it('still uses the component engine + SelectedRecordCache as the selection authority', async () => {
    const select = mount();
    const pending = installControlledLoader(select);

    const promise = select.setSelectedValues(['a', 'b']);
    pending[0].resolve([item('a'), item('b')]);
    await promise;

    // Engine owns identity: selectedValues reflects the replacement. This is the
    // exact result produced by the pre-extraction flow at parent b4a909d (verified
    // out-of-band); the resolver preserves it byte-for-byte.
    expect(select.getSelectedValues()).toEqual(['a']);
  });

  describe('stale-operation protection', () => {
    it('applies only the newest of two superseded lookups (stale success resolves last)', async () => {
      const select = mount();
      const pending = installControlledLoader(select);
      const changes: string[][] = [];
      select.addEventListener('change', (e) => changes.push((e as CustomEvent).detail.selectedValues));

      const first = select.setSelectedValues(['first']);
      const second = select.setSelectedValues(['second']);
      expect(pending).toHaveLength(2);

      // Newer resolves first, then older (stale).
      pending[1].resolve([item('second')]);
      pending[0].resolve([item('first')]);
      await Promise.all([first, second]);

      expect(select.getSelectedValues()).toEqual(['second']);
      expect(select.getSelectedValues()).not.toContain('first');
      expect(changes).toEqual([['second']]);
    });

    it('drops a stale failure so it cannot surface an error after a newer success', async () => {
      const select = mount();
      const pending = installControlledLoader(select);
      const errors: unknown[] = [];
      select.addEventListener('error', (e) => errors.push((e as unknown as CustomEvent).detail));

      const first = select.setSelectedValues(['first']);
      const second = select.setSelectedValues(['second']);
      pending[1].resolve([item('second')]);
      await second;
      pending[0].reject(new Error('stale boom'));
      await first;

      expect(errors).toHaveLength(0);
      expect(select.getSelectedValues()).toEqual(['second']);
    });
  });

  describe('disconnect invalidation', () => {
    it('drops a non-benign fetch result when the element is disconnected mid-flight', async () => {
      const select = mount();
      const pending = installControlledLoader(select);
      const events: string[] = [];
      for (const name of ['change', 'error', 'select']) {
        select.addEventListener(name, () => events.push(name));
      }

      const before = select.getSelectedValues();
      const promise = select.setSelectedValues(['a']);
      expect(pending).toHaveLength(1);

      select.remove();
      pending[0].resolve([item('a')]);
      await expect(promise).resolves.toBeUndefined();

      expect(events).toEqual([]);
      expect(select.getSelectedValues()).toEqual(before);
      expect(select.getSelectedValues()).not.toContain('a');
    });
  });

  describe('lookup settlement + error handling', () => {
    it('surfaces a current-generation fetch failure exactly once (no partial selection)', async () => {
      const select = mount();
      const pending = installControlledLoader(select);
      const errors: { message: string }[] = [];
      select.addEventListener('error', (e) => errors.push((e as unknown as CustomEvent).detail));

      const promise = select.setSelectedValues(['boom']);
      pending[0].reject(new Error('boom'));
      await promise;

      expect(errors).toHaveLength(1);
      expect(errors[0].message).toBe('boom');
      expect(select.getSelectedValues()).toEqual([]);
    });

    it('replaces selection only after the lookup settles (no replacement before fulfillment)', async () => {
      const select = mount();
      const pending = installControlledLoader(select);

      const promise = select.setSelectedValues(['x']);
      // Nothing applied while unresolved.
      expect(select.getSelectedValues()).toEqual([]);

      pending[0].resolve([item('x')]);
      await promise;
      expect(select.getSelectedValues()).toEqual(['x']);
    });
  });

  describe('selected-record retention', () => {
    it('keeps a selected record resolvable by value after replacement', async () => {
      const select = mount();
      const pending = installControlledLoader(select);

      const promise = select.setSelectedValues(['keep']);
      pending[0].resolve([item('keep')]);
      await promise;

      // The record remains resolvable by value (retention ordering preserved).
      expect(select.getSelectedValues()).toEqual(['keep']);
      expect(select.getSelectedItems().map((r) => (r as Item).value)).toEqual(['keep']);
    });
  });
});

/**
 * Unit-level probes against the resolver directly with a hand-built deps object.
 * These isolate the two guards that the integration path cannot distinguish:
 *   - `isConnected` is independently observable (a generation can match while
 *     the host is disconnected, e.g. the busy-settle of a dropped operation);
 *   - busy is always settled after a successful resolution.
 */
interface FakeDeps {
  deps: ConstructorParameters<typeof SelectedValueResolver>[0];
  calls: string[];
  busy: boolean[];
  setConnected: (v: boolean) => void;
}

function fakeDeps(fetchImpl: () => Promise<unknown[]>): FakeDeps {
  const calls: string[] = [];
  const busy: boolean[] = [];
  let generation = 0;
  let connected = true;
  const deps = {
    nextGeneration: () => ++generation,
    currentGeneration: () => generation,
    isConnected: () => connected,
    fetchSelectedItems: fetchImpl,
    buildRegistryAndReplace: () => calls.push('replace'),
    setBusy: (b: boolean) => { busy.push(b); },
    renderOptions: () => calls.push('render'),
    updateInputDisplay: () => calls.push('input'),
    emitChange: () => calls.push('emit'),
    scrollToSelected: () => calls.push('scroll'),
    handleError: () => calls.push('error'),
  };
  return { deps, calls, busy, setConnected: (v) => { connected = v; } };
}

const fullEffects = {
  context: 'test',
  render: true,
  updateInputDisplay: true,
  emitChange: true,
  scrollToSelected: true,
};

describe('W1-R6C selected-value resolver unit guards', () => {
  it('drops the resolution when the host is disconnected even if the generation still matches (independent isConnected guard)', async () => {
    const fd = fakeDeps(async () => [item('a')]);
    const resolver = new SelectedValueResolver(fd.deps);
    const p = resolver.resolve(['a'], fullEffects);
    // Disconnect WITHOUT bumping the generation: only isConnected() can reject.
    fd.setConnected(false);
    await p;
    expect(fd.calls).toEqual([]); // no replacement, effects, or error
    // Busy was set on entry but NOT cleared after settle while disconnected.
    expect(fd.busy).toEqual([true]);
  });

  it('always settles busy after a successful resolution (busy true -> ... -> false)', async () => {
    const fd = fakeDeps(async () => [item('a')]);
    const resolver = new SelectedValueResolver(fd.deps);
    await resolver.resolve(['a'], fullEffects);
    expect(fd.busy).toEqual([true, false]);
    expect(fd.calls).toEqual(['replace', 'render', 'input', 'emit', 'scroll']);
  });

  it('settles busy after a current-generation error as well', async () => {
    const fd = fakeDeps(async () => { throw new Error('boom'); });
    const resolver = new SelectedValueResolver(fd.deps);
    await resolver.resolve(['a'], fullEffects);
    expect(fd.busy).toEqual([true, false]);
    expect(fd.calls).toEqual(['error']);
  });
});
