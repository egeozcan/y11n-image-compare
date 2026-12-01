import { createDefaultQuad } from '../core/homography';
import { computeFadeSequence, computeReferenceDimensions } from '../core/math';
import {
  canCompare,
  getImageOffset,
  getImageWarp,
  hasActiveTransforms,
  hasDimensionMismatch,
} from '../core/state';
import type {
  AnchorPoint,
  CompareMode,
  CompareState,
  FitMode,
  FitReference,
  WarpCornerKey,
} from '../types';

const CORNER_INDEX: Record<WarpCornerKey, 0 | 1 | 2 | 3> = {
  tl: 0,
  tr: 1,
  br: 2,
  bl: 3,
};

const MODE_LABELS: Record<CompareMode, string> = {
  'side-by-side': 'Side-by-Side',
  toggle: 'Click to Toggle',
  fade: 'Fade',
  'onion-skin': 'Onion Skin',
  difference: 'Difference',
};

const FIT_LABELS: Record<FitMode, string> = {
  none: 'Actual',
  contain: 'Contain',
  cover: 'Cover',
  stretch: 'Stretch',
  warp: '4-Corner Warp',
};

export interface ToolbarCallbacks {
  getState: () => CompareState;
  getEffectiveScale: () => number;
  onModeChange: (mode: CompareMode) => void;
  onZoomStep: (dir: 1 | -1) => void;
  onZoomToggleFitActual: () => void;
  onResetView: () => void;
  onToggleLabels: () => void;
  onToggleInspector: () => void;
  onOpenHelp: () => void;
  onCloseHelp: () => void;
  onToggleShortcutsEnabled: (enabled: boolean) => void;
  onSelectActiveIndex: (index: number) => void;
  onSelectCompareIndex: (index: number) => void;
  onSwapPair: () => void;
  onPrevImage: () => void;
  onNextImage: () => void;
  onToggleScopeChange: () => void;
  onFadeChange: (value: number) => void;
  onFadeScopeChange: () => void;
  onOnionOpacityChange: (value: number) => void;
  onOnionScopeChange: () => void;
  onOnionTintChange: () => void;
  onOnionLayerToggle: (index: number, visible: boolean) => void;
  onDiffGainChange: (value: number) => void;
  onDiffInvertChange: () => void;
  onCrosshairToggle: () => void;
  onCrispToggle: () => void;
  onWheelZoomToggle: () => void;
  onFitChange: (fit: FitMode) => void;
  onFitReferenceChange: (ref: FitReference) => void;
  onAnchorChange: (anchor: AnchorPoint) => void;
  onPanNudge: (dir: 'up' | 'down' | 'left' | 'right' | 'center') => void;
  onOffsetTargetChange: (index: number) => void;
  onOffsetSet: (axis: 'x' | 'y', value: number) => void;
  onOffsetStep: (axis: 'x' | 'y', delta: number) => void;
  onResetOffsets: () => void;
  onWarpTargetChange: (index: number) => void;
  onWarpCornerSelect: (corner: WarpCornerKey) => void;
  onWarpCoordSet: (axis: 'x' | 'y', value: number) => void;
  onWarpCoordStep: (axis: 'x' | 'y', delta: number) => void;
  onResetSelectedWarp: () => void;
  onResetAllWarps: () => void;
}

export class ToolbarController {
  private readonly shadow: ShadowRoot;
  private readonly cb: ToolbarCallbacks;

  private readonly rootEl: HTMLDivElement;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly fitButtons: HTMLButtonElement[];
  private readonly anchorButtons: HTMLButtonElement[];
  private readonly zoomOutBtn: HTMLButtonElement;
  private readonly zoomInBtn: HTMLButtonElement;
  private readonly resetViewBtn: HTMLButtonElement;
  private readonly zoomReadoutBtn: HTMLButtonElement;
  private readonly labelsBtn: HTMLButtonElement;
  private readonly inspectorBtn: HTMLButtonElement;
  private readonly transformDot: HTMLSpanElement;
  private readonly inspectorEl: HTMLElement;

  private readonly modeBarEl: HTMLDivElement;
  private readonly imageChipsContainer: HTMLDivElement;
  private readonly pairPickers: HTMLDivElement;
  private readonly swapPairBtn: HTMLButtonElement;
  private readonly comparePickerField: HTMLSpanElement;
  private readonly selectBase: HTMLSelectElement;
  private readonly selectCompare: HTMLSelectElement;

  private readonly modePanels: Record<CompareMode, HTMLDivElement>;
  private readonly toggleScopeBtn: HTMLButtonElement;
  private readonly toggleStatus: HTMLSpanElement;

  private readonly fadeSlider: HTMLInputElement;
  private readonly fadeValue: HTMLSpanElement;
  private readonly fadeScopeBtn: HTMLButtonElement;

  private readonly onionSlider: HTMLInputElement;
  private readonly onionValue: HTMLSpanElement;
  private readonly onionScopeBtn: HTMLButtonElement;
  private readonly onionTintBtn: HTMLButtonElement;
  private readonly tintLegend: HTMLSpanElement;
  private readonly tintCompareBadge: HTMLSpanElement;
  private readonly onionLayersContainer: HTMLDivElement;

  private readonly diffSlider: HTMLInputElement;
  private readonly diffValue: HTMLSpanElement;
  private readonly diffInvertBtn: HTMLButtonElement;
  private readonly diffMetricsBadge: HTMLSpanElement;

  private readonly crosshairBtn: HTMLButtonElement;
  private readonly crispBtn: HTMLButtonElement;
  private readonly wheelZoomBtn: HTMLButtonElement;
  private readonly crispInsBtn: HTMLButtonElement;
  private readonly wheelZoomInsBtn: HTMLButtonElement;

  private readonly fitRefSelect: HTMLSelectElement;
  private readonly offsetTargetSelect: HTMLSelectElement;
  private readonly offsetXInput: HTMLInputElement;
  private readonly offsetYInput: HTMLInputElement;

  private readonly warpFieldset: HTMLFieldSetElement;
  private readonly warpTargetSelect: HTMLSelectElement;
  private readonly warpCornerBtns: Record<WarpCornerKey, HTMLButtonElement>;
  private readonly warpReadouts: Record<WarpCornerKey, HTMLSpanElement>;
  private readonly warpXInput: HTMLInputElement;
  private readonly warpYInput: HTMLInputElement;
  private readonly warpErrorEl: HTMLParagraphElement;

  private readonly statusSummary: HTMLSpanElement;
  private readonly statusWarning: HTMLSpanElement;
  private readonly statusDimensions: HTMLSpanElement;
  private readonly quickStretchBtn: HTMLButtonElement;

  private readonly shortcutsDialog: HTMLDialogElement;
  private readonly shortcutsCheckbox: HTMLInputElement;

  // Persistent chip / checkbox pools for surgical updates (never losing focus!)
  private readonly chipButtons: HTMLButtonElement[] = [];
  private readonly onionCheckItems: Array<{ label: HTMLLabelElement; input: HTMLInputElement; text: HTMLSpanElement }> = [];
  private lastOptionsSignature = '';
  private readonly abortController = new AbortController();

  constructor(shadow: ShadowRoot, cb: ToolbarCallbacks) {
    this.shadow = shadow;
    this.cb = cb;

    this.rootEl = shadow.querySelector('.root')!;
    this.modeButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-mode]')];
    this.fitButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-fit]')];
    this.anchorButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-anchor]')];

    this.zoomOutBtn = shadow.querySelector('[data-action="zoom-out"]')!;
    this.zoomInBtn = shadow.querySelector('[data-action="zoom-in"]')!;
    this.resetViewBtn = shadow.querySelector('[data-action="reset-view"]')!;
    this.zoomReadoutBtn = shadow.querySelector('[data-action="zoom-toggle"]')!;
    this.labelsBtn = shadow.querySelector('[data-action="toggle-labels"]')!;
    this.inspectorBtn = shadow.querySelector('[data-action="toggle-inspector"]')!;
    this.transformDot = shadow.querySelector('[data-ref="transform-dot"]')!;
    this.inspectorEl = shadow.querySelector('#y11n-inspector')!;

    this.modeBarEl = shadow.querySelector('[data-ref="mode-bar"]')!;
    this.imageChipsContainer = shadow.querySelector('[data-ref="image-chips"]')!;
    this.pairPickers = shadow.querySelector('[data-ref="pair-pickers"]')!;
    this.swapPairBtn = shadow.querySelector('[data-ref="swap-pair-btn"]')!;
    this.comparePickerField = shadow.querySelector('[data-ref="compare-picker-field"]')!;
    this.selectBase = shadow.querySelector('[data-ref="select-base"]')!;
    this.selectCompare = shadow.querySelector('[data-ref="select-compare"]')!;

    this.modePanels = {
      'side-by-side': shadow.querySelector('[data-panel="side-by-side"]')!,
      toggle: shadow.querySelector('[data-panel="toggle"]')!,
      fade: shadow.querySelector('[data-panel="fade"]')!,
      'onion-skin': shadow.querySelector('[data-panel="onion-skin"]')!,
      difference: shadow.querySelector('[data-panel="difference"]')!,
    };

    this.toggleScopeBtn = shadow.querySelector('[data-ref="toggle-scope-btn"]')!;
    this.toggleStatus = shadow.querySelector('[data-ref="toggle-status"]')!;

    this.fadeSlider = shadow.querySelector('[data-ref="fade-slider"]')!;
    this.fadeValue = shadow.querySelector('[data-ref="fade-value"]')!;
    this.fadeScopeBtn = shadow.querySelector('[data-ref="fade-scope-btn"]')!;

    this.onionSlider = shadow.querySelector('[data-ref="onion-slider"]')!;
    this.onionValue = shadow.querySelector('[data-ref="onion-value"]')!;
    this.onionScopeBtn = shadow.querySelector('[data-ref="onion-scope-btn"]')!;
    this.onionTintBtn = shadow.querySelector('[data-ref="onion-tint-btn"]')!;
    this.tintLegend = shadow.querySelector('[data-ref="tint-legend"]')!;
    this.tintCompareBadge = shadow.querySelector('[data-ref="tint-compare-badge"]')!;
    this.onionLayersContainer = shadow.querySelector('[data-ref="onion-layers"]')!;

    this.diffSlider = shadow.querySelector('[data-ref="diff-slider"]')!;
    this.diffValue = shadow.querySelector('[data-ref="diff-value"]')!;
    this.diffInvertBtn = shadow.querySelector('[data-ref="diff-invert-btn"]')!;
    this.diffMetricsBadge = shadow.querySelector('[data-ref="diff-metrics"]')!;

    this.crosshairBtn = shadow.querySelector('[data-action="toggle-crosshair"]')!;
    this.crispBtn = shadow.querySelector('[data-action="toggle-crisp"]')!;
    this.wheelZoomBtn = shadow.querySelector('[data-action="toggle-wheel-zoom"]')!;
    this.crispInsBtn = shadow.querySelector('[data-action="toggle-crisp-ins"]')!;
    this.wheelZoomInsBtn = shadow.querySelector('[data-action="toggle-wheel-zoom-ins"]')!;

    this.fitRefSelect = shadow.querySelector('[data-ref="fit-ref-select"]')!;
    this.offsetTargetSelect = shadow.querySelector('[data-ref="offset-target-select"]')!;
    this.offsetXInput = shadow.querySelector('[data-ref="offset-x-input"]')!;
    this.offsetYInput = shadow.querySelector('[data-ref="offset-y-input"]')!;

    this.warpFieldset = shadow.querySelector('[data-ref="warp-fieldset"]')!;
    this.warpTargetSelect = shadow.querySelector('[data-ref="warp-target-select"]')!;
    this.warpCornerBtns = {
      tl: shadow.querySelector('[data-select-corner="tl"]')!,
      tr: shadow.querySelector('[data-select-corner="tr"]')!,
      br: shadow.querySelector('[data-select-corner="br"]')!,
      bl: shadow.querySelector('[data-select-corner="bl"]')!,
    };
    this.warpReadouts = {
      tl: shadow.querySelector('[data-ref="warp-readout-tl"]')!,
      tr: shadow.querySelector('[data-ref="warp-readout-tr"]')!,
      br: shadow.querySelector('[data-ref="warp-readout-br"]')!,
      bl: shadow.querySelector('[data-ref="warp-readout-bl"]')!,
    };
    this.warpXInput = shadow.querySelector('[data-ref="warp-x-input"]')!;
    this.warpYInput = shadow.querySelector('[data-ref="warp-y-input"]')!;
    this.warpErrorEl = shadow.querySelector('[data-ref="warp-error"]')!;

    this.statusSummary = shadow.querySelector('[data-ref="status-summary"]')!;
    this.statusWarning = shadow.querySelector('[data-ref="status-warning"]')!;
    this.statusDimensions = shadow.querySelector('[data-ref="status-dimensions"]')!;
    this.quickStretchBtn = shadow.querySelector('[data-ref="quick-stretch-btn"]')!;

    this.shortcutsDialog = shadow.querySelector('[data-ref="shortcuts-dialog"]')!;
    this.shortcutsCheckbox = shadow.querySelector('[data-ref="shortcuts-enabled-checkbox"]')!;

    this.bind();
  }

  private bind(): void {
    const { signal } = this.abortController;
    this.shadow.addEventListener('click', this.handleClick, { signal });

    this.selectBase.addEventListener(
      'change',
      () => {
        this.cb.onSelectActiveIndex(Number(this.selectBase.value));
      },
      { signal },
    );
    this.selectCompare.addEventListener(
      'change',
      () => {
        this.cb.onSelectCompareIndex(Number(this.selectCompare.value));
      },
      { signal },
    );

    this.fadeSlider.addEventListener(
      'input',
      () => {
        this.syncSliderCssVars(this.fadeSlider);
        this.cb.onFadeChange(Number(this.fadeSlider.value));
      },
      { signal },
    );
    this.onionSlider.addEventListener(
      'input',
      () => {
        this.syncSliderCssVars(this.onionSlider);
        this.cb.onOnionOpacityChange(Number(this.onionSlider.value));
      },
      { signal },
    );
    this.diffSlider.addEventListener(
      'input',
      () => {
        this.syncSliderCssVars(this.diffSlider);
        this.cb.onDiffGainChange(Number(this.diffSlider.value));
      },
      { signal },
    );

    this.fitRefSelect.addEventListener(
      'change',
      () => {
        this.cb.onFitReferenceChange(this.fitRefSelect.value as FitReference);
      },
      { signal },
    );
    this.offsetTargetSelect.addEventListener(
      'change',
      () => {
        this.cb.onOffsetTargetChange(Number(this.offsetTargetSelect.value));
      },
      { signal },
    );
    this.offsetXInput.addEventListener(
      'change',
      () => {
        const val = Number(this.offsetXInput.value);
        if (Number.isFinite(val)) this.cb.onOffsetSet('x', Math.round(val));
      },
      { signal },
    );
    this.offsetYInput.addEventListener(
      'change',
      () => {
        const val = Number(this.offsetYInput.value);
        if (Number.isFinite(val)) this.cb.onOffsetSet('y', Math.round(val));
      },
      { signal },
    );

    this.warpTargetSelect.addEventListener(
      'change',
      () => {
        this.cb.onWarpTargetChange(Number(this.warpTargetSelect.value));
      },
      { signal },
    );
    this.warpXInput.addEventListener(
      'change',
      () => {
        const val = Number(this.warpXInput.value);
        if (Number.isFinite(val)) this.cb.onWarpCoordSet('x', Math.round(val));
      },
      { signal },
    );
    this.warpYInput.addEventListener(
      'change',
      () => {
        const val = Number(this.warpYInput.value);
        if (Number.isFinite(val)) this.cb.onWarpCoordSet('y', Math.round(val));
      },
      { signal },
    );

    // Re-sync clamped/rejected numeric values when inputs lose focus
    for (const numInput of [this.offsetXInput, this.offsetYInput, this.warpXInput, this.warpYInput]) {
      numInput.addEventListener(
        'blur',
        () => {
          this.sync(this.cb.getState());
        },
        { signal },
      );
    }

    this.shortcutsCheckbox.addEventListener(
      'change',
      () => {
        this.cb.onToggleShortcutsEnabled(this.shortcutsCheckbox.checked);
      },
      { signal },
    );

    // Backdrop click closes dialog only when click lands outside dialog bounds (not inside padding)
    this.shortcutsDialog.addEventListener(
      'click',
      (e) => {
        if (e.target !== this.shortcutsDialog) return;
        const rect = this.shortcutsDialog.getBoundingClientRect();
        const outside =
          rect.width > 0 &&
          (e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom);
        if (outside) {
          this.cb.onCloseHelp();
        }
      },
      { signal },
    );
  }

  public dispose(): void {
    this.abortController.abort();
  }

  public openShortcutsDialog(): void {
    if (typeof this.shortcutsDialog.showModal === 'function') {
      if (!this.shortcutsDialog.open) {
        try {
          this.shortcutsDialog.showModal();
          return;
        } catch {
          // Fallback below
        }
      } else {
        return;
      }
    }
    this.shortcutsDialog.setAttribute('open', '');
  }

  public closeShortcutsDialog(): void {
    if (typeof this.shortcutsDialog.close === 'function' && this.shortcutsDialog.open) {
      this.shortcutsDialog.close();
    } else {
      this.shortcutsDialog.removeAttribute('open');
    }
  }

  private readonly handleClick = (e: Event): void => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('button') : null;
    if (!target) return;

    const mode = target.dataset['mode'] as CompareMode | undefined;
    if (mode) {
      this.cb.onModeChange(mode);
      return;
    }

    const fit = target.dataset['fit'] as FitMode | undefined;
    if (fit) {
      this.cb.onFitChange(fit);
      return;
    }

    const anchor = target.dataset['anchor'] as AnchorPoint | undefined;
    if (anchor) {
      this.cb.onAnchorChange(anchor);
      return;
    }

    const pan = target.dataset['pan'] as 'up' | 'down' | 'left' | 'right' | 'center' | undefined;
    if (pan) {
      this.cb.onPanNudge(pan);
      return;
    }

    const offsetStep = target.dataset['offsetStep'];
    if (offsetStep) {
      const [axis, deltaStr] = offsetStep.split(':');
      const delta = Number(deltaStr);
      if ((axis === 'x' || axis === 'y') && Number.isFinite(delta)) {
        this.cb.onOffsetStep(axis, delta);
      }
      return;
    }

    const selectCorner = target.dataset['selectCorner'] as WarpCornerKey | undefined;
    if (selectCorner) {
      this.cb.onWarpCornerSelect(selectCorner);
      return;
    }

    const warpStep = target.dataset['warpStep'];
    if (warpStep) {
      const [axis, deltaStr] = warpStep.split(':');
      const delta = Number(deltaStr);
      if ((axis === 'x' || axis === 'y') && Number.isFinite(delta)) {
        this.cb.onWarpCoordStep(axis, delta);
      }
      return;
    }

    const chipIndex = target.dataset['chipIndex'];
    if (chipIndex !== undefined) {
      this.cb.onSelectActiveIndex(Number(chipIndex));
      return;
    }

    const action = target.dataset['action'];
    switch (action) {
      case 'zoom-out':
        this.cb.onZoomStep(-1);
        break;
      case 'zoom-in':
        this.cb.onZoomStep(1);
        break;
      case 'zoom-toggle':
        this.cb.onZoomToggleFitActual();
        break;
      case 'reset-view':
        this.cb.onResetView();
        break;
      case 'toggle-labels':
        this.cb.onToggleLabels();
        break;
      case 'toggle-inspector':
        this.cb.onToggleInspector();
        break;
      case 'open-help':
        this.cb.onOpenHelp();
        break;
      case 'close-help':
        this.cb.onCloseHelp();
        break;
      case 'swap-pair':
        this.cb.onSwapPair();
        break;
      case 'prev-image':
        this.cb.onPrevImage();
        break;
      case 'next-image':
        this.cb.onNextImage();
        break;
      case 'toggle-scope':
        this.cb.onToggleScopeChange();
        break;
      case 'toggle-fade-scope':
        this.cb.onFadeScopeChange();
        break;
      case 'toggle-onion-scope':
        this.cb.onOnionScopeChange();
        break;
      case 'toggle-onion-tint':
        this.cb.onOnionTintChange();
        break;
      case 'toggle-diff-invert':
        this.cb.onDiffInvertChange();
        break;
      case 'toggle-crosshair':
        this.cb.onCrosshairToggle();
        break;
      case 'toggle-crisp':
      case 'toggle-crisp-ins':
        this.cb.onCrispToggle();
        break;
      case 'toggle-wheel-zoom':
      case 'toggle-wheel-zoom-ins':
        this.cb.onWheelZoomToggle();
        break;
      case 'reset-offsets':
        this.cb.onResetOffsets();
        break;
      case 'reset-selected-warp':
        this.cb.onResetSelectedWarp();
        break;
      case 'reset-all-warps':
        this.cb.onResetAllWarps();
        break;
      case 'quick-stretch':
        if (this.shadow.activeElement === this.quickStretchBtn) {
          this.inspectorBtn.focus();
        }
        this.cb.onFitChange('stretch');
        break;
    }
  };

  /**
   * Syncs layout-affecting panel visibility BEFORE StageRenderer measures viewport geometry,
   * eliminating 1-frame stale scale / warp overlay jumps when opening/closing the inspector or modes.
   */
  public syncLayoutPanels(state: CompareState): void {
    const enabled = canCompare(state);
    this.modeBarEl.hidden = !enabled;
    this.inspectorEl.hidden = !enabled || !state.inspectorOpen;
    this.warpFieldset.hidden = !enabled || state.fit !== 'warp';

    const modes: CompareMode[] = ['side-by-side', 'toggle', 'fade', 'onion-skin', 'difference'];
    for (const m of modes) {
      this.modePanels[m].hidden = state.mode !== m || !enabled;
    }

    const showPairPickers =
      enabled &&
      ((state.mode === 'fade' && !(state.fadeScope === 'sequence' && state.images.length > 2)) ||
        state.mode === 'onion-skin' ||
        state.mode === 'difference' ||
        (state.mode === 'toggle' && state.toggleScope === 'pair' && state.images.length > 2));

    const isOnionAllLayers =
      state.mode === 'onion-skin' && state.onionScope === 'all' && state.images.length > 2;

    const hideChipsForSequence =
      state.mode === 'fade' && state.fadeScope === 'sequence' && state.images.length > 2;

    this.pairPickers.hidden = !showPairPickers;
    this.swapPairBtn.hidden = !showPairPickers || isOnionAllLayers;
    this.comparePickerField.hidden = !showPairPickers || isOnionAllLayers;
    this.imageChipsContainer.hidden = !enabled || showPairPickers || hideChipsForSequence;
  }

  public sync(state: CompareState): void {
    const enabled = canCompare(state);
    this.rootEl.setAttribute('aria-label', state.accessibleLabel);

    // Mode buttons
    for (const btn of this.modeButtons) {
      const isCurrent = btn.dataset['mode'] === state.mode;
      btn.setAttribute('aria-pressed', String(isCurrent));
      btn.disabled = !enabled;
    }

    // Disable view/inspector buttons when < 2 images
    this.zoomOutBtn.disabled = !enabled;
    this.zoomInBtn.disabled = !enabled;
    this.zoomReadoutBtn.disabled = !enabled;
    this.resetViewBtn.disabled = !enabled;
    this.labelsBtn.disabled = !enabled;
    this.inspectorBtn.disabled = !enabled;

    // Zoom readout
    const effectiveScale = this.cb.getEffectiveScale();
    const zoomPct = Math.round(effectiveScale * 100);
    this.zoomReadoutBtn.textContent = state.isFit ? `Fit` : `${zoomPct}%`;
    this.zoomReadoutBtn.setAttribute(
      'aria-label',
      state.isFit
        ? `Zoom is Fit (${zoomPct}%). Activate for 100% actual size`
        : `Zoom is ${zoomPct}%. Activate to Fit`,
    );

    // Labels & Inspector toggle
    this.labelsBtn.setAttribute('aria-pressed', String(state.showLabels));
    this.inspectorBtn.setAttribute('aria-expanded', String(enabled && state.inspectorOpen));
    this.transformDot.hidden = !enabled || !hasActiveTransforms(state);

    // Sync layout panels (safe/idempotent if called directly)
    this.syncLayoutPanels(state);

    // Sync select option lists surgically only when labels/count change
    this.syncSelectOptions(state);
    this.syncImageChips(state);

    this.selectBase.value = String(state.activeIndex);
    this.selectCompare.value = String(state.compareIndex);

    // Side-by-Side toggles
    this.crosshairBtn.setAttribute('aria-pressed', String(state.syncCrosshair));
    this.crispBtn.setAttribute('aria-pressed', String(state.crispPixels));
    this.wheelZoomBtn.setAttribute('aria-pressed', String(state.wheelToZoom));
    this.crispInsBtn.setAttribute('aria-pressed', String(state.crispPixels));
    this.wheelZoomInsBtn.setAttribute('aria-pressed', String(state.wheelToZoom));

    // Toggle mode controls
    this.toggleScopeBtn.hidden = state.images.length <= 2;
    this.toggleScopeBtn.setAttribute('aria-pressed', String(state.toggleScope === 'pair'));
    const activeImg = state.images[state.activeIndex];
    this.toggleStatus.textContent = activeImg
      ? `${state.activeIndex + 1}/${state.images.length}: ${activeImg.label}`
      : 'Click image to switch';

    // Fade controls
    this.fadeSlider.value = String(Math.round(state.fade));
    this.syncSliderCssVars(this.fadeSlider);
    this.fadeValue.textContent = `${Math.round(state.fade)}%`;
    this.fadeScopeBtn.hidden = state.images.length <= 2;
    this.fadeScopeBtn.setAttribute('aria-pressed', String(state.fadeScope === 'sequence'));
    if (state.fadeScope === 'sequence' && state.images.length > 2) {
      const seq = computeFadeSequence(state.fade, state.images.length);
      const low = state.images[seq.lowerIndex]?.label ?? '';
      const high = state.images[seq.upperIndex]?.label ?? '';
      this.fadeSlider.setAttribute(
        'aria-valuetext',
        `${Math.round(state.fade)}% — ${low} to ${high}`,
      );
    } else {
      const baseLbl = state.images[state.activeIndex]?.label ?? 'Base';
      const cmpLbl = state.images[state.compareIndex]?.label ?? 'Compare';
      this.fadeSlider.setAttribute(
        'aria-valuetext',
        `${Math.round(state.fade)}% — ${baseLbl} to ${cmpLbl}`,
      );
    }

    // Onion skin controls
    this.onionSlider.value = String(Math.round(state.onionOpacity));
    this.syncSliderCssVars(this.onionSlider);
    this.onionValue.textContent = `${Math.round(state.onionOpacity)}%`;
    this.onionSlider.setAttribute(
      'aria-valuetext',
      `${Math.round(state.onionOpacity)}% overlay opacity`,
    );
    this.onionScopeBtn.hidden = state.images.length <= 2;
    this.onionScopeBtn.setAttribute('aria-pressed', String(state.onionScope === 'all'));
    this.onionTintBtn.setAttribute('aria-pressed', String(state.onionTint));
    this.tintLegend.hidden = !state.onionTint;
    this.tintCompareBadge.textContent =
      state.onionScope === 'all' && state.images.length > 2 ? 'Overlays: Cool' : 'B: Cool';
    this.syncOnionLayerCheckboxes(state);

    // Difference controls
    this.diffSlider.value = String(Math.round(state.diffGain));
    this.syncSliderCssVars(this.diffSlider);
    this.diffValue.textContent = `${Math.round(state.diffGain)}×`;
    this.diffSlider.setAttribute('aria-valuetext', `${Math.round(state.diffGain)} times gain`);
    this.diffInvertBtn.setAttribute('aria-pressed', String(state.diffInvert));
    if (state.diffPercent !== null) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = `${state.diffPercent}% changed`;
    } else if (state.diffUnavailableReason) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = state.diffUnavailableReason;
    } else {
      this.diffMetricsBadge.hidden = true;
    }

    // Inspector controls
    for (const btn of this.fitButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset['fit'] === state.fit));
    }
    this.fitRefSelect.value = state.fitReference;
    const baseOpt = this.fitRefSelect.options[0];
    const refImg = state.images[state.referenceIndex];
    if (baseOpt) {
      baseOpt.textContent = refImg
        ? `Base (#${state.referenceIndex + 1}: ${refImg.label})`
        : 'Base Image (A)';
    }
    for (const btn of this.anchorButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset['anchor'] === state.anchor));
    }

    this.offsetTargetSelect.value = String(state.offsetTargetIndex);
    const offset = getImageOffset(state, state.offsetTargetIndex);
    if (this.shadow.activeElement !== this.offsetXInput) {
      this.offsetXInput.value = String(Math.round(offset.x));
    }
    if (this.shadow.activeElement !== this.offsetYInput) {
      this.offsetYInput.value = String(Math.round(offset.y));
    }

    // Warp inspector
    this.warpFieldset.hidden = !enabled || state.fit !== 'warp';
    if (enabled && state.fit === 'warp') {
      this.warpTargetSelect.value = String(state.warpTargetIndex);
      const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
      const quad = getImageWarp(state, state.warpTargetIndex) ?? createDefaultQuad(ref.width, ref.height);
      const corners: WarpCornerKey[] = ['tl', 'tr', 'br', 'bl'];
      for (const key of corners) {
        const pt = quad[CORNER_INDEX[key]];
        this.warpReadouts[key].textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)}`;
        this.warpCornerBtns[key].setAttribute(
          'aria-pressed',
          String(state.selectedWarpCorner === key),
        );
      }
      const selPt = quad[CORNER_INDEX[state.selectedWarpCorner]];
      if (this.shadow.activeElement !== this.warpXInput) {
        this.warpXInput.value = String(Math.round(selPt.x));
      }
      if (this.shadow.activeElement !== this.warpYInput) {
        this.warpYInput.value = String(Math.round(selPt.y));
      }
      this.warpErrorEl.hidden = !state.warpError;
      this.warpErrorEl.textContent = state.warpError ?? '';
    }

    // Status bar
    this.syncStatusBar(state, zoomPct);

    // Shortcuts checkbox
    this.shortcutsCheckbox.checked = state.shortcutsEnabled;
  }

  private syncSliderCssVars(slider: HTMLInputElement): void {
    slider.style.setProperty('--attr-min', slider.min || '0');
    slider.style.setProperty('--attr-max', slider.max || '100');
    slider.style.setProperty('--control-value', slider.value);
  }

  private syncImageChips(state: CompareState): void {
    const count = state.images.length;
    while (this.chipButtons.length < count) {
      const idx = this.chipButtons.length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-compact';
      btn.dataset['chipIndex'] = String(idx);
      const badge = document.createElement('span');
      badge.className = 'chip-index tabular';
      badge.textContent = String(idx + 1);
      const name = document.createElement('span');
      btn.append(badge, document.createTextNode(' '), name);
      this.chipButtons.push(btn);
      this.imageChipsContainer.append(btn);
    }

    for (let i = 0; i < this.chipButtons.length; i++) {
      const btn = this.chipButtons[i]!;
      const img = state.images[i];
      btn.hidden = !img;
      if (!img) continue;
      const nameEl = btn.children[1] as HTMLSpanElement;
      nameEl.textContent = img.label;
      const isSelected = i === state.activeIndex;
      btn.setAttribute('aria-pressed', String(isSelected));
      const dims =
        img.status === 'loaded' ? ` (${img.naturalWidth}×${img.naturalHeight})` : '';
      btn.title = `${img.label}${dims}`;
    }
  }

  private syncSelectOptions(state: CompareState): void {
    const sig = state.images.map((img) => `${img.index}:${img.label}`).join('|');
    if (sig === this.lastOptionsSignature) return;
    this.lastOptionsSignature = sig;

    const selects = [
      this.selectBase,
      this.selectCompare,
      this.offsetTargetSelect,
      this.warpTargetSelect,
    ];
    for (const sel of selects) {
      const prev = sel.value;
      sel.replaceChildren();
      for (const img of state.images) {
        const opt = document.createElement('option');
        opt.value = String(img.index);
        opt.textContent = `${img.index + 1}. ${img.label}`;
        sel.append(opt);
      }
      if (prev) sel.value = prev;
    }
  }

  private syncOnionLayerCheckboxes(state: CompareState): void {
    const showAll = state.mode === 'onion-skin' && state.onionScope === 'all' && state.images.length > 2;
    this.onionLayersContainer.hidden = !showAll;
    if (!showAll) return;

    const count = state.images.length;
    while (this.onionCheckItems.length < count) {
      const idx = this.onionCheckItems.length;
      const label = document.createElement('label');
      label.className = 'check-label';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.addEventListener('change', () => {
        this.cb.onOnionLayerToggle(idx, input.checked);
      });
      const text = document.createElement('span');
      label.append(input, text);
      this.onionCheckItems.push({ label, input, text });
      this.onionLayersContainer.append(label);
    }

    for (let i = 0; i < this.onionCheckItems.length; i++) {
      const item = this.onionCheckItems[i]!;
      const img = state.images[i];
      // Base image is always visible as foundation; let users toggle overlays
      item.label.hidden = !img || i === state.activeIndex;
      if (!img) continue;
      item.text.textContent = `${i + 1}. ${img.label}`;
      item.input.checked = state.onionLayerVisibility[i] !== false;
    }
  }

  private syncStatusBar(state: CompareState, zoomPct: number): void {
    const zoomText = state.isFit ? `Fit (${zoomPct}%)` : `${zoomPct}%`;
    this.statusSummary.textContent = `${MODE_LABELS[state.mode]} · ${zoomText} · Fit: ${FIT_LABELS[state.fit]} · Anchor: ${state.anchor}`;

    if (state.warpError && !state.inspectorOpen) {
      this.statusWarning.hidden = false;
      this.statusWarning.textContent = state.warpError;
    } else if (state.clampedCount) {
      this.statusWarning.hidden = false;
      this.statusWarning.textContent = `Showing first ${state.images.length} of ${state.totalSuppliedCount} images (max 6)`;
    } else {
      this.statusWarning.hidden = true;
      this.statusWarning.textContent = '';
    }

    const mismatch = hasDimensionMismatch(state.images);
    if (mismatch) {
      const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
      this.statusDimensions.textContent = `Dimensions differ (ref ${ref.width}×${ref.height})`;
      const shouldHideQuick = state.fit === 'stretch' || state.fit === 'warp';
      if (shouldHideQuick && this.shadow.activeElement === this.quickStretchBtn) {
        this.inspectorBtn.focus();
      }
      this.quickStretchBtn.hidden = shouldHideQuick;
    } else {
      const loaded = state.images.find((i) => i.status === 'loaded');
      this.statusDimensions.textContent = loaded
        ? `${state.images.length} images · ${loaded.naturalWidth}×${loaded.naturalHeight}`
        : `${state.images.length} images`;
      if (this.shadow.activeElement === this.quickStretchBtn) {
        this.inspectorBtn.focus();
      }
      this.quickStretchBtn.hidden = true;
    }
  }
}
