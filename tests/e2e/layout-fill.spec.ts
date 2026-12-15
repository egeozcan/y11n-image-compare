import { expect, test, type Page } from '@playwright/test';
import { fillMetrics, frames, openFill, setMode, setShell, type Shell } from './layout-helpers';

const STAGE_MIN = 120;

/** Content minimum of the comparison (host height below which `.root` must scroll), measured at 1px */
async function contentMinimum(page: Page, width: number): Promise<number> {
  await setShell(page, width, 1);
  const m = await fillMetrics(page);
  return m.rootScrollH + 2; // + `.root`'s block borders
}

/** Number of pixels that differ between two same-size PNG screenshots (decoded in the page) */
async function diffPixels(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([a64, b64]) => {
      const decode = async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height);
      };
      const [x, y] = await Promise.all([decode(a64!), decode(b64!)]);
      if (x.width !== y.width || x.height !== y.height) return Infinity;
      let n = 0;
      for (let i = 0; i < x.data.length; i += 4) {
        if (x.data[i] !== y.data[i] || x.data[i + 1] !== y.data[i + 1] || x.data[i + 2] !== y.data[i + 2]) n++;
      }
      return n;
    },
    [a.toString('base64'), b.toString('base64')],
  );
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test.describe('layout="fill" sizing', () => {
  for (const shell of ['grid', 'flex'] as Shell[]) {
    test(`sweeps heights in a ${shell} shell without overflow above the content minimum`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors = collectErrors(page);
      const cases: Array<{ mode: string; count: number }> = [
        { mode: 'side-by-side', count: 6 },
        { mode: 'side-by-side', count: 3 },
        { mode: 'fade', count: 3 },
        { mode: 'wipe', count: 2 },
        { mode: 'difference', count: 2 },
      ];
      for (const { mode, count } of cases) {
        await openFill(page, { shell, width: 1200, height: 900, count, mode, mismatch: true });
        // Count arrangement writes per resize step, and window errors (ResizeObserver loop)
        await page.evaluate(() => {
          const w = window as unknown as { __writes: number; __errors: string[] };
          w.__writes = 0;
          w.__errors = [];
          addEventListener('error', (e) => w.__errors.push(e.message));
          const grid = document.getElementById('cmp')!.shadowRoot!.querySelector('[data-ref="sbs-grid"]')!;
          new MutationObserver((records) => (w.__writes += records.length)).observe(grid, {
            attributes: true,
            attributeFilter: ['style'],
          });
        });
        for (const width of [480, 800, 1200]) {
          const min = await contentMinimum(page, width);
          let lastArrangement = '';
          for (let height = 300; height <= 900; height += 100) {
            await page.evaluate(() => ((window as unknown as { __writes: number }).__writes = 0));
            await setShell(page, width, height);
            const m = await fillMetrics(page);
            const writes = await page.evaluate(() => (window as unknown as { __writes: number }).__writes);
            const at = `${mode}×${count} ${width}×${height} (content minimum ${min})`;
            // The host is exactly the shell's box (a flex item may not grow past it)
            expect(m.hostH, at).toBeCloseTo(height, 0);
            expect(m.pageOverflow, at).toBe(false);
            expect(m.shellH, at).toBeGreaterThanOrEqual(STAGE_MIN - 0.5);
            const overflows = m.rootScrollH > m.rootClientH + 1;
            if (mode === 'side-by-side') {
              // Side-by-Side picks its grid from the stage: overflow only when nothing fits or the
              // bars leave the stage at its minimum
              if (overflows) expect(m.fits === 'false' || m.shellH <= STAGE_MIN + 1, at).toBe(true);
              if (m.fits === 'true' && m.shellH > STAGE_MIN + 1) expect(overflows, at).toBe(false);
              expect(m.cols * m.rows, at).toBeGreaterThanOrEqual(count);
              lastArrangement = `${m.cols}x${m.rows}`;
              // At most one arrangement change per resize step (two style properties per write)
              expect(writes, at).toBeLessThanOrEqual(2);
            } else {
              expect(overflows, at).toBe(height < min - 1);
              if (overflows) expect(m.shellH, at).toBeLessThanOrEqual(STAGE_MIN + 1);
            }
            // An overflowing `.root` is a Tab stop; otherwise it has no tabindex
            // (any overflow at all, even 1px: it is still content out of reach)
            if (m.rootScrollH > m.rootClientH) expect(m.rootTabindex, at).toBe('0');
            else expect(m.rootTabindex, at).toBeNull();
          }
          // Tall enough: 6 panes always fit and nothing scrolls
          if (mode === 'side-by-side') {
            await setShell(page, width, 900);
            const m = await fillMetrics(page);
            expect(m.fits, `${mode} ${width}×900 ${lastArrangement}`).toBe('true');
            expect(m.rootScrollH).toBeLessThanOrEqual(m.rootClientH + 1);
          }
        }
      }
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors)).toEqual([]);
    });
  }

  test('a flex-column shell does not let the host grow past it', async ({ page }) => {
    await openFill(page, { shell: 'flex', width: 800, height: 300, count: 3, mode: 'fade' });
    const m = await fillMetrics(page);
    expect(m.hostH).toBeCloseTo(300, 0);
    expect(m.rootScrollH).toBeGreaterThan(m.rootClientH);
    expect(m.rootTabindex).toBe('0');
  });

  test('a docked inspector takes the row height and a stacked one is capped', async ({ page }) => {
    await openFill(page, { width: 1200, height: 1100, count: 2, mode: 'fade' });
    await page.locator('#cmp [data-action="toggle-inspector"]').click();
    await frames(page);
    const docked = await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      const ins = s.querySelector<HTMLElement>('.inspector')!.getBoundingClientRect();
      const ws = s.querySelector<HTMLElement>('.workspace')!.getBoundingClientRect();
      return { insTop: ins.top, insBottom: ins.bottom, wsTop: ws.top, wsBottom: ws.bottom };
    });
    expect(docked.insTop).toBeCloseTo(docked.wsTop, 0);
    expect(docked.insBottom).toBeCloseTo(docked.wsBottom, 0);
    expect((await fillMetrics(page)).rootScrollH).toBeLessThanOrEqual((await fillMetrics(page)).rootClientH + 1);

    await setShell(page, 600, 900);
    const stacked = await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      const ins = s.querySelector<HTMLElement>('.inspector')!;
      return { h: ins.getBoundingClientRect().height, scrolls: ins.scrollHeight > ins.clientHeight };
    });
    expect(stacked.h).toBeLessThanOrEqual(256 + 0.5);
    expect(stacked.scrolls).toBe(true);
    const m = await fillMetrics(page);
    expect(m.rootScrollH).toBeLessThanOrEqual(m.rootClientH + 1);
  });

  test('the 1-image card is compact and fits the minimum stage', async ({ page }) => {
    await openFill(page, { width: 800, height: 600, count: 1 });
    const card = await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      const es = s.querySelector<HTMLElement>('[data-ref="empty-state"]')!;
      es.style.blockSize = 'auto';
      const h = es.getBoundingClientRect().height;
      es.style.blockSize = '';
      return h;
    });
    expect(card).toBeLessThanOrEqual(STAGE_MIN);
  });

  test('with no definite height the stage gets its minimum', async ({ page }) => {
    await openFill(page, { width: 800, height: 600, count: 2, mode: 'fade' });
    await page.evaluate(() => {
      const s = document.getElementById('shell')!;
      s.style.display = 'block';
      s.style.blockSize = 'auto';
    });
    await frames(page, 3);
    const m = await fillMetrics(page);
    expect(m.shellH).toBeCloseTo(STAGE_MIN, 0);
  });
});

test.describe('layout="fill" .root scroller', () => {
  test('keeps its tab stop while focused and drops it at blur; keyboard scrolls it', async ({ page }) => {
    await openFill(page, { width: 800, height: 260, count: 3, mode: 'fade' });
    const root = page.locator('#cmp .root');
    await expect(root).toHaveAttribute('tabindex', '0');
    await root.focus();
    await page.keyboard.press('End');
    await expect.poll(() => root.evaluate((r) => r.scrollTop)).toBeGreaterThan(0);
    // The status text at the bottom is reachable by keyboard scrolling
    await expect
      .poll(() =>
        page.evaluate(() => {
          const s = document.getElementById('cmp')!.shadowRoot!;
          const r = s.querySelector('.root')!.getBoundingClientRect();
          const b = s.querySelector('.status-bar')!.getBoundingClientRect();
          return b.bottom <= r.bottom + 1 && b.top >= r.top - 1;
        }),
      )
      .toBe(true);

    await setShell(page, 800, 900);
    let m = await fillMetrics(page);
    expect(m.rootScrollH).toBeLessThanOrEqual(m.rootClientH + 1);
    expect(m.rootFocused).toBe(true);
    expect(m.rootTabindex).toBe('0');

    await page.keyboard.press('Tab');
    m = await fillMetrics(page);
    expect(m.rootFocused).toBe(false);
    expect(m.rootTabindex).toBeNull();
  });

  test('a mouse click on static text does not show a focus ring', async ({ page }) => {
    await openFill(page, { width: 800, height: 260, count: 3, mode: 'fade' });
    const status = page.locator('#cmp .status-bar');
    await status.scrollIntoViewIfNeeded();
    const box = (await status.boundingBox())!;
    await page.mouse.click(box.x + 4, box.y + box.height / 2);
    const focusVisible = await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      return s.querySelector('.root')!.matches(':focus-visible');
    });
    expect(focusVisible).toBe(false);
  });

  test('overflow that appears without a width change is noticed', async ({ page }) => {
    await openFill(page, { width: 800, height: 600, count: 3, mode: 'fade' });
    expect((await fillMetrics(page)).rootTabindex).toBeNull();
    await setShell(page, 800, 250);
    const m = await fillMetrics(page);
    expect(m.rootScrollH).toBeGreaterThan(m.rootClientH);
    expect(m.rootTabindex).toBe('0');
  });

  test('auto never makes .root a tab stop', async ({ page }) => {
    await openFill(page, { width: 800, height: 260, count: 3, mode: 'fade' });
    await page.evaluate(() => document.getElementById('cmp')!.removeAttribute('layout'));
    await frames(page, 3);
    expect((await fillMetrics(page)).rootTabindex).toBeNull();
  });
});

test.describe('layout="fill" Fit bar', () => {
  test('is hidden when the view controls are available and nothing scrolls', async ({ page }) => {
    await openFill(page, { width: 800, height: 400, count: 6 });
    await page.evaluate(() => {
      (document.getElementById('cmp') as HTMLElement & { zoom: number }).zoom = 2;
    });
    await frames(page);
    const m = await fillMetrics(page);
    expect(m.fitBarVisible).toBe(false);
    expect(m.rootScrollH).toBeLessThanOrEqual(m.rootClientH + 1);
  });

  test('is shown in a scrolling page', async ({ page }) => {
    await openFill(page, { shell: 'page', width: 800, height: 600, count: 2, mode: 'fade' });
    await page.evaluate(() => {
      (document.getElementById('cmp') as HTMLElement & { zoom: number }).zoom = 2;
    });
    await frames(page);
    expect((await fillMetrics(page)).fitBarVisible).toBe(true);
  });

  test('comes back once the page becomes scrollable after zoom began', async ({ page }) => {
    await openFill(page, { width: 800, height: 400, count: 2, mode: 'fade' });
    await page.evaluate(() => {
      (document.getElementById('cmp') as HTMLElement & { zoom: number }).zoom = 2;
    });
    await frames(page);
    expect((await fillMetrics(page)).fitBarVisible).toBe(false);
    await page.evaluate(() => {
      const tall = document.createElement('div');
      tall.style.blockSize = '3000px';
      document.body.append(tall);
    });
    await frames(page, 3);
    expect((await fillMetrics(page)).fitBarVisible).toBe(true);
  });

  test('is shown without the toolbar', async ({ page }) => {
    await openFill(page, { width: 800, height: 600, count: 2, mode: 'fade' });
    await page.evaluate(() => {
      const e = document.getElementById('cmp') as HTMLElement & { zoom: number };
      e.setAttribute('no-toolbar', '');
      e.zoom = 2;
    });
    await frames(page);
    const m = await fillMetrics(page);
    expect(m.fitBarVisible).toBe(true);
    expect(m.rootScrollH).toBeLessThanOrEqual(m.rootClientH + 1);
  });
});

test.describe('layout="fill" Side-by-Side', () => {
  test('pane headers have one height at 1, 2 and 3 columns', async ({ page }) => {
    await openFill(page, { width: 1200, height: 600, count: 6, mismatch: true, labels: ['Before', 'A considerably longer label for the second image', 'C', 'D', 'E', 'F'] });
    const seen = new Map<number, number[]>();
    for (const [w, h] of [
      [1200, 600],
      [1200, 500],
      [700, 700],
      [500, 900],
      [320, 1800],
      [380, 2000],
      [900, 900],
    ] as const) {
      await page.setViewportSize({ width: Math.max(w, 320), height: h + 40 });
      await setShell(page, w, h);
      const m = await fillMetrics(page);
      seen.set(m.cols, [...(seen.get(m.cols) ?? []), ...m.headerHeights]);
    }
    expect([...seen.keys()]).toEqual(expect.arrayContaining([1, 2, 3]));
    const all = [...seen.values()].flat();
    expect(Math.max(...all) - Math.min(...all)).toBeLessThanOrEqual(0.5);
  });

  test('leaving fill restores the auto grid', async ({ page }) => {
    await openFill(page, { width: 900, height: 700, count: 6 });
    const cmp = page.locator('#cmp');
    const gridState = () =>
      cmp.evaluate((e) => {
        const g = e.shadowRoot!.querySelector<HTMLElement>('[data-ref="sbs-grid"]')!;
        const cs = getComputedStyle(g);
        return { inline: g.style.cssText, fits: g.getAttribute('data-fits'), cols: cs.gridTemplateColumns, rows: cs.gridTemplateRows };
      });
    await cmp.evaluate((e) => e.removeAttribute('layout'));
    await frames(page, 3);
    const autoState = await gridState();
    const autoShot = await cmp.screenshot({ animations: 'disabled' });
    expect(autoState.inline).toBe('');
    await cmp.evaluate((e) => e.setAttribute('layout', 'fill'));
    await setShell(page, 900, 320);
    const fillState = await gridState();
    expect(fillState.inline).toContain('grid-template-rows');
    expect(fillState.fits).not.toBeNull();
    await setShell(page, 900, 700);
    await cmp.evaluate((e) => ((e as HTMLElement & { layout: string }).layout = 'auto'));
    await frames(page, 3);
    expect(await gridState()).toEqual(autoState);
    const backShot = await cmp.screenshot({ animations: 'disabled' });
    // Same rendering; at most a corner pixel of the rounded frame may antialias differently once
    // `.root` has been a scroll container
    expect(await diffPixels(page, autoShot, backShot)).toBeLessThanOrEqual(4);
  });

  test('a host too small for the hard minimums scrolls .root with data-fits=false', async ({ page }) => {
    const errors = collectErrors(page);
    await openFill(page, { width: 800, height: 600, count: 6 });
    await page.evaluate(() => {
      const e = document.getElementById('cmp')!;
      e.setAttribute('no-toolbar', '');
      e.setAttribute('no-controls', '');
      e.setAttribute('no-status-bar', '');
    });
    // 320 wide: even the 120px minimum stage cannot hold 6 panes at the hard minimums
    await setShell(page, 320, 60);
    const m = await fillMetrics(page);
    expect(m.fits).toBe('false');
    expect(m.rootScrollH).toBeGreaterThan(m.rootClientH);
    expect(m.rootTabindex).toBe('0');
    // Focusing the last pane's Set Base scrolls it into the visible `.root` box
    const lastBtn = page.locator('#cmp .sbs-pane:last-child .sbs-pane-meta > button');
    await lastBtn.focus();
    const inside = await page.evaluate(() => {
      const s = document.getElementById('cmp')!.shadowRoot!;
      const r = s.querySelector('.root')!.getBoundingClientRect();
      const b = s.querySelector('.sbs-pane:last-child .sbs-pane-meta > button')!.getBoundingClientRect();
      return b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5;
    });
    expect(inside).toBe(true);
    expect(errors).toEqual([]);
  });

  test('a property set before definition is applied on upgrade', async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/layout-fill.html');
    await page.waitForFunction(() => customElements.get('y11n-image-compare'));
    const result = await page.evaluate(async () => {
      const { defineY11nImageCompare } = (await import('/src/index.ts' as string)) as {
        defineY11nImageCompare: (tag: string) => void;
      };
      const el = document.createElement('x-fill-upgrade') as HTMLElement & { layout?: string };
      el.layout = 'fill';
      document.body.append(el);
      defineY11nImageCompare('x-fill-upgrade');
      return { attr: el.getAttribute('layout'), prop: el.layout };
    });
    expect(result).toEqual({ attr: 'fill', prop: 'fill' });
  });
});

test.describe('layout="fill" modes', () => {
  test('mode switches in fill keep the comparison inside the host', async ({ page }) => {
    await openFill(page, { width: 800, height: 500, count: 3 });
    for (const mode of ['toggle', 'fade', 'wipe', 'onion-skin', 'difference', 'side-by-side']) {
      await setMode(page, mode);
      const m = await fillMetrics(page);
      expect(m.hostH, mode).toBeCloseTo(500, 0);
      expect(m.pageOverflow, mode).toBe(false);
    }
  });
});
