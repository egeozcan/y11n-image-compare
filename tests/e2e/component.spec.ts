import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function assertNoA11yViolations(page: Page, contextLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations,
    `Expected 0 WCAG 2.2 AA violations in "${contextLabel}", found:\n${JSON.stringify(results.violations, null, 2)}`,
  ).toEqual([]);
}

test.describe('<y11n-image-compare> E2E & WCAG 2.2 AA Accessibility', () => {
  test('passes axe-core WCAG 2.2 AA across all 6 modes, inspector, warp, and shortcuts dialog', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await expect(compare).toBeVisible();

    // 1. Side-by-Side (default 2 images)
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);
    await assertNoA11yViolations(page, 'Side-by-Side (2 images)');

    // 2. Click to Toggle
    await compare.locator('[data-mode="toggle"]').click();
    await expect(compare.locator('[data-mode="toggle"]')).toHaveAttribute('aria-pressed', 'true');
    await assertNoA11yViolations(page, 'Click to Toggle');

    // 3. Fade
    await compare.locator('[data-mode="fade"]').click();
    await expect(compare.locator('[data-ref="fade-slider"]')).toBeVisible();
    await assertNoA11yViolations(page, 'Fade');

    // 3b. Wipe, with the divider control focused
    await compare.locator('[data-mode="wipe"]').click();
    await expect(compare.locator('[data-ref="wipe-ui"]')).toBeVisible();
    await compare.locator('[data-ref="wipe-range"]').focus();
    await assertNoA11yViolations(page, 'Wipe');

    // 4. Onion Skin + Color Tint
    await compare.locator('[data-mode="onion-skin"]').click();
    await compare.locator('[data-action="toggle-onion-tint"]').click();
    await expect(compare.locator('[data-ref="tint-legend"]')).toBeVisible();
    await assertNoA11yViolations(page, 'Onion Skin + Tint');

    // 5. Difference + Gain + Invert
    await compare.locator('[data-mode="difference"]').click();
    await compare.locator('[data-action="toggle-diff-invert"]').click();
    await expect(compare.locator('[data-ref="diff-slider"]')).toBeVisible();
    await assertNoA11yViolations(page, 'Difference + Invert');

    // 6. Transform & Align Inspector + 4-Corner Warp
    await compare.locator('[data-action="toggle-inspector"]').click();
    await expect(compare.locator('#y11n-inspector')).toBeVisible();
    await compare.locator('[data-fit="warp"]').click();
    await expect(compare.locator('[data-ref="warp-overlay"]')).toBeVisible();
    await expect(compare.locator('.warp-handle')).toHaveCount(4);
    await assertNoA11yViolations(page, 'Inspector + 4-Corner Warp');

    // 7. Shortcuts <dialog>
    await compare.locator('[data-action="open-help"]').click();
    await expect(compare.locator('[data-ref="shortcuts-dialog"]')).toBeVisible();
    await assertNoA11yViolations(page, 'Shortcuts Dialog');
    await compare.locator('[data-action="close-help"]').click();
  });

  test('passes axe-core in dark mode, light mode, 6 images, forced colors, and reduced motion', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // Load 6 images
    await page.locator('[data-preset="six"]').click();
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(6);

    // Explicit Light theme
    await page.locator('#demo-theme').selectOption('light');
    await assertNoA11yViolations(page, '6 images Light theme');

    // Explicit Dark theme + Onion All Layers
    await page.locator('#demo-theme').selectOption('dark');
    await compare.locator('[data-mode="onion-skin"]').click();
    await compare.locator('[data-action="toggle-onion-scope"]').click();
    await assertNoA11yViolations(page, '6 images Dark theme Onion All Layers');

    // Forced Colors + Reduced Motion emulation
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();
    await assertNoA11yViolations(page, 'Forced Colors + Reduced Motion + Warp');
  });

  test('supports click-to-toggle, Shift+click backward, and drag-does-not-toggle', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="six"]').click();
    await compare.locator('[data-mode="toggle"]').click();

    const viewport = compare.locator('[data-ref="stage-viewport"]');
    const status = compare.locator('[data-ref="toggle-status"]');
    await expect(status).toContainText('1/6');

    // Click viewport -> advances to 2/6
    await viewport.scrollIntoViewIfNeeded();
    const box = await viewport.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(status).toContainText('2/6');

    // Shift+Click -> goes back to 1/6
    await page.keyboard.down('Shift');
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.keyboard.up('Shift');
    await expect(status).toContainText('1/6');

    // Drag > 40px -> pans without toggling!
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 60, box!.y + box!.height / 2 + 25, { steps: 5 });
    await page.mouse.up();
    await expect(status).toContainText('1/6');
  });

  test('supports mismatched dimensions, 9-point anchor, stretch, and 4-corner warp matrix3d', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="mismatched"]').click();

    // Dimension mismatch notice & quick stretch button should appear
    await expect(compare.locator('[data-ref="status-dimensions"]')).toContainText('Dimensions differ');
    await expect(compare.locator('[data-ref="quick-stretch-btn"]')).toBeVisible();

    // Open inspector, test anchor & stretch & warp
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-anchor="top-left"]').click();
    await expect(compare).toHaveAttribute('anchor', 'top-left');

    await compare.locator('[data-ref="quick-stretch-btn"]').click();
    await expect(compare).toHaveAttribute('fit', 'stretch');

    // Switch to 4-Corner Warp in Difference mode and verify matrix3d is applied
    await compare.locator('[data-mode="difference"]').click();
    await compare.locator('[data-fit="warp"]').click();
    await compare.locator('[data-warp-step="x:10"]').click();
    await expect(compare.locator('[data-ref="warp-x-input"]')).toHaveValue('10');

    const transformVal = await compare
      .locator('.overlay-canvas .stage-layer[data-image-index="1"]')
      .evaluate((el) => (el as HTMLElement).style.transform);
    expect(transformVal).toMatch(/^matrix3d\(/);
  });

  test('handles 0, 1, 8 (>6 clamped), and broken image URLs gracefully', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // 8 images clamped to 6
    await page.locator('[data-preset="eight"]').click();
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(6);
    await expect(compare.locator('[data-ref="status-warning"]')).toContainText(
      'Showing first 6 of 8 images',
    );

    // 1 image notice
    await page.locator('[data-preset="one"]').click();
    await expect(compare.locator('[data-ref="empty-state"]')).toContainText('1 image loaded');
    await assertNoA11yViolations(page, '1 image state');

    // 0 images notice
    await page.locator('[data-preset="empty"]').click();
    await expect(compare.locator('[data-ref="empty-state"]')).toContainText('No images to compare');
    await assertNoA11yViolations(page, '0 images state');

    // Broken image URL shows accessible error card with Retry while others remain usable
    await page.locator('[data-preset="broken"]').click();
    await expect(compare.locator('.sbs-pane .error-card:not([hidden])')).toHaveCount(1);
    await expect(compare.locator('.sbs-pane .error-card:not([hidden]) button')).toHaveText('Retry');
    await assertNoA11yViolations(page, 'Broken image partial error state');
  });

  test('supports full keyboard-only workflow without dropping focus to body', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="six"]').click();

    // Focus stage viewport and test keyboard navigation
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();

    await page.keyboard.press('+');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('2');
    await expect(compare).toHaveAttribute('active-index', '1');

    // Switch to toggle, press Space on focused viewport -> advances to index 2
    await compare.locator('[data-mode="toggle"]').click();
    await viewport.focus();
    await page.keyboard.press('Space');
    await expect(compare).toHaveAttribute('active-index', '2');

    // Activate warp, focus TL handle, nudge with Shift+ArrowRight -> never drops focus to body
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();
    const tlHandle = compare.locator('.warp-handle[data-corner="tl"]');
    await tlHandle.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(compare.locator('[data-ref="warp-x-input"]')).toHaveValue('10');

    const activeTag = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare');
      return host?.shadowRoot?.activeElement?.getAttribute('data-corner');
    });
    expect(activeTag).toBe('tl');
  });

  test('adapts cleanly at 375px mobile and 1280px desktop with zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="toggle-inspector"]').click();
    await expect(compare.locator('#y11n-inspector')).toBeVisible();

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(mobileOverflow).toBe(false);
    await assertNoA11yViolations(page, 'Mobile 375px with Inspector');

    await page.setViewportSize({ width: 1280, height: 900 });
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(desktopOverflow).toBe(false);
  });

  test('computes Difference % changed metrics, supports Fade Sequence & Toggle Pair A↔B, and auto-pans focused off-screen warp handle', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // Difference % changed appears after switching from Side-by-Side to Difference
    await compare.locator('[data-mode="difference"]').click();
    await expect(compare.locator('[data-ref="diff-metrics"]')).toBeVisible();
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('% changed');

    // 6-image Fade Sequence mode & Toggle Pair A↔B mode
    await page.locator('[data-preset="six"]').click();
    await compare.locator('[data-mode="fade"]').click();
    await compare.locator('[data-action="toggle-fade-scope"]').click();
    await expect(compare.locator('[data-ref="stage-badge"]')).toContainText('Frame');
    await assertNoA11yViolations(page, 'Fade Sequence 6 images');

    await compare.locator('[data-mode="toggle"]').click();
    await compare.locator('[data-action="toggle-scope"]').click();
    await expect(compare.locator('[data-ref="pair-pickers"]')).toBeVisible();
    await compare.locator('[data-ref="select-compare"]').selectOption('4');
    // Fade-scope + mode switches above consumed the shared WCAG 2.3.1 flash budget; let the 1s window elapse
    await page.waitForTimeout(1100);
    await compare.locator('[data-action="next-image"]').click();
    await expect(compare).toHaveAttribute('active-index', '4');

    // Zoom in deeply, activate 4-Corner Warp, focus off-screen BR warp handle -> auto-pans into visible bounds
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();
    for (let i = 0; i < 6; i++) {
      await compare.locator('[data-action="zoom-in"]').click();
    }
    const brHandle = compare.locator('.warp-handle[data-corner="br"]');
    await brHandle.focus();

    const inside = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare')!;
      const sr = host.shadowRoot!;
      const shellRect = sr.querySelector('.stage-shell')!.getBoundingClientRect();
      const btnRect = sr.querySelector('.warp-handle[data-corner="br"]')!.getBoundingClientRect();
      const cx = btnRect.left + btnRect.width / 2;
      const cy = btnRect.top + btnRect.height / 2;
      return (
        cx >= shellRect.left &&
        cx <= shellRect.right &&
        cy >= shellRect.top &&
        cy <= shellRect.bottom
      );
    });
    expect(inside).toBe(true);
  });

  test('enforces WCAG 2.1.4 shortcut scoping & disable toggle and preserves focus when quick-stretch or Retry hides', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="mismatched"]').click();

    // 1. Single-character shortcut '2' must NOT fire while focus is on a toolbar button
    const zoomInBtn = compare.locator('[data-action="zoom-in"]');
    await zoomInBtn.focus();
    await page.keyboard.press('2');
    await expect(compare).not.toHaveAttribute('active-index', '1');

    // 2. Disable single-character shortcuts in Shortcuts dialog -> '2' ignored on viewport, Arrow/Space still work
    await compare.locator('[data-action="open-help"]').click();
    await compare.locator('[data-ref="shortcuts-enabled-checkbox"]').uncheck();
    await compare.locator('[data-action="close-help"]').click();

    await compare.locator('[data-mode="toggle"]').click();
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await page.keyboard.press('2');
    await expect(compare).not.toHaveAttribute('active-index', '1');
    // Space still toggles in Toggle mode even with single-char shortcuts disabled
    await page.keyboard.press('Space');
    await expect(compare).toHaveAttribute('active-index', '1');

    // 3. Focus handoff when quickStretchBtn hides -> moves to inspectorBtn (never document.body)
    const quickStretch = compare.locator('[data-ref="quick-stretch-btn"]');
    await expect(quickStretch).toBeVisible();
    await quickStretch.focus();
    await page.keyboard.press('Enter');
    await expect(quickStretch).toBeHidden();
    const activeActionAfterStretch = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')?.shadowRoot;
      return sr?.activeElement?.getAttribute('data-action');
    });
    expect(activeActionAfterStretch).toBe('toggle-inspector');

    // 4. Focus handoff when Retry inside broken-image error card hides -> moves to stage-viewport
    await page.locator('[data-preset="broken"]').click();
    await compare.locator('[data-mode="side-by-side"]').click();
    const retryBtn = compare.locator('.sbs-pane .error-card:not([hidden]) button');
    await expect(retryBtn).toBeVisible();
    await retryBtn.focus();
    await page.keyboard.press('Enter');
    const activeRefAfterRetry = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')?.shadowRoot;
      return sr?.activeElement?.getAttribute('data-ref');
    });
    expect(activeRefAfterRetry).toBe('stage-viewport');
  });

  test('applies fit, anchor, stretch, and warp against stable reference frame in Toggle mode', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="mismatched"]').click();

    // Switch to Toggle mode and advance to Image 2 (600x600 vs Base 800x500)
    await compare.locator('[data-mode="toggle"]').click();
    await compare.locator('[data-action="next-image"]').click();
    await expect(compare).toHaveAttribute('active-index', '1');

    const getLayer1Box = () =>
      compare
        .locator('.overlay-canvas .stage-layer[data-image-index="1"]')
        .evaluate((el) => {
          const style = (el as HTMLElement).style;
          const refEl = el.closest('.ref-frame') as HTMLElement;
          return {
            refW: refEl.style.width,
            refH: refEl.style.height,
            w: style.width,
            h: style.height,
            transform: style.transform,
          };
        });

    // Contain inside 800x500 reference -> 500x500 centered at x=150, y=0
    const containBox = await getLayer1Box();
    expect(containBox.refW).toBe('800px');
    expect(containBox.refH).toBe('500px');
    expect(containBox.w).toBe('500px');
    expect(containBox.h).toBe('500px');
    expect(containBox.transform).toContain('150px');

    // Open inspector: Anchor top-left moves x to 0px
    await compare.locator('[data-action="toggle-inspector"]').click();
    // Fit/anchor changes share the WCAG 2.3.1 flash budget; pace clicks like a real user
    await page.waitForTimeout(400);
    await compare.locator('[data-anchor="top-left"]').click();
    const anchoredBox = await getLayer1Box();
    expect(anchoredBox.transform).toBe('translate3d(0px, 0px, 0px)');

    // Stretch fills 800x500 reference frame via non-uniform CSS scale() so even SVGs stretch edge-to-edge
    // Fit/anchor changes share the WCAG 2.3.1 flash budget; pace clicks like a real user
    await page.waitForTimeout(400);
    await compare.locator('[data-fit="stretch"]').click();
    const stretchBox = await getLayer1Box();
    expect(stretchBox.transform).toContain('scale(');
    const stretchRects = await compare
      .locator('.overlay-canvas .stage-layer[data-image-index="1"]')
      .evaluate((el) => {
        const layerRect = el.getBoundingClientRect();
        const refRect = el.closest('.ref-frame')!.getBoundingClientRect();
        return {
          dw: Math.abs(layerRect.width - refRect.width),
          dh: Math.abs(layerRect.height - refRect.height),
        };
      });
    expect(stretchRects.dw).toBeLessThan(2);
    expect(stretchRects.dh).toBeLessThan(2);

    // Cover fills 800x800 clipped to 800x500
    // Fit/anchor changes share the WCAG 2.3.1 flash budget; pace clicks like a real user
    await page.waitForTimeout(400);
    await compare.locator('[data-fit="cover"]').click();
    const coverBox = await getLayer1Box();
    expect(coverBox.w).toBe('800px');
    expect(coverBox.h).toBe('800px');

    // 4-Corner Warp applies matrix3d against the 800x500 reference frame and updates on corner nudge
    // Fit/anchor changes share the WCAG 2.3.1 flash budget; pace clicks like a real user
    await page.waitForTimeout(400);
    await compare.locator('[data-fit="warp"]').click();
    const warpBefore = await getLayer1Box();
    expect(warpBefore.refW).toBe('800px');
    expect(warpBefore.refH).toBe('500px');
    expect(warpBefore.transform).toMatch(/^matrix3d\(/);

    await compare.locator('[data-warp-step="x:10"]').click();
    const warpAfter = await getLayer1Box();
    expect(warpAfter.transform).not.toBe(warpBefore.transform);
  });

  test('recovers cleanly from 2 -> 0 -> same 2 images reload without stuck Loading state', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);
    await expect(compare.locator('.sbs-pane-meta')).not.toContainText(['Loading…']);

    // Clear to 0 images, then reload the exact same 2 images
    await page.locator('[data-preset="empty"]').click();
    await expect(compare.locator('[data-ref="empty-state"]')).toBeVisible();

    await page.locator('[data-preset="two"]').click();
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);
    await expect(compare.locator('.sbs-pane').nth(0)).toContainText('800×520');
    await expect(compare.locator('.sbs-pane').nth(1)).toContainText('800×520');
  });

  test('bounds Side-by-Side warp overlay to target pane and avoids warp button overflow at 520px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 560, height: 900 });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();

    // 1. Warp corner buttons must not overflow their fieldset at 520px-859px breakpoint
    const fieldsetOverflow = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const fs = sr.querySelector<HTMLElement>('[data-ref="warp-fieldset"]')!;
      const fsRect = fs.getBoundingClientRect();
      const btns = [...fs.querySelectorAll<HTMLElement>('.warp-corner-btn')];
      return btns.some((b) => b.getBoundingClientRect().right > fsRect.right + 1);
    });
    expect(fieldsetOverflow).toBe(false);

    // 2. Side-by-Side warp overlay must stay bounded inside target pane viewport (not overlapping header)
    const overlayBounded = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const overlayRect = sr.querySelector<HTMLElement>('[data-ref="warp-overlay"]')!.getBoundingClientRect();
      const targetVpRect = sr.querySelector<HTMLElement>('.sbs-pane[data-pane-index="1"] .sbs-pane-viewport')!.getBoundingClientRect();
      return (
        Math.abs(overlayRect.left - targetVpRect.left) <= 2 &&
        Math.abs(overlayRect.top - targetVpRect.top) <= 2 &&
        Math.abs(overlayRect.width - targetVpRect.width) <= 2 &&
        Math.abs(overlayRect.height - targetVpRect.height) <= 2
      );
    });
    expect(overlayBounded).toBe(true);
  });

  test('renders visible two-tone stage focus indicator above full-bleed blue image and keeps warp-overlay scrollLeft=0 at 400% zoom', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    // Load solid #1d4ed8 blue images matching focus ring color to verify two-tone ::after ring contrast
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
      };
      const blueSvg =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#1d4ed8"/></svg>');
      el.images = [
        { src: blueSvg, alt: 'Blue A', label: 'Blue A' },
        { src: blueSvg, alt: 'Blue B', label: 'Blue B' },
      ];
      el.mode = 'toggle';
    });

    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    // Keyboard focus triggers :focus-visible
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const afterStyle = await viewport.evaluate((el) => {
      const cs = getComputedStyle(el, '::after');
      return { content: cs.content, zIndex: cs.zIndex, boxShadow: cs.boxShadow };
    });
    expect(afterStyle.zIndex).toBe('20');
    expect(afterStyle.boxShadow).not.toBe('none');

    // Warp at 400% zoom: focusing and nudging handle must keep warp-overlay scrollLeft === 0 (overflow: clip)
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { zoom: number };
      el.zoom = 4;
    });
    const brHandle = compare.locator('.warp-handle[data-corner="br"]');
    await brHandle.focus();
    await page.keyboard.press('ArrowRight');
    const overlayScroll = await compare.locator('[data-ref="warp-overlay"]').evaluate((el) => ({
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      overflowX: getComputedStyle(el).overflowX,
    }));
    expect(overlayScroll.scrollLeft).toBe(0);
    expect(overlayScroll.scrollTop).toBe(0);
    expect(overlayScroll.overflowX).toBe('clip');
  });

  test('reflows cleanly at 320px viewport with long filenames and 200% font size without clipping', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/');
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
      };
      const svg =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#2563eb"/></svg>');
      el.images = [
        { src: svg, alt: 'Long A', label: 'very-long-production-screenshot-filename-release-2026-v1-final.png' },
        { src: svg, alt: 'Long B', label: 'very-long-production-screenshot-filename-release-2026-v2-final.png' },
      ];
      el.mode = 'fade';
    });

    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="toggle-inspector"]').click();

    const clippedAt320 = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare') as HTMLElement;
      const hostRect = host.getBoundingClientRect();
      const sr = host.shadowRoot!;
      const controls = [...sr.querySelectorAll<HTMLElement>('.toolbar button, .mode-bar button, .mode-bar select, .mode-bar input, .inspector button, .inspector select, .inspector input')];
      return controls
        .filter((el) => el.offsetParent !== null)
        .filter((el) => el.getBoundingClientRect().right > hostRect.right + 2)
        .map((el) => el.dataset['ref'] || el.dataset['action'] || el.tagName);
    });
    expect(clippedAt320).toEqual([]);
    await assertNoA11yViolations(page, '320px reflow with long filenames');

    // Also test 200% root font-size at 1280px
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    const clippedAt200 = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare') as HTMLElement;
      const hostRect = host.getBoundingClientRect();
      const sr = host.shadowRoot!;
      const controls = [...sr.querySelectorAll<HTMLElement>('.toolbar button, .mode-bar button, .mode-bar select, .mode-bar input')];
      return controls
        .filter((el) => el.offsetParent !== null)
        .filter((el) => el.getBoundingClientRect().right > hostRect.right + 2)
        .map((el) => el.dataset['ref'] || el.dataset['action'] || el.tagName);
    });
    expect(clippedAt200).toEqual([]);
  });

  test('renders identical semi-transparent images as 0% changed in Difference mode and handles non-blocking overlay errors', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
      };
      const halfRed =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="rgba(255,0,0,0.5)"/></svg>');
      el.images = [
        { src: halfRed, alt: 'Half Red A', label: 'Half Red A' },
        { src: halfRed, alt: 'Half Red B', label: 'Half Red B' },
      ];
      el.mode = 'difference';
    });

    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('0% changed');
    // Both overlay layers are wrapped in independent opaque-black .diff-surface containers
    await expect(compare.locator('.overlay-canvas .diff-surface')).toHaveCount(2);

    // Non-blocking error handling: broken compare image at Fade 0% must NOT block valid base image
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        fade: number;
      };
      const validSvg =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#10b981"/></svg>');
      el.images = [
        { src: validSvg, alt: 'Valid Base', label: 'Valid Base' },
        { src: 'https://127.0.0.1:1/does-not-exist.png', alt: 'Broken Overlay', label: 'Broken Overlay' },
      ];
      el.mode = 'fade';
      el.fade = 0;
    });

    // Wait briefly for the broken image to error
    await page.waitForTimeout(300);
    await expect(compare.locator('.overlay-canvas .error-card:not([hidden])')).toHaveCount(0);
    await expect(compare.locator('.overlay-canvas .error-banner')).toBeHidden();

    // Now move fade to 50% -> broken overlay is contributing, so non-blocking banner appears while valid layer stays visible
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { fade: number };
      el.fade = 50;
    });
    await expect(compare.locator('.overlay-canvas .error-banner')).toBeVisible();
    await expect(compare.locator('.overlay-canvas .error-card:not([hidden])')).toHaveCount(0);
    await expect(compare.locator('.overlay-canvas .stage-layer[data-image-index="0"]')).toBeVisible();
  });

  test('preserves warp handle grab offset on drag and supports CSS-scaled host ancestors', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-mode="toggle"]').click();
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();

    // Grab TL handle 10px left of its center and move +2px right -> coordinate should NOT jump negative
    const tlHandle = compare.locator('.warp-handle[data-corner="tl"]');
    const box = (await tlHandle.boundingBox())!;
    const startX = box.x + box.width / 2 - 10;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 4, startY);
    await page.mouse.up();

    const warpXVal = Number(await compare.locator('[data-ref="warp-x-input"]').inputValue());
    expect(warpXVal).toBeGreaterThanOrEqual(0);
    expect(warpXVal).toBeLessThan(20);

    // CSS-scaled host ancestor (transform: scale(0.5)) should keep ref-frame centered cleanly
    await page.evaluate(() => {
      const host = document.querySelector('#demo-compare') as HTMLElement;
      host.style.transform = 'scale(0.5)';
      host.style.transformOrigin = 'top left';
    });
    await compare.locator('[data-action="reset-view"]').click();
    const centeredOk = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const vpRect = sr.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!.getBoundingClientRect();
      const refRect = sr.querySelector<HTMLElement>('.overlay-canvas .ref-frame')!.getBoundingClientRect();
      const vpCx = vpRect.left + vpRect.width / 2;
      const refCx = refRect.left + refRect.width / 2;
      return Math.abs(vpCx - refCx) < 4 && refRect.width <= vpRect.width + 2;
    });
    expect(centeredOk).toBe(true);
  });

  test('keeps focused Retry button and 100-char unbroken labels inside 320px stage without clipping', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/');
    const longToken = 'A'.repeat(100);
    await page.evaluate((tok) => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        fade: number;
      };
      el.images = [
        { src: 'https://127.0.0.1:1/broken-a.png', alt: tok, label: tok },
        { src: 'https://127.0.0.1:1/broken-b.png', alt: `${tok}-2`, label: `${tok}-2` },
      ];
      el.mode = 'fade';
      el.fade = 50;
    }, longToken);

    await page.waitForTimeout(300);
    const bounds = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const vpRect = sr.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!.getBoundingClientRect();
      const retryBtn = sr.querySelector<HTMLButtonElement>('.overlay-canvas button')!;
      retryBtn.focus();
      const btnRect = retryBtn.getBoundingClientRect();
      return {
        btnLeft: btnRect.left,
        btnRight: btnRect.right,
        vpLeft: vpRect.left,
        vpRight: vpRect.right,
      };
    });
    expect(bounds.btnLeft).toBeGreaterThanOrEqual(bounds.vpLeft - 1);
    expect(bounds.btnRight).toBeLessThanOrEqual(bounds.vpRight + 1);
  });

  test('computes warped Difference metrics, detects subtle #000000 vs #040404 differences at Gain 10, and keeps focused warp handle unclipped on zoom', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // 1. Subtle #000000 vs #040404 at Gain 10 must NOT claim 0% / pixel-identical
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        diffGain: number;
      };
      const black =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#000000"/></svg>');
      const nearBlack =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#040404"/></svg>');
      el.images = [
        { src: black, alt: 'Black', label: 'Black' },
        { src: nearBlack, alt: 'Near Black', label: 'Near Black' },
      ];
      el.mode = 'difference';
      el.diffGain = 10;
    });

    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('100% changed');

    // 2. Warped Difference mode computes numeric metrics & spatial breakdown instead of bailing out
    await compare.locator('[data-action="toggle-inspector"]').click();
    await compare.locator('[data-fit="warp"]').click();
    await compare.locator('[data-warp-step="x:10"]').click();
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('% changed');

    // 3. Focusing TL handle in Side-by-Side then setting el.zoom = 4 must keep activeElement visible (not clipped)
    await compare.locator('[data-mode="side-by-side"]').click();
    const tlHandle = compare.locator('.warp-handle[data-corner="tl"]');
    await tlHandle.focus();
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { zoom: number };
      el.zoom = 4;
    });
    const activeVisible = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const active = sr.activeElement as HTMLElement | null;
      if (!active) return false;
      const rect = active.getBoundingClientRect();
      if (active.classList.contains('warp-handle')) {
        const ovRect = sr.querySelector<HTMLElement>('[data-ref="warp-overlay"]')!.getBoundingClientRect();
        return (
          rect.right > ovRect.left &&
          rect.left < ovRect.right &&
          rect.bottom > ovRect.top &&
          rect.top < ovRect.bottom
        );
      }
      return rect.width > 0 && rect.height > 0;
    });
    expect(activeVisible).toBe(true);
  });

  test('preserves styles when adopted into a same-origin iframe and preserves Difference black matte & dual focus bands in forced colors', async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-mode="difference"]').click();

    const forcedStyleCheck = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const diffSurface = sr.querySelector<HTMLElement>('.overlay-canvas .diff-surface')!;
      const vp = sr.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
      const surfaceCs = getComputedStyle(diffSurface);
      return {
        surfaceAdjust: surfaceCs.forcedColorAdjust,
        surfaceBg: surfaceCs.backgroundColor,
        vpExists: Boolean(vp),
      };
    });
    expect(forcedStyleCheck.surfaceAdjust).toBe('none');
    expect(forcedStyleCheck.surfaceBg).toBe('rgb(0, 0, 0)');

    // Move component into a same-origin iframe -> adoptedStyleSheets & layout positioning remain intact
    const adoptedOk = await page.evaluate(() => {
      const iframe = document.createElement('iframe');
      document.body.append(iframe);
      const doc = iframe.contentDocument!;
      const el = document.querySelector('#demo-compare')!;
      doc.body.append(el);
      const sr = el.shadowRoot!;
      const layer = sr.querySelector<HTMLElement>('.stage-layer')!;
      return {
        sheets: sr.adoptedStyleSheets.length,
        position: doc.defaultView!.getComputedStyle(layer).position,
      };
    });
    expect(adoptedOk.sheets).toBeGreaterThanOrEqual(1);
    expect(adoptedOk.position).toBe('absolute');
  });

  test('detects single-pixel Difference (<0.01%), wraps long diffDescription at 320px, renders dual-band Forced Colors crosshair, unlocks mobile scroll when zoomed, and recognizes cross-realm iframe <img> children', async ({
    page,
  }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // 1. Single white pixel in 512x512 black image must report <0.01% changed (NOT 0%)
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        diffDescription: string;
      };
      const black =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#000000"/></svg>');
      const onePx =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#000000"/><rect x="250" y="250" width="1" height="1" fill="#ffffff"/></svg>');
      el.images = [
        { src: black, alt: 'Black', label: 'Black' },
        { src: onePx, alt: 'One Pixel', label: 'One Pixel' },
      ];
      el.diffDescription = `Changed file: ${'X'.repeat(140)}`;
      el.mode = 'difference';
    });

    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('<0.01% changed');

    // 2. Open Diff Breakdown at 320px -> 140-char unbroken diffDescription must wrap with zero horizontal clip
    await page.setViewportSize({ width: 320, height: 700 });
    await compare.locator('[data-ref="diff-summary-details"] summary').click();
    const diffWrapsCleanly = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare') as HTMLElement;
      const hostRect = host.getBoundingClientRect();
      const p = host.shadowRoot!.querySelector<HTMLElement>('[data-ref="diff-spatial-text"]')!;
      const pRect = p.getBoundingClientRect();
      return p.scrollWidth <= p.clientWidth + 2 && pRect.right <= hostRect.right + 2;
    });
    expect(diffWrapsCleanly).toBe(true);

    // 3. Zoomed stage shows sticky Fit (Unlock Scroll) button that restores Fit
    await compare.locator('[data-action="zoom-in"]').click();
    const unlockBtn = compare.locator('[data-ref="stage-scroll-unlock-btn"]');
    await expect(unlockBtn).toBeVisible();
    await unlockBtn.click();
    await expect(unlockBtn).toBeHidden();

    // 4. Forced Colors crosshair retains TWO contrasting bands
    await page.emulateMedia({ forcedColors: 'active' });
    await compare.locator('[data-mode="side-by-side"]').click();
    const crosshairCheck = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const cx = sr.querySelector<HTMLElement>('.crosshair-x')!;
      const cs = getComputedStyle(cx);
      return {
        adjust: cs.forcedColorAdjust,
        topW: cs.borderTopWidth,
        bottomW: cs.borderBottomWidth,
      };
    });
    expect(crosshairCheck.adjust).toBe('none');
    expect(crosshairCheck.topW).toBe('2px');
    expect(crosshairCheck.bottomW).toBe('2px');

    // 5. Cross-realm direct <img> children in an iframe after adoption are recognized
    const iframeImgCount = await page.evaluate(() => {
      const iframe = document.createElement('iframe');
      document.body.append(iframe);
      const doc = iframe.contentDocument!;
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string }> | null;
      };
      doc.body.append(el);
      const svg =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="green"/></svg>');
      const img1 = doc.createElement('img');
      img1.src = svg;
      img1.alt = 'Frame 1';
      const img2 = doc.createElement('img');
      img2.src = svg;
      img2.alt = 'Frame 2';
      el.append(img1, img2);
      el.images = null;
      return ((el as unknown as { images: unknown[] }).images ?? []).length;
    });
    expect(iframeImgCount).toBe(2);
  });

  test('upgrades and renders cleanly under strict Trusted Types CSP', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      if (route.request().resourceType() === 'document') {
        headers['content-security-policy'] = "require-trusted-types-for 'script'; trusted-types 'none'";
      }
      await route.fulfill({ response, headers });
    });

    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);
    expect(errors).toEqual([]);
  });

  test('reports nonzero changed area on minified striped Warp Difference, reflows Side-by-Side headers at 320px/200%, avoids Set Base overlap, reclamps pan on Toggle switch, and auto-pans 400% keyboard crosshair', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // 1. P1-5: Zoomed 100% Side-by-Side "Fit (Unlock Scroll)" must NOT overlap right pane's "Set Base" button
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { zoom: number };
      el.zoom = 1;
    });
    const setBaseHit = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const btn = sr.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="1"] .sbs-pane-meta button')!;
      const rect = btn.getBoundingClientRect();
      const hit = sr.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return { hitIsSetBase: hit === btn || btn.contains(hit), text: btn.textContent?.trim() };
    });
    expect(setBaseHit.hitIsSetBase).toBe(true);

    // 2. P1-6: At 400% zoom, moving keyboard Crosshair Cursor with ArrowRight auto-pans viewport so crosshair stays visible
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { zoom: number };
      el.zoom = 4;
    });
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await page.keyboard.press('c');
    for (let i = 0; i < 35; i++) {
      await page.keyboard.press('ArrowRight');
    }
    const crosshairVisible = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const cy = sr.querySelector<HTMLElement>('.sbs-pane[data-pane-index="0"] .crosshair-y')!;
      const vp = sr.querySelector<HTMLElement>('.sbs-pane[data-pane-index="0"] .sbs-pane-viewport')!;
      const left = parseFloat(cy.style.left);
      return !cy.hidden && left >= 0 && left <= vp.clientWidth;
    });
    expect(crosshairVisible).toBe(true);

    // 3. P0-3: Warped Difference on 64x64 black vs 128x64 alternating 1px white/black stripes reports the true 50% changed area (never 0%)
    await page.evaluate(() => {
      const makePng = (w: number, h: number, stripe: boolean) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        if (stripe) {
          ctx.fillStyle = '#ffffff';
          for (let x = 0; x < w; x += 2) {
            ctx.fillRect(x, 0, 1, h);
          }
        }
        return c.toDataURL('image/png');
      };
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        fit: string;
        zoom: number;
      };
      el.images = [
        { src: makePng(64, 64, false), alt: 'Black 64x64', label: 'Black' },
        { src: makePng(128, 64, true), alt: 'Stripes 128x64', label: 'Stripes' },
      ];
      el.mode = 'difference';
      el.fit = 'warp';
      el.zoom = 1;
    });
    // Round 9: metrics compare at source density (128 columns), so alternating 1px stripes vs black
    // report the true changed area (half the columns) instead of a 0% or averaged-gray artifact
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('50% changed');

    // 4. P1-2: Switching from panned wide image (4096x256) to 256x256 in Toggle Actual top-left keeps small image visible
    await page.evaluate(() => {
      const mk = (w: number, h: number, color: string) =>
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/></svg>`);
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        fit: string;
        anchor: string;
        zoom: number;
        activeIndex: number;
      };
      el.images = [
        { src: mk(256, 256, '#22c55e'), alt: 'Small', label: 'Small' },
        { src: mk(4096, 256, '#3b82f6'), alt: 'Wide', label: 'Wide' },
      ];
      el.mode = 'toggle';
      el.fit = 'none';
      el.anchor = 'top-left';
      el.zoom = 1;
      el.activeIndex = 1;
    });
    await viewport.focus();
    // Pan far right across the 4096px image
    for (let i = 0; i < 35; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    await page.keyboard.press('Enter');
    const smallImgVisible = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const vpRect = sr.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!.getBoundingClientRect();
      const imgRect = sr.querySelector<HTMLElement>('.overlay-canvas .stage-layer:not([hidden]) img')!.getBoundingClientRect();
      return imgRect.right > vpRect.left + 10 && imgRect.left < vpRect.right - 10;
    });
    expect(smallImgVisible).toBe(true);

    // 5. P0-4: Side-by-Side pane headers at 320px viewport + 32px root font size (200%) keep pane names visible & Set Base unclipped
    await page.goto('/');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    const sbsReflow = await page.evaluate(() => {
      const host = document.querySelector('#demo-compare') as HTMLElement;
      const rootRect = host.shadowRoot!.querySelector<HTMLElement>('.root')!.getBoundingClientRect();
      const names = [...host.shadowRoot!.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden]) .sbs-pane-name')];
      const buttons = [...host.shadowRoot!.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden]) .sbs-pane-meta button')];
      return {
        allNamesVisible: names.every((n) => n.getBoundingClientRect().width > 20 && n.getBoundingClientRect().right <= rootRect.right + 2),
        allButtonsInside: buttons.every((b) => b.getBoundingClientRect().right <= rootRect.right + 2),
      };
    });
    expect(sbsReflow.allNamesVisible).toBe(true);
    expect(sbsReflow.allButtonsInside).toBe(true);

    // 6. P0-9: Six-image demo preset includes target coordinates & progress fill % in alt text
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
    await page.getByRole('button', { name: '6 Images', exact: true }).click();
    const sixAlts = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ alt: string }>;
      };
      return el.images.map((i) => i.alt);
    });
    expect(sixAlts).toHaveLength(6);
    expect(sixAlts.every((a) => /target marker/i.test(a) && /progress bar/i.test(a))).toBe(true);
  });

  test('computes full-res 1024x1024 striped Difference = 100%, keeps CORS notice locked across Gain changes, reflows Help dialog at 320px/200%, aligns Side-by-Side Fit scales, pauses animated GIFs, and supports nonce style CSP', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const compare = page.locator('#demo-compare');

    // 1. P0-2: 1024x1024 shifted 1px alternating black/white stripes must report 100% changed (never 0%)
    await page.evaluate(() => {
      const makeStripes = (shift: number) => {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 1024;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 1024, 1024);
        ctx.fillStyle = '#ffffff';
        for (let x = shift; x < 1024; x += 2) {
          ctx.fillRect(x, 0, 1, 1024);
        }
        return c.toDataURL('image/png');
      };
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        zoom: number;
      };
      el.images = [
        { src: makeStripes(0), alt: 'Stripes Even', label: 'Even' },
        { src: makeStripes(1), alt: 'Stripes Odd', label: 'Odd' },
      ];
      el.mode = 'difference';
      el.zoom = 1;
    });
    await expect(compare.locator('[data-ref="diff-metrics"]')).toContainText('100% changed');

    // 2. P0-3: Cross-origin image without CORS keeps notice locked visible when Gain changes (never flashes map)
    await page.route('https://cross-origin-test.invalid/**', async (route) => {
      // 1x1 valid PNG served without Access-Control-Allow-Origin
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      );
      await route.fulfill({ status: 200, contentType: 'image/png', body: png });
    });
    await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        diffDescription: string;
      };
      el.diffDescription = '';
      el.images = [
        { src: 'https://cross-origin-test.invalid/img.png', alt: 'Cross A', label: 'Cross A' },
        { src: 'https://cross-origin-test.invalid/img.png?b=1', alt: 'Cross B', label: 'Cross B' },
      ];
      el.mode = 'difference';
    });
    await expect(compare.locator('.overlay-canvas .error-card:not([hidden])')).toBeVisible();
    const mapStayedHiddenOnGain = await page.evaluate(() => {
      const el = document.querySelector('#demo-compare') as HTMLElement & { diffGain: number };
      const sr = el.shadowRoot!;
      const camera = sr.querySelector<HTMLElement>('.overlay-canvas .camera-world')!;
      el.diffGain = 10;
      const hiddenImmediately = camera.hidden || camera.style.visibility === 'hidden';
      const noticeVisibleImmediately = !sr.querySelector<HTMLElement>('.overlay-canvas .error-card')!.hidden;
      return { hiddenImmediately, noticeVisibleImmediately };
    });
    expect(mapStayedHiddenOnGain.hiddenImmediately).toBe(true);
    expect(mapStayedHiddenOnGain.noticeVisibleImmediately).toBe(true);

    // 3. P1-2: Side-by-Side Fit uses identical scale across panes even when one pane has a long wrapping label
    await page.evaluate(() => {
      const sq =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#2563eb"/></svg>');
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
        mode: string;
        zoom: number;
      };
      el.images = [
        { src: sq, alt: 'Short', label: 'Short' },
        { src: sq, alt: 'Long', label: 'Very long wrapping label that forces multiple header lines across narrow columns to change pane viewport height' },
      ];
      el.mode = 'side-by-side';
      el.zoom = 0;
    });
    const sbsScales = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const cams = [...sr.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden]) .camera-world')];
      return cams.map((c) => c.style.transform.match(/scale\(([^)]+)\)/)?.[1] ?? '');
    });
    expect(sbsScales).toHaveLength(2);
    expect(sbsScales[0]).toBeTruthy();
    expect(sbsScales[0]).toBe(sbsScales[1]);

    // 4. P0-9: Animated 2-frame GIF defaults to paused <canvas class="still-canvas"> with Play/Pause Animation control
    await page.evaluate(() => {
      const gifBytes = new Uint8Array([
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0,
        0xff, 0, 0, 0, 0, 0xff,
        0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0, 0, 0,
        0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0,
        0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
        0x21, 0xf9, 0x04, 0x04, 0x14, 0, 0, 0,
        0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,
        0x3b,
      ]);
      let bin = '';
      for (const b of gifBytes) bin += String.fromCharCode(b);
      const url = `data:image/gif;base64,${btoa(bin)}`;
      const el = document.querySelector('#demo-compare') as HTMLElement & {
        images: Array<{ src: string; alt: string; label: string }>;
      };
      el.images = [
        { src: url, alt: 'Loop 1', label: 'Loop 1' },
        { src: url, alt: 'Loop 2', label: 'Loop 2' },
      ];
    });
    const animBtn = compare.locator('[data-ref="animation-toggle-btn"]');
    await expect(animBtn).toBeVisible();
    await expect(animBtn).toHaveText('Play Animation');
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeVisible();
    await animBtn.click();
    await expect(animBtn).toHaveText('Pause Animation');
    await expect(compare.locator('.sbs-pane[data-pane-index="0"] canvas.still-canvas')).toBeHidden();

    // 5. P0-6: Help dialog at 320px + 200% font size has ZERO horizontal overflow & Close stays inside
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    await compare.locator('[data-action="open-help"]').click();
    const dialogCheck = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const dlg = sr.querySelector<HTMLDialogElement>('[data-ref="shortcuts-dialog"]')!;
      const closeBtn = dlg.querySelector<HTMLButtonElement>('[data-action="close-help"]')!;
      const dlgRect = dlg.getBoundingClientRect();
      const closeRect = closeBtn.getBoundingClientRect();
      return {
        open: dlg.open,
        noOverflow: dlg.scrollWidth <= dlg.clientWidth + 2,
        closeInside: closeRect.right <= dlgRect.right + 2 && closeRect.left >= dlgRect.left - 2,
      };
    });
    expect(dialogCheck.open).toBe(true);
    expect(dialogCheck.noOverflow).toBe(true);
    expect(dialogCheck.closeInside).toBe(true);
    await compare.locator('[data-action="close-help"]').click();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });

    // 6. P1-6: Strict style-src nonce CSP works when constructable stylesheets are disabled
    await page.addInitScript(() => {
      Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
        configurable: true,
        get() {
          throw new Error('adoptedStyleSheets disabled');
        },
        set() {
          throw new Error('adoptedStyleSheets disabled');
        },
      });
    });
    await page.route('**/*', async (route) => {
      if (route.request().url().includes('cross-origin-test.invalid')) {
        await route.abort();
        return;
      }
      const response = await route.fetch();
      const headers = { ...response.headers() };
      if (route.request().resourceType() === 'document') {
        headers['content-security-policy'] = "style-src 'self' 'nonce-y11n-csp-test'";
        const body = (await response.text()).replace(
          'id="demo-compare"',
          'id="demo-compare" nonce="y11n-csp-test"',
        );
        await route.fulfill({ response, headers, body });
        return;
      }
      await route.fulfill({ response, headers });
    });
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.goto('/');
    const styledUnderNonceCsp = await page.evaluate(() => {
      const sr = document.querySelector('#demo-compare')!.shadowRoot!;
      const toolbar = sr.querySelector<HTMLElement>('.toolbar')!;
      return getComputedStyle(toolbar).display === 'flex';
    });
    expect(styledUnderNonceCsp).toBe(true);
  });
});
