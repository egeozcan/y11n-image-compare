/**
 * Cost checks (flexible-layout plan §7.4 (c) and milestone 1's no-panels smoke), Chromium:
 * - theme copy: with four panels attached, `<html>` class toggles recompute the carried-over
 *   custom properties at most once per panel per animation frame, and a splitter-like resize drag
 *   recomputes nothing;
 * - no panels: in `auto` with no panel on the page, the comparison's shadow DOM sees only the
 *   kinds of writes the base build (09814b0) makes for the same scenario, and no new event fires.
 *   The base signature is recorded once from a build of 09814b0
 *   (`Y11N_RECORD_BASE=<url of a dev server running 09814b0>`), stored in
 *   `fixtures/no-panels-mutations-base.json`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addPanel, openPanels } from './panels-helpers';

const RECOMPUTES = 'y11n-image-compare.panel-style-recomputes';

async function recomputes(page: Page): Promise<number> {
  return page.evaluate((key) => {
    const sym = Symbol.for(key);
    return [...document.querySelectorAll('y11n-compare-panel')].reduce(
      (n, p) => n + ((p as unknown as Record<symbol, number>)[sym] ?? 0),
      0,
    );
  }, RECOMPUTES);
}

test.describe('theme copy cost', () => {
  test.beforeEach(async ({ page }) => {
    await openPanels(page);
    await addPanel(page, 'header', 'toolbar');
    await addPanel(page, 'sidebar', 'controls');
    await addPanel(page, 'sidebar', 'inspector');
    await addPanel(page, 'footer', 'status');
    await page.addStyleTag({ content: '.alt y11n-image-compare { --y11n-accent: rgb(1, 2, 3); }' });
    await page.waitForTimeout(100);
  });

  test('20 <html> class toggles in one task: one recompute per panel', async ({ page }) => {
    const before = await recomputes(page);
    await page.evaluate(() => {
      for (let i = 0; i < 20; i++) document.documentElement.classList.toggle('alt');
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await recomputes(page)) - before).toBe(4);
  });

  test('20 toggles spread over frames: at most one recompute per panel per frame', async ({ page }) => {
    const before = await recomputes(page);
    const frames = await page.evaluate(async () => {
      let frames = 0;
      let running = true;
      const count = () => {
        frames++;
        if (running) requestAnimationFrame(count);
      };
      requestAnimationFrame(count);
      for (let i = 0; i < 20; i++) {
        document.documentElement.classList.toggle('alt');
        await new Promise((r) => setTimeout(r, 7));
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      running = false;
      return frames;
    });
    const delta = (await recomputes(page)) - before;
    expect(delta).toBeGreaterThanOrEqual(4);
    expect(delta).toBeLessThanOrEqual(4 * frames);
  });

  test('a 1s splitter-like resize drag recomputes nothing', async ({ page }) => {
    const before = await recomputes(page);
    const renders = await page.evaluate(async () => {
      const aside = document.getElementById('sidebar')!;
      const start = performance.now();
      let steps = 0;
      while (performance.now() - start < 1000) {
        aside.style.inlineSize = `${240 + (steps % 40) * 4}px`;
        steps++;
        await new Promise((r) => requestAnimationFrame(r));
      }
      return steps;
    });
    expect(renders).toBeGreaterThan(10);
    expect((await recomputes(page)) - before).toBe(0);
  });
});

const BASE_FIXTURE = new URL('./fixtures/no-panels-mutations-base.json', import.meta.url);

/** A scenario on the demo page (unchanged since the base commit) recording the comparison's DOM writes */
async function recordScenario(page: Page, url: string): Promise<{ signatures: string[]; events: string[] }> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url);
  const el = page.locator('#demo-compare');
  await expect(el.locator('[data-mode="fade"]')).toBeEnabled();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const host = document.getElementById('demo-compare')!;
    const describe = (n: Node): string => {
      if (n.nodeType === 11) return '#shadow-root';
      if (n.nodeType !== 1) return describe(n.parentNode!) + '>#text';
      const e = n as Element;
      const key =
        e.getAttribute('data-ref') ??
        e.getAttribute('data-action') ??
        e.getAttribute('data-mode') ??
        (e.getAttribute('part') ?? '').split(' ')[0] ??
        e.classList[0] ??
        '';
      return `${e.localName}[${key}]`;
    };
    const signatures = new Set<string>();
    const events = new Set<string>();
    const record = (records: MutationRecord[]) => {
      for (const r of records) {
        signatures.add(`${r.type}|${describe(r.target)}|${r.attributeName ?? ''}`);
        for (const n of r.addedNodes) if (n.nodeType === 8) signatures.add(`comment-added|${describe(r.target)}`);
      }
    };
    const mo = new MutationObserver(record);
    mo.observe(host.shadowRoot!, { subtree: true, attributes: true, childList: true, characterData: true });
    mo.observe(host, { attributes: true });
    for (const type of ['y11n-regions-change', 'y11n-panel-warning', 'y11n-compare-connected']) {
      document.addEventListener(type, () => events.add(type), true);
      host.shadowRoot!.addEventListener(type, () => events.add(type), true);
    }
    (window as unknown as { smoke: { mo: MutationObserver; signatures: Set<string>; events: Set<string>; record: typeof record } }).smoke = {
      mo,
      signatures,
      events,
      record,
    };
  });
  const click = async (selector: string) => {
    await el.locator(selector).first().click();
    await page.waitForTimeout(250);
  };
  for (const mode of ['fade', 'wipe', 'toggle', 'side-by-side']) await click(`[data-mode="${mode}"]`);
  await click('[data-action="zoom-in"]');
  await click('[data-action="zoom-toggle"]');
  await click('[data-action="toggle-inspector"]');
  await click('[data-offset-step="x:10"]');
  await click('[data-action="reset-offsets"]');
  await click('[data-action="toggle-inspector"]');
  await click('[data-action="toggle-labels"]');
  await page.evaluate(() => {
    const host = document.getElementById('demo-compare')!;
    host.setAttribute('theme', 'dark');
    host.setAttribute('label', 'Renamed');
    host.style.width = '600px';
  });
  await page.waitForTimeout(300);
  // A framework move of the comparison
  await page.evaluate(() => {
    const host = document.getElementById('demo-compare')!;
    host.parentElement!.insertBefore(host, host.parentElement!.firstChild);
  });
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const s = (window as unknown as { smoke: { mo: MutationObserver; signatures: Set<string>; events: Set<string>; record(r: MutationRecord[]): void } }).smoke;
    s.record(s.mo.takeRecords());
    s.mo.disconnect();
    return { signatures: [...s.signatures].sort(), events: [...s.events] };
  });
}

test('no panels in auto: only the base build\'s kinds of DOM writes, and no new events', async ({ page }) => {
  const recordFrom = process.env['Y11N_RECORD_BASE'];
  if (recordFrom) {
    const base = await recordScenario(page, recordFrom);
    writeFileSync(BASE_FIXTURE, `${JSON.stringify({ commit: '09814b0', ...base }, null, 2)}\n`);
    return;
  }
  const base = JSON.parse(readFileSync(BASE_FIXTURE, 'utf8')) as { signatures: string[]; events: string[] };
  const now = await recordScenario(page, '/');
  expect(now.events).toEqual([]);
  const extra = now.signatures.filter((s) => !base.signatures.includes(s));
  expect(extra).toEqual([]);
  // Nothing the panel machinery writes appears without panels
  for (const s of now.signatures) {
    expect(s).not.toMatch(/\|(aria-controls|dir|lang|inert|y11n-state|y11n-panel)$/);
    expect(s).not.toMatch(/inspector-summary/);
    expect(s).not.toMatch(/^comment-added/);
  }
});
