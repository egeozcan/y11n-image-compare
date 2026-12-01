import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string }>;
  mode: string;
  fit: string;
  zoom: number;
  fade: number;
  activeIndex: number;
  compareIndex: number;
  nextImage(): void;
};

async function solidImages(page: Page, specs: Array<{ color: string; w: number; h: number }>): Promise<string[]> {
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

/** Loads the demo page inside a same-origin iframe (which registers the component) and resolves when ready. */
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

test.describe('<y11n-image-compare> Pi Review Round 8 regressions', () => {
  test('P0-1: Fit Actual/Stretch alternation in Difference shares the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, [
      { color: '#fff', w: 600, h: 280 },
      { color: '#fff', w: 60, h: 28 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'difference';
    }, urls);
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const sr = el.shadowRoot!;
      sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
      const actual = sr.querySelector<HTMLButtonElement>('[data-fit="none"]')!;
      const stretch = sr.querySelector<HTMLButtonElement>('[data-fit="stretch"]')!;
      let n = 0;
      let prev = el.fit;
      for (let i = 0; i < 8; i++) {
        (i % 2 === 0 ? actual : stretch).click();
        if (el.fit !== prev) n++;
        prev = el.fit;
      }
      return n;
    });
    expect(changes).toBeLessThanOrEqual(4);
  });

  test('P0-2: a focused stage control is never left entirely behind the sticky unlock bar', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 500 });
    await page.route('**/broken-r8.png', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    const [ok] = await solidImages(page, [{ color: '#08c', w: 400, h: 300 }]);
    await page.evaluate((ok) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/broken-r8.png', alt: 'Broken', label: 'Broken' },
        { src: ok!, alt: 'OK', label: 'OK' },
      ];
      el.mode = 'side-by-side';
      el.zoom = 2;
    }, ok);
    const compare = page.locator('#demo-compare');
    const retry = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
    await expect(retry).toBeAttached();
    await expect(compare.locator('[data-ref="stage-floating-controls"]')).toBeVisible();
    const result = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const btn = sr.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!;
      const bar = sr.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!;
      // Bring the stage into view so the bar sticks to the window bottom, then iterate until the
      // Retry button sits just behind the stuck bar
      const shell = bar.parentElement!;
      window.scrollBy(0, shell.getBoundingClientRect().top - 40);
      for (let i = 0; i < 4; i++) {
        const r0 = btn.getBoundingClientRect();
        const b0 = bar.getBoundingClientRect();
        window.scrollBy(0, r0.top - b0.top - 4);
      }
      const hidden = btn.getBoundingClientRect();
      const b2 = bar.getBoundingClientRect();
      const wasCovered = hidden.top >= b2.top - 1 && hidden.bottom <= b2.bottom + 1;
      btn.focus();
      const r = btn.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const overlap =
        Math.min(r.right, b.right) - Math.max(r.left, b.left) > 0 &&
        Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 0;
      return { wasCovered, overlap, focused: sr.activeElement === btn };
    });
    expect(result.wasCovered, 'precondition: Retry starts fully behind the sticky bar').toBe(true);
    expect(result.focused).toBe(true);
    expect(result.overlap).toBe(false);
  });

  test('P0-4: UTF-16LE (BOM) animated SVG data URL is detected and paused', async ({ page }) => {
    await page.goto('/');
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"><animate attributeName="fill" values="red;blue;red" dur="1s" repeatCount="indefinite"/></rect></svg>';
    const bytes = [0xff, 0xfe];
    for (const ch of svg) {
      const code = ch.charCodeAt(0);
      bytes.push(code & 0xff, code >> 8);
    }
    const url = `data:image/svg+xml;base64,${Buffer.from(bytes).toString('base64')}`;
    const [other] = await solidImages(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate(
      ({ url, other }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: url, alt: 'UTF-16 SVG', label: 'U16' },
          { src: other!, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'side-by-side';
      },
      { url, other },
    );
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P0-5: a negotiated URL (Vary: Accept) is inspected with the image Accept header and kept paused', async ({ page }) => {
    const animatedSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"><animate attributeName="fill" values="red;blue;red" dur="1s" repeatCount="indefinite"/></rect></svg>';
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.route('**/negotiated-r8', async (route) => {
      const accept = route.request().headers()['accept'] ?? '';
      if (accept.includes('image/svg+xml')) {
        await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { Vary: 'Accept' }, body: animatedSvg });
      } else {
        await route.fulfill({ status: 200, contentType: 'image/png', headers: { Vary: 'Accept' }, body: png });
      }
    });
    await page.goto('/');
    const [other] = await solidImages(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/negotiated-r8', alt: 'Negotiated', label: 'Neg' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P0-6: document.adoptNode() + append + removing the source iframe still migrates to a working instance', async ({ page }) => {
    await page.goto('/');
    await addRegisteredIframe(page, 'adopt-src');
    await page.evaluate(() => {
      const iframe = document.querySelector<HTMLIFrameElement>('#adopt-src')!;
      const inner = iframe.contentDocument!.querySelector('#demo-compare')!;
      inner.id = 'adopted-compare';
      const adopted = document.adoptNode(inner);
      document.body.prepend(adopted);
      iframe.remove();
    });
    const el = page.locator('#adopted-compare');
    await expect(el).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.querySelector('#adopted-compare')!.constructor === customElements.get('y11n-image-compare'),
      ),
    ).toBe(true);
    await el.locator('[data-mode="toggle"]').click();
    await expect(el).toHaveAttribute('mode', 'toggle');
  });

  test('P1-8/P1-9: migration preserves Toggle Pair endpoints and a successful Retry source replacement', async ({ page }) => {
    await page.route('**/missing-r8.png', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    const urls = await solidImages(page, [
      { color: '#c00', w: 200, h: 120 },
      { color: '#0c0', w: 200, h: 120 },
      { color: '#00c', w: 200, h: 120 },
    ]);
    // Retry replacement
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.addEventListener('y11n-retry', (e) => {
        (e as CustomEvent<{ setSrc(s: string): void }>).detail.setSrc(urls[0]!);
      });
      el.images = [
        { src: '/missing-r8.png', alt: 'Missing', label: 'Missing' },
        { src: urls[1]!, alt: 'Green', label: 'Green' },
        { src: urls[2]!, alt: 'Blue', label: 'Blue' },
      ];
      el.mode = 'side-by-side';
    }, urls);
    const compare = page.locator('#demo-compare');
    const retryBtn = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();
    await expect.poll(() => page.evaluate(() => (document.querySelector('#demo-compare') as CompareEl).images[0]!.src)).toBe(urls[0]);

    // Toggle Pair showing B
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="toggle"]').click();
    await compare.locator('[data-action="toggle-scope"]').click();
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="next-image"]').click();
    const before = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      return { active: el.activeIndex, compare: el.compareIndex };
    });
    expect(before.active).toBe(before.compare);

    await addRegisteredIframe(page, 'dest-frame');
    const after = await page.evaluate(() => {
      const iframe = document.querySelector<HTMLIFrameElement>('#dest-frame')!;
      const el = document.querySelector('#demo-compare')!;
      el.id = 'moving-compare';
      iframe.contentDocument!.body.append(el);
      const fresh = iframe.contentDocument!.querySelector('#moving-compare') as CompareEl;
      return {
        migrated: fresh.constructor === iframe.contentWindow!.customElements.get('y11n-image-compare'),
        active: fresh.activeIndex,
        compare: fresh.compareIndex,
        src0: fresh.images[0]!.src,
      };
    });
    expect(after.migrated).toBe(true);
    expect(after.active).toBe(before.active);
    expect(after.compare).toBe(before.compare);
    expect(after.src0).toBe(urls[0]);
  });

  test('P1-7: nextImage() in Fade Sequence keeps the same alignment reference as the slider', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, [
      { color: '#c00', w: 480, h: 320 },
      { color: '#0c0', w: 200, h: 500 },
      { color: '#00c', w: 300, h: 320 },
      { color: '#cc0', w: 480, h: 320 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'fade';
      el.zoom = 1;
    }, urls);
    const compare = page.locator('#demo-compare');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    const measure = () =>
      page.evaluate(() => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const img = sr.querySelector<HTMLImageElement>('.overlay-canvas .stage-layer[data-image-index="1"] img')!;
        const r = img.getBoundingClientRect();
        return `${Math.round(r.width)}x${Math.round(r.height)}`;
      });
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).fade = 33;
    });
    await page.waitForTimeout(150);
    const viaSlider = await measure();
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.fade = 0;
    });
    await page.waitForTimeout(1100);
    await page.evaluate(() => (document.querySelector('#demo-compare') as CompareEl).nextImage());
    await page.waitForTimeout(150);
    expect(await measure()).toBe(viaSlider);
    // Metadata-only edit keeps it stable
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = el.images.map((img, i) => ({ ...img, alt: `Edited ${i + 1}` }));
    });
    await page.waitForTimeout(150);
    expect(await measure()).toBe(viaSlider);
  });
  test('P0-3: perspective Warp Difference never reports a definitive 0% when a thin feature is compressed', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const a = document.createElement('canvas');
      a.width = 64;
      a.height = 64;
      a.getContext('2d')!.fillRect(0, 0, 64, 64);
      const b = document.createElement('canvas');
      b.width = 1024;
      b.height = 64;
      const bctx = b.getContext('2d')!;
      bctx.fillStyle = '#000';
      bctx.fillRect(0, 0, 1024, 64);
      bctx.fillStyle = '#fff';
      bctx.fillRect(16, 0, 4, 64);
      return [a.toDataURL('image/png'), b.toDataURL('image/png')];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: urls[0]!, alt: 'Black', label: 'Black' },
        { src: urls[1]!, alt: 'Stripe', label: 'Stripe' },
      ];
      el.mode = 'difference';
      el.fit = 'warp';
    }, urls);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('%');
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const sr = el.shadowRoot!;
      sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
      sr.querySelector<HTMLButtonElement>('[data-action="toggle-crisp"]')!.click();
      const target = sr.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
      target.value = '1';
      target.dispatchEvent(new Event('change', { bubbles: true }));
      sr.querySelector<HTMLButtonElement>('[data-select-corner="br"]')!.click();
      const y = sr.querySelector<HTMLInputElement>('[data-ref="warp-y-input"]')!;
      y.value = '63';
      y.dispatchEvent(new Event('change', { bubbles: true }));
      el.zoom = 16;
    });
    const live = compare.locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('Difference');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
  });
});
