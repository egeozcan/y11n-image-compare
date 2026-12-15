/**
 * Criterion 1 sweeps, Narrow layout (width < 720, height ≥ 320) and the Reflow regime of
 * `layout.html` (plan §5, §7.1). Chromium only.
 */
import { expect, test, type Page } from '@playwright/test';
import { checkStep, expectCleanStep, frames, openDemo, resizeTo, setDemoMode, setImages, trackErrors } from './layout-demo-helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium-only sweeps');

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const narrowGrid = range(320, 719, 80).flatMap((w) => range(320, 900, 80).map((h) => [w, h] as [number, number]));

async function sweep(page: Page, sizes: Array<[number, number]>, opts: Parameters<typeof checkStep>[1] = {}): Promise<string[]> {
  const all: string[] = [];
  for (const [w, h] of sizes) {
    await resizeTo(page, w, h);
    all.push(...(await checkStep(page, opts)));
  }
  return all;
}

async function expandSheet(page: Page, on: boolean): Promise<boolean> {
  const toggle = page.locator('#sheet-toggle');
  if (!(await toggle.isVisible())) return false;
  if ((await toggle.getAttribute('aria-expanded')) !== String(on)) await toggle.click();
  await frames(page, 4);
  return true;
}

for (const pointer of ['fine', 'coarse'] as const) {
  test.describe(`${pointer} pointer`, () => {
    if (pointer === 'coarse') test.use({ hasTouch: true, isMobile: true });

    test('narrow widths 320→719 step 80 × heights 320→900 step 80', async ({ page }) => {
      const errors = await trackErrors(page);
      await openDemo(page, { width: 390, height: 844 });
      expect(await sweep(page, narrowGrid, { reach: true, occlusion: true })).toEqual([]);
      expect(await errors()).toEqual([]);
    });

    test('mismatched images (?images=mismatch) over the narrow grid and the named sizes', async ({ page }) => {
      await openDemo(page, { width: 390, height: 844, query: 'images=mismatch' });
      const named: Array<[number, number]> = [
        [1440, 900],
        [1024, 640],
        [390, 844],
        [800, 320],
      ];
      expect(await sweep(page, [...narrowGrid, ...named], { occlusion: true })).toEqual([]);
    });

    test('the expanded sheet keeps the comparison floor and fills to the bottom', async ({ page }) => {
      await openDemo(page, { width: 390, height: 844 });
      const v: string[] = [];
      for (const [w, h] of narrowGrid) {
        await resizeTo(page, w, h);
        if (!(await expandSheet(page, true))) {
          // Hidden only where expanding could not add 40px
          const room = Math.max(0.18 * h, Math.min(0.6 * h, h - (await page.locator('#hdr').evaluate((e) => e.getBoundingClientRect().height)) - 205)) - 0.18 * h;
          expect(room, `${w}×${h}`).toBeLessThan(40);
          continue;
        }
        v.push(...(await checkStep(page, { occlusion: true })));
        const m = await page.evaluate(() => {
          const s = document.getElementById('cmp-a')!.shadowRoot!.querySelector('.root')!.getBoundingClientRect();
          const sheet = document.getElementById('sheet')!;
          const panels = [...sheet.querySelectorAll('y11n-compare-panel')].filter((p) => p.checkVisibility());
          const last = panels[panels.length - 1]!.getBoundingClientRect();
          const overflow = sheet.scrollHeight > sheet.clientHeight + 1;
          return { root: s.height, gap: sheet.getBoundingClientRect().top + sheet.clientTop + sheet.clientHeight - last.bottom, overflow };
        });
        if (m.root < 205 - 0.5) v.push(`[${w}×${h}] expanded: .root ${m.root} < 205`);
        if (!m.overflow && Math.abs(m.gap) > 1) v.push(`[${w}×${h}] expanded: gap under the last panel ${m.gap}`);
        await expandSheet(page, false);
      }
      expect(v).toEqual([]);
    });

    test('image counts 2–6 at the Narrow worst cases (390×320, 320×320), mismatched sizes', async ({ page }) => {
      await openDemo(page, { width: 390, height: 320 });
      const v: string[] = [];
      for (const count of [2, 3, 4, 5, 6]) {
        for (const mismatch of [false, true]) {
          await setImages(page, count, mismatch);
          v.push(...(await sweep(page, [[390, 320], [320, 320], [480, 400], [640, 320]], { occlusion: true })));
        }
      }
      expect(v).toEqual([]);
    });

    test('responsive toolbar (?toolbar=responsive): bottom bar below 720px, same budget', async ({ page }) => {
      await openDemo(page, { width: 390, height: 844, query: 'toolbar=responsive' });
      await expect(page.locator('#p-bottom-toolbar')).toHaveAttribute('y11n-state', /attached/);
      await expect(page.locator('#hdr')).toBeHidden();
      const sizes: Array<[number, number]> = [...narrowGrid, [720, 320], [1024, 640], [719, 400]];
      expect(await sweep(page, sizes, { reach: true, occlusion: true })).toEqual([]);
    });
  });
}

test('zoomed Side-by-Side at 390×320 and 800×320: no Fit bar, no overflow', async ({ page }) => {
  await openDemo(page, { width: 390, height: 320, query: 'images=six' });
  for (const [w, h] of [
    [390, 320],
    [800, 320],
  ] as const) {
    await resizeTo(page, w, h);
    await page.evaluate(() => ((document.getElementById('cmp-a') as HTMLElement & { zoom: number }).zoom = 4));
    await frames(page, 4);
    await expectCleanStep(page, { occlusion: true }, `zoomed ${w}×${h}`);
    expect(await page.evaluate(() => document.getElementById('cmp-a')!.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!.hidden)).toBe(true);
  }
});

test('reflow below 320px tall: vertical page scroll only, every control reachable', async ({ page }) => {
  await openDemo(page, { width: 320, height: 256 });
  const v = await sweep(
    page,
    [
      [320, 256],
      [390, 300],
      [800, 256],
      [1440, 300],
    ],
    { reach: true },
  );
  expect(v).toEqual([]);
});

test('6 panes in Fade, Toggle and Difference at the worst cases', async ({ page }) => {
  await openDemo(page, { width: 320, height: 320, query: 'images=six' });
  for (const mode of ['toggle', 'fade', 'wipe', 'onion-skin', 'difference']) {
    await setDemoMode(page, mode);
    expect(await sweep(page, [[320, 320], [390, 320], [720, 320]], { occlusion: true }), mode).toEqual([]);
  }
});

test('1 image and loading states over the worst cases', async ({ page }) => {
  await openDemo(page, { width: 390, height: 320, query: 'images=one', wait: 'ready' });
  await page.waitForFunction(() => document.getElementById('cmp-a')!.shadowRoot!.querySelector('.empty-state:not([hidden])') !== null);
  expect(await sweep(page, [[320, 320], [390, 320], [800, 320], [1440, 900]], { occlusion: true, reach: true })).toEqual([]);
  // Loading: image requests held until released
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/slow-*.svg', async (route) => {
    await held;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520"><rect width="100%" height="100%" fill="teal"/></svg>' });
  });
  await page.evaluate(() => {
    (document.getElementById('cmp-a') as HTMLElement & { images: unknown }).images = [0, 1, 2].map((i) => ({ src: `/slow-${i}.svg`, alt: `Slow ${i}`, label: `Slow ${i}` }));
  });
  await frames(page, 3);
  expect(await sweep(page, [[320, 320], [390, 844], [800, 320], [1440, 900]], { occlusion: true })).toEqual([]);
  release();
  await setImages(page, 3);
});
