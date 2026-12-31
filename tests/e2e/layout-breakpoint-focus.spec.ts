/**
 * Edge case 31 across engines (the cross-engine projects run this file): a keyboard-focused control
 * keeps focus when its region moves at the 720px breakpoint of `layout.html`, with `moveBefore`
 * and without it (the insertBefore + re-focus path; WebKit never has it). Plus the README's
 * "Responsive apps" pattern on a plain page: container visibility switched from the same
 * `matchMedia` handler as the `inactive` swap (show incoming, swap, hide outgoing).
 */
import { expect, test, type Page } from '@playwright/test';
import { focusStop, openDemo, resizeTo, tabUntil } from './layout-demo-helpers';
import { openPanels } from './panels-helpers';

async function deleteMoveBefore(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
      delete (proto as unknown as { moveBefore?: unknown }).moveBefore;
    }
  });
}

const hasMoveBefore = (page: Page) =>
  page.evaluate(() => typeof (Element.prototype as unknown as { moveBefore?: unknown }).moveBefore === 'function');

const deepFocusVisible = (page: Page) =>
  page.evaluate(() => {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el?.matches(':focus-visible') ?? false;
  });

for (const moveBefore of [true, false]) {
  test.describe(`edge case 31 on layout.html (${moveBefore ? 'native moves' : 'no moveBefore'})`, () => {
    test('a keyboard-focused control keeps focus when its region moves in both directions', async ({ page }) => {
      if (!moveBefore) await deleteMoveBefore(page);
      await openDemo(page, { width: 800, height: 700 });
      if (!moveBefore) expect(await hasMoveBefore(page)).toBe(false);
      await tabUntil(page, (s) => s.zone === 'p-side-controls' && s.label === 'Swap Base and Compare');
      await resizeTo(page, 700, 700);
      expect(await focusStop(page)).toMatchObject({ zone: 'p-sheet-controls', label: 'Swap Base and Compare' });
      await resizeTo(page, 800, 700);
      expect(await focusStop(page)).toMatchObject({ zone: 'p-side-controls', label: 'Swap Base and Compare' });
      expect(await deepFocusVisible(page)).toBe(true);
    });
  });

  test.describe(`README "Responsive apps" pattern (${moveBefore ? 'native moves' : 'no moveBefore'})`, () => {
    test('container visibility driven from the matchMedia handler keeps focus across the breakpoint', async ({ page }) => {
      if (!moveBefore) await deleteMoveBefore(page);
      await openPanels(page, { viewport: { width: 1000, height: 700 } });
      await page.evaluate(() => {
        const make = (id: string, parent: string, hidden: boolean) => {
          const box = document.createElement('section');
          box.id = id;
          box.hidden = hidden;
          const p = document.createElement('y11n-compare-panel') as HTMLElement & { inactive: boolean };
          p.setAttribute('for', 'cmp');
          p.setAttribute('region', 'controls');
          p.inactive = hidden;
          box.append(p);
          document.getElementById(parent)!.append(box);
          return box;
        };
        const sidebar = make('wide-box', 'sidebar', false);
        const sheet = make('narrow-box', 'footer', true);
        // The README example, verbatim apart from the element lookups
        const wide = matchMedia('(min-width: 720px)');
        const place = () => {
          const [from, to] = wide.matches ? [sheet, sidebar] : [sidebar, sheet];
          to.hidden = false;
          (from.querySelector('y11n-compare-panel') as HTMLElement & { inactive: boolean }).inactive = true;
          (to.querySelector('y11n-compare-panel') as HTMLElement & { inactive: boolean }).inactive = false;
          from.hidden = true;
        };
        wide.addEventListener('change', place);
        place();
      });
      const button = page.locator('#wide-box y11n-compare-panel button:visible').first();
      await expect(button).toBeVisible();
      await button.focus();
      const marked = await page.evaluate(() => {
        const host = document.querySelector('#wide-box y11n-compare-panel')!;
        const el = host.shadowRoot!.activeElement as HTMLElement & { __mark?: boolean };
        if (!el) return false;
        el.__mark = true;
        return true;
      });
      expect(marked).toBe(true);
      const focusedMarked = (box: string) =>
        page.evaluate((box) => {
          const host = document.querySelector(`#${box} y11n-compare-panel`)!;
          const el = host.shadowRoot!.activeElement as (HTMLElement & { __mark?: boolean }) | null;
          return document.activeElement === host && el?.__mark === true;
        }, box);
      for (const [width, box] of [
        [700, 'narrow-box'],
        [1000, 'wide-box'],
        [700, 'narrow-box'],
      ] as const) {
        await page.setViewportSize({ width, height: 700 });
        await expect.poll(() => focusedMarked(box)).toBe(true);
        // Still there a few frames later (no deferred fallback took it)
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        expect(await focusedMarked(box)).toBe(true);
      }
    });
  });
}
