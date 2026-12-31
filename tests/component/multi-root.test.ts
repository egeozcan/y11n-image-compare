/**
 * Milestone 2 of the flexible-layout plan: the controllers consult every shadow root that hosts one
 * of the component's regions, not only the main root. No region is hosted elsewhere in production
 * yet, so these tests build a fake second shadow root and register it the way panels will.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/core/state';
import type { CompareState } from '../../src/types';
import { ShadowRoots } from '../../src/component/shadow-roots';
import { StageRenderer, type StageRendererCallbacks } from '../../src/component/stage-renderer';
import { getComponentTemplate } from '../../src/component/template';
import { ToolbarController, type ToolbarCallbacks } from '../../src/component/toolbar-controller';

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
  document.body.innerHTML = '';
});

/** Callbacks object: the given members, every other callback a spy returning undefined */
function callbacks<T extends object>(given: Partial<T>): T & Record<string, ReturnType<typeof vi.fn>> {
  const spies = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  return new Proxy(given as T & Record<string, ReturnType<typeof vi.fn>>, {
    get(target, prop) {
      if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
      if (!spies.has(prop)) spies.set(prop, vi.fn());
      return spies.get(prop);
    },
    has: () => true,
  });
}

function mainRoot(): ShadowRoot {
  const host = document.createElement('div');
  document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(getComponentTemplate(document).content.cloneNode(true));
  return shadow;
}

/** A second shadow root (a panel stand-in) with a holder element regions can be moved into */
function secondRoot(): { root: ShadowRoot; holder: HTMLDivElement } {
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const holder = document.createElement('div');
  root.append(holder);
  return { root, holder };
}

function setupToolbar(state: CompareState = createInitialState()) {
  const shadow = mainRoot();
  const second = secondRoot();
  let toolbar: ToolbarController | null = null;
  const roots = new ShadowRoots(shadow, {
    onAdd: (root) => toolbar!.delegateClicks(root),
    onRemove: (root) => toolbar!.stopDelegatingClicks(root),
  });
  const cb = callbacks<ToolbarCallbacks>({
    getState: () => state,
    getEffectiveScale: () => 1,
    getFitScale: () => 1,
    getActiveElement: () => roots.getActiveElement(),
    getHostedRoots: () => roots.hosted,
    canUndoWarp: () => false,
    getBlinkInfo: () => ({ running: false, rate: 2, reducedMotion: false, errorReason: null }),
  });
  toolbar = new ToolbarController(shadow, cb);
  return { shadow, second, roots, toolbar, cb, state };
}

describe('ShadowRoots', () => {
  it('reports focus in the main root exactly like shadowRoot.activeElement with nothing hosted', () => {
    const shadow = mainRoot();
    const roots = new ShadowRoots(shadow);
    expect(roots.getActiveElement()).toBeNull();
    const btn = shadow.querySelector<HTMLButtonElement>('[data-action="open-help"]')!;
    btn.focus();
    expect(shadow.activeElement).toBe(btn);
    expect(roots.getActiveElement()).toBe(shadow.activeElement);
  });

  it('finds focus held in a hosted root, and only while that root is registered', () => {
    const shadow = mainRoot();
    const { root, holder } = secondRoot();
    const input = document.createElement('input');
    holder.append(input);
    const added: ShadowRoot[] = [];
    const removed: ShadowRoot[] = [];
    const roots = new ShadowRoots(shadow, { onAdd: (r) => added.push(r), onRemove: (r) => removed.push(r) });
    input.focus();
    expect(root.activeElement).toBe(input);
    expect(shadow.activeElement).toBeNull();
    expect(roots.getActiveElement()).toBeNull();

    roots.add(root);
    roots.add(root);
    roots.add(shadow);
    expect(roots.hosted).toEqual([root]);
    expect(roots.all()).toEqual([shadow, root]);
    expect(added).toEqual([root]);
    expect(roots.getActiveElement()).toBe(input);

    roots.remove(root);
    roots.remove(root);
    expect(removed).toEqual([root]);
    expect(roots.getActiveElement()).toBeNull();
  });
});

describe('ToolbarController with a hosted region root', () => {
  it('delegates button clicks in a registered second root, and stops when it is removed', () => {
    const { second, roots, cb, shadow } = setupToolbar();
    const modeGroup = shadow.querySelector<HTMLElement>('.mode-group')!;
    second.holder.append(modeGroup);
    const fadeBtn = modeGroup.querySelector<HTMLButtonElement>('[data-mode="fade"]')!;

    fadeBtn.click();
    expect(cb['onModeChange']).not.toHaveBeenCalled();

    roots.add(second.root);
    fadeBtn.click();
    expect(cb['onModeChange']).toHaveBeenCalledTimes(1);
    expect(cb['onModeChange']).toHaveBeenLastCalledWith('fade');

    roots.remove(second.root);
    fadeBtn.click();
    expect(cb['onModeChange']).toHaveBeenCalledTimes(1);
  });

  it('keeps delegating clicks in the main root exactly once', () => {
    const { shadow, cb, toolbar } = setupToolbar();
    toolbar.delegateClicks(shadow);
    shadow.querySelector<HTMLButtonElement>('[data-mode="fade"]')!.click();
    expect(cb['onModeChange']).toHaveBeenCalledTimes(1);
  });

  it('confirms a focusFallback candidate through getActiveElement when it sits in the second root', () => {
    const { shadow, second, roots, toolbar } = setupToolbar();
    const toolbarEl = shadow.querySelector<HTMLElement>('.toolbar')!;
    second.holder.append(toolbarEl);
    roots.add(second.root);
    const helpBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-action="open-help"]')!;

    toolbar.focusFallback();
    // The first candidate (Help, no comparison yet) is accepted: the search does not go on to
    // the main root's last-resort controls
    expect(second.root.activeElement).toBe(helpBtn);
    expect(shadow.activeElement).toBeNull();
  });

  it("searches hosted roots in focusFallback's last resort, after the main root", () => {
    const { shadow, second, roots, toolbar } = setupToolbar();
    const fake = document.createElement('button');
    fake.textContent = 'Hosted control';
    second.holder.append(fake);
    const rootEl = shadow.querySelector<HTMLElement>('.root')!;

    // Everything in the main root is excluded: nothing usable is left there
    toolbar.focusFallback(rootEl);
    expect(second.root.activeElement).toBeNull();

    roots.add(second.root);
    toolbar.focusFallback(rootEl);
    expect(second.root.activeElement).toBe(fake);
  });

  it('skips a hosted control that is not rendered (isVisiblyUsable)', () => {
    const { shadow, second, roots, toolbar } = setupToolbar();
    const hidden = document.createElement('button');
    hidden.textContent = 'Not rendered';
    hidden.checkVisibility = () => false;
    const shown = document.createElement('button');
    shown.textContent = 'Rendered';
    shown.checkVisibility = () => true;
    second.holder.append(hidden, shown);
    roots.add(second.root);

    toolbar.focusFallback(shadow.querySelector('.root')!);
    expect(second.root.activeElement).toBe(shown);
  });

  it('syncs pressed/expanded state parts in hosted roots', () => {
    const { second, roots, toolbar, state } = setupToolbar();
    const btn = document.createElement('button');
    btn.setAttribute('part', 'control');
    btn.setAttribute('aria-pressed', 'true');
    second.holder.append(btn);

    toolbar.sync(state);
    expect(btn.getAttribute('part')).toBe('control');

    roots.add(second.root);
    toolbar.sync(state);
    expect(btn.getAttribute('part')).toBe('control pressed');
    btn.setAttribute('aria-pressed', 'false');
    toolbar.sync(state);
    expect(btn.getAttribute('part')).toBe('control');
  });

  it('preserves focus held in a hosted root before hiding its container (preserveFocusBeforeHide)', () => {
    const state = createInitialState();
    const { shadow, second, roots, toolbar } = setupToolbar(state);
    const statusBar = shadow.querySelector<HTMLElement>('.status-bar')!;
    const statusBtn = document.createElement('button');
    statusBar.append(statusBtn);
    second.holder.append(statusBar);
    roots.add(second.root);
    statusBtn.focus();
    expect(second.root.activeElement).toBe(statusBtn);

    state.disabledFeatures = new Set([...state.disabledFeatures, 'status-bar']);
    toolbar.sync(state);
    expect(statusBar.hidden).toBe(true);
    // Focus left the hidden status bar for the first fallback candidate (Help, in the main root)
    expect(second.root.activeElement).toBeNull();
    expect(shadow.activeElement).toBe(shadow.querySelector('[data-action="open-help"]'));
  });

  it('returns early from offset/warp blur and change while a region is moving', () => {
    const { shadow, cb, toolbar } = setupToolbar();
    for (const [ref, invalid, set] of [
      ['offset-x-input', 'onOffsetInvalidInput', 'onOffsetSet'],
      ['warp-x-input', 'onWarpInvalidInput', 'onWarpCoordSet'],
    ] as const) {
      const input = shadow.querySelector<HTMLInputElement>(`[data-ref="${ref}"]`)!;
      input.focus();
      input.value = '';
      toolbar.setRegionMoving(true);
      input.dispatchEvent(new Event('change'));
      input.blur();
      expect(cb[invalid]).not.toHaveBeenCalled();
      expect(cb[set]).not.toHaveBeenCalled();

      // Not moving: today's behaviour (the empty draft is reported as invalid on blur)
      toolbar.setRegionMoving(false);
      input.focus();
      input.value = '';
      input.blur();
      expect(cb[invalid]).toHaveBeenCalledTimes(1);
      input.focus();
      input.value = '12';
      input.dispatchEvent(new Event('change'));
      expect(cb[set]).toHaveBeenCalledWith('x', 12);
      input.blur();
    }
  });
});

describe('StageRenderer focus checks', () => {
  it('consults the injected getActiveElement, not the main root only', () => {
    const shadow = mainRoot();
    let active: Element | null = null;
    const cb = callbacks<StageRendererCallbacks>({ getActiveElement: () => active });
    const renderer = new StageRenderer(shadow, cb);
    const state = createInitialState();
    renderer.render(state);
    const emptyState = shadow.querySelector<HTMLElement>('[data-ref="empty-state"]')!;
    expect(cb['onPreserveFocus']).not.toHaveBeenCalled();

    // Focus reported inside the empty state (as a hosted root would report it): re-rendering it
    // preserves focus first, although the main root itself holds none
    active = emptyState.firstElementChild ?? emptyState;
    delete emptyState.dataset['renderKey'];
    expect(shadow.activeElement).toBeNull();
    renderer.render(state);
    expect(cb['onPreserveFocus']).toHaveBeenCalledWith(emptyState);
  });
});
