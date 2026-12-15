/**
 * Leaving an edited offset field commits it, in place and in a detached inspector, in every
 * engine: Tab, Shift+Tab and a scripted focus move. (A detached field commits a microtask after
 * `change`; Firefox fires `blur` before that microtask on Tab, so the draft must be read at
 * `change` time.)
 */
import { expect, test, type Page } from '@playwright/test';
import { makeImages } from './helpers';

async function open(page: Page, detached: boolean): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/panels.html');
  await page.waitForFunction(() => (window as unknown as { fixtureReady?: boolean }).fixtureReady === true);
  const srcs = await makeImages(page, [
    { w: 320, h: 240, draw: "ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, w, h);" },
    { w: 320, h: 240, draw: "ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, w, h);" },
  ]);
  await page.evaluate(
    ({ srcs, detached }) => {
      const cmp = document.getElementById('cmp') as HTMLElement & { images: unknown };
      cmp.images = srcs.map((src, i) => ({ src, alt: `Image ${i + 1}`, label: `Image ${i + 1}` }));
      const w = window as unknown as { tx: unknown[] };
      w.tx = [];
      cmp.addEventListener('y11n-transform-change', (e) => w.tx.push((e as CustomEvent).detail));
      if (detached) {
        const p = document.createElement('y11n-compare-panel');
        p.setAttribute('for', 'cmp');
        p.setAttribute('region', 'inspector');
        p.dataset['test'] = 'inspector';
        document.body.append(p);
      }
    },
    { srcs, detached },
  );
  if (!detached) {
    await page.locator('#cmp').getByRole('button', { name: /Transform & Align/ }).click();
  }
}

const inspector = (page: Page, detached: boolean) =>
  detached ? page.locator('[data-test="inspector"]') : page.locator('#cmp');

async function lastOffsetX(page: Page): Promise<number | undefined> {
  return page.evaluate(() => {
    const tx = (window as unknown as { tx: Array<{ offsets: Record<number, { x: number }> }> }).tx;
    const last = tx.at(-1);
    return last ? Math.max(...Object.values(last.offsets).map((o) => o.x)) : undefined;
  });
}

for (const detached of [false, true]) {
  const where = detached ? 'detached inspector' : 'in-place inspector';
  for (const leave of ['Tab', 'Shift+Tab', 'script focus'] as const) {
    test(`${where}: an offset typed then left with ${leave} is committed`, async ({ page }) => {
      await open(page, detached);
      const x = inspector(page, detached).getByRole('spinbutton', { name: /^X/ }).first();
      await expect(x).toBeVisible();
      await x.click();
      await x.fill('25');
      if (leave === 'script focus') {
        await page.evaluate(() => {
          const b = document.createElement('button');
          b.textContent = 'elsewhere';
          document.body.append(b);
          b.focus();
        });
      } else {
        await page.keyboard.press(leave);
      }
      await expect.poll(() => lastOffsetX(page)).toBe(25);
      await expect(x).toHaveValue('25');
    });
  }
}
