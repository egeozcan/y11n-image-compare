/**
 * Criterion 3, keyboard-only flows on `layout.html` (plan §7.3), in Chromium, Firefox and WebKit
 * (the cross-engine projects run this file): the detached flow at 1440×900 and 390×844, the
 * in-place-inspector flow, the responsive-toolbar flow, and the Tab order of every layout across
 * all shadow roots.
 */
import { expect, test, type Page } from '@playwright/test';
import { announced, spyAnnouncer } from './panels-helpers';
import { collapseZones, focusStop, frames, openDemo, resizeTo, tabUntil, type FocusStop } from './layout-demo-helpers';

type Cmp = HTMLElement & { mode: string; fade: number; wipe: number; fit: string; anchor: string; zoom: number };

const prop = <K extends keyof Cmp>(page: Page, key: K) =>
  page.evaluate((key) => (document.getElementById('cmp-a') as Cmp)[key as keyof Cmp], key as string) as Promise<Cmp[K]>;

/** Puts the sequential focus navigation starting point at the top of the page (all engines) */
async function startTabbing(page: Page): Promise<void> {
  await page.evaluate(() => {
    let start = document.getElementById('tab-start');
    if (!start) {
      start = document.createElement('div');
      start.id = 'tab-start';
      start.tabIndex = -1;
      document.body.prepend(start);
    }
    start.focus();
  });
}

const is = (zone: string | RegExp, label?: string | RegExp) => (s: FocusStop) =>
  (typeof zone === 'string' ? s.zone === zone : zone.test(s.zone)) &&
  (label === undefined || (typeof label === 'string' ? s.label === label : label.test(s.label)));

for (const [w, h, layout] of [
  [1440, 900, 'wide'],
  [390, 844, 'narrow'],
] as const) {
  test(`detached flow, keyboard only, ${w}×${h}`, async ({ page }) => {
    test.setTimeout(90_000);
    const controls = layout === 'wide' ? 'p-side-controls' : 'p-sheet-controls';
    const status = layout === 'wide' ? 'p-ftr-status' : 'p-sheet-status';
    const inspector = layout === 'wide' ? 'p-side-inspector' : 'p-sheet-inspector';
    await openDemo(page, { width: w, height: h, query: 'images=mismatch' });
    await spyAnnouncer(page, 'cmp-a');
    await startTabbing(page);

    // Header toolbar → Fade
    await tabUntil(page, is('p-hdr-toolbar', 'Fade'));
    await page.keyboard.press('Enter');
    await expect.poll(() => prop(page, 'mode')).toBe('fade');
    expect(await announced(page)).toContain('Mode switched to Fade. Options in Homepage redesign: Mode options.');

    // Mode options (sidebar / sheet): the pickers, then the Fade slider
    const pickers = await tabUntil(page, (s) => s.zone === controls && s.id === 'y11n-fade-slider');
    expect(pickers.filter((s) => s.zone === controls && s.id !== 'y11n-fade-slider').length).toBeGreaterThanOrEqual(1);
    await page.keyboard.press('End');
    await expect.poll(() => prop(page, 'fade')).toBe(100);
    await page.keyboard.press('Home');
    await expect.poll(() => prop(page, 'fade')).toBe(0);

    // Status: Stretch to match (the images differ in size); in the sheet the status comes first
    await tabUntil(page, is(status, 'Stretch to match'), { reverse: layout === 'narrow' });
    await page.keyboard.press('Enter');
    await expect.poll(() => prop(page, 'fit')).toBe('stretch');

    // Back to the header: Wipe
    await tabUntil(page, is('p-hdr-toolbar', 'Wipe'), { reverse: true });
    await page.keyboard.press('Enter');
    await expect.poll(() => prop(page, 'mode')).toBe('wipe');

    // Stage: move the divider
    await tabUntil(page, is('cmp', 'Wipe divider'));
    const before = await prop(page, 'wipe');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => prop(page, 'wipe')).not.toBe(before);

    // Transform & Align (detached: reached by Tab in DOM order, no toolbar button)
    await expect(page.locator('#p-hdr-toolbar [data-action="toggle-inspector"]')).toBeHidden();
    // Anchor only applies outside Stretch/Warp, so switch Sizing back to Contain first
    await tabUntil(page, is(inspector, 'Contain'));
    await page.keyboard.press('Enter');
    await expect.poll(() => prop(page, 'fit')).toBe('contain');
    await tabUntil(page, is(inspector, 'Align top left'));
    await page.keyboard.press('Enter');
    await expect.poll(() => prop(page, 'anchor')).toBe('top-left');
    await tabUntil(page, (s) => s.zone === inspector && s.id === 'y11n-offset-x');
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('12');
    await page.keyboard.press('Enter');
    await expect(page.locator(`#${inspector} #y11n-offset-x`)).toHaveValue('12');

    // Help from the detached toolbar; Escape returns focus to its button
    await tabUntil(page, is('p-hdr-toolbar', 'Keyboard shortcuts and help'), { reverse: true });
    await page.keyboard.press('Enter');
    await expect(page.locator('#cmp-a dialog.shortcuts-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmp-a dialog.shortcuts-dialog')).toBeHidden();
    expect(await focusStop(page)).toMatchObject({ zone: 'p-hdr-toolbar', label: 'Keyboard shortcuts and help' });
  });
}

test('second flow: inspector in place (?inspector=inplace), opened from the detached toolbar', async ({ page }) => {
  test.setTimeout(90_000);
  await openDemo(page, { width: 1440, height: 900, query: 'inspector=inplace' });
  await spyAnnouncer(page, 'cmp-a');
  await startTabbing(page);
  await tabUntil(page, is('p-hdr-toolbar', 'Transform & Align'));
  const btn = page.locator('#p-hdr-toolbar [data-action="toggle-inspector"]');
  // Button and inspector live in different shadow roots: no aria-controls
  expect(await btn.getAttribute('aria-controls')).toBeNull();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  expect((await announced(page)).join(' | ')).toMatch(/Transform and Align opened (beside|below) the image/);
  // Focus stays on the button; Tab goes on through the header, then the stage, then the inspector
  expect(await focusStop(page)).toMatchObject({ zone: 'p-hdr-toolbar', label: 'Transform & Align' });
  const stops = await tabUntil(page, (s) => s.zone === 'cmp' && s.id === 'y11n-offset-x');
  const zones = collapseZones(stops);
  expect(zones.slice(0, 3)).toEqual(['p-hdr-toolbar', 'settings', 'cmp']);
  expect(stops.findIndex((s) => s.region === 'stage-shell')).toBeLessThan(stops.findIndex((s) => s.region === 'inspector'));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect(page.locator('#cmp-a #y11n-offset-x')).toHaveValue('7');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  expect((await focusStop(page)).zone).not.toBe('');
});

test('responsive toolbar (?toolbar=responsive): stage, then the bottom bar, then the sheet; the Pan Pad stays reachable', async ({ page }) => {
  test.setTimeout(90_000);
  await openDemo(page, { width: 390, height: 844, query: 'toolbar=responsive' });
  await startTabbing(page);
  const first = await tabUntil(page, () => true);
  expect(first[0]!.zone).toBe('cmp');
  await tabUntil(page, is('p-bottom-toolbar', 'Fade'));
  await page.keyboard.press('Enter');
  await expect.poll(() => prop(page, 'mode')).toBe('fade');
  await tabUntil(page, (s) => s.zone === 'p-sheet-controls' && s.id === 'y11n-fade-slider');
  await page.keyboard.press('End');
  await expect.poll(() => prop(page, 'fade')).toBe(100);
  // Pan Pad (the single-pointer alternative to dragging) in the sheet's Transform & Align
  await page.evaluate(() => ((document.getElementById('cmp-a') as Cmp).zoom = 4));
  await frames(page, 3);
  await tabUntil(page, is('p-sheet-inspector', 'Pan up'));
  // Across the breakpoint the toolbar goes to the header and the inspector to the sidebar: still reachable
  await resizeTo(page, 900, 844);
  await startTabbing(page);
  await tabUntil(page, is('p-side-inspector', 'Pan up'));
  await page.keyboard.press('Enter');
});

test.describe('Tab order per layout (DOM order equals visual order)', () => {
  async function walk(page: Page): Promise<FocusStop[]> {
    await startTabbing(page);
    const stops: FocusStop[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press('Tab');
      const s = await focusStop(page);
      // Back at the first stop: the walk went round the page
      const key = `${s.zone}|${s.region}|${s.id}|${s.label}`;
      if (s.tag === 'body') {
        if (stops.length > 0) break;
        continue;
      }
      if (stops.length > 0 && key === `${stops[0]!.zone}|${stops[0]!.region}|${stops[0]!.id}|${stops[0]!.label}`) break;
      if (seen.has(key) && stops.length > 150) break;
      seen.add(key);
      stops.push(s);
    }
    return stops;
  }

  /** Scroller stops come first in their landmark when the scroller overflows */
  const withScrollers = async (page: Page, zones: string[]): Promise<string[]> => {
    const tabbable = await page.evaluate(() =>
      ['hdr', 'sidebar', 'ftr', 'bottom', 'sheet'].filter((id) => document.getElementById(id)!.getAttribute('tabindex') === '0'),
    );
    const before: Record<string, string> = {
      'p-hdr-toolbar': 'hdr',
      'p-side-controls': 'sidebar',
      'p-ftr-status': 'ftr',
      'p-bottom-toolbar': 'bottom',
      'sheet-toggle': 'sheet',
    };
    return zones.flatMap((z) => (before[z] && tabbable.includes(before[z]) ? [before[z], z] : [z]));
  };

  test('Wide default: header (toolbar → Demo settings) → stage → separator → sidebar (mode options → Transform & Align) → footer (status)', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900, query: 'images=mismatch' });
    const zones = collapseZones(await walk(page));
    expect(zones).toEqual(await withScrollers(page, ['p-hdr-toolbar', 'settings', 'cmp', 'splitter', 'p-side-controls', 'p-side-inspector', 'p-ftr-status']));
  });

  test('Narrow default: header → stage → sheet (Expand → status → mode options → Transform & Align)', async ({ page }) => {
    await openDemo(page, { width: 390, height: 844, query: 'images=mismatch' });
    const zones = collapseZones(await walk(page));
    expect(zones).toEqual(await withScrollers(page, ['p-hdr-toolbar', 'settings', 'cmp', 'sheet-toggle', 'p-sheet-status', 'p-sheet-controls', 'p-sheet-inspector']));
  });

  test('Narrow responsive: stage → bottom bar (toolbar → Demo settings) → sheet', async ({ page }) => {
    await openDemo(page, { width: 390, height: 844, query: 'images=mismatch&toolbar=responsive' });
    const zones = collapseZones(await walk(page));
    expect(zones).toEqual(await withScrollers(page, ['cmp', 'p-bottom-toolbar', 'settings', 'sheet-toggle', 'p-sheet-status', 'p-sheet-controls', 'p-sheet-inspector']));
  });

  test('all regions in place with inspector-placement="start": toolbar → mode options → inspector → stage → status', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Chromium run');
    await openDemo(page, { width: 1440, height: 900, query: 'images=mismatch&view=inplace' });
    await page.evaluate(() => ((document.getElementById('cmp-a') as HTMLElement & { inspectorPlacement: string }).inspectorPlacement = 'start'));
    await page.locator('#cmp-a [data-action="toggle-inspector"]').click();
    await frames(page, 3);
    const stops = await walk(page);
    const regions = stops.filter((s) => s.zone === 'cmp').map((s) => s.region).filter((r, i, a) => r && r !== a[i - 1]);
    expect(regions).toEqual(['toolbar', 'mode-bar', 'inspector', 'stage-shell', 'status-bar']);
    // And the inspector is visually before (at the inline start of) the stage
    const order = await page.evaluate(() => {
      const s = document.getElementById('cmp-a')!.shadowRoot!;
      return s.querySelector('.inspector')!.getBoundingClientRect().right <= s.querySelector('.stage-shell')!.getBoundingClientRect().left + 1;
    });
    expect(order).toBe(true);
  });
});
