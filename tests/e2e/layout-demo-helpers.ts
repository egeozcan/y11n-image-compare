/**
 * Helpers for the `layout.html` app-shell specs (flexible-layout plan §5, §7.1, §7.3): opening the
 * demo, resizing, and one in-page check per sweep step that returns a list of violations (empty
 * when the step is clean), so a failing sweep reports every problem at once with its size.
 */
import { expect, type Page } from '@playwright/test';

export type Regime = 'wide' | 'narrow' | 'reflow';

export const regimeOf = (w: number, h: number): Regime => (h < 320 ? 'reflow' : w >= 720 ? 'wide' : 'narrow');

export interface DemoOptions {
  width: number;
  height: number;
  /** Query string without the leading `?` */
  query?: string;
  /** Wait for two loaded images (default), or only for the demo script */
  wait?: 'comparable' | 'ready';
  /** `:root { font-size }` in percent (125 = 125% text) */
  textScale?: number;
  mode?: string;
}

/** Records page errors and window `error` events (ResizeObserver loop errors arrive there) */
export async function trackErrors(page: Page): Promise<() => Promise<string[]>> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __errors: string[] };
    w.__errors = [];
    addEventListener('error', (e) => w.__errors.push(`error event: ${e.message}`));
  });
  return async () => [...errors, ...(await page.evaluate(() => (window as unknown as { __errors?: string[] }).__errors ?? []))];
}

export async function openDemo(page: Page, opts: DemoOptions): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: opts.width, height: opts.height });
  await page.goto(`/layout.html${opts.query ? `?${opts.query}` : ''}`);
  await page.waitForFunction(() => (window as unknown as { layoutDemo?: { ready: boolean } }).layoutDemo?.ready === true);
  if (opts.textScale) await page.addStyleTag({ content: `:root { font-size: ${opts.textScale}% !important; }` });
  if ((opts.wait ?? 'comparable') === 'comparable') await waitComparable(page);
  if (opts.mode) await setDemoMode(page, opts.mode);
  await frames(page, 4);
}

/** Both images loaded: the Fade mode button is enabled (wherever the toolbar lives) */
export async function waitComparable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const id = (document.querySelector('#stage-cell > y11n-image-compare:not([hidden])') as HTMLElement).id;
    const hosts = [document.getElementById(id)!, ...document.querySelectorAll('y11n-compare-panel')];
    return hosts.some((h) => h.shadowRoot?.querySelector<HTMLButtonElement>('[data-mode="fade"]')?.disabled === false);
  });
  // Side-by-Side pane headers show the dimensions once each image has loaded
  await page.waitForFunction(() => {
    const cmp = document.querySelector('#stage-cell > y11n-image-compare:not([hidden])')!;
    const dims = [...cmp.shadowRoot!.querySelectorAll('.sbs-pane:not([hidden]) .sbs-pane-meta > span')];
    return dims.every((d) => /\d×\d/.test(d.textContent ?? ''));
  });
}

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

/** Resize + frames for the ResizeObservers, the demo's measured caps and one re-render */
export async function resizeTo(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await frames(page, 4);
}

export async function setDemoMode(page: Page, mode: string): Promise<void> {
  await page.evaluate((mode) => {
    (document.querySelector('#stage-cell > y11n-image-compare:not([hidden])') as HTMLElement & { mode: string }).mode = mode;
  }, mode);
  await frames(page, 3);
}

export async function setImages(page: Page, count: number, mismatch = false): Promise<void> {
  await page.evaluate(
    async ({ count, mismatch }) => {
      const cmp = document.getElementById('cmp-a') as HTMLElement & { images: unknown };
      const sizes = [
        [800, 500],
        [600, 600],
        [960, 440],
        [700, 520],
        [640, 480],
        [900, 560],
      ];
      cmp.images = Array.from({ length: count }, (_, i) => {
        const [w, h] = mismatch ? sizes[i]! : [800, 520];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${i * 60} 60% 45%)"/></svg>`;
        return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, alt: `Capture ${i + 1}`, label: `Capture ${i + 1}` };
      });
    },
    { count, mismatch },
  );
  await waitComparable(page);
  await frames(page, 3);
}

export interface StepOptions {
  /** Programmatic focus of every control: focusable and scrolled fully into view */
  reach?: boolean;
  /** elementFromPoint at the centre of up to 30 visible controls */
  occlusion?: boolean;
  /** `.root` may scroll (200% text, hosts below the hard minimums) */
  allowRootScroll?: boolean;
  /** Side-by-Side regime check against the measured pane minimums */
  sbs?: boolean;
  /** Skip the dead-space checks (e.g. a state that collapses the sidebar mid-step) */
  skipDeadSpace?: boolean;
}

/**
 * One sweep step. Returns violations as strings (empty = clean). Runs entirely in the page.
 */
export async function checkStep(page: Page, opts: StepOptions = {}): Promise<string[]> {
  return page.evaluate((opts) => {
    const out: string[] = [];
    const vw = innerWidth;
    const vh = innerHeight;
    const regime = vh < 320 ? 'reflow' : vw >= 720 ? 'wide' : 'narrow';
    const cmp = document.querySelector<HTMLElement>('#stage-cell > y11n-image-compare:not([hidden])')!;
    const s = cmp.shadowRoot!;
    const root = s.querySelector<HTMLElement>('.root')!;
    const shell = s.querySelector<HTMLElement>('.stage-shell')!;
    const r2 = (n: number) => Math.round(n * 10) / 10;

    const flatParent = (n: Node): Element | null => {
      const el = n as Element;
      if (el.assignedSlot) return el.assignedSlot;
      if (n.parentNode instanceof ShadowRoot) return n.parentNode.host;
      return n.parentElement;
    };
    const isInert = (el: Element): boolean => {
      for (let n: Element | null = el; n; n = flatParent(n)) if ((n as HTMLElement).inert) return true;
      return false;
    };
    const clippers = (el: Element): Element[] => {
      const list: Element[] = [];
      for (let n = flatParent(el); n; n = flatParent(n)) {
        const cs = getComputedStyle(n);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(n);
      }
      return list;
    };
    const clientBox = (n: Element) => {
      const r = n.getBoundingClientRect();
      const left = r.left + n.clientLeft;
      const top = r.top + n.clientTop;
      return { left, top, right: left + n.clientWidth, bottom: top + n.clientHeight };
    };
    const visibleArea = (el: Element) => {
      let a = { left: 0, top: 0, right: vw, bottom: vh };
      for (const c of clippers(el)) {
        const b = clientBox(c);
        a = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
      }
      return a;
    };
    const name = (el: Element): string => {
      const label = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 30);
      const host = (el.getRootNode() as ShadowRoot).host;
      return `${el.localName}${label ? ` "${label}"` : ''}${host ? ` in #${host.id}` : ''}`;
    };
    const deepActive = (): Element | null => {
      let a: Element | null = document.activeElement;
      while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
      return a;
    };
    const deepHit = (x: number, y: number): Element | null => {
      let hit = document.elementFromPoint(x, y);
      while (hit?.shadowRoot) {
        const inner = hit.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === hit) break;
        hit = inner;
      }
      return hit;
    };
    const composedContains = (outer: Element, inner: Element | null): boolean => {
      for (let n: Element | null = inner; n; n = flatParent(n)) if (n === outer) return true;
      return false;
    };

    // ---- Page and .root overflow ----
    const de = document.documentElement;
    if (de.scrollWidth > vw + 0.5) out.push(`page overflows horizontally: ${de.scrollWidth} > ${vw}`);
    if (regime !== 'reflow' && de.scrollHeight > vh + 0.5) out.push(`page overflows vertically: ${de.scrollHeight} > ${vh}`);
    const rootOverflow = root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1;
    if (rootOverflow && regime !== 'reflow' && !opts.allowRootScroll) {
      out.push(`.root overflows: ${root.scrollHeight}×${root.scrollWidth} in ${root.clientHeight}×${root.clientWidth}`);
    }
    if (rootOverflow && root.getAttribute('tabindex') !== '0') out.push('.root overflows without a tab stop');

    // ---- Stage minimum ----
    const minH = parseFloat(getComputedStyle(shell).minBlockSize) || 0;
    const shellBox = shell.getBoundingClientRect();
    if (shellBox.height < minH - 0.5) out.push(`stage shell ${r2(shellBox.height)} < minimum ${minH}`);

    // ---- App-shell scrollers: scroll only when the content exceeds the box's cap ----
    for (const id of ['hdr', 'sidebar', 'ftr', 'bottom', 'sheet']) {
      const el = document.getElementById(id)!;
      if (!el.checkVisibility()) continue;
      const overflow = el.scrollHeight > el.clientHeight + 1;
      const cs = getComputedStyle(el);
      const cap = parseFloat(cs.maxHeight);
      if (overflow && id !== 'sidebar' && regime !== 'reflow' && !(Number.isFinite(cap) && el.getBoundingClientRect().height >= cap - 1)) {
        out.push(`#${id} scrolls (${el.scrollHeight} in ${el.clientHeight}) below its cap ${cs.maxHeight}`);
      }
      if (overflow && (el.getAttribute('tabindex') !== '0' || !el.getAttribute('aria-label'))) out.push(`#${id} overflows without a named tab stop`);
      if (!overflow && el.hasAttribute('tabindex') && document.activeElement !== el) out.push(`#${id} keeps a tab stop without overflow`);
      const below = getComputedStyle(el, '::after').opacity === '1';
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      if (below !== (overflow && !atBottom)) out.push(`#${id} bottom scroll shadow ${below ? 'shown' : 'missing'} (overflow ${overflow})`);
      // No row taller than its visible content: a shown bar holds a shown panel (or the settings button)
      const shown = [...el.querySelectorAll('y11n-compare-panel')].some((p) => {
        const st = p.getAttribute('y11n-state') ?? '';
        return st.includes('attached') && !st.includes('empty');
      });
      if (!shown && !el.contains(document.getElementById('settings-btn'))) out.push(`#${id} is shown with no shown panel`);
    }
    // The Narrow header always shows one full control row
    if (regime === 'narrow') {
      const hdr = document.getElementById(document.documentElement.dataset['toolbar'] === 'responsive' ? 'bottom' : 'hdr')!;
      const first = hdr.querySelector('y11n-compare-panel')?.shadowRoot?.querySelector('.mode-group button');
      if (first && first.checkVisibility() && hdr.scrollTop === 0) {
        const b = first.getBoundingClientRect();
        const box = clientBox(hdr);
        if (b.bottom > box.bottom + 0.5) out.push(`first header control row cut: ${r2(b.bottom)} > ${r2(box.bottom)}`);
      }
    }

    // ---- Dead space (wide and narrow) ----
    if (regime !== 'reflow' && !opts.skipDeadSpace) {
      const rootBox = root.getBoundingClientRect();
      const inner = clientBox(root);
      // Below the stage shell: the next box inside .root, or .root's inner edge
      let nextTop = inner.bottom;
      let nextLeft = inner.right;
      for (const child of root.querySelectorAll<HTMLElement>(':scope > *, .workspace > *')) {
        if (child === shell || child.contains(shell) || !child.checkVisibility()) continue;
        const b = child.getBoundingClientRect();
        if (b.height === 0 || b.width === 0) continue;
        if (b.top >= shellBox.bottom - 1 && b.left < shellBox.right && b.right > shellBox.left) nextTop = Math.min(nextTop, b.top);
        if (b.left >= shellBox.right - 1 && b.top < shellBox.bottom && b.bottom > shellBox.top) nextLeft = Math.min(nextLeft, b.left);
      }
      if (nextTop - shellBox.bottom > 1) out.push(`dead space below the stage: ${r2(nextTop - shellBox.bottom)}px`);
      if (nextLeft - shellBox.right > 1) out.push(`dead space beside the stage: ${r2(nextLeft - shellBox.right)}px`);
      // .root to the next app row / column
      const rows = ['ftr', 'bottom', 'sheet'].map((id) => document.getElementById(id)!).filter((e) => e.checkVisibility());
      const rowTop = Math.min(vh, ...rows.map((e) => e.getBoundingClientRect().top).filter((t) => t >= rootBox.bottom - 1));
      if (rowTop - rootBox.bottom > 1) out.push(`dead space below the comparison: ${r2(rowTop - rootBox.bottom)}px`);
      const sep = document.getElementById('splitter')!;
      const colLeft = sep.checkVisibility() ? sep.getBoundingClientRect().left : vw;
      if (colLeft - rootBox.right > 1) out.push(`dead space beside the comparison: ${r2(colLeft - rootBox.right)}px`);
      const top = document.getElementById(document.documentElement.dataset['toolbar'] === 'responsive' && vw < 720 ? 'app' : 'hdr')!;
      const topEdge = top.id === 'app' ? 0 : top.getBoundingClientRect().bottom;
      if (top.checkVisibility() && rootBox.top - topEdge > 1) out.push(`dead space above the comparison: ${r2(rootBox.top - topEdge)}px`);
    }

    // ---- Side-by-Side: fits, and the regime the measured minimums allow ----
    const grid = s.querySelector<HTMLElement>('[data-ref="sbs-grid"]')!;
    if (rootOverflow && grid.checkVisibility() && grid.dataset['fits'] !== 'false' && !opts.allowRootScroll) {
      out.push('.root overflows while data-fits is not false');
    }
    if (opts.sbs !== false && grid.checkVisibility()) {
      const panes = [...grid.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden])')];
      if (panes.length >= 2) {
        if (grid.dataset['fits'] !== 'true' && !opts.allowRootScroll) out.push(`data-fits=${grid.dataset['fits']}`);
        const header = panes[0]!.querySelector<HTMLElement>('.sbs-pane-header')!;
        const H = header.getBoundingClientRect().height;
        const hs = getComputedStyle(header);
        const px = (v: string) => parseFloat(v) || 0;
        const chip = header.querySelector('.chip-index')!.getBoundingClientRect().width;
        const btn = Math.max(...panes.map((p) => p.querySelector('.sbs-pane-meta > button')!.getBoundingClientRect().width));
        const titleGap = px(getComputedStyle(header.querySelector('.sbs-pane-title')!).columnGap);
        const minW = Math.ceil(px(hs.paddingLeft) + px(hs.paddingRight) + px(hs.borderLeftWidth) + px(hs.borderRightWidth) + px(hs.columnGap) + chip + titleGap + btn);
        const viewport = s.querySelector<HTMLElement>('.stage-viewport')!;
        const bar = s.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!;
        const W = viewport.clientWidth;
        const Hs = shell.clientHeight - (bar.hidden ? 0 : bar.getBoundingClientRect().height);
        const n = panes.length;
        let regimeWanted: 'preferred' | 'hard' | 'none' = 'none';
        for (let cols = 1; cols <= n; cols++) {
          const rows = Math.ceil(n / cols);
          const pw = (W - 2 * (cols - 1)) / cols;
          const ph = (Hs - 2 * (rows - 1)) / rows;
          if (pw >= Math.max(140, minW) - 1e-6 && ph >= H + 48 - 1e-6) regimeWanted = 'preferred';
          else if (regimeWanted === 'none' && pw >= Math.max(120, minW) - 1e-6 && ph >= H + 12 - 1e-6) regimeWanted = 'hard';
        }
        if (regimeWanted === 'none' && !opts.allowRootScroll) out.push(`no Side-by-Side arrangement fits ${n} panes in ${W}×${r2(Hs)} (H ${H}, minW ${minW})`);
        for (const p of panes) {
          const b = p.getBoundingClientRect();
          const strip = b.height - p.querySelector<HTMLElement>('.sbs-pane-header')!.getBoundingClientRect().height;
          if (Math.abs(p.querySelector<HTMLElement>('.sbs-pane-header')!.getBoundingClientRect().height - H) > 0.5) out.push('pane headers differ in height');
          if (strip < 12 - 0.5 && !opts.allowRootScroll) out.push(`pane image strip ${r2(strip)} < 12`);
          if (regimeWanted === 'preferred' && (strip < 48 - 0.5 || b.width < 140 - 0.5)) {
            out.push(`preferred regime reachable but pane is ${r2(b.width)}×${r2(strip)} (strip)`);
            break;
          }
          const set = p.querySelector('.sbs-pane-meta > button')!.getBoundingClientRect();
          if (set.right > b.right + 0.5 || set.bottom > b.bottom + 0.5) out.push(`Set Base sticks out of pane ${p.dataset['paneIndex']}`);
        }
      }
    }

    // ---- Controls: occlusion probe, then programmatic-focus reachability ----
    const controls: HTMLElement[] = [];
    const collect = (r: ParentNode) => {
      for (const el of r.querySelectorAll<HTMLElement>('*')) {
        if (el.shadowRoot) collect(el.shadowRoot);
        if (!el.matches('button, select, input:not([type="hidden"]), textarea, a[href], [tabindex], summary')) continue;
        if (el.matches(':disabled') || el.tabIndex < 0) continue;
        if (el.closest('#settings')) continue;
        if (!el.checkVisibility({ visibilityProperty: true } as CheckVisibilityOptions) || isInert(el)) continue;
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        controls.push(el);
      }
    };
    collect(document.getElementById('app')!);

    if (opts.occlusion) {
      const inView = controls.filter((el) => {
        const b = el.getBoundingClientRect();
        const a = visibleArea(el);
        const cx = (b.left + b.right) / 2;
        const cy = (b.top + b.bottom) / 2;
        // A transparent native control under its drawn surrogate (the Wipe divider's handle) is skipped
        if (getComputedStyle(el).opacity === '0') return false;
        return cx > a.left + 1 && cx < a.right - 1 && cy > a.top + 1 && cy < a.bottom - 1 && el !== root && !el.classList.contains('bar');
      });
      const stride = Math.max(1, Math.ceil(inView.length / 30));
      for (let i = 0; i < inView.length; i += stride) {
        const el = inView[i]!;
        const b = el.getBoundingClientRect();
        const hit = deepHit((b.left + b.right) / 2, (b.top + b.bottom) / 2);
        if (!hit || !(hit === el || composedContains(el, hit))) out.push(`occluded: ${name(el)} under ${hit ? name(hit) : 'nothing'}`);
      }
    }

    if (opts.reach) {
      const scrolled = new Map<Element, [number, number]>();
      for (const el of controls) {
        for (const c of clippers(el)) if (!scrolled.has(c)) scrolled.set(c, [c.scrollTop, c.scrollLeft]);
        el.focus();
        if (deepActive() !== el) {
          out.push(`not focusable: ${name(el)}`);
          continue;
        }
        const b = el.getBoundingClientRect();
        const a = visibleArea(el);
        // Bigger than its scroller (e.g. the stage viewport): only its start must show
        const fitsW = b.width <= a.right - a.left + 1;
        const fitsH = b.height <= a.bottom - a.top + 1;
        if ((fitsW && (b.left < a.left - 1 || b.right > a.right + 1)) || (fitsH && (b.top < a.top - 1 || b.bottom > a.bottom + 1)) || b.right < a.left || b.bottom < a.top) {
          out.push(`not scrolled into view: ${name(el)} at ${r2(b.top)}–${r2(b.bottom)} in ${r2(a.top)}–${r2(a.bottom)}`);
        }
      }
      (deepActive() as HTMLElement | null)?.blur();
      for (const [c, [t, l]] of scrolled) {
        c.scrollTop = t;
        c.scrollLeft = l;
      }
    }
    return out.map((v) => `[${vw}×${vh} ${regime}] ${v}`);
  }, opts);
}

/** Asserts a clean step, with the size in the message */
export async function expectCleanStep(page: Page, opts: StepOptions = {}, label = ''): Promise<void> {
  const v = await checkStep(page, opts);
  expect(v, `${label}\n${v.join('\n')}`).toEqual([]);
}

/** The deepest focused element, described for Tab-order lists */
export interface FocusStop {
  /** Zone: a demo landmark/panel id, `cmp` for the comparison, or the element's id */
  zone: string;
  label: string;
  tag: string;
  id: string;
  /** Region class of the nearest region ancestor (toolbar, mode-bar, inspector, stage-shell, status-bar) */
  region: string;
}

export async function focusStop(page: Page): Promise<FocusStop> {
  return page.evaluate(() => {
    let el: Element | null = document.activeElement;
    let zone = '';
    let inShadow = false;
    while (el?.shadowRoot?.activeElement) {
      if (!inShadow) zone = el.localName === 'y11n-compare-panel' ? el.id : 'cmp';
      inShadow = true;
      el = el.shadowRoot.activeElement;
    }
    if (el && !inShadow) {
      if (el.closest('#settings-wrap')) zone = 'settings';
      else zone = el.id || el.localName;
    }
    let region = '';
    for (let n: Element | null = el; n && !region; n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host as Element | undefined) ?? null) {
      region = ['toolbar', 'mode-bar', 'inspector', 'stage-shell', 'status-bar'].find((c) => n!.classList.contains(c)) ?? '';
      if (n.localName === 'y11n-compare-panel' || n.localName === 'y11n-image-compare') break;
    }
    return {
      zone,
      label: el ? (el.getAttribute('aria-label') ?? (el.textContent ?? '').trim()).slice(0, 40) : '',
      tag: el?.localName ?? '',
      id: el?.id ?? '',
      region,
    };
  });
}

/** Presses Tab (or Shift+Tab) until `pred` holds for the focused element; returns the stops */
export async function tabUntil(
  page: Page,
  pred: (stop: FocusStop) => boolean,
  opts: { reverse?: boolean; max?: number } = {},
): Promise<FocusStop[]> {
  const stops: FocusStop[] = [];
  for (let i = 0; i < (opts.max ?? 150); i++) {
    await page.keyboard.press(opts.reverse ? 'Shift+Tab' : 'Tab');
    const stop = await focusStop(page);
    stops.push(stop);
    if (pred(stop)) return stops;
  }
  throw new Error(`tabUntil: not reached after ${stops.length} stops: ${stops.map((s) => `${s.zone}:${s.label}`).join(' | ')}`);
}

/** Zones in Tab order with consecutive repeats collapsed */
export const collapseZones = (stops: FocusStop[]): string[] =>
  stops.map((s) => s.zone).filter((z, i, a) => i === 0 || z !== a[i - 1]);
