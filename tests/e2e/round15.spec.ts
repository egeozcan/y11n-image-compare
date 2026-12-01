import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; srcset?: string; animated?: boolean }>;
  mode: string;
  fit: string;
  zoom: number;
  fade: number;
  activeIndex: number;
  compareIndex: number;
  swapPair(): void;
};

async function canvasPng(page: Page, w: number, h: number, color: string): Promise<string> {
  return page.evaluate(
    ({ w, h, color }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      return c.toDataURL('image/png');
    },
    { w, h, color },
  );
}

const strokeSvg = (x: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#000"/><rect x="${x}" y="0" width="0.25" height="32" fill="#fff"/></svg>`;
const ZERO = '0% changed; no RGB channel differences detected';

/** Local HTTP server so Chromium's real HTTP cache is exercised (Playwright routes bypass it). */
async function startServer(handler: http.RequestListener): Promise<{ port: number; close: () => void }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return { port: (server.address() as AddressInfo).port, close: () => server.close() };
}

test.describe('<y11n-image-compare> Pi Review Round 15 regressions', () => {
  test('#1: Pan Right / Center alternation shares the WCAG 2.3.1 flash budget', async ({ page }) => {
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
      el.zoom = 2;
    }, bands);
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const inspector = sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
      if (inspector.getAttribute('aria-expanded') !== 'true') inspector.click();
      const right = sr.querySelector<HTMLButtonElement>('[data-pan="right"]')!;
      const center = sr.querySelector<HTMLButtonElement>('[data-pan="center"]')!;
      const cam = () => sr.querySelector<HTMLElement>('.overlay-canvas .camera-world')!.style.transform;
      let n = 0;
      let prev = cam();
      for (let i = 0; i < 8; i++) {
        (i % 2 === 0 ? right : center).click();
        const now = cam();
        if (now !== prev) n++;
        prev = now;
      }
      return n;
    });
    expect(changes).toBeLessThan(8);
    expect(changes).toBeGreaterThan(0);
  });

  test('#2: blob SVGs stay vector after a metadata-only edit and with an author animated:false', async ({ page }) => {
    await page.goto('/');
    const setup = (animated?: boolean) =>
      page.evaluate(
        ({ a, b, animated }) => {
          const blob = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
          const el = document.querySelector('#demo-compare') as CompareEl;
          const extra = animated === undefined ? {} : { animated };
          el.images = [
            { src: blob(a), alt: 'Blob A', label: 'BA', ...extra },
            { src: blob(b), alt: 'Blob B', label: 'BB', ...extra },
          ];
          el.fit = 'contain';
          el.mode = 'difference';
          el.zoom = 16;
        },
        { a: strokeSvg(16.25), b: strokeSvg(16.75), animated },
      );
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');

    await setup();
    await expect(live).toContainText('% changed');
    await expect(live).not.toContainText(ZERO);
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = el.images.map((img, i) => ({ ...img, label: `Renamed ${i + 1}` }));
    });
    await expect(live).toContainText('Renamed 1 vs Renamed 2');
    await page.waitForTimeout(400);
    await expect(live).not.toContainText(ZERO);

    await setup(false);
    await expect(live).toContainText('BA vs BB');
    await page.waitForTimeout(600);
    await expect(live).toContainText('% changed');
    await expect(live).not.toContainText(ZERO);
  });

  test('#4/#5: Retry revalidates the failed srcset candidate and never reports a false second error', async ({ page }) => {
    await page.goto('/');
    const okData = await canvasPng(page, 40, 40, '#0a0');
    const png = Buffer.from(okData.split(',')[1]!, 'base64');
    let fail = true;
    const hits: string[] = [];
    const srv = await startServer((req, res) => {
      const path = req.url ?? '';
      hits.push(path);
      if (path.startsWith('/candidate.png') && fail) {
        res.writeHead(404, { 'Cache-Control': 'public, max-age=60', 'Content-Length': '0' }).end();
        return;
      }
      // Recovered responses arrive after a delay so a premature error would be observable
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=60' }).end(png);
      }, path.startsWith('/candidate.png') ? 500 : 0);
    });
    try {
      const other = await canvasPng(page, 40, 40, '#888');
      await page.evaluate(
        ({ other, port }) => {
          const el = document.querySelector('#demo-compare') as CompareEl;
          (window as unknown as { __errors: number }).__errors = 0;
          el.addEventListener('y11n-warning', (e) => {
            if ((e as CustomEvent<{ code: string }>).detail.code === 'IMAGE_LOAD_ERROR') {
              (window as unknown as { __errors: number }).__errors++;
            }
          });
          el.images = [
            {
              src: `http://127.0.0.1:${port}/fallback.png`,
              srcset: `http://127.0.0.1:${port}/candidate.png 1x`,
              alt: 'Responsive',
              label: 'Responsive',
            },
            { src: other, alt: 'Static', label: 'Static' },
          ];
          el.mode = 'side-by-side';
        },
        { other, port: srv.port },
      );
      const compare = page.locator('#demo-compare');
      const retry = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
      await expect(retry).toBeVisible();
      const errorsBefore = await page.evaluate(() => (window as unknown as { __errors: number }).__errors);
      fail = false;
      hits.length = 0;
      await retry.click();
      await expect(compare.locator('.sbs-pane[data-pane-index="0"] img')).toBeVisible({ timeout: 5000 });
      const errorsAfter = await page.evaluate(() => (window as unknown as { __errors: number }).__errors);
      expect(errorsAfter).toBe(errorsBefore);
      expect(hits.some((h) => h.startsWith('/candidate.png'))).toBe(true);
    } finally {
      srv.close();
    }
  });
  test('#3: a skewed affine warp with Crisp Pixels is never reported as an exact 0%', async ({ page }) => {
    await page.goto('/');
    const bar = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = '#fff';
      ctx.fillRect(16, 0, 1, 7);
      return c.toDataURL('image/png');
    });
    await page.evaluate((bar) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: bar, alt: 'Bar A', label: 'A' },
        { src: bar, alt: 'Bar B', label: 'B' },
      ];
      el.mode = 'difference';
      el.fit = 'warp';
      el.zoom = 16;
      el.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="toggle-crisp"]')!.click();
    }, bar);
    for (const [corner, x] of [['br', '33'], ['bl', '1']] as const) {
      await page.waitForTimeout(1100);
      await page.evaluate(
        ({ corner, x }) => {
          const sr = document.querySelector('#demo-compare')!.shadowRoot!;
          const btn = sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
          if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
          const sel = sr.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
          sel.value = '1';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          sr.querySelector<HTMLButtonElement>(`[data-select-corner="${corner}"]`)!.click();
          const input = sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
          input.value = x;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
        { corner, x },
      );
    }
    await page.waitForTimeout(600);
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('A vs B');
    await expect(live).not.toContainText(ZERO);
  });

  test('#6: swapPair() is a no-op in Fade Sequence', async ({ page }) => {
    await page.goto('/');
    const urls: string[] = [];
    for (const [w, c] of [[40, '#c00'], [80, '#0c0'], [120, '#00c'], [160, '#cc0']] as const) {
      urls.push(await canvasPng(page, w, 40, c));
    }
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
      el.compareIndex = 2;
      const ref = () =>
        el.shadowRoot!.querySelector<HTMLElement>('.overlay-canvas .ref-frame')!.style.width;
      const before = { active: el.activeIndex, compare: el.compareIndex, ref: ref() };
      el.swapPair();
      return { before, after: { active: el.activeIndex, compare: el.compareIndex, ref: ref() } };
    });
    expect(result.after).toEqual(result.before);
  });

  test('#7: replacing the images after pressing Play starts the new animations paused', async ({ page }) => {
    await page.goto('/');
    const anim = (fill: string) =>
      `data:image/svg+xml;base64,${Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${fill}"><animate attributeName="opacity" values="1;0.2;1" dur="1s" repeatCount="indefinite"/></rect></svg>`,
      ).toString('base64')}`;
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'Loop A', label: 'A' },
          { src: b, alt: 'Loop B', label: 'B' },
        ];
        el.mode = 'side-by-side';
      },
      { a: anim('red'), b: anim('blue') },
    );
    const compare = page.locator('#demo-compare');
    const btn = compare.locator('[data-ref="animation-toggle-btn"]');
    await expect(btn).toHaveText('Play Animation');
    await btn.click();
    await expect(btn).toHaveText('Pause Animation');
    // Metadata-only edit keeps playing
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = el.images.map((img, i) => ({ ...img, label: `Renamed ${i + 1}` }));
    });
    await expect(btn).toHaveText('Pause Animation');
    // New sources start paused
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'New A', label: 'NA' },
          { src: b, alt: 'New B', label: 'NB' },
        ];
      },
      { a: anim('green'), b: anim('purple') },
    );
    await expect(btn).toHaveText('Play Animation');
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });
});
