import { expect, test } from '@playwright/test';

test.describe('<y11n-image-compare> Difference Gain slider', () => {
  test('dragging Gain keeps the slider in place and keeps the diff metrics visible', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const el = page.locator('#demo-compare');
    await el.evaluate((e) => {
      (e as HTMLElement & { mode: string }).mode = 'difference';
    });
    const badge = el.locator('[data-ref="diff-metrics"]');
    await expect(badge).toBeVisible();

    const slider = el.locator('#y11n-diff-slider');
    const start = (await slider.boundingBox())!;
    const y = start.y + start.height / 2;
    await page.mouse.move(start.x + 4, y);
    await page.mouse.down();
    const steps = 20;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(start.x + 4 + ((start.width - 8) * i) / steps, y);
      await page.waitForTimeout(40);
      const box = (await slider.boundingBox())!;
      expect(Math.abs(box.x - start.x)).toBeLessThan(1);
      expect(Math.abs(box.y - start.y)).toBeLessThan(1);
      await expect(badge).toBeVisible();
    }
    await page.mouse.up();

    await expect(slider).toHaveValue('10');
    // The re-measure still refreshes the Gain-dependent part of the summary
    await expect(el.locator('[data-ref="diff-spatial-text"]')).toContainText('amplified 10×');
  });

  test('a fast flick keeps the thumb on the pointer; the stage catches up within the flash budget', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const el = page.locator('#demo-compare');
    await el.evaluate((e) => {
      (e as HTMLElement & { mode: string }).mode = 'difference';
    });
    await page.waitForTimeout(1100);
    // Record every applied Gain (reflected attribute) with a timestamp
    await el.evaluate((e) => {
      const log: number[] = [];
      (window as unknown as { gainLog: number[] }).gainLog = log;
      new MutationObserver(() => log.push(performance.now())).observe(e, {
        attributes: true,
        attributeFilter: ['diff-gain'],
      });
    });

    const slider = el.locator('#y11n-diff-slider');
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    const xAt = (gain: number) => box.x + 8 + ((box.width - 16) * (gain - 1)) / 9;
    await page.mouse.move(xAt(1), y);
    await page.mouse.down();
    for (const gain of [10, 1, 10, 1, 10, 1, 7]) {
      await page.mouse.move(xAt(gain), y);
      await expect(slider).toHaveValue(String(gain));
      await expect(el.locator('[data-ref="diff-value"]')).toHaveText(`${gain}×`);
    }
    await page.mouse.up();

    // The stage settles on the user's final value instead of reverting the slider
    await expect.poll(() => el.evaluate((e) => (e as HTMLElement & { diffGain: number }).diffGain)).toBe(7);
    await expect(slider).toHaveValue('7');

    // WCAG 2.3.1 still holds: at most 4 applied changes in any 1s window
    const log = await page.evaluate(() => (window as unknown as { gainLog: number[] }).gainLog);
    for (let i = 0; i < log.length; i++) {
      expect(log.filter((t) => t >= log[i]! && t - log[i]! < 1000).length).toBeLessThanOrEqual(4);
    }
  });
});
