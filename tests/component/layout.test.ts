import { afterEach, describe, expect, it } from 'vitest';
import '../../src/index';
import type { Y11nImageCompare } from '../../src/index';

const svg = (w: number, h: number, fill: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`)}`;
const IMAGES = [
  { src: svg(400, 300, 'blue'), alt: 'First', label: 'A' },
  { src: svg(400, 300, 'red'), alt: 'Second', label: 'B' },
  { src: svg(400, 300, 'green'), alt: 'Third', label: 'C' },
];

function createComponent(attrs: Record<string, string> = {}): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.append(el);
  return el;
}

const root = (el: Y11nImageCompare) => el.shadowRoot!.querySelector<HTMLElement>('.root')!;
const grid = (el: Y11nImageCompare) => el.shadowRoot!.querySelector<HTMLElement>('[data-ref="sbs-grid"]')!;
const fitBar = (el: Y11nImageCompare) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]')!;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('layout attribute and property', () => {
  it('defaults to auto and writes nothing', () => {
    const el = createComponent();
    el.images = IMAGES;
    expect(el.layout).toBe('auto');
    expect(el.hasAttribute('layout')).toBe(false);
    expect(el.getAttributeNames().sort()).toEqual([]);
    expect(root(el).hasAttribute('tabindex')).toBe(false);
    expect(grid(el).hasAttribute('data-fits')).toBe(false);
    expect(grid(el).style.getPropertyValue('grid-template-columns')).toBe('');
    expect(grid(el).style.getPropertyValue('grid-template-rows')).toBe('');
  });

  it('reflects to the attribute only when set through the property', () => {
    const el = createComponent();
    el.layout = 'fill';
    expect(el.getAttribute('layout')).toBe('fill');
    el.layout = 'auto';
    expect(el.getAttribute('layout')).toBe('auto');
    expect(el.layout).toBe('auto');
  });

  it('follows the attribute, and falls back to auto for invalid values without rewriting them', () => {
    const el = createComponent({ layout: 'fill' });
    expect(el.layout).toBe('fill');
    el.setAttribute('layout', 'stretch');
    expect(el.layout).toBe('auto');
    expect(el.getAttribute('layout')).toBe('stretch');
    el.setAttribute('layout', 'fill');
    expect(el.layout).toBe('fill');
    el.removeAttribute('layout');
    expect(el.layout).toBe('auto');
    expect(el.hasAttribute('layout')).toBe(false);
  });

  it('normalizes an invalid property value to auto', () => {
    const el = createComponent();
    (el as unknown as { layout: string }).layout = 'bogus';
    expect(el.layout).toBe('auto');
    expect(el.getAttribute('layout')).toBe('auto');
  });

  it('arranges Side-by-Side inline in fill and hands it back to the stylesheet in auto', () => {
    const el = createComponent({ layout: 'fill' });
    el.images = IMAGES;
    expect(grid(el).getAttribute('data-fits')).toMatch(/^(true|false)$/);
    expect(grid(el).style.getPropertyValue('grid-template-columns')).toMatch(/^repeat\(\d, minmax\(0(px)?, 1fr\)\)$/);
    expect(grid(el).style.getPropertyValue('grid-template-rows')).toMatch(/^repeat\(\d, minmax\(0(px)?, 1fr\)\)$/);
    el.layout = 'auto';
    expect(grid(el).hasAttribute('data-fits')).toBe(false);
    expect(grid(el).style.getPropertyValue('grid-template-columns')).toBe('');
    expect(grid(el).style.getPropertyValue('grid-template-rows')).toBe('');
  });

  it('keeps focus on a focused control when the layout changes', () => {
    const el = createComponent();
    el.images = IMAGES;
    const fade = el.shadowRoot!.querySelector<HTMLButtonElement>('.mode-btn[data-mode="fade"]')!;
    fade.focus();
    el.layout = 'fill';
    expect(el.shadowRoot!.activeElement).toBe(fade);
    el.setAttribute('layout', 'auto');
    expect(el.shadowRoot!.activeElement).toBe(fade);
  });

  it('hides the Fit bar in fill while the view controls offer Fit and nothing scrolls', () => {
    const el = createComponent({ layout: 'fill' });
    el.images = IMAGES;
    el.zoom = 2;
    expect(fitBar(el).hidden).toBe(true);
    // Without the toolbar the bar is the only way back to Fit
    el.setAttribute('no-toolbar', '');
    expect(fitBar(el).hidden).toBe(false);
    el.removeAttribute('no-toolbar');
    expect(fitBar(el).hidden).toBe(true);
    // auto: unchanged, the bar shows whenever zoomed
    el.layout = 'auto';
    expect(fitBar(el).hidden).toBe(false);
  });
});
