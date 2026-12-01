import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string }>;
  mode: string;
  fit: string;
  anchor: string;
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

const svgUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

test.describe('<y11n-image-compare> Pi Review Round 13 regressions', () => {
  test('P0-1: alternating Shift+Left/Right warp nudges share the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const white = await canvasPng(page, 32, 32, '#fff');
    await page.evaluate((white) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: white, alt: 'White A', label: 'A' },
        { src: white, alt: 'White B', label: 'B' },
      ];
      el.mode = 'difference';
      el.fit = 'warp';
      el.zoom = 16;
    }, white);
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const handle = sr.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tl"]')!;
      handle.focus();
      const readout = () => sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!.value;
      let n = 0;
      let prev = readout();
      for (let i = 0; i < 8; i++) {
        handle.dispatchEvent(
          new KeyboardEvent('keydown', { key: i % 2 === 0 ? 'ArrowRight' : 'ArrowLeft', shiftKey: true, bubbles: true, composed: true }),
        );
        const now = readout();
        if (now !== prev) n++;
        prev = now;
      }
      return n;
    });
    // Reversal-only policy (same as keyboard pan): some reversals are refused, steady steps are not
    expect(changes).toBeLessThan(8);
    expect(changes).toBeGreaterThan(0);
  });

  test('P0-2: sub-pixel SVG stroke displacement is measured at display resolution (never 0%)', async ({ page }) => {
    await page.goto('/');
    const stroke = (x: number) =>
      svgUrl(
        `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#000"/><rect x="${x}" y="0" width="0.25" height="32" fill="#fff"/></svg>`,
      );
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'Stroke A', label: 'SA' },
          { src: b, alt: 'Stroke B', label: 'SB' },
        ];
        el.fit = 'contain';
        el.mode = 'difference';
        el.zoom = 16;
      },
      { a: stroke(16.25), b: stroke(16.75) },
    );
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('SA vs SB');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
  });

  test('P1-3: returning to Toggle Pair never displays an image outside the pair', async ({ page }) => {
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
    await compare.locator('[data-mode="fade"]').click();
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).fade = 100;
    });
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="toggle"]').click();
    const result = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const sr = el.shadowRoot!;
      const a = Number(sr.querySelector<HTMLSelectElement>('[data-ref="select-base"]')!.value);
      const b = Number(sr.querySelector<HTMLSelectElement>('[data-ref="select-compare"]')!.value);
      return { active: el.activeIndex, a, b };
    });
    expect([result.a, result.b]).toContain(result.active);
  });

  test('P1-4: setting compareIndex in Fade Sequence keeps the displayed stop', async ({ page }) => {
    await page.goto('/');
    const urls: string[] = [];
    for (const [w, c] of [[120, '#c00'], [100, '#0c0'], [90, '#00c'], [80, '#cc0']] as const) {
      urls.push(await canvasPng(page, w, 60, c));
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
      el.fade = 100;
      const before = el.activeIndex;
      el.compareIndex = el.activeIndex;
      return { before, after: el.activeIndex, fade: el.fade };
    });
    expect(result.before).toBe(3);
    expect(result.after).toBe(3);
    expect(result.fade).toBe(100);
  });

  test('P2-5: an unresolved fractional layout labels a nonzero result as sampled', async ({ page }) => {
    await page.goto('/');
    const a = await canvasPng(page, 32, 32, '#fff');
    const b = await canvasPng(page, 19, 11, '#fff');
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: 'Square', label: 'Sq' },
          { src: b, alt: 'Odd', label: 'Odd' },
        ];
        el.fit = 'contain';
        el.anchor = 'center';
        el.mode = 'difference';
      },
      { a, b },
    );
    await expect(page.locator('#demo-compare').locator('[data-ref="diff-metrics"]')).toContainText('sampled');
  });
});
