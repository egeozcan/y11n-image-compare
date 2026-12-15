/**
 * Shared helpers for the milestone-3b panel specs (fixture `fixtures/panels.html`: an app shell
 * with `#header`, `<main>` holding `#cmp` and `#sidebar`, and `#footer`).
 */
import { type Page } from '@playwright/test';
import { makeImages } from './helpers';

export interface OpenOptions {
  noMoveBefore?: boolean;
  /** Natural sizes differ (the status bar shows "Stretch to match") */
  mismatch?: boolean;
  viewport?: { width: number; height: number };
}

export async function openPanels(page: Page, opts: OpenOptions = {}): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(opts.viewport ?? { width: 1280, height: 900 });
  await page.goto(`/tests/e2e/fixtures/panels.html${opts.noMoveBefore ? '?no-move-before=1' : ''}`);
  await page.waitForFunction(() => (window as unknown as { fixtureReady?: boolean }).fixtureReady === true);
  const srcs = await makeImages(page, [
    { w: 320, h: 240, draw: "ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, w, h);" },
    { w: opts.mismatch ? 300 : 320, h: opts.mismatch ? 200 : 240, draw: "ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, w, h);" },
  ]);
  await page.evaluate((srcs) => {
    const cmp = document.getElementById('cmp') as HTMLElement & { images: unknown };
    cmp.images = srcs.map((src, i) => ({ src, alt: `Image ${i + 1}`, label: `Image ${i + 1}` }));
  }, srcs);
  // Comparable: the mode buttons are enabled once two images loaded
  await page.waitForFunction(
    () => document.getElementById('cmp')!.shadowRoot!.querySelector<HTMLButtonElement>('[data-mode="fade"]')?.disabled === false,
  );
}

/** Adds a panel for `#cmp` (or `attrs.for`) to the container; find it by `data-test="<name>"` */
export async function addPanel(
  page: Page,
  container: string,
  region: string,
  name = region,
  attrs: Record<string, string> = {},
): Promise<void> {
  await page.evaluate(
    ({ container, region, name, attrs }) => {
      const p = document.createElement('y11n-compare-panel');
      p.setAttribute('for', 'cmp');
      p.setAttribute('region', region);
      p.dataset['test'] = name;
      for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
      document.getElementById(container)!.append(p);
    },
    { container, region, name, attrs },
  );
}

export const panelLocator = (page: Page, name: string) => page.locator(`[data-test="${name}"]`);

export interface FocusInfo {
  label: string;
  /** `data-test` of the panel (or tag name of the host) holding focus; null for the document */
  host: string | null;
  focusVisible: boolean;
  /** Rendered and not inside [hidden] */
  visible: boolean;
  tag: string;
}

/** The deepest focused element across shadow roots */
export async function focused(page: Page): Promise<FocusInfo> {
  return page.evaluate(() => {
    let el: Element | null = document.activeElement;
    let host: string | null = null;
    while (el?.shadowRoot?.activeElement) {
      host = (el as HTMLElement).dataset['test'] ?? el.localName;
      el = el.shadowRoot.activeElement;
    }
    return {
      label: el ? (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() : '',
      host,
      focusVisible: el ? el.matches(':focus-visible') : false,
      visible: el ? el.checkVisibility() && el.closest('[hidden]') === null : false,
      tag: el?.localName ?? '',
    };
  });
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

/** Records every live-announcer text the comparison sets (call before the actions) */
export async function spyAnnouncer(page: Page, id = 'cmp'): Promise<void> {
  await page.evaluate((id) => {
    const cmp = document.getElementById(id)!;
    const live = cmp.shadowRoot!.querySelector('[data-ref="live-announcer"]')!;
    const w = window as unknown as { announced: string[]; announcerSpied?: Set<Element> };
    w.announced = [];
    w.announcerSpied ??= new Set();
    if (w.announcerSpied.has(live)) return;
    w.announcerSpied.add(live);
    new MutationObserver(() => {
      const text = live.textContent ?? '';
      if (text) w.announced.push(text);
    }).observe(live, { childList: true, characterData: true, subtree: true });
  }, id);
}

export async function announced(page: Page): Promise<string[]> {
  await page.waitForTimeout(300);
  return page.evaluate(() => (window as unknown as { announced: string[] }).announced.slice());
}
