import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../src/index';
import type { Y11nImageCompare } from '../../src/index';
import { COMPONENT_CSS } from '../../src/component/styles';
import { diffLegendText } from '../../src/core/diff-metrics';

const SVG_A =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#1e293b"/></svg>');
const SVG_B =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#0f766e"/></svg>');
const SVG_C =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="440"><rect width="960" height="440" fill="#7c2d12"/></svg>');

function mount(attrs: Record<string, string> = {}): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.append(el);
  return el;
}

function loadImages(el: Y11nImageCompare, dims: Array<[number, number]>): void {
  const sr = el.shadowRoot!;
  const imgs = sr.querySelectorAll<HTMLImageElement>(
    el.mode === 'side-by-side' ? '.sbs-pane:not([hidden]) img' : '.overlay-canvas .stage-layer img',
  );
  dims.forEach(([w, h], i) => {
    const img = imgs[i];
    if (!img) return;
    Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true });
    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    img.dispatchEvent(new Event('load'));
  });
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('UX polish regressions and ergonomics', () => {
  it('labels Transform & Align Reference size with the pinned geometry reference after Swap (Flip)', () => {
    const el = mount({ mode: 'fade' });
    el.images = [
      { src: SVG_A, alt: 'Desktop', label: 'Desktop' },
      { src: SVG_B, alt: 'Square', label: 'Square' },
    ];
    loadImages(el, [
      [800, 500],
      [600, 600],
    ]);

    const baseOpt = el.shadowRoot!.querySelector<HTMLSelectElement>('[data-ref="fit-ref-select"]')!.options[0]!;
    expect(baseOpt.textContent).toContain('#1: Desktop');

    el.swapPair();
    expect(el.activeIndex).toBe(1);
    // Geometry stays pinned to Desktop (#1) so the dropdown must still name Desktop, not Square
    expect(baseOpt.textContent).toContain('#1: Desktop');
  });

  it('announces "Side-by-Side" cleanly without hyphen typo on mode switch', () => {
    vi.useFakeTimers();
    const el = mount({ mode: 'fade' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    el.shadowRoot!.querySelector<HTMLButtonElement>('[data-mode="side-by-side"]')!.click();
    vi.advanceTimersByTime(300);
    const live = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="live-announcer"]')!;
    expect(live.textContent).toContain('Side-by-Side');
    expect(live.textContent).not.toContain('side by-side');
  });

  it('disables Zoom In/Out at zoom bounds while keeping Reset View available', () => {
    const el = mount({ mode: 'side-by-side' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    loadImages(el, [
      [800, 500],
      [800, 500],
    ]);
    const sr = el.shadowRoot!;
    const zoomIn = sr.querySelector<HTMLButtonElement>('[data-action="zoom-in"]')!;
    const zoomOut = sr.querySelector<HTMLButtonElement>('[data-action="zoom-out"]')!;
    const resetBtn = sr.querySelector<HTMLButtonElement>('[data-action="reset-view"]')!;

    expect(resetBtn.disabled).toBe(false);
    expect(zoomIn.disabled).toBe(false);

    el.zoom = 16;
    expect(zoomIn.disabled).toBe(true);
    expect(zoomOut.disabled).toBe(false);

    el.zoom = 0.1;
    expect(zoomOut.disabled).toBe(true);
    expect(zoomIn.disabled).toBe(false);

    el.resetView();
    expect(zoomOut.disabled).toBe(false);
    expect(zoomIn.disabled).toBe(false);
  });

  it('surfaces Blink ineligibility visibly in blink-reason when clicked on ineligible images', () => {
    const el = mount({ mode: 'toggle' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A', animated: false },
      { src: SVG_B, alt: 'B', label: 'B', animated: false },
    ];
    loadImages(el, [
      [800, 500],
      [600, 600],
    ]);
    const sr = el.shadowRoot!;
    const blinkBtn = sr.querySelector<HTMLButtonElement>('[data-ref="blink-btn"]')!;
    const blinkReason = sr.querySelector<HTMLElement>('[data-ref="blink-reason"]')!;

    blinkBtn.click();
    expect(blinkBtn.getAttribute('aria-pressed')).toBe('false');
    expect(blinkReason.hidden).toBe(false);
    expect(blinkReason.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('exposes Wipe percentage readout, center reset, and Warp-in-Wipe inline notice', () => {
    const el = mount({ mode: 'wipe', fit: 'warp' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    loadImages(el, [
      [800, 500],
      [600, 600],
    ]);
    const sr = el.shadowRoot!;
    const wipeVal = sr.querySelector<HTMLElement>('[data-ref="wipe-value"]')!;
    const resetWipe = sr.querySelector<HTMLButtonElement>('[data-action="reset-wipe"]')!;
    const warpWipeNote = sr.querySelector<HTMLElement>('[data-ref="warp-wipe-note"]')!;

    expect(wipeVal.textContent).toBe('50%');
    expect(resetWipe.disabled).toBe(true);
    expect(warpWipeNote.hidden).toBe(false);

    el.wipe = 72;
    expect(wipeVal.textContent).toBe('72%');
    expect(resetWipe.disabled).toBe(false);

    resetWipe.click();
    expect(el.wipe).toBe(50);
    expect(resetWipe.disabled).toBe(true);
  });

  it('provides Fade endpoint labels and Sequence active-frame readout', () => {
    const el = mount({ mode: 'fade' });
    el.images = [
      { src: SVG_A, alt: 'First', label: 'First' },
      { src: SVG_B, alt: 'Second', label: 'Second' },
      { src: SVG_C, alt: 'Third', label: 'Third' },
    ];
    const sr = el.shadowRoot!;
    expect(sr.querySelector('[data-ref="fade-start-label"]')!.textContent).toContain('First');
    expect(sr.querySelector('[data-ref="fade-end-label"]')!.textContent).toContain('Second');

    sr.querySelector<HTMLButtonElement>('[data-action="toggle-fade-scope"]')!.click();
    expect(sr.querySelector('[data-ref="fade-start-label"]')!.textContent).toContain('1');
    expect(sr.querySelector('[data-ref="fade-end-label"]')!.textContent).toContain('3');
    const seqLabel = sr.querySelector<HTMLElement>('[data-ref="fade-sequence-label"]')!;
    expect(seqLabel.hidden).toBe(false);
    expect(seqLabel.textContent).toContain('Second');
  });

  it('hides Viewport Pan fieldset cleanly under no-pan and puts Display & Input separately', () => {
    const el = mount({ mode: 'side-by-side', 'no-pan': '' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    const sr = el.shadowRoot!;
    const panFieldset = sr.querySelector<HTMLFieldSetElement>('[data-ref="pan-fieldset"]')!;
    const displayFieldset = sr.querySelector<HTMLFieldSetElement>('[data-ref="display-fieldset"]')!;
    expect(panFieldset.hidden).toBe(true);
    expect(displayFieldset.hidden).toBe(false);
  });

  it('supports Reset All Transforms, Reset Target Offset, and multi-step Warp Undo', () => {
    const el = mount({ mode: 'fade', fit: 'warp' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    loadImages(el, [
      [800, 500],
      [600, 600],
    ]);
    const sr = el.shadowRoot!;
    // Two sequential warp steps
    sr.querySelector<HTMLButtonElement>('[data-warp-step="x:10"]')!.click();
    sr.querySelector<HTMLButtonElement>('[data-warp-step="x:10"]')!.click();
    expect(sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!.value).toBe('20');

    const undoBtn = sr.querySelector<HTMLButtonElement>('[data-ref="undo-warp-btn"]')!;
    undoBtn.click();
    expect(sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!.value).toBe('10');
    expect(undoBtn.disabled).toBe(false);

    undoBtn.click();
    expect(sr.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!.value).toBe('0');
    expect(undoBtn.disabled).toBe(true);

    // Offset target reset only resets selected target
    sr.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!.click();
    expect(sr.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('10');
    sr.querySelector<HTMLButtonElement>('[data-action="reset-target-offset"]')!.click();
    expect(sr.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('0');

    // Unified Reset All Transforms
    el.anchor = 'top-left';
    el.fitReference = 'largest';
    sr.querySelector<HTMLButtonElement>('[data-action="reset-all-transforms"]')!.click();
    expect(el.fit).toBe('contain');
    expect(el.anchor).toBe('center');
    expect(el.fitReference).toBe('base');
  });

  it('visually hides redundant flip-readout when pair pickers are visible, and formats status bar cleanly', () => {
    const el = mount({ mode: 'fade' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'Alpha' },
      { src: SVG_B, alt: 'B', label: 'Beta' },
    ];
    const sr = el.shadowRoot!;
    const flipReadout = sr.querySelector<HTMLElement>('[data-ref="flip-readout"]')!;
    expect(flipReadout.textContent).toBe('Base: Alpha. Compare: Beta.');
    expect(flipReadout.classList.contains('visually-hidden')).toBe(true);

    // In Side-by-Side (panes already label Base (A)), flip-readout stays visually hidden for SR aria-describedby
    el.mode = 'side-by-side';
    expect(flipReadout.textContent).toBe('Base: Alpha. Compare: Beta.');
    expect(flipReadout.classList.contains('visually-hidden')).toBe(true);

    const summary = sr.querySelector<HTMLElement>('[data-ref="status-summary"]')!.textContent!;
    expect(summary).toContain('Zoom: Fit');
    expect(summary).toContain('Sizing: Contain');
    expect(summary).toContain('Anchor: Center');
  });

  it('uses consistent US English, styles aria-disabled and summary focus, and stacks errors above Wipe UI', () => {
    expect(diffLegendText(false)).toContain('color');
    expect(diffLegendText(false)).not.toContain('colour');
    expect(COMPONENT_CSS).toMatch(/\.btn\[aria-disabled="true"\]/);
    expect(COMPONENT_CSS).toMatch(/:where\([^)]*summary[^)]*\):focus-visible/);
    const errZ = Number(COMPONENT_CSS.match(/\.error-card\s*\{[^}]*z-index:\s*(\d+)/)?.[1] ?? 0);
    const wipeZ = Number(COMPONENT_CSS.match(/\.wipe-ui\s*\{[^}]*z-index:\s*(\d+)/)?.[1] ?? 999);
    expect(errZ).toBeGreaterThan(wipeZ);
  });

  it('disables Onion opacity slider and shows a note when all overlay layers are unchecked', () => {
    const el = mount({ mode: 'onion-skin' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
      { src: SVG_C, alt: 'C', label: 'C' },
    ];
    const sr = el.shadowRoot!;
    sr.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!.click();
    const boxes = [...sr.querySelectorAll<HTMLInputElement>('[data-ref="onion-layers"] input[type="checkbox"]')]
      .filter((b) => !b.closest('label')?.hidden);
    for (const box of boxes) {
      box.checked = false;
      box.dispatchEvent(new Event('change'));
    }
    const slider = sr.querySelector<HTMLInputElement>('[data-ref="onion-slider"]')!;
    const emptyNote = sr.querySelector<HTMLElement>('[data-ref="onion-empty-note"]')!;
    expect(slider.disabled).toBe(true);
    expect(emptyNote.hidden).toBe(false);
  });

  it('double-clicking stage in non-Toggle/non-Wipe modes toggles Fit and 100% zoom', () => {
    const el = mount({ mode: 'side-by-side' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    loadImages(el, [
      [800, 500],
      [800, 500],
    ]);
    const vp = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    expect(el.zoom).toBe(0);
    vp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(el.zoom).toBe(1);
    vp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(el.zoom).toBe(0);
  });

  it('supports clickable Fade endpoints & sequence frame stops, hides empty selection-area, and deduplicates SBS chips', () => {
    const el = mount({ mode: 'side-by-side' });
    el.images = [
      { src: SVG_A, alt: 'First', label: 'First' },
      { src: SVG_B, alt: 'Second', label: 'Second' },
      { src: SVG_C, alt: 'Third', label: 'Third' },
    ];
    const sr = el.shadowRoot!;
    // Side-by-Side hides redundant chips (panes already have numbered headers & Set Base buttons)
    expect(sr.querySelector<HTMLElement>('[data-ref="image-chips"]')!.hidden).toBe(true);

    // Fade clickable endpoints jump to 0% and 100%
    el.mode = 'fade';
    sr.querySelector<HTMLButtonElement>('[data-action="fade-start"]')!.click();
    expect(el.fade).toBe(0);
    sr.querySelector<HTMLButtonElement>('[data-action="fade-end"]')!.click();
    expect(el.fade).toBe(100);

    // Sequence mode hides empty selection-area and exposes clickable frame stops
    sr.querySelector<HTMLButtonElement>('[data-action="toggle-fade-scope"]')!.click();
    expect(sr.querySelector<HTMLElement>('[data-ref="selection-area"]')!.hidden).toBe(true);
    const stops = sr.querySelectorAll<HTMLButtonElement>('[data-ref="fade-stops"] button:not([hidden])');
    expect(stops.length).toBe(3);
    stops[1]!.click();
    expect(el.fade).toBe(50);
    // Stage badge matches the exact stop rather than showing a blend arrow
    expect(sr.querySelector<HTMLElement>('[data-ref="stage-badge"]')!.textContent).toContain('2/3 · Second');

    // Anchor fieldset hides in stretch/warp and status bar omits Anchor
    el.fit = 'stretch';
    expect(sr.querySelector<HTMLElement>('[data-ref="anchor-fieldset"]')!.hidden).toBe(true);
    expect(sr.querySelector<HTMLElement>('[data-ref="status-summary"]')!.textContent).not.toContain('Anchor:');
  });

  it('keeps Reset All Transforms disabled during Blink even when transforms are active (P1-1)', () => {
    const PNG_1X1 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const el = mount({ mode: 'toggle' });
    el.images = [
      { src: PNG_1X1, alt: 'A', label: 'A' },
      { src: PNG_1X1, alt: 'B', label: 'B' },
    ];
    loadImages(el, [
      [100, 100],
      [100, 100],
    ]);
    el.fit = 'stretch';
    const sr = el.shadowRoot!;
    const resetAllBtn = sr.querySelector<HTMLButtonElement>('[data-action="reset-all-transforms"]')!;
    expect(resetAllBtn.disabled).toBe(false);

    const blinkBtn = sr.querySelector<HTMLButtonElement>('[data-ref="blink-btn"]')!;
    const stubCtx = {
      drawImage() {},
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    };
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => stubCtx) as unknown as typeof origGetContext;
    try {
      blinkBtn.click();
      expect(blinkBtn.getAttribute('aria-pressed')).toBe('true');
      expect(resetAllBtn.disabled).toBe(true);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it('locks Wipe Center 50% when an image is errored/loading and mirrors held Wipe value under flash-guard (P1-2)', () => {
    const el = mount({ mode: 'wipe', 'flash-guard': '' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
    ];
    el.wipe = 25;
    const sr = el.shadowRoot!;
    const resetWipeBtn = sr.querySelector<HTMLButtonElement>('[data-ref="reset-wipe-btn"]')!;
    // While images are still loading (unready), Center 50% must be disabled and not mutate wipe
    expect(resetWipeBtn.disabled).toBe(true);
    resetWipeBtn.click();
    expect(el.wipe).toBe(25);

    // Load both images -> Center 50% becomes enabled
    loadImages(el, [
      [100, 100],
      [100, 100],
    ]);
    expect(resetWipeBtn.disabled).toBe(false);

    // Exhaust flash-guard budget with alternating Wipe inputs so a subsequent change is held/deferred,
    // and verify the mode bar mirrors the held Wipe readout immediately
    const wipeRange = sr.querySelector<HTMLInputElement>('[data-ref="wipe-range"]')!;
    const wipeValue = sr.querySelector<HTMLElement>('[data-ref="wipe-value"]')!;
    for (const v of ['80', '20', '80', '20', '75']) {
      wipeRange.value = v;
      wipeRange.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(wipeValue.textContent).toBe('75%');

    // Error on compare image -> Center 50% locks again
    const imgs = sr.querySelectorAll<HTMLImageElement>('.stage-viewport img');
    imgs[1]!.dispatchEvent(new Event('error'));
    expect(resetWipeBtn.disabled).toBe(true);
  });

  it('keeps Onion Skin All Layers tint classes stable per overlay slot when an earlier overlay is unchecked (P1-3)', () => {
    const el = mount({ mode: 'onion-skin' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
      { src: SVG_C, alt: 'C', label: 'C' },
      { src: SVG_A, alt: 'D', label: 'D' },
    ];
    loadImages(el, [
      [100, 100],
      [100, 100],
      [100, 100],
      [100, 100],
    ]);
    const sr = el.shadowRoot!;
    sr.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!.click();
    sr.querySelector<HTMLButtonElement>('[data-action="toggle-onion-tint"]')!.click();

    const getLayerClass = (idx: number) =>
      sr.querySelector<HTMLElement>(`.stage-layer[data-image-index="${idx}"]`)?.className ?? '';
    expect(getLayerClass(1)).toContain('is-tint-layer-0');
    expect(getLayerClass(2)).toContain('is-tint-layer-1');
    expect(getLayerClass(3)).toContain('is-tint-layer-2');

    // Uncheck overlay #1 (index 1): overlay #2 and #3 must keep their original tint classes (matching their swatch dots)
    const boxes = [...sr.querySelectorAll<HTMLInputElement>('[data-ref="onion-layers"] input[type="checkbox"]')]
      .filter((b) => !b.closest('label')?.hidden);
    boxes[0]!.checked = false;
    boxes[0]!.dispatchEvent(new Event('change'));

    expect(getLayerClass(2)).toContain('is-tint-layer-1');
    expect(getLayerClass(3)).toContain('is-tint-layer-2');
  });

  it('clears blink error reason on selection/scope/mode changes and preserves focus when reduced motion disables blink-rate (P1-5, P1-6)', () => {
    let reduced = false;
    const listeners = new Set<() => void>();
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) =>
      ({
        get matches() {
          return query.includes('reduced-motion') ? reduced : false;
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
        addListener: (fn: () => void) => listeners.add(fn),
        removeListener: (fn: () => void) => listeners.delete(fn),
      }) as unknown as MediaQueryList) as typeof window.matchMedia;

    try {
      const el = mount({ mode: 'toggle' });
      el.images = [
        { src: SVG_A, alt: 'A', label: 'A' },
        { src: SVG_B, alt: 'B', label: 'B' },
        { src: SVG_C, alt: 'C', label: 'C' },
      ];
      const sr = el.shadowRoot!;
      const blinkBtn = sr.querySelector<HTMLButtonElement>('[data-ref="blink-btn"]')!;
      const blinkReason = sr.querySelector<HTMLElement>('[data-ref="blink-reason"]')!;
      const blinkRate = sr.querySelector<HTMLInputElement>('[data-ref="blink-rate"]')!;

      // Clicking Blink before images finish loading sets visible blinkReason
      blinkBtn.click();
      expect(blinkReason.hidden).toBe(false);

      // Switching Toggle scope must clear stale blinkErrorReason
      sr.querySelector<HTMLButtonElement>('[data-action="toggle-scope"]')!.click();
      expect(blinkReason.hidden).toBe(true);
      expect(blinkBtn.hasAttribute('aria-describedby')).toBe(false);

      // Trigger error again, then programmatic mode change must clear it too
      blinkBtn.click();
      expect(blinkReason.hidden).toBe(false);
      el.mode = 'fade';
      el.mode = 'toggle';
      expect(blinkReason.hidden).toBe(true);

      // Focus blink-rate slider, then enable prefers-reduced-motion: focus must move cleanly (not drop to null/body)
      blinkRate.focus();
      expect(sr.activeElement).toBe(blinkRate);
      reduced = true;
      for (const fn of listeners) fn();
      expect(blinkRate.disabled).toBe(true);
      expect(sr.activeElement).toBe(blinkBtn);
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('preserves ARIA table roles on diff-breakdown-table, hides toggle hint while loading, and ignores no-op warp resets & modified dblclicks (P1-8, P2-1, P2-2, P2-4, P2-5)', () => {
    const el = mount({ mode: 'toggle' });
    el.images = [
      { src: SVG_A, alt: 'A', label: 'A' },
      { src: SVG_B, alt: 'B', label: 'B' },
      { src: SVG_C, alt: 'C', label: 'C' },
      { src: SVG_A, alt: 'D', label: 'D' },
    ];
    const sr = el.shadowRoot!;

    // P2-5: Toggle hint stays hidden while active image is still loading
    const toggleHint = sr.querySelector<HTMLElement>('[data-ref="toggle-hint"]')!;
    expect(toggleHint.hidden).toBe(true);
    loadImages(el, [
      [100, 100],
      [100, 100],
      [100, 100],
      [100, 100],
    ]);
    expect(toggleHint.hidden).toBe(false);

    // P1-8: diff-breakdown-table preserves explicit ARIA table roles
    const table = sr.querySelector<HTMLTableElement>('[data-ref="diff-regions-table"]')!;
    expect(table.getAttribute('role')).toBe('table');
    expect(table.querySelector('tbody')?.getAttribute('role')).toBe('rowgroup');

    // P2-2: Onion All/None have accessible context containing visible label (WCAG 2.5.3)
    const allBtn = sr.querySelector<HTMLButtonElement>('[data-action="onion-all-layers"]')!;
    const noneBtn = sr.querySelector<HTMLButtonElement>('[data-action="onion-none-layers"]')!;
    expect(allBtn.getAttribute('aria-label')?.toLowerCase()).toContain('all');
    expect(noneBtn.getAttribute('aria-label')?.toLowerCase()).toContain('none');

    // P2-4: Reset Selected Warp on an unwarped image does not enable Undo Warp
    el.mode = 'side-by-side';
    el.fit = 'warp';
    const undoBtn = sr.querySelector<HTMLButtonElement>('[data-action="undo-warp"]')!;
    expect(undoBtn.disabled).toBe(true);
    sr.querySelector<HTMLButtonElement>('[data-action="reset-selected-warp"]')!.click();
    expect(undoBtn.disabled).toBe(true);

    // P2-1: Modified dblclick (Shift/Ctrl/Meta/Alt) does not toggle zoom
    const vp = sr.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    expect(el.zoom).toBe(0);
    vp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true, shiftKey: true }));
    expect(el.zoom).toBe(0);
  });
});
