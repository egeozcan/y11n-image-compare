/**
 * Criterion 1 at the breakpoints (±1px) and the named sizes of `layout.html` (plan §7.1), plus the
 * real Tab walks at the named sizes and the region moves at the 720px breakpoint (edge case 31).
 * Chromium only.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  checkStep,
  expectCleanStep,
  focusStop,
  frames,
  openDemo,
  resizeTo,
  setDemoMode,
  setImages,
  tabUntil,
  trackErrors,
} from './layout-demo-helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium-only sweeps');

const NAMED: Array<[number, number]> = [
  [1440, 900],
  [1024, 640],
  [390, 844],
  [800, 320],
];

/** Sets the sidebar so the comparison is `width` px wide (Wide layout) */
async function comparisonWidth(page: Page, width: number): Promise<void> {
  await page.evaluate((width) => {
    const d = (window as unknown as { layoutDemo: { setSidebarWidth(px: number): void } }).layoutDemo;
    d.setSidebarWidth(innerWidth - document.getElementById('splitter')!.getBoundingClientRect().width - width);
  }, width);
  await frames(page, 4);
}

for (const query of ['', 'inspector=inplace', 'images=six']) {
  test(`container widths ±1px around 440, 520, 760 and 860 (${query || 'default'})`, async ({ page }) => {
    await openDemo(page, { width: 1440, height: 700, query });
    if (query === 'inspector=inplace') {
      // The in-place inspector is what the 520 / 860 container queries move
      await page.locator('#p-hdr-toolbar').getByRole('button', { name: /Transform/ }).click();
    }
    const v: string[] = [];
    for (const h of [320, 700]) {
      await resizeTo(page, 1440, h);
      for (const w of [439, 440, 519, 520, 759, 760, 859, 860]) {
        await comparisonWidth(page, w);
        const got = await page.evaluate(() => document.getElementById('cmp-a')!.getBoundingClientRect().width);
        expect(Math.round(got), `comparison width for ${w}`).toBe(w);
        // A stacked in-place inspector (16rem) is taller than a 320px viewport's comparison: .root scrolls
        const allowRootScroll = query === 'inspector=inplace' && h === 320;
        v.push(...(await checkStep(page, { occlusion: true, allowRootScroll })).map((s) => `[container ${w}] ${s}`));
      }
    }
    expect(v).toEqual([]);
  });
}

test('viewport ±1px around 720 wide and 320 tall', async ({ page }) => {
  const errors = await trackErrors(page);
  await openDemo(page, { width: 720, height: 600 });
  const sizes: Array<[number, number]> = [
    [719, 600],
    [720, 600],
    [719, 320],
    [720, 320],
    [719, 319],
    [720, 319],
    [1440, 319],
    [1440, 320],
    [390, 319],
    [390, 320],
  ];
  const v: string[] = [];
  for (const [w, h] of sizes) {
    await resizeTo(page, w, h);
    v.push(...(await checkStep(page, { occlusion: true, reach: true })));
  }
  expect(v).toEqual([]);
  expect(await errors()).toEqual([]);
});

for (const pointer of ['fine', 'coarse'] as const) {
  test.describe(`named sizes, ${pointer} pointer`, () => {
    if (pointer === 'coarse') test.use({ hasTouch: true, isMobile: true });

    for (const [w, h] of NAMED) {
      test(`${w}×${h}: default, zoomed, every mode`, async ({ page }) => {
        await openDemo(page, { width: w, height: h });
        await expectCleanStep(page, { reach: true, occlusion: true }, 'default');
        await page.evaluate(() => ((document.getElementById('cmp-a') as HTMLElement & { zoom: number }).zoom = 3));
        await frames(page, 4);
        await expectCleanStep(page, { occlusion: true }, 'zoomed');
        expect(await page.evaluate(() => document.getElementById('cmp-a')!.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!.hidden)).toBe(true);
        await page.evaluate(() => (document.getElementById('cmp-a') as HTMLElement & { resetView(): void }).resetView());
        for (const mode of ['toggle', 'fade', 'wipe', 'onion-skin', 'difference']) {
          await setDemoMode(page, mode);
          await expectCleanStep(page, { occlusion: true }, mode);
        }
      });
    }
  });
}

test.describe('real Tab walks at the named sizes', () => {
  for (const [w, h] of NAMED) {
    test(`${w}×${h}: every Tab stop is scrolled fully into view`, async ({ page }) => {
      await openDemo(page, { width: w, height: h, query: 'images=mismatch' });
      const seen = new Set<string>();
      const problems: string[] = [];
      await page.locator('body').focus();
      for (let i = 0; i < 160; i++) {
        await page.keyboard.press('Tab');
        const r = await page.evaluate(() => {
          let el: Element | null = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          if (!el || el === document.body) return null;
          const flatParent = (n: Element): Element | null => n.assignedSlot ?? (n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentElement);
          const b = el.getBoundingClientRect();
          let a = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
          for (let n = flatParent(el); n; n = flatParent(n)) {
            const cs = getComputedStyle(n);
            if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
            const r = n.getBoundingClientRect();
            const t = r.top + n.clientTop;
            const l = r.left + n.clientLeft;
            a = { top: Math.max(a.top, t), left: Math.max(a.left, l), bottom: Math.min(a.bottom, t + n.clientHeight), right: Math.min(a.right, l + n.clientWidth) };
          }
          const tall = b.height > a.bottom - a.top + 1;
          const wide = b.width > a.right - a.left + 1;
          const inside = (tall || (b.top >= a.top - 1 && b.bottom <= a.bottom + 1)) && (wide || (b.left >= a.left - 1 && b.right <= a.right + 1));
          const key = `${(el.getRootNode() as ShadowRoot).host?.id ?? 'doc'}|${el.localName}|${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}`;
          return { key, inside, where: `${Math.round(b.top)}–${Math.round(b.bottom)} in ${Math.round(a.top)}–${Math.round(a.bottom)}` };
        });
        if (!r) continue;
        if (seen.has(r.key)) break;
        seen.add(r.key);
        if (!r.inside) problems.push(`${r.key} at ${r.where}`);
      }
      expect(problems).toEqual([]);
      expect(seen.size).toBeGreaterThan(20);
    });
  }
});

test.describe('the 720px breakpoint moves regions (edge case 31)', () => {
  test('a keyboard-focused control keeps focus when its region moves in both directions', async ({ page }) => {
    await openDemo(page, { width: 800, height: 700 });
    await tabUntil(page, (s) => s.zone === 'p-side-controls' && s.label === 'Swap Base and Compare');
    expect((await focusStop(page)).zone).toBe('p-side-controls');
    await resizeTo(page, 700, 700);
    let stop = await focusStop(page);
    expect(stop).toMatchObject({ zone: 'p-sheet-controls', label: 'Swap Base and Compare' });
    await resizeTo(page, 800, 700);
    stop = await focusStop(page);
    expect(stop).toMatchObject({ zone: 'p-side-controls', label: 'Swap Base and Compare' });
    expect(await page.evaluate(() => {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el?.matches(':focus-visible');
    })).toBe(true);
  });

  test('a Fade slider drag across the breakpoint ends cleanly with the last value', async ({ page }) => {
    const errors = await trackErrors(page);
    await openDemo(page, { width: 800, height: 700, mode: 'fade' });
    const slider = page.locator('#p-side-controls #y11n-fade-slider');
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await page.setViewportSize({ width: 700, height: 700 });
    await frames(page, 4);
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
    await page.mouse.up();
    await frames(page, 2);
    const fade = await page.evaluate(() => (document.getElementById('cmp-a') as HTMLElement & { fade: number }).fade);
    expect(fade).toBeGreaterThanOrEqual(0);
    expect(fade).toBeLessThan(50);
    // Not stuck: the slider in its new home works by keyboard
    const moved = page.locator('#p-sheet-controls #y11n-fade-slider');
    await moved.focus();
    await page.keyboard.press('End');
    expect(await page.evaluate(() => (document.getElementById('cmp-a') as HTMLElement & { fade: number }).fade)).toBe(100);
    expect(await errors()).toEqual([]);
  });

  test('the switch moves every region into the other set, warning-free, focus-safe', async ({ page }) => {
    await openDemo(page, { width: 800, height: 700 });
    await page.evaluate(() => {
      const w = window as unknown as { __warnings: string[] };
      w.__warnings = [];
      document.addEventListener('y11n-panel-warning', (e) => w.__warnings.push((e as CustomEvent<{ code: string }>).detail.code));
    });
    const holders = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('y11n-compare-panel')]
          .filter((p) => (p.getAttribute('y11n-state') ?? '').includes('attached'))
          .map((p) => p.id)
          .sort(),
      );
    await resizeTo(page, 700, 700);
    expect(await holders()).toEqual(['p-hdr-toolbar', 'p-sheet-controls', 'p-sheet-inspector', 'p-sheet-status']);
    await resizeTo(page, 800, 700);
    expect(await holders()).toEqual(['p-ftr-status', 'p-hdr-toolbar', 'p-side-controls', 'p-side-inspector']);
    expect(await page.evaluate(() => (window as unknown as { __warnings: string[] }).__warnings)).toEqual([]);
    expect((await page.evaluate(() => (document.getElementById('cmp-a') as HTMLElement & { detachedRegions: string[] }).detachedRegions)).sort()).toEqual([
      'controls',
      'inspector',
      'status-bar',
      'toolbar',
    ]);
  });
});

test('6 mismatched images: Side-by-Side at the named sizes hits the regime the minimums allow', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900 });
  await setImages(page, 6, true);
  const v: string[] = [];
  for (const [w, h] of NAMED) {
    await resizeTo(page, w, h);
    v.push(...(await checkStep(page, { occlusion: true, reach: true })));
  }
  expect(v).toEqual([]);
});
