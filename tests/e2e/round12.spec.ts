import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string }>;
  mode: string;
  fit: string;
  anchor: string;
  zoom: number;
  fade: number;
  activeIndex: number;
};

const GIF_LOOP = Buffer.from([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0xff, 0, 0, 0, 0, 0xff,
  0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0, 0, 0,
  0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
  0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,
  0x3b,
]).toString('base64');

async function canvasPng(page: Page, w: number, h: number, draw: string): Promise<string> {
  return page.evaluate(
    ({ w, h, draw }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      new Function('ctx', 'w', 'h', draw)(c.getContext('2d')!, w, h);
      return c.toDataURL('image/png');
    },
    { w, h, draw },
  );
}

const solid = (color: string) => `ctx.fillStyle = '${color}'; ctx.fillRect(0, 0, w, h);`;

test.describe('<y11n-image-compare> Pi Review Round 12 regressions', () => {
  test('P0-1: Side-by-Side [ / ] base switching shares the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const dark = await canvasPng(page, 200, 850, solid('#111'));
    const light = await canvasPng(page, 800, 200, solid('#eee'));
    await page.evaluate(
      ({ dark, light }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: dark, alt: 'Dark', label: 'Dark' },
          { src: light, alt: 'Light', label: 'Light' },
        ];
        el.mode = 'side-by-side';
        el.fit = 'stretch';
        el.zoom = 1;
      },
      { dark, light },
    );
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      vp.focus();
      let n = 0;
      let prev = el.activeIndex;
      for (let i = 0; i < 8; i++) {
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 === 0 ? ']' : '[', bubbles: true, composed: true }));
        if (el.activeIndex !== prev) n++;
        prev = el.activeIndex;
      }
      return n;
    });
    expect(changes).toBeLessThanOrEqual(4);
  });

  test('P0-2: a half-pixel centring misalignment (32px vs 33px icon) is never an exact 0%', async ({ page }) => {
    await page.goto('/');
    const rule = "ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.fillRect(8, 0, 1, h);";
    const a = await canvasPng(page, 32, 32, rule);
    const b = await canvasPng(page, 33, 32, rule);
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: a, alt: '32px icon', label: '32' },
          { src: b, alt: '33px icon', label: '33' },
        ];
        el.fit = 'none';
        el.anchor = 'center';
        el.mode = 'difference';
        el.zoom = 8;
        el.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="toggle-crisp"]')!.click();
      },
      { a, b },
    );
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('32 vs 33');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
  });

  test('P0-3: an SVG wrapping an embedded looping GIF is detected and paused', async ({ page }) => {
    await page.goto('/');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="40"><image width="40" height="40" xlink:href="data:image/gif;base64,${GIF_LOOP}"/></svg>`;
    const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    const other = await canvasPng(page, 40, 40, solid('#888'));
    await page.evaluate(
      ({ url, other }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: url, alt: 'Masked GIF', label: 'Masked' },
          { src: other, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'toggle';
      },
      { url, other },
    );
    await expect(page.locator('#demo-compare').locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
  });

  test('P1-4: returning to Fade Sequence keeps the selection on the displayed stop', async ({ page }) => {
    await page.goto('/');
    const colors = ['#c00', '#0c0', '#00c', '#cc0', '#0cc'];
    const urls: string[] = [];
    for (const c of colors) urls.push(await canvasPng(page, 40, 40, solid(c)));
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'fade';
    }, urls);
    const compare = page.locator('#demo-compare');
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).fade = 100;
    });
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="side-by-side"]').click();
    await page.waitForTimeout(1100);
    await compare.locator('.sbs-pane[data-pane-index="0"] .sbs-pane-meta button').first().click();
    await page.waitForTimeout(1100);
    await compare.locator('[data-mode="fade"]').click();
    const state = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      return { fade: el.fade, active: el.activeIndex, attr: el.getAttribute('active-index') };
    });
    expect(state.fade).toBe(100);
    expect(state.active).toBe(4);
    expect(state.attr).toBe('4');
  });

  test('P1-5: still-frame canvases release their buffers once images are known static', async ({ page }) => {
    await page.goto('/');
    const big = await canvasPng(page, 1024, 1024, solid('#456'));
    const body = Buffer.from(big.split(',')[1]!, 'base64');
    await page.route('**/static-r12-*.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body }));
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/static-r12-a.png', alt: 'A', label: 'A' },
        { src: '/static-r12-b.png', alt: 'B', label: 'B' },
      ];
      el.mode = 'side-by-side';
    });
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane[data-pane-index="1"] img')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelector('#demo-compare')!.shadowRoot!.querySelectorAll<HTMLCanvasElement>('canvas.still-canvas')]
            .map((c) => c.width * c.height)
            .reduce((a, b) => a + b, 0),
        ),
      )
      .toBe(0);
  });

  test('P1-6: an unsized flex-row item next to a sidebar does not collapse to zero width', async ({ page }) => {
    await page.goto('/');
    const width = await page.evaluate(() => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;width:900px';
      const side = document.createElement('aside');
      side.style.cssText = 'width:180px;flex:none';
      const el = document.createElement('y11n-image-compare');
      row.append(side, el);
      document.body.prepend(row);
      return el.getBoundingClientRect().width;
    });
    expect(width).toBeGreaterThan(300);
  });
});
