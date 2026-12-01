import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; animated?: boolean }>;
  mode: string;
  fit: string;
  zoom: number;
  fade: number;
  diffGain: number;
  activeIndex: number;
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

test.describe('<y11n-image-compare> Pi Review Round 7 regressions', () => {
  test('P0-1: single-step Gain reversals and Warp Target flips share the WCAG 2.3.1 flash budget', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, [
      { color: '#000', w: 300, h: 200 },
      { color: '#666', w: 300, h: 200 },
      { color: '#fff', w: 300, h: 200 },
    ]);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'difference';
    }, urls);
    await page.waitForTimeout(1100);
    const gainChanges = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const slider = el.shadowRoot!.querySelector<HTMLInputElement>('[data-ref="diff-slider"]')!;
      let changes = 0;
      let prev = el.diffGain;
      for (let i = 0; i < 8; i++) {
        slider.value = String(i % 2 === 0 ? 2 : 1);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        if (el.diffGain !== prev) changes++;
        prev = el.diffGain;
      }
      return changes;
    });
    expect(gainChanges).toBeLessThanOrEqual(4);

    // Warp target alternation in Toggle between invisible layers
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.mode = 'toggle';
      el.fit = 'warp';
    });
    await page.waitForTimeout(1100);
    const targetChanges = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      const select = el.shadowRoot!.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
      let changes = 0;
      let prev = el.activeIndex;
      for (let i = 0; i < 8; i++) {
        select.value = String(i % 2 === 0 ? 1 : 2);
        select.dispatchEvent(new Event('change', { bubbles: true }));
        if (el.activeIndex !== prev) changes++;
        prev = el.activeIndex;
      }
      return changes;
    });
    expect(targetChanges).toBeLessThanOrEqual(4);
  });

  test('P0-2: identity Warp Difference text alternative reports single-texel differences the map shows', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const solid = document.createElement('canvas');
      solid.width = 200;
      solid.height = 200;
      const sctx = solid.getContext('2d')!;
      sctx.fillStyle = '#010000';
      sctx.fillRect(0, 0, 200, 200);

      const checker = document.createElement('canvas');
      checker.width = 200;
      checker.height = 200;
      const cctx = checker.getContext('2d')!;
      const data = cctx.createImageData(200, 200);
      for (let y = 0; y < 200; y++) {
        for (let x = 0; x < 200; x++) {
          const i = (y * 200 + x) * 4;
          const border = x === 0 || y === 0 || x === 199 || y === 199;
          data.data[i] = border ? 1 : (x + y) % 2 === 0 ? 0 : 2;
          data.data[i + 3] = 255;
        }
      }
      cctx.putImageData(data, 0, 0);
      return [solid.toDataURL('image/png'), checker.toDataURL('image/png')];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: urls[0]!, alt: 'Solid', label: 'Solid' },
        { src: urls[1]!, alt: 'Checker', label: 'Checker' },
      ];
      el.fit = 'warp';
      el.mode = 'difference';
      el.zoom = 1;
      el.diffGain = 10;
    }, urls);
    const metrics = page.locator('#demo-compare').locator('[data-ref="diff-metrics"]');
    await expect(metrics).toContainText('% changed');
    await expect(metrics).not.toHaveText(/^0% changed/);
  });

  test('P0-4: percent-encoded (non-base64) APNG data URL is detected and paused', async ({ page }) => {
    await page.goto('/');
    const apngUrl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#f00';
      ctx.fillRect(0, 0, 8, 8);
      const b64 = c.toDataURL('image/png').split(',')[1]!;
      const bin = atob(b64);
      const png = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      const crcTable = new Uint32Array(256).map((_, n) => {
        let k = n;
        for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1;
        return k >>> 0;
      });
      const crc32 = (bytes: Uint8Array) => {
        let crc = 0xffffffff;
        for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff]! ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
      };
      // acTL: num_frames=1, num_plays=0, inserted after IHDR (8 + 25 bytes)
      const body = new Uint8Array([0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 1, 0, 0, 0, 0]);
      const crc = crc32(body);
      const chunk = new Uint8Array([0, 0, 0, 8, ...body, crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
      const out = new Uint8Array(png.length + chunk.length);
      out.set(png.subarray(0, 33), 0);
      out.set(chunk, 33);
      out.set(png.subarray(33), 33 + chunk.length);
      let enc = '';
      for (const b of out) enc += `%${b.toString(16).padStart(2, '0')}`;
      return `data:image/png,${enc}`;
    });
    const [other] = await solidImages(page, [{ color: '#00f', w: 8, h: 8 }]);
    await page.evaluate(
      ({ apngUrl, other }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: apngUrl, alt: 'Percent APNG', label: 'APNG' },
          { src: other!, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'side-by-side';
      },
      { apngUrl, other },
    );
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
  });

  test('P0-5: a component moved out of an iframe that is then removed keeps working (migrates to the destination realm)', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(async () => {
      const iframe = document.createElement('iframe');
      iframe.id = 'source-frame';
      iframe.src = '/';
      iframe.style.width = '900px';
      iframe.style.height = '700px';
      document.body.prepend(iframe);
      await new Promise<void>((resolve) => iframe.addEventListener('load', () => resolve(), { once: true }));
      const win = iframe.contentWindow!;
      await win.customElements.whenDefined('y11n-image-compare');
      const inner = iframe.contentDocument!.querySelector('#demo-compare')!;
      inner.id = 'migrated-compare';
      const host = document.createElement('div');
      host.id = 'migration-host';
      document.body.prepend(host);
      host.append(inner);
      iframe.remove();
    });
    const migrated = page.locator('#migrated-compare');
    await expect(migrated).toHaveCount(1);
    const sameCtor = await page.evaluate(
      () => document.querySelector('#migrated-compare')!.constructor === customElements.get('y11n-image-compare'),
    );
    expect(sameCtor).toBe(true);
    const zoomBefore = await migrated.getAttribute('zoom');
    await migrated.locator('[data-action="zoom-in"]').click();
    await expect(migrated).not.toHaveAttribute('zoom', zoomBefore ?? '0');
  });

  test('P1-10: a lone playing animation is frozen when switched to Difference', async ({ page }) => {
    await page.goto('/');
    const gifBytes = [
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0xff, 0, 0, 0, 0, 0xff,
      0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0, 0, 0,
      0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
      0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,
      0x3b,
    ];
    const gif = `data:image/gif;base64,${Buffer.from(gifBytes).toString('base64')}`;
    await page.evaluate((gif) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [{ src: gif, alt: 'Lone loop', label: 'Loop' }];
    }, gif);
    const compare = page.locator('#demo-compare');
    const btn = compare.locator('[data-ref="animation-toggle-btn"]');
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(btn).toHaveText('Pause Animation');
    await expect(compare.locator('[data-ref="empty-state"] img.single-preview')).toBeVisible();
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).mode = 'difference';
    });
    await expect(compare.locator('[data-ref="empty-state"] canvas.single-preview-still')).toBeVisible();
    await expect(compare.locator('[data-ref="empty-state"] img.single-preview')).toBeHidden();
  });

  test('P1-11: Help fallback modal makes the page behind it inert and restores it on close', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: undefined });
    });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="open-help"]').click();
    await expect(compare.locator('[data-ref="shortcuts-dialog"]')).toBeVisible();
    const inertOutside = await page.evaluate(() => {
      const presetBtn = document.querySelector('[data-preset="two"]')!;
      return presetBtn.closest('[inert]') !== null;
    });
    expect(inertOutside).toBe(true);
    await page.keyboard.press('Escape');
    await expect(compare.locator('[data-ref="shortcuts-dialog"]')).toBeHidden();
    const anyInert = await page.evaluate(() => document.querySelectorAll('[inert]').length);
    expect(anyInert).toBe(0);
  });

  test('P1-9: Fade Sequence renders a stop with the same geometry whether reached by slider or shortcut', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, [
      { color: '#c00', w: 480, h: 320 },
      { color: '#0c0', w: 200, h: 500 },
      { color: '#00c', w: 480, h: 320 },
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
    await page.waitForTimeout(1100);
    const measureB = () =>
      page.evaluate(() => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const img = sr.querySelector<HTMLImageElement>('.overlay-canvas .stage-layer[data-image-index="1"] img')!;
        const r = img.getBoundingClientRect();
        return `${Math.round(r.width)}x${Math.round(r.height)}`;
      });
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).fade = 33;
    });
    await page.waitForTimeout(200);
    const viaSlider = await measureB();
    await page.waitForTimeout(1100);
    await compare.locator('[data-ref="stage-viewport"]').focus();
    await page.keyboard.press('2');
    await page.waitForTimeout(200);
    const viaShortcut = await measureB();
    expect(viaShortcut).toBe(viaSlider);
  });
});
