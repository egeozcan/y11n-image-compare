import type { Page } from '@playwright/test';
import { makeImages } from './helpers';

export type Shell = 'grid' | 'flex' | 'page';

export interface FillOptions {
  shell?: Shell;
  width?: number;
  height?: number;
  count?: number;
  mode?: string;
  /** Natural sizes differ (status bar shows "Dimensions differ … Stretch to match") */
  mismatch?: boolean;
  labels?: string[];
}

/** Opens the fill fixture with `count` generated images and waits for them to load. */
export async function openFill(page: Page, opts: FillOptions = {}): Promise<void> {
  const { shell = 'grid', width = 900, height = 600, count = 2, mode = 'side-by-side', mismatch = false } = opts;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: Math.max(width, 320), height: Math.max(height, 320) + 40 });
  await page.goto(`/tests/e2e/fixtures/layout-fill.html?shell=${shell}`);
  await setShell(page, width, height);
  const srcs = await makeImages(
    page,
    Array.from({ length: count }, (_, i) => ({
      w: mismatch ? 300 + i * 40 : 320,
      h: mismatch ? 200 + i * 10 : 240,
      draw: `ctx.fillStyle = 'hsl(${i * 60} 70% 50%)'; ctx.fillRect(0, 0, w, h);`,
    })),
  );
  const labels = opts.labels ?? srcs.map((_, i) => `Image ${i + 1}`);
  await page.evaluate(
    ({ srcs, labels }) => {
      const e = document.getElementById('cmp') as HTMLElement & { images: unknown; mode: string };
      e.mode = 'side-by-side';
      e.images = srcs.map((src, i) => ({ src, alt: labels[i]!, label: labels[i]! }));
    },
    { srcs, labels },
  );
  // Side-by-Side pane headers say "Loading…" until each image has loaded
  await page.waitForFunction((count) => {
    const s = document.getElementById('cmp')!.shadowRoot!;
    const dims = [...s.querySelectorAll('.sbs-pane:not([hidden]) .sbs-pane-meta > span')];
    return (count < 2 || dims.length === count) && dims.every((d) => /\d×\d/.test(d.textContent ?? ''));
  }, count);
  await setMode(page, mode);
}

/** Waits two animation frames (ResizeObserver delivery + one re-render). */
export async function frames(page: Page, n = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        const step = (k: number) => (k === 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
        step(n);
      }),
    n,
  );
}

export async function setMode(page: Page, mode: string): Promise<void> {
  await page.evaluate((mode) => {
    (document.getElementById('cmp') as HTMLElement & { mode: string }).mode = mode;
  }, mode);
  await frames(page);
}

export async function setShell(page: Page, width: number, height: number): Promise<void> {
  await page.evaluate(
    ({ width, height }) => {
      const s = document.getElementById('shell')!;
      s.style.setProperty('--shell-w', `${width}px`);
      s.style.setProperty('--shell-h', `${height}px`);
    },
    { width, height },
  );
  await frames(page, 3);
}

export interface FillMetrics {
  hostH: number;
  rootScrollH: number;
  rootClientH: number;
  rootTabindex: string | null;
  rootFocused: boolean;
  shellH: number;
  fits: string | null;
  cols: number;
  rows: number;
  headerHeights: number[];
  pageOverflow: boolean;
  fitBarVisible: boolean;
}

export function fillMetrics(page: Page): Promise<FillMetrics> {
  return page.evaluate(() => {
    const host = document.getElementById('cmp')!;
    const s = host.shadowRoot!;
    const root = s.querySelector<HTMLElement>('.root')!;
    const grid = s.querySelector<HTMLElement>('[data-ref="sbs-grid"]')!;
    const tracks = (v: string) => (v && v !== 'none' ? v.trim().split(/\s+/).length : 0);
    const gs = getComputedStyle(grid);
    const bar = s.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!;
    const de = document.documentElement;
    return {
      hostH: host.getBoundingClientRect().height,
      rootScrollH: root.scrollHeight,
      rootClientH: root.clientHeight,
      rootTabindex: root.getAttribute('tabindex'),
      rootFocused: s.activeElement === root,
      shellH: s.querySelector<HTMLElement>('.stage-shell')!.getBoundingClientRect().height,
      fits: grid.getAttribute('data-fits'),
      cols: grid.hidden ? 0 : tracks(gs.gridTemplateColumns),
      rows: grid.hidden ? 0 : tracks(gs.gridTemplateRows),
      headerHeights: [...s.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden]) .sbs-pane-header:not([hidden])')].map(
        (h) => h.getBoundingClientRect().height,
      ),
      pageOverflow: de.scrollHeight > innerHeight || de.scrollWidth > innerWidth,
      fitBarVisible: !bar.hidden && bar.getBoundingClientRect().height > 0,
    };
  });
}
