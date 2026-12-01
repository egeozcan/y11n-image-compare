import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; srcset?: string }>;
  mode: string;
  fit: string;
  zoom: number;
  fade: number;
  activeIndex: number;
  compareIndex: number;
  diffDescription: string;
  diffDescriptions: Record<string, string>;
};

async function pngBytes(page: Page, specs: Array<{ w: number; h: number; draw: string }>): Promise<Buffer[]> {
  const urls = await page.evaluate(
    (specs) =>
      specs.map(({ w, h, draw }) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        // eslint-disable-next-line @typescript-eslint/no-implied-eval
        new Function('ctx', 'w', 'h', draw)(ctx, w, h);
        return c.toDataURL('image/png');
      }),
    specs,
  );
  return urls.map((u) => Buffer.from(u.split(',')[1]!, 'base64'));
}

/** 512×512 white screenshot with a 1px black vertical rule at `x`. */
const RULE = (x: number) =>
  `ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#000'; ctx.fillRect(${x}, 0, 1, h);`;

test.describe('<y11n-image-compare> Pi Review Round 11 regressions', () => {
  test('P0-1: Side-by-Side base switching (1/2 shortcuts) shares the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const [dark, light] = await pngBytes(page, [
      { w: 150, h: 800, draw: "ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);" },
      { w: 800, h: 150, draw: "ctx.fillStyle = '#eee'; ctx.fillRect(0, 0, w, h);" },
    ]);
    await page.evaluate(
      ({ a, b }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: `data:image/png;base64,${a}`, alt: 'Dark portrait', label: 'Dark' },
          { src: `data:image/png;base64,${b}`, alt: 'Light landscape', label: 'Light' },
        ];
        el.mode = 'side-by-side';
        el.fit = 'stretch';
        el.zoom = 1;
      },
      { a: dark!.toString('base64'), b: light!.toString('base64') },
    );
    await page.waitForTimeout(1100);
    const changes = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      vp.focus();
      let n = 0;
      let prev = el.activeIndex;
      for (let i = 0; i < 8; i++) {
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 === 0 ? '2' : '1', bubbles: true, composed: true }));
        if (el.activeIndex !== prev) n++;
        prev = el.activeIndex;
      }
      return n;
    });
    expect(changes).toBeLessThanOrEqual(4);
  });

  test('P0-2: declarative active-index / compare-index survive upgrade alongside mode', async ({ page }) => {
    await page.goto('/');
    const [a, b, c] = await pngBytes(page, [
      { w: 40, h: 40, draw: "ctx.fillStyle = '#c00'; ctx.fillRect(0, 0, w, h);" },
      { w: 40, h: 40, draw: "ctx.fillStyle = '#0c0'; ctx.fillRect(0, 0, w, h);" },
      { w: 40, h: 40, draw: "ctx.fillStyle = '#00c'; ctx.fillRect(0, 0, w, h);" },
    ]);
    const result = await page.evaluate(
      ({ a, b, c }) => {
        const host = document.createElement('div');
        host.innerHTML = `<y11n-image-compare id="decl-r11" mode="difference" active-index="2" compare-index="0">
          <img src="data:image/png;base64,${a}" alt="Red">
          <img src="data:image/png;base64,${b}" alt="Green">
          <img src="data:image/png;base64,${c}" alt="Blue">
        </y11n-image-compare>`;
        document.body.prepend(host);
        const el = host.querySelector('#decl-r11') as CompareEl;
        return {
          active: el.activeIndex,
          compare: el.compareIndex,
          activeAttr: el.getAttribute('active-index'),
          compareAttr: el.getAttribute('compare-index'),
        };
      },
      { a: a!.toString('base64'), b: b!.toString('base64'), c: c!.toString('base64') },
    );
    expect(result).toEqual({ active: 2, compare: 0, activeAttr: '2', compareAttr: '0' });
  });

  test('P1-5: enabling Fade All Sequence selects the image it displays', async ({ page }) => {
    await page.goto('/');
    const urls = await pngBytes(page, [
      { w: 40, h: 40, draw: "ctx.fillStyle = '#c00'; ctx.fillRect(0, 0, w, h);" },
      { w: 40, h: 40, draw: "ctx.fillStyle = '#0c0'; ctx.fillRect(0, 0, w, h);" },
      { w: 40, h: 40, draw: "ctx.fillStyle = '#00c'; ctx.fillRect(0, 0, w, h);" },
    ]);
    await page.evaluate((b64s) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = b64s.map((d, i) => ({ src: `data:image/png;base64,${d}`, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'fade';
      el.fade = 50;
    }, urls.map((u) => u.toString('base64')));
    await page.waitForTimeout(1100);
    await page.locator('#demo-compare').locator('[data-action="toggle-fade-scope"]').click();
    expect(await page.evaluate(() => (document.querySelector('#demo-compare') as CompareEl).activeIndex)).toBe(1);
  });

  test('P1-6: each relative network image is inspected once (image + one inspection request)', async ({ page }) => {
    await page.goto('/');
    const [a, b] = await pngBytes(page, [
      { w: 40, h: 40, draw: "ctx.fillStyle = '#c00'; ctx.fillRect(0, 0, w, h);" },
      { w: 40, h: 40, draw: "ctx.fillStyle = '#0c0'; ctx.fillRect(0, 0, w, h);" },
    ]);
    const counts: Record<string, number> = {};
    await page.route('**/once-r11-*.png', async (route) => {
      const name = new URL(route.request().url()).pathname;
      counts[name] = (counts[name] ?? 0) + 1;
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'Cache-Control': 'no-store' },
        body: name.endsWith('a.png') ? a! : b!,
      });
    });
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: 'once-r11-a.png', alt: 'A', label: 'A' },
        { src: 'once-r11-b.png', alt: 'B', label: 'B' },
      ];
      el.mode = 'side-by-side';
    });
    await expect(page.locator('#demo-compare').locator('.sbs-pane[data-pane-index="1"] img')).toBeVisible();
    await page.waitForTimeout(800);
    expect(counts['/once-r11-a.png']).toBe(2);
    expect(counts['/once-r11-b.png']).toBe(2);
  });

  test('P2-7: Difference summary for a failed load points to Retry, not CORS', async ({ page }) => {
    await page.route('**/missing-r11.png', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    const [a] = await pngBytes(page, [{ w: 40, h: 40, draw: "ctx.fillStyle = '#c00'; ctx.fillRect(0, 0, w, h);" }]);
    await page.evaluate((a) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.diffDescription = '';
      el.diffDescriptions = {};
      el.images = [
        { src: `data:image/png;base64,${a}`, alt: 'OK', label: 'OK' },
        { src: '/missing-r11.png', alt: 'Missing', label: 'Missing' },
      ];
      el.mode = 'difference';
    }, a!.toString('base64'));
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="diff-status-live"]')).toContainText('failed to load');
    const summary = () =>
      page.evaluate(
        () =>
          document.querySelector('#demo-compare')!.shadowRoot!.querySelector('[data-ref="diff-summary-details"]')
            ?.textContent ?? '',
      );
    await expect.poll(summary).toContain('Retry');
    expect(await summary()).not.toContain('CORS');
  });
});

test.describe('<y11n-image-compare> Pi Review Round 11 regressions (Retina, DPR 2)', () => {
  test.use({ deviceScaleFactor: 2 });

  test('P0-3/P0-4: 2x srcset (also reused as src) and Retina warps never report an exact 0% for a 1-texel change', async ({ page }) => {
    await page.goto('/');
    const [shotA, shotB] = await pngBytes(page, [
      { w: 512, h: 512, draw: RULE(300) },
      { w: 512, h: 512, draw: RULE(301) },
    ]);
    await page.route('**/shot-r11-a.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: shotA! }));
    await page.route('**/shot-r11-b.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: shotB! }));
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '/shot-r11-a.png', srcset: '/shot-r11-a.png 2x', alt: 'Before', label: 'Before' },
        { src: '/shot-r11-b.png', srcset: '/shot-r11-b.png 2x', alt: 'After', label: 'After' },
      ];
      el.mode = 'difference';
      el.zoom = 2;
    });
    const live = page.locator('#demo-compare').locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('Before vs After');
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');

    // srcset-only 2x + perspective warp on both images
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: '', srcset: '/shot-r11-a.png 2x', alt: 'Before 2x', label: 'Before 2x' },
        { src: '', srcset: '/shot-r11-b.png 2x', alt: 'After 2x', label: 'After 2x' },
      ];
      el.fit = 'warp';
      el.zoom = 3;
    });
    await expect(live).toContainText('Before 2x vs After 2x');
    for (const target of ['0', '1']) {
      await page.waitForTimeout(1100);
      await page.evaluate((target) => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const inspectorBtn = sr.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
        if (inspectorBtn.getAttribute('aria-expanded') !== 'true') inspectorBtn.click();
        const sel = sr.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
        sel.value = target;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        sr.querySelector<HTMLButtonElement>('[data-select-corner="tr"]')!.click();
        const x = sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
        x.value = '250';
        x.dispatchEvent(new Event('change', { bubbles: true }));
      }, target);
    }
    await page.waitForTimeout(500);
    await expect(live).not.toContainText('0% changed; no RGB channel differences detected');
  });
});
