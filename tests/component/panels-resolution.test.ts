/**
 * `for` panels re-resolving when a comparison's `id` changes (one gaining the awaited id later,
 * another renamed to it, the held target losing it), and `PANEL_REGION_TAKEN` not firing when a
 * framework replaces a holding panel with an identical one within one task.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineY11nImageCompare, type Y11nImageCompare } from '../../src/index';
import { defineY11nComparePanel, type PanelWarningDetail, type Y11nComparePanel } from '../../src/panel';

defineY11nImageCompare();
defineY11nComparePanel();

const svg = (fill: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${fill}"/></svg>`)}`;
const IMAGES = [
  { src: svg('blue'), alt: 'First', label: 'A' },
  { src: svg('red'), alt: 'Second', label: 'B' },
];

const microtasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  document.body.innerHTML = '';
});

function compare(id: string | null): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  if (id) el.id = id;
  document.body.append(el);
  el.images = IMAGES;
  return el;
}

function makePanel(region: string, forId: string): Y11nComparePanel {
  const el = document.createElement('y11n-compare-panel') as Y11nComparePanel;
  el.setAttribute('region', region);
  el.setAttribute('for', forId);
  return el;
}

function panel(region: string, forId: string): Y11nComparePanel {
  const el = makePanel(region, forId);
  document.body.append(el);
  return el;
}

function warnings(): PanelWarningDetail[] {
  const list: PanelWarningDetail[] = [];
  const on = (e: Event) => list.push((e as CustomEvent<PanelWarningDetail>).detail);
  document.addEventListener('y11n-panel-warning', on);
  cleanups.push(() => document.removeEventListener('y11n-panel-warning', on));
  return list;
}

const tokens = (p: Y11nComparePanel) => (p.getAttribute('y11n-state') ?? '').split(/\s+/).filter(Boolean);
const inside = (p: Y11nComparePanel) => p.shadowRoot!.querySelector('[data-ref="mode-bar"]') !== null;

describe('a `for` panel and the comparison\'s id', () => {
  it('resolves when the comparison gets the awaited id after both are connected', async () => {
    const cmp = compare(null);
    const p = panel('controls', 'late');
    expect(tokens(p)).toEqual(['waiting']);
    cmp.id = 'late';
    await microtasks();
    expect(tokens(p)).toContain('attached');
    expect(inside(p)).toBe(true);
    expect(cmp.detachedRegions).toEqual(['controls']);
  });

  it('resolves when another comparison is renamed to the awaited id', async () => {
    const a = compare('a');
    const p = panel('controls', 'b');
    expect(tokens(p)).toEqual(['waiting']);
    a.id = 'b';
    await microtasks();
    expect(tokens(p)).toContain('attached');
    expect(a.detachedRegions).toEqual(['controls']);
  });

  it('an attached `for` panel follows the id to the comparison that takes it', async () => {
    const a = compare('x');
    const b = compare(null);
    const p = panel('controls', 'x');
    expect(a.detachedRegions).toEqual(['controls']);
    a.id = 'old';
    await microtasks();
    expect(a.detachedRegions).toEqual([]);
    expect(tokens(p)).toEqual(['waiting']);
    b.id = 'x';
    await microtasks();
    expect(b.detachedRegions).toEqual(['controls']);
    expect(tokens(p)).toContain('attached');
  });

  it('an id change on a comparison with no panels in its scope dispatches nothing', () => {
    const events: Event[] = [];
    const on = (e: Event) => events.push(e);
    document.addEventListener('y11n-compare-connected', on);
    cleanups.push(() => document.removeEventListener('y11n-compare-connected', on));
    const cmp = compare('alone');
    cmp.id = 'renamed';
    expect(events).toEqual([]);
  });
});

describe('PANEL_REGION_TAKEN and a replaced holding panel', () => {
  it('replaceWith an identical panel: no warning, the new panel takes the region', async () => {
    const cmp = compare('cmp');
    const list = warnings();
    const old = panel('controls', 'cmp');
    expect(cmp.detachedRegions).toEqual(['controls']);
    const next = makePanel('controls', 'cmp');
    old.replaceWith(next);
    await microtasks();
    expect(list).toEqual([]);
    expect(tokens(next)).toContain('attached');
    expect(inside(next)).toBe(true);
  });

  it('the new panel inserted before the old one is removed (same task): no warning', async () => {
    const cmp = compare('cmp');
    const list = warnings();
    const old = panel('controls', 'cmp');
    const next = makePanel('controls', 'cmp');
    old.before(next);
    old.remove();
    await microtasks();
    expect(list).toEqual([]);
    expect(tokens(next)).toContain('attached');
    expect(cmp.detachedRegions).toEqual(['controls']);
  });

  it('a second panel that really waits still gets one warning', async () => {
    compare('cmp');
    const list = warnings();
    panel('controls', 'cmp');
    const second = panel('controls', 'cmp');
    expect(list).toEqual([]);
    await microtasks();
    expect(list.map((w) => w.code)).toEqual(['PANEL_REGION_TAKEN']);
    expect(tokens(second)).toEqual(['waiting']);
  });
});
