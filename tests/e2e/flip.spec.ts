import { expect, test, type Page } from '@playwright/test';
import { makeImages, near, samplePixels } from './helpers';

type El = HTMLElement & {
  images: Array<{ src: string; alt: string; label: string }>;
  mode: string;
  fade: number;
  fit: string;
  fitReference: string;
  activeIndex: number;
  compareIndex: number;
  measureDiff: boolean;
  diffSummary: { status: string } | null;
  swapPair: () => void;
};

/** Unequal aspect ratios with fiducials; a third image stays untouched */
async function setup(page: Page, opts: { three?: boolean; mode?: string } = {}) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/');
  const [a, b, c] = await makeImages(page, [
    { w: 300, h: 150, draw: "ctx.fillStyle = '#c00'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#0f0'; ctx.fillRect(140, 65, 20, 20);" },
    { w: 160, h: 200, draw: "ctx.fillStyle = '#00c'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#ff0'; ctx.fillRect(10, 10, 20, 20);" },
    { w: 100, h: 100, draw: "ctx.fillStyle = '#888'; ctx.fillRect(0, 0, w, h);" },
  ]);
  const el = page.locator('#demo-compare');
  await el.evaluate(
    (node, { a, b, c, three, mode }) => {
      const e = node as El;
      (window as unknown as { sel: unknown[] }).sel = [];
      e.addEventListener('y11n-selection-change', (ev) => (window as unknown as { sel: unknown[] }).sel.push((ev as CustomEvent).detail));
      e.fit = 'contain';
      e.fitReference = 'base';
      const imgs = [
        { src: a, alt: 'Wide', label: 'Wide' },
        { src: b, alt: 'Tall', label: 'Tall' },
      ];
      if (three) imgs.push({ src: c, alt: 'Grey', label: 'Grey' });
      e.images = imgs;
      e.mode = mode;
    },
    { a: a!, b: b!, c: c!, three: opts.three ?? false, mode: opts.mode ?? 'fade' },
  );
  await page.waitForFunction(() => {
    const e = document.querySelector('#demo-compare')!;
    return [...e.shadowRoot!.querySelectorAll('.stage-layer img')].filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length >= 2;
  });
  return el;
}

async function layerBoxes(page: Page, sel = '.overlay-canvas .stage-layer') {
  return page.evaluate((selector) => {
    const e = document.querySelector('#demo-compare')!;
    const out: Record<string, number[]> = {};
    for (const l of e.shadowRoot!.querySelectorAll<HTMLElement>(selector)) {
      if (l.hidden) continue;
      const r = l.getBoundingClientRect();
      out[l.dataset['imageIndex']!] = [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10);
    }
    return out;
  }, sel);
}

const selLog = (page: Page) => page.evaluate(() => (window as unknown as { sel: Array<Record<string, number>> }).sel.slice());

test.describe('<y11n-image-compare> Flip', () => {
  for (const mode of ['fade', 'onion-skin', 'difference', 'wipe', 'toggle']) {
    test(`${mode}: geometry is unchanged by Flip, with unequal images under fit-reference=base`, async ({ page }) => {
      const el = await setup(page, { mode });
      await page.evaluate(() => ((window as unknown as { sel: unknown[] }).sel.length = 0));
      const before = await layerBoxes(page);
      const flip = el.locator('[data-ref="swap-pair-btn"]');
      await expect(flip).toBeVisible();
      await flip.click();
      const after = await layerBoxes(page);
      for (const k of Object.keys(before)) {
        if (after[k]) expect(after[k], `layer ${k}`).toEqual(before[k]);
      }
      const log = await selLog(page);
      expect(log).toHaveLength(1);
      if (mode === 'toggle') {
        // The displayed image does not change, its role does
        expect(log[0]).toMatchObject({ activeIndex: 0, baseIndex: 1 });
      } else {
        expect(log[0]).toMatchObject({ activeIndex: 1, compareIndex: 0, baseIndex: 1 });
      }
    });
  }

  test('fade: the value mirrors and the opaque overlap composite is unchanged', async ({ page }) => {
    const el = await setup(page, { mode: 'fade' });
    await el.evaluate((n) => ((n as El).fade = 30));
    const viewport = el.locator('[data-ref="stage-viewport"]');
    const vb = (await viewport.boundingBox())!;
    const pts = [
      { x: vb.width / 2, y: vb.height / 2 + 30 },
      { x: vb.width / 2 - 40, y: vb.height / 2 - 20 },
    ];
    const before = await samplePixels(page, viewport, pts);
    await el.locator('[data-ref="swap-pair-btn"]').click();
    expect(await el.evaluate((n) => (n as El).fade)).toBe(70);
    const after = await samplePixels(page, viewport, pts);
    before.forEach((c, i) => expect(near(after[i]!, c, 6), `${c} vs ${after[i]}`).toBe(true));
  });

  test('side-by-side: the two panes trade places, pane-local geometry unchanged', async ({ page }) => {
    const el = await setup(page, { mode: 'side-by-side', three: true });
    const order = () =>
      el.evaluate((n) => [...n.shadowRoot!.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden])')].map((p) => p.dataset['paneIndex']));
    const local = () =>
      el.evaluate((n) => {
        const out: Record<string, number[]> = {};
        for (const p of n.shadowRoot!.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden])')) {
          const vp = p.querySelector('.sbs-pane-viewport')!.getBoundingClientRect();
          const layer = p.querySelector('.stage-layer')!.getBoundingClientRect();
          out[p.dataset['paneIndex']!] = [layer.x - vp.x, layer.y - vp.y, layer.width, layer.height, vp.width, vp.height].map((v) => Math.round(v));
        }
        return out;
      });
    expect(await order()).toEqual(['0', '1', '2']);
    const before = await local();
    await el.locator('[data-ref="swap-pair-btn"]').click();
    expect(await order()).toEqual(['1', '0', '2']);
    expect(await local()).toEqual(before);
    await expect(el.locator('[data-ref="flip-readout"]')).toHaveText('Base: Tall. Compare: Wide.');
  });

  test('offered in two-image Toggle; hidden in all-images scopes with three images', async ({ page }) => {
    const el = await setup(page, { mode: 'toggle' });
    await expect(el.locator('[data-ref="swap-pair-btn"]')).toBeVisible();
    const el3 = await setup(page, { mode: 'toggle', three: true });
    await expect(el3.locator('[data-ref="swap-pair-btn"]')).toBeHidden();
    await el3.evaluate((n) => ((n as El).mode = 'fade'));
    await expect(el3.locator('[data-ref="swap-pair-btn"]')).toBeVisible();
  });

  test('two-image Toggle: step, Flip twice and shrink from three images keep the roles distinct', async ({ page }) => {
    const el = await setup(page, { mode: 'toggle' });
    await el.locator('[data-action="next-image"]').click();
    const flip = el.locator('[data-ref="swap-pair-btn"]');
    await flip.click();
    await flip.click();
    const roles = () => el.locator('[data-ref="flip-readout"]').textContent();
    expect(await roles()).toBe('Base: Wide. Compare: Tall.');
    const el3 = await setup(page, { mode: 'toggle', three: true });
    await el3.evaluate((n) => {
      const e = n as El;
      e.images = e.images.slice(0, 2);
    });
    await expect(el3.locator('[data-ref="flip-readout"]')).toHaveText(/Base: (Wide|Tall)\. Compare: (Wide|Tall)\./);
    const text = (await el3.locator('[data-ref="flip-readout"]').textContent())!;
    expect(text.match(/Base: (\w+)/)![1]).not.toBe(text.match(/Compare: (\w+)/)![1]);
  });

  test('Set Base after Flip rebases and ends the pin', async ({ page }) => {
    const el = await setup(page, { mode: 'fade' });
    const before = await layerBoxes(page);
    await el.locator('[data-ref="swap-pair-btn"]').click();
    expect(await layerBoxes(page)).toEqual(before);
    await el.evaluate((n) => ((n as El).activeIndex = 0));
    await el.evaluate((n) => ((n as El).activeIndex = 1));
    // Base is now Tall for real: the reference box is Tall's, so the layers change
    expect(await layerBoxes(page)).not.toEqual(before);
  });

  test('Difference without a description keeps the map visible through Flip; measure-diff goes stale then ready', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await el.evaluate((n) => {
      (n as unknown as { diffDescription: string }).diffDescription = '';
      n.setAttribute('measure-diff', '');
    });
    const camera = el.locator('.overlay-canvas .camera-world');
    await expect.poll(() => el.evaluate((n) => (n as El).diffSummary?.status)).toBe('ready');
    await el.locator('[data-ref="swap-pair-btn"]').click();
    expect(await camera.evaluate((c) => (c as HTMLElement).hidden || (c as HTMLElement).style.visibility === 'hidden')).toBe(false);
    await expect.poll(() => el.evaluate((n) => (n as El).diffSummary?.status)).toBe('ready');
  });

  test('works by keyboard and is announced', async ({ page }) => {
    const el = await setup(page, { mode: 'wipe' });
    await el.locator('[data-ref="swap-pair-btn"]').focus();
    await page.keyboard.press('Enter');
    expect(await el.evaluate((n) => (n as El).activeIndex)).toBe(1);
    await page.keyboard.press(' ');
    expect(await el.evaluate((n) => (n as El).activeIndex)).toBe(0);
  });

  test('swapPair() is a no-op in Fade Sequence with three images', async ({ page }) => {
    const el = await setup(page, { mode: 'fade', three: true });
    await el.locator('[data-action="toggle-fade-scope"]').click();
    await page.evaluate(() => ((window as unknown as { sel: unknown[] }).sel.length = 0));
    await el.evaluate((n) => (n as El).swapPair());
    expect(await selLog(page)).toEqual([]);
  });

  test('an accepted Flip drops a queued Fade write; a rejected one keeps it', async ({ page }) => {
    const el = await setup(page, { mode: 'fade' });
    await el.evaluate((n) => n.setAttribute('flash-guard', ''));
    const slider = el.locator('[data-ref="fade-slider"]');
    // Spend the budget with big jumps until a write is deferred (the slider runs ahead of `fade`)
    await slider.focus();
    for (const k of ['End', 'Home', 'End', 'Home', 'End']) await page.keyboard.press(k);
    const queued = await slider.inputValue();
    const painted = await el.evaluate((n) => (n as El).fade);
    expect(Number(queued)).not.toBe(painted);
    // Budget exhausted: Flip is rejected and the queued write still lands later
    await el.locator('[data-ref="swap-pair-btn"]').click();
    expect(await el.evaluate((n) => (n as El).activeIndex)).toBe(0);
    await expect.poll(() => el.evaluate((n) => (n as El).fade), { timeout: 3000 }).toBe(Number(queued));
    // Accepted Flip with a fresh queued write: the write does not land
    await page.waitForTimeout(1100);
    await slider.focus();
    for (const k of ['Home', 'End', 'Home', 'End']) await page.keyboard.press(k);
    await page.waitForTimeout(1100);
    await page.keyboard.press('Home');
    await el.locator('[data-ref="swap-pair-btn"]').click();
    const after = await el.evaluate((n) => (n as El).fade);
    await page.waitForTimeout(1300);
    expect(await el.evaluate((n) => (n as El).fade)).toBe(after);
  });

  test('review: two-image Toggle keeps distinct roles in events after Flip and steps', async ({ page }) => {
    const el = await setup(page, { mode: 'toggle' });
    await el.locator('[data-ref="swap-pair-btn"]').click();
    await el.locator('[data-action="next-image"]').click();
    await el.locator('[data-action="next-image"]').click();
    const log = await selLog(page);
    for (const d of log) expect(d['baseIndex'], JSON.stringify(d)).not.toBe(d['compareIndex']);
    await expect(el.locator('[data-ref="flip-readout"]')).toHaveText('Base: Tall. Compare: Wide.');
  });

  test('review 2: a chip click in two-image Toggle keeps Base and Compare distinct', async ({ page }) => {
    const el = await setup(page, { mode: 'toggle' });
    await el.locator('[data-chip-index="1"]').click();
    for (const d of await selLog(page)) expect(d['baseIndex'], JSON.stringify(d)).not.toBe(d['compareIndex']);
  });
});
