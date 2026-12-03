import { expect, test, type Page } from '@playwright/test';
import { makeImages } from './helpers';

type Detail = {
  status: string;
  revision: number;
  percentChanged: number | null;
  label: string | null;
  sampled: boolean;
  inconclusive: boolean;
  reason: string | null;
  baseIndex: number | null;
  compareIndex: number | null;
};

type El = HTMLElement & {
  diffDescription: string;
  images: Array<{ src: string; alt: string; label: string }>;
  mode: string;
  diffGain: number;
  zoom: number;
  measureDiff: boolean;
  diffSummary: Detail | null;
  activeIndex: number;
  compareIndex: number;
};

/** Base: all red. Compare: left half red, right half blue (exactly 50% differs). */
async function setup(page: Page, { measure = true, mode = 'side-by-side' } = {}) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/');
  const [red, half, other] = await makeImages(page, [
    { w: 200, h: 100, draw: "ctx.fillStyle = '#f00'; ctx.fillRect(0, 0, w, h);" },
    { w: 200, h: 100, draw: "ctx.fillStyle = '#f00'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#00f'; ctx.fillRect(100, 0, 100, h);" },
    { w: 200, h: 100, draw: "ctx.fillStyle = '#0f0'; ctx.fillRect(0, 0, w, h);" },
  ]);
  const el = page.locator('#demo-compare');
  await el.evaluate(
    (node, { red, half, other, measure, mode }) => {
      const e = node as El;
      (window as unknown as { diffLog: Detail[] }).diffLog = [];
      e.addEventListener('y11n-diff-change', (ev) => {
        (window as unknown as { diffLog: Detail[] }).diffLog.push((ev as CustomEvent<Detail>).detail);
      });
      e.diffDescription = '';
      e.images = [
        { src: red, alt: 'Red', label: 'Red' },
        { src: half, alt: 'Half', label: 'Half' },
        { src: other, alt: 'Green', label: 'Green' },
      ];
      e.mode = mode;
      if (measure) e.setAttribute('measure-diff', '');
    },
    { red: red!, half: half!, other: other!, measure, mode },
  );
  return el;
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { diffLog: Detail[] }).diffLog.slice());

test.describe('<y11n-image-compare> measure-diff', () => {
  test('publishes Difference’s settled result: 50% for a half-changed pair, equal to diffSummary', async ({ page }) => {
    const el = await setup(page);
    expect(await log(page)).toEqual([]);
    await el.evaluate((n) => ((n as El).mode = 'difference'));
    await expect.poll(async () => (await log(page)).length).toBe(1);
    const [first] = await log(page);
    expect(first).toEqual({
      status: 'ready',
      revision: 1,
      percentChanged: 50,
      label: '50%',
      sampled: false,
      inconclusive: false,
      reason: null,
      baseIndex: 0,
      compareIndex: 1,
    });
    expect(await el.evaluate((n) => (n as El).diffSummary)).toEqual(first);
    expect(await el.evaluate((n) => Object.isFrozen((n as El).diffSummary))).toBe(true);
  });

  test('without the attribute, nothing is published', async ({ page }) => {
    const el = await setup(page, { measure: false });
    await el.evaluate((n) => ((n as El).mode = 'difference'));
    await expect(el.locator('[data-ref="diff-metrics"]')).toContainText('50%');
    expect(await log(page)).toEqual([]);
    expect(await el.evaluate((n) => (n as El).diffSummary)).toBeNull();
  });

  test('Gain is presentation only: no event, the note is rebuilt', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    await el.evaluate((n) => ((n as El).diffGain = 6));
    await expect(el.locator('[data-ref="diff-spatial-text"]')).toContainText('amplified 6×');
    await page.waitForTimeout(300);
    expect((await log(page)).length).toBe(1);
  });

  test('a Gain change before the first result still lets the original computation complete', async ({ page }) => {
    const el = await setup(page);
    await el.evaluate((n) => {
      (n as El).mode = 'difference';
      (n as El).diffGain = 4;
    });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    await expect(el.locator('[data-ref="diff-spatial-text"]')).toContainText('amplified 4×');
  });

  test('stale once outside Difference on a pair change; never on camera moves; a new result on return', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    await el.evaluate((n) => ((n as El).mode = 'fade'));
    await el.evaluate((n) => ((n as El).zoom = 3));
    expect((await log(page)).map((d) => d.status)).toEqual(['ready']);
    await el.evaluate((n) => ((n as El).compareIndex = 2));
    await el.evaluate((n) => ((n as El).compareIndex = 1));
    expect((await log(page)).map((d) => [d.status, d.revision])).toEqual([
      ['ready', 1],
      ['stale', 1],
    ]);
    await el.evaluate((n) => ((n as El).mode = 'difference'));
    await expect.poll(async () => (await log(page)).length).toBe(3);
    expect((await log(page))[2]).toMatchObject({ status: 'ready', revision: 2, percentChanged: 50 });
  });

  test('a y11n-images-change listener reads diffSummary as stale', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    const seen = await el.evaluate((n) => {
      const e = n as El;
      let status = '';
      e.addEventListener('y11n-images-change', () => (status = e.diffSummary?.status ?? 'null'), { once: true });
      e.images = [e.images[1]!, e.images[0]!];
      return status;
    });
    expect(seen).toBe('stale');
  });

  test('disable publishes unavailable/disabled at once and clears the getter first', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    const inListener = await el.evaluate((n) => {
      const e = n as El;
      let summary: unknown = 'unset';
      e.addEventListener('y11n-diff-change', () => (summary = e.diffSummary), { once: true });
      e.setAttribute('measure-diff', 'false');
      return summary;
    });
    expect(inListener).toBeNull();
    expect((await log(page))[1]).toMatchObject({ status: 'unavailable', reason: 'disabled', percentChanged: null });
    // Re-enabling in Difference publishes the settled result again
    await el.evaluate((n) => n.setAttribute('measure-diff', ''));
    expect((await log(page))[2]).toMatchObject({ status: 'ready', percentChanged: 50 });
  });

  test('a forced readback failure is readback-failed with a visible notice; Measure again recovers', async ({ page }) => {
    const el = await setup(page);
    await page.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const orig = proto.getImageData;
      (window as unknown as { restoreReadback: () => void }).restoreReadback = () => (proto.getImageData = orig);
      proto.getImageData = function () {
        throw new Error('simulated readback failure');
      };
    });
    await el.evaluate((n) => ((n as El).mode = 'difference'));
    await expect.poll(async () => (await log(page)).length).toBe(1);
    expect((await log(page))[0]).toMatchObject({ status: 'unavailable', reason: 'readback-failed', revision: 0 });
    await expect(el.locator('.overlay-canvas .error-card:not([hidden])')).toContainText('could not read');
    const again = el.locator('[data-ref="measure-again-btn"]');
    await expect(again).toBeVisible();
    await page.evaluate(() => (window as unknown as { restoreReadback: () => void }).restoreReadback());
    await again.click();
    await expect.poll(async () => (await log(page)).length).toBe(2);
    expect((await log(page))[1]).toMatchObject({ status: 'ready', percentChanged: 50 });
    await expect(again).toBeHidden();
  });

  test('a tainting cross-origin image is cors-blocked', async ({ page }) => {
    const el = await setup(page);
    await page.route('https://cross-origin-test.invalid/**', async (route) => {
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      );
      await route.fulfill({ status: 200, contentType: 'image/png', body: png });
    });
    await el.evaluate((n) => {
      const e = n as El;
      e.images = [
        { src: 'https://cross-origin-test.invalid/a.png', alt: 'A', label: 'A' },
        { src: 'https://cross-origin-test.invalid/b.png', alt: 'B', label: 'B' },
      ];
      e.mode = 'difference';
    });
    await expect.poll(async () => (await log(page)).map((d) => d.reason)).toContain('cors-blocked');
  });

  test('a warp drag holds results and live text until it ends, then delivers one settled result', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    await el.locator('[data-action="toggle-inspector"]').click();
    await el.locator('[data-fit="warp"]').click();
    await expect.poll(async () => (await log(page)).length).toBe(3);
    const before = (await log(page)).length;
    const live = el.locator('[data-ref="diff-status-live"]');
    const liveBefore = await live.textContent();
    const handle = el.locator('.warp-handle[data-corner="br"]');
    await handle.scrollIntoViewIfNeeded();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 30, { steps: 8 });
    await page.waitForTimeout(400);
    expect((await log(page)).length).toBe(before);
    expect(await live.textContent()).toBe(liveBefore);
    await page.mouse.up();
    // Commit makes the old result stale, then the new computation publishes one ready
    await expect.poll(async () => (await log(page)).slice(before).map((d) => d.status)).toEqual(['stale', 'ready']);
    await expect(live).not.toHaveText(liveBefore ?? '');
  });

  test('a pair dropping below two images publishes too-few-images', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect.poll(async () => (await log(page)).length).toBe(1);
    await el.evaluate((n) => {
      const e = n as El;
      e.images = [e.images[0]!];
    });
    const last = (await log(page)).at(-1)!;
    expect(last).toMatchObject({ status: 'unavailable', reason: 'too-few-images', baseIndex: null });
  });

  test('the legend explains the map in the panel and, under no-controls, on the stage', async ({ page }) => {
    const el = await setup(page, { mode: 'difference' });
    await expect(el.locator('[data-ref="diff-legend"]')).toHaveText('Black: no difference. Any other colour: the images differ there.');
    await el.locator('[data-action="toggle-diff-invert"]').click();
    await expect(el.locator('[data-ref="diff-legend"]')).toHaveText('White: no difference. Any other colour: the images differ there.');
    await el.evaluate((n) => n.setAttribute('no-controls', ''));
    await expect(el.locator('[data-ref="diff-stage-legend"]')).toBeVisible();
    await expect(el.locator('[data-ref="diff-status-live"]')).toContainText('White: no difference');
  });

  test('a measureDiff property set before upgrade is replayed', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(() => {
      const el = document.createElement('y11n-late-measure') as HTMLElement & { measureDiff: boolean };
      el.measureDiff = true;
      document.body.append(el);
      const Base = customElements.get('y11n-image-compare')!;
      customElements.define('y11n-late-measure', class extends Base {});
      return { attr: el.hasAttribute('measure-diff'), prop: el.measureDiff, own: Object.prototype.hasOwnProperty.call(el, 'measureDiff') };
    });
    expect(result).toEqual({ attr: true, prop: true, own: false });
  });

  test('review: measureDiff = true replaces measure-diff="false"', async ({ page }) => {
    const el = await setup(page, { measure: false, mode: 'difference' });
    await el.evaluate((n) => n.setAttribute('measure-diff', 'false'));
    await el.evaluate((n) => ((n as El).measureDiff = true));
    expect(await el.evaluate((n) => (n as El).measureDiff)).toBe(true);
    await expect.poll(async () => (await log(page)).map((d) => d.status)).toContain('ready');
  });

  test('review: too-few-images only when a pair drops, also outside Difference', async ({ page }) => {
    const el = await setup(page, { mode: 'side-by-side' });
    await el.evaluate((n) => {
      const e = n as El;
      e.images = [e.images[0]!];
    });
    expect((await log(page)).map((d) => d.reason)).toEqual(['too-few-images']);
    await el.evaluate((n) => {
      const e = n as El;
      e.removeAttribute('measure-diff');
      e.images = [];
      e.mode = 'difference';
      e.setAttribute('measure-diff', '');
    });
    expect((await log(page)).filter((d) => d.reason === 'too-few-images')).toHaveLength(1);
  });

  test('review: Retry of the same URL keeps load-failed until the new outcome', async ({ page }) => {
    const el = await setup(page, { measure: false });
    const half = await el.evaluate((n) => (n as El).images[1]!.src);
    const body = Buffer.from(half.split(',')[1]!, 'base64');
    let calls = 0;
    await page.route('https://flaky.test/**', async (route) => {
      calls += 1;
      if (calls === 1) await route.fulfill({ status: 404, body: 'nope' });
      else await route.fulfill({ status: 200, contentType: 'image/png', body, headers: { 'access-control-allow-origin': '*' } });
    });
    await el.evaluate((n) => {
      const e = n as El;
      e.images = [e.images[0]!, { src: 'https://flaky.test/half.png', alt: 'Half', label: 'Half', crossorigin: 'anonymous' } as never];
      e.mode = 'difference';
      e.setAttribute('measure-diff', '');
    });
    await expect.poll(async () => (await log(page)).map((d) => d.reason ?? d.status)).toEqual(['load-failed']);
    await el.locator('.overlay-canvas .error-banner button, .overlay-canvas .error-card button').first().click();
    await expect.poll(async () => (await log(page)).at(-1)?.status, { timeout: 8000 }).toBe('ready');
    expect((await log(page)).map((d) => d.status)).toEqual(['unavailable', 'ready']);
  });

  test('review 2: turning measure-diff on during a pan publishes once the pan ends', async ({ page }) => {
    const el = await setup(page, { measure: false, mode: 'difference' });
    await expect(el.locator('[data-ref="diff-metrics"]')).toContainText('50%');
    await el.evaluate((n) => ((n as El).zoom = 4));
    const vp = (await el.locator('[data-ref="stage-viewport"]').boundingBox())!;
    await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
    await page.mouse.down();
    await page.mouse.move(vp.x + vp.width / 2 + 40, vp.y + vp.height / 2, { steps: 5 });
    await el.evaluate((n) => n.setAttribute('measure-diff', ''));
    await page.mouse.up();
    await expect.poll(async () => (await log(page)).map((d) => d.status)).toEqual(['ready']);
  });
});
