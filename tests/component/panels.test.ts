/**
 * `<y11n-compare-panel>` and `RegionHost` (flexible-layout plan §3, milestone 3a). happy-dom has no
 * `moveBefore`, so every move here takes the `insertBefore` + re-focus path; the `moveBefore` path
 * is covered by the Chromium E2E (`tests/e2e/panels.spec.ts`).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defineY11nImageCompare, type PanelRegion, type Y11nImageCompare } from '../../src/index';
import { defineY11nComparePanel, type PanelWarningDetail, type Y11nComparePanel } from '../../src/panel';
import { PANEL_SCOPE_COUNT_KEY, REGION_HOST_KEY } from '../../src/component/panel-protocol';

// happy-dom 17.6 throws from `shadowRoot.activeElement` when focus is in a different shadow root
// (its walk up the hosts runs past the document); browsers return null there
const activeElementGetter = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'activeElement')!.get!;
beforeAll(() => {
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
  // happy-dom keeps a dangling focus pointer if a focused shadow element is removed: blur first
  (document.activeElement as HTMLElement | null)?.blur?.();
  for (const el of document.body.querySelectorAll('*')) {
    (el.shadowRoot?.activeElement as HTMLElement | null | undefined)?.blur();
  }
  document.body.innerHTML = '';
});

const svg = (fill: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${fill}"/></svg>`)}`;
const IMAGES = [
  { src: svg('blue'), alt: 'First', label: 'A' },
  { src: svg('red'), alt: 'Second', label: 'B' },
];

const REGIONS: PanelRegion[] = ['toolbar', 'mode-switcher', 'view-controls', 'controls', 'inspector', 'status-bar'];
const SELECTOR: Record<PanelRegion, string> = {
  toolbar: '.toolbar',
  'mode-switcher': '.mode-group',
  'view-controls': '.toolbar > .toolbar-section',
  controls: '[data-ref="mode-bar"]',
  inspector: '#y11n-inspector',
  'status-bar': '.status-bar',
};

const microtasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

function compare(id = 'cmp', attrs: Record<string, string> = {}, tag = 'y11n-image-compare'): Y11nImageCompare {
  const el = document.createElement(tag) as Y11nImageCompare;
  el.id = id;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.append(el);
  el.images = IMAGES;
  return el;
}

function panel(region: string, attrs: Record<string, string> = {}, tag = 'y11n-compare-panel'): Y11nComparePanel {
  const el = document.createElement(tag) as Y11nComparePanel;
  el.setAttribute('region', region);
  if (!('for' in attrs) && !('no-for' in attrs)) el.setAttribute('for', 'cmp');
  for (const [k, v] of Object.entries(attrs)) if (k !== 'no-for') el.setAttribute(k, v);
  document.body.append(el);
  return el;
}

/** The region nodes, captured while they are still home */
function regionNodes(cmp: Y11nImageCompare): Record<PanelRegion, HTMLElement> {
  const out = {} as Record<PanelRegion, HTMLElement>;
  for (const r of REGIONS) out[r] = cmp.shadowRoot!.querySelector<HTMLElement>(SELECTOR[r])!;
  return out;
}

const frame = (p: Y11nComparePanel) => p.shadowRoot!.querySelector<HTMLElement>('.root.panel')!;
const tokens = (p: Y11nComparePanel) => (p.getAttribute('y11n-state') ?? '').split(/\s+/).filter(Boolean);
const isHidden = (node: Element) => node.closest('[hidden]') !== null;

function panelWarnings(): PanelWarningDetail[] {
  const list: PanelWarningDetail[] = [];
  document.addEventListener('y11n-panel-warning', (e) => list.push((e as CustomEvent<PanelWarningDetail>).detail));
  return list;
}

describe('each region alone', () => {
  for (const region of REGIONS) {
    it(`moves the same "${region}" node into the panel and back home`, async () => {
      const cmp = compare();
      const nodes = regionNodes(cmp);
      const node = nodes[region];
      const homeParent = node.parentNode!;
      const homeIndex = [...homeParent.childNodes].indexOf(node);
      const changes: PanelRegion[][] = [];
      cmp.addEventListener('y11n-regions-change', (e) => changes.push(e.detail.detachedRegions));

      const p = panel(region);
      expect(node.parentElement).toBe(frame(p));
      expect(p.attached).toBe(true);
      expect(tokens(p)).toContain('attached');
      expect(cmp.detachedRegions).toEqual([region]);
      expect(changes).toEqual([[region]]);
      if (region !== 'inspector') {
        // A comment placeholder marks the home position
        expect(homeParent.childNodes[homeIndex]?.nodeType).toBe(Node.COMMENT_NODE);
      }

      p.remove();
      // Release is deferred to a microtask (a move must not churn): still detached synchronously
      expect(cmp.detachedRegions).toEqual([region]);
      await microtasks();
      expect(node.getRootNode()).toBe(cmp.shadowRoot);
      expect([...homeParent.childNodes].indexOf(node)).toBe(homeIndex);
      expect([...homeParent.childNodes].some((n) => n.nodeType === Node.COMMENT_NODE)).toBe(false);
      expect(cmp.detachedRegions).toEqual([]);
      expect(changes).toEqual([[region], []]);
    });
  }

  it('controls in a panel still drive the comparison (delegated clicks)', () => {
    const cmp = compare();
    const p = panel('mode-switcher');
    const fade = frame(p).querySelector<HTMLButtonElement>('[data-mode="fade"]')!;
    fade.click();
    expect(cmp.mode).toBe('fade');
    expect(fade.getAttribute('aria-pressed')).toBe('true');
    // Part names are synced in hosted roots too
    expect(fade.getAttribute('part')).toContain('pressed');
  });

  it('accepts `status` as an alias: canonical name from the property and detachedRegions, attribute kept', () => {
    const cmp = compare();
    const p = panel('status');
    expect(p.getAttribute('region')).toBe('status');
    expect(p.region).toBe('status-bar');
    expect(cmp.detachedRegions).toEqual(['status-bar']);
  });

  it('sets the marker and state only once connected; the constructor writes no attribute', () => {
    const p = document.createElement('y11n-compare-panel');
    expect(p.getAttributeNames()).toEqual([]);
    p.setAttribute('region', 'toolbar');
    document.body.append(p);
    expect(p.hasAttribute('y11n-panel')).toBe(true);
    expect(tokens(p)).toEqual(['waiting']);
    expect(p.attached).toBe(false);
    expect(p.shadowRoot!.querySelector('.root.panel')!.getAttribute('part')).toBe('base');
  });
});

describe('the inspector detached', () => {
  it('is shown whenever available, and the Transform & Align button is hidden', () => {
    const cmp = compare();
    const btn = cmp.shadowRoot!.querySelector<HTMLElement>('[data-action="toggle-inspector"]')!;
    const nodes = regionNodes(cmp);
    expect(btn.hidden).toBe(false);
    expect(nodes.inspector.hidden).toBe(true);
    const p = panel('inspector');
    expect(nodes.inspector.hidden).toBe(false);
    expect(btn.hidden).toBe(true);
    expect(p.empty).toBe(false);
  });

  it('stays available under no-toolbar; no-inspector empties its panel', () => {
    const cmp = compare('cmp', { 'no-toolbar': '' });
    const nodes = regionNodes(cmp);
    const p = panel('inspector');
    expect(nodes.inspector.hidden).toBe(false);
    expect(p.empty).toBe(false);
    expect(nodes.inspector.querySelector('.pan-pad')).not.toBeNull();
    cmp.setAttribute('no-inspector', '');
    expect(p.empty).toBe(true);
    expect(tokens(p)).toEqual(['attached', 'empty']);
  });

  it('is empty while the comparison is not ready (one image)', () => {
    const cmp = compare();
    const p = panel('inspector');
    cmp.images = [IMAGES[0]!];
    expect(p.empty).toBe(true);
    cmp.images = IMAGES;
    expect(p.empty).toBe(false);
  });

  it('returns home open and keeps focus when released with focus inside', async () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    const p = panel('inspector');
    const anchor = nodes.inspector.querySelector<HTMLButtonElement>('[data-anchor="top-left"]')!;
    anchor.focus();
    expect(p.shadowRoot!.activeElement).toBe(anchor);
    p.inactive = true;
    expect(nodes.inspector.getRootNode()).toBe(cmp.shadowRoot);
    expect(nodes.inspector.hidden).toBe(false);
    expect(cmp.shadowRoot!.activeElement).toBe(anchor);
  });
});

describe('sub-regions nest in the toolbar', () => {
  const permutations = <T,>(items: T[]): T[][] =>
    items.length <= 1 ? [items] : items.flatMap((x, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((p) => [x, ...p]));

  it('{toolbar, mode-switcher}: the view controls in the toolbar panel, the mode group in its own, in every order', () => {
    for (const order of permutations<PanelRegion>(['toolbar', 'mode-switcher'])) {
      document.body.innerHTML = '';
      const cmp = compare();
      const nodes = regionNodes(cmp);
      const panels = order.map((r) => panel(r));
      const byRegion = (r: PanelRegion) => panels[order.indexOf(r)]!;
      expect(nodes.toolbar.parentElement).toBe(frame(byRegion('toolbar')));
      expect(nodes['mode-switcher'].parentElement).toBe(frame(byRegion('mode-switcher')));
      expect(nodes['view-controls'].parentElement).toBe(nodes.toolbar);
      expect(byRegion('toolbar').empty).toBe(false);
      expect(cmp.detachedRegions).toEqual(['toolbar', 'mode-switcher']);
    }
  });

  it('{toolbar, mode-switcher, view-controls}: same end state in all 6 claim orders; the toolbar panel is empty', () => {
    const states = new Set<string>();
    for (const order of permutations<PanelRegion>(['toolbar', 'mode-switcher', 'view-controls'])) {
      document.body.innerHTML = '';
      const cmp = compare();
      const nodes = regionNodes(cmp);
      const warnings = panelWarnings();
      const panels = order.map((r) => panel(r));
      const byRegion = (r: PanelRegion) => panels[order.indexOf(r)]!;
      const where = (['toolbar', 'mode-switcher', 'view-controls'] as PanelRegion[]).map(
        (r) => `${r}:${nodes[r].parentElement === frame(byRegion(r)) ? 'own' : 'other'}`,
      );
      states.add(`${where.join(',')} empty:${byRegion('toolbar').empty}`);
      expect(warnings).toEqual([]);
    }
    expect([...states]).toEqual(['toolbar:own,mode-switcher:own,view-controls:own empty:true']);
  });

  it('{mode-switcher, view-controls} with no toolbar panel: the in-place toolbar hides; releasing one group shows it again', async () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    panel('mode-switcher');
    const vc = panel('view-controls');
    expect(nodes.toolbar.hidden).toBe(true);
    vc.remove();
    await microtasks();
    expect(nodes['view-controls'].parentElement).toBe(nodes.toolbar);
    expect(nodes.toolbar.hidden).toBe(false);
  });

  it('a released group goes back into the toolbar wherever the toolbar is', async () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    const tb = panel('toolbar');
    const ms = panel('mode-switcher');
    ms.remove();
    await microtasks();
    expect(nodes['mode-switcher'].parentElement).toBe(nodes.toolbar);
    expect(nodes.toolbar.parentElement).toBe(frame(tb));
    // Back in its original position (before the view controls)
    expect(nodes.toolbar.firstElementChild).toBe(nodes['mode-switcher']);
    tb.remove();
    await microtasks();
    expect(nodes.toolbar.getRootNode()).toBe(cmp.shadowRoot);
    expect(cmp.shadowRoot!.querySelectorAll('.toolbar > *').length).toBe(2);
  });
});

describe('opt-outs apply to detached nodes', () => {
  it('no-mode-switcher hides the mode group in its panel (panel empty)', () => {
    const cmp = compare();
    const p = panel('mode-switcher');
    cmp.setAttribute('no-mode-switcher', '');
    expect(frame(p).querySelector<HTMLElement>('.mode-group')!.hidden).toBe(true);
    expect(p.empty).toBe(true);
    cmp.removeAttribute('no-mode-switcher');
    expect(p.empty).toBe(false);
  });

  it('no-toolbar hides a detached mode group and view controls too, and the toolbar panel', () => {
    const cmp = compare();
    const ms = panel('mode-switcher');
    const vc = panel('view-controls');
    const tb = panel('toolbar');
    cmp.setAttribute('no-toolbar', '');
    expect(ms.empty).toBe(true);
    expect(vc.empty).toBe(true);
    expect(tb.empty).toBe(true);
    cmp.removeAttribute('no-toolbar');
    expect(ms.empty).toBe(false);
    expect(vc.empty).toBe(false);
    // Both groups are out: the toolbar panel holds a group-less toolbar
    expect(tb.empty).toBe(true);
  });

  it('barebones empties every panel; turning it off shows them again', () => {
    const cmp = compare();
    const panels = REGIONS.filter((r) => r !== 'toolbar').map((r) => panel(r));
    cmp.setAttribute('barebones', '');
    for (const p of panels) expect(p.empty).toBe(true);
    cmp.removeAttribute('barebones');
    for (const p of panels) expect(p.empty).toBe(false);
  });

  it('modes filters the mode buttons inside a panel; a single mode empties it', () => {
    const cmp = compare();
    const p = panel('mode-switcher');
    cmp.setAttribute('modes', 'fade wipe');
    const visible = [...frame(p).querySelectorAll<HTMLElement>('[data-mode]')].filter((b) => !b.hidden);
    expect(visible.map((b) => b.dataset['mode'])).toEqual(['fade', 'wipe']);
    cmp.setAttribute('modes', 'fade');
    expect(p.empty).toBe(true);
  });

  it('no-controls, no-status-bar empty their panels', () => {
    const cmp = compare();
    const c = panel('controls');
    const s = panel('status-bar');
    cmp.setAttribute('no-controls', '');
    cmp.setAttribute('no-status-bar', '');
    expect(c.empty).toBe(true);
    expect(s.empty).toBe(true);
    expect(isHidden(frame(c).firstElementChild!)).toBe(true);
  });
});

describe('ownership', () => {
  it('two panels for one region: the second waits with one warning, then takes over', async () => {
    const cmp = compare();
    const node = regionNodes(cmp).controls;
    const warnings = panelWarnings();
    const first = panel('controls');
    const second = panel('controls');
    expect(node.parentElement).toBe(frame(first));
    expect(tokens(second)).toEqual(['waiting']);
    // Fired once the releases deferred in this task have run (the second still waits then)
    await microtasks();
    expect(warnings.map((w) => w.code)).toEqual(['PANEL_REGION_TAKEN']);
    // Re-resolving (an attribute change) does not warn again
    second.setAttribute('data-x', '1');
    second.htmlFor = 'cmp';
    await microtasks();
    expect(warnings.length).toBe(1);

    const moves: MutationRecord[] = [];
    const mo = new MutationObserver((r) => moves.push(...r));
    mo.observe(cmp.shadowRoot!, { childList: true, subtree: true });
    first.remove();
    await microtasks();
    mo.disconnect();
    // Direct handover: never via home
    expect(moves.filter((m) => [...m.addedNodes].includes(node))).toEqual([]);
    expect(node.parentElement).toBe(frame(second));
    expect(second.attached).toBe(true);
  });

  it('inactive and the panel\'s own hidden release; clearing them joins the queue without taking over', async () => {
    const cmp = compare();
    const node = regionNodes(cmp).toolbar;
    const a = panel('toolbar');
    const b = panel('toolbar');
    a.inactive = true;
    expect(node.parentElement).toBe(frame(b));
    expect(tokens(a)).toEqual([]);
    a.inactive = false;
    expect(node.parentElement).toBe(frame(b));
    expect(tokens(a)).toEqual(['waiting']);
    b.hidden = true;
    expect(node.parentElement).toBe(frame(a));
    b.hidden = false;
    a.setAttribute('inactive', '');
    expect(node.parentElement).toBe(frame(b));
    b.toggleAttribute('hidden', true);
    expect(node.getRootNode()).toBe(cmp.shadowRoot);
    expect(cmp.detachedRegions).toEqual([]);
  });

  it('a holding panel moved with appendChild keeps its region (no churn)', async () => {
    const cmp = compare();
    const node = regionNodes(cmp)['status-bar'];
    const waiting = panel('status-bar');
    const p = panel('status-bar');
    // `waiting` holds it (first); move it elsewhere in the same task
    const box = document.createElement('div');
    document.body.append(box);
    box.append(waiting);
    await microtasks();
    expect(node.parentElement).toBe(frame(waiting));
    expect(tokens(p)).toEqual(['waiting']);
  });

  it('region changed on an attached panel: old region home, new attached', () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    const p = panel('controls');
    p.region = 'status-bar';
    expect(nodes.controls.getRootNode()).toBe(cmp.shadowRoot);
    expect(nodes['status-bar'].parentElement).toBe(frame(p));
    expect(cmp.detachedRegions).toEqual(['status-bar']);
  });

  it('retargets via for and target; target wins over for; target = null goes back to for', () => {
    const a = compare('a');
    const b = compare('b');
    const aNode = regionNodes(a).toolbar;
    const bNode = regionNodes(b).toolbar;
    const p = panel('toolbar', { for: 'a' });
    expect(aNode.parentElement).toBe(frame(p));
    p.htmlFor = 'b';
    expect(p.getAttribute('for')).toBe('b');
    expect(aNode.getRootNode()).toBe(a.shadowRoot);
    expect(bNode.parentElement).toBe(frame(p));
    p.target = a;
    expect(p.target).toBe(a);
    expect(aNode.parentElement).toBe(frame(p));
    expect(bNode.getRootNode()).toBe(b.shadowRoot);
    p.target = null;
    expect(bNode.parentElement).toBe(frame(p));
    expect(a.detachedRegions).toEqual([]);
    expect(b.detachedRegions).toEqual(['toolbar']);
  });

  it('keeps focus on a control in a region handed from one panel to another', () => {
    const cmp = compare();
    const node = regionNodes(cmp)['view-controls'];
    const a = panel('view-controls');
    const b = panel('view-controls');
    const reset = node.querySelector<HTMLButtonElement>('[data-action="reset-view"]')!;
    reset.focus();
    expect(a.shadowRoot!.activeElement).toBe(reset);
    a.inactive = true;
    expect(node.parentElement).toBe(frame(b));
    expect(b.shadowRoot!.activeElement).toBe(reset);
  });

  it('target removed and re-added in the same task: nothing moves', async () => {
    const cmp = compare();
    const node = regionNodes(cmp).controls;
    const p = panel('controls');
    const moves: MutationRecord[] = [];
    const mo = new MutationObserver((r) => moves.push(...r));
    mo.observe(frame(p), { childList: true });
    const box = document.createElement('div');
    document.body.append(box);
    box.append(cmp);
    await microtasks();
    await nextTask();
    mo.disconnect();
    expect(moves).toEqual([]);
    expect(node.parentElement).toBe(frame(p));
  });

  it('target removed for a task: regions go home, panels wait, then come back on reconnect', async () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    const warnings = panelWarnings();
    const t = panel('toolbar');
    const i = panel('inspector');
    cmp.remove();
    await nextTask();
    // (happy-dom's getRootNode() is wrong inside a disconnected host's shadow root: use contains)
    expect(cmp.shadowRoot!.contains(nodes.toolbar)).toBe(true);
    expect(cmp.shadowRoot!.contains(nodes.inspector)).toBe(true);
    expect(tokens(t)).toEqual(['waiting']);
    expect(tokens(i)).toEqual(['waiting']);
    document.body.append(cmp);
    await microtasks();
    expect(nodes.toolbar.parentElement).toBe(frame(t));
    expect(nodes.inspector.parentElement).toBe(frame(i));
    expect(warnings).toEqual([]);
  });

  it('a panel before its target in source attaches when the target connects', async () => {
    document.body.innerHTML =
      '<y11n-compare-panel for="later" region="status-bar"></y11n-compare-panel><div id="slot"></div>';
    const p = document.querySelector<Y11nComparePanel>('y11n-compare-panel')!;
    expect(tokens(p)).toEqual(['waiting']);
    expect((document as unknown as Record<symbol, number>)[PANEL_SCOPE_COUNT_KEY]).toBe(1);
    const cmp = compare('later');
    await microtasks();
    expect(p.attached).toBe(true);
    expect(cmp.detachedRegions).toEqual(['status-bar']);
  });

  // A target defined after its panel and properties set before the panel's definition need real
  // custom-element upgrades (happy-dom 17.6 does not upgrade existing nodes in place): E2E covers them

  it('the comparison\'s id changing releases `for` panels; a comparison taking the id gets them', async () => {
    const cmp = compare();
    const node = regionNodes(cmp).controls;
    const p = panel('controls');
    cmp.id = 'renamed';
    await nextTask();
    await microtasks();
    expect(node.getRootNode()).toBe(cmp.shadowRoot);
    expect(tokens(p)).toEqual(['waiting']);
    const other = compare('cmp');
    await nextTask();
    await microtasks();
    expect(regionNodes(other).controls).toBeNull();
    expect(other.detachedRegions).toEqual(['controls']);
  });

  it('an id change causes no render (nothing in the comparison is rewritten)', async () => {
    const cmp = compare();
    const p = panel('controls', { 'no-for': '' });
    p.target = cmp;
    await microtasks();
    const records: MutationRecord[] = [];
    const mo = new MutationObserver((r) => records.push(...r));
    mo.observe(cmp.shadowRoot!, { subtree: true, childList: true, attributes: true, characterData: true });
    mo.observe(p.shadowRoot!, { subtree: true, childList: true, attributes: true, characterData: true });
    cmp.id = 'other-id';
    await nextTask();
    await microtasks();
    mo.disconnect();
    expect(records).toEqual([]);
    expect(p.attached).toBe(true);
  });

  it('a comparison connecting dispatches y11n-compare-connected only where panels wait', () => {
    const events: Event[] = [];
    document.addEventListener('y11n-compare-connected', (e) => events.push(e));
    compare('alone');
    expect(events).toEqual([]);
    panel('toolbar', { for: 'nobody' });
    compare('second');
    expect(events.length).toBe(1);
    expect(events[0]!.composed).toBe(false);
  });

  it('a page without panels: no new attributes, events or detached regions', () => {
    const events: string[] = [];
    for (const type of ['y11n-regions-change', 'y11n-panel-warning', 'y11n-compare-connected']) {
      document.addEventListener(type, () => events.push(type));
    }
    const cmp = compare('plain');
    cmp.setAttribute('theme', 'dark');
    expect(cmp.getAttributeNames().sort()).toEqual(['id', 'theme']);
    expect(cmp.detachedRegions).toEqual([]);
    expect(events).toEqual([]);
    expect(cmp.shadowRoot!.querySelectorAll('.root *').length).toBeGreaterThan(0);
    expect([...cmp.shadowRoot!.querySelector('.toolbar')!.parentNode!.childNodes].some((n) => n.nodeType === 8)).toBe(false);
  });
});

describe('presentation', () => {
  it('carries the target theme as a token; invalid theme gives none; release clears', () => {
    const cmp = compare();
    const p = panel('status-bar');
    expect(tokens(p)).toEqual(['attached']);
    cmp.setAttribute('theme', 'dark');
    expect(tokens(p)).toEqual(['attached', 'theme-dark']);
    cmp.setAttribute('theme', 'light');
    expect(tokens(p)).toEqual(['attached', 'theme-light']);
    cmp.setAttribute('theme', 'foo');
    expect(tokens(p)).toEqual(['attached']);
    cmp.theme = 'dark';
    p.inactive = true;
    expect(tokens(p)).toEqual([]);
  });

  it('gets the component styles from its target once attached', () => {
    const cmp = compare();
    const p = panel('toolbar');
    const root = p.shadowRoot!;
    const sheets = [...(root.adoptedStyleSheets ?? [])].length + root.querySelectorAll('style').length;
    expect(sheets).toBeGreaterThanOrEqual(2);
    expect(cmp.detachedRegions).toEqual(['toolbar']);
  });
});

describe('custom tag names', () => {
  it('works with alias tag names from both define functions', () => {
    defineY11nImageCompare('x-compare-alias');
    defineY11nComparePanel('x-panel-alias');
    const cmp = compare('xc', {}, 'x-compare-alias');
    const node = regionNodes(cmp).toolbar;
    const p = panel('toolbar', { for: 'xc' }, 'x-panel-alias');
    expect(node.parentElement).toBe(frame(p));
    expect(p.hasAttribute('y11n-panel')).toBe(true);
  });
});

describe('refused placements and targets', () => {
  it('INVALID_PANEL_REGION for an unknown region (the panel waits)', () => {
    compare();
    const warnings = panelWarnings();
    const p = panel('sidebar');
    expect(p.region).toBeNull();
    expect(warnings.map((w) => w.code)).toEqual(['INVALID_PANEL_REGION']);
    expect(p.attached).toBe(false);
  });

  it('INVALID_PANEL_TARGET for a non-comparison, a panel inside its target, a target inside a panel', () => {
    const warnings = panelWarnings();
    const div = document.createElement('div');
    div.id = 'plain-div';
    document.body.append(div);
    panel('toolbar', { for: 'plain-div' });
    expect(warnings.map((w) => w.code)).toEqual(['INVALID_PANEL_TARGET']);

    const cmp = compare();
    const node = regionNodes(cmp).toolbar;
    const inside = document.createElement('y11n-compare-panel') as Y11nComparePanel;
    inside.setAttribute('region', 'toolbar');
    inside.target = cmp;
    cmp.append(inside);
    expect(warnings.map((w) => w.code)).toEqual(['INVALID_PANEL_TARGET', 'INVALID_PANEL_TARGET']);
    expect(node.getRootNode()).toBe(cmp.shadowRoot);
    expect(tokens(inside)).toEqual(['waiting']);

    const holder = document.createElement('y11n-compare-panel') as Y11nComparePanel;
    holder.setAttribute('region', 'controls');
    const nested = document.createElement('y11n-image-compare');
    holder.append(nested);
    holder.target = nested;
    document.body.append(holder);
    expect(warnings.map((w) => w.code)).toEqual(['INVALID_PANEL_TARGET', 'INVALID_PANEL_TARGET', 'INVALID_PANEL_TARGET']);
    expect(holder.attached).toBe(false);
  });

  it('PANEL_PROTOCOL_MISMATCH for a target speaking another protocol version', () => {
    const warnings = panelWarnings();
    const fake = document.createElement('div');
    fake.id = 'fake';
    const calls: string[] = [];
    Object.defineProperty(fake, REGION_HOST_KEY, {
      value: { protocol: 2, claim: () => calls.push('claim'), release: () => calls.push('release'), attachStyles: () => {} },
    });
    document.body.append(fake);
    const p = panel('toolbar', { for: 'fake' });
    expect(warnings.map((w) => w.code)).toEqual(['PANEL_PROTOCOL_MISMATCH']);
    expect(warnings[0]!.message).toMatch(/2.*1/);
    expect(calls).toEqual([]);
    expect(tokens(p)).toEqual(['waiting']);
  });
});

describe('inspector-placement', () => {
  const shellIndex = (cmp: Y11nImageCompare) => {
    const ws = cmp.shadowRoot!.querySelector('.workspace')!;
    return [...ws.children].map((c) => (c.classList.contains('inspector') ? 'inspector' : 'stage'));
  };

  it('defaults to auto and writes nothing; the property reflects; invalid values read as auto', () => {
    const cmp = compare();
    expect(cmp.inspectorPlacement).toBe('auto');
    expect(cmp.hasAttribute('inspector-placement')).toBe(false);
    cmp.inspectorPlacement = 'bottom';
    expect(cmp.getAttribute('inspector-placement')).toBe('bottom');
    cmp.setAttribute('inspector-placement', 'sideways');
    expect(cmp.inspectorPlacement).toBe('auto');
  });

  it('start moves the inspector before the stage in the DOM, keeping focus; end moves it back', () => {
    const cmp = compare();
    expect(shellIndex(cmp)).toEqual(['stage', 'inspector']);
    cmp.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    const anchor = cmp.shadowRoot!.querySelector<HTMLButtonElement>('[data-anchor="center"]')!;
    anchor.focus();
    cmp.setAttribute('inspector-placement', 'start');
    expect(shellIndex(cmp)).toEqual(['inspector', 'stage']);
    expect(cmp.shadowRoot!.activeElement).toBe(anchor);
    cmp.inspectorPlacement = 'end';
    expect(shellIndex(cmp)).toEqual(['stage', 'inspector']);
    cmp.setAttribute('inspector-placement', 'start');
    cmp.removeAttribute('inspector-placement');
    expect(shellIndex(cmp)).toEqual(['stage', 'inspector']);
  });

  it('start set while the inspector is detached: the released inspector lands before the stage', async () => {
    const cmp = compare();
    const p = panel('inspector');
    cmp.inspectorPlacement = 'start';
    expect(regionNodes(cmp).inspector).toBeNull();
    p.remove();
    await microtasks();
    expect(shellIndex(cmp)).toEqual(['inspector', 'stage']);
  });

  it('applies start from the parsed attribute before connection', () => {
    document.body.innerHTML = '<y11n-image-compare inspector-placement="start"></y11n-image-compare>';
    const cmp = document.querySelector('y11n-image-compare')!;
    expect(shellIndex(cmp)).toEqual(['inspector', 'stage']);
  });
});

describe('adoption', () => {
  it('a target adopted into another document gives its regions back at once', () => {
    const cmp = compare();
    const nodes = regionNodes(cmp);
    const p = panel('controls');
    expect(p.attached).toBe(true);
    const other = document.implementation.createHTMLDocument('other');
    other.adoptNode(cmp);
    // happy-dom does not run adoptedCallback itself
    cmp.adoptedCallback();
    expect(cmp.shadowRoot!.contains(nodes.controls)).toBe(true);
    expect(p.attached).toBe(false);
  });
});
