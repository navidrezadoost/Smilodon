# Migration Guides

Migrate from popular select libraries to `@smilodon`.

---

## Table of Contents

1. [From Floating UI](#from-floating-ui)
2. [From React Select](#from-react-select)
3. [From Downshift](#from-downshift)
4. [From HeadlessUI](#from-headlessui)
5. [Feature Comparison](#feature-comparison)
6. [Bundle Size Comparison](#bundle-size-comparison)

---

## From Floating UI

### Why Migrate?

| Floating UI | @smilodon |
|-------------|----------------|
| Positioning utility | **Full select component** |
| Manual virtualization | **Built-in virtualizer** |
| Host chooses CSP model | **CSP-safe worker contract** |

### Code Comparison

#### Before (Floating UI + React)

```tsx
import { useFloating, offset, flip, shift } from '@floating-ui/react';
import { useState } from 'react';

function Select({ items }) {
  const [isOpen, setIsOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  
  const { refs, floatingStyles } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    middleware: [offset(10), flip(), shift()]
  });
  
  return (
    <div>
      <button ref={refs.setReference} onClick={() => setIsOpen(!isOpen)}>
        {selected?.label || 'Select...'}
      </button>
      {isOpen && (
        <div ref={refs.setFloating} style={floatingStyles}>
          {items.map((item, i) => (
            <div
              key={i}
              onClick={() => {
                setSelected(item);
                setIsOpen(false);
              }}
            >
              {item.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

**Lines of code**: 35  
**Bundle size**: 14 KB + React code  
**Performance**: O(n) rendering (all items)

#### After (@smilodon)

```tsx
import { NativeSelect } from '@smilodon/react';

function Select({ items }) {
  return (
    <NativeSelect
      items={items}
      onSelect={({ items }) => console.log('Selected:', items[0])}
    />
  );
}
```

**Lines of code**: 7  
**Bundle size**: not measured here — see the bundle-size report note above  
**Performance**: viewport-bounded rendering for the viewport-virtualization path (O(1) DOM nodes); see [known limitations](./KNOWN-LIMITATIONS.md)

### Migration Steps

#### Step 1: Replace imports

```diff
-import { useFloating, offset, flip, shift } from '@floating-ui/react';
+import { NativeSelect } from '@smilodon/react';
```

#### Step 2: Replace component

```diff
-const { refs, floatingStyles } = useFloating({
-  open: isOpen,
-  middleware: [offset(10), flip(), shift()]
-});
-
-return (
-  <div>
-    <button ref={refs.setReference}>...</button>
-    <div ref={refs.setFloating} style={floatingStyles}>
-      {items.map(...)}
-    </div>
-  </div>
-);
+return <NativeSelect items={items} onSelect={handleSelect} />;
```

#### Step 3: Handle selection

```diff
-const [selected, setSelected] = useState(null);
-onClick={() => setSelected(item)}
+onSelect={({ items }) => setSelected(items[0])}
```

### Advanced Features

#### Custom Positioning

**Before** (Floating UI):
```tsx
const { refs, floatingStyles } = useFloating({
  middleware: [offset(10), flip(), shift({ padding: 5 })]
});
```

**After** (@smilodon):
```tsx
<NativeSelect
  items={items}
  strategy="fixed"  // Uses fixed positioning
  portal={true}      // Renders in portal (avoids overflow:hidden)
/>
```

#### Portal Rendering

**Before** (Floating UI + React Portal):
```tsx
import { createPortal } from 'react-dom';

{isOpen && createPortal(
  <div ref={refs.setFloating} style={floatingStyles}>
    {items.map(...)}
  </div>,
  document.body
)}
```

**After** (@smilodon):
```tsx
<NativeSelect items={items} portal={true} />
```

---

## From React Select

### Why Migrate?

| React Select | @smilodon |
|--------------|----------------|
| No virtualization | **Built-in virtualizer** |
| No CSP-safe worker contract | **CSP-safe worker contract** |

### Code Comparison

#### Before (React Select)

```tsx
import Select from 'react-select';

function MySelect() {
  const options = [
    { value: '1', label: 'Apple' },
    { value: '2', label: 'Banana' }
  ];
  
  return (
    <Select
      options={options}
      onChange={(selected) => console.log(selected)}
      isMulti
      isSearchable
      placeholder="Select fruits..."
      styles={{
        control: (base) => ({
          ...base,
          borderRadius: '8px'
        })
      }}
    />
  );
}
```

**Bundle size**: 32 KB  
**Performance**: Slow with 10,000+ items

#### After (@smilodon)

```tsx
import { NativeSelect } from '@smilodon/react';

function MySelect() {
  const items = [
    { id: 1, label: 'Apple' },
    { id: 2, label: 'Banana' }
  ];
  
  return (
    <NativeSelect
      items={items}
      onSelect={({ items }) => console.log(items)}
      multi
      placeholder="Select fruits..."
      style={{ '--ns-border-radius': '8px' }}
    />
  );
}
```

**Bundle size**: not measured here — see the bundle-size report note above  
**Performance**: scales with the mount strategy you choose; see [algorithm reference](./ALGORITHMS.md) and [known limitations](./KNOWN-LIMITATIONS.md)

### Migration Steps

#### Step 1: Transform data

```diff
-const options = [
-  { value: '1', label: 'Apple' }
-];
+const items = [
+  { id: 1, label: 'Apple' }
+];
```

#### Step 2: Replace component

```diff
-import Select from 'react-select';
+import { NativeSelect } from '@smilodon/react';

-<Select
-  options={options}
+<NativeSelect
+  items={items}
```

#### Step 3: Update props

| React Select | @smilodon |
|--------------|----------------|
| `options` | `items` |
| `onChange` | `onSelect` |
| `isMulti` | `multi` |
| `isSearchable` | Built-in type-ahead |
| `isDisabled` | `disabled` |
| `placeholder` | `placeholder` |
| `value` | `selectedIndices` |

#### Step 4: Update styling

**Before** (React Select):
```tsx
<Select
  styles={{
    control: (base) => ({
      ...base,
      borderRadius: '8px',
      borderColor: '#ddd'
    }),
    option: (base, state) => ({
      ...base,
      backgroundColor: state.isSelected ? '#1976d2' : '#fff'
    })
  }}
/>
```

**After** (@smilodon):
```tsx
<NativeSelect
  items={items}
  style={{
    '--ns-border-radius': '8px',
    '--ns-border-color': '#ddd',
    '--ns-item-selected-bg': '#1976d2'
  }}
/>
```

### Advanced Features

#### Custom Option Rendering

**Before** (React Select):
```tsx
<Select
  options={users}
  formatOptionLabel={(user) => (
    <div>
      <img src={user.avatar} />
      <span>{user.name}</span>
    </div>
  )}
/>
```

**After** (@smilodon):
```tsx
<NativeSelect
  items={users}
  optionTemplate={(user) => `
    <div class="user-option">
      <img src="${user.avatar}" alt="" />
      <span>${user.name}</span>
    </div>
  `}
/>
```

**Note**: Remember to sanitize user data (see Security guide).

#### Async Loading

**Before** (React Select):
```tsx
import AsyncSelect from 'react-select/async';

<AsyncSelect
  loadOptions={(inputValue) =>
    fetch(`/api/search?q=${inputValue}`)
      .then(r => r.json())
  }
/>
```

**After** (@smilodon):
```tsx
const [items, setItems] = useState([]);

useEffect(() => {
  fetch('/api/items')
    .then(r => r.json())
    .then(setItems);
}, []);

<NativeSelect items={items} />
```

For search-as-you-type:
```tsx
function AsyncSelect() {
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  
  useEffect(() => {
    if (!query) return;
    
    fetch(`/api/search?q=${query}`)
      .then(r => r.json())
      .then(setItems);
  }, [query]);
  
  return (
    <div>
      <input
        type="text"
        placeholder="Search..."
        onChange={(e) => setQuery(e.target.value)}
      />
      <NativeSelect items={items} />
    </div>
  );
}
```

#### Large Datasets

**Before** (React Select - slow):
```tsx
// Lags with 10,000+ items
<Select options={largeDataset} />
```

**After** (@smilodon - fast):
```tsx
// Fast with 100,000+ items
<NativeSelect
  items={largeDataset}
  estimatedItemHeight={48}
  buffer={10}
/>
```

---

## From Downshift

### Why Migrate?

| Downshift | @smilodon |
|-----------|----------------|
| Headless (need to build UI) | **Complete UI** ✅ |
| Complex API | **Simple props** ✅ |
| Manual positioning | **Auto positioning** ✅ |
| No virtualization | **Built-in virtualizer** ✅ |

### Code Comparison

#### Before (Downshift)

```tsx
import { useSelect } from 'downshift';

function Select({ items }) {
  const {
    isOpen,
    selectedItem,
    getToggleButtonProps,
    getMenuProps,
    getItemProps
  } = useSelect({ items });
  
  return (
    <div>
      <button {...getToggleButtonProps()}>
        {selectedItem?.label || 'Select...'}
      </button>
      <ul {...getMenuProps()}>
        {isOpen &&
          items.map((item, index) => (
            <li key={index} {...getItemProps({ item, index })}>
              {item.label}
            </li>
          ))
        }
      </ul>
    </div>
  );
}
```

**Lines of code**: 25  
**Styling**: Manual

#### After (@smilodon)

```tsx
import { NativeSelect } from '@smilodon/react';

function Select({ items }) {
  return <NativeSelect items={items} />;
}
```

**Lines of code**: 3 ✅  
**Styling**: Built-in ✅

### Migration Steps

#### Step 1: Replace hooks

```diff
-const {
-  isOpen,
-  selectedItem,
-  getToggleButtonProps,
-  getMenuProps,
-  getItemProps
-} = useSelect({ items });
+// No hooks needed!
```

#### Step 2: Replace JSX

```diff
-<div>
-  <button {...getToggleButtonProps()}>...</button>
-  <ul {...getMenuProps()}>
-    {items.map((item, index) => (
-      <li {...getItemProps({ item, index })}>...</li>
-    ))}
-  </ul>
-</div>
+<NativeSelect items={items} />
```

#### Step 3: Handle state changes

```diff
-const {
-  selectedItem,
-  selectItem
-} = useSelect({
-  items,
-  onSelectedItemChange: ({ selectedItem }) => {
-    console.log(selectedItem);
-  }
-});
+<NativeSelect
+  items={items}
+  onSelect={({ items }) => console.log(items[0])}
+/>
```

---

## From HeadlessUI

### Why Migrate?

| HeadlessUI | @smilodon |
|------------|----------------|
| Tailwind-focused | **Framework-agnostic** ✅ |
| No virtualization | **Built-in virtualizer** ✅ |
| Manual positioning | **Auto positioning** ✅ |

### Code Comparison

#### Before (HeadlessUI + React)

```tsx
import { Listbox } from '@headlessui/react';
import { useState } from 'react';

function Select({ items }) {
  const [selected, setSelected] = useState(items[0]);
  
  return (
    <Listbox value={selected} onChange={setSelected}>
      <Listbox.Button>{selected.label}</Listbox.Button>
      <Listbox.Options>
        {items.map((item) => (
          <Listbox.Option key={item.id} value={item}>
            {item.label}
          </Listbox.Option>
        ))}
      </Listbox.Options>
    </Listbox>
  );
}
```

#### After (@smilodon)

```tsx
import { NativeSelect } from '@smilodon/react';

function Select({ items }) {
  const [selectedIndices, setSelectedIndices] = useState([0]);
  
  return (
    <NativeSelect
      items={items}
      selectedIndices={selectedIndices}
      onSelect={({ indices }) => setSelectedIndices(indices)}
    />
  );
}
```

### Migration Steps

#### Step 1: Replace imports

```diff
-import { Listbox } from '@headlessui/react';
+import { NativeSelect } from '@smilodon/react';
```

#### Step 2: Replace component structure

```diff
-<Listbox value={selected} onChange={setSelected}>
-  <Listbox.Button>...</Listbox.Button>
-  <Listbox.Options>
-    {items.map(...)}
-  </Listbox.Options>
-</Listbox>
+<NativeSelect
+  items={items}
+  selectedIndices={selectedIndices}
+  onSelect={({ indices }) => setSelectedIndices(indices)}
+/>
```

#### Step 3: Update state management

```diff
-const [selected, setSelected] = useState(items[0]);
-value={selected}
-onChange={setSelected}
+const [selectedIndices, setSelectedIndices] = useState([0]);
+selectedIndices={selectedIndices}
+onSelect={({ indices }) => setSelectedIndices(indices)}
```

---

## Feature Comparison

### Complete Feature Matrix

| Feature | React Select | Downshift | HeadlessUI | Floating UI | @smilodon |
|---------|--------------|-----------|------------|-------------|----------------|
| **Bundle Size (gzipped)** | not re-measured here | not re-measured here | not re-measured here | not re-measured here | see bundle-size report |
| **Virtualization** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **CSP-safe workers** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Shadow DOM** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Multi-select** | ✅ | ✅ | ✅ | Manual | ✅ |
| **Keyboard Nav** | ✅ | ✅ | ✅ | Manual | ✅ |
| **Type-ahead** | ✅ | ✅ | ❌ | Manual | ✅ |
| **Portal Mode** | ✅ | Manual | ✅ | ✅ | ✅ |
| **Auto Position** | ✅ | ❌ | ❌ | ✅ | ✅ |
| **Web Workers (static, CSP-safe)** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Telemetry** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **React Adapter** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Vue Adapter** | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Svelte Adapter** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Vanilla JS** | ❌ | ❌ | ❌ | ✅ | ✅ |

### Performance Comparison

No current, reproducible cross-library benchmark exists for this table.
Earlier numbers (such as "tested with 10,000 items on M1 MacBook Pro") were not
reproduced by the current harness and have been removed. Measure the
alternatives in your own application with your own data; see
[`PERFORMANCE-RUNBOOK.md`](./PERFORMANCE-RUNBOOK.md) for the repeatable
Smilodon-only procedure.

---

## Bundle Size Comparison

### Real-World Bundle Sizes

No verified comparison figures are maintained in this guide. Third-party
package sizes depend on version, bundler, entry point and shared dependencies.
Measure the actual output:

```bash
# Smilodon workspace (all published packages)
npm run build && node scripts/measure-bundle-sizes.mjs

# Your own app bundle (example: Vite)
npx vite build --mode production
```

### Tree-Shaking

Smilodon ESM entry points are tree-shakeable, but **exact per-feature byte
deltas are not tracked in this guide**. Measure the effect in your own bundle:

```typescript
import { NativeSelect } from '@smilodon/react';           // baseline
import { WorkerManager } from '@smilodon/core';          // + worker manager
import { setHTMLSanitizer } from '@smilodon/core';       // + sanitizer hook
import { getTelemetry } from '@smilodon/core';           // + telemetry
```

---


## Migration Checklist

### Pre-Migration

- [ ] Audit current usage patterns
- [ ] Identify custom features needed
- [ ] Review bundle size impact
- [ ] Check CSP requirements
- [ ] List performance issues

### During Migration

- [ ] Install `@smilodon` packages
- [ ] Replace imports
- [ ] Update component usage
- [ ] Transform data structures
- [ ] Update event handlers
- [ ] Migrate custom styling
- [ ] Test keyboard navigation
- [ ] Test screen readers
- [ ] Verify performance

### Post-Migration

- [ ] Remove old dependencies
- [ ] Update bundle size metrics
- [ ] Monitor performance
- [ ] Gather user feedback
- [ ] Document custom patterns
- [ ] Update tests

---

## Getting Help

### Common Migration Issues

**Q: How do I replicate custom option rendering?**  
A: Use `optionTemplate` prop with HTML template string.

**Q: What about async data loading?**  
A: Use React state/effects or Vue composables to fetch and set items.

**Q: Can I keep my custom styling?**  
A: Yes! Use CSS custom properties or global CSS.

**Q: How do I handle form integration?**  
A: Use controlled `selectedIndices` prop + hidden input.

**Q: What about TypeScript types?**  
A: Fully typed! Import from `@smilodon/react` (or vue/svelte/angular).

**Q: Does it work with Angular?**  
A: Yes! Install `@smilodon/angular` for first-class Angular support with full TypeScript types.

### Support Resources

- 📖 [Getting Started](./GETTING-STARTED.md)
- 📘 [API Reference](./API-REFERENCE.md)
- 💬 [GitHub Discussions](https://github.com/navidrezadoost/Smilodon/discussions)
- 🐛 [GitHub Issues](https://github.com/navidrezadoost/Smilodon/issues)

---


**Ready to migrate?** Follow the steps above or [ask for help](https://github.com/navidrezadoost/Smilodon/discussions)!
