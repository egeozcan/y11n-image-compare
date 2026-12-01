import { afterEach, describe, expect, it } from 'vitest';
import '../../src/index';
import type { Y11nImageCompare } from '../../src/index';

const IMG_1 =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>';
const IMG_2 =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="purple"/></svg>';
const IMG_3 =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="gold"/></svg>';

function setup(count = 3): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  el.images = [IMG_1, IMG_2, IMG_3].slice(0, count).map((src, i) => ({
    src,
    alt: `Sample ${i + 1}`,
    label: `Sample ${i + 1}`,
  }));
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<y11n-image-compare> accessibility invariants', () => {
  it('uses clean ARIA landmarks/roles and keeps warp handles in a sibling container (no nested-interactive)', () => {
    const el = setup(2);
    el.fit = 'warp';
    const shadow = el.shadowRoot!;

    const region = shadow.querySelector('.root')!;
    expect(region.getAttribute('role')).toBe('region');
    expect(region.getAttribute('aria-label')).toBe('Image comparison');

    const viewport = shadow.querySelector('[data-ref="stage-viewport"]')!;
    expect(viewport.getAttribute('role')).toBe('group');
    expect(viewport.getAttribute('aria-roledescription')).toBe('interactive image viewport');
    expect(viewport.getAttribute('tabindex')).toBe('0');

    const warpOverlay = shadow.querySelector('[data-ref="warp-overlay"]')!;
    expect(warpOverlay.hasAttribute('hidden')).toBe(false);
    // Sibling of viewport, NOT descendant
    expect(viewport.contains(warpOverlay)).toBe(false);
    expect(warpOverlay.querySelectorAll('button.warp-handle')).toHaveLength(4);
  });

  it('scopes single-character shortcuts strictly to focused stage viewport (WCAG 2.1.4)', () => {
    const el = setup(3);
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    const selectBase = shadow.querySelector<HTMLSelectElement>('[data-ref="select-base"]')!;

    // Switch to fade so selectBase is visible
    el.mode = 'fade';
    selectBase.focus();
    selectBase.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    // Should NOT hijack key '3' while focus is on <select>
    expect(el.activeIndex).toBe(0);

    // Focus stage viewport -> '3' selects Image 3 (index 2)
    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    expect(el.activeIndex).toBe(2);

    // Disable single-character shortcuts via checkbox -> '1' should be ignored
    const checkbox = shadow.querySelector<HTMLInputElement>('[data-ref="shortcuts-enabled-checkbox"]')!;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));

    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(el.activeIndex).toBe(2);
  });

  it('provides WCAG 2.5.7 single-pointer controls for panning, offsets, and warp corners', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;

    // Open Transform & Align inspector
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    const inspector = shadow.querySelector<HTMLElement>('#y11n-inspector')!;
    expect(inspector.hidden).toBe(false);

    // Single-pointer Pan Pad buttons exist and emit view changes
    let panEvents = 0;
    el.addEventListener('y11n-view-change', () => {
      panEvents++;
    });
    shadow.querySelector<HTMLButtonElement>('[data-pan="right"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-pan="up"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-pan="center"]')!.click();
    expect(panEvents).toBe(3);

    // Offset step buttons work without dragging
    shadow.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!.click();
    const offsetXInput = shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!;
    expect(offsetXInput.value).toBe('10');

    // Warp corner step buttons work without dragging
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-warp-step="x:10"]')!.click();
    const warpXInput = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    expect(warpXInput.value).toBe('10');
  });

  it('exposes dynamic aria-valuetext on native range sliders', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    el.mode = 'fade';
    const fadeSlider = shadow.querySelector<HTMLInputElement>('[data-ref="fade-slider"]')!;
    expect(fadeSlider.getAttribute('aria-valuetext')).toContain('50%');

    el.mode = 'onion-skin';
    const onionSlider = shadow.querySelector<HTMLInputElement>('[data-ref="onion-slider"]')!;
    expect(onionSlider.getAttribute('aria-valuetext')).toContain('50% overlay opacity');

    el.mode = 'difference';
    const diffSlider = shadow.querySelector<HTMLInputElement>('[data-ref="diff-slider"]')!;
    expect(diffSlider.getAttribute('aria-valuetext')).toContain('1 times gain');
  });

  it('includes visible button text verbatim in aria-label for WCAG 2.5.3 Label in Name', () => {
    const el = setup(3);
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const buttonsWithLabel = [...shadow.querySelectorAll<HTMLButtonElement>('button[aria-label]')];

    for (const btn of buttonsWithLabel) {
      const visibleText = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
      const ariaLabel = (btn.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim();
      // Ignore pure non-alphanumeric symbol icons (−, +, ⇄, ↑, ↓, ←, →, •)
      if (!/[a-zA-Z0-9]/.test(visibleText)) continue;
      expect(
        ariaLabel.toLowerCase(),
        `Button visible text "${visibleText}" must be contained in aria-label "${ariaLabel}"`,
      ).toContain(visibleText.toLowerCase());
    }
  });

  it('gives distinct accessible labels to Offset vs Warp form inputs and avoids nested <aside>', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const inspector = shadow.querySelector('#y11n-inspector')!;
    expect(inspector.tagName.toLowerCase()).not.toBe('aside');

    const labelTexts = [...shadow.querySelectorAll<HTMLLabelElement>('#y11n-inspector label')].map(
      (l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase(),
    );
    expect(new Set(labelTexts).size).toBe(labelTexts.length);
  });

  it('hides opacity-0 layers from assistive tech and disables viewport/toolbar controls in empty state', () => {
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    document.body.append(el);
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    const zoomInBtn = shadow.querySelector<HTMLButtonElement>('[data-action="zoom-in"]')!;
    const inspectorBtn = shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;

    expect(viewport.hasAttribute('tabindex')).toBe(false);
    expect(viewport.hasAttribute('aria-roledescription')).toBe(false);
    expect(zoomInBtn.disabled).toBe(true);
    expect(inspectorBtn.disabled).toBe(true);

    // Load 2 images and test Fade 0% -> top layer has opacity 0 -> aria-hidden="true"
    el.images = [
      { src: IMG_1, alt: 'One', label: 'One' },
      { src: IMG_2, alt: 'Two', label: 'Two' },
    ];
    expect(viewport.getAttribute('tabindex')).toBe('0');
    expect(zoomInBtn.disabled).toBe(false);

    el.mode = 'fade';
    el.fade = 0;
    const compareLayer = shadow.querySelector<HTMLElement>('.overlay-canvas .stage-layer[data-image-index="1"]')!;
    expect(compareLayer.getAttribute('aria-hidden')).toBe('true');

    el.fade = 100;
    const baseLayer = shadow.querySelector<HTMLElement>('.overlay-canvas .stage-layer[data-image-index="0"]')!;
    expect(baseLayer.getAttribute('aria-hidden')).toBe('true');
    expect(compareLayer.hasAttribute('aria-hidden')).toBe(false);
  });

  it('moves focus cleanly instead of dropping to body when quickStretchBtn hides, and avoids role=status on error cards', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const quickBtn = shadow.querySelector<HTMLButtonElement>('[data-ref="quick-stretch-btn"]')!;
    quickBtn.hidden = false;
    quickBtn.focus();
    quickBtn.click();
    expect(quickBtn.hidden).toBe(true);
    expect(shadow.activeElement).not.toBeNull();
    expect(shadow.activeElement).not.toBe(quickBtn);

    const errorCards = shadow.querySelectorAll('.error-card');
    errorCards.forEach((card) => expect(card.hasAttribute('role')).toBe(false));
    const warpErr = shadow.querySelector('[data-ref="warp-error"]')!;
    expect(warpErr.hasAttribute('role')).toBe(false);
  });

  it('prevents rapid flashing in Toggle mode by ignoring key repeat and limiting switches per second (WCAG 2.3.1)', () => {
    const el = setup(3);
    el.mode = 'toggle';
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    viewport.focus();

    // Key repeat must be ignored on discrete image-switch keys
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true }));
    expect(el.activeIndex).toBe(0);

    // Up to 2 switches within 1 second succeed; a 3rd rapid switch is rate-limited
    const nextBtn = shadow.querySelector<HTMLButtonElement>('[data-action="next-image"]')!;
    nextBtn.click();
    expect(el.activeIndex).toBe(1);
    nextBtn.click();
    expect(el.activeIndex).toBe(2);
    nextBtn.click();
    // 3rd rapid switch within 1s must be throttled
    expect(el.activeIndex).toBe(2);
  });

  it('preserves focus when active chip disappears or focused control hides on dataset/mode change', () => {
    const el = setup(3);
    el.images = Array.from({ length: 6 }, (_, i) => ({
      src: i % 2 === 0 ? IMG_1 : IMG_2,
      alt: `Img ${i + 1}`,
      label: `Img ${i + 1}`,
    }));
    el.mode = 'toggle';
    const shadow = el.shadowRoot!;
    const chip6 = shadow.querySelector<HTMLButtonElement>('[data-chip-index="5"]')!;
    chip6.focus();
    expect(shadow.activeElement).toBe(chip6);

    // Shrink dataset from 6 -> 2 while chip 6 has focus
    el.images = [
      { src: IMG_1, alt: 'Img 1', label: 'Img 1' },
      { src: IMG_2, alt: 'Img 2', label: 'Img 2' },
    ];
    expect(shadow.activeElement).not.toBeNull();
    expect(shadow.activeElement).not.toBe(chip6);
  });

  it('exposes dedicated persistent live status regions and Difference spatial breakdown / diffDescription', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const diffStatus = shadow.querySelector<HTMLElement>('[data-ref="diff-status-live"]')!;
    const datasetStatus = shadow.querySelector<HTMLElement>('[data-ref="dataset-status-live"]')!;
    expect(diffStatus.getAttribute('role')).toBe('status');
    expect(datasetStatus.getAttribute('role')).toBe('status');

    el.diffDescription = 'Header button shifted right by 12px';
    el.mode = 'difference';
    const diffDetails = shadow.querySelector<HTMLElement>('[data-ref="diff-summary-details"]')!;
    const diffDesc = shadow.querySelector<HTMLElement>('[data-ref="diff-spatial-text"]')!;
    expect(diffDetails.hidden).toBe(false);
    expect(diffDesc.textContent).toContain('Header button shifted right by 12px');
  });

  it('selects a warp corner handle on native click activation (WCAG 2.1.1 / voice control)', () => {
    const el = setup(2);
    el.fit = 'warp';
    const shadow = el.shadowRoot!;
    const brHandle = shadow.querySelector<HTMLButtonElement>('.warp-handle[data-corner="br"]')!;
    expect(brHandle.getAttribute('aria-pressed')).toBe('false');
    brHandle.click();
    expect(brHandle.getAttribute('aria-pressed')).toBe('true');
  });

  it('honors WCAG 2.5.2 pointer cancellation in Toggle mode and cancels warp drag on pointercancel/Escape', () => {
    const el = setup(2);
    el.mode = 'toggle';
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    viewport.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON: () => {} }) as DOMRect;

    // Press inside, release outside bounds -> must NOT toggle
    viewport.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0, clientX: 50, clientY: 50, bubbles: true }));
    viewport.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, button: 0, clientX: 500, clientY: 500, bubbles: true }));
    expect(el.activeIndex).toBe(0);

    // Press and release inside bounds -> toggles
    viewport.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, button: 0, clientX: 50, clientY: 50, bubbles: true }));
    viewport.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, button: 0, clientX: 50, clientY: 50, bubbles: true }));
    expect(el.activeIndex).toBe(1);

    // Warp drag cancelled via pointercancel restores original corner coordinates
    el.fit = 'warp';
    const tlHandle = shadow.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tl"]')!;
    const warpX = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    const beforeX = warpX.value;
    tlHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 3, button: 0, clientX: 20, clientY: 20, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 3, clientX: 60, clientY: 40, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 3, bubbles: true }));
    expect(warpX.value).toBe(beforeX);
  });

  it('reflects clamped offset values, sets aria-invalid/aria-describedby on invalid warp, and avoids false reset announcement', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();

    // Entering 9999 into Offset X clamps DOM input value immediately to 4000
    const offsetX = shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!;
    offsetX.value = '9999';
    offsetX.dispatchEvent(new Event('change'));
    expect(offsetX.value).toBe('4000');

    // Invalid warp coordinate sets aria-invalid and aria-describedby pointing to #y11n-warp-error
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpX = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    warpX.value = '5000';
    warpX.dispatchEvent(new Event('change'));
    expect(warpX.getAttribute('aria-invalid')).toBe('true');
    expect(warpX.getAttribute('aria-describedby')).toBe('y11n-warp-error');

    const live = shadow.querySelector<HTMLElement>('[data-ref="live-announcer"]')!;
    warpX.value = '10';
    warpX.dispatchEvent(new Event('change'));
    expect(warpX.hasAttribute('aria-invalid')).toBe(false);
    expect(live.textContent).not.toContain('Rejected');
  });

  it('closes shortcuts dialog on disconnect so it reopens cleanly on reconnect', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const helpBtn = shadow.querySelector<HTMLButtonElement>('[data-action="open-help"]')!;
    const dialog = shadow.querySelector<HTMLDialogElement>('[data-ref="shortcuts-dialog"]')!;
    helpBtn.click();
    expect(dialog.open).toBe(true);

    el.remove();
    expect(dialog.open).toBe(false);

    document.body.append(el);
    helpBtn.click();
    expect(dialog.open).toBe(true);
  });

  it('throttles rapid Difference Invert activations below WCAG 2.3.1 3-flashes/sec threshold', () => {
    const el = setup(2);
    el.mode = 'difference';
    const shadow = el.shadowRoot!;
    const invertBtn = shadow.querySelector<HTMLButtonElement>('[data-ref="diff-invert-btn"]')!;

    invertBtn.click();
    expect(invertBtn.getAttribute('aria-pressed')).toBe('true');
    invertBtn.click();
    expect(invertBtn.getAttribute('aria-pressed')).toBe('false');
    // 3rd rapid toggle within 1s must be rate-limited
    invertBtn.click();
    expect(invertBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('provides a keyboard-operated synced inspection crosshair in Side-by-Side mode (WCAG 2.1.1)', () => {
    const el = setup(2);
    el.mode = 'side-by-side';
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    const btn = shadow.querySelector<HTMLButtonElement>('[data-ref="keyboard-crosshair-btn"]')!;

    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    const cx0 = shadow.querySelector<HTMLElement>('.sbs-pane[data-pane-index="0"] .crosshair-x')!;
    const cy0 = shadow.querySelector<HTMLElement>('.sbs-pane[data-pane-index="0"] .crosshair-y')!;
    expect(cx0.hidden).toBe(false);
    expect(cy0.hidden).toBe(false);

    const prevLeft = cy0.style.left;
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(cy0.style.left).not.toBe(prevLeft);

    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(cx0.hidden).toBe(true);
  });

  it('cancels touch warp selection & geometry on out-of-stage release, ignores 2nd finger, and supports Undo (WCAG 2.5.2)', () => {
    const el = setup(2);
    el.mode = 'toggle';
    el.fit = 'warp';
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    viewport.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON: () => {} }) as DOMRect;

    const tlHandle = shadow.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tl"]')!;
    const trHandle = shadow.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tr"]')!;
    expect(tlHandle.getAttribute('aria-pressed')).toBe('true');

    // Touch TR, drag outside stage bounds, release -> TL must remain selected and geometry unchanged
    trHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 380, clientY: 10, bubbles: true }));
    trHandle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 10, pointerType: 'touch', clientX: 500, clientY: 10, bubbles: true }));
    trHandle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 10, pointerType: 'touch', clientX: 500, clientY: 10, bubbles: true }));
    expect(tlHandle.getAttribute('aria-pressed')).toBe('true');
    expect(trHandle.getAttribute('aria-pressed')).toBe('false');

    // Multi-touch: drag TL with finger 1, touch TR with finger 2, cancel finger 1 -> TL restores cleanly
    const warpX = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    const startVal = warpX.value;
    tlHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 20, clientY: 20, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 60, clientY: 20, bubbles: true }));
    trHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 380, clientY: 20, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 11, pointerType: 'touch', bubbles: true }));
    expect(warpX.value).toBe(startVal);

    // Touch-accessible Undo button reverts committed warp nudge
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-warp-step="x:10"]')!.click();
    expect(warpX.value).toBe('10');
    const undoBtn = shadow.querySelector<HTMLButtonElement>('[data-ref="undo-warp-btn"]')!;
    expect(undoBtn.disabled).toBe(false);
    undoBtn.click();
    expect(warpX.value).toBe('0');
  });

  it('scopes numeric validation errors strictly to the affected field and preserves committed values on blank/badInput (WCAG 3.3.1)', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();

    const offsetX = shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!;
    const offsetY = shadow.querySelector<HTMLInputElement>('[data-ref="offset-y-input"]')!;
    offsetX.value = '20';
    offsetX.dispatchEvent(new Event('change'));
    expect(offsetX.value).toBe('20');

    // Empty / bad input must NOT commit 0; must keep 20 and mark ONLY offsetX invalid
    offsetX.value = '';
    offsetX.dispatchEvent(new Event('change'));
    expect(offsetX.value).toBe('20');
    expect(offsetX.getAttribute('aria-invalid')).toBe('true');
    expect(offsetY.hasAttribute('aria-invalid')).toBe(false);

    // Reject TL X=5000 -> only warpX invalid on TL; switching to TR clears aria-invalid on TR
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpX = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    const warpY = shadow.querySelector<HTMLInputElement>('[data-ref="warp-y-input"]')!;
    warpX.value = '5000';
    warpX.dispatchEvent(new Event('change'));
    expect(warpX.getAttribute('aria-invalid')).toBe('true');
    expect(warpY.hasAttribute('aria-invalid')).toBe(false);

    shadow.querySelector<HTMLButtonElement>('[data-select-corner="tr"]')!.click();
    expect(warpX.hasAttribute('aria-invalid')).toBe(false);
    expect(warpY.hasAttribute('aria-invalid')).toBe(false);
  });

  it('clears obsolete Difference live status on dataset clear and publishes newly visible contributing failures (WCAG 4.1.3)', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const diffLive = shadow.querySelector<HTMLElement>('[data-ref="diff-status-live"]')!;
    const datasetLive = shadow.querySelector<HTMLElement>('[data-ref="dataset-status-live"]')!;

    el.mode = 'difference';
    diffLive.textContent = 'Difference Sample 1 vs Sample 2: 50% changed';
    el.images = [];
    expect(diffLive.textContent).toBe('');

    // Image B fails while hidden at Fade 0%, then moving Fade to 50% reveals it and updates live status
    el.images = [
      { src: IMG_1, alt: 'Good A', label: 'Good A' },
      { src: 'https://invalid.example/b.png', alt: 'Broken B', label: 'Broken B' },
    ];
    el.mode = 'fade';
    el.fade = 0;
    const imgB = shadow.querySelector<HTMLImageElement>('.overlay-canvas .stage-layer[data-image-index="1"] img')!;
    imgB.dispatchEvent(new Event('error'));
    datasetLive.textContent = '';

    el.fade = 50;
    expect(datasetLive.textContent).toContain('Failed to load Broken B');
  });

  it('restores focus to Help button when closing Help after viewport becomes unfocusable (WCAG 2.4.3)', () => {
    const el = setup(2);
    const shadow = el.shadowRoot!;
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    const dialog = shadow.querySelector<HTMLDialogElement>('[data-ref="shortcuts-dialog"]')!;
    const helpBtn = shadow.querySelector<HTMLButtonElement>('[data-action="open-help"]')!;

    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    expect(dialog.open).toBe(true);

    // Clear images while dialog is open -> stageViewport loses tabindex="0"
    el.images = [];
    expect(viewport.hasAttribute('tabindex')).toBe(false);

    dialog.dispatchEvent(new Event('close'));
    expect(shadow.activeElement).toBe(helpBtn);
  });
});
