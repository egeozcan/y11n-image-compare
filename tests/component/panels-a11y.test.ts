/**
 * Milestone 3b (flexible-layout plan §3.5–§3.8, §6): accessibility details of detached regions
 * (prefixed names, the status bar group, the cross-root IDREF rule, announcements, the inspector
 * summary, `lang` mirroring), the hidden / inert target, the microtask-deferred invalid-input
 * error of a detached field, and edge cases 11, 19, 21, 23, 33 and 35. happy-dom has no
 * `moveBefore`, so every move takes the `insertBefore` + re-focus path.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { defineY11nImageCompare, type PanelRegion, type Y11nImageCompare } from '../../src/index';
import { defineY11nComparePanel, type Y11nComparePanel } from '../../src/panel';
import { STYLE_RECOMPUTES_KEY } from '../../src/component/panel-protocol';

const activeElementGetter = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'activeElement')!.get!;
beforeAll(() => {
  defineY11nImageCompare();
  defineY11nComparePanel();
  // happy-dom 17.6 throws from `shadowRoot.activeElement` when focus is in another shadow root
  Object.defineProperty(ShadowRoot.prototype, 'activeElement', {
    configurable: true,
    get(this: ShadowRoot) {
      try {
        return activeElementGetter.call(this);
      } catch {
        return null;
      }
    },
  });
});
afterAll(() => {
  Object.defineProperty(ShadowRoot.prototype, 'activeElement', { configurable: true, get: activeElementGetter });
});

afterEach(() => {
  vi.useRealTimers();
  (document.activeElement as HTMLElement | null)?.blur?.();
  for (const el of document.body.querySelectorAll('*')) {
    (el.shadowRoot?.activeElement as HTMLElement | null | undefined)?.blur();
  }
  document.body.innerHTML = '';
});

const svg = (fill: string, w = 40, h = 30) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`)}`;
const IMAGES = [
  { src: svg('blue'), alt: 'First', label: 'A' },
  { src: svg('red'), alt: 'Second', label: 'B' },
];

const SELECTOR: Record<PanelRegion, string> = {
  toolbar: '.toolbar',
  'mode-switcher': '.mode-group',
  'view-controls': '.toolbar > .toolbar-section',
  controls: '[data-ref="mode-bar"]',
  inspector: '#y11n-inspector',
  'status-bar': '.status-bar',
};
const ORIGINAL_NAMES: Record<PanelRegion, string | null> = {
  toolbar: 'Comparison controls',
  'mode-switcher': 'Comparison mode',
  'view-controls': 'Zoom and view controls',
  controls: 'Mode options',
  inspector: 'Transform and alignment settings',
  'status-bar': null,
};

const microtasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
/** happy-dom delivers MutationObserver records in a task */
const settle = async () => {
  await new Promise<void>((r) => setTimeout(r, 0));
  await microtasks();
};

function compare(id = 'cmp', attrs: Record<string, string> = {}, parent: ParentNode = document.body): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  el.id = id;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  el.images = IMAGES;
  return el;
}

function panel(region: string, attrs: Record<string, string> = {}, parent: ParentNode = document.body): Y11nComparePanel {
  const el = document.createElement('y11n-compare-panel') as Y11nComparePanel;
  el.setAttribute('region', region);
  if (!('for' in attrs)) el.setAttribute('for', 'cmp');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  return el;
}

const node = (cmp: Y11nImageCompare, region: PanelRegion) => {
  // Wherever the region lives now: the main root or a panel frame
  const inMain = cmp.shadowRoot!.querySelector<HTMLElement>(SELECTOR[region]);
  if (inMain) return inMain;
  for (const p of document.querySelectorAll('y11n-compare-panel')) {
    const found = p.shadowRoot!.querySelector<HTMLElement>(SELECTOR[region === 'view-controls' ? 'view-controls' : region])
      ?? (region === 'view-controls' ? p.shadowRoot!.querySelector<HTMLElement>('.root.panel > .toolbar-section') : null);
    if (found) return found;
  }
  throw new Error(`no ${region}`);
};
const frame = (p: Y11nComparePanel) => p.shadowRoot!.querySelector<HTMLElement>('.root.panel')!;
const tokens = (p: Y11nComparePanel) => (p.getAttribute('y11n-state') ?? '').split(/\s+/).filter(Boolean);
const announcer = (cmp: Y11nImageCompare) => cmp.shadowRoot!.querySelector<HTMLElement>('[data-ref="live-announcer"]')!;
const inspectorBtn = (cmp: Y11nImageCompare, root: ParentNode = cmp.shadowRoot!) =>
  root.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;

/** Live-announcer text after the debounce (fake timers must be on) */
function flushAnnouncements(): void {
  vi.advanceTimersByTime(400);
}

describe('prefixed region names (§3.8)', () => {
  for (const region of Object.keys(SELECTOR) as PanelRegion[]) {
    it(`"${region}" is named after its comparison while detached and gets its own name back on release`, async () => {
      const cmp = compare('cmp', { label: 'Homepage redesign' });
      const el = node(cmp, region);
      expect(el.getAttribute('aria-label')).toBe(ORIGINAL_NAMES[region]);
      const p = panel(region);
      const original = ORIGINAL_NAMES[region] ?? 'Status';
      expect(el.getAttribute('aria-label')).toBe(`Homepage redesign: ${original}`);
      if (region === 'status-bar') expect(el.getAttribute('role')).toBe('group');
      p.remove();
      await microtasks();
      expect(el.getRootNode()).toBe(cmp.shadowRoot);
      expect(el.getAttribute('aria-label')).toBe(ORIGINAL_NAMES[region]);
      if (region === 'status-bar') expect(el.hasAttribute('role')).toBe(false);
    });
  }

  it('only the outermost detached element is prefixed (a detached toolbar keeps its groups\' names)', () => {
    const cmp = compare('cmp', { label: 'Logo variants' });
    const toolbar = node(cmp, 'toolbar');
    const group = node(cmp, 'mode-switcher');
    panel('toolbar');
    expect(toolbar.getAttribute('aria-label')).toBe('Logo variants: Comparison controls');
    expect(group.getAttribute('aria-label')).toBe('Comparison mode');
    // A group detached on its own is outermost in its panel
    panel('mode-switcher');
    expect(group.getAttribute('aria-label')).toBe('Logo variants: Comparison mode');
  });

  it('an empty or whitespace label falls back to the default prefix (never a leading ": ")', () => {
    const cmp = compare('cmp', { label: '   ' });
    const bar = node(cmp, 'controls');
    panel('controls');
    expect(bar.getAttribute('aria-label')).toBe('Image comparison: Mode options');
  });

  it('follows label changes, and is not rewritten by ordinary renders', async () => {
    const cmp = compare('cmp', { label: 'One' });
    const bar = node(cmp, 'controls');
    panel('controls');
    const writes: string[] = [];
    const mo = new MutationObserver((records) => {
      for (const r of records) writes.push(r.attributeName ?? '');
    });
    mo.observe(bar, { attributes: true, attributeFilter: ['aria-label', 'role'] });
    // Renders: mode, zoom and labels changes
    cmp.mode = 'fade';
    cmp.mode = 'wipe';
    cmp.setAttribute('zoom', '2');
    await microtasks();
    expect(mo.takeRecords().length + writes.length).toBe(0);
    cmp.setAttribute('label', 'Two');
    await microtasks();
    expect(bar.getAttribute('aria-label')).toBe('Two: Mode options');
    mo.disconnect();
  });

  it('a region handed from one panel to another stays prefixed', () => {
    const cmp = compare('cmp', { label: 'Hand' });
    const bar = node(cmp, 'status-bar');
    const a = panel('status-bar');
    panel('status-bar');
    a.inactive = true;
    expect(bar.getAttribute('aria-label')).toBe('Hand: Status');
    expect(bar.getAttribute('role')).toBe('group');
  });
});

describe('cross-root IDREF rule (§3.8)', () => {
  const cases: Array<[string, PanelRegion[], boolean]> = [
    ['all in place', [], true],
    ['inspector detached', ['inspector'], false],
    ['toolbar detached, inspector in place', ['toolbar'], false],
    ['view-controls detached, inspector in place', ['view-controls'], false],
    ['mode-switcher detached (button and inspector still together)', ['mode-switcher'], true],
    ['controls and status detached', ['controls', 'status-bar'], true],
  ];
  for (const [name, regions, expected] of cases) {
    it(`${name}: aria-controls ${expected ? 'kept' : 'removed'}; aria-expanded stays`, async () => {
      const cmp = compare();
      const btn = inspectorBtn(cmp);
      const panels = regions.map((r) => panel(r));
      expect(btn.hasAttribute('aria-controls')).toBe(expected);
      if (expected) expect(btn.getAttribute('aria-controls')).toBe('y11n-inspector');
      expect(btn.hasAttribute('aria-expanded')).toBe(true);
      // Every IDREF in every root resolves inside its own root
      const roots: ShadowRoot[] = [cmp.shadowRoot!, ...panels.map((p) => p.shadowRoot!)];
      for (const root of roots) {
        for (const el of root.querySelectorAll('[aria-controls], [aria-describedby], [aria-labelledby]')) {
          for (const attr of ['aria-controls', 'aria-describedby', 'aria-labelledby']) {
            for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) {
              expect(root.getElementById(id), `${attr}="${id}"`).not.toBeNull();
            }
          }
        }
      }
      for (const p of panels) p.remove();
      await microtasks();
      expect(btn.getAttribute('aria-controls')).toBe('y11n-inspector');
    });
  }
});

describe('announcements across roots (§3.8)', () => {
  it('Transform and Align opened from a detached toolbar says where it opened; in place says nothing new', () => {
    vi.useFakeTimers();
    const cmp = compare();
    // In place: no announcement (unchanged)
    inspectorBtn(cmp).click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).toBe('');
    inspectorBtn(cmp).click();
    flushAnnouncements();

    const p = panel('toolbar');
    const btn = inspectorBtn(cmp, p.shadowRoot!);
    btn.click();
    flushAnnouncements();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    // happy-dom has no layout: the inspector is not beside the stage
    expect(announcer(cmp).textContent).toBe('Transform and Align opened below the image');
  });

  it('a mode change names where the options are when the mode bar is in another root; in place it does not', () => {
    vi.useFakeTimers();
    const cmp = compare('cmp', { label: 'Homepage redesign' });
    const fadeIn = (root: ParentNode) => root.querySelector<HTMLButtonElement>('[data-mode="fade"]')!;
    const wipeIn = (root: ParentNode) => root.querySelector<HTMLButtonElement>('[data-mode="wipe"]')!;
    fadeIn(cmp.shadowRoot!).click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).toBe('Mode switched to fade');

    // Controls detached, mode buttons in place: suffix with the real prefixed name
    const controls = panel('controls');
    wipeIn(cmp.shadowRoot!).click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).toBe('Mode switched to wipe. Options in Homepage redesign: Mode options.');

    // Mode buttons and the mode bar in different panels: still elsewhere
    const modes = panel('mode-switcher');
    fadeIn(modes.shadowRoot!).click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).toBe('Mode switched to fade. Options in Homepage redesign: Mode options.');

    // Mode buttons detached, mode bar in place: the controls region is not detached, no suffix
    controls.inactive = true;
    wipeIn(modes.shadowRoot!).click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).toBe('Mode switched to wipe');
  });

  it('the inspector summary shows only while detached; a flip from a user action there is announced, edits are not', () => {
    vi.useFakeTimers();
    const cmp = compare();
    const summary = cmp.shadowRoot!.querySelector<HTMLElement>('[part~="inspector-summary"]')!;
    expect(summary.hidden).toBe(true);
    expect(summary.textContent).toBe('');
    const p = panel('inspector');
    expect(summary.hidden).toBe(false);
    expect(summary.getRootNode()).toBe(p.shadowRoot);
    expect(summary.textContent).toBe('No transforms applied');

    const plus = p.shadowRoot!.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!;
    plus.focus();
    plus.click();
    expect(summary.textContent).toBe('Transforms applied');
    flushAnnouncements();
    expect(announcer(cmp).textContent).toContain('Transforms applied');

    // A second edit does not flip: no summary announcement
    plus.click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).not.toContain('Transforms applied');

    const reset = p.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="reset-offsets"]')!;
    reset.focus();
    reset.click();
    expect(summary.textContent).toBe('No transforms applied');
    flushAnnouncements();
    expect(announcer(cmp).textContent).toContain('No transforms applied');

    // Released: hidden again, nothing announced for in-place flips
    p.inactive = true;
    expect(summary.hidden).toBe(true);
  });

  it('in place, a transform flip announces nothing new', () => {
    vi.useFakeTimers();
    const cmp = compare();
    inspectorBtn(cmp).click();
    const plus = cmp.shadowRoot!.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!;
    plus.focus();
    plus.click();
    flushAnnouncements();
    expect(announcer(cmp).textContent).not.toContain('Transforms applied');
  });
});

describe('language and direction of panel frames', () => {
  it('mirror the comparison (nearest lang ancestor), follow changes, and update when retargeted', async () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('lang', 'de');
    document.body.append(wrap);
    compare('cmp', {}, wrap);
    const p = panel('controls');
    expect(frame(p).getAttribute('lang')).toBe('de');
    wrap.setAttribute('lang', 'fr');
    await settle();
    expect(frame(p).getAttribute('lang')).toBe('fr');
    const other = compare('other');
    p.htmlFor = 'other';
    expect(other.detachedRegions).toEqual(['controls']);
    expect(frame(p).hasAttribute('lang')).toBe(false);
  });
});

describe('hidden or inert target (§3.5, edge case 33)', () => {
  it('target hidden → panels empty; inert → frames inert; cleared when the attributes go', async () => {
    const cmp = compare();
    const a = panel('toolbar');
    const b = panel('inspector');
    cmp.hidden = true;
    await settle();
    expect(tokens(a)).toContain('empty');
    expect(tokens(b)).toContain('empty');
    cmp.hidden = false;
    // Un-hiding converges on the comparison's next render (RegionHost.syncAfterRender), not a fixed tick
    await vi.waitFor(() => {
      expect(tokens(a)).not.toContain('empty');
      expect(tokens(b)).not.toContain('empty');
    });
    cmp.toggleAttribute('inert', true);
    await settle();
    expect(frame(a).hasAttribute('inert')).toBe(true);
    expect(frame(b).hasAttribute('inert')).toBe(true);
    // A panel attaching while the target is inert starts inert
    const c = panel('status-bar');
    expect(frame(c).hasAttribute('inert')).toBe(true);
    cmp.toggleAttribute('inert', false);
    await settle();
    for (const p of [a, b, c]) expect(frame(p).hasAttribute('inert')).toBe(false);
  });

  it('a hidden target starts its new panels empty, never momentarily visible', () => {
    const cmp = compare();
    cmp.hidden = true;
    const states: string[] = [];
    const p = document.createElement('y11n-compare-panel');
    p.setAttribute('region', 'controls');
    p.setAttribute('for', 'cmp');
    new MutationObserver(() => states.push(p.getAttribute('y11n-state') ?? '')).observe(p, { attributeFilter: ['y11n-state'] });
    document.body.append(p);
    expect(tokens(p as Y11nComparePanel)).toEqual(['attached', 'empty']);
  });
});

describe('invalid offset draft in a detached inspector (§3.6)', () => {
  const offsetX = (p: Y11nComparePanel) => p.shadowRoot!.querySelector<HTMLInputElement>('[data-ref="offset-x"]')
    ?? p.shadowRoot!.querySelector<HTMLInputElement>('#y11n-offset-x')!;
  const errorEl = (root: ParentNode) => root.querySelector<HTMLElement>('[data-ref="offset-error"]')!;

  it('leaving the field (blur) raises the error a microtask later, not synchronously', async () => {
    const cmp = compare();
    const p = panel('inspector');
    const input = offsetX(p);
    input.focus();
    input.value = '';
    input.blur();
    expect(errorEl(p.shadowRoot!).hidden).toBe(true);
    await microtasks();
    expect(errorEl(p.shadowRoot!).hidden).toBe(false);
    expect(cmp.detachedRegions).toEqual(['inspector']);
  });

  it('the app removes the panel while the field has an invalid draft: no error (the draft is discarded)', async () => {
    const cmp = compare();
    const p = panel('inspector');
    const input = offsetX(p);
    const warnings: unknown[] = [];
    cmp.addEventListener('y11n-transform-change', (e) => warnings.push(e));
    input.focus();
    input.value = '';
    // Chromium blurs (and may fire change) during removal while the field still reports connected
    input.dispatchEvent(new Event('change'));
    input.blur();
    p.remove();
    await microtasks();
    const home = cmp.shadowRoot!;
    expect(input.getRootNode()).toBe(home);
    expect(errorEl(home).hidden).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('refocused within the task: no error', async () => {
    compare();
    const p = panel('inspector');
    const input = offsetX(p);
    input.focus();
    input.value = '';
    input.blur();
    input.focus();
    await microtasks();
    expect(errorEl(p.shadowRoot!).hidden).toBe(true);
  });

  it('in place the error is raised synchronously, exactly as before', () => {
    const cmp = compare();
    inspectorBtn(cmp).click();
    const root = cmp.shadowRoot!;
    const input = root.querySelector<HTMLInputElement>('[data-ref="offset-x"]') ?? root.querySelector<HTMLInputElement>('#y11n-offset-x')!;
    input.focus();
    input.value = '';
    input.blur();
    expect(errorEl(root).hidden).toBe(false);
  });

  it('a committed change (Enter) in a detached field applies a microtask later while focus stays (edge case 11)', async () => {
    const cmp = compare();
    const p = panel('inspector');
    const input = offsetX(p);
    const changes: unknown[] = [];
    cmp.addEventListener('y11n-transform-change', (e) => changes.push((e as CustomEvent).detail));
    input.focus();
    input.value = '12';
    input.dispatchEvent(new Event('change'));
    await microtasks();
    expect(changes.length).toBe(1);
    expect(p.shadowRoot!.activeElement).toBe(input);
    expect(input.value).toBe('12');
  });
});

describe('focus when the inspector returns under no-toolbar (edge case 19)', () => {
  it('released with focus inside while the in-place inspector is unavailable → a usable control, not <body>', () => {
    const cmp = compare('cmp', { 'no-toolbar': '' });
    const p = panel('inspector');
    const anchor = p.shadowRoot!.querySelector<HTMLButtonElement>('[data-anchor="top-left"]')!;
    anchor.focus();
    p.inactive = true;
    const active = cmp.shadowRoot!.activeElement as HTMLElement | null;
    expect(active).not.toBeNull();
    expect(active!.closest('[hidden]')).toBeNull();
    expect(active).not.toBe(anchor);
  });
});

describe('direct handover (edge case 35)', () => {
  it('a region moves straight from the old panel to the waiting one: one removal, one insertion, never home', async () => {
    const cmp = compare();
    const bar = node(cmp, 'controls');
    const a = panel('controls');
    const b = panel('controls');
    const moves: string[] = [];
    const watch = (target: Node, name: string) =>
      new MutationObserver((records) => {
        for (const r of records) {
          if ([...r.removedNodes].includes(bar)) moves.push(`-${name}`);
          if ([...r.addedNodes].includes(bar)) moves.push(`+${name}`);
        }
      }).observe(target, { childList: true, subtree: true });
    watch(cmp.shadowRoot!, 'home');
    watch(a.shadowRoot!, 'a');
    watch(b.shadowRoot!, 'b');
    a.inactive = true;
    await settle();
    expect(moves).toEqual(['-a', '+b']);
    expect(bar.parentElement).toBe(frame(b));
  });
});

describe('styles of attached panels without adoptedStyleSheets (edge case 21)', () => {
  it('nonce and style-href changes restyle attached panels; the carried-over sheet stays last', () => {
    // No constructable stylesheets: the <style nonce> / <link> fallback
    const descriptor = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets')!;
    delete (ShadowRoot.prototype as unknown as Record<string, unknown>)['adoptedStyleSheets'];
    onTestFinished(() => {
      Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', descriptor);
    });
    const cmp = compare('cmp', { nonce: 'n1', style: '--y11n-accent: rgb(1, 2, 3)' });
    const p = panel('toolbar');
    const root = p.shadowRoot!;
    const styled = () => root.querySelector('style[data-y11n-styles], link[data-y11n-styles]');
    expect(styled()).not.toBeNull();
    cmp.setAttribute('style-href', 'data:text/css,');
    expect(root.querySelector('link[data-y11n-styles]')?.getAttribute('href')).toBe('data:text/css,');
    cmp.removeAttribute('style-href');
    cmp.setAttribute('nonce', 'n2');
    expect(root.querySelector('style[data-y11n-styles]')).not.toBeNull();
    // The comparison carries --y11n-accent (set on it only): copied into a last <style>
    expect(root.lastChild).toBe(root.querySelector('style[data-y11n-panel-theme]'));
  });

  it('refreshPanelStyles() recomputes every attached panel synchronously', () => {
    const cmp = compare();
    const a = panel('toolbar');
    const b = panel('status-bar');
    const before = [a[STYLE_RECOMPUTES_KEY], b[STYLE_RECOMPUTES_KEY]];
    expect(before.every((n) => n >= 1)).toBe(true);
    cmp.refreshPanelStyles();
    expect([a[STYLE_RECOMPUTES_KEY], b[STYLE_RECOMPUTES_KEY]]).toEqual(before.map((n) => n + 1));
  });
});

describe('custom states that throw (edge case 23)', () => {
  it('states.add throwing (Chrome 90–124) raises nothing; y11n-state still drives styling', () => {
    const original = HTMLElement.prototype.attachInternals;
    const throwing = {
      add: () => {
        throw new DOMException('bad state', 'SyntaxError');
      },
      delete: () => {
        throw new DOMException('bad state', 'SyntaxError');
      },
      has: () => false,
    };
    HTMLElement.prototype.attachInternals = function () {
      return { states: throwing } as unknown as ElementInternals;
    };
    try {
      compare();
      const p = panel('toolbar');
      expect(tokens(p)).toContain('attached');
      p.inactive = true;
      expect(tokens(p)).toEqual([]);
    } finally {
      HTMLElement.prototype.attachInternals = original;
    }
  });
});
