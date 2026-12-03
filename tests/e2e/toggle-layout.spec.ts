import { expect, test, type Page } from '@playwright/test';
import { makeImages } from './helpers';

type El = HTMLElement & {
  images: Array<{ src: string; alt: string; label: string }>;
  mode: string;
  activeIndex: number;
};

async function setup(page: Page, width: number, labels: string[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  const srcs = await makeImages(
    page,
    labels.map((_, i) => ({ w: 300, h: 200, draw: `ctx.fillStyle = '${['#c00', '#00c', '#0a0'][i]}'; ctx.fillRect(0, 0, w, h);` })),
  );
  const el = page.locator('#demo-compare');
  await el.evaluate(
    (node, { srcs, labels }) => {
      const e = node as El;
      e.images = srcs.map((src, i) => ({ src, alt: labels[i]!, label: labels[i]! }));
      e.mode = 'toggle';
    },
    { srcs, labels },
  );
  await expect(el.locator('[data-ref="toggle-status"]')).toHaveText(`1/${labels.length}: ${labels[0]}`);
  return el;
}

const stageTop = (el: ReturnType<Page['locator']>) =>
  el.locator('[part="stage"]').evaluate((n) => n.getBoundingClientRect().top);

test.describe('<y11n-image-compare> Toggle layout', () => {
  for (const width of [1366, 1100, 900]) {
    test(`switching images never moves the stage (${width}px)`, async ({ page }) => {
      const labels = ['v1', 'Current — v3, a much longer label than the first'];
      const el = await setup(page, width, labels);
      const status = el.locator('[data-ref="toggle-status"]');
      const top = await stageTop(el);
      await el.locator('[data-action="next-image"]').click();
      await expect(status).toHaveText(`2/2: ${labels[1]}`);
      expect(await stageTop(el)).toBe(top);
      await el.locator('[data-action="next-image"]').click();
      await expect(status).toHaveText(`1/2: ${labels[0]}`);
      expect(await stageTop(el)).toBe(top);
    });
  }

  test('the width reservations are hidden from assistive technology and follow the labels', async ({ page }) => {
    const el = await setup(page, 1366, ['Short', 'A longer second label']);
    const sizers = el.locator('[data-ref="toggle-status-sizers"]');
    await expect(sizers).toHaveAttribute('aria-hidden', 'true');
    await expect(sizers).toHaveCSS('visibility', 'hidden');
    await expect(sizers.locator('span')).toHaveText(['1/2: Short', '2/2: A longer second label', 'Blinking Short ↔ A longer second label']);
    await el.evaluate((node) => {
      const e = node as El;
      e.images = [...e.images, { src: e.images[0]!.src, alt: 'Third', label: 'Third' }];
    });
    await expect(sizers.locator('span')).toHaveText(['1/3: Short', '2/3: A longer second label', '3/3: Third', 'Blinking all images']);
  });
});
