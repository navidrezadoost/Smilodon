# Performance Tuning Guide

> **Historical mixed-era guide — not a current performance contract.** The targets and measurements below have not been reproduced by the Phase 4 harness. `NativeSelectElement` examples refer to a legacy compatibility API; the maintained `EnhancedSelect` public `virtualized` setting performs incremental chunk rendering, not viewport windowing. See [Phase 4 certification](./architecture/PHASE-4-CERTIFICATION.md) and [known limitations](./KNOWN-LIMITATIONS.md#viewport-virtualization-status) for current evidence.

Use this guide as a collection of legacy tuning notes, not as a promise or release budget for the current component.

---

## Table of Contents

1. [Performance Goals](#performance-goals)
2. [Quick Wins](#quick-wins)
3. [Virtualizer Tuning](#virtualizer-tuning)
4. [Web Workers](#web-workers)
5. [Memory Optimization](#memory-optimization)
6. [Bundle Size Optimization](#bundle-size-optimization)
7. [Profiling & Monitoring](#profiling--monitoring)
8. [Troubleshooting](#troubleshooting)
9. [Performance Runbook](#performance-runbook)

---

## Performance Goals

The thresholds in this historical section are unverified planning targets, not current product guarantees or release gates.

### Target Metrics

The figures below are unverified historical planning targets and are deliberately
**not** presented as measured results. No current release gate uses them.

| Metric | Historical target | Historical stretch target |
|--------|-------------------|---------------------------|
| Initial render | <100ms | <50ms |
| Scroll FPS | 30+ | 60 FPS |
| Selection latency | <50ms | <16ms |
| Memory usage | <20 MB | <10 MB |
| Bundle size | <10 KB | not measured — see the measured bundle sizes below |

For measured bundle output of the current build, use
[`scripts/measure-bundle-sizes.mjs`](../scripts/measure-bundle-sizes.mjs)
(`node scripts/measure-bundle-sizes.mjs`). Its output is written to
`docs/architecture/baseline/tl-product-hardening-001/bundle-sizes.json`.
At the time of writing (Core 1.25.4), `@smilodon/core` `dist/index.js` (unminified ESM) is
≈169 KB gzip, `dist/index.min.js` is ≈89 KB gzip, and the `sparse` subpath is
≈12.5 KB gzip. The previously published "6.6 KB gzipped" figure does not describe
the current build.

### Performance by Dataset Size (historical, unverified)

The table below is a historical planning sketch and has not been reproduced by
a repeatable benchmark. Dataset size alone does not determine frame rate; the
rendered node count, item height, viewport, and host integration matter more.

| Items | Render Time (unverified) | Memory (unverified) | Scroll FPS (unverified) |
|-------|--------------------------|---------------------|-------------------------|
| 100 | <10ms | 2 MB | 60 FPS |
| 1,000 | <20ms | 4 MB | 60 FPS |
| 10,000 | <50ms | 8 MB | 60 FPS |
| 100,000 | <100ms | 12 MB | 60 FPS |
| 1,000,000 | <200ms | 18 MB | 60 FPS |

---

## Performance Runbook

For step-by-step, repeatable **manual browser measurements**, see
[`PERFORMANCE-RUNBOOK.md`](./PERFORMANCE-RUNBOOK.md).

## Quick Wins

### 1. Set Accurate Item Height

**Impact**: 🚀🚀🚀 (High)

```tsx
// ❌ Bad: Inaccurate estimate
<NativeSelect
  items={items}
  estimatedItemHeight={48}  // Items are actually 72px
/>
// Result: Janky scrollbar, incorrect scroll positions

// ✅ Good: Accurate estimate
<NativeSelect
  items={items}
  estimatedItemHeight={72}  // Matches CSS
/>
```

**How to find accurate height**:

```typescript
// Method 1: Measure in browser DevTools
// 1. Inspect any item element
// 2. Check computed height in DevTools

// Method 2: Measure programmatically
const item = document.querySelector('[role="option"]');
const height = item?.getBoundingClientRect().height;
console.log('Item height:', height);
```

### 2. Increase Buffer for Fast Scrolling

**Impact**: 🚀🚀 (Medium-High)

```tsx
// ❌ Default: Buffer = 5
<NativeSelect items={items} />
// Result: Items may flash during fast scrolling

// ✅ Optimized: Buffer = 10-15
<NativeSelect
  items={items}
  buffer={10}  // Render 10 extra items above/below viewport
/>
// Result: Smoother scrolling, no flashing
```

**Buffer sizing guide**:
- Small datasets (<1,000): `buffer={5}` (default)
- Medium datasets (1,000-10,000): `buffer={10}`
- Large datasets (10,000+): `buffer={15}`
- Very fast scrolling: `buffer={20}`

### 3. Memoize Data

**Impact**: 🚀🚀🚀 (High)

```tsx
// ❌ Bad: Data recreated every render
function MySelect() {
  const items = generateItems(10000);  // Runs every render!
  return <NativeSelect items={items} />;
}

// ✅ Good: Memoized data
function MySelect() {
  const items = useMemo(() => generateItems(10000), []);
  return <NativeSelect items={items} />;
}

// ✅ Better: Memoized with dependencies
function MySelect({ filter }) {
  const items = useMemo(
    () => generateItems(10000).filter(filter),
    [filter]
  );
  return <NativeSelect items={items} />;
}
```

### 4. Avoid Expensive Templates

**Impact**: 🚀🚀 (Medium-High)

```tsx
// ❌ Bad: Complex template with multiple images
<NativeSelect
  items={users}
  optionTemplate={(user) => `
    <div class="user">
      <img src="${user.avatar}" />
      <img src="${user.badge}" />
      <div>
        <h3>${user.name}</h3>
        <p>${user.bio}</p>
        <small>${user.email}</small>
      </div>
    </div>
  `}
/>

// ✅ Good: Simpler template
<NativeSelect
  items={users}
  optionTemplate={(user) => `
    <div class="user">
      <strong>${user.name}</strong>
      <small>${user.email}</small>
    </div>
  `}
/>
```

### 5. Use CSS Custom Properties

**Impact**: 🚀 (Medium)

```css
/* ❌ Bad: Inline styles (CSP violations, slower) */
.custom-select [role="option"] {
  height: 48px;
  padding: 12px;
  background: #fff;
}
.custom-select [role="option"]:hover {
  background: #f0f0f0;
}

/* ✅ Good: CSS custom properties (CSP-safe, faster) */
native-select {
  --ns-item-height: 48px;
  --ns-item-padding: 12px;
  --ns-item-bg: #fff;
  --ns-item-hover-bg: #f0f0f0;
}
```

---

## Virtualizer Tuning

This section describes the separate legacy `NativeSelectElement` virtualizer. It does not describe public `EnhancedSelect` viewport virtualization.

### Understanding Virtualization

The virtualizer renders only visible items:

```
Dataset: 10,000 items
Viewport height: 400px
Item height: 48px
Visible items: 400 / 48 ≈ 9 items
Buffer: 5 items

DOM elements created: 9 + (5 × 2) = 19 items
Memory saved: 99.8%! ✅
```

### Advanced Configuration

```tsx
<NativeSelect
  items={largeDataset}
  
  // Core settings
  estimatedItemHeight={48}  // Must be accurate!
  buffer={10}               // Extra items above/below
  
  // Performance tweaks
  portal={false}            // Disable if in normal flow
  strategy="absolute"       // Use "fixed" for overflow:hidden
/>
```

### Dynamic Item Heights

For items with varying heights:

```tsx
// If heights vary slightly (±10px)
<NativeSelect
  items={items}
  estimatedItemHeight={50}  // Use average height
  buffer={15}               // Increase buffer
/>

// If heights vary significantly
// Option 1: Normalize heights with CSS
<style>
  native-select [role="option"] {
    min-height: var(--ns-item-height);
  }
</style>

// Option 2: Use custom renderer with fixed heights
<NativeSelect
  items={items}
  optionTemplate={(item) => `
    <div style="height: 60px; overflow: hidden;">
      ${item.content}
    </div>
  `}
/>
```

### Scroll Performance

```tsx
import { useEffect, useRef } from 'react';

function OptimizedSelect() {
  const selectRef = useRef<NativeSelectElement>(null);
  
  useEffect(() => {
    const select = selectRef.current;
    if (!select) return;
    
    // Enable smooth scrolling for programmatic scrolls
    select.scrollToIndex(100, 'smooth');
    
    // Disable smooth scrolling for user scrolls (better performance)
    select.addEventListener('wheel', () => {
      select.style.scrollBehavior = 'auto';
    });
  }, []);
  
  return <NativeSelect ref={selectRef} items={items} />;
}
```

---

## Web Workers

### When to Use Workers

Use workers for:
- ✅ Datasets > 10,000 items
- ✅ Complex filtering/sorting
- ✅ Heavy data transformations
- ✅ Search-as-you-type

Don't use workers for:
- ❌ Small datasets (<1,000 items)
- ❌ Simple operations
- ❌ One-time transformations

### CSP-safe Worker Usage

`WorkerManager` in the current build is **CSP-safe by design**. It never
evaluates source strings (`eval`, `new Function`, Blob URLs) and it loads a
statically bundled Module Worker (`dist/worker-entry.js`) with
`new Worker(new URL('./worker-entry.js', import.meta.url), { type: 'module' })`.
Under a strict `script-src 'self'; worker-src 'self'` policy the worker is used;
if `worker-src` blocks it, the manager falls back to the main thread without
throwing.

Of the typed methods, only `search()` runs in the worker. `filter()`, `sort()`
and `transform()` take real JavaScript callbacks, which cannot be transferred to
a Worker without serialising executable source, so they always run on the main
thread. They remain fully usable under a strict CSP.

```tsx
import { WorkerManager } from '@smilodon/core';
import { useEffect, useMemo, useState } from 'react';

function WorkerSelect({ largeDataset }: { largeDataset: string[] }) {
  const [results, setResults] = useState<string[]>([]);
  const worker = useMemo(() => new WorkerManager(), []);

  useEffect(() => {
    let cancelled = false;
    worker.search(largeDataset, 'query', false).then((hits) => {
      if (!cancelled) setResults(hits.map((hit) => String(hit.item)));
    });
    return () => {
      cancelled = true;
    };
  }, [worker, largeDataset]);

  // Release the worker on unmount
  useEffect(() => () => worker.destroy(), [worker]);

  return <ul>{results.map((item) => <li key={item}>{item}</li>)}</ul>;
}
```

### Advanced Worker Patterns

#### Sequential Operations

Each `WorkerManager` owns a single worker. Issue `search()` calls sequentially
or with your own bounded concurrency; there is no `maxWorkers` pool option in
the current API.

```tsx
const worker = new WorkerManager();

const hits = await worker.search(items, 'query', false);
const sorted = await worker.sort(
  hits.map((hit) => hit.item),
  (a, b) => String(a).localeCompare(String(b))
);
```

#### Debounced Search

```tsx
import { useMemo, useState } from 'react';
import { debounce } from 'lodash';

function SearchSelect({ largeDataset }: { largeDataset: string[] }) {
  const [items, setItems] = useState(largeDataset);
  const worker = useMemo(() => new WorkerManager(), []);

  const handleSearch = useMemo(
    () =>
      debounce(async (query: string) => {
        if (!query) {
          setItems(largeDataset);
          return;
        }
        const hits = await worker.search(largeDataset, query, false);
        setItems(hits.map((hit) => String(hit.item)));
      }, 300),
    [worker, largeDataset]
  );

  return <input type="text" onChange={(e) => handleSearch(e.target.value)} />;
}
```

#### Custom Worker Tasks

`WorkerManager.execute()` only dispatches the statically written `search`
operation. It rejects serialised callback payloads under the CSP-safe contract
instead of evaluating them. For a genuinely custom background task, write your
own bundled Module Worker file and instantiate it directly — do **not** build it
from a `Blob` or a source string:

```typescript
// custom-worker.ts — bundled by your build tool as its own entry
self.onmessage = (e: MessageEvent<{ items: Array<{ score: number; active: boolean }> }>) => {
  const filtered = e.data.items.filter((item) => item.score > 0.8 && item.active);
  self.postMessage(filtered);
};

// main
const worker = new Worker(new URL('./custom-worker.ts', import.meta.url), { type: 'module' });
worker.postMessage({ items });
worker.onmessage = (e) => setItems(e.data);
```

---

## Memory Optimization

### Memory Profiling

Use Chrome DevTools Memory Profiler:

```typescript
// Take heap snapshot before
console.profile('NativeSelect');

// Use component
<NativeSelect items={largeDataset} />

// Take heap snapshot after
console.profileEnd('NativeSelect');
```

### Reduce Memory Usage

#### 1. Limit DOM Elements

```tsx
// ❌ Bad: Large buffer = more DOM elements
<NativeSelect items={items} buffer={50} />
// Memory: ~15 MB

// ✅ Good: Smaller buffer
<NativeSelect items={items} buffer={10} />
// Memory: ~8 MB
```

#### 2. Avoid Large Objects

```tsx
// ❌ Bad: Storing entire objects
const items = users.map(user => ({
  id: user.id,
  label: user.name,
  avatar: user.avatar,
  bio: user.bio,
  metadata: user.metadata,  // Large nested object
  history: user.history     // Large array
}));

// ✅ Good: Only store what's needed
const items = users.map(user => ({
  id: user.id,
  label: user.name,
  avatar: user.avatar
}));

// Store full objects separately
const userMap = new Map(users.map(u => [u.id, u]));
```

#### 3. Clean Up Resources

```tsx
function MySelect() {
  const worker = useMemo(() => new WorkerManager(), []);
  
  // ❌ Bad: No cleanup
  // Workers leak memory!
  
  // ✅ Good: Cleanup on unmount
  useEffect(() => {
    return () => {
      worker.destroy();
    };
  }, [worker]);
  
  return <NativeSelect items={items} />;
}
```

#### 4. Use Pagination for Massive Datasets

```tsx
// For datasets > 100,000 items
function PaginatedSelect() {
  const [page, setPage] = useState(0);
  const pageSize = 10000;
  
  const items = useMemo(
    () => largeDataset.slice(page * pageSize, (page + 1) * pageSize),
    [page]
  );
  
  return (
    <div>
      <NativeSelect items={items} />
      <button onClick={() => setPage(p => Math.max(0, p - 1))}>
        Previous
      </button>
      <button onClick={() => setPage(p => p + 1)}>
        Next
      </button>
    </div>
  );
}
```

---

## Bundle Size Optimization

### Tree-Shaking

Only import what you need:

```tsx
// ❌ Bad: Imports everything
import * as NativeSelect from '@smilodon/core';

// ✅ Good: Tree-shakeable imports
import { NativeSelect } from '@smilodon/react';
import { WorkerManager, getTelemetry } from '@smilodon/core';
```

### Bundle Analysis

```bash
# Analyze bundle
npm install -D webpack-bundle-analyzer

# Add to webpack config
const BundleAnalyzerPlugin = require('webpack-bundle-analyzer').BundleAnalyzerPlugin;

module.exports = {
  plugins: [
    new BundleAnalyzerPlugin()
  ]
};

# Or use Vite
npm install -D rollup-plugin-visualizer
```

### Code Splitting

```tsx
// Lazy load select component
const NativeSelect = lazy(() => import('@smilodon/react'));

function App() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <NativeSelect items={items} />
    </Suspense>
  );
}
```

### Conditional Features

```tsx
// Only load workers when needed
let WorkerManager: any;

async function enableWorkers() {
  if (!WorkerManager) {
    const module = await import('@smilodon/core');
    WorkerManager = module.WorkerManager;
  }
  return new WorkerManager();
}

// Usage
const worker = await enableWorkers();
const filtered = await worker.filter(items, query);
```

---

## Profiling & Monitoring

### Built-in Telemetry

```tsx
import { getTelemetry } from '@smilodon/core';

function ProfiledSelect() {
  const telemetry = getTelemetry();
  
  useEffect(() => {
    telemetry.startRecording();
    
    return () => {
      const metrics = telemetry.getMetrics();
      console.table({
        'Render Time': `${metrics.renderTime}ms`,
        'Scroll FPS': metrics.scrollFPS,
        'Memory': `${metrics.memoryUsage.toFixed(2)} MB`,
        'Items': metrics.itemCount,
        'Rendered': metrics.renderedItems
      });
      
      telemetry.stopRecording();
    };
  }, []);
  
  return <NativeSelect items={items} />;
}
```

### Custom Performance Marks

```tsx
import { getTelemetry } from '@smilodon/core';

const telemetry = getTelemetry();

// Mark start
telemetry.mark('filter-start');

// Do work
const filtered = items.filter(predicate);

// Mark end
telemetry.mark('filter-end');

// Measure
const duration = telemetry.measure('filter', 'filter-start', 'filter-end');
console.log(`Filtering took ${duration}ms`);
```

### React DevTools Profiler

```tsx
import { Profiler } from 'react';

function App() {
  return (
    <Profiler
      id="NativeSelect"
      onRender={(id, phase, actualDuration) => {
        console.log(`${id} (${phase}) took ${actualDuration}ms`);
      }}
    >
      <NativeSelect items={items} />
    </Profiler>
  );
}
```

### Performance Observer

```typescript
// Monitor long tasks
const observer = new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (entry.duration > 50) {
      console.warn('Long task detected:', entry);
    }
  }
});

observer.observe({ entryTypes: ['longtask'] });
```

---

## Troubleshooting

### Issue: Slow Initial Render

**Symptoms**: First render takes >100ms

**Diagnosis**:
```typescript
import { getTelemetry } from '@smilodon/core';

const telemetry = getTelemetry();
telemetry.startRecording();

// ... render component

const metrics = telemetry.getMetrics();
console.log('Render time:', metrics.renderTime);
```

**Solutions**:
1. Reduce item count (paginate or filter)
2. Simplify `optionTemplate`
3. Memoize items array
4. Use code splitting

### Issue: Janky Scrolling

**Symptoms**: Scroll FPS < 30

**Diagnosis**:
```typescript
const metrics = telemetry.getMetrics();
console.log('Scroll FPS:', metrics.scrollFPS);
```

**Solutions**:
1. Set accurate `estimatedItemHeight`
2. Increase `buffer` value
3. Simplify item templates
4. Remove expensive CSS (box-shadow, gradients)
5. Use `will-change: transform` sparingly

```css
/* ❌ Bad: Too many expensive styles */
[role="option"] {
  box-shadow: 0 2px 8px rgba(0,0,0,0.1);
  background: linear-gradient(to bottom, #fff, #f5f5f5);
  transition: all 0.3s;
}

/* ✅ Good: Simple, performant styles */
[role="option"] {
  background: var(--ns-item-bg);
  transition: background-color 0.15s;
}
```

### Issue: DevTools `[Violation]` warnings (`pointerdown` / `click` / forced reflow)

**Symptoms**:
- Console messages like `"[Violation] 'pointerdown' handler took ...ms"`
- `"[Violation] Forced reflow while executing JavaScript took ...ms"`
- Most visible in 1,000+ item interaction scenarios

**Why this happens**:
- A single interaction triggers too much synchronous work (full option rebuilds, complex renderer DOM, layout reads during active updates).

**Solutions**:
1. The public `EnhancedSelect` `virtualize` setting only enables incremental chunks; it does not provide a bounded viewport window.
2. `estimatedItemHeight` is used by the guarded viewport-window test path, not by public chunk rendering.
3. Keep option renderers lightweight (avoid nested buttons, deep trees, and expensive per-row styles).
4. Prefer default/lightweight option rendering when profiling raw list throughput.
5. Keep expensive layout-affecting CSS (`box-shadow`, gradients, complex transitions) to a minimum in stress scenarios.

```tsx
// React chunk-rendering example; this does not enable viewport windowing
<Select
  items={items}
  virtualized
  searchable
/>
```

### Issue: High Memory Usage

**Symptoms**: Memory > 20 MB

**Diagnosis**:
```typescript
const metrics = telemetry.getMetrics();
console.log('Memory:', metrics.memoryUsage, 'MB');
```

**Solutions**:
1. Reduce `buffer` size
2. Remove unnecessary data from items
3. Terminate workers when not needed
4. Use pagination for massive datasets

### Issue: Large Bundle Size

**Symptoms**: The bundle exceeds your own application's size budget. (The former
"10 KB" symptom threshold is a historical target, not a current measurement of
the library.)

**Diagnosis**:
```bash
# Check bundle size
npm run build
ls -lh dist/*.js | awk '{print $5, $9}'
# Or measure the full workspace bundle output
node scripts/measure-bundle-sizes.mjs
```

**Solutions**:
1. Import only what you need
2. Enable tree-shaking
3. Use code splitting
4. Check for duplicate dependencies

```bash
# Find duplicates
npm ls @smilodon/core
```

---

## Performance Checklist

### Before Optimization

- [ ] Measure current performance
- [ ] Identify bottlenecks
- [ ] Set performance goals
- [ ] Profile with DevTools

### During Optimization

- [ ] Set accurate `estimatedItemHeight`
- [ ] Optimize `buffer` value
- [ ] Memoize data
- [ ] Simplify templates
- [ ] Use workers for heavy tasks
- [ ] Enable tree-shaking
- [ ] Monitor bundle size

### After Optimization

- [ ] Verify metrics improved
- [ ] Test on low-end devices
- [ ] Check memory usage
- [ ] Validate bundle size
- [ ] Document optimizations

---

## Real-World Examples

### E-commerce Product Select (50,000 products)

```tsx
function ProductSelect() {
  const worker = useMemo(() => new WorkerManager(), []);
  const [items, setItems] = useState(products);
  
  const handleSearch = useMemo(
    () => debounce(async (query: string) => {
      const filtered = await worker.filter(products, query);
      setItems(filtered);
    }, 300),
    [worker]
  );
  
  useEffect(() => {
    return () => worker.destroy();
  }, [worker]);
  
  return (
    <div>
      <input
        type="text"
        placeholder="Search products..."
        onChange={(e) => handleSearch(e.target.value)}
      />
      <NativeSelect
        items={items}
        estimatedItemHeight={80}
        buffer={12}
        optionTemplate={(product) => `
          <div class="product">
            <img src="${product.thumbnail}" alt="" />
            <div>
              <strong>${product.name}</strong>
              <span>$${product.price}</span>
            </div>
          </div>
        `}
      />
    </div>
  );
}
```

**Performance** (historical illustration — not a measured result):
- Initial render: ~45ms
- Scroll: ~60 FPS
- Search: <100ms
- Memory: ~12 MB

---

## Next Steps

- 📖 [API Reference](./API-REFERENCE.md) - Full API docs
- 🎨 [Styling Guide](./STYLING.md) - Advanced theming
- 🔒 [Security Guide](./architecture/SECURITY-EVIDENCE-INDEX-178-H2G20.md) - Security evidence and CSP model
- 📘 [Getting Started](./GETTING-STARTED.md) - Quick start guide

---

**Need help?** Open an [issue](https://github.com/navidrezadoost/Smilodon/issues) or start a [discussion](https://github.com/navidrezadoost/Smilodon/discussions).
