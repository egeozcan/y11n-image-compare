/**
 * `<y11n-compare-panel>` in a real browser (flexible-layout plan §3, milestone 3a): regions attached
 * to panels in an app shell still drive the comparison, focus survives retargeting with and without
 * `moveBefore`, and `inspector-placement` renders where it says.
 */
import { expect, test, type Page } from '@playwright/test';
import { makeImages } from './helpers';

type Opts = { noMoveBefore?: boolean; defer?: boolean };

/** Dynamic import of a dev-server module inside the page (a variable keeps tsc from resolving it) */
const MODULES = { index: '/src/index.ts', panel: '/src/panel.ts' };

async function open(page: Page, opts: Opts = {}): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const q = new URLSearchParams();
  if (opts.noMoveBefore) q.set('no-move-before', '1');
  if (opts.defer) q.set('defer', '1');
  await page.goto(`/tests/e2e/fixtures/panels.html?${q}`);
  await page.waitForFunction(() => (window as unknown as { fixtureReady?: boolean }).fixtureReady === true);
  if (opts.defer) return;
  const srcs = await makeImages(page, [
    { w: 320, h: 240, draw: "ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, w, h);" },
    { w: 320, h: 240, draw: "ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, w, h);" },
  ]);
  await page.evaluate((srcs) => {
    const cmp = document.getElementById('cmp') as HTMLElement & { images: unknown };
    cmp.images = srcs.map((src, i) => ({ src, alt: `Image ${i + 1}`, label: `Image ${i + 1}` }));
  }, srcs);
}

/** Adds a panel for `cmp` to the given container; returns nothing (query it by `data-test`) */
async function addPanel(page: Page, container: string, region: string, name = region, attrs: Record<string, string> = {}) {
  await page.evaluate(
    ({ container, region, name, attrs }) => {
      const p = document.createElement('y11n-compare-panel');
      p.setAttribute('for', 'cmp');
      p.setAttribute('region', region);
      p.dataset['test'] = name;
      for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
      document.getElementById(container)!.append(p);
    },
    { container, region, name, attrs },
  );
}

const panel = (page: Page, name: string) => page.locator(`[data-test="${name}"]`);

/** Name of the focused element across shadow roots (deepest active element) */
async function focused(page: Page): Promise<{ label: string; host: string | null; focusVisible: boolean }> {
  return page.evaluate(() => {
    let el: Element | null = document.activeElement;
    let host: string | null = null;
    while (el?.shadowRoot?.activeElement) {
      host = (el as HTMLElement).dataset['test'] ?? el.localName;
      el = el.shadowRoot.activeElement;
    }
    return {
      label: el ? (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() : '',
      host,
      focusVisible: el ? el.matches(':focus-visible') : false,
    };
  });
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test.describe('regions in panels drive the comparison', () => {
  test('toolbar, controls, inspector and status in an app shell: mode switch, zoom, inspector offset', async ({ page }) => {
    const errors = collectErrors(page);
    await open(page);
    await addPanel(page, 'header', 'toolbar');
    await addPanel(page, 'footer', 'controls');
    await addPanel(page, 'sidebar', 'inspector');
    await addPanel(page, 'footer', 'status');
    await expect(page.locator('#cmp')).toHaveJSProperty('detachedRegions', ['toolbar', 'controls', 'inspector', 'status-bar']);
    for (const name of ['toolbar', 'controls', 'inspector', 'status']) {
      await expect(panel(page, name)).toHaveAttribute('y11n-state', /\battached\b/);
      await expect(panel(page, name)).toBeVisible();
    }

    // Mode switch from the header panel
    await panel(page, 'toolbar').getByRole('button', { name: 'Fade' }).click();
    await expect(page.locator('#cmp')).toHaveJSProperty('mode', 'fade');
    // The Fade options appear in the footer panel
    const slider = panel(page, 'controls').getByRole('slider', { name: /fade/i });
    await expect(slider).toBeVisible();

    // Zoom from the header panel
    const views: number[] = [];
    await page.exposeFunction('recordView', (z: number) => views.push(z));
    await page.evaluate(() =>
      document.getElementById('cmp')!.addEventListener('y11n-view-change', (e) =>
        (window as unknown as { recordView(z: number): void }).recordView((e as CustomEvent<{ zoom: number }>).detail.zoom),
      ),
    );
    await panel(page, 'toolbar').getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(() => views.length).toBeGreaterThan(0);
    await expect(panel(page, 'toolbar').locator('[data-action="zoom-toggle"]')).not.toHaveText('Fit');

    // The detached inspector is shown without a Transform & Align button
    await expect(panel(page, 'toolbar').getByRole('button', { name: /Transform & Align/ })).toBeHidden();
    const offsetX = panel(page, 'inspector').getByRole('spinbutton', { name: /^X/ }).first();
    await expect(offsetX).toBeVisible();
    const transforms: unknown[] = [];
    await page.exposeFunction('recordTransform', (d: unknown) => transforms.push(d));
    await page.evaluate(() =>
      document.getElementById('cmp')!.addEventListener('y11n-transform-change', (e) =>
        (window as unknown as { recordTransform(d: unknown): void }).recordTransform((e as CustomEvent).detail),
      ),
    );
    await offsetX.fill('12');
    await offsetX.press('Enter');
    await expect.poll(() => transforms.length).toBeGreaterThan(0);
    const last = transforms.at(-1) as { offsets: Record<number, { x: number; y: number }> };
    expect(Object.values(last.offsets).some((o) => o.x === 12)).toBe(true);

    // Panels take the component styles: the active mode button is styled as in place
    const pressedBg = await panel(page, 'toolbar')
      .getByRole('button', { name: 'Fade' })
      .evaluate((b) => getComputedStyle(b).backgroundColor);
    expect(pressedBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(errors).toEqual([]);
  });

  test('a waiting panel takes no space; an attached inspector panel fills a wide container with no 760px cap', async ({ page }) => {
    await open(page);
    await addPanel(page, 'wide', 'inspector');
    await addPanel(page, 'wide', 'inspector', 'second');
    await expect(panel(page, 'second')).toHaveAttribute('y11n-state', 'waiting');
    // Before any target styles it, the boot sheet hides the frame: the panel is 0px tall
    expect(await panel(page, 'second').evaluate((p) => p.getBoundingClientRect().height)).toBe(0);
    const box = await panel(page, 'inspector').evaluate((p) => {
      const ins = p.shadowRoot!.querySelector<HTMLElement>('.inspector')!;
      return { panel: p.getBoundingClientRect().width, inspector: ins.getBoundingClientRect().width, max: getComputedStyle(ins).maxHeight };
    });
    expect(box.panel).toBe(1400);
    expect(box.inspector).toBeGreaterThan(1390);
    expect(box.max).toBe('none');
  });
});

for (const noMoveBefore of [false, true]) {
  test.describe(`focus across a retarget (${noMoveBefore ? 'insertBefore + re-focus' : 'moveBefore'})`, () => {
    // WebKit has no moveBefore: it always takes the insertBefore path (the other describe)
    if (!noMoveBefore) test.skip(({ browserName }) => browserName === 'webkit', 'WebKit has no moveBefore');
    test('a keyboard-focused control keeps focus and :focus-visible when its region moves to another panel', async ({ page }) => {
      const errors = collectErrors(page);
      await open(page, { noMoveBefore });
      const hasMoveBefore = await page.evaluate(() => typeof (Element.prototype as unknown as { moveBefore?: unknown }).moveBefore === 'function');
      expect(hasMoveBefore).toBe(!noMoveBefore);
      await addPanel(page, 'header', 'view-controls', 'a');
      await addPanel(page, 'footer', 'view-controls', 'b');
      await panel(page, 'a').getByRole('button', { name: 'Reset' }).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      expect(await focused(page)).toEqual({ label: 'Reset', host: 'a', focusVisible: true });

      const events: string[] = [];
      await page.exposeFunction('recordEvent', (t: string) => events.push(t));
      await page.evaluate(() => {
        const cmp = document.getElementById('cmp')!;
        for (const t of ['y11n-mode-change', 'y11n-view-change', 'y11n-transform-change', 'y11n-selection-change']) {
          cmp.addEventListener(t, () => (window as unknown as { recordEvent(t: string): void }).recordEvent(t));
        }
        (document.querySelector('[data-test="a"]') as HTMLElement & { inactive: boolean }).inactive = true;
      });
      await expect(panel(page, 'b')).toHaveAttribute('y11n-state', /\battached\b/);
      expect(await focused(page)).toEqual({ label: 'Reset', host: 'b', focusVisible: true });
      expect(events).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('an offset draft survives the inspector moving between panels', async ({ page }) => {
      const errors = collectErrors(page);
      await open(page, { noMoveBefore });
      await addPanel(page, 'sidebar', 'inspector', 'a');
      await addPanel(page, 'footer', 'inspector', 'b');
      const input = panel(page, 'a').getByRole('spinbutton', { name: /^X/ }).first();
      await input.click();
      await input.press('ControlOrMeta+a');
      await page.keyboard.type('7');
      const events: string[] = [];
      await page.exposeFunction('recordEvent', (t: string) => events.push(t));
      await page.evaluate(() => {
        const cmp = document.getElementById('cmp')!;
        for (const t of ['y11n-transform-change', 'y11n-warning']) {
          cmp.addEventListener(t, () => (window as unknown as { recordEvent(t: string): void }).recordEvent(t));
        }
        (document.querySelector('[data-test="a"]') as HTMLElement & { inactive: boolean }).inactive = true;
      });
      await expect(panel(page, 'b')).toHaveAttribute('y11n-state', /\battached\b/);
      const moved = panel(page, 'b').getByRole('spinbutton', { name: /^X/ }).first();
      await expect(moved).toHaveValue('7');
      await expect(moved).toBeFocused();
      expect(events).toEqual([]);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('lifecycle in a real browser', () => {
  test('properties set before the panel is defined are applied when it upgrades', async ({ page }) => {
    await open(page, { defer: true });
    await page.evaluate(async (m) => {
      await import(m.index);
      const cmp = document.getElementById('cmp')!;
      const p = document.createElement('y11n-compare-panel') as unknown as HTMLElement & Record<string, unknown>;
      p['target'] = cmp;
      p['region'] = 'controls';
      p.dataset['test'] = 'lazy';
      document.getElementById('footer')!.append(p);
      await import(m.panel);
    }, MODULES);
    await expect(panel(page, 'lazy')).toHaveAttribute('y11n-state', /\battached\b/);
    await expect(page.locator('#cmp')).toHaveJSProperty('detachedRegions', ['controls']);
  });

  test('a panel connected before its comparison is defined attaches once it is', async ({ page }) => {
    await open(page, { defer: true });
    await page.evaluate(async (m) => {
      await import(m.panel);
      const p = document.createElement('y11n-compare-panel');
      p.setAttribute('for', 'cmp');
      p.setAttribute('region', 'status');
      p.dataset['test'] = 'early';
      document.getElementById('footer')!.append(p);
    }, MODULES);
    await expect(panel(page, 'early')).toHaveAttribute('y11n-state', 'waiting');
    await page.evaluate((m) => import(m.index), MODULES);
    await expect(panel(page, 'early')).toHaveAttribute('y11n-state', /\battached\b/);
    await expect(page.locator('#cmp')).toHaveJSProperty('detachedRegions', ['status-bar']);
  });

  test('a holding panel moved with moveBefore keeps its region and focus', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit has no moveBefore');
    await open(page);
    await addPanel(page, 'header', 'mode-switcher', 'mover');
    await addPanel(page, 'footer', 'mode-switcher', 'waiter');
    await panel(page, 'mover').getByRole('button', { name: 'Wipe' }).focus();
    await page.evaluate(() => {
      const p = document.querySelector('[data-test="mover"]')!;
      (document.getElementById('sidebar') as unknown as { moveBefore(n: Node, r: Node | null): void }).moveBefore(p, null);
    });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
    await expect(panel(page, 'mover')).toHaveAttribute('y11n-state', /\battached\b/);
    await expect(panel(page, 'waiter')).toHaveAttribute('y11n-state', 'waiting');
    expect((await focused(page)).label).toBe('Wipe');
  });
});

test.describe('inspector-placement', () => {
  async function geometry(page: Page, width: number, placement: string | null) {
    await page.evaluate(
      ({ width, placement }) => {
        const cmp = document.getElementById('cmp')!;
        cmp.style.flex = 'none';
        cmp.style.inlineSize = `${width}px`;
        if (placement === null) cmp.removeAttribute('inspector-placement');
        else cmp.setAttribute('inspector-placement', placement);
        const btn = cmp.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
      },
      { width, placement },
    );
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      const stage = s.querySelector('.stage-shell')!.getBoundingClientRect();
      const ins = s.querySelector<HTMLElement>('.inspector')!;
      const r = ins.getBoundingClientRect();
      const cs = getComputedStyle(ins);
      const ws = s.querySelector('.workspace')!;
      return {
        order: [...ws.children].map((c) => (c === ins ? 'inspector' : 'stage')),
        side: r.left >= stage.right - 1 ? 'right' : r.right <= stage.left + 1 ? 'left' : r.top >= stage.bottom - 1 ? 'below' : 'other',
        width: Math.round(r.width),
        borderLeft: cs.borderLeftWidth,
        borderRight: cs.borderRightWidth,
        display: cs.display,
      };
    });
  }

  test('end, start and bottom render where they say; auto is unchanged', async ({ page }) => {
    await open(page);
    expect(await geometry(page, 1000, null)).toMatchObject({ order: ['stage', 'inspector'], side: 'right', width: 304, borderLeft: '1px' });
    expect(await geometry(page, 600, null)).toMatchObject({ side: 'below', display: 'grid' });

    expect(await geometry(page, 1000, 'end')).toMatchObject({ order: ['stage', 'inspector'], side: 'right', width: 304, borderLeft: '1px' });
    // Docked from 520px, as a single column (not the stacked 2-column grid)
    expect(await geometry(page, 600, 'end')).toMatchObject({ side: 'right', display: 'flex', width: 304 });
    expect(await geometry(page, 480, 'end')).toMatchObject({ side: 'below' });

    expect(await geometry(page, 1000, 'start')).toMatchObject({ order: ['inspector', 'stage'], side: 'left', width: 304, borderRight: '1px', borderLeft: '0px' });
    expect(await geometry(page, 600, 'start')).toMatchObject({ order: ['inspector', 'stage'], side: 'left' });

    expect(await geometry(page, 1000, 'bottom')).toMatchObject({ order: ['stage', 'inspector'], side: 'below', borderLeft: '0px' });
    expect((await geometry(page, 1000, 'bottom')).width).toBeGreaterThan(900);

    // RTL: end docks at the inline end (left), with the logical border on its inline-start (right)
    await page.evaluate(() => document.getElementById('cmp')!.setAttribute('dir', 'rtl'));
    expect(await geometry(page, 1000, 'end')).toMatchObject({ side: 'left', borderRight: '1px', borderLeft: '0px' });
  });

  test('switching to start keeps focus on the focused inspector control', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      s.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    });
    const anchor = page.locator('#cmp').getByRole('button', { name: /center/i }).first();
    await anchor.focus();
    const before = await focused(page);
    await page.evaluate(() => document.getElementById('cmp')!.setAttribute('inspector-placement', 'start'));
    expect(await focused(page)).toEqual(before);
  });
});
