/**
 * `moveRegion` re-focusing a moved control (insertBefore path): a destination that is not rendered
 * right after the move (an app showing its container later in the same task) gets one more try at
 * the next frame before the fallback. Focus and rendering are stubbed: happy-dom neither blurs on
 * a move nor lays anything out.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { moveRegion } from '../../src/component/region-host';

afterEach(() => {
  document.body.innerHTML = '';
});

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function setup(destination: 'panel' | 'home') {
  const host = document.createElement('div');
  document.body.append(host);
  const mainRoot = host.attachShadow({ mode: 'open' });
  const home = document.createElement('div');
  const node = document.createElement('div');
  const button = document.createElement('button');
  node.append(button);
  home.append(node);
  mainRoot.append(home);

  const panelHost = document.createElement('div');
  document.body.append(panelHost);
  const panelRoot = panelHost.attachShadow({ mode: 'open' });
  const panelFrame = document.createElement('div');
  panelRoot.append(panelFrame);

  let active: Element | null = button;
  let rendered = false;
  button.checkVisibility = () => rendered;
  button.focus = () => {
    if (button.getRootNode() === mainRoot || rendered) active = button;
  };
  const parent = destination === 'panel' ? panelFrame : home;
  if (destination === 'home') {
    // Moving back home after a detour (re-inserted at the end of its home)
    home.hidden = true;
  }
  // insertBefore drops focus, as in engines without moveBefore
  const insert = parent.insertBefore.bind(parent);
  parent.insertBefore = (<T extends Node>(n: T, ref: Node | null): T => {
    const r = insert(n, ref);
    active = null;
    return r;
  }) as typeof parent.insertBefore;

  const io = {
    getActiveElement: () => active,
    focusFallback: vi.fn(),
    setRegionMoving: vi.fn(),
  };
  return {
    io,
    button,
    move: () => moveRegion(node, parent, null, io, mainRoot),
    show: () => {
      rendered = true;
    },
    focusElsewhere: (el: Element) => {
      active = el;
    },
  };
}

describe('moveRegion into a container that is not rendered yet', () => {
  it('re-focuses the control at the next frame once the container shows (same task)', async () => {
    const t = setup('panel');
    t.move();
    expect(t.io.focusFallback).not.toHaveBeenCalled();
    t.show();
    await frame();
    expect(t.io.getActiveElement()).toBe(t.button);
    expect(t.io.focusFallback).not.toHaveBeenCalled();
  });

  it('falls back at the next frame when the container still does not show', async () => {
    const t = setup('panel');
    t.move();
    await frame();
    expect(t.io.focusFallback).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when it went elsewhere before the frame', async () => {
    const t = setup('panel');
    t.move();
    const other = document.createElement('input');
    document.body.append(other);
    t.focusElsewhere(other);
    t.show();
    await frame();
    expect(t.io.getActiveElement()).toBe(other);
    expect(t.io.focusFallback).not.toHaveBeenCalled();
  });

  it('in place: falls back at once, as before', () => {
    const t = setup('home');
    t.move();
    expect(t.io.focusFallback).toHaveBeenCalledTimes(1);
  });

  it('a rendered destination: re-focused at once, no frame needed', () => {
    const t = setup('panel');
    t.show();
    t.move();
    expect(t.io.getActiveElement()).toBe(t.button);
    expect(t.io.focusFallback).not.toHaveBeenCalled();
  });
});
