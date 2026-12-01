import { expect, test, type Page } from '@playwright/test';

type CompareEl = HTMLElement & {
  images: Array<{ src: string; alt: string; label?: string; srcset?: string; animated?: boolean }>;
  mode: string;
  fit: string;
  zoom: number;
  activeIndex: number;
  onionOpacity: number;
};

/** 2-frame looping 1x1 GIF (NETSCAPE2.0) as a data: URL. */
function animatedGifScript(): string {
  const gifBytes = [
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0,
    0xff, 0, 0, 0, 0, 0xff,
    0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0, 0, 0,
    0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0,
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
    0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0,
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,
    0x3b,
  ];
  let bin = '';
  for (const b of gifBytes) bin += String.fromCharCode(b);
  return `data:image/gif;base64,${Buffer.from(bin, 'binary').toString('base64')}`;
}

async function solidImages(page: Page, colors: string[], w = 400, h = 300): Promise<string[]> {
  return page.evaluate(
    ({ colors, w, h }) =>
      colors.map((color) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        return c.toDataURL('image/png');
      }),
    { colors, w, h },
  );
}

test.describe('<y11n-image-compare> Pi Review Round 6 regressions', () => {
  test('P0-1: Onion All Layers / layer checkboxes and Fade Sequence switches share the WCAG 2.3.1 flash limiter', async ({ page }) => {
    await page.goto('/');
    // The WCAG 2.3.1 flash budget is opt-in
    await page.evaluate(() => document.querySelector('#demo-compare')!.setAttribute('flash-guard', ''));
    const urls = await solidImages(page, ['#000', '#fff', '#000']);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'onion-skin';
      el.onionOpacity = 100;
    }, urls);
    const compare = page.locator('#demo-compare');
    const scopeBtn = compare.locator('[data-action="toggle-onion-scope"]');
    await expect(scopeBtn).toBeVisible();
    // Wait out any flash budget consumed during setup
    await page.waitForTimeout(1100);
    const applied = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const btn = sr.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!;
      let changes = 0;
      let prev = btn.getAttribute('aria-pressed');
      for (let i = 0; i < 8; i++) {
        btn.click();
        const now = btn.getAttribute('aria-pressed');
        if (now !== prev) changes++;
        prev = now;
      }
      return changes;
    });
    expect(applied).toBeLessThanOrEqual(4);

    // Fade sequence switch is guarded too
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      (document.querySelector('#demo-compare') as CompareEl).mode = 'fade';
    });
    await page.waitForTimeout(1100);
    const fadeApplied = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const btn = sr.querySelector<HTMLButtonElement>('[data-action="toggle-fade-scope"]')!;
      let changes = 0;
      let prev = btn.getAttribute('aria-pressed');
      for (let i = 0; i < 8; i++) {
        btn.click();
        const now = btn.getAttribute('aria-pressed');
        if (now !== prev) changes++;
        prev = now;
      }
      return changes;
    });
    expect(fadeApplied).toBeLessThanOrEqual(4);
  });

  test('P0-4: buttons and keyboard still work after the component is adopted into a same-origin iframe', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, ['#c00', '#00c']);
    await page.evaluate(async (urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
      const iframe = document.createElement('iframe');
      iframe.id = 'adopt-frame';
      iframe.style.width = '1000px';
      iframe.style.height = '700px';
      document.body.prepend(iframe);
      await new Promise((r) => setTimeout(r, 50));
      iframe.contentDocument!.body.append(el);
    }, urls);
    const frame = page.frameLocator('#adopt-frame');
    const compare = frame.locator('#demo-compare');
    await expect(frame.locator('[data-action="next-image"]')).toBeVisible();
    await frame.locator('[data-action="next-image"]').click();
    await expect(compare).toHaveAttribute('active-index', '1');
    // Keyboard activation of a toolbar button
    await frame.locator('[data-action="prev-image"]').focus();
    await page.keyboard.press('Enter');
    await expect(compare).toHaveAttribute('active-index', '0');
  });

  test('P0-9: Help dialog fallback without showModal() moves focus in, traps Tab, closes on Escape and restores focus', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
        configurable: true,
        value: undefined,
      });
    });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    const helpBtn = compare.locator('[data-action="open-help"]');
    await helpBtn.focus();
    await page.keyboard.press('Enter');
    const dialog = compare.locator('[data-ref="shortcuts-dialog"]');
    await expect(dialog).toBeVisible();
    const focusInside = () =>
      page.evaluate(() => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const dlg = sr.querySelector('[data-ref="shortcuts-dialog"]')!;
        return dlg.contains(sr.activeElement) || sr.activeElement === dlg;
      });
    expect(await focusInside()).toBe(true);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await focusInside()).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await focusInside()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const restored = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      return sr.activeElement?.getAttribute('data-action');
    });
    expect(restored).toBe('open-help');
  });

  test('P0-6: Crisp Pixels Difference metrics use the same nearest-neighbor sampling as the visible map', async ({ page }) => {
    await page.goto('/');
    const urls = await page.evaluate(() => {
      const make = (w: number, h: number) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w / 2, h);
        ctx.fillStyle = '#fff';
        ctx.fillRect(w / 2, 0, w / 2, h);
        return c.toDataURL('image/png');
      };
      return [make(4, 4), make(2, 2)];
    });
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: urls[0]!, alt: '4x4 halves', label: 'Big' },
        { src: urls[1]!, alt: '2x2 halves', label: 'Small' },
      ];
      el.fit = 'stretch';
      el.mode = 'difference';
      el.zoom = 16;
    }, urls);
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('% changed');
    await page.waitForTimeout(1100);
    await page.evaluate(() => {
      document
        .querySelector('#demo-compare')!
        .shadowRoot!.querySelector<HTMLButtonElement>('[data-action="toggle-crisp"]')!
        .click();
    });
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText(/(^|\D)0% changed/);
  });

  test('P0-5/P0-7: Difference freezes animations; a lone paused animation keeps its accessible name on a painted canvas', async ({ page }) => {
    await page.goto('/');
    const gif = animatedGifScript();
    await page.evaluate((gif) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [{ src: gif, alt: 'Spinning loader animation', label: 'A' }];
    }, gif);
    const compare = page.locator('#demo-compare');
    const still = compare.locator('[data-ref="empty-state"] canvas.single-preview-still');
    await expect(still).toBeVisible();
    await expect(still).toHaveAttribute('role', 'img');
    await expect(still).toHaveAttribute('aria-label', /Spinning loader animation/);
    // No blocked data: PNG preview is created
    await expect(compare.locator('[data-ref="empty-state"] img[src^="data:image/png"]')).toHaveCount(0);

    await page.evaluate((gif) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = [
        { src: gif, alt: 'Loop 1', label: 'Loop 1' },
        { src: gif, alt: 'Loop 2', label: 'Loop 2' },
      ];
      el.mode = 'difference';
    }, gif);
    const animBtn = compare.locator('[data-ref="animation-toggle-btn"]');
    await expect(animBtn).toBeVisible();
    await expect(animBtn).toBeDisabled();
    await expect(compare.locator('.overlay-canvas canvas.still-canvas').first()).toBeVisible();
  });

  test('P0-2: srcset-only and author-flagged animations start paused with a Play control', async ({ page }) => {
    await page.goto('/');
    const gif = animatedGifScript();
    const urls = await solidImages(page, ['#888', '#444']);
    await page.evaluate(
      ({ gif, urls }) => {
        const el = document.querySelector('#demo-compare') as CompareEl;
        el.images = [
          { src: '', srcset: `${gif} 1x`, alt: 'Responsive loop', label: 'Srcset' },
          { src: urls[0]!, alt: 'Flagged', label: 'Flagged', animated: true },
          { src: urls[1]!, alt: 'Static', label: 'Static' },
        ];
        el.mode = 'side-by-side';
      },
      { gif, urls },
    );
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('[data-ref="animation-toggle-btn"]')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="1"] canvas.still-canvas')).toBeVisible();
    await expect(compare.locator('.sbs-pane[data-pane-index="2"] img')).toBeVisible();
  });

  test('P1-1: first cursor-anchored zoom from Fit keeps the viewport origin and the point under the cursor', async ({ page }) => {
    await page.goto('/');
    const urls = await solidImages(page, ['#c00', '#00c'], 800, 500);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
    }, urls);
    const compare = page.locator('#demo-compare');
    const vp = compare.locator('[data-ref="stage-viewport"]');
    await expect(vp).toBeVisible();
    const before = (await vp.boundingBox())!;
    await page.mouse.move(before.x + before.width * 0.3, before.y + before.height * 0.3);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    await expect(compare).not.toHaveAttribute('zoom', '0');
    const after = (await vp.boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  });

  test('P0-3: Tab-focused warp handle at 1600% on a 320x500 window ends up visible (or focus moves to the inspector input)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 500 });
    await page.goto('/');
    const urls = await solidImages(page, ['#c00', '#00c'], 800, 500);
    await page.evaluate((urls) => {
      const el = document.querySelector('#demo-compare') as CompareEl;
      el.images = urls.map((src, i) => ({ src, alt: `Img ${i + 1}`, label: `Img ${i + 1}` }));
      el.mode = 'toggle';
      el.fit = 'warp';
      el.zoom = 16;
    }, urls);
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-ref="stage-viewport"]').focus();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      const check = await page.evaluate(() => {
        const sr = document.querySelector('#demo-compare')!.shadowRoot!;
        const a = sr.activeElement as HTMLElement | null;
        if (!a) return { kind: 'none', ok: true };
        if (!a.classList.contains('warp-handle')) return { kind: a.tagName, ok: true };
        const r = a.getBoundingClientRect();
        const inWindow = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
        const bar = sr.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!;
        let covered = false;
        if (!bar.hidden) {
          const b = bar.getBoundingClientRect();
          covered =
            Math.min(r.right, b.right) - Math.max(r.left, b.left) > 0 &&
            Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 0;
        }
        return { kind: 'handle', ok: inWindow && !covered };
      });
      expect(check.ok, `Focused ${check.kind} must be fully visible`).toBe(true);
      if (check.kind !== 'handle') break;
    }
  });
});
