import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { makeImages, near, samplePixels } from './helpers';

type El = HTMLElement & {
  images: Array<{ src: string; alt: string; label: string }>;
  mode: string;
  fit: string;
  activeIndex: number;
  compareIndex: number;
};

async function setup(page: Page, three = false) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/');
  const [red, blue, green] = await makeImages(page, [
    { w: 200, h: 150, draw: "ctx.fillStyle = '#f00'; ctx.fillRect(0, 0, w, h);" },
    { w: 200, h: 150, draw: "ctx.fillStyle = '#00f'; ctx.fillRect(0, 0, w, h);" },
    { w: 200, h: 150, draw: "ctx.fillStyle = '#0f0'; ctx.fillRect(0, 0, w, h);" },
  ]);
  const el = page.locator('#demo-compare');
  await el.evaluate(
    (node, { red, blue, green, three }) => {
      const e = node as El;
      const w = window as unknown as { commits: Array<[number, string]>; sel: unknown[] };
      w.commits = [];
      w.sel = [];
      e.addEventListener('y11n-selection-change', (ev) => w.sel.push((ev as CustomEvent).detail));
      const imgs = [
        { src: red, alt: 'Red', label: 'Red' },
        { src: blue, alt: 'Blue', label: 'Blue' },
      ];
      if (three) imgs.push({ src: green, alt: 'Green', label: 'Green' });
      e.images = imgs;
      e.mode = 'toggle';
      const vp = e.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      new MutationObserver(() => w.commits.push([performance.now(), vp.dataset['blinkShown'] ?? ''])).observe(vp, {
        attributes: true,
        attributeFilter: ['data-blink-shown'],
      });
    },
    { red: red!, blue: blue!, green: green!, three },
  );
  await page.waitForFunction(() => {
    const e = document.querySelector('#demo-compare')!;
    return [...e.shadowRoot!.querySelectorAll('.stage-layer img')].filter((i) => (i as HTMLImageElement).complete).length >= 2;
  });
  return el;
}

const commits = (page: Page) =>
  page.evaluate(() => (window as unknown as { commits: Array<[number, string]> }).commits.filter(([, v]) => v !== ''));

test.describe('<y11n-image-compare> Blink', () => {
  test('alternates the pair at rate 2, display-only; Stop restores the selection', async ({ page }) => {
    const el = await setup(page);
    const viewport = el.locator('[data-ref="stage-viewport"]');
    const vb = (await viewport.boundingBox())!;
    const pt = [{ x: vb.width / 2, y: vb.height / 2 }];
    const btn = el.locator('[data-ref="blink-btn"]');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect(el.locator('[data-ref="stage-badge"]')).toHaveText('Blinking Red ↔ Blue');
    await expect(el.locator('[data-ref="toggle-status"]')).toHaveText('Blinking Red ↔ Blue');
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const [c] = await samplePixels(page, viewport, pt);
      if (near(c!, [255, 0, 0])) seen.add('red');
      if (near(c!, [0, 0, 255])) seen.add('blue');
      await page.waitForTimeout(150);
    }
    expect([...seen].sort()).toEqual(['blue', 'red']);
    // Display-only: selection, attributes and events unchanged
    expect(await el.evaluate((n) => [(n as El).activeIndex, (n as El).compareIndex, n.getAttribute('active-index')])).toEqual([0, 1, null]);
    expect(await page.evaluate(() => (window as unknown as { sel: unknown[] }).sel)).toEqual([]);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(500);
    const [after] = await samplePixels(page, viewport, pt);
    expect(near(after!, [255, 0, 0]), `restored ${after}`).toBe(true);
    await expect(el.locator('[data-ref="stage-badge"]')).toContainText('Red');
  });

  test('never more than 3 switches in any rolling second, ≥350 ms apart, across stop, restart and rate changes', async ({ page }) => {
    const el = await setup(page);
    const btn = el.locator('[data-ref="blink-btn"]');
    const rate = el.locator('[data-ref="blink-rate"]');
    await rate.fill('3');
    await btn.click();
    await page.waitForTimeout(1500);
    await btn.click(); // stop (restoration may be paced)
    await page.waitForTimeout(50);
    await btn.click(); // immediate restart
    await page.waitForTimeout(800);
    await rate.fill('1');
    await page.waitForTimeout(300);
    await rate.fill('3');
    await page.waitForTimeout(1500);
    await btn.click();
    await page.waitForTimeout(600);
    const times = (await commits(page)).map(([t]) => t);
    expect(times.length).toBeGreaterThan(4);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!, `gap ${i}`).toBeGreaterThanOrEqual(349);
    for (let i = 0; i < times.length; i++) {
      const inWindow = times.filter((t) => t >= times[i]! && t < times[i]! + 1000).length;
      expect(inWindow).toBeLessThanOrEqual(3);
    }
  });

  test('cycles every image in the all-images scope', async ({ page }) => {
    const el = await setup(page, true);
    await el.locator('[data-ref="blink-btn"]').click();
    await expect(el.locator('[data-ref="stage-badge"]')).toHaveText('Blinking all images');
    await page.waitForTimeout(1800);
    const shown = (await commits(page)).map(([, v]) => v);
    // In order: Blue, Green, then back to Red
    expect(shown.slice(0, 3)).toEqual(['1', '2', '0'].slice(0, Math.min(3, shown.length)));
    expect(shown).toEqual(expect.arrayContaining(['1', '2']));
  });

  test('is unavailable under reduced motion, keeps focus, and stops when the preference turns on', async ({ page }) => {
    const el = await setup(page);
    const btn = el.locator('[data-ref="blink-btn"]');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await expect(btn).toHaveAttribute('aria-disabled', 'true');
    await expect(el.locator('[data-ref="blink-reason"]')).toHaveText('Blink is off because your system asks for reduced motion.');
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await expect(btn).toBeFocused();
  });

  test('locks alignment editing and hides warp handles while running; the Pan Pad stays', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-action="toggle-inspector"]').click();
    await el.locator('[data-fit="warp"]').click();
    await expect(el.locator('[data-ref="warp-overlay"]')).toBeVisible();
    await el.locator('[data-fit="warp"]').focus();
    await el.locator('[data-ref="blink-btn"]').click();
    await expect(el.locator('[data-ref="warp-overlay"]')).toBeHidden();
    await expect(el.locator('[data-fit="contain"]')).toBeDisabled();
    await expect(el.locator('[data-pan="center"]')).toBeEnabled();
    await el.locator('[data-ref="blink-btn"]').click();
    await page.waitForTimeout(500);
    await expect(el.locator('[data-fit="contain"]')).toBeEnabled();
  });

  test('a mode change stops it; disconnect inside the restoration window paints nothing', async ({ page }) => {
    const el = await setup(page);
    const btn = el.locator('[data-ref="blink-btn"]');
    await btn.click();
    await el.evaluate((n) => ((n as El).mode = 'fade'));
    await el.evaluate((n) => ((n as El).mode = 'toggle'));
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    // Wait for a switch to Blue, then stop right away and disconnect inside the window
    await expect.poll(async () => (await commits(page)).at(-1)?.[1]).toBe('1');
    const before = (await commits(page)).length;
    await el.evaluate((n) => {
      (n.shadowRoot!.querySelector('[data-ref="blink-btn"]') as HTMLButtonElement).click();
      n.remove();
    });
    await page.waitForTimeout(600);
    expect((await commits(page)).length).toBe(before);
  });

  test('Start is refused while a warp corner is being dragged', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-action="toggle-inspector"]').click();
    await el.locator('[data-fit="warp"]').click();
    const handle = el.locator('.warp-handle[data-corner="br"]');
    await handle.scrollIntoViewIfNeeded();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 30, box.y - 20, { steps: 5 });
    await el.locator('[data-ref="blink-btn"]').focus();
    await page.keyboard.press('Enter');
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'false');
    await page.mouse.up();
  });

  test('passes axe while running and when stopped', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-ref="blink-btn"]').click();
    const running = await new AxeBuilder({ page }).include('#demo-compare').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(running.violations).toEqual([]);
    await el.locator('[data-ref="blink-btn"]').click();
    await page.waitForTimeout(500);
    const stopped = await new AxeBuilder({ page }).include('#demo-compare').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(stopped.violations).toEqual([]);
  });

  test('review: a same-value fit write does not hand back unpaced; destroyControllers unlocks', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-ref="blink-btn"]').click();
    await expect.poll(async () => (await commits(page)).at(-1)?.[1]).toBe('1');
    const n = (await commits(page)).length;
    await el.evaluate((node) => ((node as El).fit = (node as El).fit));
    expect((await commits(page)).length).toBe(n);
    await el.evaluate((node) => (node as unknown as { destroyControllers: () => void }).destroyControllers());
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(el.locator('[data-ref="stage-badge"]')).not.toContainText('Blinking');
  });

  test('review 2: a no-op activeIndex write does not hand back unpaced', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-ref="blink-btn"]').click();
    await expect.poll(async () => (await commits(page)).at(-1)?.[1]).toBe('1');
    const t0 = (await commits(page)).at(-1)![0];
    await el.evaluate((node) => ((node as El).activeIndex = (node as El).activeIndex));
    await page.waitForTimeout(600);
    const after = (await commits(page)).filter(([t]) => t > t0);
    for (const [t] of after) expect(t - t0).toBeGreaterThanOrEqual(349);
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'false');
  });

  test('review 4: an author "static" override is not verification; Blink refuses', async ({ page }) => {
    const el = await setup(page);
    await el.evaluate((node) => {
      const e = node as El;
      e.images = e.images.map((img) => ({ ...img, animated: false })) as El['images'];
    });
    await page.waitForFunction(() => {
      const e = document.querySelector('#demo-compare')!;
      return [...e.shadowRoot!.querySelectorAll('.stage-layer img')].filter((i) => (i as HTMLImageElement).complete).length >= 2;
    });
    await el.locator('[data-ref="blink-btn"]').click();
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'false');
    expect(await commits(page)).toEqual([]);
  });

  test('review 3: ticks swap only Blink\'s own stills, never live images', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-ref="blink-btn"]').click();
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await commits(page)).length).toBeGreaterThan(1);
    const shown = await el.evaluate((n) => {
      const sr = n.shadowRoot!;
      const visibleImgs = [...sr.querySelectorAll<HTMLImageElement>('.overlay-canvas .stage-layer:not([hidden]) img')].filter((i) => !i.hidden);
      const stills = [...sr.querySelectorAll<HTMLCanvasElement>('.overlay-canvas canvas.blink-still')].filter((c) => !c.hidden && c.closest('[hidden]') === null);
      return { visibleImgs: visibleImgs.length, stills: stills.length, names: stills.map((c) => c.getAttribute('aria-label')) };
    });
    expect(shown.visibleImgs).toBe(0);
    expect(shown.stills).toBe(1);
    expect(['Red', 'Blue']).toContain(shown.names[0]);
    await el.locator('[data-ref="blink-btn"]').click();
    await page.waitForTimeout(500);
    expect(await el.evaluate((n) => n.shadowRoot!.querySelectorAll('canvas.blink-still').length)).toBe(0);
  });

  test('review 3: a label edit during Blink hands back paced', async ({ page }) => {
    const el = await setup(page);
    await el.locator('[data-ref="blink-btn"]').click();
    await expect.poll(async () => (await commits(page)).at(-1)?.[1]).toBe('1');
    const t0 = (await commits(page)).at(-1)![0];
    await el.evaluate((node) => {
      const e = node as El;
      e.images = e.images.map((img, i) => ({ ...img, label: `Renamed ${i}` }));
    });
    await page.waitForTimeout(600);
    for (const [t] of (await commits(page)).filter(([t]) => t > t0)) expect(t - t0).toBeGreaterThanOrEqual(349);
  });

  test('review 5: Blink refuses images larger than its still cap', async ({ page }) => {
    const el = await setup(page);
    const [big] = await makeImages(page, [{ w: 4200, h: 60, draw: "ctx.fillStyle = '#0f0'; ctx.fillRect(0, 0, w, h);" }]);
    await el.evaluate((node, src) => {
      const e = node as El;
      e.images = [e.images[0]!, { src, alt: 'Wide', label: 'Wide' }];
    }, big!);
    await page.waitForFunction(() => {
      const e = document.querySelector('#demo-compare')!;
      return [...e.shadowRoot!.querySelectorAll('.stage-layer img')].filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length >= 2;
    });
    await el.locator('[data-ref="blink-btn"]').click();
    await expect(el.locator('[data-ref="blink-btn"]')).toHaveAttribute('aria-pressed', 'false');
  });
});
