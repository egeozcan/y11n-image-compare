/**
 * Leak check (flexible-layout plan §7.4 (c′)), run by `playwright.leak.config.ts` (Chromium with
 * `--js-flags=--expose-gc`), never by the default config. The page builds and removes everything
 * itself and Playwright only ever receives booleans, so it holds no handle: a removed comparison
 * must be collected although panels (via `for` and via `target`) still reference it, and those
 * panels go `waiting`. Two evaluates, not one: a pending `evaluate` keeps its own locals alive.
 */
import { expect, test } from '@playwright/test';
import { makeImages } from './helpers';

test('a removed comparison is collected while its panels stay in the page; the panels wait', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/panels.html');
  await page.waitForFunction(() => (window as unknown as { fixtureReady?: boolean }).fixtureReady === true);
  const srcs = await makeImages(page, [
    { w: 64, h: 48, draw: "ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, w, h);" },
    { w: 64, h: 48, draw: "ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, w, h);" },
  ]);
  type Panel = HTMLElement & { target: HTMLElement | null; region: string; attached: boolean };
  type LeakWindow = { leakRef: WeakRef<HTMLElement>; leakPanels: Panel[] };

  const setup = await page.evaluate(async (srcs) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const w = window as unknown as LeakWindow;
    const makePanel = (region: string, container: string): Panel => {
      const p = document.createElement('y11n-compare-panel') as Panel;
      p.region = region;
      document.getElementById(container)!.append(p);
      return p;
    };
    const build = () => {
      const cmp = document.createElement('y11n-image-compare') as HTMLElement & { images: unknown };
      cmp.id = 'leaky';
      document.querySelector('main')!.append(cmp);
      cmp.images = srcs.map((src, i) => ({ src, alt: `Image ${i + 1}`, label: `Image ${i + 1}` }));
      const viaFor = makePanel('toolbar', 'header');
      viaFor.setAttribute('for', 'leaky');
      const viaTarget = makePanel('inspector', 'sidebar');
      viaTarget.target = cmp;
      const status = makePanel('status', 'footer');
      status.target = cmp;
      w.leakRef = new WeakRef(cmp);
      w.leakPanels = [viaFor, viaTarget, status];
    };
    build();
    await frame();
    await frame();
    const attached = w.leakPanels.every((p) => p.attached);
    w.leakRef.deref()?.remove();
    return { gcExposed: typeof (globalThis as unknown as { gc?: unknown }).gc === 'function', attached };
  }, srcs);
  expect(setup).toEqual({ gcExposed: true, attached: true });
  // Regions go home a microtask later; observers and timers settle
  await page.waitForTimeout(300);

  const result = await page.evaluate(async () => {
    const w = window as unknown as LeakWindow;
    const gc = (globalThis as unknown as { gc: () => void }).gc;
    const tick = () => new Promise((r) => setTimeout(r, 10));
    let collected = false;
    for (let i = 0; i < 10 && !collected; i++) {
      // gc() in a job of its own: a deref() earlier in the same job would keep the target alive
      await tick();
      gc();
      await tick();
      collected = w.leakRef.deref() === undefined;
    }
    const [, viaTarget, status] = w.leakPanels;
    return {
      collected,
      waiting: w.leakPanels.every((p) => p.getAttribute('y11n-state') === 'waiting' && !p.attached),
      targetsNull: viaTarget!.target === null && status!.target === null,
    };
  });
  expect(result).toEqual({ collected: true, waiting: true, targetsNull: true });
});
