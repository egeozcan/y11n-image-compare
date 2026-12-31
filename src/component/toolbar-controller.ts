import { addPart, closestInShadow, isElementNode, isVisiblyUsable, syncStateParts } from '../core/dom-utils';
import { createDefaultQuad } from '../core/homography';
import { diffLegendText } from '../core/diff-metrics';
import { computeFadeSequence, computeReferenceDimensions } from '../core/math';
import {
  canCompare,
  isPairView,
  getImageOffset,
  getImageWarp,
  hasActiveTransforms,
  hasDimensionMismatch,
  inspectorAvailable,
  isFeatureOn,
  toolbarGroupHidden,
  reachableModes,
  shortcutsActive,
  geometryReferenceIndex,
} from '../core/state';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  type AnchorPoint,
  type CompareMode,
  type CompareState,
  type FitMode,
  type FitReference,
  type WarpCornerKey,
} from '../types';

const CORNER_INDEX: Record<WarpCornerKey, 0 | 1 | 2 | 3> = {
  tl: 0,
  tr: 1,
  br: 2,
  bl: 3,
};

export const MODE_LABELS: Record<CompareMode, string> = {
  'side-by-side': 'Side-by-Side',
  toggle: 'Click to Toggle',
  fade: 'Fade',
  wipe: 'Wipe',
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

const ANCHOR_LABELS: Record<AnchorPoint, string> = {
  'top-left': 'Top Left',
  'top-center': 'Top Center',
  'top-right': 'Top Right',
  'center-left': 'Center Left',
  center: 'Center',
  'center-right': 'Center Right',
  'bottom-left': 'Bottom Left',
  'bottom-center': 'Bottom Center',
  'bottom-right': 'Bottom Right',
};

/** Toolbar sliders whose stage update the WCAG 2.3.1 flash guard may defer */
export type SliderKey = 'fade' | 'onion' | 'gain' | 'wipe';

export interface ToolbarCallbacks {
  getState: () => CompareState;
  /** The focused element in the component's main shadow root or in a root hosting one of its regions */
  getActiveElement: () => Element | null;
  /** Shadow roots other than the main one that currently host a region */
  getHostedRoots: () => readonly ShadowRoot[];
  getEffectiveScale: () => number;
  getFitScale: () => number;
  onModeChange: (mode: CompareMode) => void;
  onZoomStep: (dir: 1 | -1) => void;
  onZoomToggleFitActual: () => void;
  onResetView: () => void;
  onResetWipe: () => void;
  onToggleAnimation: () => void;
  onToggleLabels: () => void;
  onToggleInspector: () => void;
  onOpenHelp: () => void;
  onCloseHelp: () => void;
  onToggleShortcutsEnabled: (enabled: boolean) => void;
  onSelectActiveIndex: (index: number) => void;
  onSelectBasePairIndex: (index: number) => void;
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
  onOnionAllLayersToggle: (visible: boolean) => void;
  onDiffGainChange: (value: number) => void;
  onDiffInvertChange: () => void;
  /** Difference: re-measure after a readback failure */
  onMeasureAgain: () => void;
  onToggleBlink: () => void;
  onBlinkRateChange: (rate: number) => void;
  getBlinkInfo: () => { running: boolean; rate: number; reducedMotion: boolean; errorReason?: string | null };
  onCrosshairToggle: () => void;
  onKeyboardCrosshairToggle: () => void;
  onCrispToggle: () => void;
  onWheelZoomToggle: () => void;
  /** Politely announces a status message (e.g. a focused field re-bound to a new target). */
  onAnnounce?: (message: string) => void;
  onFitChange: (fit: FitMode) => void;
  onFitReferenceChange: (ref: FitReference) => void;
  onAnchorChange: (anchor: AnchorPoint) => void;
  onPanNudge: (dir: 'up' | 'down' | 'left' | 'right' | 'center') => void;
  onOffsetTargetChange: (index: number) => void;
  onOffsetSet: (axis: 'x' | 'y', value: number) => void;
  onOffsetInvalidInput: (axis: 'x' | 'y') => void;
  onOffsetStep: (axis: 'x' | 'y', delta: number) => void;
  onResetTargetOffset: () => void;
  onResetOffsets: () => void;
  onResetAllTransforms: () => void;
  onWarpTargetChange: (index: number) => void;
  onWarpCornerSelect: (corner: WarpCornerKey) => void;
  onWarpCoordSet: (axis: 'x' | 'y', value: number) => void;
  onWarpInvalidInput: (axis: 'x' | 'y') => void;
  onWarpCoordStep: (axis: 'x' | 'y', delta: number) => void;
  onUndoWarp: () => void;
  canUndoWarp: () => boolean;
  onResetSelectedWarp: () => void;
  onResetAllWarps: () => void;
}

export class ToolbarController {
  private readonly shadow: ShadowRoot;
  private readonly cb: ToolbarCallbacks;

  private readonly rootEl: HTMLDivElement;
  private readonly toolbarEl: HTMLDivElement;
  private readonly modeGroupEl: HTMLDivElement;
  private readonly viewControlsEl: HTMLDivElement;
  private readonly statusBarEl: HTMLDivElement;
  private readonly panPadEl: HTMLDivElement;
  private readonly stageViewport: HTMLDivElement;
  private readonly dialogCloseBtn: HTMLButtonElement;
  private readonly shortcutsEmptyRow: HTMLTableRowElement;
  /** Slider positions shown ahead of the stage while the flash guard defers them */
  private readonly heldSliderValues = new Map<SliderKey, number>();
  private readonly modeButtons: HTMLButtonElement[];
  private readonly fitButtons: HTMLButtonElement[];
  private readonly anchorButtons: HTMLButtonElement[];
  private readonly zoomOutBtn: HTMLButtonElement;
  private readonly zoomInBtn: HTMLButtonElement;
  private readonly resetViewBtn: HTMLButtonElement;
  private readonly animationToggleBtn: HTMLButtonElement;
  private readonly zoomReadoutBtn: HTMLButtonElement;
  private readonly labelsBtn: HTMLButtonElement;
  private readonly inspectorBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly transformDot: HTMLSpanElement;
  /** One-line transform status at the top of a detached inspector (the dot goes with the toolbar) */
  private readonly inspectorSummary: HTMLElement;
  private readonly inspectorEl: HTMLElement;

  private readonly modeBarEl: HTMLDivElement;
  private readonly selectionArea: HTMLDivElement;
  private readonly imageChipsContainer: HTMLDivElement;
  private readonly pairPickers: HTMLDivElement;
  private readonly comparePickerField: HTMLSpanElement;
  private readonly selectBase: HTMLSelectElement;
  private readonly selectCompare: HTMLSelectElement;

  /** Modes with their own options panel (Wipe has none: it shows only the shared pickers) */
  private readonly modePanels: Partial<Record<CompareMode, HTMLDivElement>>;
  private readonly flipGroup: HTMLDivElement;
  private readonly flipReadout: HTMLSpanElement;
  private readonly toggleScopeBtn: HTMLButtonElement;
  private readonly toggleStatus: HTMLSpanElement;
  private readonly toggleStatusSizers: HTMLSpanElement;
  private readonly toggleHint: HTMLSpanElement;
  private userHasToggled = false;
  private toggleStatusSizerKey = '';
  private readonly blinkBtn: HTMLButtonElement;
  private readonly blinkRate: HTMLInputElement;
  private readonly blinkRateValue: HTMLSpanElement;
  private readonly blinkReason: HTMLSpanElement;

  private readonly fadeSlider: HTMLInputElement;
  private readonly fadeStartLabel: HTMLButtonElement;
  private readonly fadeStartFull: HTMLSpanElement;
  private readonly fadeEndLabel: HTMLButtonElement;
  private readonly fadeEndFull: HTMLSpanElement;
  private readonly fadeValue: HTMLSpanElement;
  private readonly fadeSequenceLabel: HTMLSpanElement;
  private readonly fadeStopsContainer: HTMLDivElement;
  private readonly fadeStopButtons: HTMLButtonElement[] = [];
  private readonly fadeScopeBtn: HTMLButtonElement;

  private readonly wipeValue: HTMLSpanElement;
  private readonly resetWipeBtn: HTMLButtonElement;

  private readonly onionSlider: HTMLInputElement;
  private readonly onionValue: HTMLSpanElement;
  private readonly onionScopeBtn: HTMLButtonElement;
  private readonly onionTintBtn: HTMLButtonElement;
  private readonly tintLegend: HTMLSpanElement;
  private readonly tintCompareSwatch: HTMLSpanElement;
  private readonly tintCompareBadge: HTMLSpanElement;
  private readonly onionLayersRow: HTMLDivElement;
  private readonly onionLayersContainer: HTMLDivElement;
  private readonly onionLayerActions: HTMLSpanElement;
  private readonly onionEmptyNote: HTMLSpanElement;

  private readonly diffSlider: HTMLInputElement;
  private readonly diffValue: HTMLSpanElement;
  private readonly diffInvertBtn: HTMLButtonElement;
  private readonly diffMetricsBadge: HTMLSpanElement;
  private readonly measureAgainBtn: HTMLButtonElement;
  private readonly diffSecondaryRow: HTMLDivElement;
  private readonly diffLegendSwatch: HTMLSpanElement;
  private readonly diffLegend: HTMLParagraphElement;
  private readonly diffSummaryDetails: HTMLDetailsElement;
  private readonly diffSpatialText: HTMLParagraphElement;
  private readonly diffRegionsTable: HTMLTableElement;
  private readonly diffRegionsBody: HTMLTableSectionElement;

  private readonly crosshairBtn: HTMLButtonElement;
  private readonly keyboardCrosshairBtn: HTMLButtonElement;
  private readonly crispBtn: HTMLButtonElement;
  private readonly wheelZoomBtn: HTMLButtonElement;
  private readonly crispInsBtn: HTMLButtonElement;
  private readonly wheelZoomInsBtn: HTMLButtonElement;

  private readonly fitRefSelect: HTMLSelectElement;
  private readonly fitUniformNote: HTMLParagraphElement;
  private readonly anchorFieldset: HTMLFieldSetElement;
  private readonly anchorNote: HTMLParagraphElement;
  private readonly panFieldset: HTMLFieldSetElement;
  private readonly displayFieldset: HTMLFieldSetElement;
  private readonly offsetTargetSelect: HTMLSelectElement;
  private readonly offsetXInput: HTMLInputElement;
  private readonly offsetYInput: HTMLInputElement;
  private readonly offsetErrorEl: HTMLParagraphElement;
  private readonly resetTargetOffsetBtn: HTMLButtonElement;
  private readonly resetOffsetsBtn: HTMLButtonElement;

  private readonly warpFieldset: HTMLFieldSetElement;
  private readonly warpWipeNote: HTMLParagraphElement;
  private readonly warpTargetSelect: HTMLSelectElement;
  private readonly warpCornerBtns: Record<WarpCornerKey, HTMLButtonElement>;
  private readonly warpReadouts: Record<WarpCornerKey, HTMLSpanElement>;
  private readonly warpXInput: HTMLInputElement;
  private readonly warpYInput: HTMLInputElement;
  private readonly warpErrorEl: HTMLParagraphElement;
  private readonly undoWarpBtn: HTMLButtonElement;
  private readonly resetAllTransformsBtn: HTMLButtonElement;

  private readonly statusSummary: HTMLSpanElement;
  private readonly statusWarning: HTMLSpanElement;
  private readonly statusDimensions: HTMLSpanElement;
  private readonly quickStretchBtn: HTMLButtonElement;

  private readonly shortcutsDialog: HTMLDialogElement;
  private readonly shortcutsCheckbox: HTMLInputElement;
  private dialogInvoker: HTMLElement | null = null;
  private fallbackModalCleanup: (() => void) | null = null;
  private suppressDialogRestore = false;

  // Bind in-flight numeric input edits to a stable target image/corner so retargeting never corrupts another image
  private offsetEditSession: { targetIndex: number; sourceIdentityKey: string } | null = null;
  private warpEditSession: {
    targetIndex: number;
    sourceIdentityKey: string;
    corner: WarpCornerKey;
  } | null = null;

  private readonly chipButtons: HTMLButtonElement[] = [];
  private readonly onionCheckItems: Array<{
    label: HTMLLabelElement;
    input: HTMLInputElement;
    swatch: HTMLSpanElement;
    text: HTMLSpanElement;
  }> = [];
  private lastOptionsSignature = '';
  private lastDiffRegionsSig = '';
  private readonly abortController = new AbortController();
  /** Delegated button clicks, one listener per shadow root holding toolbar controls */
  private readonly clickDelegation = new Map<ShadowRoot, AbortController>();
  /**
   * A region holding a focused field is being moved between shadow roots: the focus loss and any
   * `change` it fires are not the user leaving the field, so offset/warp drafts are kept
   */
  private regionMoving = false;

  constructor(shadow: ShadowRoot, cb: ToolbarCallbacks) {
    this.shadow = shadow;
    this.cb = cb;

    this.rootEl = shadow.querySelector('.root')!;
    this.toolbarEl = shadow.querySelector('.toolbar')!;
    this.modeGroupEl = shadow.querySelector('.mode-group')!;
    this.viewControlsEl = shadow.querySelector('.toolbar > .toolbar-section')!;
    this.statusBarEl = shadow.querySelector('.status-bar')!;
    this.panPadEl = shadow.querySelector('.pan-pad')!;
    this.stageViewport = shadow.querySelector('[data-ref="stage-viewport"]')!;
    this.dialogCloseBtn = shadow.querySelector('[data-action="close-help"]')!;
    this.shortcutsEmptyRow = shadow.querySelector('[data-ref="shortcuts-empty"]')!;
    this.modeButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-mode]')];
    this.fitButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-fit]')];
    this.anchorButtons = [...shadow.querySelectorAll<HTMLButtonElement>('[data-anchor]')];

    this.zoomOutBtn = shadow.querySelector('[data-action="zoom-out"]')!;
    this.zoomInBtn = shadow.querySelector('[data-action="zoom-in"]')!;
    this.resetViewBtn = shadow.querySelector('[data-action="reset-view"]')!;
    this.animationToggleBtn = shadow.querySelector('[data-ref="animation-toggle-btn"]')!;
    this.zoomReadoutBtn = shadow.querySelector('[data-action="zoom-toggle"]')!;
    this.labelsBtn = shadow.querySelector('[data-action="toggle-labels"]')!;
    this.inspectorBtn = shadow.querySelector('[data-action="toggle-inspector"]')!;
    this.helpBtn = shadow.querySelector('[data-action="open-help"]')!;
    this.transformDot = shadow.querySelector('[data-ref="transform-dot"]')!;
    this.inspectorSummary = shadow.querySelector('[data-ref="inspector-summary"]')!;
    this.inspectorEl = shadow.querySelector('#y11n-inspector')!;

    this.modeBarEl = shadow.querySelector('[data-ref="mode-bar"]')!;
    this.selectionArea = shadow.querySelector('[data-ref="selection-area"]')!;
    this.imageChipsContainer = shadow.querySelector('[data-ref="image-chips"]')!;
    this.pairPickers = shadow.querySelector('[data-ref="pair-pickers"]')!;
    this.comparePickerField = shadow.querySelector('[data-ref="compare-picker-field"]')!;
    this.selectBase = shadow.querySelector('[data-ref="select-base"]')!;
    this.selectCompare = shadow.querySelector('[data-ref="select-compare"]')!;
    this.flipGroup = shadow.querySelector('[data-ref="flip-group"]')!;
    this.flipReadout = shadow.querySelector('[data-ref="flip-readout"]')!;

    this.modePanels = {
      'side-by-side': shadow.querySelector<HTMLDivElement>('[data-panel="side-by-side"]')!,
      toggle: shadow.querySelector<HTMLDivElement>('[data-panel="toggle"]')!,
      fade: shadow.querySelector<HTMLDivElement>('[data-panel="fade"]')!,
      wipe: shadow.querySelector<HTMLDivElement>('[data-panel="wipe"]')!,
      'onion-skin': shadow.querySelector<HTMLDivElement>('[data-panel="onion-skin"]')!,
      difference: shadow.querySelector<HTMLDivElement>('[data-panel="difference"]')!,
    };

    this.toggleScopeBtn = shadow.querySelector('[data-ref="toggle-scope-btn"]')!;
    this.toggleStatus = shadow.querySelector('[data-ref="toggle-status"]')!;
    this.toggleStatusSizers = shadow.querySelector('[data-ref="toggle-status-sizers"]')!;
    this.toggleHint = shadow.querySelector('[data-ref="toggle-hint"]')!;
    this.blinkBtn = shadow.querySelector('[data-ref="blink-btn"]')!;
    this.blinkRate = shadow.querySelector('[data-ref="blink-rate"]')!;
    this.blinkRateValue = shadow.querySelector('[data-ref="blink-rate-value"]')!;
    this.blinkReason = shadow.querySelector('[data-ref="blink-reason"]')!;

    this.fadeSlider = shadow.querySelector('[data-ref="fade-slider"]')!;
    this.fadeStartLabel = shadow.querySelector('[data-ref="fade-start-label"]')!;
    this.fadeStartFull = shadow.querySelector('[data-ref="fade-start-full"]')!;
    this.fadeEndLabel = shadow.querySelector('[data-ref="fade-end-label"]')!;
    this.fadeEndFull = shadow.querySelector('[data-ref="fade-end-full"]')!;
    this.fadeValue = shadow.querySelector('[data-ref="fade-value"]')!;
    this.fadeSequenceLabel = shadow.querySelector('[data-ref="fade-sequence-label"]')!;
    this.fadeStopsContainer = shadow.querySelector('[data-ref="fade-stops"]')!;
    this.fadeScopeBtn = shadow.querySelector('[data-ref="fade-scope-btn"]')!;

    this.wipeValue = shadow.querySelector('[data-ref="wipe-value"]')!;
    this.resetWipeBtn = shadow.querySelector('[data-ref="reset-wipe-btn"]')!;

    this.onionSlider = shadow.querySelector('[data-ref="onion-slider"]')!;
    this.onionValue = shadow.querySelector('[data-ref="onion-value"]')!;
    this.onionScopeBtn = shadow.querySelector('[data-ref="onion-scope-btn"]')!;
    this.onionTintBtn = shadow.querySelector('[data-ref="onion-tint-btn"]')!;
    this.tintLegend = shadow.querySelector('[data-ref="tint-legend"]')!;
    this.tintCompareSwatch = shadow.querySelector('[data-ref="tint-compare-swatch"]')!;
    this.tintCompareBadge = shadow.querySelector('[data-ref="tint-compare-badge"]')!;
    this.onionLayersRow = shadow.querySelector('[data-ref="onion-layers-row"]')!;
    this.onionLayersContainer = shadow.querySelector('[data-ref="onion-layers"]')!;
    this.onionLayerActions = shadow.querySelector('[data-ref="onion-layer-actions"]')!;
    this.onionEmptyNote = shadow.querySelector('[data-ref="onion-empty-note"]')!;

    this.diffSlider = shadow.querySelector('[data-ref="diff-slider"]')!;
    this.diffValue = shadow.querySelector('[data-ref="diff-value"]')!;
    this.diffInvertBtn = shadow.querySelector('[data-ref="diff-invert-btn"]')!;
    this.diffMetricsBadge = shadow.querySelector('[data-ref="diff-metrics"]')!;
    this.measureAgainBtn = shadow.querySelector('[data-ref="measure-again-btn"]')!;
    this.diffSecondaryRow = shadow.querySelector('[data-ref="diff-secondary-row"]')!;
    this.diffLegendSwatch = shadow.querySelector('[data-ref="diff-legend-swatch"]')!;
    this.diffLegend = shadow.querySelector('[data-ref="diff-legend"]')!;
    this.diffSummaryDetails = shadow.querySelector('[data-ref="diff-summary-details"]')!;
    this.diffSpatialText = shadow.querySelector('[data-ref="diff-spatial-text"]')!;
    this.diffRegionsTable = shadow.querySelector('[data-ref="diff-regions-table"]')!;
    this.diffRegionsBody = shadow.querySelector('[data-ref="diff-regions-body"]')!;

    this.crosshairBtn = shadow.querySelector('[data-action="toggle-crosshair"]')!;
    this.keyboardCrosshairBtn = shadow.querySelector('[data-ref="keyboard-crosshair-btn"]')!;
    this.crispBtn = shadow.querySelector('[data-action="toggle-crisp"]')!;
    this.wheelZoomBtn = shadow.querySelector('[data-action="toggle-wheel-zoom"]')!;
    this.crispInsBtn = shadow.querySelector('[data-action="toggle-crisp-ins"]')!;
    this.wheelZoomInsBtn = shadow.querySelector('[data-action="toggle-wheel-zoom-ins"]')!;

    this.fitRefSelect = shadow.querySelector('[data-ref="fit-ref-select"]')!;
    this.fitUniformNote = shadow.querySelector('[data-ref="fit-uniform-note"]')!;
    this.anchorFieldset = shadow.querySelector('[data-ref="anchor-fieldset"]')!;
    this.anchorNote = shadow.querySelector('[data-ref="anchor-note"]')!;
    this.panFieldset = shadow.querySelector('[data-ref="pan-fieldset"]')!;
    this.displayFieldset = shadow.querySelector('[data-ref="display-fieldset"]')!;
    this.offsetTargetSelect = shadow.querySelector('[data-ref="offset-target-select"]')!;
    this.offsetXInput = shadow.querySelector('[data-ref="offset-x-input"]')!;
    this.offsetYInput = shadow.querySelector('[data-ref="offset-y-input"]')!;
    this.offsetErrorEl = shadow.querySelector('[data-ref="offset-error"]')!;
    this.resetTargetOffsetBtn = shadow.querySelector('[data-ref="reset-target-offset-btn"]')!;
    this.resetOffsetsBtn = shadow.querySelector('[data-ref="reset-offsets-btn"]')!;

    this.warpFieldset = shadow.querySelector('[data-ref="warp-fieldset"]')!;
    this.warpWipeNote = shadow.querySelector('[data-ref="warp-wipe-note"]')!;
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
    this.undoWarpBtn = shadow.querySelector('[data-ref="undo-warp-btn"]')!;
    this.resetAllTransformsBtn = shadow.querySelector('[data-ref="reset-all-transforms-btn"]')!;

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
    this.delegateClicks(this.shadow);

    this.selectBase.addEventListener(
      'change',
      () => {
        this.cb.onSelectBasePairIndex(Number(this.selectBase.value));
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
    this.blinkRate.addEventListener(
      'input',
      () => {
        this.syncSliderCssVars(this.blinkRate);
        this.cb.onBlinkRateChange(Number(this.blinkRate.value));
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
    const parseStrictNumericInput = (input: HTMLInputElement): number | null => {
      if (input.validity?.badInput) return null;
      const raw = input.value.trim();
      if (raw === '') return null;
      const val = Number(raw);
      return Number.isFinite(val) ? Math.round(val) : null;
    };

    const captureOffsetSession = () => {
      const st = this.cb.getState();
      const idx = st.offsetTargetIndex;
      this.offsetEditSession = {
        targetIndex: idx,
        sourceIdentityKey: st.images[idx]?.sourceIdentityKey ?? '',
      };
    };

    const isOffsetSessionCurrent = (): boolean => {
      if (!this.offsetEditSession) return true;
      const st = this.cb.getState();
      const idx = st.offsetTargetIndex;
      return (
        this.offsetEditSession.targetIndex === idx &&
        this.offsetEditSession.sourceIdentityKey === (st.images[idx]?.sourceIdentityKey ?? '')
      );
    };

    const captureWarpSession = () => {
      const st = this.cb.getState();
      const idx = st.warpTargetIndex;
      this.warpEditSession = {
        targetIndex: idx,
        sourceIdentityKey: st.images[idx]?.sourceIdentityKey ?? '',
        corner: st.selectedWarpCorner,
      };
    };

    const isWarpSessionCurrent = (): boolean => {
      if (!this.warpEditSession) return true;
      const st = this.cb.getState();
      const idx = st.warpTargetIndex;
      return (
        this.warpEditSession.targetIndex === idx &&
        this.warpEditSession.sourceIdentityKey === (st.images[idx]?.sourceIdentityKey ?? '') &&
        this.warpEditSession.corner === st.selectedWarpCorner
      );
    };

    // The author removed the inspector (`no-inspector`, `no-toolbar`) mid-edit: the forced blur
    // must neither commit nor validate the unsubmitted draft
    const inspectorGone = (): boolean => !inspectorAvailable(this.cb.getState());

    // A field in a detached region may be going away with its panel (the app removed it; Chromium
    // blurs, and may fire change, while the field still reports connected): commit or reject a
    // microtask later, and not at all if the field left its root (or, leaving it: has focus
    // again). In place the timing is exactly as before.
    const settle = (input: HTMLInputElement, fn: () => void, leaving = false): void => {
      const root = input.getRootNode();
      if (root === this.shadow) return fn();
      queueMicrotask(() => {
        if (!input.isConnected || input.getRootNode() !== root) return;
        if (!leaving || this.cb.getActiveElement() !== input) fn();
      });
    };

    this.offsetXInput.addEventListener('focus', captureOffsetSession, { signal });
    this.offsetYInput.addEventListener('focus', captureOffsetSession, { signal });
    this.warpXInput.addEventListener('focus', captureWarpSession, { signal });
    this.warpYInput.addEventListener('focus', captureWarpSession, { signal });

    this.offsetXInput.addEventListener(
      'change',
      () => {
        if (this.regionMoving) return;
        // Read the draft and its session now: a deferred commit (detached region) may run after
        // the blur that follows change (Firefox on Tab, any engine on script focus), which ends
        // the session and writes the applied value back into the field
        const stale = inspectorGone() || !isOffsetSessionCurrent();
        const val = stale ? null : parseStrictNumericInput(this.offsetXInput);
        settle(this.offsetXInput, () => {
          if (stale) {
            this.offsetEditSession = null;
            const applied = getImageOffset(this.cb.getState(), this.cb.getState().offsetTargetIndex);
            this.offsetXInput.value = String(Math.round(applied.x));
            return;
          }
          if (val === null) {
            this.cb.onOffsetInvalidInput('x');
          } else {
            this.cb.onOffsetSet('x', val);
          }
          const applied = getImageOffset(this.cb.getState(), this.cb.getState().offsetTargetIndex);
          this.offsetXInput.value = String(Math.round(applied.x));
        });
      },
      { signal },
    );
    this.offsetYInput.addEventListener(
      'change',
      () => {
        if (this.regionMoving) return;
        // Read the draft and its session now: a deferred commit (detached region) may run after
        // the blur that follows change (Firefox on Tab, any engine on script focus), which ends
        // the session and writes the applied value back into the field
        const stale = inspectorGone() || !isOffsetSessionCurrent();
        const val = stale ? null : parseStrictNumericInput(this.offsetYInput);
        settle(this.offsetYInput, () => {
          if (stale) {
            this.offsetEditSession = null;
            const applied = getImageOffset(this.cb.getState(), this.cb.getState().offsetTargetIndex);
            this.offsetYInput.value = String(Math.round(applied.y));
            return;
          }
          if (val === null) {
            this.cb.onOffsetInvalidInput('y');
          } else {
            this.cb.onOffsetSet('y', val);
          }
          const applied = getImageOffset(this.cb.getState(), this.cb.getState().offsetTargetIndex);
          this.offsetYInput.value = String(Math.round(applied.y));
        });
      },
      { signal },
    );

    this.warpTargetSelect.addEventListener(
      'change',
      () => {
        this.warpEditSession = null;
        this.cb.onWarpTargetChange(Number(this.warpTargetSelect.value));
      },
      { signal },
    );
    this.warpXInput.addEventListener(
      'change',
      () => {
        if (this.regionMoving) return;
        // Draft and session read now, applied later: see the offset handlers
        const stale = inspectorGone() || !isWarpSessionCurrent();
        const val = stale ? null : parseStrictNumericInput(this.warpXInput);
        settle(this.warpXInput, () => {
          if (stale) {
            this.warpEditSession = null;
            this.syncWarpNumericInputs(this.cb.getState(), true);
            return;
          }
          if (val === null) {
            this.cb.onWarpInvalidInput('x');
          } else {
            this.cb.onWarpCoordSet('x', val);
          }
          this.syncWarpNumericInputs(this.cb.getState(), true);
        });
      },
      { signal },
    );
    this.warpYInput.addEventListener(
      'change',
      () => {
        if (this.regionMoving) return;
        // Draft and session read now, applied later: see the offset handlers
        const stale = inspectorGone() || !isWarpSessionCurrent();
        const val = stale ? null : parseStrictNumericInput(this.warpYInput);
        settle(this.warpYInput, () => {
          if (stale) {
            this.warpEditSession = null;
            this.syncWarpNumericInputs(this.cb.getState(), true);
            return;
          }
          if (val === null) {
            this.cb.onWarpInvalidInput('y');
          } else {
            this.cb.onWarpCoordSet('y', val);
          }
          this.syncWarpNumericInputs(this.cb.getState(), true);
        });
      },
      { signal },
    );

    const handleNumericBlur = (
      input: HTMLInputElement,
      kind: 'offset' | 'warp',
      axis: 'x' | 'y',
    ) => {
      if (this.regionMoving) return;
      const sessionOk =
        !inspectorGone() && (kind === 'offset' ? isOffsetSessionCurrent() : isWarpSessionCurrent());
      if (kind === 'offset') this.offsetEditSession = null;
      else this.warpEditSession = null;
      if (sessionOk && (input.validity?.badInput || input.value.trim() === '')) {
        settle(input, () => {
          if (kind === 'offset') {
            this.cb.onOffsetInvalidInput(axis);
          } else {
            this.cb.onWarpInvalidInput(axis);
          }
        }, true);
      }
      this.sync(this.cb.getState());
    };

    this.offsetXInput.addEventListener('blur', () => handleNumericBlur(this.offsetXInput, 'offset', 'x'), { signal });
    this.offsetYInput.addEventListener('blur', () => handleNumericBlur(this.offsetYInput, 'offset', 'y'), { signal });
    this.warpXInput.addEventListener('blur', () => handleNumericBlur(this.warpXInput, 'warp', 'x'), { signal });
    this.warpYInput.addEventListener('blur', () => handleNumericBlur(this.warpYInput, 'warp', 'y'), { signal });

    this.shortcutsCheckbox.addEventListener(
      'change',
      () => {
        this.cb.onToggleShortcutsEnabled(this.shortcutsCheckbox.checked);
      },
      { signal },
    );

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

    this.shortcutsDialog.addEventListener(
      'close',
      () => {
        if (this.suppressDialogRestore || !this.dialogInvoker) {
          this.suppressDialogRestore = false;
          this.dialogInvoker = null;
          return;
        }
        const invoker = this.dialogInvoker;
        this.dialogInvoker = null;
        const isFocusable = (el: HTMLElement): boolean => {
          if (!el.isConnected || el.hidden || (el as HTMLButtonElement).disabled) return false;
          if (el.getRootNode() !== this.shadow && !this.isVisiblyUsable(el)) return false;
          const tag = el.tagName.toLowerCase();
          if (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'a') {
            return el.tabIndex >= 0;
          }
          return el.hasAttribute('tabindex') && el.tabIndex >= 0;
        };
        if (invoker && isFocusable(invoker)) {
          invoker.focus();
          if (this.cb.getActiveElement() === invoker) {
            return;
          }
        }
        if (isFocusable(this.helpBtn)) {
          this.helpBtn.focus();
          if (this.cb.getActiveElement() === this.helpBtn) {
            return;
          }
        }
        this.focusFallback();
      },
      { signal },
    );
  }

  public dispose(): void {
    // Close an open Help (restoring the page) before its handlers go: never leave a dead dialog
    // open, and never strand focus that was inside it
    const focusInHelp = this.shortcutsDialog.contains(this.cb.getActiveElement());
    this.closeShortcutsDialog(focusInHelp);
    this.fallbackModalCleanup?.();
    this.abortController.abort();
    for (const controller of this.clickDelegation.values()) controller.abort();
    this.clickDelegation.clear();
  }

  /** Handles button clicks inside `root` (the main shadow root, or one hosting a region) */
  public delegateClicks(root: ShadowRoot): void {
    if (this.abortController.signal.aborted || this.clickDelegation.has(root)) return;
    const controller = new AbortController();
    root.addEventListener('click', this.handleClick, { signal: controller.signal });
    this.clickDelegation.set(root, controller);
  }

  public stopDelegatingClicks(root: ShadowRoot): void {
    this.clickDelegation.get(root)?.abort();
    this.clickDelegation.delete(root);
  }

  /** Set while a region is moved between shadow roots (see `regionMoving`) */
  public setRegionMoving(moving: boolean): void {
    this.regionMoving = moving;
  }

  private isVisiblyUsable(el: Element): boolean {
    return isVisiblyUsable(el, this.shadow);
  }

  public focusFallback(exitingEl?: Element): void {
    const state = this.cb.getState();
    const candidates: Array<HTMLElement | undefined> = [];

    if (canCompare(state)) {
      const activeModeBtn = this.modeButtons.find((b) => b.dataset['mode'] === state.mode);
      candidates.push(activeModeBtn, this.inspectorBtn, this.helpBtn);
    } else {
      candidates.push(this.helpBtn);
    }

    // Author-removed chrome (`no-toolbar`, `barebones`…) can leave no button: fall back to the stage
    if (this.stageViewport.getAttribute('tabindex') === '0') candidates.push(this.stageViewport);

    const isUsable = (el: HTMLElement): boolean => {
      if (exitingEl && (el === exitingEl || exitingEl.contains(el))) return false;
      if (!this.isVisiblyUsable(el) || el.closest('dialog:not([open])') !== null) return false;
      return !(el as HTMLButtonElement).disabled;
    };
    // While Help is open, focus stays in it (content behind a modal dialog is inert)
    const dialogOpen = this.shortcutsDialog.open || this.shortcutsDialog.hasAttribute('open');
    if (dialogOpen) candidates.unshift(this.dialogCloseBtn);
    for (const candidate of candidates) {
      if (!candidate || !isUsable(candidate)) continue;
      candidate.focus();
      if (this.cb.getActiveElement() === candidate) return;
    }
    // Last resort: any control still on screen (e.g. the Fade slider when the toolbar is gone),
    // in the main root first, then in the roots hosting a region
    for (const scope of [this.rootEl, ...this.cb.getHostedRoots()]) {
      for (const el of scope.querySelectorAll<HTMLElement>('button, input, select, summary, [tabindex="0"]')) {
        if (!isUsable(el) || el.tabIndex < 0) continue;
        el.focus();
        if (this.cb.getActiveElement() === el) return;
      }
    }
    // Nothing interactive left: the visible stage holds focus programmatically (tabindex -1;
    // also an empty stage, which otherwise has no tabindex)
    if (
      this.stageViewport.getAttribute('tabindex') !== '0' &&
      (!exitingEl || exitingEl !== this.stageViewport) &&
      isUsable(this.stageViewport)
    ) {
      this.stageViewport.setAttribute('tabindex', '-1');
      this.stageViewport.focus();
    }
  }

  private setHidden(el: HTMLElement, hidden: boolean, preferredFallback?: HTMLElement): void {
    if (hidden) this.preserveFocusBeforeHide(el, preferredFallback);
    el.hidden = hidden;
  }

  /** Removes the UI of features the author turned off (`no-<feature>` / `barebones`). */
  private syncFeatureVisibility(state: CompareState): void {
    const on = (feature: Parameters<typeof isFeatureOn>[1]) => isFeatureOn(state, feature);
    for (const btn of this.modeButtons) {
      this.setHidden(btn, !state.allowedModes.includes(btn.dataset['mode'] as CompareMode));
    }
    // A single allowed mode leaves nothing to switch to; `no-toolbar` also hides a detached group
    this.setHidden(
      this.modeGroupEl,
      toolbarGroupHidden({
        groupOff: !on('mode-switcher') || state.allowedModes.length < 2,
        toolbarOn: on('toolbar'),
        detached: this.modeGroupEl.parentElement !== this.toolbarEl,
      }),
    );
    for (const btn of [this.zoomOutBtn, this.zoomReadoutBtn, this.zoomInBtn, this.resetViewBtn]) {
      this.setHidden(btn, !on('zoom'));
    }
    this.setHidden(this.labelsBtn, !on('labels'));
    // A detached inspector is always shown: no button opens it
    this.setHidden(this.inspectorBtn, !inspectorAvailable(state) || state.inspectorDetached === true);
    this.setHidden(this.helpBtn, !on('help'));
    this.setHidden(this.crosshairBtn, !on('crosshair'));
    this.setHidden(this.keyboardCrosshairBtn, !on('crosshair'));
    this.setHidden(this.wheelZoomBtn, !on('zoom'));
    this.setHidden(this.wheelZoomInsBtn, !on('zoom'));
    this.setHidden(this.panPadEl, !on('pan'));
    this.setHidden(this.panFieldset, !on('pan'));
    this.setHidden(
      this.displayFieldset,
      this.crispInsBtn.hidden && this.wheelZoomInsBtn.hidden,
    );
    this.setHidden(this.statusBarEl, !on('status-bar'));
  }

  /**
   * Hides toolbar groups left empty by removed features so no blank bar remains. A group detached
   * into a panel is no longer a child of the toolbar, so it counts as absent.
   */
  private syncToolbarVisibility(state: CompareState): void {
    const hasVisibleChild = (el: HTMLElement) =>
      [...el.children].some((child) => !(child as HTMLElement).hidden);
    this.setHidden(
      this.viewControlsEl,
      toolbarGroupHidden({
        groupOff: !hasVisibleChild(this.viewControlsEl),
        toolbarOn: isFeatureOn(state, 'toolbar'),
        detached: this.viewControlsEl.parentElement !== this.toolbarEl,
      }),
    );
    this.setHidden(
      this.toolbarEl,
      !isFeatureOn(state, 'toolbar') || !hasVisibleChild(this.toolbarEl),
    );
  }

  public focusBlinkButton(): void {
    if (this.isVisiblyUsable(this.blinkBtn)) this.blinkBtn.focus();
    else this.focusFallback();
  }

  public focusWarpXInput(): void {
    if (
      !this.warpXInput.hidden &&
      !this.inspectorEl.hidden &&
      (this.warpXInput.getRootNode() === this.shadow || this.isVisiblyUsable(this.warpXInput))
    ) {
      this.warpXInput.focus();
    }
  }

  private preserveFocusBeforeHide(container: HTMLElement, preferredFallback?: HTMLElement): void {
    if (container.hidden) return;
    const active = this.cb.getActiveElement();
    if (!active) return;
    if (active === container || container.contains(active)) {
      if (
        preferredFallback &&
        !preferredFallback.hidden &&
        this.isVisiblyUsable(preferredFallback) &&
        !(preferredFallback as HTMLButtonElement).disabled &&
        preferredFallback !== container &&
        !container.contains(preferredFallback)
      ) {
        preferredFallback.focus();
      } else {
        this.focusFallback(container);
      }
    }
  }

  private preserveFocusBeforeDisable(
    el: HTMLButtonElement | HTMLInputElement,
    preferred?: HTMLElement,
  ): void {
    if (el.disabled) return;
    if (this.cb.getActiveElement() === el) {
      if (
        preferred &&
        preferred !== el &&
        preferred.isConnected &&
        !preferred.hidden &&
        this.isVisiblyUsable(preferred) &&
        !(preferred as HTMLButtonElement).disabled
      ) {
        preferred.focus();
        if (this.cb.getActiveElement() === preferred) return;
      }
      this.focusFallback(el);
    }
  }

  public openShortcutsDialog(): void {
    this.suppressDialogRestore = false;
    const active = this.cb.getActiveElement();
    if (isElementNode(active) && !this.shortcutsDialog.contains(active)) {
      this.dialogInvoker = active as HTMLElement;
    } else if (!this.dialogInvoker) {
      this.dialogInvoker = this.helpBtn;
    }

    let isModal = false;
    try {
      isModal = this.shortcutsDialog.matches(':modal');
    } catch {
      isModal = false;
    }

    if (this.fallbackModalCleanup) {
      return;
    }

    // If dialog has a stale non-modal `open` attribute (e.g. after DOM reconnect), normalize before showModal()
    if (this.shortcutsDialog.open && !isModal) {
      const invoker = this.dialogInvoker;
      this.closeShortcutsDialog(false);
      this.suppressDialogRestore = false;
      this.dialogInvoker = invoker;
    }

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
    this.openFallbackModal();
  }

  /**
   * Scripted modal used only when native showModal() is unavailable or throws: initial focus
   * inside the dialog, inert background, Tab containment, Escape dismissal, and focus restoration.
   */
  private openFallbackModal(): void {
    const dialog = this.shortcutsDialog;
    dialog.setAttribute('open', '');
    dialog.setAttribute('aria-modal', 'true');
    if (!dialog.hasAttribute('role')) dialog.setAttribute('role', 'dialog');
    dialog.classList.add('is-fallback-modal');

    // Make everything outside the dialog inert: first within this shadow tree, then continue from the
    // host up through the owning document so page content behind the modal cannot be activated
    const inerted: Element[] = [];
    let node: Element | null = dialog;
    while (node && node.parentNode) {
      const parent: ParentNode = node.parentNode;
      for (const sibling of Array.from(parent.children)) {
        if (
          sibling === node ||
          sibling.localName === 'style' ||
          sibling.localName === 'link' ||
          sibling.localName === 'script' ||
          sibling.localName === 'head'
        ) {
          continue;
        }
        if (!sibling.hasAttribute('inert')) {
          sibling.setAttribute('inert', '');
          inerted.push(sibling);
        }
      }
      if (parent === this.shadow) {
        node = this.shadow.host;
      } else if (parent.nodeType === 11 /* DocumentFragment / nested ShadowRoot */) {
        node = (parent as ShadowRoot).host ?? null;
      } else if (parent.nodeType === 9 /* Document */) {
        node = null;
      } else {
        node = parent as Element;
      }
    }

    const getFocusables = (): HTMLElement[] =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hidden && el.closest('[hidden]') === null);

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.cb.onCloseHelp();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = getFocusables();
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = this.cb.getActiveElement();
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener('keydown', onKeyDown);

    // The page behind is inert, but a click on the backdrop would still drop focus to <body>:
    // close Help, as the native dialog does on a backdrop click. Escape works wherever focus is,
    // and focus that escapes the dialog returns to it.
    const doc = this.shadow.host.ownerDocument;
    // An ancestor's closed shadow root hides the dialog from composedPath() at document level:
    // mark events as they pass through the dialog itself, and check the mark at the document
    const insideEvents = new WeakSet<Event>();
    const markInside = (e: Event): void => {
      insideEvents.add(e);
    };
    dialog.addEventListener('pointerdown', markInside, true);
    dialog.addEventListener('keydown', markInside, true);
    dialog.addEventListener('focusin', markInside, true);
    const inDialog = (e: Event): boolean => insideEvents.has(e) || e.composedPath().includes(dialog);
    const onOutsidePointer = (e: Event): void => {
      if (inDialog(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.cb.onCloseHelp();
    };
    const onDocKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || inDialog(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.cb.onCloseHelp();
    };
    const onFocusIn = (e: FocusEvent): void => {
      if (inDialog(e)) return;
      const first = getFocusables()[0];
      if (first) first.focus();
      else dialog.focus();
    };
    // Bubble phase, so the dialog's own (capturing) marks are set first
    doc.addEventListener('pointerdown', onOutsidePointer);
    doc.addEventListener('keydown', onDocKeyDown);
    doc.addEventListener('focusin', onFocusIn);

    this.fallbackModalCleanup = () => {
      doc.removeEventListener('pointerdown', onOutsidePointer);
      doc.removeEventListener('keydown', onDocKeyDown);
      doc.removeEventListener('focusin', onFocusIn);
      dialog.removeEventListener('pointerdown', markInside, true);
      dialog.removeEventListener('keydown', markInside, true);
      dialog.removeEventListener('focusin', markInside, true);
      dialog.removeEventListener('keydown', onKeyDown);
      dialog.classList.remove('is-fallback-modal');
      dialog.removeAttribute('aria-modal');
      for (const el of inerted) el.removeAttribute('inert');
      this.fallbackModalCleanup = null;
    };

    const initial = getFocusables()[0];
    if (initial) {
      initial.focus();
    } else {
      if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
      dialog.focus();
    }
  }

  /**
   * The comparison is leaving the document (or being moved by a framework) with Help open: Help
   * closes without restoring focus, as in place, unless it was opened from a detached region whose
   * panel is still on screen, where the user was
   */
  public closeShortcutsDialogOnDisconnect(): void {
    const open = this.shortcutsDialog.hasAttribute('open') || this.fallbackModalCleanup !== null;
    const invoker = open ? this.dialogInvoker : null;
    this.closeShortcutsDialog(false);
    if (invoker && invoker.getRootNode() !== this.shadow && invoker.isConnected && this.isVisiblyUsable(invoker)) {
      invoker.focus();
    }
  }

  public closeShortcutsDialog(restoreFocus = true): void {
    if (!restoreFocus) {
      this.suppressDialogRestore = true;
      this.dialogInvoker = null;
    }
    if (this.fallbackModalCleanup) {
      this.fallbackModalCleanup();
      const invoker = restoreFocus ? this.dialogInvoker : null;
      this.dialogInvoker = null;
      this.suppressDialogRestore = false;
      this.shortcutsDialog.removeAttribute('open');
      if (restoreFocus) {
        const target = invoker && invoker.isConnected && !invoker.hidden ? invoker : this.helpBtn;
        if (target.isConnected && this.isVisiblyUsable(target)) target.focus();
        if (this.cb.getActiveElement() !== target) this.focusFallback();
      }
      return;
    }
    if (typeof this.shortcutsDialog.close === 'function' && this.shortcutsDialog.open) {
      try {
        this.shortcutsDialog.close();
      } catch {
        this.shortcutsDialog.removeAttribute('open');
      }
    } else {
      this.shortcutsDialog.removeAttribute('open');
      if (restoreFocus && this.helpBtn.isConnected && this.isVisiblyUsable(this.helpBtn)) {
        this.helpBtn.focus();
      }
    }
  }

  private readonly handleClick = (e: Event): void => {
    const target = closestInShadow<HTMLElement>([this.shadow, ...this.cb.getHostedRoots()], e.target, 'button');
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

    const fadeStop = target.dataset['fadeStop'];
    if (fadeStop !== undefined) {
      this.cb.onSelectActiveIndex(Number(fadeStop));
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
      case 'zoom-fit-unlock':
        this.cb.onResetView();
        break;
      case 'reset-wipe':
        this.cb.onResetWipe();
        break;
      case 'toggle-animation':
        this.cb.onToggleAnimation();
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
      case 'fade-start':
        this.cb.onFadeChange(0);
        break;
      case 'fade-end':
        this.cb.onFadeChange(100);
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
      case 'onion-all-layers':
        this.cb.onOnionAllLayersToggle(true);
        break;
      case 'onion-none-layers':
        this.cb.onOnionAllLayersToggle(false);
        break;
      case 'toggle-diff-invert':
        this.cb.onDiffInvertChange();
        break;
      case 'measure-again':
        this.cb.onMeasureAgain();
        break;
      case 'toggle-blink':
        // Under reduced motion the button stays focusable (aria-disabled) but does nothing
        if (this.blinkBtn.getAttribute('aria-disabled') === 'true') break;
        this.cb.onToggleBlink();
        break;
      case 'toggle-crosshair':
        this.cb.onCrosshairToggle();
        break;
      case 'toggle-keyboard-crosshair':
        this.cb.onKeyboardCrosshairToggle();
        break;
      case 'toggle-crisp':
      case 'toggle-crisp-ins':
        this.cb.onCrispToggle();
        break;
      case 'toggle-wheel-zoom':
      case 'toggle-wheel-zoom-ins':
        this.cb.onWheelZoomToggle();
        break;
      case 'reset-target-offset':
        this.cb.onResetTargetOffset();
        break;
      case 'reset-offsets':
        this.cb.onResetOffsets();
        break;
      case 'reset-all-transforms':
        this.cb.onResetAllTransforms();
        break;
      case 'undo-warp':
        this.cb.onUndoWarp();
        break;
      case 'reset-selected-warp':
        this.cb.onResetSelectedWarp();
        break;
      case 'reset-all-warps':
        this.cb.onResetAllWarps();
        break;
      case 'quick-stretch':
        if (this.cb.getActiveElement() === this.quickStretchBtn && this.isVisiblyUsable(this.inspectorBtn)) {
          this.inspectorBtn.focus();
        }
        this.cb.onFitChange('stretch');
        break;
    }
  };

  public syncLayoutPanels(state: CompareState): void {
    const enabled = canCompare(state);

    this.syncFeatureVisibility(state);

    const hideModeBar = !enabled || !isFeatureOn(state, 'controls');
    if (hideModeBar) {
      this.preserveFocusBeforeHide(this.modeBarEl, this.helpBtn);
    }
    this.modeBarEl.hidden = hideModeBar;

    // Detached, it is shown whenever available: the app shows or hides its panel
    const hideInspector =
      !enabled || (!state.inspectorOpen && state.inspectorDetached !== true) || !inspectorAvailable(state);
    if (hideInspector) {
      this.preserveFocusBeforeHide(this.inspectorEl, enabled ? this.inspectorBtn : this.helpBtn);
    }
    this.inspectorEl.hidden = hideInspector;

    const hideWarp = !enabled || state.fit !== 'warp';
    if (hideWarp) {
      this.preserveFocusBeforeHide(this.warpFieldset, this.inspectorBtn);
    }
    this.warpFieldset.hidden = hideWarp;

    for (const [m, panel] of Object.entries(this.modePanels) as Array<[CompareMode, HTMLDivElement]>) {
      const shouldHide = state.mode !== m || !enabled;
      if (shouldHide) {
        this.preserveFocusBeforeHide(panel);
      }
      panel.hidden = shouldHide;
    }

    const hideDiffRow = state.mode !== 'difference' || !enabled;
    if (hideDiffRow) this.preserveFocusBeforeHide(this.diffSecondaryRow);
    this.diffSecondaryRow.hidden = hideDiffRow;

    const showPairPickers =
      enabled &&
      ((state.mode === 'fade' && !(state.fadeScope === 'sequence' && state.images.length > 2)) ||
        state.mode === 'wipe' ||
        state.mode === 'onion-skin' ||
        state.mode === 'difference' ||
        (state.mode === 'toggle' && state.toggleScope === 'pair' && state.images.length > 2));

    const isOnionAllLayers =
      state.mode === 'onion-skin' && state.onionScope === 'all' && state.images.length > 2;

    const hideChipsForSequence =
      state.mode === 'fade' && state.fadeScope === 'sequence' && state.images.length > 2;

    if (!showPairPickers) {
      this.preserveFocusBeforeHide(this.pairPickers);
    }
    this.pairPickers.hidden = !showPairPickers;

    const hideCompare = !showPairPickers || isOnionAllLayers;
    if (hideCompare) {
      this.preserveFocusBeforeHide(this.comparePickerField, this.selectBase);
    }
    this.comparePickerField.hidden = hideCompare;
    this.pairPickers.classList.toggle('is-single-picker', showPairPickers && hideCompare);
    this.modeBarEl.classList.toggle('has-pair-pickers', showPairPickers);
    this.modeBarEl.classList.toggle('is-sbs-mode', state.mode === 'side-by-side');
    this.modeBarEl.classList.toggle('is-onion-all', isOnionAllLayers);
    this.modeBarEl.classList.toggle(
      'is-flex-panel',
      state.mode === 'fade' || state.mode === 'onion-skin',
    );

    // Flip: its own rule (a pair view, two or more images, controls on), not the pickers'
    const showFlip = enabled && isPairView(state);
    if (!showFlip) this.preserveFocusBeforeHide(this.flipGroup);
    this.flipGroup.hidden = !showFlip;
    if (showFlip) {
      const baseIdx = state.mode === 'toggle' ? state.referenceIndex : state.activeIndex;
      const compareIdx = state.mode === 'toggle' ? this.toggleCompareIndex(state, baseIdx) : state.compareIndex;
      const base = state.images[baseIdx]?.label ?? 'Base';
      const compare = state.images[compareIdx]?.label ?? 'Compare';
      this.flipReadout.textContent = `Base: ${base}. Compare: ${compare}.`;
      // Keep the readout for assistive technology (aria-describedby), visually hiding it whenever
      // Base & Compare are already named on screen (pair pickers, Side-by-Side panes, or 2-img Toggle)
      const hideReadoutVisually =
        (showPairPickers && !hideCompare) ||
        state.mode === 'side-by-side' ||
        (state.mode === 'toggle' && state.images.length === 2);
      this.flipReadout.classList.toggle('visually-hidden', hideReadoutVisually);
      const swapBtn = this.flipGroup.querySelector<HTMLButtonElement>('[data-ref="swap-pair-btn"]');
      if (swapBtn) swapBtn.title = `Swap ${base} and ${compare}`;
    }

    // Side-by-Side already displays every image with its own numbered pane header & Base button
    const hideChips = !enabled || showPairPickers || hideChipsForSequence || state.mode === 'side-by-side';
    if (hideChips) {
      this.preserveFocusBeforeHide(this.imageChipsContainer);
    }
    this.imageChipsContainer.hidden = hideChips;

    const hideSelectionArea = hideChips && !showPairPickers && !showFlip;
    if (hideSelectionArea) {
      this.preserveFocusBeforeHide(this.selectionArea);
    }
    this.selectionArea.hidden = hideSelectionArea;
    this.modeBarEl.classList.toggle('is-selection-hidden', hideSelectionArea);
  }

  /** Toggle's Compare role: Pair B, or with exactly two images the image that is not Base */
  private toggleCompareIndex(state: CompareState, baseIdx: number): number {
    if (state.images.length === 2) return baseIdx === 0 ? 1 : 0;
    return state.compareIndex;
  }

  /**
   * Keep a slider at the user's value although the stage has not applied it yet (null releases it).
   * Returns whether anything changed.
   */
  public setHeldSliderValue(key: SliderKey, value: number | null): boolean {
    if (value === null) return this.heldSliderValues.delete(key);
    if (this.heldSliderValues.get(key) === value) return false;
    this.heldSliderValues.set(key, value);
    return true;
  }

  public sync(state: CompareState): void {
    const enabled = canCompare(state);
    this.rootEl.setAttribute('aria-label', state.accessibleLabel);

    for (const btn of this.modeButtons) {
      const isCurrent = btn.dataset['mode'] === state.mode;
      btn.setAttribute('aria-pressed', String(isCurrent));
      if (!enabled) this.preserveFocusBeforeDisable(btn);
      btn.disabled = !enabled;
    }

    const effectiveScale = this.cb.getEffectiveScale();
    const fitScale = this.cb.getFitScale();
    const zoomPct = Math.round(effectiveScale * 100);
    const atMaxZoom = enabled && !state.isFit && state.zoom >= MAX_ZOOM - 1e-4;
    const atMinZoom =
      enabled && (fitScale < MIN_ZOOM ? state.isFit : !state.isFit && state.zoom <= MIN_ZOOM + 1e-4);

    const disableBtn = (btn: HTMLButtonElement, disabled: boolean) => {
      if (disabled) this.preserveFocusBeforeDisable(btn);
      btn.disabled = disabled;
    };
    disableBtn(this.zoomOutBtn, !enabled || atMinZoom);
    disableBtn(this.zoomInBtn, !enabled || atMaxZoom);
    disableBtn(this.zoomReadoutBtn, !enabled);
    disableBtn(this.resetViewBtn, !enabled);
    disableBtn(this.labelsBtn, !enabled);
    disableBtn(this.inspectorBtn, !enabled);

    this.zoomReadoutBtn.textContent = state.isFit ? 'Fit' : `${zoomPct}%`;
    this.zoomReadoutBtn.setAttribute(
      'aria-label',
      state.isFit
        ? `Zoom is Fit (${zoomPct}%). Activate for 100% actual size`
        : `Zoom is ${zoomPct}%. Activate to Fit`,
    );

    const hideAnimBtn = !state.hasAnimatedImages;
    if (hideAnimBtn) this.preserveFocusBeforeHide(this.animationToggleBtn);
    this.animationToggleBtn.hidden = hideAnimBtn;
    const freezeForDiff = state.mode === 'difference';
    // Blink shows stills: Play is suppressed while it runs (or restores)
    const freezeForBlink = state.blinkParticipants !== null;
    if (freezeForDiff || freezeForBlink) this.preserveFocusBeforeDisable(this.animationToggleBtn);
    this.animationToggleBtn.disabled = freezeForDiff || freezeForBlink;
    this.animationToggleBtn.textContent = freezeForDiff
      ? 'Animation Frozen'
      : freezeForBlink
        ? 'Animation Paused'
        : state.animationsPlaying
          ? 'Pause Animation'
          : 'Play Animation';
    this.animationToggleBtn.title = freezeForBlink
      ? 'Animations stay paused while Blink runs'
      : freezeForDiff
        ? 'Animations are frozen in Difference mode so the map and its description match'
        : state.animationsPlaying
          ? 'Pause animated images'
          : 'Play animated images';

    this.labelsBtn.setAttribute('aria-pressed', String(state.showLabels));
    this.inspectorBtn.setAttribute('aria-expanded', String(enabled && state.inspectorOpen));
    this.transformDot.hidden = !enabled || !hasActiveTransforms(state);
    const detached = state.inspectorDetached === true;
    if (this.inspectorSummary.hidden === detached) this.inspectorSummary.hidden = !detached;
    const summary = hasActiveTransforms(state) ? 'Transforms applied' : 'No transforms applied';
    if (detached && this.inspectorSummary.textContent !== summary) this.inspectorSummary.textContent = summary;

    this.syncLayoutPanels(state);
    this.syncSelectOptions(state);
    this.syncImageChips(state);

    // In Toggle Pair mode, selectBase displays Pair A (referenceIndex) independently of activeIndex
    const pairAIndex =
      state.mode === 'toggle' && state.toggleScope === 'pair'
        ? state.referenceIndex
        : state.activeIndex;
    this.selectBase.value = String(pairAIndex);
    this.selectCompare.value = String(state.compareIndex);

    this.crosshairBtn.setAttribute('aria-pressed', String(state.syncCrosshair));
    this.keyboardCrosshairBtn.setAttribute('aria-pressed', String(state.keyboardCrosshairActive));
    this.crispBtn.setAttribute('aria-pressed', String(state.crispPixels));
    this.wheelZoomBtn.setAttribute('aria-pressed', String(state.wheelToZoom));
    this.crispInsBtn.setAttribute('aria-pressed', String(state.crispPixels));
    this.wheelZoomInsBtn.setAttribute('aria-pressed', String(state.wheelToZoom));

    const hideToggleScope = state.images.length <= 2;
    if (hideToggleScope) this.preserveFocusBeforeHide(this.toggleScopeBtn);
    this.toggleScopeBtn.hidden = hideToggleScope;
    this.toggleScopeBtn.setAttribute('aria-pressed', String(state.toggleScope === 'pair'));
    const activeImg = state.images[state.activeIndex];
    const blinking = state.blinkParticipants;
    if (state.mode === 'toggle' && (state.activeIndex !== 0 || blinking !== null)) {
      this.userHasToggled = true;
    }
    this.toggleHint.hidden =
      state.mode !== 'toggle' ||
      this.userHasToggled ||
      blinking !== null ||
      !enabled ||
      activeImg?.status !== 'loaded' ||
      !state.showLabels ||
      !isFeatureOn(state, 'labels');
    // While Blink runs the readout never names an image the stage is not showing
    const toggleStatusText = blinking
      ? blinking.length === 2
        ? `Blinking ${state.images[blinking[0]!]?.label ?? ''} ↔ ${state.images[blinking[1]!]?.label ?? ''}`
        : 'Blinking all images'
      : activeImg
        ? `${state.activeIndex + 1}/${state.images.length}: ${activeImg.label}`
        : 'Click image to switch';
    this.toggleStatus.textContent = toggleStatusText;
    this.toggleStatus.title = toggleStatusText;
    this.syncToggleStatusSizers(state);
    this.syncBlink(state);

    // Fade controls (a held value is the user's position, still waiting on the flash budget)
    const fade = this.heldSliderValues.get('fade') ?? Math.round(state.fade);
    this.fadeSlider.value = String(fade);
    this.syncSliderCssVars(this.fadeSlider);
    this.fadeValue.textContent = `${fade}%`;
    const hideFadeScope = state.images.length <= 2;
    if (hideFadeScope) this.preserveFocusBeforeHide(this.fadeScopeBtn);
    this.fadeScopeBtn.hidden = hideFadeScope;
    this.fadeScopeBtn.setAttribute('aria-pressed', String(state.fadeScope === 'sequence'));
    if (state.fadeScope === 'sequence' && state.images.length > 2) {
      const seq = computeFadeSequence(fade, state.images.length);
      const low = state.images[seq.lowerIndex]?.label ?? '';
      const high = state.images[seq.upperIndex]?.label ?? '';
      this.fadeStartFull.textContent = '1';
      this.fadeStartLabel.dataset['short'] = '1';
      this.fadeStartLabel.title = `Jump to 0% (${state.images[0]?.label ?? 'Image 1'})`;
      this.fadeStartLabel.setAttribute('aria-label', `1 — ${state.images[0]?.label ?? 'Image 1'} (0%)`);
      this.fadeEndFull.textContent = String(state.images.length);
      this.fadeEndLabel.dataset['short'] = String(state.images.length);
      this.fadeEndLabel.title = `Jump to 100% (${state.images[state.images.length - 1]?.label ?? `Image ${state.images.length}`})`;
      this.fadeEndLabel.setAttribute('aria-label', `${state.images.length} — ${state.images[state.images.length - 1]?.label ?? `Image ${state.images.length}`} (100%)`);
      this.fadeSequenceLabel.hidden = false;
      const seqLabelText =
        seq.upperOpacity === 0
          ? `${seq.lowerIndex + 1}/${state.images.length}: ${low}`
          : seq.lowerOpacity === 0
            ? `${seq.upperIndex + 1}/${state.images.length}: ${high}`
            : `${low} → ${high}`;
      this.fadeSequenceLabel.textContent = seqLabelText;
      this.fadeSequenceLabel.title = seqLabelText;
      this.syncFadeStops(state, fade);
      this.fadeSlider.setAttribute(
        'aria-valuetext',
        `${fade}% — ${low} to ${high}`,
      );
    } else {
      const baseLbl = state.images[state.activeIndex]?.label ?? 'Base';
      const cmpLbl = state.images[state.compareIndex]?.label ?? 'Compare';
      this.fadeStartFull.textContent = baseLbl;
      this.fadeStartLabel.dataset['short'] = 'A';
      this.fadeStartLabel.title = `Jump to 0% (${baseLbl})`;
      this.fadeStartLabel.setAttribute('aria-label', `A: ${baseLbl} (0%)`);
      this.fadeEndFull.textContent = cmpLbl;
      this.fadeEndLabel.dataset['short'] = 'B';
      this.fadeEndLabel.title = `Jump to 100% (${cmpLbl})`;
      this.fadeEndLabel.setAttribute('aria-label', `B: ${cmpLbl} (100%)`);
      this.fadeSequenceLabel.hidden = true;
      this.preserveFocusBeforeHide(this.fadeStopsContainer, this.fadeSlider);
      this.fadeStopsContainer.hidden = true;
      this.fadeSlider.setAttribute(
        'aria-valuetext',
        `${fade}% — ${baseLbl} to ${cmpLbl}`,
      );
    }

    // Wipe controls
    const wipePct = this.heldSliderValues.get('wipe') ?? Math.round(state.wipe);
    this.wipeValue.textContent = `${wipePct}%`;
    const wipeReady =
      enabled &&
      state.images[state.activeIndex]?.status === 'loaded' &&
      state.images[state.compareIndex]?.status === 'loaded';
    const wipeDisabled = !wipeReady || wipePct === 50;
    if (wipeDisabled) this.preserveFocusBeforeDisable(this.resetWipeBtn);
    this.resetWipeBtn.disabled = wipeDisabled;

    // Onion skin controls
    const onion = this.heldSliderValues.get('onion') ?? Math.round(state.onionOpacity);
    this.onionSlider.value = String(onion);
    this.syncSliderCssVars(this.onionSlider);
    this.onionValue.textContent = `${onion}%`;
    this.onionSlider.setAttribute('aria-valuetext', `${onion}% overlay opacity`);
    const hideOnionScope = state.images.length <= 2;
    if (hideOnionScope) this.preserveFocusBeforeHide(this.onionScopeBtn);
    this.onionScopeBtn.hidden = hideOnionScope;
    this.onionScopeBtn.setAttribute('aria-pressed', String(state.onionScope === 'all'));
    this.onionTintBtn.setAttribute('aria-pressed', String(state.onionTint));
    this.tintLegend.hidden = !state.onionTint;
    const multiOverlayTint = state.onionScope === 'all' && state.images.length > 2;
    this.tintCompareBadge.textContent = multiOverlayTint ? 'Overlays: Multi' : 'B: Cool';
    this.tintCompareSwatch.classList.toggle('tint-swatch-multi', multiOverlayTint);
    this.tintCompareSwatch.classList.toggle('tint-swatch-cool', !multiOverlayTint);
    this.syncOnionLayerCheckboxes(state);
    const allOnionUnchecked =
      state.mode === 'onion-skin' &&
      state.onionScope === 'all' &&
      state.images.length > 2 &&
      state.images.every((_img, idx) => idx === state.activeIndex || state.onionLayerVisibility[idx] === false);
    this.onionEmptyNote.hidden = !allOnionUnchecked;
    if (allOnionUnchecked) this.preserveFocusBeforeDisable(this.onionSlider);
    this.onionSlider.disabled = allOnionUnchecked;

    // Difference controls & WCAG 1.1.1 Spatial Text Alternative
    const gain = this.heldSliderValues.get('gain') ?? Math.round(state.diffGain);
    this.diffSlider.value = String(gain);
    this.syncSliderCssVars(this.diffSlider);
    this.diffValue.textContent = `${gain}×`;
    this.diffSlider.setAttribute('aria-valuetext', `${gain} times gain`);
    this.diffInvertBtn.setAttribute('aria-pressed', String(state.diffInvert));
    this.syncDiffSummary(state);

    // Inspector controls
    for (const btn of this.fitButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset['fit'] === state.fit));
    }
    this.fitRefSelect.value = state.fitReference;
    const baseOpt = this.fitRefSelect.options[0];
    const geomRefIdx = geometryReferenceIndex(state);
    const refImg = state.images[geomRefIdx];
    if (baseOpt) {
      const pinnedSuffix = state.geometryPin !== null ? ' (pinned)' : '';
      baseOpt.textContent = refImg
        ? `Base (#${geomRefIdx + 1}: ${refImg.label})${pinnedSuffix}`
        : 'Base Image (A)';
    }
    const loadedImages = state.images.filter((img) => img.status === 'loaded');
    const uniformSizes = loadedImages.length >= 2 && !hasDimensionMismatch(state.images);
    this.fitUniformNote.hidden = !uniformSizes || state.fit === 'warp';

    const anchorIgnored = state.fit === 'stretch' || state.fit === 'warp';
    if (anchorIgnored) this.preserveFocusBeforeHide(this.anchorFieldset, this.inspectorBtn);
    this.anchorFieldset.hidden = anchorIgnored;
    for (const btn of this.anchorButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset['anchor'] === state.anchor));
      btn.disabled = anchorIgnored;
    }
    if (anchorIgnored) {
      this.anchorNote.hidden = false;
      this.anchorNote.textContent = `Anchor does not apply in ${FIT_LABELS[state.fit]} mode.`;
    } else {
      this.anchorNote.hidden = true;
      this.anchorNote.textContent = '';
    }

    this.offsetTargetSelect.value = String(state.offsetTargetIndex);
    const offset = getImageOffset(state, state.offsetTargetIndex);
    const targetOffsetZero = offset.x === 0 && offset.y === 0;
    const anyOffsetActive = Object.values(state.offsets).some((o) => o.x !== 0 || o.y !== 0);
    if (targetOffsetZero) this.preserveFocusBeforeDisable(this.resetTargetOffsetBtn);
    this.resetTargetOffsetBtn.disabled = targetOffsetZero;
    if (!anyOffsetActive) this.preserveFocusBeforeDisable(this.resetOffsetsBtn);
    this.resetOffsetsBtn.disabled = !anyOffsetActive;

    const disableResetAll =
      !enabled || !hasActiveTransforms(state) || state.blinkParticipants !== null;
    if (disableResetAll) {
      this.preserveFocusBeforeDisable(
        this.resetAllTransformsBtn,
        state.blinkParticipants !== null ? this.blinkBtn : undefined,
      );
    }
    this.resetAllTransformsBtn.disabled = disableResetAll;
    const offsetSessionMatches =
      this.offsetEditSession !== null &&
      this.offsetEditSession.targetIndex === state.offsetTargetIndex &&
      this.offsetEditSession.sourceIdentityKey ===
        (state.images[state.offsetTargetIndex]?.sourceIdentityKey ?? '');
    const offsetActive = this.cb.getActiveElement();
    const offsetFieldFocused = offsetActive === this.offsetXInput || offsetActive === this.offsetYInput;
    if (this.offsetEditSession !== null && !offsetSessionMatches && offsetFieldFocused) {
      // Target changed under a focused field: discard the stale draft and bind the
      // still-focused field to the NEW target so the next valid edit applies (not silently reverted)
      this.offsetEditSession = {
        targetIndex: state.offsetTargetIndex,
        sourceIdentityKey: state.images[state.offsetTargetIndex]?.sourceIdentityKey ?? '',
      };
      const label = state.images[state.offsetTargetIndex]?.label ?? `image ${state.offsetTargetIndex + 1}`;
      this.cb.onAnnounce?.(`Offset target changed to ${label}; unsaved offset edit discarded`);
      this.offsetXInput.value = String(Math.round(offset.x));
      this.offsetYInput.value = String(Math.round(offset.y));
    }
    if (this.cb.getActiveElement() !== this.offsetXInput || !offsetSessionMatches) {
      this.offsetXInput.value = String(Math.round(offset.x));
    }
    if (this.cb.getActiveElement() !== this.offsetYInput || !offsetSessionMatches) {
      this.offsetYInput.value = String(Math.round(offset.y));
    }
    const activeOffsetErr =
      state.offsetError && state.offsetError.targetIndex === state.offsetTargetIndex
        ? state.offsetError
        : null;
    this.offsetErrorEl.hidden = !activeOffsetErr;
    this.offsetErrorEl.textContent = activeOffsetErr?.message ?? '';
    if (activeOffsetErr?.axis === 'x') {
      if (activeOffsetErr.isNotice) {
        this.offsetXInput.removeAttribute('aria-invalid');
      } else {
        this.offsetXInput.setAttribute('aria-invalid', 'true');
      }
      this.offsetXInput.setAttribute('aria-describedby', 'y11n-offset-error');
    } else {
      this.offsetXInput.removeAttribute('aria-invalid');
      this.offsetXInput.removeAttribute('aria-describedby');
    }
    if (activeOffsetErr?.axis === 'y') {
      if (activeOffsetErr.isNotice) {
        this.offsetYInput.removeAttribute('aria-invalid');
      } else {
        this.offsetYInput.setAttribute('aria-invalid', 'true');
      }
      this.offsetYInput.setAttribute('aria-describedby', 'y11n-offset-error');
    } else {
      this.offsetYInput.removeAttribute('aria-invalid');
      this.offsetYInput.removeAttribute('aria-describedby');
    }

    // Warp inspector
    this.warpFieldset.hidden = !enabled || state.fit !== 'warp';
    this.warpWipeNote.hidden = state.mode !== 'wipe';
    if (enabled && state.fit === 'warp') {
      // Wipe shows two images: only they can be warp targets there (keyed by index, not label)
      for (const opt of this.warpTargetSelect.options) {
        const idx = Number(opt.value);
        const eligible = state.mode !== 'wipe' || idx === state.activeIndex || idx === state.compareIndex;
        opt.disabled = !eligible;
        opt.hidden = !eligible;
      }
      this.warpTargetSelect.value = String(state.warpTargetIndex);
      this.syncWarpNumericInputs(state, false);
      const canUndo = this.cb.canUndoWarp();
      if (!canUndo) this.preserveFocusBeforeDisable(this.undoWarpBtn);
      this.undoWarpBtn.disabled = !canUndo;

      const activeWarpErr =
        state.warpError &&
        state.warpError.targetIndex === state.warpTargetIndex &&
        state.warpError.corner === state.selectedWarpCorner
          ? state.warpError
          : null;
      this.warpErrorEl.hidden = !activeWarpErr;
      this.warpErrorEl.textContent = activeWarpErr?.message ?? '';

      const invalidX = Boolean(activeWarpErr && (!activeWarpErr.axis || activeWarpErr.axis === 'x'));
      const invalidY = Boolean(activeWarpErr && (!activeWarpErr.axis || activeWarpErr.axis === 'y'));
      if (invalidX) {
        this.warpXInput.setAttribute('aria-invalid', 'true');
        this.warpXInput.setAttribute('aria-describedby', 'y11n-warp-error');
      } else {
        this.warpXInput.removeAttribute('aria-invalid');
        this.warpXInput.removeAttribute('aria-describedby');
      }
      if (invalidY) {
        this.warpYInput.setAttribute('aria-invalid', 'true');
        this.warpYInput.setAttribute('aria-describedby', 'y11n-warp-error');
      } else {
        this.warpYInput.removeAttribute('aria-invalid');
        this.warpYInput.removeAttribute('aria-describedby');
      }
    }

    this.syncStatusBar(state, zoomPct);
    this.shortcutsCheckbox.checked = shortcutsActive(state);
    const lockShortcuts = !isFeatureOn(state, 'shortcuts');
    if (lockShortcuts && this.cb.getActiveElement() === this.shortcutsCheckbox) this.dialogCloseBtn.focus();
    this.shortcutsCheckbox.disabled = lockShortcuts;
    // Without the toolbar's Help button, `?` is the only way back into Help: turning shortcuts off
    // there would be one-way, so the switch is not offered (they only work on the focused stage)
    const shortcutsLabel = this.shortcutsCheckbox.closest('label')!;
    this.setHidden(shortcutsLabel, !isFeatureOn(state, 'toolbar'), this.dialogCloseBtn);
    this.syncToolbarVisibility(state);
    // Tooltips name a shortcut key only while stage shortcuts work
    const keys = shortcutsActive(state);
    this.zoomOutBtn.title = keys ? 'Zoom out (-)' : 'Zoom out';
    this.zoomInBtn.title = keys ? 'Zoom in (+)' : 'Zoom in';
    this.resetViewBtn.title = keys ? 'Reset zoom and pan (0)' : 'Reset zoom and pan';
    this.helpBtn.title = keys ? 'Keyboard shortcuts (?)' : 'Keyboard shortcuts';
    // Help lists only shortcuts that work with the author's opt-outs
    // (`mode:<name>` requires that mode to be allowed by `modes`)
    let visibleRows = 0;
    const reachable = reachableModes(state);
    for (const row of this.shortcutsDialog.querySelectorAll<HTMLElement>('tr[data-requires]')) {
      const needs = (row.dataset['requires'] ?? '').split(' ');
      // `shortcuts` follows the effective state: the author's opt-out and the user's checkbox.
      // `a|b` is met by either.
      const met = (need: string): boolean =>
        need.startsWith('mode:')
          ? reachable.includes(need.slice(5) as CompareMode)
          : need === 'shortcuts'
            ? shortcutsActive(state)
            : isFeatureOn(state, need as Parameters<typeof isFeatureOn>[1]);
      row.hidden = !needs.every((need) => need.split('|').some(met));
      if (!row.hidden) visibleRows++;
    }
    this.shortcutsEmptyRow.hidden = visibleRows > 0;
    const flipNote = this.shortcutsDialog.querySelector<HTMLElement>('[data-ref="help-flip-note"]');
    if (flipNote) flipNote.hidden = !isFeatureOn(state, 'controls');
    // Mirror aria-pressed / aria-expanded into part names (covers stage panes and warp handles too)
    syncStateParts(this.rootEl);
    for (const root of this.cb.getHostedRoots()) syncStateParts(root);
  }

  /**
   * Fills the hidden sizers with every text the Toggle readout can show for these images, so the
   * readout's width (and the bar's wrapping) stays the same while the user switches images.
   */
  private syncToggleStatusSizers(state: CompareState): void {
    const n = state.images.length;
    const label = (i: number) => state.images[i]?.label ?? '';
    const texts = state.images.map((img, i) => `${i + 1}/${n}: ${img.label}`);
    if (n === 2) {
      texts.push(`Blinking ${label(state.referenceIndex)} ↔ ${label(state.referenceIndex === 0 ? 1 : 0)}`);
    } else if (n > 2) {
      texts.push(state.toggleScope === 'pair'
        ? `Blinking ${label(state.referenceIndex)} ↔ ${label(state.compareIndex)}`
        : 'Blinking all images');
    }
    const key = JSON.stringify(texts);
    if (key === this.toggleStatusSizerKey) return;
    this.toggleStatusSizerKey = key;
    this.toggleStatusSizers.replaceChildren(...texts.map((t) => {
      const span = this.toggleStatusSizers.ownerDocument.createElement('span');
      span.textContent = t;
      return span;
    }));
  }

  private syncBlink(state: CompareState): void {
    const info = this.cb.getBlinkInfo();
    this.blinkBtn.setAttribute('aria-pressed', String(info.running));
    if (info.reducedMotion) {
      this.blinkBtn.setAttribute('aria-disabled', 'true');
      this.blinkBtn.setAttribute('aria-describedby', 'y11n-blink-reason');
      this.blinkReason.textContent = 'Blink is off because your system asks for reduced motion.';
      this.blinkReason.hidden = false;
      this.preserveFocusBeforeDisable(this.blinkRate, this.blinkBtn);
      this.blinkRate.disabled = true;
    } else if (info.errorReason) {
      this.blinkBtn.removeAttribute('aria-disabled');
      this.blinkBtn.setAttribute('aria-describedby', 'y11n-blink-reason');
      this.blinkReason.textContent = info.errorReason;
      this.blinkReason.hidden = false;
      this.blinkRate.disabled = false;
    } else {
      this.blinkBtn.removeAttribute('aria-disabled');
      this.blinkBtn.removeAttribute('aria-describedby');
      this.blinkReason.hidden = true;
      this.blinkRate.disabled = false;
    }
    this.blinkRate.value = String(info.rate);
    this.syncSliderCssVars(this.blinkRate);
    this.blinkRateValue.textContent = info.rate === 3 ? 'up to 3/s' : `${info.rate}/s`;
    this.blinkRate.setAttribute('aria-valuetext', `up to ${info.rate} switch${info.rate === 1 ? '' : 'es'} per second`);
    // Editing an image that is not shown would mislead: lock alignment editing while Blink shows
    // another image (the Pan Pad stays, as drag pan's single-pointer alternative)
    const locked = state.blinkParticipants !== null;
    for (const fs of this.inspectorEl.querySelectorAll<HTMLFieldSetElement | HTMLDivElement>('[data-blink-lock]')) {
      if (fs instanceof HTMLFieldSetElement) {
        if (locked && !fs.disabled && fs.contains(this.cb.getActiveElement())) this.focusBlinkButton();
        fs.disabled = locked;
      } else {
        for (const btn of fs.querySelectorAll<HTMLButtonElement>('button')) {
          if (locked && this.cb.getActiveElement() === btn) this.focusBlinkButton();
          if (locked) btn.disabled = true;
        }
      }
    }
    if (locked && this.cb.getActiveElement() === this.quickStretchBtn) this.focusBlinkButton();
    this.quickStretchBtn.disabled = locked;
  }

  private syncWarpNumericInputs(state: CompareState, forceFocused: boolean): void {
    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    const quad =
      getImageWarp(state, state.warpTargetIndex) ?? createDefaultQuad(ref.width, ref.height);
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
    const warpSessionMatches =
      this.warpEditSession !== null &&
      this.warpEditSession.targetIndex === state.warpTargetIndex &&
      this.warpEditSession.sourceIdentityKey ===
        (state.images[state.warpTargetIndex]?.sourceIdentityKey ?? '') &&
      this.warpEditSession.corner === state.selectedWarpCorner;
    const warpActive = this.cb.getActiveElement();
    const warpFieldFocused = warpActive === this.warpXInput || warpActive === this.warpYInput;
    if (this.warpEditSession !== null && !warpSessionMatches && warpFieldFocused) {
      // Target/corner changed under a focused field: discard the stale draft and re-bind to the new target
      this.warpEditSession = {
        targetIndex: state.warpTargetIndex,
        sourceIdentityKey: state.images[state.warpTargetIndex]?.sourceIdentityKey ?? '',
        corner: state.selectedWarpCorner,
      };
      const label = state.images[state.warpTargetIndex]?.label ?? `image ${state.warpTargetIndex + 1}`;
      this.cb.onAnnounce?.(
        `Warp target changed to ${label}, ${state.selectedWarpCorner.toUpperCase()} corner; unsaved coordinate edit discarded`,
      );
      this.warpXInput.value = String(Math.round(selPt.x));
      this.warpYInput.value = String(Math.round(selPt.y));
    }
    if (forceFocused || this.cb.getActiveElement() !== this.warpXInput || !warpSessionMatches) {
      this.warpXInput.value = String(Math.round(selPt.x));
    }
    if (forceFocused || this.cb.getActiveElement() !== this.warpYInput || !warpSessionMatches) {
      this.warpYInput.value = String(Math.round(selPt.y));
    }
  }

  private resolvePairDiffDescription(state: CompareState): string {
    const aIdx = state.activeIndex;
    const bIdx = state.compareIndex;
    const imgA = state.images[aIdx];
    const imgB = state.images[bIdx];
    const map = state.diffDescriptions;
    const candidates = [
      `${aIdx}:${bIdx}`,
      `${bIdx}:${aIdx}`,
      imgA && imgB ? `${imgA.id}:${imgB.id}` : '',
      imgA && imgB ? `${imgB.id}:${imgA.id}` : '',
    ];
    for (const key of candidates) {
      if (key && map[key] && map[key]!.trim()) {
        return map[key]!.trim();
      }
    }
    return state.diffDescription.trim();
  }

  private syncDiffSummary(state: CompareState): void {
    this.diffLegend.textContent = diffLegendText(state.diffInvert);
    this.diffLegendSwatch.classList.toggle('is-inverted', state.diffInvert);
    const failed = state.diffReadbackState === 'failed';
    if (!failed) this.preserveFocusBeforeHide(this.measureAgainBtn, this.diffInvertBtn);
    this.measureAgainBtn.hidden = !failed;
    if (state.diffPercentLabel) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = state.diffPercentLabel.includes('inconclusive')
        ? state.diffPercentLabel
        : `${state.diffPercentLabel} changed`;
    } else if (state.diffPercent !== null) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = `${state.diffPercent}% changed`;
    } else if (state.diffUnavailableReason) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = state.diffUnavailableReason;
    } else if (
      state.mode === 'difference' &&
      canCompare(state) &&
      (state.diffReadbackState === 'pending' || state.diffReadbackState === 'readable') &&
      state.images[state.activeIndex]?.status !== 'error' &&
      state.images[state.compareIndex]?.status !== 'error'
    ) {
      this.diffMetricsBadge.hidden = false;
      this.diffMetricsBadge.textContent = 'Measuring…';
    } else {
      this.diffMetricsBadge.hidden = true;
    }

    const authorDesc = this.resolvePairDiffDescription(state);
    const parts: string[] = [];
    if (authorDesc) parts.push(authorDesc);
    if (state.diffSpatialSummary) parts.push(state.diffSpatialSummary);
    if (parts.length === 0 && state.diffUnavailableReason) {
      const pairFailed =
        state.images[state.activeIndex]?.status === 'error' ||
        state.images[state.compareIndex]?.status === 'error';
      parts.push(
        pairFailed
          ? 'An image in this pair failed to load. Use Retry on the failed image, or check that its URL is reachable.'
          : state.diffCorsBlocked
            ? 'Difference map requires CORS (crossorigin="anonymous") or an author-provided diffDescription / diffDescriptions text equivalent for cross-origin images.'
            : state.diffUnavailableReason,
      );
    }
    const combinedText = parts.join(' ');

    if (!combinedText && state.diffRegions.length === 0) {
      this.preserveFocusBeforeHide(this.diffSummaryDetails);
      this.diffSummaryDetails.hidden = true;
      return;
    }

    this.diffSummaryDetails.hidden = false;
    this.diffSpatialText.textContent = combinedText;

    const sig = state.diffRegions.map((r) => `${r.region}:${r.label}`).join('|');
    if (sig === this.lastDiffRegionsSig) return;
    this.lastDiffRegionsSig = sig;

    if (state.diffRegions.length === 0) {
      this.diffRegionsTable.hidden = true;
      this.diffRegionsBody.replaceChildren();
      return;
    }

    this.diffRegionsTable.hidden = false;
    this.diffRegionsBody.replaceChildren();
    const maxRegionPct = Math.max(
      ...state.diffRegions.map((r) => r.percentChanged),
      1,
    );
    for (const rowData of state.diffRegions) {
      const tr = document.createElement('tr');
      tr.setAttribute('role', 'row');
      const heat =
        rowData.changedCount > 0
          ? 6 + Math.round((rowData.percentChanged / maxRegionPct) * 22)
          : 0;
      tr.style.setProperty('--_heat', `${heat}%`);
      const tdName = document.createElement('td');
      tdName.setAttribute('role', 'cell');
      tdName.textContent = rowData.region.replace('-', ' ');
      const tdPct = document.createElement('td');
      tdPct.setAttribute('role', 'cell');
      tdPct.className = 'tabular';
      tdPct.textContent = rowData.label;
      tr.append(tdName, tdPct);
      this.diffRegionsBody.append(tr);
    }
  }

  private syncFadeStops(state: CompareState, fade: number): void {
    const count = state.images.length;
    this.fadeStopsContainer.hidden = false;
    while (this.fadeStopButtons.length < count) {
      const idx = this.fadeStopButtons.length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-compact btn-micro tabular';
      addPart(btn, 'button');
      btn.dataset['fadeStop'] = String(idx);
      btn.textContent = String(idx + 1);
      this.fadeStopButtons.push(btn);
      this.fadeStopsContainer.append(btn);
    }
    const seq = computeFadeSequence(fade, count);
    const exactStop =
      seq.upperOpacity === 0 ? seq.lowerIndex : seq.lowerOpacity === 0 ? seq.upperIndex : -1;
    for (let i = 0; i < this.fadeStopButtons.length; i++) {
      const btn = this.fadeStopButtons[i]!;
      const img = state.images[i];
      if (!img) {
        this.preserveFocusBeforeHide(btn, this.fadeSlider);
        btn.hidden = true;
        continue;
      }
      btn.hidden = false;
      const stopPct = Math.round((i / (count - 1)) * 100);
      const isExact = i === exactStop;
      const isBlending =
        exactStop === -1 && (i === seq.lowerIndex || i === seq.upperIndex);
      btn.setAttribute('aria-pressed', String(isExact));
      btn.classList.toggle('is-fade-blending', isBlending);
      btn.setAttribute('aria-label', `Jump to frame ${i + 1}: ${img.label} (${stopPct}%)`);
      btn.title = `${i + 1}. ${img.label} (${stopPct}%)`;
    }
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
      addPart(btn, 'button', 'chip');
      btn.dataset['chipIndex'] = String(idx);
      const badge = document.createElement('span');
      badge.className = 'chip-index tabular';
      addPart(badge, 'index-badge');
      badge.textContent = String(idx + 1);
      const name = document.createElement('span');
      btn.append(badge, document.createTextNode(' '), name);
      this.chipButtons.push(btn);
      this.imageChipsContainer.append(btn);
    }

    const isBlinking = state.mode === 'toggle' && state.blinkParticipants !== null;
    this.imageChipsContainer.classList.toggle('is-blinking', isBlinking);
    for (let i = 0; i < this.chipButtons.length; i++) {
      const btn = this.chipButtons[i]!;
      const img = state.images[i];
      if (!img) {
        const survivingChip = this.chipButtons[Math.max(0, count - 1)];
        this.preserveFocusBeforeHide(btn, count > 0 ? survivingChip : undefined);
        btn.hidden = true;
        continue;
      }
      btn.hidden = false;
      const nameEl = btn.children[1] as HTMLSpanElement;
      nameEl.textContent = img.label;
      const isSelected = i === state.activeIndex;
      btn.setAttribute('aria-pressed', String(isSelected));
      const isBlinkShowing = state.mode === 'toggle' && state.blinkDisplayIndex === i;
      btn.classList.toggle('is-blink-showing', isBlinkShowing);
      const dims = img.status === 'loaded' ? ` (${img.naturalWidth}×${img.naturalHeight})` : '';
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
    const showAll =
      state.mode === 'onion-skin' && state.onionScope === 'all' && state.images.length > 2;
    if (!showAll) {
      this.preserveFocusBeforeHide(this.onionLayersRow, this.onionScopeBtn);
    }
    this.onionLayersRow.hidden = !showAll;
    if (!showAll) return;

    const count = state.images.length;
    if (count <= 3) {
      this.preserveFocusBeforeHide(this.onionLayerActions, this.onionScopeBtn);
    }
    this.onionLayerActions.hidden = count <= 3;
    const { signal } = this.abortController;
    while (this.onionCheckItems.length < count) {
      const idx = this.onionCheckItems.length;
      const label = document.createElement('label');
      label.className = 'check-label';
      const input = document.createElement('input');
      input.type = 'checkbox';
      addPart(input, 'checkbox');
      input.checked = true;
      input.addEventListener(
        'change',
        () => {
          this.cb.onOnionLayerToggle(idx, input.checked);
        },
        { signal },
      );
      const swatch = document.createElement('span');
      swatch.className = 'onion-layer-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      swatch.hidden = true;
      const text = document.createElement('span');
      label.append(input, swatch, text);
      this.onionCheckItems.push({ label, input, swatch, text });
      this.onionLayersContainer.append(label);
    }

    const layerSwatchColors = ['#16a34a', '#0d9488', '#0284c7', '#4f46e5', '#9333ea'];
    let orderIdx = 0;
    for (let i = 0; i < this.onionCheckItems.length; i++) {
      const item = this.onionCheckItems[i]!;
      const img = state.images[i];
      const shouldHide = !img || i === state.activeIndex;
      if (shouldHide) {
        this.preserveFocusBeforeHide(item.label, this.onionScopeBtn);
      }
      item.label.hidden = shouldHide;
      if (!img || shouldHide) continue;
      item.text.textContent = `${i + 1}. ${img.label}`;
      item.input.checked = state.onionLayerVisibility[i] !== false;
      item.swatch.hidden = !state.onionTint;
      item.swatch.style.background = layerSwatchColors[orderIdx % layerSwatchColors.length]!;
      orderIdx++;
    }
  }

  private syncStatusBar(state: CompareState, zoomPct: number): void {
    const zoomText = state.isFit ? `Fit (${zoomPct}%)` : `${zoomPct}%`;
    const showAnchor = state.fit !== 'stretch' && state.fit !== 'warp';
    this.statusSummary.textContent = showAnchor
      ? `${MODE_LABELS[state.mode]} · Zoom: ${zoomText} · Sizing: ${FIT_LABELS[state.fit]} · Anchor: ${ANCHOR_LABELS[state.anchor]}`
      : `${MODE_LABELS[state.mode]} · Zoom: ${zoomText} · Sizing: ${FIT_LABELS[state.fit]}`;

    if (state.warpError && !state.inspectorOpen) {
      this.statusWarning.hidden = false;
      this.statusWarning.textContent = state.warpError.message;
    } else if (state.clampedCount) {
      this.statusWarning.hidden = false;
      this.statusWarning.textContent = `Showing first ${state.images.length} of ${state.totalSuppliedCount} images (max 6)`;
    } else {
      this.statusWarning.hidden = true;
      this.statusWarning.textContent = '';
    }

    const mismatch = hasDimensionMismatch(state.images);
    if (mismatch) {
      const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
      this.statusDimensions.textContent = `Dimensions differ (ref ${ref.width}×${ref.height})`;
      const shouldHideQuick =
        state.fit === 'stretch' || state.fit === 'warp' || !isFeatureOn(state, 'inspector');
      if (shouldHideQuick) {
        this.preserveFocusBeforeHide(this.quickStretchBtn, this.inspectorBtn);
      }
      this.quickStretchBtn.hidden = shouldHideQuick;
    } else {
      const loaded = state.images.find((i) => i.status === 'loaded');
      this.statusDimensions.textContent = loaded
        ? `${state.images.length} images · ${loaded.naturalWidth}×${loaded.naturalHeight}`
        : `${state.images.length} images`;
      this.preserveFocusBeforeHide(this.quickStretchBtn, this.inspectorBtn);
      this.quickStretchBtn.hidden = true;
    }
  }
}
