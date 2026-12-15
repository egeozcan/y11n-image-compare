/**
 * App-shell demo (`layout.html`, plan §5): regions of a `layout="fill"` comparison placed in a
 * header, sidebar, footer and (below 720px wide) a bottom sheet with `<y11n-compare-panel>`.
 * Demo code only: nothing here is part of the library.
 */
import '../index';
import '../panel';
import type { Y11nImageCompare } from '../index';
import type { Y11nComparePanel } from '../panel';
import type { CompareImageInput, InspectorPlacement, ThemeMode } from '../types';
import { createSampleCardSvg, PRESET_SIX_IMAGES, PRESET_TWO_IMAGES } from './sample-images';

type RegionKey = 'toolbar' | 'controls' | 'inspector' | 'status';
type Where = 'header' | 'bottom' | 'sidebar' | 'footer' | 'sheet';
type ImageSet = 'default' | 'six' | 'mismatch' | 'animated' | 'one';

const params = new URLSearchParams(location.search);
const html = document.documentElement;
const $ = <T extends Element>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`layout demo: missing ${sel}`);
  return el;
};

// ---------- URL switches ----------

const responsiveToolbar = params.get('toolbar') === 'responsive';
const controlsInFooter = params.get('controls') === 'footer';
if (responsiveToolbar) html.dataset['toolbar'] = 'responsive';
if (params.get('shell') === 'flex') html.dataset['shell'] = 'flex';
if (params.get('stage-min') === 'default') html.dataset['stageMin'] = 'default';

const comparisons = {
  'cmp-a': $<Y11nImageCompare>('#cmp-a'),
  'cmp-b': $<Y11nImageCompare>('#cmp-b'),
};
type CompareId = keyof typeof comparisons;

const detach: Record<RegionKey, boolean> = {
  toolbar: params.get('toolbar') !== 'inplace',
  controls: params.get('controls') !== 'inplace',
  inspector: params.get('inspector') !== 'inplace',
  status: params.get('status') !== 'inplace',
};
let inPlaceView = params.get('view') === 'inplace';
let activeId: CompareId = params.get('compare') === 'logos' ? 'cmp-b' : 'cmp-a';

const panels: Array<{ el: Y11nComparePanel; key: RegionKey; where: Where }> = [
  { el: $('#p-hdr-toolbar'), key: 'toolbar', where: 'header' },
  { el: $('#p-bottom-toolbar'), key: 'toolbar', where: 'bottom' },
  { el: $('#p-side-controls'), key: 'controls', where: 'sidebar' },
  { el: $('#p-side-inspector'), key: 'inspector', where: 'sidebar' },
  { el: $('#p-ftr-status'), key: 'status', where: 'footer' },
  { el: $('#p-ftr-controls'), key: 'controls', where: 'footer' },
  { el: $('#p-sheet-status'), key: 'status', where: 'sheet' },
  { el: $('#p-sheet-controls'), key: 'controls', where: 'sheet' },
  { el: $('#p-sheet-inspector'), key: 'inspector', where: 'sheet' },
];

// ---------- Images ----------

function card(i: number, width: number, height: number, title: string): CompareImageInput {
  const hues = ['#38bdf8', '#f472b6', '#a3e635', '#fbbf24', '#c084fc', '#fb7185'];
  return {
    src: createSampleCardSvg({
      width,
      height,
      title,
      subtitle: `${width} × ${height} capture`,
      bgA: '#1e293b',
      bgB: i % 2 ? '#1e1b4b' : '#0f172a',
      accent: hues[i % hues.length]!,
      circleX: Math.round(width * (0.45 + 0.06 * i)),
      circleY: Math.round(height * 0.68),
      barWidth: Math.round((width - 192) * (0.3 + 0.1 * i)),
      badgeText: `CAPTURE ${i + 1}`,
    }),
    alt: `${title}, ${width} by ${height} pixels`,
    label: title,
  };
}

const MISMATCH_SIZES: Array<[number, number]> = [
  [800, 500],
  [600, 600],
  [960, 440],
  [700, 520],
  [640, 480],
  [900, 560],
];

function logo(i: number): CompareImageInput {
  const variants = [
    { name: 'Logo A · rounded', fg: '#2563eb', shape: '<rect x="70" y="70" width="260" height="260" rx="60"/>' },
    { name: 'Logo B · circle', fg: '#db2777', shape: '<circle cx="200" cy="200" r="135"/>' },
    { name: 'Logo C · diamond', fg: '#16a34a', shape: '<path d="M200 55 345 200 200 345 55 200z"/>' },
    { name: 'Logo D · hexagon', fg: '#ea580c', shape: '<path d="M200 60 322 130v140L200 340 78 270V130z"/>' },
    { name: 'Logo E · square', fg: '#7c3aed', shape: '<rect x="75" y="75" width="250" height="250"/>' },
    { name: 'Logo F · ring', fg: '#0891b2', shape: '<circle cx="200" cy="200" r="130" fill="none" stroke-width="44" stroke="currentColor"/>' },
  ];
  const v = variants[i % variants.length]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400" color="${v.fg}">
    <rect width="400" height="400" fill="#f8fafc"/>
    <g fill="${v.fg}">${v.shape}</g>
    <text x="200" y="215" font-family="system-ui, sans-serif" font-size="56" font-weight="800" text-anchor="middle" fill="#fff" stroke="#0f172a" stroke-width="2">Y11N</text>
  </svg>`;
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, alt: `${v.name} on a light background`, label: v.name };
}

function countParam(fallback: number): number {
  const n = Number(params.get('count'));
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : fallback;
}

function imagesFor(id: CompareId, set: ImageSet): CompareImageInput[] {
  const logos = id === 'cmp-b';
  switch (set) {
    case 'six':
      return logos ? Array.from({ length: 6 }, (_, i) => logo(i)) : PRESET_SIX_IMAGES.slice();
    case 'mismatch':
      return Array.from({ length: countParam(2) }, (_, i) => {
        const [w, h] = MISMATCH_SIZES[i]!;
        return card(i, w, h, `Capture ${i + 1}`);
      });
    case 'animated':
      return (logos ? [logo(0), logo(1)] : PRESET_TWO_IMAGES).map((img) => ({ ...img, animated: true }));
    case 'one':
      return [logos ? logo(0) : PRESET_TWO_IMAGES[0]!];
    default: {
      const n = countParam(2);
      if (logos) return Array.from({ length: n }, (_, i) => logo(i));
      return n === 2 ? PRESET_TWO_IMAGES.slice() : PRESET_SIX_IMAGES.slice(0, n);
    }
  }
}

const imageSetParam = params.get('images');
let imageSet: ImageSet = (['default', 'six', 'mismatch', 'animated', 'one'] as const).includes(imageSetParam as ImageSet)
  ? (imageSetParam as ImageSet)
  : 'default';

function loadImages(): void {
  for (const id of Object.keys(comparisons) as CompareId[]) {
    comparisons[id].images = imagesFor(id, id === activeId ? imageSet : 'default');
  }
}

// ---------- Region placement: one matchMedia listener switches the `inactive` sets ----------

const wideQuery = matchMedia('(min-width: 720px)');

function wantedActive(where: Where, key: RegionKey): boolean {
  if (inPlaceView || !detach[key]) return false;
  const wide = wideQuery.matches;
  switch (where) {
    case 'header':
      return key === 'toolbar' && (wide || !responsiveToolbar);
    case 'bottom':
      return key === 'toolbar' && !wide && responsiveToolbar;
    case 'sidebar':
      return wide && (key === 'inspector' || (key === 'controls' && !controlsInFooter));
    case 'footer':
      return wide && (key === 'status' || (key === 'controls' && controlsInFooter));
    case 'sheet':
      return !wide;
  }
}

/** Appends `node` to `parent`, keeping focus on a focused descendant (moveBefore where supported) */
function moveKeepingFocus(node: Element, parent: Element): void {
  const active = document.activeElement;
  const had = active instanceof HTMLElement && node.contains(active) ? active : null;
  const p = parent as Element & { moveBefore?: (n: Node, ref: Node | null) => void };
  try {
    if (typeof p.moveBefore === 'function') p.moveBefore(node, null);
    else parent.append(node);
  } catch {
    parent.append(node);
  }
  if (had && document.activeElement !== had) had.focus({ preventScroll: true });
}

/**
 * One task: shows the incoming containers, sets `inactive` on the panels going away, clears it on
 * those coming in, then hides the outgoing containers. A region moves into a rendered container,
 * so a focused control in it keeps focus.
 */
function applyPlacement(): void {
  const width = wideQuery.matches ? 'wide' : 'narrow';
  if (html.dataset['width'] !== width) html.dataset['width'] = 'both';
  const next = panels.map((p) => wantedActive(p.where, p.key));
  panels.forEach((p, i) => {
    if (!next[i]) p.el.inactive = true;
  });
  panels.forEach((p, i) => {
    if (next[i]) p.el.inactive = false;
  });
  // The Demo settings button goes with the toolbar (bottom bar in the responsive variant)
  const wrap = $('#settings-wrap');
  const row = !wideQuery.matches && responsiveToolbar ? $('#bottom-row') : $('#hdr-row');
  if (wrap.parentElement !== row) moveKeepingFocus(wrap, row);
  // The outgoing containers hide only now, after the regions moved (CSS keys off data-width)
  html.dataset['width'] = width;
  queueMicrotask(updateScrollers);
}

wideQuery.addEventListener('change', applyPlacement);

// ---------- Comparison switch (retargets every panel) ----------

function showComparison(id: CompareId): void {
  activeId = id;
  const target = comparisons[id];
  target.hidden = false;
  for (const p of panels) p.el.target = target;
  for (const [other, el] of Object.entries(comparisons)) if (other !== id) el.hidden = true;
  loadImages();
}

// ---------- Theme and placement ----------

function setTheme(theme: ThemeMode): void {
  for (const el of Object.values(comparisons)) el.theme = theme;
  html.style.colorScheme = theme === 'auto' ? '' : theme;
}

function setPlacement(value: InspectorPlacement): void {
  for (const el of Object.values(comparisons)) el.inspectorPlacement = value;
}

// ---------- Measured bar heights (feed the CSS caps) ----------

const hdr = $<HTMLElement>('#hdr');
const ftr = $<HTMLElement>('#ftr');
const bottom = $<HTMLElement>('#bottom');
const sheet = $<HTMLElement>('#sheet');
const sidebar = $<HTMLElement>('#sidebar');
const sheetToggle = $<HTMLButtonElement>('#sheet-toggle');

function writeBarHeights(): void {
  const h = (el: HTMLElement) => (el.checkVisibility() ? el.getBoundingClientRect().height : 0);
  const topBar = responsiveToolbar && !wideQuery.matches ? bottom : hdr;
  html.style.setProperty('--hdr-h', `${h(topBar)}px`);
  html.style.setProperty('--ftr-h', `${h(ftr)}px`);
  // The Expand toggle only shows when expanding adds ≥ 40px over the collapsed 18dvh
  const vh = innerHeight;
  const expanded = Math.max(0.18 * vh, Math.min(0.6 * vh, vh - h(topBar) - 205));
  sheetToggle.hidden = expanded - 0.18 * vh < 40;
  if (sheetToggle.hidden && sheet.hasAttribute('data-expanded')) setSheetExpanded(false);
}

function setSheetExpanded(on: boolean): void {
  sheet.toggleAttribute('data-expanded', on);
  sheetToggle.setAttribute('aria-expanded', String(on));
}

sheetToggle.addEventListener('click', () => setSheetExpanded(!sheet.hasAttribute('data-expanded')));

// ---------- Scrollers: affordance shadows, and a tab stop whenever one overflows ----------

const scrollers = [hdr, sidebar, ftr, bottom, sheet];

function updateScroller(el: HTMLElement): void {
  const overflow = el.scrollHeight > el.clientHeight + 1;
  el.toggleAttribute('data-more-above', overflow && el.scrollTop > 1);
  el.toggleAttribute('data-more-below', overflow && el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  if (overflow) {
    // Static text after the last control (e.g. the inspector summary) needs keyboard scrolling
    if (el.getAttribute('tabindex') !== '0') el.setAttribute('tabindex', '0');
  } else if (el.hasAttribute('tabindex') && document.activeElement !== el) {
    el.removeAttribute('tabindex');
  }
}

function updateScrollers(): void {
  for (const el of scrollers) updateScroller(el);
}

for (const el of scrollers) {
  el.addEventListener('scroll', () => updateScroller(el), { passive: true });
  // Removal waits for blur: removing the tabindex from the focused element would drop focus
  el.addEventListener('blur', () => updateScroller(el));
}

let measureQueued = false;
function scheduleMeasure(): void {
  if (measureQueued) return;
  measureQueued = true;
  requestAnimationFrame(() => {
    measureQueued = false;
    writeBarHeights();
    clampSidebar();
    updateScrollers();
    updateFitHint();
  });
}

const ro = new ResizeObserver(scheduleMeasure);
for (const el of scrollers) {
  ro.observe(el);
  if (el.firstElementChild) ro.observe(el.firstElementChild);
}
for (const s of document.querySelectorAll('.stack, .bar-row')) ro.observe(s);
addEventListener('resize', scheduleMeasure);

// ---------- Splitter (and the Sidebar width radio group, its single-pointer alternative) ----------

const splitter = $<HTMLElement>('#splitter');
const SIDEBAR_MIN = 240;
const COMPARISON_MIN = 400;
let sidebarWidth = 320;

function sidebarMax(): number {
  return Math.max(SIDEBAR_MIN, innerWidth - splitter.getBoundingClientRect().width - COMPARISON_MIN || innerWidth - 16 - COMPARISON_MIN);
}

function setSidebarWidth(px: number): void {
  sidebarWidth = Math.round(px);
  clampSidebar();
}

function clampSidebar(): void {
  const max = Math.max(SIDEBAR_MIN, innerWidth - 16 - COMPARISON_MIN);
  const w = Math.min(Math.max(sidebarWidth, SIDEBAR_MIN), max);
  html.style.setProperty('--sidebar-w', `${w}px`);
  splitter.setAttribute('aria-valuemin', String(SIDEBAR_MIN));
  splitter.setAttribute('aria-valuemax', String(max));
  splitter.setAttribute('aria-valuenow', String(w));
  splitter.setAttribute('aria-valuetext', `Sidebar ${w} pixels wide`);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="sidebar-w"]')) r.checked = Number(r.value) === w;
}

function currentWidth(): number {
  return Number(splitter.getAttribute('aria-valuenow')) || sidebarWidth;
}

splitter.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 64 : 16;
  let next: number | null = null;
  // The sidebar is at the inline end: moving the separator left widens it
  const sign = getComputedStyle(splitter).direction === 'rtl' ? -1 : 1;
  if (e.key === 'ArrowLeft') next = currentWidth() + sign * step;
  else if (e.key === 'ArrowRight') next = currentWidth() - sign * step;
  else if (e.key === 'Home') next = SIDEBAR_MIN;
  else if (e.key === 'End') next = sidebarMax();
  if (next === null) return;
  e.preventDefault();
  setSidebarWidth(next);
});

splitter.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  splitter.setPointerCapture(e.pointerId);
  const startX = e.clientX;
  const startW = currentWidth();
  const move = (ev: PointerEvent) => setSidebarWidth(startW + (startX - ev.clientX));
  const end = () => {
    splitter.removeEventListener('pointermove', move);
    splitter.removeEventListener('pointerup', end);
    splitter.removeEventListener('pointercancel', end);
    splitter.removeEventListener('lostpointercapture', end);
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', end);
  splitter.addEventListener('pointercancel', end);
  splitter.addEventListener('lostpointercapture', end);
});

// ---------- 6-pane hint (Side-by-Side in the hard-minimum regime) ----------

const hints = [...document.querySelectorAll<HTMLElement>('.fit-hint')];

function updateFitHint(): void {
  const cmp = comparisons[activeId];
  const s = cmp.shadowRoot;
  let text = '';
  if (s && cmp.mode === 'side-by-side') {
    const grid = s.querySelector<HTMLElement>('[data-ref="sbs-grid"]');
    const panes = [...s.querySelectorAll<HTMLElement>('.sbs-pane:not([hidden])')];
    if (grid && !grid.hidden && panes.length >= 2) {
      const tight = panes.some((p) => {
        const header = p.querySelector<HTMLElement>('.sbs-pane-header');
        const strip = p.getBoundingClientRect().height - (header?.getBoundingClientRect().height ?? 0);
        return strip < 48 || p.getBoundingClientRect().width < 140;
      });
      if (tight || grid.dataset['fits'] === 'false') {
        text = `Too small for ${panes.length} side-by-side images — try Toggle`;
      }
    }
  }
  for (const h of hints) {
    if (h.textContent !== text) h.textContent = text;
    h.hidden = text === '';
  }
}

for (const el of Object.values(comparisons)) {
  el.addEventListener('y11n-mode-change', scheduleMeasure);
  el.addEventListener('y11n-view-change', scheduleMeasure);
}

// ---------- Demo settings disclosure ----------

const settingsBtn = $<HTMLButtonElement>('#settings-btn');
const settings = $<HTMLElement>('#settings');

function setSettingsOpen(open: boolean, returnFocus = false): void {
  settings.hidden = !open;
  settingsBtn.setAttribute('aria-expanded', String(open));
  if (open) settings.querySelector<HTMLElement>('input, select, button')?.focus();
  else if (returnFocus) settingsBtn.focus();
}

settingsBtn.addEventListener('click', () => setSettingsOpen(settings.hidden));
$('#settings-close').addEventListener('click', () => setSettingsOpen(false, true));
// Escape closes from anywhere (WebKit does not focus a clicked radio, so focus may be on <body>);
// focus returns to the button unless the user had moved it elsewhere on the page
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || settings.hidden) return;
  const active = document.activeElement;
  const inside = active === null || active === document.body || settings.contains(active) || active === settingsBtn;
  e.preventDefault();
  setSettingsOpen(false, inside);
});
document.addEventListener('pointerdown', (e) => {
  if (!settings.hidden && !e.composedPath().some((n) => n === settings || n === settingsBtn)) setSettingsOpen(false);
});

for (const r of document.querySelectorAll<HTMLInputElement>('input[name="view"]')) {
  r.checked = (r.value === 'inplace') === inPlaceView;
  r.addEventListener('change', () => {
    inPlaceView = r.value === 'inplace' && r.checked;
    applyPlacement();
  });
}

const compareSelect = $<HTMLSelectElement>('#set-compare');
compareSelect.value = activeId;
compareSelect.addEventListener('change', () => showComparison(compareSelect.value as CompareId));

const imagesSelect = $<HTMLSelectElement>('#set-images');
imagesSelect.value = imageSet === 'one' ? 'default' : imageSet;
imagesSelect.addEventListener('change', () => {
  imageSet = imagesSelect.value as ImageSet;
  comparisons[activeId].images = imagesFor(activeId, imageSet);
});

const themeSelect = $<HTMLSelectElement>('#set-theme');
const themeParam = params.get('theme');
if (themeParam === 'light' || themeParam === 'dark') {
  themeSelect.value = themeParam;
  setTheme(themeParam);
}
themeSelect.addEventListener('change', () => setTheme(themeSelect.value as ThemeMode));

const placementSelect = $<HTMLSelectElement>('#set-placement');
placementSelect.addEventListener('change', () => setPlacement(placementSelect.value as InspectorPlacement));

for (const box of document.querySelectorAll<HTMLInputElement>('input[data-detach]')) {
  const key = box.dataset['detach'] as RegionKey;
  box.checked = detach[key];
  box.addEventListener('change', () => {
    detach[key] = box.checked;
    applyPlacement();
  });
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name="sidebar-w"]')) {
  r.addEventListener('change', () => {
    if (r.checked) setSidebarWidth(Number(r.value));
  });
}

// ---------- Start ----------

for (const p of panels) p.el.target = comparisons[activeId];
comparisons[activeId].hidden = false;
for (const [id, el] of Object.entries(comparisons)) if (id !== activeId) el.hidden = true;
loadImages();
applyPlacement();
clampSidebar();
scheduleMeasure();

/** For the E2E specs: the demo's state and its switches */
(window as unknown as { layoutDemo: unknown }).layoutDemo = {
  ready: true,
  comparisons,
  panels: panels.map((p) => p.el),
  applyPlacement,
  setSidebarWidth,
  showComparison,
  setTheme,
};
