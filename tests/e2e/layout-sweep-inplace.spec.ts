/**
 * Criterion 1, "All regions in place" view of `layout.html` (`?view=inplace`, plan §7.1):
 * `layout="fill"` with no panels in a CSS grid cell, heights 300–900 step 50 plus 1080 and 1440 at
 * widths 480 / 900 / 1440. All six modes (with the Blink and Difference details states) at three
 * heights, two modes elsewhere. Where `.root` must scroll (content minimum above the host) it is a
 * named tab stop and every control is reachable. Chromium only.
 */
import { expect, test, type Page } from '@playwright/test';
import { checkStep, frames, openDemo, resizeTo, setDemoMode } from './layout-demo-helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium-only sweeps');

const HEIGHTS = [...Array.from({ length: 13 }, (_, i) => 300 + i * 50), 1080, 1440];
const WIDTHS = [480, 900, 1440];
const ALL_MODES_AT = [300, 600, 1080];

async function openInspector(page: Page): Promise<void> {
  const btn = page.locator('#cmp-a [data-action="toggle-inspector"]');
  if ((await btn.isVisible()) && (await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
  await frames(page, 3);
}

/** In-place extras: the content minimum decides whether .root may scroll; a docked inspector reaches the row's bottom */
async function inPlaceChecks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const s = document.getElementById('cmp-a')!.shadowRoot!;
    const root = s.querySelector<HTMLElement>('.root')!;
    const shell = s.querySelector<HTMLElement>('.stage-shell')!.getBoundingClientRect();
    const ins = s.querySelector<HTMLElement>('.inspector')!;
    if (ins.checkVisibility()) {
      const b = ins.getBoundingClientRect();
      const docked = b.left >= shell.right - 1 || b.right <= shell.left + 1;
      if (docked && Math.abs(b.bottom - shell.bottom) > 1) out.push(`docked inspector stops ${Math.round(shell.bottom - b.bottom)}px short of the row`);
    }
    if (root.scrollHeight > root.clientHeight + 1) {
      if (root.getAttribute('tabindex') !== '0') out.push('.root scrolls without a tab stop');
      if (!root.getAttribute('aria-label') && !root.getAttribute('aria-labelledby') && !root.getAttribute('role')) out.push('.root scrolls without a name');
    }
    return out.map((v) => `[${innerWidth}×${innerHeight}] ${v}`);
  });
}

for (const width of WIDTHS) {
  test(`all regions in place at ${width} wide`, async ({ page }) => {
    test.setTimeout(120_000);
    await openDemo(page, { width, height: 900, query: 'view=inplace' });
    await expect(page.locator('y11n-compare-panel[y11n-state~="attached"]')).toHaveCount(0);
    await openInspector(page);
    const v: string[] = [];
    for (const h of HEIGHTS) {
      await resizeTo(page, width, h);
      const modes = ALL_MODES_AT.includes(h) ? ['side-by-side', 'toggle', 'fade', 'wipe', 'onion-skin', 'difference'] : ['side-by-side', 'fade'];
      for (const mode of modes) {
        await setDemoMode(page, mode);
        v.push(...(await checkStep(page, { allowRootScroll: true, reach: mode === 'side-by-side', occlusion: true })).map((x) => `${mode} ${x}`));
        v.push(...(await inPlaceChecks(page)).map((x) => `${mode} ${x}`));
      }
      if (ALL_MODES_AT.includes(h)) {
        // Blink running in Toggle, and Difference with its details open
        await setDemoMode(page, 'toggle');
        // Blink is off under reduced motion
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await frames(page, 2);
        const blink = page.locator('#cmp-a [data-action="toggle-blink"]');
        if (await blink.isVisible()) {
          // A DOM click: Playwright's actionability wait never settles on a blinking stage
          await blink.evaluate((b) => (b as HTMLButtonElement).click());
          await frames(page, 3);
          expect(await blink.getAttribute('aria-pressed')).toBe('true');
          v.push(...(await checkStep(page, { allowRootScroll: true, reach: true })).map((x) => `blink ${x}`));
          await blink.evaluate((b) => (b as HTMLButtonElement).click());
        }
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await setDemoMode(page, 'difference');
        await page.evaluate(() => {
          for (const d of document.getElementById('cmp-a')!.shadowRoot!.querySelectorAll('details')) d.open = true;
        });
        await frames(page, 3);
        v.push(...(await checkStep(page, { allowRootScroll: true, reach: true })).map((x) => `diff details ${x}`));
        v.push(...(await inPlaceChecks(page)).map((x) => `diff details ${x}`));
        await page.evaluate(() => {
          for (const d of document.getElementById('cmp-a')!.shadowRoot!.querySelectorAll('details')) d.open = false;
        });
      }
    }
    expect(v).toEqual([]);
  });
}

test('the in-place view and back: every panel returns its region, then takes it again', async ({ page }) => {
  await openDemo(page, { width: 1440, height: 900 });
  await page.locator('#settings-btn').click();
  await page.getByRole('radio', { name: 'All regions in place' }).check();
  await expect(page.locator('y11n-compare-panel[y11n-state~="attached"]')).toHaveCount(0);
  expect(await page.evaluate(() => (document.getElementById('cmp-a') as HTMLElement & { detachedRegions: string[] }).detachedRegions)).toEqual([]);
  await page.getByRole('radio', { name: /App shell/ }).check();
  await expect(page.locator('y11n-compare-panel[y11n-state~="attached"]')).toHaveCount(4);
});
