/**
 * Milestone 3b in Chromium (flexible-layout plan §3.4–§3.8, §6): Help opened from a detached
 * toolbar, announcements across roots, `dir` / `lang` mirroring, custom properties carried over to
 * panels, and edge cases 10, 16, 17, 18, 28, 32, 34 and 37.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  announced,
  collectErrors,
  focused,
  openPanels,
  panelLocator as panel,
  spyAnnouncer,
} from './panels-helpers';

const cmp = (page: Page) => page.locator('#cmp');

/** The panel's carried-over sheet (the last adopted sheet when it is the one-rule `:host` copy) */
const carried = (page: Page, name: string) =>
  panel(page, name).evaluate((p) => {
    const last = p.shadowRoot!.adoptedStyleSheets.at(-1);
    const text = last && last.cssRules.length === 1 ? last.cssRules[0]!.cssText : '';
    return text.startsWith(':host') && text.includes('--y11n-') ? text : '';
  });

async function setInactive(page: Page, name: string, value: boolean): Promise<void> {
  await page.evaluate(
    ({ name, value }) => {
      (document.querySelector(`[data-test="${name}"]`) as HTMLElement & { inactive: boolean }).inactive = value;
    },
    { name, value },
  );
}

test.describe('Help opened from a detached toolbar (edge case 10)', () => {
  test('Escape returns focus to the panel\'s Help button', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    const help = panel(page, 'toolbar').getByRole('button', { name: 'Keyboard shortcuts and help' });
    await help.focus();
    await page.keyboard.press('Enter');
    const dialog = cmp(page).locator('[data-ref="shortcuts-dialog"]');
    await expect(dialog).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    const f = await focused(page);
    expect(f).toMatchObject({ label: 'Keyboard shortcuts and help', host: 'toolbar', visible: true });
    expect(errors).toEqual([]);
  });

  test('the panel removed while Help is open: focus lands on a visible control of the comparison', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    await panel(page, 'toolbar').getByRole('button', { name: 'Keyboard shortcuts and help' }).click();
    const dialog = cmp(page).locator('[data-ref="shortcuts-dialog"]');
    await expect(dialog).toHaveAttribute('open', '');
    await page.evaluate(() => document.querySelector('[data-test="toolbar"]')!.remove());
    await expect(cmp(page)).toHaveJSProperty('detachedRegions', []);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    const f = await focused(page);
    expect(f.visible).toBe(true);
    expect(f.host).toBe('y11n-image-compare');
    expect(errors).toEqual([]);
  });

  test('a framework moves the comparison while Help is open: focus returns to the panel\'s Help button', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    await panel(page, 'toolbar').getByRole('button', { name: 'Keyboard shortcuts and help' }).click();
    const dialog = cmp(page).locator('[data-ref="shortcuts-dialog"]');
    await expect(dialog).toHaveAttribute('open', '');
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      el.parentElement!.insertBefore(el, el.parentElement!.firstChild);
    });
    await expect(dialog).not.toHaveAttribute('open', '');
    // Regions stay attached (deferred release), focus is where the user was
    await expect(cmp(page)).toHaveJSProperty('detachedRegions', ['toolbar']);
    expect(await focused(page)).toMatchObject({ label: 'Keyboard shortcuts and help', host: 'toolbar' });
    expect(errors).toEqual([]);
  });

  test('in place, the same move still closes Help without restoring focus (unchanged)', async ({ page }) => {
    await openPanels(page);
    await cmp(page).getByRole('button', { name: 'Keyboard shortcuts and help' }).click();
    const dialog = cmp(page).locator('[data-ref="shortcuts-dialog"]');
    await expect(dialog).toHaveAttribute('open', '');
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      el.parentElement!.insertBefore(el, el.parentElement!.firstChild);
    });
    await expect(dialog).not.toHaveAttribute('open', '');
    expect((await focused(page)).host).toBeNull();
  });
});

test.describe('announcements across roots', () => {
  test('Transform and Align opened from a detached toolbar beside a docked inspector; no aria-controls', async ({ page }) => {
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    await spyAnnouncer(page);
    const btn = panel(page, 'toolbar').locator('[data-action="toggle-inspector"]');
    await expect(btn).not.toHaveAttribute('aria-controls', /.*/);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    // Focus stays on the button (a disclosure)
    expect((await focused(page)).host).toBe('toolbar');
    // The comparison is 960px wide here: the inspector docks beside the stage
    expect(await announced(page)).toEqual(['Transform and Align opened beside the image']);
  });

  test('opened below the image when stacked', async ({ page }) => {
    await openPanels(page);
    await page.evaluate(() => document.getElementById('cmp')!.setAttribute('inspector-placement', 'bottom'));
    await addPanel(page, 'header', 'view-controls');
    await spyAnnouncer(page);
    await panel(page, 'view-controls').locator('[data-action="toggle-inspector"]').click();
    expect(await announced(page)).toEqual(['Transform and Align opened below the image']);
  });

  test('mode options elsewhere: the mode announcement names the prefixed mode bar; in place no suffix and no extras', async ({ page }) => {
    await openPanels(page);
    await page.evaluate(() => document.getElementById('cmp')!.setAttribute('label', 'Homepage redesign'));
    await spyAnnouncer(page);
    await cmp(page).getByRole('button', { name: 'Fade' }).click();
    expect(await announced(page)).toEqual(['Mode switched to fade']);
    await addPanel(page, 'sidebar', 'controls');
    await spyAnnouncer(page);
    await cmp(page).getByRole('button', { name: 'Wipe' }).click();
    expect(await announced(page)).toEqual(['Mode switched to wipe. Options in Homepage redesign: Mode options.']);
    await expect(panel(page, 'controls').getByRole('group', { name: 'Homepage redesign: Mode options' })).toBeVisible();
  });
});

test.describe('dir and lang follow the comparison', () => {
  test('an RTL comparison in an LTR app: the panel frame is rtl and the Fade slider keys move as in place', async ({ page }) => {
    await openPanels(page);
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      el.setAttribute('dir', 'rtl');
      el.setAttribute('lang', 'ar');
      (el as HTMLElement & { mode: string }).mode = 'fade';
    });
    const slider = (root: ReturnType<typeof cmp>) => root.locator('[data-ref="fade-slider"]');
    const step = async (root: ReturnType<typeof cmp>): Promise<number> => {
      const s = slider(root);
      await s.evaluate((n: HTMLInputElement) => {
        n.value = '50';
        n.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await s.focus();
      await page.keyboard.press('ArrowRight');
      return Number(await s.inputValue()) - 50;
    };
    const inPlace = await step(cmp(page));
    await addPanel(page, 'header', 'controls');
    const frame = panel(page, 'controls').locator('.root.panel');
    await expect(frame).toHaveAttribute('dir', 'rtl');
    await expect(frame).toHaveAttribute('lang', 'ar');
    const detached = await step(panel(page, 'controls'));
    expect(inPlace).not.toBe(0);
    expect(detached).toBe(inPlace);
    // Attribute changes on the comparison or its ancestors follow
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      el.removeAttribute('dir');
      el.removeAttribute('lang');
      document.querySelector('main')!.setAttribute('lang', 'tr');
    });
    await expect(frame).toHaveAttribute('dir', 'ltr');
    await expect(frame).toHaveAttribute('lang', 'tr');
  });
});

test.describe('custom properties follow the region (§3.4)', () => {
  const accentOf = (page: Page, name: string) =>
    panel(page, name).locator('[data-mode="side-by-side"]').evaluate((b) => getComputedStyle(b).getPropertyValue('--y11n-accent').trim());

  test('set on the comparison only: a detached toolbar computes the same colours; a panel-level value wins; theme changes follow', async ({ page }) => {
    await openPanels(page);
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      el.style.setProperty('--y11n-accent', 'rgb(10, 120, 30)');
      el.setAttribute('theme', 'dark');
    });
    const pressed = cmp(page).locator('[data-mode="side-by-side"]');
    const inPlace = await pressed.evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]);
    await addPanel(page, 'header', 'toolbar');
    const detached = await panel(page, 'toolbar')
      .locator('[data-mode="side-by-side"]')
      .evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]);
    expect(detached).toEqual(inPlace);
    expect(await accentOf(page, 'toolbar')).toBe('rgb(10, 120, 30)');

    // The carried-over sheet is adopted last
    const lastSheet = () => carried(page, 'toolbar');
    expect(await lastSheet()).toContain('--y11n-accent');
    await page.evaluate(() => document.getElementById('cmp')!.setAttribute('nonce', 'abc'));
    await page.evaluate(() => document.querySelector('[data-test="toolbar"]')!.setAttribute('nonce', 'def'));
    expect(await lastSheet()).toContain('--y11n-accent');

    // A value on the panel element wins over the copy
    await page.evaluate(() => (document.querySelector('[data-test="toolbar"]') as HTMLElement).style.setProperty('--y11n-accent', 'rgb(200, 0, 0)'));
    expect(await accentOf(page, 'toolbar')).toBe('rgb(200, 0, 0)');
    await page.evaluate(() => (document.querySelector('[data-test="toolbar"]') as HTMLElement).style.removeProperty('--y11n-accent'));

    // Changes on the comparison follow (style attribute observer, coalesced to a frame)
    await page.evaluate(() => document.getElementById('cmp')!.style.setProperty('--y11n-accent', 'rgb(1, 2, 3)'));
    await expect.poll(() => accentOf(page, 'toolbar')).toBe('rgb(1, 2, 3)');
    // Released: nothing is carried over any more
    await setInactive(page, 'toolbar', true);
    expect(await carried(page, 'toolbar')).toBe('');
  });

  test('an <html> class that changes a rule on the comparison is followed with no refresh call', async ({ page }) => {
    await openPanels(page);
    await page.addStyleTag({ content: '.alt y11n-image-compare { --y11n-accent: rgb(5, 6, 7); }' });
    await addPanel(page, 'header', 'toolbar');
    expect(await accentOf(page, 'toolbar')).toBe('');
    await page.evaluate(() => document.documentElement.classList.add('alt'));
    await expect.poll(() => accentOf(page, 'toolbar')).toBe('rgb(5, 6, 7)');
    await page.evaluate(() => document.documentElement.classList.remove('alt'));
    await expect.poll(() => accentOf(page, 'toolbar')).toBe('');
  });

  test('a value on a common ancestor reaches panels by inheritance (no copy needed, stays live)', async ({ page }) => {
    await openPanels(page);
    await page.addStyleTag({ content: '.alt2 #app { --y11n-accent: rgb(9, 9, 9); }' });
    await addPanel(page, 'header', 'toolbar');
    await page.evaluate(() => document.documentElement.classList.add('alt2'));
    await expect.poll(() => accentOf(page, 'toolbar')).toBe('rgb(9, 9, 9)');
    // Not copied: the panel carries nothing over
    expect(await carried(page, 'toolbar')).toBe('');
  });

  test('a class on a wrapper holding only the comparison needs refreshPanelStyles()', async ({ page }) => {
    await openPanels(page);
    await page.addStyleTag({ content: '.wrap-alt y11n-image-compare { --y11n-accent: rgb(40, 50, 60); }' });
    await page.evaluate(() => {
      const el = document.getElementById('cmp')!;
      const wrap = document.createElement('div');
      wrap.id = 'wrap';
      wrap.style.cssText = 'display: contents';
      el.before(wrap);
      wrap.append(el);
    });
    await addPanel(page, 'header', 'toolbar');
    await page.evaluate(() => document.getElementById('wrap')!.classList.add('wrap-alt'));
    await page.waitForTimeout(100);
    expect(await accentOf(page, 'toolbar')).toBe('');
    await page.evaluate(() => (document.getElementById('cmp') as HTMLElement & { refreshPanelStyles(): void }).refreshPanelStyles());
    expect(await accentOf(page, 'toolbar')).toBe('rgb(40, 50, 60)');
  });
});

test.describe('edge cases in a real browser', () => {
  test('16: the app removes the inspector panel while an offset field holds an invalid draft → no error', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'sidebar', 'inspector');
    const input = panel(page, 'inspector').getByRole('spinbutton', { name: /^X/ }).first();
    await input.click();
    await input.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('-');
    await spyAnnouncer(page);
    await page.evaluate(() => document.querySelector('[data-test="inspector"]')!.remove());
    await expect(cmp(page)).toHaveJSProperty('detachedRegions', []);
    expect(await announced(page)).toEqual([]);
    await expect(cmp(page).locator('[data-ref="offset-error"]')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('16b: leaving a detached field with an invalid draft still reports the error', async ({ page }) => {
    await openPanels(page);
    await addPanel(page, 'sidebar', 'inspector');
    const input = panel(page, 'inspector').getByRole('spinbutton', { name: /^X/ }).first();
    await input.click();
    await input.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await expect(panel(page, 'inspector').locator('[data-ref="offset-error"]')).toBeVisible();
  });

  test('17: a fully obscured warp handle with the inspector in a display:none sidebar → focus on a visible control, never the hidden inspector', async ({ page }) => {
    await openPanels(page);
    await addPanel(page, 'sidebar', 'inspector');
    await page.evaluate(() => {
      (document.getElementById('sidebar') as HTMLElement).style.display = 'none';
      const el = document.getElementById('cmp') as HTMLElement & { fit: string; mode: string; zoom: number };
      el.mode = 'toggle';
      el.fit = 'warp';
      el.zoom = 16;
    });
    await page.waitForTimeout(200);
    const got = await page.evaluate(() => {
      const sr = document.getElementById('cmp')!.shadowRoot!;
      const handle = sr.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tl"]')!;
      let handleFocused = false;
      handle.addEventListener('focus', () => (handleFocused = true), { once: true });
      handle.focus();
      return handleFocused;
    });
    await page.waitForTimeout(100);
    expect(got).toBe(true);
    // A handle that stays focused is at least partly visible; anything else is a visible control
    // outside the hidden inspector
    const f = await focused(page);
    expect(f.host).not.toBe('inspector');
    expect(f.visible).toBe(true);
  });

  test('18: Stretch to match from the status panel while the toolbar panel is app-hidden → focus on a visible control', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page, { mismatch: true });
    await addPanel(page, 'header', 'toolbar');
    await addPanel(page, 'footer', 'status');
    await page.evaluate(() => ((document.getElementById('header') as HTMLElement).style.display = 'none'));
    const stretch = panel(page, 'status').getByRole('button', { name: 'Stretch to match' });
    await stretch.focus();
    await page.keyboard.press('Enter');
    await expect(cmp(page)).toHaveJSProperty('fit', 'stretch');
    const f = await focused(page);
    expect(f.visible).toBe(true);
    expect(f.host).not.toBe('toolbar');
    expect(errors).toEqual([]);
  });

  test('28: a Fade slider drag across a retarget ends cleanly with the last value committed', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'sidebar', 'controls', 'a');
    await addPanel(page, 'footer', 'controls', 'b');
    await page.evaluate(() => ((document.getElementById('cmp') as HTMLElement & { mode: string }).mode = 'fade'));
    const slider = panel(page, 'a').locator('[data-ref="fade-slider"]');
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 4 });
    await setInactive(page, 'a', true);
    await expect(panel(page, 'b')).toHaveAttribute('y11n-state', /\battached\b/);
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    const moved = panel(page, 'b').locator('[data-ref="fade-slider"]');
    const value = Number(await moved.inputValue());
    await expect.poll(() => cmp(page).evaluate((n) => (n as HTMLElement & { fade: number }).fade)).toBe(value);
    expect(await cmp(page).evaluate((n) => n.matches(':state(dragging)'))).toBe(false);
    // Still operable afterwards
    await moved.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => cmp(page).evaluate((n) => (n as HTMLElement & { fade: number }).fade)).toBe(value - 1);
    expect(errors).toEqual([]);
  });

  test('28b: a warp-handle drag across a retarget of the inspector commits and ends', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'sidebar', 'inspector', 'a');
    await addPanel(page, 'footer', 'inspector', 'b');
    await page.evaluate(() => {
      const el = document.getElementById('cmp') as HTMLElement & { fit: string; mode: string };
      el.mode = 'toggle';
      el.fit = 'warp';
    });
    const handle = cmp(page).locator('.warp-handle[data-corner="tl"]');
    await expect(handle).toBeVisible();
    const box = (await handle.boundingBox())!;
    const changes: unknown[] = [];
    await page.exposeFunction('recordTransform', (d: unknown) => changes.push(d));
    await page.evaluate(() =>
      document.getElementById('cmp')!.addEventListener('y11n-transform-change', (e) =>
        (window as unknown as { recordTransform(d: unknown): void }).recordTransform((e as CustomEvent).detail),
      ),
    );
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + 15, { steps: 4 });
    await setInactive(page, 'a', true);
    await page.mouse.move(box.x + 30, box.y + 25, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => changes.length).toBeGreaterThan(0);
    expect(await cmp(page).evaluate((n) => n.matches(':state(dragging)'))).toBe(false);
    expect(errors).toEqual([]);
  });

  test('32: a panel in another shadow root (Lit-style) via the target property attaches, styles and works by keyboard', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await page.evaluate(() => {
      class AppBar extends HTMLElement {
        constructor() {
          super();
          const root = this.attachShadow({ mode: 'open' });
          const p = document.createElement('y11n-compare-panel') as HTMLElement & { target: Element; region: string };
          p.region = 'toolbar';
          p.dataset['test'] = 'shadow-toolbar';
          root.append(p);
        }
        connectedCallback(): void {
          const p = this.shadowRoot!.querySelector('y11n-compare-panel') as HTMLElement & { target: Element };
          p.target = document.getElementById('cmp')!;
        }
      }
      customElements.define('app-bar', AppBar);
      document.getElementById('header')!.append(document.createElement('app-bar'));
    });
    await expect(cmp(page)).toHaveJSProperty('detachedRegions', ['toolbar']);
    const p = page.locator('app-bar').locator('[data-test="shadow-toolbar"]');
    await expect(p).toHaveAttribute('y11n-state', /\battached\b/);
    const fade = p.getByRole('button', { name: 'Fade' });
    await expect(fade).toBeVisible();
    expect(await fade.evaluate((b) => getComputedStyle(b).minHeight)).not.toBe('auto');
    await fade.focus();
    await page.keyboard.press('Enter');
    await expect(cmp(page)).toHaveJSProperty('mode', 'fade');
    await page.keyboard.press('Tab');
    const f = await focused(page);
    expect(f.visible).toBe(true);
    expect(errors).toEqual([]);
  });

  test('34: the app removes the panel holding focus → focus on <body>, region home, no focus stealing', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    await panel(page, 'toolbar').getByRole('button', { name: 'Fade' }).focus();
    await page.evaluate(() => document.querySelector('[data-test="toolbar"]')!.remove());
    await expect(cmp(page)).toHaveJSProperty('detachedRegions', []);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    expect(errors).toEqual([]);
  });

  for (const noMoveBefore of [false, true]) {
    test(`37: a focused Base picker keeps focus and value when its region moves (${noMoveBefore ? 'insertBefore' : 'moveBefore'})`, async ({ page }) => {
      await openPanels(page, { noMoveBefore });
      await addPanel(page, 'sidebar', 'controls', 'a');
      await addPanel(page, 'footer', 'controls', 'b');
      await page.evaluate(() => ((document.getElementById('cmp') as HTMLElement & { mode: string }).mode = 'fade'));
      const select = panel(page, 'a').locator('select').first();
      await select.focus();
      const before = await select.inputValue();
      await setInactive(page, 'a', true);
      const moved = panel(page, 'b').locator('select').first();
      await expect(moved).toBeFocused();
      expect(await moved.inputValue()).toBe(before);
    });
  }

  test('regions returning home from a panel placed before their comparison (Chromium moveBefore renderer crash)', async ({ page }) => {
    const errors = collectErrors(page);
    await openPanels(page);
    for (const region of ['inspector', 'controls', 'status']) {
      await addPanel(page, 'header', region, `before-${region}`);
      await expect(panel(page, `before-${region}`)).toHaveAttribute('y11n-state', /\battached\b/);
      await setInactive(page, `before-${region}`, true);
      await expect(cmp(page)).toHaveJSProperty('detachedRegions', []);
    }
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.getElementById('cmp')!.isConnected)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the inspector panel hidden by the app (hidden attribute) brings back the in-place Transform & Align button', async ({ page }) => {
    await openPanels(page);
    await addPanel(page, 'sidebar', 'inspector');
    const inPlace = cmp(page).locator('[data-action="toggle-inspector"]');
    await expect(inPlace).toBeHidden();
    await page.evaluate(() => ((document.querySelector('[data-test="inspector"]') as HTMLElement).hidden = true));
    await expect(inPlace).toBeVisible();
    await expect(inPlace).toHaveAttribute('aria-controls', 'y11n-inspector');
  });
});
