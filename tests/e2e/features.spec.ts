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

test.describe('feature opt-out attributes', () => {
  test('barebones shows only the images and passes axe in every mode', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);

    await page.locator('input[data-feature-attr="barebones"]').check();
    await expect(compare).toHaveAttribute('barebones', '');
    for (const sel of ['.toolbar', '[data-ref="mode-bar"]', '.status-bar', '.sbs-pane-header']) {
      await expect(compare.locator(sel).first()).toBeHidden();
    }
    await expect(compare.locator('.sbs-pane:not([hidden])')).toHaveCount(2);

    // The stage's top edge is the component's top edge: no blank toolbar row remains
    const hostBox = (await compare.boundingBox())!;
    const stageBox = (await compare.locator('[data-ref="stage-viewport"]').boundingBox())!;
    expect(Math.abs(stageBox.y - hostBox.y)).toBeLessThan(4);

    await compare.screenshot({ path: 'test-results/barebones-side-by-side.png' });

    for (const mode of ['side-by-side', 'toggle', 'fade', 'wipe', 'onion-skin', 'difference'] as const) {
      await compare.evaluate((el, m) => el.setAttribute('mode', m), mode);
      await assertNoA11yViolations(page, `barebones ${mode}`);
    }
  });

  test('partial opt-outs keep the remaining controls usable and accessible', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    for (const attr of ['no-status-bar', 'no-inspector', 'no-help', 'no-zoom']) {
      await page.locator(`input[data-feature-attr="${attr}"]`).check();
    }
    await expect(compare.locator('[data-action="zoom-in"]')).toBeHidden();
    await expect(compare.locator('[data-action="open-help"]')).toBeHidden();
    await expect(compare.locator('.mode-group')).toBeVisible();

    await compare.locator('[data-mode="fade"]').click();
    await expect(compare.locator('[data-ref="fade-slider"]')).toBeVisible();
    await compare.screenshot({ path: 'test-results/partial-opt-out-fade.png' });
    await assertNoA11yViolations(page, 'partial opt-outs (fade)');

    // Ctrl+wheel neither zooms nor is swallowed
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -400);
    await page.keyboard.up('Control');
    expect(await compare.evaluate((el) => (el as unknown as { zoom: number }).zoom)).toBe(0);
  });

  test('modes limits the mode switcher and passes axe', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    for (const mode of ['side-by-side', 'toggle', 'wipe', 'onion-skin']) {
      await page.locator(`input[data-allowed-mode="${mode}"]`).uncheck();
    }
    await expect(compare).toHaveAttribute('modes', 'fade difference');
    await expect(compare).toHaveAttribute('mode', 'fade');
    await expect(compare.locator('.mode-btn:visible')).toHaveCount(2);
    await compare.locator('[data-mode="difference"]').click();
    await expect(compare).toHaveAttribute('mode', 'difference');
    await compare.screenshot({ path: 'test-results/modes-fade-difference.png' });
    await assertNoA11yViolations(page, 'modes="fade difference"');

    await page.locator('input[data-allowed-mode="fade"]').uncheck();
    await expect(compare.locator('.mode-group')).toBeHidden();
    await assertNoA11yViolations(page, 'modes="difference"');
  });

  test('no-controls keeps the authored Difference description in the status region', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('input[data-feature-attr="no-controls"]').check();
    await compare.evaluate((el) => el.setAttribute('mode', 'difference'));
    const live = compare.locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('Revision B shifts the target circle');
    // A later description change is re-announced
    await compare.evaluate((el) => {
      (el as unknown as { diffDescription: string }).diffDescription = 'The circle moved.';
    });
    await expect(live).toContainText('The circle moved.');
  });

  test('turning the toolbar off pauses playing animations', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    const svg = (fill: string) =>
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${fill}"><animate attributeName="opacity" values="1;0.2;1" dur="1s" repeatCount="indefinite"/></rect></svg>`,
      )}`;
    await compare.evaluate(
      (el, srcs) => {
        (el as unknown as { images: unknown[] }).images = srcs.map((src, i) => ({ src, alt: `Anim ${i}`, label: `Anim ${i}` }));
      },
      [svg('red'), svg('blue')],
    );
    const animBtn = compare.locator('[data-ref="animation-toggle-btn"]');
    await expect(animBtn).toHaveText('Play Animation');
    await animBtn.click();
    await expect(animBtn).toHaveText('Pause Animation');

    await page.locator('input[data-feature-attr="no-toolbar"]').check();
    await page.locator('input[data-feature-attr="no-toolbar"]').uncheck();
    await expect(animBtn).toHaveText('Play Animation');
  });

  for (const noPan of [true, false]) {
    test(`a two-finger drag ${noPan ? 'does not pan with no-pan' : 'pans by default'}`, async ({ page }) => {
      await page.goto('/');
      const compare = page.locator('#demo-compare');
      await compare.evaluate((el, noPan) => {
        el.toggleAttribute('no-pan', noPan);
        el.setAttribute('mode', 'fade');
        el.setAttribute('zoom', '2');
      }, noPan);
      await page.waitForTimeout(200);
      const vp = compare.locator('[data-ref="stage-viewport"]');
      const box = (await vp.boundingBox())!;
      const panX = await vp.evaluate((viewport, box) => {
        const host = (viewport.getRootNode() as ShadowRoot).host;
        let last: number | null = null;
        host.addEventListener('y11n-view-change', (e) => {
          last = (e as CustomEvent<{ panX: number }>).detail.panX;
        });
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const fire = (type: string, id: number, x: number) =>
          viewport.dispatchEvent(
            new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true, isPrimary: id === 1 }),
          );
        fire('pointerdown', 1, cx - 50);
        fire('pointerdown', 2, cx + 50);
        for (let dx = 10; dx <= 80; dx += 10) {
          fire('pointermove', 1, cx - 50 + dx);
          fire('pointermove', 2, cx + 50 + dx);
        }
        fire('pointerup', 1, cx + 30);
        fire('pointerup', 2, cx + 130);
        return last;
      }, box);
      if (noPan) expect(panX === null || Math.abs(panX) < 0.5).toBe(true);
      else expect(Math.abs(panX ?? 0)).toBeGreaterThan(10);
    });
  }

  test('focus stays in Help when the author locks the focused shortcuts checkbox', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="open-help"]').click();
    await compare.locator('[data-ref="shortcuts-enabled-checkbox"]').focus();
    await compare.evaluate((el) => el.setAttribute('no-shortcuts', ''));
    await expect(compare.locator('[data-action="close-help"]')).toBeFocused();
  });

  test('focus is kept when Help closes because the author turned it off', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="open-help"]').click();
    await compare.evaluate((el) => {
      el.setAttribute('no-toolbar', '');
      el.setAttribute('no-help', '');
    });
    await expect(compare.locator('[data-ref="shortcuts-dialog"]')).toBeHidden();
    const focusedInside = await compare.evaluate((el) => el.shadowRoot!.activeElement !== null);
    expect(focusedInside).toBe(true);
  });

  test('turning controls back on stops announcing the authored Difference description twice', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    const live = compare.locator('[data-ref="diff-status-live"]');
    await compare.evaluate((el) => {
      el.setAttribute('no-controls', '');
      el.setAttribute('mode', 'difference');
      (el as unknown as { diffDescription: string }).diffDescription = 'Old description';
    });
    await expect(live).toContainText('Old description');
    await compare.evaluate((el) => {
      el.removeAttribute('no-controls');
      (el as unknown as { diffDescription: string }).diffDescription = 'New description';
    });
    await expect(live).not.toContainText('Old description');
    await expect(compare.locator('[data-ref="diff-spatial-text"]')).toContainText('New description');
  });

  test('focus moves to a control the new mode shows when the stage stops being focusable', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      for (const a of ['no-toolbar', 'no-controls', 'no-pan', 'no-shortcuts']) el.setAttribute(a, '');
      el.setAttribute('mode', 'toggle');
    });
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await expect(viewport).toBeFocused();
    await compare.evaluate((el) => {
      (el as unknown as { modes: string }).modes = 'side-by-side';
    });
    const part = await compare.evaluate((el) => el.shadowRoot!.activeElement?.getAttribute('part') ?? null);
    expect(part).toContain('set-base-button');
  });

  test('focus survives a mode change by property that removes the stage tab stop', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      for (const a of ['no-toolbar', 'no-controls', 'no-pan', 'no-shortcuts']) el.setAttribute(a, '');
      el.setAttribute('mode', 'toggle');
    });
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await compare.evaluate((el) => {
      (el as unknown as { mode: string }).mode = 'side-by-side';
    });
    const part = await compare.evaluate((el) => el.shadowRoot!.activeElement?.getAttribute('part') ?? null);
    expect(part).toContain('set-base-button');
  });

  test('no-controls keeps the authored Difference description when an image fails to load', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="broken"]').click();
    await compare.evaluate((el) => {
      el.setAttribute('no-controls', '');
      el.setAttribute('compare-index', '1');
      el.setAttribute('mode', 'difference');
    });
    const live = compare.locator('[data-ref="diff-status-live"]');
    await expect(live).toContainText('failed to load');
    await expect(live).toContainText('Dataset containing one intentionally broken image URL');
  });

  test('a second finger during a no-zoom drag ends the drag cleanly', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('no-zoom', '');
      el.setAttribute('mode', 'fade');
      el.setAttribute('zoom', '2');
    });
    const vp = compare.locator('[data-ref="stage-viewport"]');
    const box = (await vp.boundingBox())!;
    const state = await vp.evaluate((viewport, box) => {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const fire = (type: string, id: number, x: number) =>
        viewport.dispatchEvent(
          new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true }),
        );
      fire('pointerdown', 1, cx);
      for (let dx = 5; dx <= 40; dx += 5) fire('pointermove', 1, cx + dx);
      const midDrag = viewport.classList.contains('is-dragging');
      fire('pointerdown', 2, cx + 100);
      fire('pointerup', 1, cx + 40);
      fire('pointerup', 2, cx + 100);
      return { midDrag, after: viewport.classList.contains('is-dragging'), touchAction: getComputedStyle(viewport).touchAction };
    }, box);
    expect(state.midDrag).toBe(true);
    expect(state.after).toBe(false);
    expect(state.touchAction).toBe('pan-y pinch-zoom');
  });

  test('Crosshair Cursor arrow keys never pan with no-pan', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('no-pan', '');
      el.setAttribute('zoom', '4');
      const w = window as unknown as { pans: number[] };
      w.pans = [];
      el.addEventListener('y11n-view-change', (e) => w.pans.push((e as CustomEvent<{ panX: number }>).detail.panX));
    });
    await compare.locator('[data-ref="keyboard-crosshair-btn"]').click();
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => (window as unknown as { pans: number[] }).pans)).toEqual([]);
  });

  test('the stage keeps focus when it is the last thing left to focus', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('barebones', '');
      el.setAttribute('mode', 'toggle');
    });
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await compare.evaluate((el) => {
      (el as unknown as { mode: string }).mode = 'fade';
    });
    await expect(viewport).toBeFocused();
    await expect(viewport).toHaveAttribute('tabindex', '-1');
  });

  test('focusing an off-screen warp handle never pans with no-pan', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('fit', 'warp');
      el.setAttribute('mode', 'fade');
      el.setAttribute('no-pan', '');
      el.setAttribute('zoom', '4');
      const w = window as unknown as { pans: number[] };
      w.pans = [];
      el.addEventListener('y11n-view-change', (e) => w.pans.push((e as CustomEvent<{ panX: number }>).detail.panX));
    });
    await compare.locator('.warp-handle[data-corner="tl"]').focus();
    expect(await page.evaluate(() => (window as unknown as { pans: number[] }).pans)).toEqual([]);
    await expect(compare.locator('[data-ref="warp-x-input"]')).toBeFocused();
  });

  test('the no-pan warp fallback edits the corner that was focused', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      const attrs: Array<[string, string]> = [['fit', 'warp'], ['mode', 'fade'], ['no-pan', ''], ['zoom', '4']];
      for (const [k, v] of attrs) el.setAttribute(k, v);
    });
    await compare.locator('.warp-handle[data-corner="tr"]').focus();
    await expect(compare.locator('[data-ref="warp-x-input"]')).toBeFocused();
    await expect(compare.locator('[data-select-corner="tr"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('off-screen warp handles leave the Tab order when nothing can reveal them', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      const attrs: Array<[string, string]> = [['fit', 'warp'], ['mode', 'fade'], ['no-pan', ''], ['no-toolbar', ''], ['zoom', '4']];
      for (const [k, v] of attrs) el.setAttribute(k, v);
    });
    const tabIndexes = await compare.evaluate((el) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.warp-handle')].map((h) => h.tabIndex),
    );
    expect(tabIndexes).toEqual([-1, -1, -1, -1]);
  });

  test('turning on barebones from a focused control leaves focus on the stage', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      for (const a of ['no-pan', 'no-shortcuts']) el.setAttribute(a, '');
      el.setAttribute('mode', 'fade');
    });
    await compare.locator('[data-ref="fade-slider"]').focus();
    await compare.evaluate((el) => el.setAttribute('barebones', ''));
    await page.waitForTimeout(100);
    await expect(compare.locator('[data-ref="stage-viewport"]')).toBeFocused();
  });

  test('Tab moves forward through partially visible warp handles with no-pan', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      const attrs: Array<[string, string]> = [
        ['no-pan', ''], ['no-toolbar', ''], ['fit', 'warp'], ['mode', 'fade'], ['zoom', '0.7885'],
      ];
      for (const [k, v] of attrs) el.setAttribute(k, v);
    });
    await compare.locator('[data-ref="stage-viewport"]').focus();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      seen.push(
        await compare.evaluate((el) => {
          const a = el.shadowRoot!.activeElement as HTMLElement | null;
          return a ? (a.dataset['corner'] ?? a.dataset['ref'] ?? a.dataset['action'] ?? a.tagName) : 'outside';
        }),
      );
    }
    // Never bounced back to the stage
    expect(seen).not.toContain('stage-viewport');
  });

  test('the no-pan crosshair stays drawn inside the pane at the edge', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      for (const [k, v] of [['no-pan', ''], ['no-labels', ''], ['zoom', '1']] as Array<[string, string]>) el.setAttribute(k, v);
    });
    await compare.locator('[data-ref="keyboard-crosshair-btn"]').click();
    for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowDown');
    const pos = await compare.evaluate((el) => {
      const pane = el.shadowRoot!.querySelector<HTMLElement>('.sbs-pane-viewport')!;
      const x = pane.querySelector<HTMLElement>('.crosshair-y')!;
      const y = pane.querySelector<HTMLElement>('.crosshair-x')!;
      return { left: parseFloat(x.style.left), top: parseFloat(y.style.top), w: pane.clientWidth, h: pane.clientHeight };
    });
    expect(pos.left).toBeLessThan(pos.w - 1);
    expect(pos.top).toBeLessThan(pos.h - 1);
  });

  test('a focused barebones stage keeps focus while the app swaps datasets', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('barebones', '');
      el.setAttribute('mode', 'toggle');
    });
    const viewport = compare.locator('[data-ref="stage-viewport"]');
    await viewport.focus();
    await compare.evaluate((el) => {
      const c = el as unknown as { images: unknown[] };
      const prev = c.images;
      c.images = [];
      c.images = prev;
    });
    await expect(viewport).toBeFocused();
    await expect(viewport).toHaveAttribute('tabindex', '0');
  });

  test('a barebones Fade stage does not capture the pointer', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('barebones', '');
      el.setAttribute('mode', 'fade');
      const w = window as unknown as { captured: boolean };
      w.captured = false;
      el.shadowRoot!.querySelector('[data-ref="stage-viewport"]')!.addEventListener('gotpointercapture', () => {
        w.captured = true;
      });
    });
    const box = (await compare.locator('[data-ref="stage-viewport"]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 50, box.y + box.height / 2);
    await page.mouse.up();
    expect(await page.evaluate(() => (window as unknown as { captured: boolean }).captured)).toBe(false);
  });

  test('removing the last control from an empty comparison keeps focus on the stage', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await page.locator('[data-preset="empty"]').click();
    await compare.locator('[data-action="open-help"]').focus();
    await compare.evaluate((el) => el.setAttribute('barebones', ''));
    await expect(compare.locator('[data-ref="stage-viewport"]')).toBeFocused();
  });

  test('no-inspector mid warp drag releases the handle without selecting it', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      el.setAttribute('fit', 'warp');
      el.setAttribute('mode', 'fade');
    });
    const handle = compare.locator('.warp-handle[data-corner="tr"]');
    await handle.evaluate((h) => {
      h.addEventListener('gotpointercapture', (e) => {
        (window as unknown as { warpPointerId: number }).warpPointerId = (e as PointerEvent).pointerId;
      });
    });
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 10, box.y + 10);
    const pointerId = await page.evaluate(() => (window as unknown as { warpPointerId?: number }).warpPointerId);
    expect(pointerId).toBeDefined();
    expect(await handle.evaluate((h, id) => h.hasPointerCapture(id!), pointerId)).toBe(true);
    await compare.evaluate((el) => el.setAttribute('no-inspector', ''));
    // Released as soon as the opt-out lands, while the button is still held
    expect(await handle.evaluate((h, id) => h.hasPointerCapture(id!), pointerId)).toBe(false);
    await page.mouse.move(box.x - 30, box.y + 30);
    await page.mouse.up();
    await compare.evaluate((el) => el.removeAttribute('no-inspector'));
    await expect(handle).toHaveAttribute('aria-pressed', 'false');
  });

  test('an obscured warp handle without an inspector moves focus off the handles', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 500 });
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      const box = document.createElement('div');
      box.style.cssText = 'height:70px;overflow-y:auto';
      el.before(box);
      box.append(el);
      el.setAttribute('no-toolbar', '');
      el.setAttribute('no-pan', '');
      el.setAttribute('mode', 'fade');
      el.setAttribute('fit', 'warp');
      el.setAttribute('zoom', '0.805');
    });
    const handle = compare.locator('.warp-handle[data-corner="bl"]');
    await handle.focus();
    await expect(handle).not.toBeFocused();
    const focusedInHandles = await compare.evaluate(
      (el) => el.shadowRoot!.activeElement?.closest('[data-ref="warp-overlay"]') != null,
    );
    expect(focusedInHandles).toBe(false);
    await compare.evaluate((el) => el.removeAttribute('no-toolbar'));
    await expect(compare.locator('#y11n-inspector')).toBeHidden();
  });

  test('turning the inspector off discards an unsubmitted offset', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.locator('[data-action="toggle-inspector"]').click();
    const input = compare.locator('[data-ref="offset-x-input"]');
    const before = await input.inputValue();
    await compare.evaluate((el) => {
      (window as unknown as { transforms: number }).transforms = 0;
      el.addEventListener('y11n-transform-change', () => {
        (window as unknown as { transforms: number }).transforms++;
      });
    });
    await input.fill('50');
    await compare.evaluate((el) => el.setAttribute('no-inspector', ''));
    expect(await page.evaluate(() => (window as unknown as { transforms: number }).transforms)).toBe(0);
    await compare.evaluate((el) => el.removeAttribute('no-inspector'));
    await compare.locator('[data-action="toggle-inspector"]').click();
    await expect(input).toHaveValue(before);
  });

  test('a press begun in Fade does not step Toggle after modes changes', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => el.setAttribute('mode', 'fade'));
    const stage = compare.locator('[data-ref="stage-viewport"]');
    await stage.scrollIntoViewIfNeeded();
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await compare.evaluate((el) => {
      (el as unknown as { modes: string }).modes = 'toggle';
    });
    const before = await compare.evaluate((el) => (el as unknown as { activeIndex: number }).activeIndex);
    await page.mouse.up();
    expect(await compare.evaluate((el) => (el as unknown as { activeIndex: number }).activeIndex)).toBe(before);
  });

  test('an INVALID_MODES listener can move focus outside the component', async ({ page }) => {
    await page.goto('/');
    const compare = page.locator('#demo-compare');
    await compare.evaluate((el) => {
      const field = document.createElement('input');
      field.id = 'modes-field';
      el.after(field);
      el.addEventListener('y11n-warning', () => field.focus());
    });
    await compare.locator('.mode-btn[data-mode="fade"]').focus();
    await compare.evaluate((el) => {
      (el as unknown as { modes: string }).modes = 'toggle typo';
    });
    await expect(page.locator('#modes-field')).toBeFocused();
  });
});
