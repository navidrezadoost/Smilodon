import { expect, test } from '@playwright/test';

const demo = process.env.SMILODON_E2E_BASE_URL ?? 'http://localhost:5173/vanilla-demo.html';

test.describe('grouped and loading-state styling @vanilla', () => {
  test('keeps sticky groups above default options and applies tokens to custom roots in RTL', async ({ page }) => {
    await page.goto(demo);
    const select = await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const node = document.createElement('enhanced-select') as any;
      node.id = 'group-style-audit';
      document.body.append(node);
      node.updateConfig({
        direction: 'rtl',
        styles: {
          groupHeader: { position: 'sticky', top: '3px', zIndex: 180 },
          option: { zIndex: 20 },
        },
      });
      node.optionRenderer = (item: { label: string }) => {
        const option = document.createElement('div');
        option.textContent = item.label;
        return option;
      };
      node.groupHeaderRenderer = (group: { label: string }) => {
        const header = document.createElement('div');
        header.textContent = group.label;
        return header;
      };
      node.setGroupedItems([{ label: 'Products', options: [
        { value: 'one', label: 'First product' },
        { value: 'two', label: 'Second product' },
      ] }]);
      node.open();
      return node.id;
    });

    const host = page.locator(`#${select}`);
    const header = host.locator('[part="group-header"]');
    const option = host.locator('[part="option"]').first();
    await expect(header).toBeVisible();
    await expect.poll(() => header.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.position, style.top, style.zIndex, style.direction];
    })).toEqual(['sticky', '3px', '180', 'rtl']);
    await expect.poll(() => option.evaluate((element) => getComputedStyle(element).zIndex)).toBe('20');

    const defaultSelect = await page.evaluate(async () => {
      const node = document.createElement('enhanced-select') as any;
      node.id = 'group-style-default';
      document.body.append(node);
      node.updateConfig({ styles: { option: { zIndex: 9 } } });
      node.setGroupedItems([{ label: 'Default group', options: [{ value: 'x', label: 'Default option' }] }]);
      node.open();
      const plain = document.createElement('enhanced-select') as any;
      plain.id = 'group-style-ungrouped';
      document.body.append(plain);
      plain.setItems([{ value: 'plain', label: 'Plain option' }]);
      plain.open();
      return { grouped: node.id, plain: plain.id };
    });
    const defaultHeader = page.locator(`#${defaultSelect.grouped} [part="group-header"]`);
    await expect.poll(() => defaultHeader.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.position, style.zIndex];
    })).toEqual(['sticky', '100']);
    await expect.poll(() => page.locator(`#${defaultSelect.grouped} select-option`).evaluate((element) => getComputedStyle(element).zIndex)).toBe('9');
    await expect(page.locator(`#${defaultSelect.plain} [part="group-header"]`)).toHaveCount(0);
  });

  test('renders searching as a live status with independently styleable spinner and message', async ({ page }) => {
    await page.goto(demo);
    const id = await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const node = document.createElement('enhanced-select') as any;
      node.id = 'search-loading-style-audit';
      document.body.append(node);
      node.updateConfig({
        searchingMessage: 'Searching the catalog…',
        styles: {
          loader: { padding: '7px', color: 'rgb(12, 34, 56)', gap: '5px' },
          classNames: { loader: 'audit-loader' },
        },
      });
      node.setItems([{ value: 'one', label: 'One' }]);
      node.open();
      // Hold the real renderer in its pending-search state to inspect the
      // exposed visual and accessibility hooks in a browser.
      node._state.isSearching = true;
      node._renderOptions();
      return node.id;
    });

    const searching = page.locator(`#${id} [part~="searching"]`);
    const spinner = page.locator(`#${id} [part="searching-spinner"]`);
    const message = page.locator(`#${id} [part="searching-message"]`);
    await expect(searching).toHaveAttribute('role', 'status');
    await expect(searching).toHaveAttribute('aria-live', 'polite');
    await expect(searching).toHaveClass(/audit-loader/);
    await expect(message).toHaveText('Searching the catalog…');
    await expect(spinner).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => searching.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.padding, style.color, style.gap];
    })).toEqual(['7px', 'rgb(12, 34, 56)', '5px']);
    await expect.poll(() => spinner.evaluate((element) => getComputedStyle(element).width)).toBe('24px');

    await page.evaluate((selectId) => {
      const node = document.getElementById(selectId) as any;
      node.updateConfig({ styles: {
        loader: { padding: '11px', color: 'rgb(4, 5, 6)' },
        classNames: { loader: 'runtime-loader' },
      } });
    }, id);
    await expect(searching).toHaveClass(/runtime-loader/);
    await expect(searching).not.toHaveClass(/audit-loader/);
    await expect.poll(() => searching.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.padding, style.color];
    })).toEqual(['11px', 'rgb(4, 5, 6)']);
  });

  test('preserves busy-bucket parts, loading content, empty results, and status accessibility', async ({ page }) => {
    await page.goto(demo);
    // Opening a select closes any other open select (single open popup per
    // document), so the busy select is created and opened on its own and its
    // assertions run before the empty select is brought into existence.
    const busyId = await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const busy = document.createElement('enhanced-select') as any;
      busy.id = 'busy-style-audit';
      busy.innerHTML = '<span slot="loading-content">Additional loading detail</span>';
      document.body.append(busy);
      busy.updateConfig({ busyBucket: { enabled: true }, styles: { loader: { gap: '6px', padding: '8px' } } });
      busy.setItems([{ value: 'one', label: 'One' }]);
      busy.open();
      busy._setBusy(true);
      return busy.id;
    });

    const host = page.locator(`#${busyId}`);
    const bucket = host.locator('[part="loading"]');
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(bucket).toHaveAttribute('role', 'status');
    await expect(bucket).toHaveAttribute('aria-live', 'polite');
    await expect(bucket.locator('[part="loading-spinner"]')).toBeVisible();
    await expect(bucket.locator('[part="loading-message"]')).toHaveText('Loading...');
    await expect(host.locator('[slot="loading-content"]')).toHaveText('Additional loading detail');
    await expect.poll(() => bucket.evaluate((element) => getComputedStyle(element).gap)).toBe('6px');

    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(bucket).toBeVisible();
    await expect(bucket.locator('[part="loading-spinner"]')).toHaveAttribute('aria-hidden', 'true');

    // Opening the empty select closes the busy select (single open popup per
    // document), so it is created only after the busy-bucket assertions above
    // have completed.
    const emptyId = await page.evaluate(async () => {
      const empty = document.createElement('enhanced-select') as any;
      empty.id = 'empty-style-audit';
      document.body.append(empty);
      empty.setItems([]);
      empty.open();
      return empty.id;
    });
    await expect(page.locator(`#${emptyId} .empty-state`)).toContainText('No options available');
  });

  test('exposes the manual load-more action and keeps the automatic sentinel invisible and functional', async ({ page }) => {
    await page.addInitScript(() => {
      const observers: Array<{ target?: Element; trigger: () => void }> = [];
      (window as Window & { __auditObservers?: typeof observers }).__auditObservers = observers;
      class ControlledIntersectionObserver {
        private callback: IntersectionObserverCallback;
        target?: Element;
        constructor(callback: IntersectionObserverCallback) {
          this.callback = callback;
          observers.push(this);
        }
        observe(target: Element) { this.target = target; }
        unobserve() {}
        disconnect() {}
        trigger() {
          if (!this.target) return;
          this.callback([{ target: this.target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
      }
      window.IntersectionObserver = ControlledIntersectionObserver as unknown as typeof IntersectionObserver;
    });
    await page.goto(demo);
    // Opening a select closes any other open select (single open popup per
    // document), so each select is created, opened, and inspected on its own.
    // Opening both before asserting left the first one mid-close-animation,
    // which made the visibility assertions race the exit animation.
    await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const items = Array.from({ length: 20 }, (_, index) => ({ value: `${index}`, label: `Product ${index}` }));
      const manual = document.createElement('enhanced-select') as any;
      manual.id = 'load-more-style-manual';
      document.body.append(manual);
      manual.updateConfig({ loadMore: { enabled: true, itemsPerLoad: 2, label: 'Fetch next products' } });
      manual.setItems(items);
      manual.open();
    });

    const manual = page.locator('#load-more-style-manual');
    const manualContainer = manual.locator('[part="load-more-container"]');
    const button = manualContainer.locator('[part="load-more-button"]');
    await expect(manual).toHaveAttribute('data-open', 'true');
    await expect(manualContainer).toBeVisible();
    await expect(button).toHaveText('Fetch next products');
    await expect(button).toBeVisible();
    await expect.poll(() => button.evaluate((element) => (element as HTMLButtonElement).tabIndex)).toBe(0);

    await page.evaluate(async () => {
      const items = Array.from({ length: 20 }, (_, index) => ({ value: `${index}`, label: `Product ${index}` }));
      const automatic = document.createElement('enhanced-select') as any;
      automatic.id = 'load-more-style-auto';
      document.body.append(automatic);
      automatic.updateConfig({ infiniteScroll: { enabled: true, pageSize: 2 } });
      automatic.setItems(items);
      automatic.open();
    });

    const host = page.locator('#load-more-style-auto');
    await expect(host).toHaveAttribute('data-open', 'true');
    const container = host.locator('[part="load-more-container"]');
    const sentinel = container.locator('.infinite-scroll-sentinel');
    await expect(container).toBeVisible();
    await expect(sentinel).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => sentinel.evaluate((element) => getComputedStyle(element).opacity)).toBe('0');
    await expect.poll(() => host.evaluate((node: any) => node._intersectionObserver !== undefined)).toBe(true);

    await page.evaluate(() => {
      const observers = (window as Window & { __auditObservers?: Array<{ target?: Element; trigger: () => void }> }).__auditObservers ?? [];
      const observer = observers.find((candidate) => candidate.target?.matches('.infinite-scroll-sentinel'));
      observer?.trigger();
    });
    await expect.poll(() => host.evaluate((node: any) => node._state.currentPage)).toBe(2);
  });
});
