import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string }>;
  mode: string;
  fit: string;
  zoom: number;
  fade: number;
  activeIndex: number;
  compareIndex: number;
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
const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const ZERO = '0% changed; no RGB channel differences detected';

test.describe('<y11n-image-compare> Pi Review Round 14 regressions', () => {
  test('P0-1: returning from Fade Sequence restores a distinct Toggle Pair (A≠B, B kept)', async ({ page }) => {
    await page.goto('/');
    const urls: string[] = [];
    for (const c of ['#c00', '#0c0', '#00c', '#cc0']) urls.push(await canvasPng(page, 40, 40, c));
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
    }, urls);
    const compare = page.locator('#demo-compare');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-scope"]').click();
    await page.waitForTimeout(1100);
    await compare.locator('[data-ref="select-compare"]').selectOption('2');
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="fade"]').click();
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    const slider = compare.locator('[data-ref="fade-slider"]');
    await slider.focus();
    await page.keyboard.press('End');
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="toggle"]').click();
    const pair = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      return {
        a: sr.querySelector<HTMLSelectElement>('[data-ref="select-base"]')!.value,
        b: sr.querySelector<HTMLSelectElement>('[data-ref="select-compare"]')!.value,
      };
    });
    expect(pair.a).not.toBe(pair.b);
    expect(pair.b).toBe('2');
  });

  test('P0-2: zooming re-measures an SVG Difference (no stale 0%)', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'Stroke A', label: 'SA' },
          { src: b, alt: 'Stroke B', label: 'SB' },
        ];
        el.fit = 'contain';
        el.mode = 'difference';
        el.zoom = 1;
      },
      { a: svgDataUrl(strokeSvg(16.25)), b: svgDataUrl(strokeSvg(16.75)) },
    );
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('SA vs SB');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).zoom = 16;
    });
    await expect(live).not.toContainText(ZERO);
    await expect(live).toContainText('% changed');
  });

  test('P0-3: blob: SVGs are compared as vector, including under Warp', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(
      ({ a, b }) => {
        const blob = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: blob(a), alt: 'Blob A', label: 'BA' },
          { src: blob(b), alt: 'Blob B', label: 'BB' },
        ];
        el.fit = 'contain';
        el.mode = 'difference';
        el.zoom = 16;
      },
      { a: strokeSvg(16.25), b: strokeSvg(16.75) },
    );
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('% changed');
    await expect(live).not.toContainText(ZERO);

    // Warp: move TL X to 2 on both images
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).fit = 'warp';
    });
    for (const target of ['0', '1']) {
      await page.waitForTimeout(1100);
      await page.evaluate((target) => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const btn = sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
        const sel = sr.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
        sel.value = target;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        sr.querySelector<HTMLButtonElement>('[data-select-corner="tl"]')!.click();
        const x = sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
        x.value = '2';
        x.dispatchEvent(new Event('change', { bubbles: true }));
      }, target);
    }
    await page.waitForTimeout(600);
    await expect(live).toContainText('% changed');
    await expect(live).not.toContainText(ZERO);
  });

  test('P0-4: Pan Pad Left/Right reversals share the WCAG 2.3.1 flash budget', async ({ page }) => {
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
      const left = sr.querySelector<HTMLButtonElement>('[data-pan="left"]')!;
      const right = sr.querySelector<HTMLButtonElement>('[data-pan="right"]')!;
      const cam = () => sr.querySelector<HTMLElement>('.overlay-canvas .camera-world')!.style.transform;
      let n = 0;
      let prev = cam();
      for (let i = 0; i < 8; i++) {
        (i % 2 === 0 ? right : left).click();
        const now = cam();
        if (now !== prev) n++;
        prev = now;
      }
      return n;
    });
    expect(changes).toBeLessThan(8);
    expect(changes).toBeGreaterThan(0);
  });

  test('P1-5: leaving Fade Sequence re-bases alignment on Pair A', async ({ page }) => {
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
    const compare = page.locator('#demo-compare');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    const slider = compare.locator('[data-ref="fade-slider"]');
    await slider.focus();
    await page.keyboard.press('End');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    const refWidth = await page.evaluate(
      () => document.querySelector('#demo-compare')!.shadowRoot!.querySelector<HTMLElement>('.overlay-canvas .ref-frame')!.style.width,
    );
    expect(refWidth).toBe('160px');
  });
  test('P1-6: Retry revalidates a cached 404 instead of replaying it (real HTTP cache)', async ({ page }) => {
    await page.goto('/');
    const pngData = await canvasPng(page, 40, 40, '#0a0');
    const png = Buffer.from(pngData.split(',')[1]!, 'base64');
    let fail = true;
    let requests = 0;
    const server = http.createServer((req, res) => {
      if (!req.url?.startsWith('/flaky-r14.png')) {
        res.writeHead(404).end();
        return;
      }
      requests++;
      if (fail) {
        res.writeHead(404, { 'Cache-Control': 'public, max-age=60', 'Content-Length': '0' }).end();
      } else {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=60' }).end(png);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    try {
      const other = await canvasPng(page, 40, 40, '#888');
      await page.evaluate(
        ({ other, port }) => {
          const el = document.querySelector('#demo-compare') as CompareEl;
          el.images = [
            { src: `http://127.0.0.1:${port}/flaky-r14.png`, alt: 'Flaky', label: 'Flaky' },
            { src: other, alt: 'Static', label: 'Static' },
          ];
          el.mode = 'side-by-side';
        },
        { other, port },
      );
      const compare = page.locator('#demo-compare');
      const retry = compare.locator('.sbs-pane[data-pane-index="0"] .error-card button').first();
      await expect(retry).toBeVisible();
      fail = false;
      const before = requests;
      await retry.click();
      await expect(compare.locator('.sbs-pane[data-pane-index="0"] img')).toBeVisible();
      await expect(compare.locator('.sbs-pane[data-pane-index="0"] .error-card')).toBeHidden();
      expect(requests).toBeGreaterThan(before);
    } finally {
      server.close();
    }
  });

});
