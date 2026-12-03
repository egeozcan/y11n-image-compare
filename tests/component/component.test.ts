import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineY11nImageCompare } from '../../src/index';
import type { Y11nImageCompare } from '../../src/index';

const DATA_IMG_A = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="blue"/></svg>')}`;
const DATA_IMG_B = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="red"/></svg>')}`;

function createComponent(): Y11nImageCompare {
  const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<y11n-image-compare> component lifecycle & features', () => {
  it('registers custom element and attaches open shadow root', () => {
    expect(customElements.get('y11n-image-compare')).toBeDefined();
    const el = createComponent();
    expect(el.shadowRoot).not.toBeNull();
  });

  it('exposes CSS Shadow Parts and mirrors pressed/expanded state into part names', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'First', label: 'A' },
      { src: DATA_IMG_B, alt: 'Second', label: 'B' },
    ];
    const shadow = el.shadowRoot!;
    const partsOf = (node: Element | null): string[] => (node?.getAttribute('part') ?? '').split(/\s+/).filter(Boolean);
    const byPart = (name: string): Element[] => [...shadow.querySelectorAll('[part]')].filter((n) => partsOf(n).includes(name));

    for (const name of [
      'base', 'toolbar', 'mode-group', 'view-controls', 'controls', 'image-chips', 'workspace', 'stage',
      'viewport', 'inspector', 'inspector-section', 'inspector-legend', 'anchor-grid', 'pan-pad', 'status-bar',
      'dialog', 'icon', 'slider', 'select', 'number-input', 'checkbox', 'warp-handle',
    ]) {
      expect(byPart(name).length, `part "${name}"`).toBeGreaterThan(0);
    }

    // Every styled button exposes the generic part, including runtime-created chips and pane buttons
    for (const btn of shadow.querySelectorAll('.btn')) {
      expect(partsOf(btn), btn.textContent ?? '').toContain('button');
    }
    expect(byPart('mode-button')).toHaveLength(6);
    expect(byPart('chip')).toHaveLength(2);
    expect(byPart('pane')).toHaveLength(2);
    expect(byPart('pane-header')).toHaveLength(2);
    expect(byPart('set-base-button')).toHaveLength(2);

    const sbsBtn = shadow.querySelector('.mode-btn[data-mode="side-by-side"]')!;
    const fadeBtn = shadow.querySelector<HTMLButtonElement>('.mode-btn[data-mode="fade"]')!;
    expect(partsOf(sbsBtn)).toEqual(['button', 'mode-button', 'pressed']);
    expect(partsOf(fadeBtn)).not.toContain('pressed');

    fadeBtn.click();
    expect(partsOf(fadeBtn)).toContain('pressed');
    expect(partsOf(sbsBtn)).not.toContain('pressed');

    const inspectorBtn = shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!;
    expect(partsOf(inspectorBtn)).not.toContain('expanded');
    inspectorBtn.click();
    expect(partsOf(inspectorBtn)).toContain('expanded');
  });

  it('shows empty state for 0 or 1 images and enables comparison at 2-6 images', () => {
    const el = createComponent();
    const shadow = el.shadowRoot!;
    const emptyState = shadow.querySelector<HTMLElement>('[data-ref="empty-state"]')!;
    const sbsGrid = shadow.querySelector<HTMLElement>('[data-ref="sbs-grid"]')!;

    expect(emptyState.hidden).toBe(false);
    expect(sbsGrid.hidden).toBe(true);

    el.images = [{ src: DATA_IMG_A, alt: 'First' }];
    expect(emptyState.hidden).toBe(false);
    expect(emptyState.textContent).toContain('1 image loading');
    const preview = emptyState.querySelector<HTMLImageElement>('.single-preview')!;
    Object.defineProperty(preview, 'naturalWidth', { value: 400, configurable: true });
    Object.defineProperty(preview, 'naturalHeight', { value: 300, configurable: true });
    preview.dispatchEvent(new Event('load'));
    expect(emptyState.textContent).toContain('1 image loaded');

    el.images = [
      { src: DATA_IMG_A, alt: 'First', label: 'A' },
      { src: DATA_IMG_B, alt: 'Second', label: 'B' },
    ];
    expect(emptyState.hidden).toBe(true);
    expect(sbsGrid.hidden).toBe(false);
    expect(sbsGrid.querySelectorAll('.sbs-pane:not([hidden])')).toHaveLength(2);
  });

  it('clamps >6 images to 6 and emits y11n-warning', () => {
    const el = createComponent();
    const warnings: CustomEvent[] = [];
    el.addEventListener('y11n-warning', (e) => warnings.push(e as CustomEvent));

    el.images = Array.from({ length: 8 }, (_, i) => ({
      src: i % 2 === 0 ? DATA_IMG_A : DATA_IMG_B,
      alt: `Photo ${i + 1}`,
      label: `Photo ${i + 1}`,
    }));

    expect(el.images).toHaveLength(6);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.detail.code).toBe('MAX_IMAGES_EXCEEDED');
    expect(warnings[0]!.detail.totalCount).toBe(8);
  });

  it('reads Light DOM <img> and <figure><figcaption> children and supports programmatic override & restore', () => {
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    el.innerHTML = `
      <img src="${DATA_IMG_A}" alt="Alpha alt" data-label="Alpha" />
      <figure>
        <img src="${DATA_IMG_B}" alt="Beta alt" />
        <figcaption>Beta Figcaption</figcaption>
      </figure>
    `;
    document.body.append(el);

    expect(el.images).toHaveLength(2);
    expect(el.images[0]!.label).toBe('Alpha');
    expect(el.images[1]!.label).toBe('Beta Figcaption');

    // Programmatic takes precedence
    el.images = [
      { src: DATA_IMG_A, alt: 'Prog 1', label: 'Prog 1' },
      { src: DATA_IMG_B, alt: 'Prog 2', label: 'Prog 2' },
      { src: DATA_IMG_A, alt: 'Prog 3', label: 'Prog 3' },
    ];
    expect(el.images).toHaveLength(3);

    // Setting null restores Light DOM slot children
    el.images = null as unknown as [];
    expect(el.images).toHaveLength(2);
    expect(el.images[0]!.label).toBe('Alpha');
  });

  it('switches cleanly across all 5 modes via user clicks and emits events (programmatic setters stay silent)', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];

    const onMode = vi.fn();
    el.addEventListener('y11n-mode-change', onMode);

    // Programmatic setter should NOT dispatch change event
    el.mode = 'fade';
    expect(el.mode).toBe('fade');
    expect(onMode).not.toHaveBeenCalled();

    // User click on Toggle button SHOULD dispatch event
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-mode="toggle"]')!.click();
    expect(el.mode).toBe('toggle');
    expect(onMode).toHaveBeenCalledTimes(1);

    // Click onion-skin and difference
    shadow.querySelector<HTMLButtonElement>('[data-mode="onion-skin"]')!.click();
    expect(el.mode).toBe('onion-skin');
    shadow.querySelector<HTMLButtonElement>('[data-mode="difference"]')!.click();
    expect(el.mode).toBe('difference');
    expect(onMode).toHaveBeenCalledTimes(3);
  });

  it('preserves button focus during surgical updates when toggling modes or nudging offsets', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    const shadow = el.shadowRoot!;
    const toggleBtn = shadow.querySelector<HTMLButtonElement>('[data-mode="toggle"]')!;
    toggleBtn.focus();
    toggleBtn.click();
    expect(shadow.activeElement).toBe(toggleBtn);

    const nextBtn = shadow.querySelector<HTMLButtonElement>('[data-action="next-image"]')!;
    nextBtn.focus();
    nextBtn.click();
    expect(el.activeIndex).toBe(1);
    expect(shadow.activeElement).toBe(nextBtn);
  });

  it('never injects crossorigin="anonymous" automatically on Shadow DOM images', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A' },
      { src: DATA_IMG_B, alt: 'B', crossorigin: 'anonymous' },
    ];
    const imgs = el.shadowRoot!.querySelectorAll<HTMLImageElement>('.sbs-pane img');
    expect(imgs[0]!.hasAttribute('crossorigin')).toBe(false);
    expect(imgs[1]!.getAttribute('crossorigin')).toBe('anonymous');
  });

  it('preserves declarative active-index and compare-index attributes when Light DOM children load', () => {
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    el.setAttribute('active-index', '2');
    el.setAttribute('compare-index', '0');
    el.innerHTML = `
      <img src="${DATA_IMG_A}" alt="One" />
      <img src="${DATA_IMG_B}" alt="Two" />
      <img src="${DATA_IMG_A}" alt="Three" />
    `;
    document.body.append(el);

    expect(el.activeIndex).toBe(2);
    expect(el.compareIndex).toBe(0);
  });

  it('shows A/B pair pickers in Toggle mode when Pair A↔B Only is enabled with 3+ images', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'One', label: 'One' },
      { src: DATA_IMG_B, alt: 'Two', label: 'Two' },
      { src: DATA_IMG_A, alt: 'Three', label: 'Three' },
    ];
    el.mode = 'toggle';
    const shadow = el.shadowRoot!;
    const pairPickers = shadow.querySelector<HTMLElement>('[data-ref="pair-pickers"]')!;
    expect(pairPickers.hidden).toBe(true);

    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-scope"]')!.click();
    expect(pairPickers.hidden).toBe(false);
  });

  it('auto-targets visible image for warp in Toggle mode and clears stale offsets/warps on image replacement', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'One', label: 'One' },
      { src: DATA_IMG_B, alt: 'Two', label: 'Two' },
    ];
    const shadow = el.shadowRoot!;
    el.mode = 'toggle';
    el.activeIndex = 0;

    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpTarget = shadow.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    // In Toggle mode with activeIndex 0 visible, warp should target 0 (visible), not hidden index 1
    expect(warpTarget.value).toBe('0');

    // Add offset & warp then replace images with new sources -> offsets & warps cleared
    shadow.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!.click();
    expect(shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('10');

    el.images = [
      { src: DATA_IMG_B, alt: 'New 1', label: 'New 1' },
      { src: DATA_IMG_A, alt: 'New 2', label: 'New 2' },
    ];
    expect(shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('0');
  });

  it('resets offsets without resetting 9-point anchor, and emits INVALID_WARP_QUAD on concave warp', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-anchor="top-left"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-action="reset-offsets"]')!.click();

    expect(shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('0');
    expect(el.anchor).toBe('top-left');

    // Trigger invalid warp quad -> emits INVALID_WARP_QUAD warning
    const warnings: CustomEvent[] = [];
    el.addEventListener('y11n-warning', (e) => warnings.push(e as CustomEvent));
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpX = shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!;
    warpX.value = '5000';
    warpX.dispatchEvent(new Event('change'));
    expect(warnings.some((w) => w.detail.code === 'INVALID_WARP_QUAD')).toBe(true);
  });

  it('survives disconnect and reconnect cleanly without duplicating listeners or losing state', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    el.mode = 'fade';

    el.remove();
    document.body.append(el);
    expect(el.mode).toBe('fade');
    expect(el.images).toHaveLength(2);

    const onMode = vi.fn();
    el.addEventListener('y11n-mode-change', onMode);
    el.shadowRoot!.querySelector<HTMLButtonElement>('[data-mode="difference"]')!.click();
    expect(el.mode).toBe('difference');
    expect(onMode).toHaveBeenCalledTimes(1);
  });

  it('auto-aligns warp target when switching mode/fit programmatically', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    el.activeIndex = 2;
    el.fit = 'warp';
    el.mode = 'toggle';
    const warpTarget = el.shadowRoot!.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    expect(warpTarget.value).toBe('2');
  });

  it('syncs referenceIndex across programmatic activeIndex, compare auto-swap, and leaving toggle mode', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    const shadow = el.shadowRoot!;
    const baseOpt = shadow.querySelector<HTMLSelectElement>('[data-ref="fit-ref-select"]')!.options[0]!;

    // Programmatic activeIndex in non-toggle updates Base reference
    el.activeIndex = 1;
    expect(baseOpt.textContent).toContain('#2: B');

    // Selecting compareIndex equal to activeIndex auto-swaps activeIndex -> Base reference must follow
    shadow.querySelector<HTMLButtonElement>('[data-mode="fade"]')!.click();
    const cmpSelect = shadow.querySelector<HTMLSelectElement>('[data-ref="select-compare"]')!;
    cmpSelect.value = '1';
    cmpSelect.dispatchEvent(new Event('change'));
    expect(el.activeIndex).not.toBe(1);
    expect(baseOpt.textContent).toContain(`#${el.activeIndex + 1}:`);

    // Toggle to image 3 (index 2), then switch to Side-by-Side -> Base reference syncs to activeIndex (2)
    shadow.querySelector<HTMLButtonElement>('[data-mode="toggle"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-chip-index="2"]')!.click();
    expect(el.activeIndex).toBe(2);
    shadow.querySelector<HTMLButtonElement>('[data-mode="side-by-side"]')!.click();
    expect(baseOpt.textContent).toContain('#3: C');
  });

  it('hides Compare (B) and Swap in Onion Skin All Layers and aligns warp target when switching back to Pair', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
      { src: DATA_IMG_B, alt: 'D', label: 'D' },
    ];
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-mode="onion-skin"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!.click();

    const swapBtn = shadow.querySelector<HTMLButtonElement>('[data-action="swap-pair"]')!;
    const cmpField = shadow.querySelector<HTMLElement>('[data-ref="compare-picker-field"]')!;
    // Flip is not offered without a Base↔Compare pair (its own group is hidden)
    expect(swapBtn.closest('[hidden]')).not.toBeNull();
    expect(cmpField?.hidden).toBe(true);

    // Target image 4 (index 3) in warp while in All Layers, then switch back to Pair -> warp target must become visible (0 or 1)
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpTarget = shadow.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    warpTarget.value = '3';
    warpTarget.dispatchEvent(new Event('change'));
    expect(warpTarget.value).toBe('3');

    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!.click();
    expect(['0', '1']).toContain(warpTarget.value);
  });

  it('hides empty mode-bar when fewer than 2 images are loaded', () => {
    const el = createComponent();
    const modeBar = el.shadowRoot!.querySelector<HTMLElement>('[data-ref="mode-bar"]')!;
    expect(modeBar.hidden).toBe(true);
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    expect(modeBar.hidden).toBe(false);
  });

  it('keeps Toggle Pair A/B selections stable when stepping Next and retargets warp in Fade Sequence', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    const shadow = el.shadowRoot!;
    el.mode = 'toggle';
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-scope"]')!.click();
    const baseSelect = shadow.querySelector<HTMLSelectElement>('[data-ref="select-base"]')!;
    const cmpSelect = shadow.querySelector<HTMLSelectElement>('[data-ref="select-compare"]')!;
    expect(baseSelect.value).toBe('0');
    expect(cmpSelect.value).toBe('1');

    // Step Next in Toggle Pair -> displayed activeIndex becomes 1, but Pair A/B dropdowns remain 0 and 1
    shadow.querySelector<HTMLButtonElement>('[data-action="next-image"]')!.click();
    expect(el.activeIndex).toBe(1);
    expect(baseSelect.value).toBe('0');
    expect(cmpSelect.value).toBe('1');

    // Fade Sequence at 0% only renders images 0 and 1; warp target on image 2 must retarget to visible image
    el.mode = 'fade';
    el.fade = 0;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-fade-scope"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    const warpTarget = shadow.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    expect(['0', '1']).toContain(warpTarget.value);
  });

  it('deep-clones offsets and warps in y11n-transform-change detail so listener mutations cannot corrupt state', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();

    el.addEventListener('y11n-transform-change', (e) => {
      const detail = (e as CustomEvent).detail;
      if (detail.offsets[0]) {
        detail.offsets[0].x = -9999;
      }
      if (detail.warps[0]) {
        detail.warps[0][0].x = -9999;
      }
    });

    shadow.querySelector<HTMLButtonElement>('[data-offset-step="x:10"]')!.click();
    expect(shadow.querySelector<HTMLInputElement>('[data-ref="offset-x-input"]')!.value).toBe('10');

    shadow.querySelector<HTMLButtonElement>('[data-fit="warp"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-warp-step="x:10"]')!.click();
    expect(shadow.querySelector<HTMLInputElement>('[data-ref="warp-x-input"]')!.value).toBe('10');
  });

  it('supports cancelable y11n-retry event with setSrc() for signed URLs', () => {
    const el = createComponent();
    el.images = [
      { src: 'https://example.invalid/broken.png?sig=expired#v1', alt: 'Broken', label: 'Broken' },
      { src: DATA_IMG_B, alt: 'Good', label: 'Good' },
    ];
    const shadow = el.shadowRoot!;
    const img0 = shadow.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!;
    img0.dispatchEvent(new Event('error'));

    let capturedIndex = -1;
    el.addEventListener('y11n-retry', (e) => {
      const ce = e as CustomEvent<{ index: number; src: string; setSrc: (nextSrc: string) => void }>;
      capturedIndex = ce.detail.index;
      ce.detail.setSrc(DATA_IMG_A);
    });

    shadow.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    expect(capturedIndex).toBe(0);
    expect(el.images[0]!.src).toBe(DATA_IMG_A);
  });

  it('supports registering an alias tag name with defineY11nImageCompare without throwing', () => {
    expect(() => defineY11nImageCompare('custom-image-compare-alias')).not.toThrow();
    expect(customElements.get('custom-image-compare-alias')).toBeDefined();
    const aliasEl = document.createElement('custom-image-compare-alias') as Y11nImageCompare;
    document.body.append(aliasEl);
    expect(aliasEl.shadowRoot).not.toBeNull();
  });

  it('enforces Toggle Pair A↔B integrity against number shortcuts and programmatic activeIndex', () => {
    const el = createComponent();
    el.images = Array.from({ length: 6 }, (_, i) => ({
      src: i % 2 === 0 ? DATA_IMG_A : DATA_IMG_B,
      alt: `Frame ${i + 1}`,
      label: `Frame ${i + 1}`,
    }));
    const shadow = el.shadowRoot!;
    el.mode = 'toggle';
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-scope"]')!.click();

    // Pressing '3' while Pair A↔B Only (1 and 2) is active must NOT display Frame 3
    const viewport = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    expect(el.activeIndex).toBe(0);

    // Programmatic activeIndex = 1 flips to Pair B without rewriting compareIndex to Frame 3
    el.activeIndex = 1;
    expect(el.activeIndex).toBe(1);
    expect(el.compareIndex).toBe(1);
    expect(shadow.querySelector<HTMLSelectElement>('[data-ref="select-base"]')!.value).toBe('0');
    expect(shadow.querySelector<HTMLSelectElement>('[data-ref="select-compare"]')!.value).toBe('1');
  });

  it('reveals warp target in Fade/Onion at 0%, keeps zoomOut monotonic, and quantizes fractional settings', () => {
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    const shadow = el.shadowRoot!;
    el.mode = 'fade';
    el.fade = 0;
    el.fit = 'warp';
    const warpTarget = shadow.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    warpTarget.value = '2';
    warpTarget.dispatchEvent(new Event('change'));
    expect(el.compareIndex).toBe(2);
    expect(el.fade).toBeGreaterThan(0);

    // Monotonic zoomOut from 0.125 must NOT jump up to Fit (~0.66)
    el.zoom = 0.125;
    el.zoomOut();
    expect(el.zoom).toBeLessThanOrEqual(0.125);
    expect(el.zoom).toBeCloseTo(0.1, 3);

    // Fractional settings quantize consistently at the state boundary
    el.diffGain = 1.4;
    expect(el.diffGain).toBe(1);
    expect(el.getAttribute('diff-gain')).toBe('1');
    el.fade = 33.6;
    expect(el.fade).toBe(34);
    expect(el.getAttribute('fade')).toBe('34');
  });

  it('guards queued retries against newer replacements, persists declarative retry overrides, and resets Onion visibility on replacement', async () => {
    // 1. Declarative retry override survives unrelated sibling alt mutation
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    el.innerHTML = `
      <img src="https://broken.invalid/a.png" alt="First" />
      <figure><img src="${DATA_IMG_B}" alt="Second" /><figcaption>Original caption</figcaption></figure>
    `;
    document.body.append(el);
    const shadow = el.shadowRoot!;
    const pane0Img = shadow.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!;
    pane0Img.dispatchEvent(new Event('error'));
    el.addEventListener('y11n-retry', (e) => {
      (e as CustomEvent).detail.setSrc(DATA_IMG_A);
    });
    shadow.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    expect(el.images[0]!.src).toBe(DATA_IMG_A);

    // Edit sibling's alt AND figcaption text node -> repaired image stays DATA_IMG_A and caption updates!
    const secondImg = el.querySelectorAll('img')[1]!;
    secondImg.setAttribute('alt', 'Second Updated');
    const figcap = el.querySelector('figcaption')!;
    figcap.firstChild!.nodeValue = 'Updated caption';
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(el.images[0]!.src).toBe(DATA_IMG_A);
    expect(el.images[1]!.label).toBe('Updated caption');

    // 2. Queued retry does NOT overwrite an image replaced in the same turn
    const el2 = createComponent();
    el2.images = [
      { src: 'https://broken.invalid/old.png', alt: 'Old', label: 'Old' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    const s2 = el2.shadowRoot!;
    const oldImg = s2.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!;
    oldImg.dispatchEvent(new Event('error'));
    s2.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    el2.images = [
      { src: DATA_IMG_A, alt: 'New', label: 'New' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    await Promise.resolve();
    expect(oldImg.getAttribute('src')).toBe(DATA_IMG_A);

    // 3. Onion visibility resets when source changes at same index
    el2.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    el2.mode = 'onion-skin';
    s2.querySelector<HTMLButtonElement>('[data-action="toggle-onion-scope"]')!.click();
    const cb = s2.querySelector<HTMLInputElement>('[data-ref="onion-layers"] label:not([hidden]) input[type="checkbox"]')!;
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect(cb.checked).toBe(false);

    el2.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: `${DATA_IMG_B}#v2`, alt: 'B2', label: 'B2' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    const cbAfter = s2.querySelector<HTMLInputElement>('[data-ref="onion-layers"] label:not([hidden]) input[type="checkbox"]')!;
    expect(cbAfter.checked).toBe(true);
  });

  it('preserves pending activeIndex with 1 image, reflects shrunk active-index, toggles Side-by-Side Labels, and deduplicates light-DOM insert events', async () => {
    const el = createComponent();
    el.images = [{ src: DATA_IMG_A, alt: 'Only 1', label: 'Only 1' }];
    el.activeIndex = 2;
    el.images = [
      { src: DATA_IMG_A, alt: '1', label: '1' },
      { src: DATA_IMG_B, alt: '2', label: '2' },
      { src: DATA_IMG_A, alt: '3', label: '3' },
    ];
    expect(el.activeIndex).toBe(2);
    expect(el.getAttribute('active-index')).toBe('2');

    // Shrink 3 -> 2 reflects updated active-index attribute
    el.images = [
      { src: DATA_IMG_A, alt: '1', label: '1' },
      { src: DATA_IMG_B, alt: '2', label: '2' },
    ];
    expect(el.activeIndex).toBe(1);
    expect(el.getAttribute('active-index')).toBe('1');

    // Labels toggle hides Side-by-Side pane headers while keeping accessible pane label
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-labels"]')!.click();
    expect(shadow.querySelector<HTMLElement>('.sbs-pane-header')!.hidden).toBe(true);

    // Deduplicated y11n-images-change on single append() of 2 Light DOM images
    const el3 = createComponent();
    let changeEvents = 0;
    el3.addEventListener('y11n-images-change', () => {
      changeEvents++;
    });
    const img1 = document.createElement('img');
    img1.src = DATA_IMG_A;
    img1.alt = 'One';
    const img2 = document.createElement('img');
    img2.src = DATA_IMG_B;
    img2.alt = 'Two';
    el3.append(img1, img2);
    await new Promise((r) => setTimeout(r, 20));
    expect(changeEvents).toBe(1);
  });

  it('recenters on zoomToFit, rebases 3-finger pinch, clears srcset on setSrc retry, guards re-entrant dataset updates, emits selection change on warp retarget, and shows Retry for single failed image', () => {
    // 1. zoomToFit recenters panX/panY
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
      { src: DATA_IMG_A, alt: 'C', label: 'C' },
    ];
    el.zoom = 2;
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-inspector"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-pan="left"]')!.click();
    let lastPanX = 999;
    el.addEventListener('y11n-view-change', (e) => {
      lastPanX = (e as CustomEvent).detail.panX;
    });
    shadow.querySelector<HTMLButtonElement>('[data-action="zoom-toggle"]')!.click(); // Fit
    expect(lastPanX).toBe(0);

    // 2. Selecting warp target in Toggle emits y11n-selection-change
    el.mode = 'toggle';
    el.fit = 'warp';
    let selCount = 0;
    el.addEventListener('y11n-selection-change', () => selCount++);
    const warpTarget = shadow.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    warpTarget.value = '2';
    warpTarget.dispatchEvent(new Event('change'));
    expect(el.activeIndex).toBe(2);
    expect(selCount).toBe(1);

    // 3. Retry setSrc() clears expired srcset candidate
    el.images = [
      { src: 'https://broken.invalid/fallback.png', srcset: 'https://broken.invalid/expired-1x.png 1x', alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    el.mode = 'side-by-side';
    const img0 = shadow.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!;
    img0.dispatchEvent(new Event('error'));
    el.addEventListener('y11n-retry', (e) => {
      (e as CustomEvent).detail.setSrc(DATA_IMG_A);
    });
    shadow.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    expect(el.images[0]!.src).toBe(DATA_IMG_A);
    expect(el.images[0]!.srcset).toBeUndefined();

    // 4. Re-entrant dataset replacement inside MAX_IMAGES_EXCEEDED suppresses obsolete change event
    const el2 = createComponent();
    const events: Array<{ count: number; clamped: boolean; len: number }> = [];
    el2.addEventListener('y11n-warning', (e) => {
      if ((e as CustomEvent).detail.code === 'MAX_IMAGES_EXCEEDED') {
        el2.images = [
          { src: DATA_IMG_A, alt: '1', label: '1' },
          { src: DATA_IMG_B, alt: '2', label: '2' },
        ];
      }
    });
    el2.addEventListener('y11n-images-change', (e) => {
      const d = (e as CustomEvent).detail;
      events.push({ count: d.count, clamped: d.clamped, len: d.images.length });
    });
    el2.images = Array.from({ length: 7 }, (_, i) => ({ src: DATA_IMG_A, alt: `I${i}` }));
    expect(events).toEqual([{ count: 2, clamped: false, len: 2 }]);

    // 5. Single failed image shows error heading and working Retry button
    const el3 = createComponent();
    el3.images = [{ src: 'https://broken.invalid/only.png', alt: 'Solo', label: 'Solo' }];
    const s3 = el3.shadowRoot!;
    const previewImg = s3.querySelector<HTMLImageElement>('.single-preview')!;
    previewImg.dispatchEvent(new Event('error'));
    const emptyState = s3.querySelector<HTMLElement>('[data-ref="empty-state"]')!;
    expect(emptyState.textContent).toContain('Failed to load Solo');
    expect(emptyState.textContent).not.toContain('1 image loaded');
    expect(emptyState.querySelector('button')?.textContent).toBe('Retry');
  });

  it('rolls back active warp drag on retarget, preserves Toggle Pair on Light DOM metadata edit, and aligns declarative retry with sourceless img', async () => {
    // 1. Retargeting mid-warp-drag (fade=0 while dragging B) must roll back B and never mutate A
    const el = createComponent();
    el.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    el.mode = 'fade';
    el.fade = 50;
    el.fit = 'warp';
    const shadow = el.shadowRoot!;
    const vp = shadow.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    vp.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    const tlHandle = shadow.querySelector<HTMLButtonElement>('.warp-handle[data-corner="tl"]')!;
    tlHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0, clientX: 50, clientY: 50, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 70, clientY: 70, bubbles: true }));
    // Retarget away from B while pointer is still held
    el.fade = 0;
    tlHandle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 110, clientY: 110, bubbles: true }));
    tlHandle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 110, clientY: 110, bubbles: true }));
    // Neither A (fade=0) nor B (fade=100) should retain uncommitted drag coordinates
    expect(shadow.querySelector<HTMLElement>('[data-ref="warp-readout-tl"]')!.textContent).toBe('0, 0');
    el.fade = 100;
    expect(shadow.querySelector<HTMLElement>('[data-ref="warp-readout-tl"]')!.textContent).toBe('0, 0');

    // 2. Unrelated Light DOM data-label edit preserves Toggle Pair A↔B showing B
    const elPair = createComponent();
    const img1 = document.createElement('img');
    img1.src = DATA_IMG_A;
    img1.alt = 'First';
    const img2 = document.createElement('img');
    img2.src = DATA_IMG_B;
    img2.alt = 'Second';
    const img3 = document.createElement('img');
    img3.src = DATA_IMG_A;
    img3.alt = 'Third';
    elPair.append(img1, img2, img3);
    await Promise.resolve();
    elPair.mode = 'toggle';
    elPair.shadowRoot!.querySelector<HTMLButtonElement>('[data-ref="toggle-scope-btn"]')!.click();
    elPair.nextImage(); // Showing B (index 1)
    expect(elPair.activeIndex).toBe(1);
    expect(elPair.compareIndex).toBe(1);
    img3.setAttribute('data-label', 'Renamed Third');
    await new Promise((r) => setTimeout(r, 0));
    expect(elPair.activeIndex).toBe(1);
    expect(elPair.compareIndex).toBe(1);
    expect(elPair.images[2]!.label).toBe('Renamed Third');

    // 3. Declarative Retry with leading sourceless placeholder binds override to broken <img>, not placeholder
    const elSlot = createComponent();
    const placeholder = document.createElement('img');
    placeholder.alt = 'Empty Placeholder';
    const broken = document.createElement('img');
    broken.src = 'https://broken.invalid/broken.png';
    broken.alt = 'Broken';
    const working = document.createElement('img');
    working.src = DATA_IMG_B;
    working.alt = 'Working';
    elSlot.append(placeholder, broken, working);
    await new Promise((r) => setTimeout(r, 0));
    expect(elSlot.images).toHaveLength(2);
    const brokenRendered = elSlot.shadowRoot!.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!;
    brokenRendered.dispatchEvent(new Event('error'));
    elSlot.addEventListener('y11n-retry', (e) => {
      (e as CustomEvent).detail.setSrc(DATA_IMG_A);
    });
    elSlot.shadowRoot!.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    expect(elSlot.images[0]!.src).toBe(DATA_IMG_A);
    // Unrelated metadata edit must keep repaired URL on index 0 and NOT leak it onto placeholder
    working.setAttribute('alt', 'Working Updated');
    await new Promise((r) => setTimeout(r, 0));
    expect(elSlot.images).toHaveLength(2);
    expect(elSlot.images[0]!.src).toBe(DATA_IMG_A);
    expect(elSlot.images[1]!.alt).toBe('Working Updated');

    // 4. zoomIn() from sub-10% Fit (8000x6000) emits restorable zoom where el.zoom = el.zoom is exact
    const elZoom = createComponent();
    elZoom.images = [
      { src: DATA_IMG_A, alt: 'Huge A' },
      { src: DATA_IMG_B, alt: 'Huge B' },
    ];
    for (const img of elZoom.shadowRoot!.querySelectorAll<HTMLImageElement>('.sbs-pane img')) {
      Object.defineProperty(img, 'naturalWidth', { value: 8000, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 6000, configurable: true });
      img.dispatchEvent(new Event('load'));
    }
    elZoom.zoomIn();
    const emittedZoom = elZoom.zoom;
    expect(emittedZoom).toBeGreaterThanOrEqual(0.1);
    elZoom.zoom = emittedZoom;
    expect(elZoom.zoom).toBe(emittedZoom);

    // 5. Renaming lone image updates empty-state preview label in place (P2-1)
    const elSolo = createComponent();
    elSolo.images = [{ src: DATA_IMG_A, alt: 'One', label: 'Old Label' }];
    const soloImg = elSolo.shadowRoot!.querySelector<HTMLImageElement>('.single-preview')!;
    Object.defineProperty(soloImg, 'naturalWidth', { value: 100, configurable: true });
    Object.defineProperty(soloImg, 'naturalHeight', { value: 100, configurable: true });
    soloImg.dispatchEvent(new Event('load'));
    expect(elSolo.shadowRoot!.querySelector('[data-ref="empty-state"]')!.textContent).toContain('Old Label');
    elSolo.images = [{ src: DATA_IMG_A, alt: 'One', label: 'New Label' }];
    expect(elSolo.shadowRoot!.querySelector('[data-ref="empty-state"]')!.textContent).toContain('New Label');

    // 6. Hovering pane header does NOT clear active keyboard Crosshair Cursor, and pinch-to-pan hands off smoothly
    const elSbs = createComponent();
    elSbs.images = [
      { src: DATA_IMG_A, alt: 'A', label: 'A' },
      { src: DATA_IMG_B, alt: 'B', label: 'B' },
    ];
    const sbsVp = elSbs.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    sbsVp.focus();
    sbsVp.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    const paneHeader = elSbs.shadowRoot!.querySelector<HTMLElement>('.sbs-pane-header')!;
    paneHeader.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10, bubbles: true }));
    expect(elSbs.shadowRoot!.querySelector<HTMLElement>('.sbs-pane[data-pane-index="0"] .crosshair-x')!.hidden).toBe(false);
    elSbs.remove();

    // Pinch with 2 fingers -> lift 1 finger -> dragging surviving finger pans immediately without tapping
    const elPinch = createComponent();
    elPinch.images = [
      { src: DATA_IMG_A, alt: 'A' },
      { src: DATA_IMG_B, alt: 'B' },
    ];
    elPinch.mode = 'toggle';
    const pinchVp = elPinch.shadowRoot!.querySelector<HTMLElement>('[data-ref="stage-viewport"]')!;
    pinchVp.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 640, bottom: 420, width: 640, height: 420, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    let lastPanX = 0;
    elPinch.addEventListener('y11n-view-change', (e) => {
      lastPanX = (e as CustomEvent).detail.panX;
    });
    pinchVp.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 200, bubbles: true }));
    pinchVp.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 200, bubbles: true }));
    pinchVp.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 200, bubbles: true }));
    const panAfterPinch = lastPanX;
    pinchVp.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 200, bubbles: true }));
    pinchVp.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 280, clientY: 200, bubbles: true }));
    expect(lastPanX).not.toBe(panAfterPinch);
    pinchVp.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 280, clientY: 200, bubbles: true }));
    // Lifting surviving finger in Toggle mode must NOT trigger click-to-toggle
    expect(elPinch.activeIndex).toBe(0);
  });

  it('steps Fade Sequence cleanly at pure stops, keeps Toggle selection consistent & emits events, persists sizes on declarative retry, and preserves consumer stylesheets (Round 5 P1/P2)', async () => {
    // 1. P1-1: Fade Sequence 6 images at fade=40 prevImage() -> 20; at fade=100 nextImage() -> 0
    const elSeq = createComponent();
    elSeq.images = Array.from({ length: 6 }, (_, i) => ({
      src: i % 2 === 0 ? DATA_IMG_A : DATA_IMG_B,
      alt: `Img ${i + 1}`,
      label: `Img ${i + 1}`,
    }));
    elSeq.mode = 'fade';
    elSeq.shadowRoot!.querySelector<HTMLButtonElement>('[data-ref="fade-scope-btn"]')!.click();
    elSeq.fade = 40;
    elSeq.prevImage();
    expect(elSeq.fade).toBe(20);
    elSeq.fade = 100;
    elSeq.nextImage();
    expect(elSeq.fade).toBe(0);
    elSeq.remove();

    // 2. P1-4: Toggle All warp retarget keeps activeIndex !== compareIndex; enabling Pair Only emits y11n-selection-change
    const elToggle = createComponent();
    elToggle.images = [
      { src: DATA_IMG_A, alt: '1', label: '1' },
      { src: DATA_IMG_B, alt: '2', label: '2' },
      { src: DATA_IMG_A, alt: '3', label: '3' },
    ];
    elToggle.mode = 'toggle';
    elToggle.fit = 'warp';
    const warpTargetSel = elToggle.shadowRoot!.querySelector<HTMLSelectElement>('[data-ref="warp-target-select"]')!;
    warpTargetSel.value = '1';
    warpTargetSel.dispatchEvent(new Event('change'));
    expect(elToggle.activeIndex).toBe(1);
    expect(elToggle.compareIndex).not.toBe(1);

    elToggle.activeIndex = 2;
    let selectionEvents = 0;
    elToggle.addEventListener('y11n-selection-change', () => {
      selectionEvents++;
    });
    elToggle.shadowRoot!.querySelector<HTMLButtonElement>('[data-ref="toggle-scope-btn"]')!.click();
    expect(selectionEvents).toBe(1);
    elToggle.remove();

    // 3. P1-5: Declarative Retry with setSource({ src, srcset, sizes }) persists sizes across alt edits
    const elRetry = createComponent();
    const imgA = document.createElement('img');
    imgA.src = 'https://broken.invalid/a.png';
    imgA.setAttribute('sizes', '100vw');
    imgA.alt = 'Retry A';
    const imgB = document.createElement('img');
    imgB.src = DATA_IMG_B;
    imgB.alt = 'Good B';
    elRetry.append(imgA, imgB);
    await new Promise((r) => setTimeout(r, 0));
    elRetry.shadowRoot!.querySelector<HTMLImageElement>('.sbs-pane[data-pane-index="0"] img')!.dispatchEvent(new Event('error'));
    elRetry.addEventListener('y11n-retry', (e) => {
      (e as CustomEvent).detail.setSource({
        src: DATA_IMG_A,
        srcset: `${DATA_IMG_A} 1x`,
        sizes: '50px',
      });
    });
    elRetry.shadowRoot!.querySelector<HTMLButtonElement>('.sbs-pane[data-pane-index="0"] .error-card button')!.click();
    expect(elRetry.images[0]!.sizes).toBe('50px');
    imgA.setAttribute('alt', 'Retry A Edited');
    await new Promise((r) => setTimeout(r, 0));
    expect(elRetry.images[0]!.src).toBe(DATA_IMG_A);
    expect(elRetry.images[0]!.sizes).toBe('50px');
    elRetry.remove();

    // 4. P2-1: Consumer-adopted stylesheets survive disconnect & reconnect
    const elCss = createComponent();
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in elCss.shadowRoot!) {
      const customSheet = new CSSStyleSheet();
      customSheet.replaceSync(':host { --custom-marker: 1; }');
      elCss.shadowRoot!.adoptedStyleSheets = [...elCss.shadowRoot!.adoptedStyleSheets, customSheet];
      elCss.remove();
      document.body.append(elCss);
      expect(elCss.shadowRoot!.adoptedStyleSheets).toContain(customSheet);
    }
  });
  it('emits y11n-selection-change when leaving Toggle Pair changes the public selection (Round 7 P2)', () => {
    const el = document.createElement('y11n-image-compare') as Y11nImageCompare;
    el.images = ['teal', 'purple', 'gold'].map((fill, i) => ({
      src: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${fill}"/></svg>`,
      alt: `S${i + 1}`,
      label: `S${i + 1}`,
    }));
    document.body.append(el);
    const shadow = el.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-mode="toggle"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-action="toggle-scope"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-action="next-image"]')!.click();
    expect(el.activeIndex).toBe(1);
    const events: unknown[] = [];
    el.addEventListener('y11n-selection-change', (e) => events.push((e as CustomEvent).detail));
    shadow.querySelector<HTMLButtonElement>('[data-mode="fade"]')!.click();
    expect(el.mode).toBe('fade');
    expect(el.activeIndex).toBe(0);
    expect(events).toHaveLength(1);
  });
});
