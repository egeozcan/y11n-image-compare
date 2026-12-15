/**
 * The scripted Help modal (no native `showModal`) with a detached toolbar (flexible-layout plan
 * §3.8): the existing walk to the document makes every panel inert, Tab cannot reach a panel while
 * Help is open, and closing returns focus to the panel's Help button.
 */
import { expect, test, type Page } from '@playwright/test';
import { addPanel, focused, openPanels, panelLocator as panel } from './panels-helpers';

async function openFallbackFromPanel(page: Page) {
  await openPanels(page);
  await page.evaluate(() => {
    HTMLDialogElement.prototype.showModal = function () {
      throw new Error('forced fallback');
    };
  });
  await addPanel(page, 'header', 'toolbar');
  await addPanel(page, 'sidebar', 'inspector');
  await addPanel(page, 'footer', 'status');
  const help = panel(page, 'toolbar').getByRole('button', { name: 'Keyboard shortcuts and help' });
  await help.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('#cmp').locator('[data-ref="shortcuts-dialog"]');
  await expect(dialog).toHaveAttribute('open', '');
  await expect(dialog).toHaveClass(/is-fallback-modal/);
  return dialog;
}

test.describe('Help fallback modal with detached regions', () => {
  test('every panel is inert while Help is open, and Tab never reaches one', async ({ page }) => {
    await openFallbackFromPanel(page);
    const inertPanels = await page.evaluate(() =>
      [...document.querySelectorAll('y11n-compare-panel')].map((p) => p.closest('[inert]') !== null),
    );
    expect(inertPanels).toEqual([true, true, true]);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const f = await focused(page);
      expect(f.host).toBe('y11n-image-compare');
    }
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab');
      expect((await focused(page)).host).toBe('y11n-image-compare');
    }
  });

  test('Escape closes Help, removes every inert and returns focus to the panel\'s Help button', async ({ page }) => {
    const dialog = await openFallbackFromPanel(page);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
    expect(await focused(page)).toMatchObject({ label: 'Keyboard shortcuts and help', host: 'toolbar', visible: true });
  });

  test('the toolbar panel removed while Help is open: closing lands on a visible control of the comparison', async ({ page }) => {
    const dialog = await openFallbackFromPanel(page);
    await page.evaluate(() => document.querySelector('[data-test="toolbar"]')!.remove());
    await expect(page.locator('#cmp')).toHaveJSProperty('detachedRegions', ['inspector', 'status-bar']);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    const f = await focused(page);
    expect(f.visible).toBe(true);
    expect(f.host).toBe('y11n-image-compare');
  });
});
