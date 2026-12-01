import { expect, test } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string }>;
  mode: string;
  zoom: number;
};

test.describe('<y11n-image-compare> keyboard pan reversals', () => {
  test('reversing arrow keys over the flash budget is delayed, never dropped', async ({ page }) => {
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const bands = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 400;
      const ctx = c.getContext('2d')!;
      for (let x = 0; x < 1200; x += 48) {
        ctx.fillStyle = (x / 48) % 2 === 0 ? '#000' : '#fff';
        ctx.fillRect(x, 0, 48, 400);
      }
      return c.toDataURL('image/png');
    });
    await page.evaluate((bands) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: bands, alt: 'Bands A', label: 'A' },
        { src: bands, alt: 'Bands B', label: 'B' },
      ];
      el.mode = 'toggle';
      el.zoom = 4;
      const w = window as unknown as { pans: Array<{ x: number; t: number }> };
      w.pans = [];
      el.addEventListener('y11n-view-change', (e) => {
        w.pans.push({ x: (e as CustomEvent<{ panX: number }>).detail.panX, t: performance.now() });
      });
    }, bands);
    await page.waitForTimeout(1100);
    const viewport = page.locator('#demo-compare [data-ref="stage-viewport"]');
    await viewport.focus();

    // One step to learn the step size and the start position
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1100);
    const first = await page.evaluate(() => (window as unknown as { pans: Array<{ x: number }> }).pans);
    expect(first).toHaveLength(1);
    const start = first[0]!.x;
    const step = Math.abs(start);
    expect(step).toBeGreaterThan(0);

    // Rapid alternation: net = 3 more steps right
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'];
    for (const key of keys) await page.keyboard.press(key);

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { pans: Array<{ x: number }> }).pans.at(-1)!.x))
      .toBeCloseTo(start - 3 * step, 3);

    // WCAG 2.3.1: direction reversals actually shown stay within 4 per second
    const pans = await page.evaluate(() => (window as unknown as { pans: Array<{ x: number; t: number }> }).pans);
    const reversals: number[] = [];
    for (let i = 2; i < pans.length; i++) {
      const prev = Math.sign(pans[i - 1]!.x - pans[i - 2]!.x);
      const dir = Math.sign(pans[i]!.x - pans[i - 1]!.x);
      if (prev !== 0 && dir !== 0 && dir !== prev) reversals.push(pans[i]!.t);
    }
    for (const t of reversals) {
      expect(reversals.filter((u) => u >= t && u - t < 1000).length).toBeLessThanOrEqual(4);
    }
  });
});
