/**
 * The two built entries (`dist/index.js`, `dist/panel.js`) share no module: loaded as two separate
 * module scripts, a panel attaches to its comparison through the `Symbol.for` protocol alone (plan
 * §7.4). Run by `pnpm test:e2e:dist`, which builds first, so it never tests stale output.
 */
import { expect, test } from '@playwright/test';
import { makeImages } from './helpers';

test('a panel from dist/panel.js attaches to a comparison from dist/index.js', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/tests/e2e/fixtures/dist-protocol.html');
  await page.waitForFunction(() => customElements.get('y11n-image-compare') && customElements.get('y11n-compare-panel'));
  const srcs = await makeImages(page, [
    { w: 320, h: 240, draw: "ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, w, h);" },
    { w: 300, h: 200, draw: "ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, w, h);" },
  ]);
  await page.evaluate((srcs) => {
    (document.getElementById('cmp') as HTMLElement & { images: unknown }).images = srcs.map((src, i) => ({ src, alt: `Image ${i + 1}`, label: `Image ${i + 1}` }));
  }, srcs);
  const toolbar = page.locator('#header y11n-compare-panel');
  await expect(toolbar).toHaveAttribute('y11n-state', /attached/);
  await expect(page.locator('#footer y11n-compare-panel')).toHaveAttribute('y11n-state', /attached/);
  expect(await page.evaluate(() => (document.getElementById('cmp') as HTMLElement & { detachedRegions: string[] }).detachedRegions)).toEqual(['toolbar', 'status-bar']);
  // Styled from the comparison's sheet, and it drives the comparison
  await expect(toolbar.getByRole('group', { name: 'Dist comparison: Comparison controls' })).toBeVisible();
  await toolbar.getByRole('button', { name: 'Fade' }).click();
  await expect.poll(() => page.evaluate(() => (document.getElementById('cmp') as HTMLElement & { mode: string }).mode)).toBe('fade');
  expect(await toolbar.evaluate((p) => getComputedStyle(p.shadowRoot!.querySelector('.toolbar')!).display)).toBe('flex');
  // Two separate module instances: the entries really are separate files
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => p.startsWith('/dist/')));
  expect(scripts.sort()).toEqual(['/dist/index.js', '/dist/panel.js']);
  expect(errors).toEqual([]);
});
