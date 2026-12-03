import { afterEach, describe, expect, it } from 'vitest';
import { defineY11nImageCompare, FEATURES } from '../../src/index';
import type { Y11nImageCompare } from '../../src/index';

const DATA_IMG_A = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="blue"/></svg>')}`;
const DATA_IMG_B = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="red"/></svg>')}`;

function createComponent(attrs: Record<string, string> = {}): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.append(el);
  el.images = [
    { src: DATA_IMG_A, alt: 'First', label: 'A' },
    { src: DATA_IMG_B, alt: 'Second', label: 'B' },
  ];
  return el;
}

function q<T extends HTMLElement = HTMLElement>(el: Y11nImageCompare, selector: string): T {
  return el.shadowRoot!.querySelector<T>(selector)!;
}

/** Hidden itself or inside a hidden ancestor */
function isHidden(node: HTMLElement): boolean {
  return node.closest('[hidden]') !== null;
}

function pressKey(el: Y11nImageCompare, key: string): KeyboardEvent {
  const viewport = q(el, '[data-ref="stage-viewport"]');
  viewport.focus();
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  viewport.dispatchEvent(ev);
  return ev;
}

afterEach(() => {
  // happy-dom keeps a dangling focus pointer if a focused shadow element is removed: blur first
  for (const el of document.body.querySelectorAll('*')) {
    (el.shadowRoot?.activeElement as HTMLElement | null | undefined)?.blur();
  }
  document.body.innerHTML = '';
});

describe('feature opt-out attributes', () => {
  it('has every feature on by default', () => {
    const el = createComponent();
    expect(el.disabledFeatures).toEqual([]);
    expect(isHidden(q(el, '.toolbar'))).toBe(false);
    expect(isHidden(q(el, '[data-ref="mode-bar"]'))).toBe(false);
    expect(isHidden(q(el, '.status-bar'))).toBe(false);
    expect(isHidden(q(el, '.sbs-pane-header'))).toBe(false);
  });

  it('barebones removes all chrome and stage input, and restores it when removed', () => {
    const el = createComponent({ barebones: '' });
    expect(el.disabledFeatures).toEqual([...FEATURES]);

    expect(isHidden(q(el, '.toolbar'))).toBe(true);
    expect(isHidden(q(el, '[data-ref="mode-bar"]'))).toBe(true);
    expect(isHidden(q(el, '#y11n-inspector'))).toBe(true);
    expect(isHidden(q(el, '.status-bar'))).toBe(true);
    for (const header of el.shadowRoot!.querySelectorAll<HTMLElement>('.sbs-pane-header')) {
      expect(isHidden(header)).toBe(true);
    }
    // Side-by-Side with no zoom, pan or shortcuts has no keyboard input: not a tab stop
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.getAttribute('tabindex')).toBe('-1');

    // The images are still rendered
    expect(isHidden(q(el, '[data-ref="sbs-grid"]'))).toBe(false);

    el.removeAttribute('barebones');
    expect(el.disabledFeatures).toEqual([]);
    expect(isHidden(q(el, '.toolbar'))).toBe(false);
    expect(isHidden(q(el, '.status-bar'))).toBe(false);
    expect(viewport.getAttribute('tabindex')).toBe('0');
  });

  it('keeps the mode interaction in barebones Toggle mode', () => {
    const el = createComponent({ barebones: '', mode: 'toggle' });
    expect(isHidden(q(el, '[data-ref="stage-badge"]'))).toBe(true);
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.getAttribute('tabindex')).toBe('0');
    expect(q(el, '#y11n-stage-instructions').textContent).toBe(
      'Interactive comparison viewport. When focused, use Space or Enter to switch images.',
    );
    expect(el.activeIndex).toBe(0);
    pressKey(el, ' ');
    expect(el.activeIndex).toBe(1);
  });

  it('no-zoom hides zoom buttons and ignores zoom input but keeps the zoom property', () => {
    const el = createComponent({ 'no-zoom': '' });
    expect(isHidden(q(el, '[data-action="zoom-in"]'))).toBe(true);
    expect(isHidden(q(el, '[data-action="reset-view"]'))).toBe(true);
    expect(isHidden(q(el, '[data-action="toggle-wheel-zoom"]'))).toBe(true);
    expect(isHidden(q(el, '.toolbar'))).toBe(false);

    expect(pressKey(el, '+').defaultPrevented).toBe(false);
    expect(el.zoom).toBe(0);

    const wheel = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    q(el, '[data-ref="stage-viewport"]').dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
    expect(el.zoom).toBe(0);

    el.zoom = 2;
    expect(el.zoom).toBe(2);
  });

  it('no-pan leaves arrow keys to the page and hides the Pan Pad', () => {
    const el = createComponent({ 'no-pan': '', zoom: '4' });
    expect(isHidden(q(el, '.pan-pad'))).toBe(true);
    expect(pressKey(el, 'ArrowRight').defaultPrevented).toBe(false);

    el.removeAttribute('no-pan');
    expect(pressKey(el, 'ArrowRight').defaultPrevented).toBe(true);
  });

  it('no-shortcuts ignores character keys and locks the help-dialog checkbox', () => {
    const el = createComponent({ 'no-shortcuts': '' });
    const checkbox = q<HTMLInputElement>(el, '[data-ref="shortcuts-enabled-checkbox"]');
    expect(checkbox.checked).toBe(false);
    expect(checkbox.disabled).toBe(true);

    expect(pressKey(el, '2').defaultPrevented).toBe(false);
    expect(el.activeIndex).toBe(0);
    // Arrow-key pan is not a character shortcut and keeps working
    expect(pressKey(el, 'ArrowLeft').defaultPrevented).toBe(true);
  });

  it('no-help hides the help button and ignores "?"', () => {
    const el = createComponent({ 'no-help': '' });
    expect(isHidden(q(el, '[data-action="open-help"]'))).toBe(true);
    expect(pressKey(el, '?').defaultPrevented).toBe(false);
    expect(q<HTMLDialogElement>(el, '[data-ref="shortcuts-dialog"]').hasAttribute('open')).toBe(false);
  });

  it('no-crosshair hides crosshair toggles and ignores C', () => {
    const el = createComponent({ 'no-crosshair': '' });
    expect(isHidden(q(el, '[data-action="toggle-crosshair"]'))).toBe(true);
    expect(isHidden(q(el, '[data-ref="keyboard-crosshair-btn"]'))).toBe(true);
    expect(pressKey(el, 'c').defaultPrevented).toBe(false);
  });

  it('no-labels hides pane headers, the stage badge and the Labels button', () => {
    const el = createComponent({ 'no-labels': '' });
    expect(isHidden(q(el, '[data-action="toggle-labels"]'))).toBe(true);
    expect(isHidden(q(el, '.sbs-pane-header'))).toBe(true);
    el.mode = 'fade';
    expect(isHidden(q(el, '[data-ref="stage-badge"]'))).toBe(true);
  });

  it('no-inspector hides Transform & Align and the warp handles', () => {
    const el = createComponent({ fit: 'warp' });
    expect(isHidden(q(el, '[data-ref="warp-overlay"]'))).toBe(false);
    q<HTMLButtonElement>(el, '[data-action="toggle-inspector"]').click();
    expect(isHidden(q(el, '#y11n-inspector'))).toBe(false);

    el.setAttribute('no-inspector', '');
    expect(isHidden(q(el, '[data-action="toggle-inspector"]'))).toBe(true);
    expect(isHidden(q(el, '#y11n-inspector'))).toBe(true);
    expect(isHidden(q(el, '[data-ref="warp-overlay"]'))).toBe(true);
  });

  it('hides the toolbar once every group in it is turned off', () => {
    const el = createComponent({
      'no-mode-switcher': '',
      'no-zoom': '',
      'no-labels': '',
      'no-inspector': '',
    });
    expect(isHidden(q(el, '.toolbar'))).toBe(false);
    el.setAttribute('no-help', '');
    expect(isHidden(q(el, '.toolbar'))).toBe(true);
  });

  it('treats ="false" as not set', () => {
    const el = createComponent({ 'no-status-bar': 'false' });
    expect(el.disabledFeatures).toEqual([]);
    expect(isHidden(q(el, '.status-bar'))).toBe(false);
  });

  it('moves focus out of a control the author removes', () => {
    const el = createComponent({ mode: 'toggle' });
    const labelsBtn = q<HTMLButtonElement>(el, '[data-action="toggle-labels"]');
    labelsBtn.focus();
    expect(el.shadowRoot!.activeElement).toBe(labelsBtn);

    el.setAttribute('barebones', '');
    // Toolbar is gone; focus lands on the stage, the only focusable part left
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-ref="stage-viewport"]'));
  });
});

describe('modes attribute', () => {
  const visibleModeButtons = (el: Y11nImageCompare): string[] =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>('.mode-btn')]
      .filter((b) => !isHidden(b))
      .map((b) => b.dataset['mode']!);

  it('allows every mode when unset', () => {
    const el = createComponent();
    expect(el.modes).toEqual(['side-by-side', 'toggle', 'fade', 'wipe', 'onion-skin', 'difference']);
    expect(visibleModeButtons(el)).toHaveLength(6);
  });

  it('shows only the listed modes and falls back to the first one listed', () => {
    const el = createComponent({ modes: 'difference fade' });
    expect(el.modes).toEqual(['difference', 'fade']);
    expect(visibleModeButtons(el)).toEqual(['fade', 'difference']);
    expect(el.mode).toBe('difference');
    expect(el.getAttribute('mode')).toBe('difference');
  });

  it('keeps an allowed initial mode regardless of attribute order', () => {
    const el = createComponent({ mode: 'fade', modes: 'toggle, fade' });
    expect(el.mode).toBe('fade');
  });

  it('coerces disallowed modes set by attribute or property', () => {
    const el = createComponent({ modes: 'fade toggle' });
    el.setAttribute('mode', 'difference');
    expect(el.mode).toBe('fade');
    expect(el.getAttribute('mode')).toBe('fade');
    el.mode = 'toggle';
    expect(el.mode).toBe('toggle');
    el.mode = 'onion-skin';
    expect(el.mode).toBe('fade');
  });

  it('hides the mode switcher when only one mode is allowed', () => {
    const el = createComponent({ modes: 'toggle' });
    expect(el.mode).toBe('toggle');
    expect(isHidden(q(el, '.mode-group'))).toBe(true);
    expect(isHidden(q(el, '.toolbar'))).toBe(false);
  });

  it('switches away when the current mode is removed, and restores all modes on removal', () => {
    const el = createComponent({ mode: 'onion-skin' });
    el.modes = ['fade', 'difference'];
    expect(el.getAttribute('modes')).toBe('fade difference');
    expect(el.mode).toBe('fade');

    el.modes = null;
    expect(el.hasAttribute('modes')).toBe(false);
    expect(visibleModeButtons(el)).toHaveLength(6);
    expect(el.mode).toBe('fade');
  });

  it('warns about unknown tokens and treats a list with no valid modes as unset', () => {
    const el = createComponent();
    const warnings: string[] = [];
    el.addEventListener('y11n-warning', (e) => warnings.push((e as CustomEvent).detail.code));
    el.setAttribute('modes', 'fade slider');
    expect(warnings).toEqual(['INVALID_MODES']);
    expect(el.modes).toEqual(['fade']);

    el.setAttribute('modes', 'slider');
    expect(el.modes).toHaveLength(6);
  });

  it('ignores mode buttons for disallowed modes', () => {
    const el = createComponent({ modes: 'side-by-side fade' });
    // Hidden buttons can still receive synthetic clicks; the component must refuse them
    q<HTMLButtonElement>(el, '.mode-btn[data-mode="difference"]').click();
    expect(el.mode).toBe('side-by-side');
    q<HTMLButtonElement>(el, '.mode-btn[data-mode="fade"]').click();
    expect(el.mode).toBe('fade');
  });
});

describe('opt-out review fixes', () => {
  it.each([
    ['modes="fade toggle" mode="toggle"', 'y11n-upgrade-order-a'],
    ['mode="toggle" modes="fade toggle"', 'y11n-upgrade-order-b'],
  ])('keeps an allowed mode on upgrade regardless of attribute order (%s)', (attrs, tag) => {
    document.body.innerHTML = `<${tag} ${attrs}></${tag}>`;
    defineY11nImageCompare(tag);
    const el = document.querySelector(tag) as Y11nImageCompare;
    expect(el.mode).toBe('toggle');
    expect(el.getAttribute('mode')).toBe('toggle');
  });

  it('never reserves touch for panning when the unlock button is gone', () => {
    const el = createComponent({ zoom: '3' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.classList.contains('is-zoomed')).toBe(true);
    el.setAttribute('no-zoom', '');
    expect(viewport.classList.contains('is-zoomed')).toBe(false);
    el.removeAttribute('no-zoom');
    el.setAttribute('no-pan', '');
    expect(viewport.classList.contains('is-zoomed')).toBe(false);
  });

  it('hides stage instructions when the stage has no keyboard input', () => {
    const el = createComponent({ barebones: '' });
    expect(isHidden(q(el, '#y11n-stage-instructions'))).toBe(true);
    el.mode = 'toggle';
    expect(isHidden(q(el, '#y11n-stage-instructions'))).toBe(false);
  });

  it('lists only shortcuts that work in Help', () => {
    const el = createComponent({ 'no-zoom': '' });
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.shortcuts-table tbody tr')];
    const visibleText = rows.filter((r) => !r.hidden).map((r) => r.textContent ?? '');
    expect(visibleText.some((t) => t.includes('Zoom'))).toBe(false);
    expect(visibleText.some((t) => t.includes('Pan viewport'))).toBe(true);
    el.setAttribute('no-shortcuts', '');
    const left = rows.filter((r) => !r.hidden).map((r) => r.textContent ?? '');
    expect(left.some((t) => t.includes('Jump directly'))).toBe(false);
  });

  it('keeps focus in the component when the stage stops being focusable', () => {
    const el = createComponent({ mode: 'fade', 'no-toolbar': '', 'no-pan': '' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    viewport.focus();
    expect(el.shadowRoot!.activeElement).toBe(viewport);
    // The user turns shortcuts off: with no pan either, the stage has no keyboard input left
    const checkbox = q<HTMLInputElement>(el, '[data-ref="shortcuts-enabled-checkbox"]');
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(viewport.getAttribute('tabindex')).toBe('-1');
    // Focus moves to the first control still on screen (the mode options bar), not to <body>
    const active = el.shadowRoot!.activeElement as HTMLElement | null;
    expect(active).not.toBeNull();
    expect(q(el, '[data-ref="mode-bar"]').contains(active)).toBe(true);
  });
});

describe('opt-out review fixes, round 2', () => {
  it('hides Toggle-only shortcuts when Toggle is not allowed, and says when none apply', () => {
    const el = createComponent({
      modes: 'fade',
      'no-shortcuts': '',
      'no-pan': '',
      'no-zoom': '',
      'no-inspector': '',
    });
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.shortcuts-table tbody tr')];
    expect(rows.filter((r) => !r.hidden).map((r) => r.textContent)).toEqual([
      'No keyboard shortcuts are available in this comparison.',
    ]);
  });

  it('falls back to the first listed mode for an unknown mode name', () => {
    const el = createComponent({ modes: 'fade side-by-side' });
    el.setAttribute('mode', 'bogus');
    expect(el.mode).toBe('fade');
    expect(el.getAttribute('mode')).toBe('fade');
  });

  it('warns once about an invalid modes value set before connecting', () => {
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    const warnings: string[] = [];
    el.addEventListener('y11n-warning', (e) => warnings.push((e as CustomEvent).detail.code));
    el.modes = 'fade slider';
    document.body.append(el);
    expect(warnings).toEqual(['INVALID_MODES']);
  });
});

describe('opt-out review fixes, round 3', () => {
  it('lets the browser pinch-zoom when component zoom is off', () => {
    const el = createComponent({ barebones: '' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.classList.contains('native-pinch')).toBe(true);
    el.removeAttribute('barebones');
    expect(viewport.classList.contains('native-pinch')).toBe(false);
  });

  it('does not switch images on a two-finger touch in Toggle with no-zoom', () => {
    const el = createComponent({ mode: 'toggle', 'no-zoom': '' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    const fire = (type: string, id: number) =>
      viewport.dispatchEvent(
        new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: 10, clientY: 10, bubbles: true, button: 0 }),
      );
    fire('pointerdown', 1);
    fire('pointerdown', 2);
    fire('pointerup', 1);
    fire('pointerup', 2);
    expect(el.activeIndex).toBe(0);
    // A one-finger tap still switches
    fire('pointerdown', 3);
    fire('pointerup', 3);
    expect(el.activeIndex).toBe(1);
  });

  it('hides crosshair and character-key help when they cannot be used', () => {
    const el = createComponent({ modes: 'fade' });
    const visible = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.shortcuts-table tbody tr')]
        .filter((r) => !r.hidden)
        .map((r) => r.textContent ?? '');
    expect(visible().some((t) => t.includes('crosshair in Side-by-Side'))).toBe(false);
    expect(visible().some((t) => t.includes('Jump directly'))).toBe(true);

    const checkbox = q<HTMLInputElement>(el, '[data-ref="shortcuts-enabled-checkbox"]');
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(visible().some((t) => t.includes('Jump directly'))).toBe(false);
    expect(visible().some((t) => t.includes('Pan viewport'))).toBe(true);
  });

  it('rewrites an unknown mode name when modes is set, even if it falls back to Side-by-Side', () => {
    const el = createComponent({ modes: 'side-by-side fade' });
    el.setAttribute('mode', 'slider');
    expect(el.mode).toBe('side-by-side');
    expect(el.getAttribute('mode')).toBe('side-by-side');
  });
});

describe('opt-out review fixes, round 4', () => {
  it.each([
    ['mode="wipe" modes="fade side-by-side"', 'y11n-upgrade-order-c'],
    ['modes="fade side-by-side" mode="wipe"', 'y11n-upgrade-order-d'],
  ])('falls back to the first listed mode on upgrade in either order (%s)', (attrs, tag) => {
    document.body.innerHTML = `<${tag} ${attrs}></${tag}>`;
    defineY11nImageCompare(tag);
    const el = document.querySelector(tag) as Y11nImageCompare;
    expect(el.mode).toBe('fade');
    expect(el.getAttribute('mode')).toBe('fade');
  });

  it('documents Crosshair Cursor keys whenever the cursor can be turned on', () => {
    const el = createComponent({
      modes: 'side-by-side',
      'no-pan': '',
      'no-zoom': '',
      'no-inspector': '',
      'no-shortcuts': '',
    });
    const visible = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.shortcuts-table tbody tr')]
        .filter((r) => !r.hidden)
        .map((r) => r.textContent ?? '');
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toContain('While Crosshair Cursor is active');
    el.setAttribute('no-crosshair', '');
    expect(visible()).toEqual(['No keyboard shortcuts are available in this comparison.']);
  });
});

describe('opt-out review fixes, round 5', () => {
  it('stops plain-wheel zoom once neither Wheel Zoom toggle is reachable', () => {
    const el = createComponent();
    q<HTMLButtonElement>(el, '[data-action="toggle-wheel-zoom"]').click();
    const wheel = () => {
      const ev = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
      q(el, '[data-ref="stage-viewport"]').dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(wheel()).toBe(true);
    el.setAttribute('no-controls', '');
    expect(wheel()).toBe(true); // still reachable in Transform & Align
    el.setAttribute('no-inspector', '');
    expect(wheel()).toBe(false);
  });

  it('does not offer a one-way shortcuts switch when Help is only reachable by "?"', () => {
    const el = createComponent();
    const label = q<HTMLInputElement>(el, '[data-ref="shortcuts-enabled-checkbox"]').closest('label')!;
    expect(isHidden(label)).toBe(false);
    el.setAttribute('no-toolbar', '');
    expect(isHidden(label)).toBe(true);
  });

  it('returns to Side-by-Side when mode is removed and Side-by-Side is allowed', () => {
    const el = createComponent({ modes: 'fade side-by-side' });
    expect(el.mode).toBe('side-by-side');
    el.mode = 'fade';
    el.removeAttribute('mode');
    expect(el.mode).toBe('side-by-side');
  });

  it('documents only the current mode’s keys when the user cannot switch modes', () => {
    const el = createComponent({ mode: 'fade', 'no-mode-switcher': '' });
    const visible = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.shortcuts-table tbody tr')]
      .filter((r) => !r.hidden)
      .map((r) => r.textContent ?? '');
    expect(visible.some((t) => t.includes('Toggle next image'))).toBe(false);
    expect(visible.some((t) => t.includes('Crosshair Cursor'))).toBe(false);
  });
});

describe('opt-out review fixes, round 6', () => {
  it('leaves focus on a stage the user focused while it is out of the Tab order', () => {
    const el = createComponent({ mode: 'fade', 'no-pan': '', 'no-shortcuts': '' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.getAttribute('tabindex')).toBe('-1');
    viewport.focus();
    el.fade = 75;
    expect(el.shadowRoot!.activeElement).toBe(viewport);
  });

  it('reflects the fallback when the mode setter asks for a disallowed mode', () => {
    const el = createComponent({ modes: 'side-by-side fade' });
    expect(el.hasAttribute('mode')).toBe(false);
    el.mode = 'toggle';
    expect(el.mode).toBe('side-by-side');
    expect(el.getAttribute('mode')).toBe('side-by-side');
  });
});

describe('opt-out review fixes, round 7', () => {
  it('stops plain-wheel zoom when modes locks out the Side-by-Side toggle', () => {
    const el = createComponent({ 'no-inspector': '' });
    q<HTMLButtonElement>(el, '[data-action="toggle-wheel-zoom"]').click();
    const wheel = () => {
      const ev = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
      q(el, '[data-ref="stage-viewport"]').dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(wheel()).toBe(true);
    el.setAttribute('modes', 'fade');
    expect(wheel()).toBe(false);
  });

  it('labels the zoomed-stage button plain "Fit" when the stage never reserves touch', () => {
    const el = createComponent({ zoom: '2' });
    const btn = q<HTMLButtonElement>(el, '[data-ref="stage-scroll-unlock-btn"]');
    expect(btn.textContent).toBe('Fit (Unlock Scroll)');
    el.setAttribute('no-pan', '');
    expect(btn.textContent).toBe('Fit');
  });
});

describe('opt-out review fixes, round 8', () => {
  it('fires INVALID_MODES after the mode has settled on an allowed one', () => {
    const el = createComponent();
    let modeInListener: string | null = null;
    el.addEventListener('y11n-warning', () => {
      modeInListener = el.mode;
    });
    el.modes = 'fade typo';
    expect(modeInListener).toBe('fade');
  });
});

describe('opt-out review fixes, round 9', () => {
  it('leaves all touch gestures to the page when the stage handles none', () => {
    const el = createComponent({ barebones: '' });
    const viewport = q(el, '[data-ref="stage-viewport"]');
    expect(viewport.classList.contains('native-touch')).toBe(true);
    el.removeAttribute('barebones');
    el.setAttribute('no-zoom', '');
    expect(viewport.classList.contains('native-touch')).toBe(false);
    expect(viewport.classList.contains('native-pinch')).toBe(true);
    // Native pinch also applies with too few images to compare
    el.images = [{ src: DATA_IMG_A, alt: 'Only' }];
    expect(viewport.classList.contains('native-pinch')).toBe(true);
  });

  it('names shortcut keys in tooltips only while shortcuts work', () => {
    const el = createComponent();
    const zoomIn = q(el, '[data-action="zoom-in"]');
    expect(zoomIn.title).toBe('Zoom in (+)');
    el.setAttribute('no-shortcuts', '');
    expect(zoomIn.title).toBe('Zoom in');
    expect(q(el, '[data-action="open-help"]').title).toBe('Keyboard shortcuts');
  });

  it('tells screen-reader users about "?" when it is the only way into Help', () => {
    const el = createComponent({ 'no-toolbar': '' });
    expect(q(el, '#y11n-stage-instructions').textContent).toContain('question mark for help');
  });
});

describe('measure-diff (component)', () => {
  it('turning it off publishes unavailable/disabled once; "false" is off', () => {
    const el = createComponent({ 'measure-diff': '' }) as unknown as HTMLElement & { measureDiff: boolean };
    const seen: Array<{ status: string; reason: string | null }> = [];
    el.addEventListener('y11n-diff-change', (e) => seen.push((e as CustomEvent).detail));
    el.setAttribute('measure-diff', 'false');
    expect(el.measureDiff).toBe(false);
    el.removeAttribute('measure-diff');
    expect(seen).toEqual([expect.objectContaining({ status: 'unavailable', reason: 'disabled' })]);
  });
});
