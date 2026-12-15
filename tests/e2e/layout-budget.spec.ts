import { expect, test, type Page } from '@playwright/test';
import { makeImages } from './helpers';
import { fillMetrics, frames, openFill, setShell } from './layout-helpers';

/**
 * Budget check for the flexible-layout plan (§5): measures, on the real CSS, the fill pane header
 * height H, the header's minimum width, the toolbar with its worst labels at the Wide minimum
 * toolbar width (656px) and the status bar with mismatched images, then asserts the plan's
 * inequalities from those measurements, so a CSS change that breaks the arithmetic fails here.
 */

interface Budget {
  H: number;
  headerMinW: number;
  toolbarH: number;
  statusH: number;
}

async function measureHeader(page: Page): Promise<{ H: number; minW: number; spread: number }> {
  await openFill(page, { width: 1200, height: 900, count: 6, mismatch: true, labels: ['Before', 'After — a much longer label', 'C', 'D', 'E', 'F'] });
  const heights: number[] = [];
  // Pane widths from ≈ 120 to ≈ 600 at 1, 2 and 3 columns
  for (const [w, h] of [
    [1200, 900],
    [1200, 420],
    [800, 900],
    [380, 900],
    [320, 2000],
    [600, 2000],
  ] as const) {
    await page.setViewportSize({ width: w, height: h + 40 });
    await setShell(page, w, h);
    heights.push(...(await fillMetrics(page)).headerHeights);
  }
  const minW = await page.evaluate(() => {
    const s = document.getElementById('cmp')!.shadowRoot!;
    const header = s.querySelector<HTMLElement>('.sbs-pane-header')!;
    const cs = getComputedStyle(header);
    const title = getComputedStyle(header.querySelector('.sbs-pane-title')!);
    const chip = header.querySelector('.chip-index')!.getBoundingClientRect().width;
    const button = Math.max(...[...s.querySelectorAll('.sbs-pane-meta > button')].map((b) => b.getBoundingClientRect().width));
    const px = (v: string) => parseFloat(v) || 0;
    return px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.columnGap) + px(title.columnGap) + chip + button;
  });
  return { H: Math.max(...heights), minW, spread: Math.max(...heights) - Math.min(...heights) };
}

async function measureToolbar(page: Page): Promise<number> {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto('/tests/e2e/fixtures/layout-fill.html');
  await setShell(page, 656, 600);
  const srcs = await makeImages(page, [0, 1].map((i) => ({ w: 320, h: 240, draw: `ctx.fillStyle = '${['#c00', '#00c'][i]}'; ctx.fillRect(0, 0, w, h);` })));
  await page.evaluate((srcs) => {
    const e = document.getElementById('cmp') as HTMLElement & { images: unknown; zoom: number };
    e.images = srcs.map((src, i) => ({ src, alt: `Frame ${i + 1}`, label: `Frame ${i + 1}`, animated: true }));
  }, srcs);
  const anim = page.locator('#cmp [data-action="toggle-animation"]');
  await expect(anim).toBeVisible();
  if ((await anim.textContent()) !== 'Pause Animation') await anim.click();
  await expect(anim).toHaveText('Pause Animation');
  await page.evaluate(() => ((document.getElementById('cmp') as HTMLElement & { zoom: number }).zoom = 16));
  await expect(page.locator('#cmp [data-action="zoom-toggle"]')).toHaveText('1600%');
  await frames(page);
  return page.evaluate(() => {
    const s = document.getElementById('cmp')!.shadowRoot!;
    const view = s.querySelector<HTMLElement>('[part~="view-controls"]')!;
    // Every view control is visible
    const hidden = [...view.children].filter((c) => (c as HTMLElement).hidden).map((c) => c.textContent);
    if (hidden.length > 0) throw new Error(`hidden view controls: ${hidden.join(', ')}`);
    return s.querySelector<HTMLElement>('.toolbar')!.getBoundingClientRect().height;
  });
}

async function measureStatus(page: Page): Promise<number> {
  await openFill(page, { width: 720, height: 600, count: 2, mismatch: true });
  await expect(page.locator('#cmp .status-bar')).toContainText('Dimensions differ');
  await expect(page.locator('#cmp .status-bar').getByRole('button', { name: /Stretch to match/ })).toBeVisible();
  return page.evaluate(() =>
    document.getElementById('cmp')!.shadowRoot!.querySelector<HTMLElement>('.status-bar')!.getBoundingClientRect().height,
  );
}

for (const pointer of ['fine', 'coarse'] as const) {
  test.describe(`layout budget (${pointer} pointer)`, () => {
    if (pointer === 'coarse') {
      // Playwright cannot emulate a mobile (coarse-pointer) context in Firefox
      test.skip(({ browserName }) => browserName === 'firefox', 'isMobile is not supported in Firefox');
      test.use({ hasTouch: true, isMobile: true });
    }

    test('measured bars and pane headers meet the plan inequalities', async ({ page }) => {
      test.setTimeout(60_000);
      await page.goto('/tests/e2e/fixtures/layout-fill.html');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(pointer === 'coarse');

      const header = await measureHeader(page);
      const b: Budget = {
        H: header.H,
        headerMinW: header.minW,
        toolbarH: await measureToolbar(page),
        statusH: await measureStatus(page),
      };
      const hardW = Math.max(120, b.headerMinW);
      const wideLhs = 320 - b.toolbarH - 8 - b.statusH - 2;
      const wideRhs = 2 * (b.H + 12) + 2;
      const narrowLhs = 320 - 2 * 57.6 - 2;
      const narrowRhs = 3 * (b.H + 12) + 4;
      const report = { pointer, ...b, hardW, wide: `${wideLhs} ≥ ${wideRhs}`, narrow: `${narrowLhs.toFixed(1)} ≥ ${narrowRhs}` };
      test.info().annotations.push({ type: 'budget', description: JSON.stringify(report) });
      console.log(`[layout-budget] ${JSON.stringify(report)}`);

      // One header height at every pane width and column count
      expect(header.spread).toBeLessThanOrEqual(0.5);
      // Wide 720×320: header toolbar + 8px padding, footer status bar, `.root` borders; 6 panes in 2 rows
      expect(wideLhs).toBeGreaterThanOrEqual(wideRhs);
      // Narrow 320×320: header and sheet capped at 18dvh each; 6 panes in 3 rows of 2
      expect(narrowLhs).toBeGreaterThanOrEqual(narrowRhs);
      // 6-pane hard minimum width: 2 columns in a 320px comparison, 3 columns in the Wide 400px minimum
      expect(2 * hardW + 2 + 2).toBeLessThanOrEqual(320);
      expect(3 * hardW + 2 * 2 + 2).toBeLessThanOrEqual(400);
    });

    test('6 panes at the hard minimum width keep the header controls inside the pane', async ({ page }) => {
      await openFill(page, { width: 320, height: 900, count: 6, mismatch: true, labels: ['Before', 'After — a much longer label', 'C', 'D', 'E', 'F'] });
      const m = await fillMetrics(page);
      expect(m.cols).toBe(2);
      const overflow = await page.evaluate(() => {
        const s = document.getElementById('cmp')!.shadowRoot!;
        return [...s.querySelectorAll<HTMLElement>('.sbs-pane')].filter((pane) => {
          const p = pane.getBoundingClientRect();
          const btn = pane.querySelector('.sbs-pane-meta > button')!.getBoundingClientRect();
          const header = pane.querySelector<HTMLElement>('.sbs-pane-header')!;
          return btn.right > p.right + 0.5 || btn.left < p.left - 0.5 || header.scrollWidth > header.clientWidth + 1;
        }).length;
      });
      expect(overflow).toBe(0);
    });
  });
}
