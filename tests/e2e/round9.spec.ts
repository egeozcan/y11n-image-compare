import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; srcset?: string }>;
  mode: string;
  fit: string;
  fitReference: string;
  zoom: number;
  fade: number;
  activeIndex: number;
  exportMigrationState(): string;
};

const ANIMATED_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"><animate attributeName="fill" values="red;blue;red" dur="1s" repeatCount="indefinite"/></rect></svg>';
const STATIC_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"/></svg>';

async function pngDataUrls(page: Page, specs: Array<{ color: string; w: number; h: number }>): Promise<string[]> {
  return page.evaluate(
    (specs) =>
      specs.map(({ color, w, h }) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        return c.toDataURL('image/png');
      }),
    specs,
  );
}

async function addRegisteredIframe(page: Page, id: string): Promise<void> {
  await page.evaluate(async (id) => {
    const iframe = document.createElement('iframe');
    iframe.id = id;
    iframe.src = '/';
    iframe.style.width = '900px';
    iframe.style.height = '700px';
    document.body.prepend(iframe);
    await new Promise<void>((resolve) => iframe.addEventListener('load', () => resolve(), { once: true }));
    await iframe.contentWindow!.customElements.whenDefined('y11n-image-compare');
  }, id);
}

test.describe('<y11n-image-compare> Pi Review Round 9 regressions', () => {
  test('P0-1: A/F (Actual/Fit) shortcut alternation shares the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const make = (dark: boolean) => {
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = 1200;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 1200, 1200);
        if (dark) {
          ctx.fillStyle = '#000';
          ctx.fillRect(350, 350, 500, 500);
        }
        return c.toDataURL('image/png');
      };
      return [make(true), make(false)];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
    }, urls);
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      vp.focus();
      let n = 0;
      let prev = el.getAttribute('zoom');
      for (let i = 0; i < 8; i++) {
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 === 0 ? 'a' : 'f', bubbles: true, composed: true }));
        const now = el.getAttribute('zoom');
        if (now !== prev) n++;
        prev = now;
      }
      return n;
    });
    expect(changes).toBeLessThanOrEqual(4);
  });

  test('P0-2: inverse 1px stripes squeezed by Smallest+Stretch never report 0% changed', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const stripes = (shift: number) => {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 400;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 400, 400);
        ctx.fillStyle = '#fff';
        for (let x = shift; x < 400; x += 2) ctx.fillRect(x, 0, 1, 400);
        return c.toDataURL('image/png');
      };
      const small = document.createElement('canvas');
      small.width = 200;
      small.height = 200;
      small.getContext('2d')!.fillRect(0, 0, 200, 200);
      return [stripes(0), stripes(1), small.toDataURL('image/png')];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.fitReference = 'smallest';
      el.fit = 'stretch';
      el.mode = 'difference';
      el.zoom = 2;
    }, urls);
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('Difference');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
    await expect(page.locator('#demo-compare').locator('[data-ref="diff-metrics"]')).toContainText('100% changed');
  });

  test('P0-3: namespace-prefixed SMIL (<s:animate>) SVG is detected and paused', async ({ page }) => {
    await page.goto('/');
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"><s:animate attributeName="fill" values="red;blue;red" dur="1s" repeatCount="indefinite"/></rect></svg>';
    const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate(
      ({ url, other }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: url, alt: 'Prefixed SMIL', label: 'SMIL' },
          { src: other!, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'toggle';
      },
      { url, other },
    );
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.overlay-canvas .stage-layer[data-image-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P0-4: a response varying on Sec-Fetch-Dest is never trusted as static', async ({ page }) => {
    await page.route('**/dest-negotiated-r9.svg', async (route) => {
      // Playwright route headers omit Sec-Fetch-*; resourceType distinguishes <img> from fetch()
      const dest = route.request().resourceType() === 'image' ? 'image' : 'empty';
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        headers: { Vary: 'Sec-Fetch-Dest' },
        body: dest === 'image' ? ANIMATED_SVG : STATIC_SVG,
      });
    });
    await page.goto('/');
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/dest-negotiated-r9.svg', alt: 'Negotiated', label: 'Neg' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P0-5: Retry re-inspects the new response instead of reusing a failed verdict', async ({ page }) => {
    let served = 0;
    await page.route('**/review-retry-r9.jpg', async (route) => {
      served++;
      if (served <= 2) {
        await route.fulfill({ status: 404, headers: { 'Cache-Control': 'no-store' }, body: '' });
      } else {
        await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'Cache-Control': 'no-store' }, body: ANIMATED_SVG });
      }
    });
    await page.goto('/');
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: `${location.origin}/review-retry-r9.jpg`, alt: 'Retry me', label: 'Retry' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    const retry = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
    await expect(retry).toBeVisible();
    await expect.poll(() => served).toBeGreaterThanOrEqual(2);
    await retry.click();
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P1-6: setting activeIndex in Fade Sequence shows that stop and keeps the reference', async ({ page }) => {
    await page.goto('/');
    const urls = await pngDataUrls(page, [
      { color: '#c00', w: 480, h: 320 },
      { color: '#0c0', w: 200, h: 500 },
      { color: '#00c', w: 300, h: 300 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'fade';
    }, urls);
    await page.waitForTimeout(1100);
    await page.locator('#demo-compare').locator('[data-action="toggle-fade-scope"]').click();
    const result = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.fade = 0;
      const refBefore = (JSON.parse(el.exportMigrationState()) as { state: { referenceIndex: number } }).state.referenceIndex;
      el.activeIndex = 2;
      const st = (JSON.parse(el.exportMigrationState()) as { state: { referenceIndex: number } }).state;
      return { fade: el.fade, active: el.activeIndex, refBefore, refAfter: st.referenceIndex };
    });
    expect(result.active).toBe(2);
    expect(result.fade).toBe(100);
    expect(result.refAfter).toBe(result.refBefore);
  });

  test('P1-7/P1-10: migration keeps a valid pan until destination images load and carries the nonce', async ({ page }) => {
    await page.goto('/');
    const urls = await pngDataUrls(page, [
      { color: '#c00', w: 3000, h: 2000 },
      { color: '#0c0', w: 3000, h: 2000 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Big ${i + 1}`, label: `Big ${i + 1}` }));
      el.mode = 'toggle';
      el.nonce = 'demo-nonce';
    }, urls);
    await expect(page.locator('#demo-compare')).toBeVisible();
    await page.waitForTimeout(300);
    // Zoom to 100% and pan far right via the Pan nudge buttons' state path
    const panBefore = await page.evaluate(async () => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.zoom = 1;
      const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      vp.focus();
      for (let i = 0; i < 12; i++) {
        // Shift = fast step (keyboard pan steps share the WCAG 2.3.1 budget, so only a few apply)
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, composed: true }));
      }
      return (JSON.parse(el.exportMigrationState()) as { state: { panX: number } }).state.panX;
    });
    expect(Math.abs(panBefore)).toBeGreaterThan(100);
    await addRegisteredIframe(page, 'dest-r9');
    await page.evaluate(() => {
      const iframe = document.querySelector<HTMLIFrameElement>('#dest-r9')!;
      const el = document.querySelector('#demo-compare')!;
      el.id = 'moved-r9';
      iframe.contentDocument!.body.append(el);
    });
    const after = await page.evaluate(async () => {
      const iframe = document.querySelector<HTMLIFrameElement>('#dest-r9')!;
      const fresh = iframe.contentDocument!.querySelector('#moved-r9') as CompareEl;
      await new Promise((r) => setTimeout(r, 800));
      return {
        panX: (JSON.parse(fresh.exportMigrationState()) as { state: { panX: number } }).state.panX,
        nonce: fresh.nonce,
      };
    });
    expect(after.panX).toBeCloseTo(panBefore, 0);
    expect(after.nonce).toBe('demo-nonce');
  });

  test('P1-8: a y11n-retry listener that replaces the dataset is not overwritten by the stale retry', async ({ page }) => {
    await page.route('**/stale-retry-r9.png', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    const urls = await pngDataUrls(page, [
      { color: '#c00', w: 40, h: 40 },
      { color: '#0c0', w: 40, h: 40 },
      { color: '#00c', w: 40, h: 40 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.addEventListener('y11n-retry', (e) => {
        el.images = [
          { src: urls[1]!, alt: 'New 1', label: 'New 1' },
          { src: urls[2]!, alt: 'New 2', label: 'New 2' },
        ];
        (e as CustomEvent<{ setSrc(s: string): void }>).detail.setSrc(urls[0]!);
      });
      el.images = [
        { src: '/stale-retry-r9.png', alt: 'Broken', label: 'Broken' },
        { src: urls[2]!, alt: 'Blue', label: 'Blue' },
      ];
      el.mode = 'side-by-side';
    }, urls);
    const compare = page.locator('#demo-compare');
    const retry = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
    await expect(retry).toBeVisible();
    await retry.click();
    const state = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const snap = JSON.parse(el.exportMigrationState()) as { programmaticImages: Array<{ src: string }> };
      return { current: el.images[0]!.src, backing: snap.programmaticImages[0]!.src };
    });
    expect(state.current).toBe(urls[1]);
    expect(state.backing).toBe(urls[1]);
  });

  test('P1-11: a static 2x srcset candidate is not mistaken for an animation', async ({ page }) => {
    await page.goto('/');
    const [big, other] = await pngDataUrls(page, [
      { color: '#c0c', w: 400, h: 400 },
      { color: '#888', w: 200, h: 200 },
    ]);
    const body = Buffer.from(big!.split(',')[1]!, 'base64');
    await page.route('**/static2x-r9.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body }));
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '', srcset: '/static2x-r9.png 2x', alt: 'Retina', label: 'Retina' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] img')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeHidden();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeHidden();
  });
});
