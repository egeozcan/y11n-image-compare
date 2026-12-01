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
  test('passes axe-core WCAG 2.2 AA across all 5 modes, inspector, warp, and shortcuts dialog', async ({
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
          const refEl = el.parentElement as HTMLElement;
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
    await compare.locator('[data-anchor="top-left"]').click();
    const anchoredBox = await getLayer1Box();
    expect(anchoredBox.transform).toBe('translate3d(0px, 0px, 0px)');

    // Stretch fills 800x500 reference frame via non-uniform CSS scale() so even SVGs stretch edge-to-edge
    await compare.locator('[data-fit="stretch"]').click();
    const stretchBox = await getLayer1Box();
    expect(stretchBox.transform).toContain('scale(');
    const stretchRects = await compare
      .locator('.overlay-canvas .stage-layer[data-image-index="1"]')
      .evaluate((el) => {
        const layerRect = el.getBoundingClientRect();
        const refRect = el.parentElement!.getBoundingClientRect();
        return {
          dw: Math.abs(layerRect.width - refRect.width),
          dh: Math.abs(layerRect.height - refRect.height),
        };
      });
    expect(stretchRects.dw).toBeLessThan(2);
    expect(stretchRects.dh).toBeLessThan(2);

    // Cover fills 800x800 clipped to 800x500
    await compare.locator('[data-fit="cover"]').click();
    const coverBox = await getLayer1Box();
    expect(coverBox.w).toBe('800px');
    expect(coverBox.h).toBe('800px');

    // 4-Corner Warp applies matrix3d against the 800x500 reference frame and updates on corner nudge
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
});
