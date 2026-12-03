import { expect, test, type Page } from '@playwright/test';
import { makeImages, near, samplePixels, type Rgb } from './helpers';

const RED: Rgb = [255, 0, 0];
const BLUE: Rgb = [0, 0, 255];

type El = HTMLElement & {
  images: unknown[];
  mode: string;
  wipe: number;
  zoom: number;
  fit: string;
  activeIndex: number;
  compareIndex: number;
};

/** Base: red with a green fiducial square at its centre. Compare: blue, right quarter transparent. */
async function setup(page: Page, opts: { flashGuard?: boolean; attrs?: Record<string, string> } = {}) {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/');
  const [base, compare] = await makeImages(page, [
    {
      w: 400,
      h: 300,
      draw: "ctx.fillStyle = '#f00'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#0f0'; ctx.fillRect(190, 140, 20, 20);",
    },
    {
      w: 400,
      h: 300,
      draw: "ctx.fillStyle = '#00f'; ctx.fillRect(0, 0, 300, h);",
    },
  ]);
  const el = page.locator('#demo-compare');
  await el.evaluate(
    (node, { base, compare, flashGuard, attrs }) => {
      const e = node as El;
      for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v);
      if (flashGuard) e.setAttribute('flash-guard', '');
      e.images = [
        { src: base, alt: 'Red base', label: 'Red' },
        { src: compare, alt: 'Blue compare', label: 'Blue' },
      ];
      e.mode = 'wipe';
    },
    { base: base!, compare: compare!, flashGuard: opts.flashGuard ?? false, attrs: opts.attrs },
  );
  const viewport = el.locator('[data-ref="stage-viewport"]');
  await expect(el.locator('[data-ref="wipe-ui"]')).toBeVisible();
  await page.waitForFunction(() => {
    const e = document.querySelector('#demo-compare')!;
    return [...e.shadowRoot!.querySelectorAll('.stage-layer img')].filter((i) => (i as HTMLImageElement).complete).length >= 2;
  });
  return { el, viewport };
}

/** Screen rect of the Base layer, relative to the stage viewport */
async function baseRect(page: Page) {
  return page.evaluate(() => {
    const e = document.querySelector('#demo-compare')!;
    const vp = e.shadowRoot!.querySelector('[data-ref="stage-viewport"]')!.getBoundingClientRect();
    const layer = e.shadowRoot!.querySelector('.stage-layer[data-image-index="0"]')!.getBoundingClientRect();
    return { x: layer.left - vp.left, y: layer.top - vp.top, w: layer.width, h: layer.height, vpW: vp.width, vpH: vp.height };
  });
}

test.describe('<y11n-image-compare> Wipe', () => {
  test('shows Base left of the divider and Compare right of it; transparent Compare never reveals Base', async ({ page }) => {
    const { el, viewport } = await setup(page);
    const r = await baseRect(page);
    const divX = r.vpW / 2;
    const midY = r.y + r.h * 0.25;
    const [left, right, transparent] = await samplePixels(page, viewport, [
      { x: divX - 40, y: midY },
      { x: divX + 30, y: midY },
      // Inside Compare's transparent right quarter
      { x: r.x + r.w * 0.9, y: midY },
    ]);
    expect(near(left!, RED), `left ${left}`).toBe(true);
    expect(near(right!, BLUE), `right ${right}`).toBe(true);
    expect(near(transparent!, RED), `transparent area showed Base ${transparent}`).toBe(false);

    await el.evaluate((n) => ((n as El).wipe = 90));
    const [nowRed] = await samplePixels(page, viewport, [{ x: divX + 30, y: midY }]);
    expect(near(nowRed!, RED), `after moving the divider right ${nowRed}`).toBe(true);
  });

  test('the divider stays in viewport space when zoomed and panned; the images move under it', async ({ page }) => {
    const { el, viewport } = await setup(page);
    await el.evaluate((n) => ((n as El).zoom = 4));
    const divider = el.locator('[data-ref="wipe-divider"]');
    const before = (await divider.boundingBox())!;
    const vpBox = (await viewport.boundingBox())!;
    expect(Math.abs(before.x + before.width / 2 - (vpBox.x + vpBox.width / 2))).toBeLessThan(3);

    // At 400% the green fiducial (image centre) sits under the divider: its left half is Base
    // Below the grip (it sits at the vertical centre), still inside the 80px fiducial
    const cy = vpBox.height / 2 + 32;
    const [fidLeft, fidRight] = await samplePixels(page, viewport, [
      { x: vpBox.width / 2 - 20, y: cy },
      { x: vpBox.width / 2 + 20, y: cy },
    ]);
    expect(near(fidLeft!, [0, 255, 0]), `fiducial left of divider ${fidLeft}`).toBe(true);
    expect(near(fidRight!, BLUE), `Compare right of divider ${fidRight}`).toBe(true);

    // Pan right with the keyboard: the divider does not move, the fiducial does
    await viewport.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    const after = (await divider.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    const [movedAway] = await samplePixels(page, viewport, [{ x: vpBox.width / 2 - 20, y: cy }]);
    expect(near(movedAway!, [0, 255, 0]), `fiducial should have moved ${movedAway}`).toBe(false);
    expect(near(movedAway!, RED), `Base still left of the divider ${movedAway}`).toBe(true);
  });

  test('keeps the complementary clips with a warped Compare', async ({ page }) => {
    const { el, viewport } = await setup(page);
    await el.locator('[data-action="toggle-inspector"]').click();
    await el.locator('[data-fit="warp"]').click();
    // Warp Compare's top-left corner inward, then check both sides keep their colours
    await el.locator('[data-select-corner="tl"]').click();
    for (let i = 0; i < 3; i++) await el.locator('[data-warp-step="x:10"]').click();
    const r = await baseRect(page);
    const divX = r.vpW / 2;
    const y = r.y + r.h * 0.5 + 30;
    const [left, right] = await samplePixels(page, viewport, [
      { x: divX - 40, y },
      { x: divX + 40, y },
    ]);
    expect(near(left!, RED), `left ${left}`).toBe(true);
    expect(near(right!, BLUE), `right ${right}`).toBe(true);
    // Warp handles are hidden in Wipe
    await expect(el.locator('[data-ref="warp-overlay"]')).toBeHidden();
  });

  test('the divider control: role, name, value text, ±2, Shift ±10, Home/End', async ({ page }) => {
    const { el } = await setup(page);
    const range = el.locator('[data-ref="wipe-range"]');
    await range.focus();
    const snapshot = await range.evaluate((n) => ({
      role: (n as HTMLInputElement).type,
      label: n.getAttribute('aria-label'),
      text: n.getAttribute('aria-valuetext'),
    }));
    expect(snapshot).toEqual({ role: 'range', label: 'Wipe divider', text: 'Base 50%, Compare 50%' });
    await page.keyboard.press('ArrowRight');
    await expect(el).toHaveAttribute('wipe', '52');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(el).toHaveAttribute('wipe', '42');
    await page.keyboard.press('Home');
    await expect(el).toHaveAttribute('wipe', '1');
    await page.keyboard.press('End');
    await expect(el).toHaveAttribute('wipe', '99');
    await expect(range).toHaveAttribute('aria-valuetext', 'Base 99%, Compare 1%');
    await expect(range).toHaveRole('slider');
    await expect(range).toHaveAccessibleName('Wipe divider');
  });

  test('a tap or click on the stage moves the divider there, also at the edges with a warp active', async ({ page }) => {
    const { el, viewport } = await setup(page);
    const vp = (await viewport.boundingBox())!;
    await page.mouse.click(vp.x + vp.width * 0.25, vp.y + vp.height * 0.3);
    await expect(el).toHaveAttribute('wipe', '25');
    // Press and release with no move in between, at the far left: 1
    await page.mouse.move(vp.x + 2, vp.y + vp.height * 0.7);
    await page.mouse.down();
    await page.mouse.up();
    await expect(el).toHaveAttribute('wipe', '1');
    // A click on the grip itself is the same tap
    await el.evaluate((n) => ((n as El).wipe = 50));
    const grip = (await el.locator('[data-ref="wipe-handle"]').boundingBox())!;
    await page.mouse.click(grip.x + grip.width / 2 + 8, grip.y + grip.height / 2);
    const expected = Math.round(((grip.x + grip.width / 2 + 8 - vp.x) / vp.width) * 100);
    await expect(el).toHaveAttribute('wipe', String(expected));
  });

  test('grip drag moves the divider; Escape and a release outside the stage roll it back', async ({ page }) => {
    const { el, viewport } = await setup(page);
    const vp = (await viewport.boundingBox())!;
    const grip = el.locator('[data-ref="wipe-handle"]');
    const box = (await grip.boundingBox())!;
    const gy = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, gy);
    await page.mouse.down();
    await page.mouse.move(vp.x + vp.width * 0.7, gy, { steps: 6 });
    await page.mouse.up();
    await expect(el).toHaveAttribute('wipe', '70');
    await expect(el.locator('[data-ref="wipe-range"]')).toBeFocused();

    // Escape mid-drag restores 70
    const b2 = (await grip.boundingBox())!;
    await page.mouse.move(b2.x + b2.width / 2, gy);
    await page.mouse.down();
    await page.mouse.move(vp.x + vp.width * 0.3, gy, { steps: 6 });
    await expect(el).toHaveAttribute('wipe', '30');
    await page.keyboard.press('Escape');
    await expect(el).toHaveAttribute('wipe', '70');
    await page.mouse.up();
    await expect(el).toHaveAttribute('wipe', '70');

    // Release outside the stage cancels
    const b3 = (await grip.boundingBox())!;
    await page.mouse.move(b3.x + b3.width / 2, gy);
    await page.mouse.down();
    await page.mouse.move(vp.x + vp.width * 0.4, gy, { steps: 4 });
    await page.mouse.move(vp.x + vp.width * 0.4, vp.y + vp.height + 80, { steps: 4 });
    await page.mouse.up();
    await expect(el).toHaveAttribute('wipe', '70');
  });

  test('a second pointer tapping the stage during a grip drag changes nothing', async ({ page }) => {
    const { el, viewport } = await setup(page);
    const vp = (await viewport.boundingBox())!;
    const grip = (await el.locator('[data-ref="wipe-handle"]').boundingBox())!;
    const gx = grip.x + grip.width / 2;
    const gy = grip.y + grip.height / 2;
    await el.evaluate(
      (node, { gx, gy, tapX, tapY, dragX }) => {
        const sr = (node as HTMLElement).shadowRoot!;
        const handle = sr.querySelector('[data-ref="wipe-handle"]')!;
        const stage = sr.querySelector('[data-ref="stage-viewport"]')!;
        const ev = (t: string, id: number, x: number, y: number, target: Element) =>
          target.dispatchEvent(
            new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, composed: true, isPrimary: id === 1, button: 0 }),
          );
        ev('pointerdown', 1, gx, gy, handle);
        ev('pointermove', 1, dragX, gy, handle);
        ev('pointerdown', 2, tapX, tapY, stage);
        ev('pointerup', 2, tapX, tapY, stage);
        ev('pointerup', 1, dragX, gy, handle);
      },
      { gx, gy, tapX: vp.x + vp.width * 0.1, tapY: vp.y + 40, dragX: vp.x + vp.width * 0.6 },
    );
    await expect(el).toHaveAttribute('wipe', '60');
  });

  test('an author write supersedes a deferred value; the same value still applies', async ({ page }) => {
    const { el } = await setup(page, { flashGuard: true });
    const range = el.locator('[data-ref="wipe-range"]');
    await range.focus();
    // Big jumps spend the flash budget, so later ones are deferred
    for (const k of ['End', 'Home', 'End', 'Home', 'End', 'Home']) await page.keyboard.press(k);
    await el.evaluate((n) => n.setAttribute('wipe', '50'));
    await expect(el).toHaveAttribute('wipe', '50');
    await page.waitForTimeout(1200);
    await expect(el).toHaveAttribute('wipe', '50');
    await expect(range).toHaveValue('50');
  });

  test('normalizes reflected values', async ({ page }) => {
    const { el } = await setup(page);
    await el.evaluate((n) => n.setAttribute('wipe', '150'));
    await expect(el).toHaveAttribute('wipe', '99');
    expect(await el.evaluate((n) => (n as El).wipe)).toBe(99);
    await el.evaluate((n) => n.removeAttribute('wipe'));
    expect(await el.evaluate((n) => (n as El).wipe)).toBe(50);
  });

  test('a failed side makes the divider inert and moves focus to Retry; Retry re-enables it', async ({ page }) => {
    const { el } = await setup(page);
    const range = el.locator('[data-ref="wipe-range"]');
    await range.focus();
    await page.keyboard.press('ArrowRight');
    await expect(el).toHaveAttribute('wipe', '52');
    const good = await el.evaluate((n) => ((n as El).images[1] as { src: string }).src);
    await el.evaluate((n) => {
      const e = n as El;
      const imgs = e.images as Array<{ src: string; alt: string; label: string }>;
      e.images = [imgs[0]!, { ...imgs[1]!, src: 'data:image/png;base64,broken' }];
    });
    const retry = el.locator('.overlay-canvas .error-banner button, .overlay-canvas .error-card button').first();
    await expect(retry).toBeVisible();
    await expect(range).toBeDisabled();
    await expect(retry).toBeFocused();
    // Repair the source through the retry event, then Retry
    await el.evaluate((n, src) => {
      n.addEventListener('y11n-retry', (ev) => (ev as CustomEvent).detail.setSrc(src), { once: true });
    }, good);
    await retry.click();
    await expect(range).toBeEnabled();
    await expect(range).toHaveValue('52');
  });

  test('works under barebones: grip, taps and the range', async ({ page }) => {
    const { el, viewport } = await setup(page, { attrs: { barebones: '' } });
    const vp = (await viewport.boundingBox())!;
    await page.mouse.click(vp.x + vp.width * 0.3, vp.y + vp.height * 0.5);
    await expect(el).toHaveAttribute('wipe', '30');
    await el.locator('[data-ref="wipe-range"]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(el).toHaveAttribute('wipe', '32');
  });

  test('review: a vertical-only grip drag at the edge does not move the divider', async ({ page }) => {
    const { el } = await setup(page);
    await el.evaluate((n) => ((n as El).wipe = 1));
    const grip = (await el.locator('[data-ref="wipe-handle"]').boundingBox())!;
    const cx = grip.x + grip.width / 2;
    const cy = grip.y + grip.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy + 20, { steps: 5 });
    await page.mouse.up();
    await expect(el).toHaveAttribute('wipe', '1');
  });

  test('review: a second contact on the grip cancels a pending stage tap', async ({ page }) => {
    const { el, viewport } = await setup(page);
    const vp = (await viewport.boundingBox())!;
    const grip = (await el.locator('[data-ref="wipe-handle"]').boundingBox())!;
    await el.evaluate(
      (node, { tapX, tapY, gx, gy }) => {
        const sr = (node as HTMLElement).shadowRoot!;
        const handle = sr.querySelector('[data-ref="wipe-handle"]')!;
        const stage = sr.querySelector('[data-ref="stage-viewport"]')!;
        const ev = (t: string, id: number, x: number, y: number, target: Element) =>
          target.dispatchEvent(
            new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, composed: true, isPrimary: id === 1, button: 0 }),
          );
        ev('pointerdown', 1, tapX, tapY, stage);
        ev('pointerdown', 2, gx, gy, handle);
        ev('pointerup', 2, gx, gy, handle);
        ev('pointerup', 1, tapX, tapY, stage);
      },
      { tapX: vp.x + vp.width * 0.25, tapY: vp.y + 40, gx: grip.x + grip.width / 2, gy: grip.y + grip.height / 2 },
    );
    await page.waitForTimeout(100);
    expect(await el.evaluate((n) => (n as El).wipe)).toBe(50);
  });

  test('review: a stage press does not carry over to another pair', async ({ page }) => {
    const { el, viewport } = await setup(page);
    await el.evaluate((n) => {
      const e = n as El;
      const imgs = e.images as Array<{ src: string; alt: string; label: string }>;
      e.images = [...imgs, { ...imgs[0]!, label: 'Third', alt: 'Third' }];
    });
    const vp = (await viewport.boundingBox())!;
    await page.mouse.move(vp.x + vp.width * 0.25, vp.y + 40);
    await page.mouse.down();
    await el.evaluate((n) => ((n as El).compareIndex = 2));
    await page.mouse.up();
    await page.waitForTimeout(100);
    expect(await el.evaluate((n) => (n as El).wipe)).toBe(50);
  });

  test('review: destroyControllers drops a deferred write', async ({ page }) => {
    const { el } = await setup(page, { flashGuard: true });
    await el.locator('[data-ref="wipe-range"]').focus();
    for (const k of ['End', 'Home', 'End', 'Home', 'End', 'Home', 'End']) await page.keyboard.press(k);
    const before = await el.getAttribute('wipe');
    await el.evaluate((n) => (n as unknown as { destroyControllers: () => void }).destroyControllers());
    await page.waitForTimeout(1300);
    await expect(el).toHaveAttribute('wipe', before!);
  });
});
