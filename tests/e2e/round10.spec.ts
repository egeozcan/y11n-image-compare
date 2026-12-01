import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; srcset?: string; crossorigin?: string }>;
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

async function stripeUrls(page: Page, w: number, h: number): Promise<[string, string]> {
  return page.evaluate(
    ({ w, h }) => {
      const make = (shift: number) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        for (let x = shift; x < w; x += 2) ctx.fillRect(x, 0, 1, h);
        return c.toDataURL('image/png');
      };
      return [make(0), make(1)] as [string, string];
    },
    { w, h },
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


test.describe('<y11n-image-compare> Pi Review Round 10 regressions', () => {
  test('P0-1: Right/Left keyboard pan alternation shares the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 500;
      const ctx = c.getContext('2d')!;
      for (let x = 0; x < 1200; x += 20) {
        ctx.fillStyle = (x / 20) % 2 === 0 ? '#000' : '#fff';
        ctx.fillRect(x, 0, 20, 500);
      }
      const d = c.toDataURL('image/png');
      return [d, d];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Stripes ${i + 1}`, label: `S${i + 1}` }));
      el.mode = 'toggle';
      el.zoom = 1;
    }, urls);
    await page.waitForTimeout(1100);
    const changes = await page.evaluate((src) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      void src;
      const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      vp.focus();
      const read = () => (JSON.parse(el.exportMigrationState()) as { state: { panX: number } }).state.panX;
      let n = 0;
      let prev = read();
      for (let i = 0; i < 8; i++) {
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 === 0 ? 'ArrowRight' : 'ArrowLeft', bubbles: true, composed: true }));
        const now = read();
        if (now !== prev) n++;
        prev = now;
      }
      return n;
    }, '');
    expect(changes).toBeLessThanOrEqual(4);
    expect(changes).toBeGreaterThan(0);
  });

  test('P0-2: inverse stripes under Smallest+Contain, and as 2x srcset candidates, never report 0%', async ({ page }) => {
    await page.goto('/');
    const [a, b] = await stripeUrls(page, 128, 64);
    const [small] = await pngDataUrls(page, [{ color: '#000', w: 64, h: 32 }]);
    await page.evaluate(
      ({ a, b, small }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'Even', label: 'Even' },
          { src: b, alt: 'Odd', label: 'Odd' },
          { src: small!, alt: 'Small', label: 'Small' },
        ];
        el.fitReference = 'smallest';
        el.fit = 'contain';
        el.mode = 'difference';
        el.zoom = 8;
      },
      { a, b, small },
    );
    const compare = page.locator('#demo-compare');
    const live = compare.locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('Difference');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');

    await page.waitForTimeout(1100);
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.fitReference = 'base';
        el.fit = 'contain';
        el.images = [
          { src: '', srcset: `${a} 2x`, alt: 'Even 2x', label: 'Even 2x' },
          { src: '', srcset: `${b} 2x`, alt: 'Odd 2x', label: 'Odd 2x' },
        ];
      },
      { a, b },
    );
    await expect(live).toContainText('Even 2x vs Odd 2x');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
  });

  test('P0-3: SVG CSS animation written with XML character references is detected and paused', async ({ page }) => {
    await page.goto('/');
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><style>&#64;keyframes k { from { fill: red } to { fill: blue } } rect { &#97;nimation: k 1s infinite }</style><rect width="40" height="40"/></svg>';
    const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate(
      ({ url, other }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: url, alt: 'Escaped CSS animation', label: 'Esc' },
          { src: other!, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'toggle';
      },
      { url, other },
    );
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
  });

  test('P0-4: CORS-enabled cross-origin images are kept unverified (paused) since CORS hides Vary', async ({ page }) => {
    await page.route('https://cors-cdn-r10.test/**', async (route) => {
      // Playwright route headers omit Sec-Fetch-*; resourceType distinguishes <img> from fetch()
      const dest = route.request().resourceType() === 'image' ? 'image' : 'empty';
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        headers: { 'Access-Control-Allow-Origin': '*', Vary: 'Sec-Fetch-Dest' },
        body: dest === 'image' ? ANIMATED_SVG : STATIC_SVG,
      });
    });
    await page.goto('/');
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: 'https://cors-cdn-r10.test/img.svg', alt: 'CDN', label: 'CDN', crossorigin: 'anonymous' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P1-6: Fade Sequence slider End selects the last image', async ({ page }) => {
    await page.goto('/');
    const urls = await pngDataUrls(page, [
      { color: '#c00', w: 100, h: 100 },
      { color: '#0c0', w: 100, h: 100 },
      { color: '#00c', w: 100, h: 100 },
      { color: '#cc0', w: 100, h: 100 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'fade';
    }, urls);
    const compare = page.locator('#demo-compare');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    await page.waitForTimeout(1100);
    const slider = compare.locator('[data-ref="fade-slider"]');
    await slider.focus();
    await page.keyboard.press('End');
    await expect(compare).toHaveAttribute('fade', '100');
    expect(await page.evaluate(() => (document.querySelector('#demo-compare') as CompareEl).activeIndex)).toBe(3);
  });

  test('P1-7: a stalled inspection times out to unverified so Play becomes available', async ({ page }) => {
    await page.route('**/stall-r10.svg', async (route) => {
      // Playwright route headers omit Sec-Fetch-*; resourceType distinguishes <img> from fetch()
      const dest = route.request().resourceType() === 'image' ? 'image' : 'empty';
      if (dest === 'image') {
        await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: ANIMATED_SVG });
      }
      // Inspection request (dest=empty) is never answered
    });
    await page.goto('/');
    const [other] = await pngDataUrls(page, [{ color: '#888', w: 40, h: 40 }]);
    await page.evaluate((other) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/stall-r10.svg', alt: 'Stalled', label: 'Stalled' },
        { src: other!, alt: 'Static', label: 'Static' },
      ];
      el.mode = 'side-by-side';
    }, other);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible({ timeout: 8000 });
  });

  test('P1-8/P1-9: migration keeps Warp Undo and never publishes an empty programmatic dataset', async ({ page }) => {
    await page.goto('/');
    const urls = await pngDataUrls(page, [
      { color: '#c00', w: 200, h: 120 },
      { color: '#0c0', w: 200, h: 120 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.innerHTML = '';
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
      el.fit = 'warp';
    }, urls);
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-warp-step="x:10"]').click();
    await expect(compare.locator('[data-ref="undo-warp-btn"]')).toBeEnabled();

    await addRegisteredIframe(page, 'dest-r10');
    const result = await page.evaluate(() => {
      const iframe = document.querySelector<HTMLIFrameElement>('#dest-r10')!;
      const el = document.querySelector('#demo-compare')!;
      el.id = 'moved-r10';
      const counts: number[] = [];
      el.addEventListener('y11n-migrate', (e) => {
        const replacement = (e as CustomEvent<{ replacement: HTMLElement }>).detail.replacement;
        replacement.addEventListener('y11n-images-change', (ev) => {
          counts.push((ev as CustomEvent<{ count: number }>).detail.count);
        });
      });
      iframe.contentDocument!.body.append(el);
      const fresh = iframe.contentDocument!.querySelector('#moved-r10')!;
      const undo = fresh.shadowRoot!.querySelector<HTMLButtonElement>('[data-ref="undo-warp-btn"]')!;
      return { counts, undoEnabled: !undo.disabled };
    });
    expect(result.counts).not.toContain(0);
    expect(result.undoEnabled).toBe(true);
  });
});
