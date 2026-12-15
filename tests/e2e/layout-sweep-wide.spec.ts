/**
 * Criterion 1 sweeps, Wide layout (width ≥ 720, height ≥ 320) of `layout.html` (plan §5, §7.1).
 * Chromium only. Every step asserts no page or `.root` overflow, the stage minimum, scrollers that
 * scroll only at their cap (with a named tab stop and a scroll shadow), no dead space, the
 * Side-by-Side regime the measured minimums allow, and (where asked) occlusion and reachability.
 */
import { expect, test } from '@playwright/test';
import { checkStep, expectCleanStep, frames, openDemo, resizeTo, setDemoMode, setImages, trackErrors } from './layout-demo-helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium-only sweeps');

const heights = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

async function sweep(
  page: import('@playwright/test').Page,
  sizes: Array<[number, number]>,
  opts: Parameters<typeof checkStep>[1] = {},
): Promise<string[]> {
  const all: string[] = [];
  for (const [w, h] of sizes) {
    await resizeTo(page, w, h);
    all.push(...(await checkStep(page, opts)));
  }
  return all;
}

for (const width of [800, 1440]) {
  test(`heights 320→900 step 40 at ${width} wide (Side-by-Side, then Fade)`, async ({ page }) => {
    const errors = await trackErrors(page);
    await openDemo(page, { width, height: 900 });
    const sizes = heights(320, 900, 40).map((h) => [width, h] as [number, number]);
    const v = await sweep(page, sizes, { reach: true, occlusion: true });
    await setDemoMode(page, 'fade');
    v.push(...(await sweep(page, [...sizes].reverse(), { reach: true, occlusion: true })));
    expect(v).toEqual([]);
    expect(await errors()).toEqual([]);
  });
}

test('widths 320→1600 step 80 at 900 tall', async ({ page }) => {
  const errors = await trackErrors(page);
  await openDemo(page, { width: 1600, height: 900 });
  const sizes = heights(320, 1600, 80).map((w) => [w, 900] as [number, number]);
  expect(await sweep(page, sizes, { reach: true, occlusion: true })).toEqual([]);
  expect(await errors()).toEqual([]);
});

test('125% text: heights 320→900 step 80 at 720 and 1024 wide', async ({ page }) => {
  await openDemo(page, { width: 1024, height: 900, textScale: 125 });
  const sizes = [720, 1024].flatMap((w) => heights(320, 900, 80).map((h) => [w, h] as [number, number]));
  expect(await sweep(page, sizes, { occlusion: true })).toEqual([]);
});

for (const pointer of ['fine', 'coarse'] as const) {
  test.describe(`${pointer} pointer`, () => {
    if (pointer === 'coarse') test.use({ hasTouch: true, isMobile: true });

    test('splitter at both extremes (Home/End) at every Wide sweep width, 6 panes', async ({ page }) => {
      await openDemo(page, { width: 1440, height: 900, query: 'images=six' });
      const v: string[] = [];
      for (const w of [720, 800, 1024, 1440]) {
        for (const h of [320, 480, 900]) {
          await resizeTo(page, w, h);
          for (const key of ['Home', 'End']) {
            await page.locator('#splitter').focus();
            await page.keyboard.press(key);
            await frames(page, 4);
            const now = Number(await page.locator('#splitter').getAttribute('aria-valuenow'));
            const max = Number(await page.locator('#splitter').getAttribute('aria-valuemax'));
            expect(now).toBe(key === 'Home' ? 240 : max);
            v.push(...(await checkStep(page, { occlusion: true })));
          }
        }
      }
      expect(v).toEqual([]);
    });

    test('image counts 2–6 at the Wide worst cases, mismatched sizes', async ({ page }) => {
      await openDemo(page, { width: 800, height: 320 });
      const v: string[] = [];
      for (const count of [2, 3, 4, 5, 6]) {
        await setImages(page, count, true);
        v.push(...(await sweep(page, [[720, 320], [800, 320], [1024, 400], [1440, 900]], { occlusion: true })));
      }
      expect(v).toEqual([]);
    });
  });
}

test('2560×1440: the inspector panel reaches the sidebar bottom, nothing overflows', async ({ page }) => {
  await openDemo(page, { width: 2560, height: 1440 });
  await expectCleanStep(page, { reach: true, occlusion: true });
  const gap = await page.evaluate(() => {
    const side = document.getElementById('sidebar')!;
    const panels = [...side.querySelectorAll('y11n-compare-panel')].filter((p) => p.checkVisibility());
    const last = panels[panels.length - 1]!.getBoundingClientRect();
    const box = side.getBoundingClientRect();
    return box.top + side.clientTop + side.clientHeight - last.bottom;
  });
  expect(Math.abs(gap)).toBeLessThanOrEqual(1);
});

test('the component default stage minimum (?stage-min=default) at Wide and named sizes', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900, query: 'stage-min=default' });
  const sizes: Array<[number, number]> = [
    [1440, 900],
    [1024, 640],
    [800, 320],
    [720, 320],
    [1024, 400],
    [390, 844],
  ];
  expect(await sweep(page, sizes, { occlusion: true })).toEqual([]);
  // 120px minimum, not the demo's 96px
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('cmp-a')!.shadowRoot!.querySelector('.stage-shell')!).minBlockSize)).toBe('120px');
});

test('flex-column shell (?shell=flex): same assertions', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900, query: 'shell=flex' });
  const sizes = [800, 1440].flatMap((w) => heights(320, 900, 80).map((h) => [w, h] as [number, number]));
  sizes.push([390, 844], [320, 320], [640, 480]);
  expect(await sweep(page, sizes, { occlusion: true })).toEqual([]);
});

test('mode options in a capped footer (?controls=footer)', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900, query: 'controls=footer' });
  const sizes = [720, 1024, 1440].flatMap((w) => heights(320, 900, 116).map((h) => [w, h] as [number, number]));
  expect(await sweep(page, sizes, { reach: true, occlusion: true })).toEqual([]);
  expect(await page.locator('#ftr #p-ftr-controls').getAttribute('y11n-state')).toContain('attached');
});

test('800×320: Difference with details open, and Side-by-Side with 6 images', async ({ page }) => {
  await openDemo(page, { width: 800, height: 320 });
  await setDemoMode(page, 'difference');
  const details = page.locator('#p-side-controls details');
  if ((await details.count()) > 0) {
    for (const d of await details.all()) await d.evaluate((e) => ((e as HTMLDetailsElement).open = true));
  }
  await frames(page, 4);
  await expectCleanStep(page, { reach: true, occlusion: true }, 'difference details');
  await setImages(page, 6);
  await setDemoMode(page, 'side-by-side');
  await expectCleanStep(page, { reach: true, occlusion: true }, '6 panes');
});

test('turning the inspector panel off collapses nothing but the inspector; all off collapses the sidebar and the stage grows', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900 });
  const stageW = () => page.evaluate(() => document.getElementById('cmp-a')!.getBoundingClientRect().width);
  const before = await stageW();
  await page.locator('#settings-btn').click();
  await page.getByRole('checkbox', { name: 'Transform & Align' }).click();
  await page.getByRole('checkbox', { name: 'Mode options' }).click();
  await page.keyboard.press('Escape');
  await frames(page, 4);
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#splitter')).toBeHidden();
  expect(await stageW()).toBeGreaterThan(before + 200);
  await expectCleanStep(page, { reach: true, occlusion: true });
});

test('dragging the splitter refits the image (Fit readout changes, image fully visible) within the render budget', async ({ page }) => {
  // Count the component's ResizeObserver callbacks (it renders from them)
  await page.addInitScript(() => {
    const w = window as unknown as { __roCalls: number };
    w.__roCalls = 0;
    const Native = window.ResizeObserver;
    window.ResizeObserver = class extends Native {
      constructor(cb: ResizeObserverCallback) {
        super((entries, ro) => {
          if (entries.some((e) => (e.target.getRootNode() as ShadowRoot).host?.id === 'cmp-a')) w.__roCalls++;
          cb(entries, ro);
        });
      }
    };
  });
  await openDemo(page, { width: 1440, height: 900, mode: 'fade' });
  // The status bar's "Fit (N%)" readout: the fit scale is recomputed from the stage size
  const fitReadout = () =>
    page.evaluate(() => /Fit \((\d+)%\)/.exec(document.getElementById('p-ftr-status')!.shadowRoot!.textContent ?? '')?.[1] ?? '');
  await page.evaluate(() => {
    const w = window as unknown as { __readouts: Set<string> };
    w.__readouts = new Set();
    const status = document.getElementById('p-ftr-status')!.shadowRoot!;
    new MutationObserver(() => w.__readouts.add(/Fit \((\d+)%\)/.exec(status.textContent ?? '')?.[1] ?? '')).observe(status, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const before = await fitReadout();
  const sep = await page.locator('#splitter').boundingBox();
  const x0 = sep!.x + sep!.width / 2;
  const y0 = sep!.y + sep!.height / 2;
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __roCalls: number; __roStart: number };
    w.__frames = [];
    w.__roStart = w.__roCalls;
    const tick = (t: number) => {
      w.__frames.push(t);
      if (w.__frames.length < 600) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  const start = Date.now();
  for (let i = 0; Date.now() - start < 1000; i++) {
    await page.mouse.move(x0 - 200 * Math.sin(i / 10), y0);
  }
  await page.mouse.up();
  await frames(page, 3);
  const r = await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __roCalls: number; __roStart: number; __readouts: Set<string> };
    const f = w.__frames;
    const deltas = f.slice(1).map((t, i) => t - f[i]!).sort((a, b) => a - b);
    return { frames: f.length, ro: w.__roCalls - w.__roStart, readouts: w.__readouts.size, p95: deltas[Math.floor(deltas.length * 0.95)] ?? 0 };
  });
  test.info().annotations.push({ type: 'splitter drag', description: JSON.stringify(r) });
  expect(r.ro).toBeLessThanOrEqual(r.frames);
  // The fit scale followed the drag (several distinct readouts), not only once at the end
  expect(r.readouts).toBeGreaterThan(2);
  expect(before).not.toBe('');
  // Fit: the image is fully inside the stage
  const fit = await page.evaluate(() => {
    const s = document.getElementById('cmp-a')!.shadowRoot!;
    const vp = s.querySelector('.stage-viewport')!.getBoundingClientRect();
    const imgs = [...s.querySelectorAll<HTMLElement>('.stage-viewport img, .stage-viewport canvas')].filter((e) => e.checkVisibility());
    return imgs.every((i) => {
      const b = i.getBoundingClientRect();
      return b.left >= vp.left - 1 && b.right <= vp.right + 1 && b.top >= vp.top - 1 && b.bottom <= vp.bottom + 1;
    });
  });
  expect(fit).toBe(true);
  await expectCleanStep(page, { occlusion: true });
});
