import { expect, test, type Page } from '@playwright/test';

/** Forces the scripted fallback: showModal() throws */
async function openFallbackHelp(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    HTMLDialogElement.prototype.showModal = function () {
      throw new Error('forced fallback');
    };
  });
  const el = page.locator('#demo-compare');
  await el.locator('[data-action="open-help"]').click();
  const dialog = el.locator('[data-ref="shortcuts-dialog"]');
  await expect(dialog).toHaveAttribute('open', '');
  await expect(dialog).toHaveClass(/is-fallback-modal/);
  return { el, dialog };
}

test.describe('<y11n-image-compare> Help fallback modal', () => {
  test('a backdrop click closes Help and returns focus to the invoker', async ({ page }) => {
    const { el, dialog } = await openFallbackHelp(page);
    await page.mouse.click(5, 5);
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(el.locator('[data-action="open-help"]')).toBeFocused();
    const inert = await page.evaluate(() => document.querySelectorAll('[inert]').length);
    expect(inert).toBe(0);
  });

  test('Escape closes Help even when focus is outside the dialog', async ({ page }) => {
    const { el, dialog } = await openFallbackHelp(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(el.locator('[data-action="open-help"]')).toBeFocused();
  });

  test('focus that leaves the dialog returns to it', async ({ page }) => {
    const { el } = await openFallbackHelp(page);
    await page.evaluate(() => (document.querySelector('body') as HTMLElement).focus());
    await page.evaluate(() => {
      const b = document.createElement('button');
      b.textContent = 'outside';
      document.body.append(b);
      b.focus();
    });
    const inside = await el.evaluate((n) => {
      const a = n.shadowRoot!.activeElement;
      return a !== null && n.shadowRoot!.querySelector('[data-ref="shortcuts-dialog"]')!.contains(a);
    });
    expect(inside).toBe(true);
  });

  test('disposal closes Help and removes inert', async ({ page }) => {
    const { el, dialog } = await openFallbackHelp(page);
    await el.locator('[data-action="close-help"]').focus();
    await el.evaluate((n) => (n as unknown as { destroyControllers: () => void }).destroyControllers());
    await expect(dialog).not.toHaveAttribute('open', '');
    expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
    // Focus that was inside Help returns to its invoker, not <body>
    await expect(el.locator('[data-action="open-help"]')).toBeFocused();
  });
});
