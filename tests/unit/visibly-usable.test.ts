import { afterEach, describe, expect, it } from 'vitest';
import '../../src/index';
import type { Y11nImageCompare } from '../../src/index';
import { closestInShadow, isVisiblyUsable } from '../../src/core/dom-utils';

const IMG = (fill: string) =>
  `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${fill}"/></svg>`;

afterEach(() => {
  document.body.innerHTML = '';
});

function compare(attrs: Record<string, string>, count: number): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.images = ['teal', 'purple', 'gold'].slice(0, count).map((fill, i) => ({ src: IMG(fill), alt: `Image ${i + 1}` }));
  document.body.append(el);
  return el;
}

function hostedRoot(): { root: ShadowRoot; holder: HTMLDivElement } {
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const holder = document.createElement('div');
  root.append(holder);
  return { root, holder };
}

describe('isVisiblyUsable', () => {
  const configs: Array<[string, Record<string, string>, number]> = [
    ['default, 3 images', {}, 3],
    ['empty', {}, 0],
    ['one image', {}, 1],
    ['no-toolbar', { 'no-toolbar': '' }, 2],
    ['barebones', { barebones: '' }, 2],
    ['single mode', { modes: 'fade' }, 2],
    ['inspector open, warp', { fit: 'warp' }, 2],
    ['no-inspector, no-help, no-status-bar', { 'no-inspector': '', 'no-help': '', 'no-status-bar': '' }, 2],
  ];

  it.each(configs)('in place equals today\'s check (no [hidden] ancestor): %s', (_name, attrs, count) => {
    const el = compare(attrs, count);
    const shadow = el.shadowRoot!;
    const all = [...shadow.querySelectorAll('*')];
    expect(all.length).toBeGreaterThan(50);
    // Every element (so every focusFallback / Blink / Help-return / preserve-focus candidate) gets
    // the same answer as before: the fallback choices are unchanged in place
    for (const node of all) {
      expect(isVisiblyUsable(node, shadow)).toBe(node.closest('[hidden]') === null);
    }
  });

  it('ignores rendering in place, even when the engine reports the element as not rendered', () => {
    const el = compare({}, 2);
    const shadow = el.shadowRoot!;
    const btn = shadow.querySelector<HTMLButtonElement>('[data-action="open-help"]')!;
    btn.checkVisibility = () => false;
    btn.getClientRects = () => [] as unknown as DOMRectList;
    expect(isVisiblyUsable(btn, shadow)).toBe(true);
  });

  it('in a hosted root also requires the element to be rendered', () => {
    const el = compare({}, 2);
    const shadow = el.shadowRoot!;
    const { holder } = hostedRoot();
    const btn = document.createElement('button');
    holder.append(btn);

    btn.checkVisibility = () => true;
    expect(isVisiblyUsable(btn, shadow)).toBe(true);
    btn.checkVisibility = () => false;
    expect(isVisiblyUsable(btn, shadow)).toBe(false);

    // Without checkVisibility: an element with no boxes is not rendered
    (btn as { checkVisibility?: unknown }).checkVisibility = undefined;
    expect(isVisiblyUsable(btn, shadow)).toBe(true);
    btn.getClientRects = () => [] as unknown as DOMRectList;
    expect(isVisiblyUsable(btn, shadow)).toBe(false);

    // A [hidden] ancestor rules it out wherever it lives
    const fresh = document.createElement('button');
    holder.append(fresh);
    holder.hidden = true;
    expect(isVisiblyUsable(fresh, shadow)).toBe(false);
  });
});

describe('closestInShadow', () => {
  it('accepts a match in the main root or any listed hosted root, and nowhere else', () => {
    const el = compare({}, 2);
    const shadow = el.shadowRoot!;
    const hosted = hostedRoot();
    const other = hostedRoot();
    const mainBtn = shadow.querySelector<HTMLButtonElement>('[data-mode="fade"]')!;
    const hostedBtn = document.createElement('button');
    const hostedSpan = document.createElement('span');
    hostedBtn.append(hostedSpan);
    hosted.holder.append(hostedBtn);
    const otherBtn = document.createElement('button');
    other.holder.append(otherBtn);
    const lightBtn = document.createElement('button');
    document.body.append(lightBtn);

    expect(closestInShadow(shadow, mainBtn, 'button')).toBe(mainBtn);
    expect(closestInShadow(shadow, hostedSpan, 'button')).toBeNull();
    expect(closestInShadow([shadow], mainBtn, 'button')).toBe(mainBtn);
    expect(closestInShadow([shadow, hosted.root], hostedSpan, 'button')).toBe(hostedBtn);
    expect(closestInShadow([shadow, hosted.root], mainBtn, 'button')).toBe(mainBtn);
    expect(closestInShadow([shadow, hosted.root], otherBtn, 'button')).toBeNull();
    expect(closestInShadow([shadow, hosted.root], lightBtn, 'button')).toBeNull();
    expect(closestInShadow([shadow, hosted.root], null, 'button')).toBeNull();
  });
});
