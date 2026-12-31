import { addPart } from '../core/dom-utils';
import { diffLegendText } from '../core/diff-metrics';
import { createDefaultQuad } from '../core/homography';
import {
  chooseSbsGrid,
  computeFadePairOpacities,
  computeFadeSequence,
  computeFitScale,
  computeImagePlacement,
  computeOnionAllLayerAdditiveWeights,
  computeOnionAllLayerOpacities,
  computeReferenceDimensions,
  worldToScreen,
} from '../core/math';
import {
  canCompare,
  getImageOffset,
  getImageWarp,
  hasDimensionMismatch,
  inspectorAvailable,
  isAnimationFrozen,
  isFeatureOn,
  shortcutsActive,
  geometryReferenceIndex,
} from '../core/state';
import {
  VALID_MODES,
  type CompareState,
  type Dimensions,
  type Point2D,
  type Quad,
  type ResolvedImage,
  type WarpCornerKey,
} from '../types';

const CORNER_KEYS: readonly WarpCornerKey[] = ['tl', 'tr', 'br', 'bl'];
const CORNER_NAMES: Record<WarpCornerKey, string> = {
  tl: 'Top-left',
  tr: 'Top-right',
  br: 'Bottom-right',
  bl: 'Bottom-left',
};

function supportsPlusLighter(): boolean {
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('mix-blend-mode', 'plus-lighter');
  } catch {
    return false;
  }
}

export function resolvePairDiffDescription(state: CompareState): string {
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

export interface StageRendererCallbacks {
  onImageLoad: (
    index: number,
    requestKey: string,
    width: number,
    height: number,
    currentSrc: string,
    imgEl?: HTMLImageElement,
  ) => void;
  /** `failedUrl` is the request the browser actually made (selected srcset candidate or src). */
  onImageError: (index: number, requestKey: string, failedUrl?: string) => void;
  onRetryImage: (index: number) => void;
  onSetBaseImage: (index: number) => void;
  onPreserveFocus: (exitingContainer: Element) => void;
  onSwitchToSideBySide: () => void;
  /** `layout="fill"`: a Side-by-Side arrangement change was held to the next frame; render again */
  onRequestRender: () => void;
  /** The focused element in the component's main shadow root or in a root hosting one of its regions */
  getActiveElement: () => Element | null;
}

interface PaneRecord {
  root: HTMLDivElement;
  header: HTMLDivElement;
  headerIndex: HTMLSpanElement;
  headerName: HTMLSpanElement;
  headerDims: HTMLSpanElement;
  setBaseBtn: HTMLButtonElement;
  viewport: HTMLDivElement;
  camera: HTMLDivElement;
  refFrame: HTMLDivElement;
  layer: HTMLDivElement;
  img: HTMLImageElement;
  stillCanvas: HTMLCanvasElement | null;
  stillDrawnKey: string;
  errorCard: HTMLDivElement;
  errorText: HTMLSpanElement;
  retryBtn: HTMLButtonElement;
  crosshairX: HTMLDivElement;
  crosshairY: HTMLDivElement;
  currentSrcKey: string;
  currentIdentityKey: string;
  loadGeneration: number;
}

interface OverlayLayerRecord {
  surface: HTMLDivElement;
  layer: HTMLDivElement;
  img: HTMLImageElement;
  stillCanvas: HTMLCanvasElement | null;
  stillDrawnKey: string;
  currentSrcKey: string;
  currentIdentityKey: string;
  loadGeneration: number;
}

export class StageRenderer {
  private readonly callbacks: StageRendererCallbacks;

  private readonly stageShell: HTMLDivElement;
  private readonly stageViewport: HTMLDivElement;
  private readonly stageInstructions: HTMLParagraphElement;
  private readonly emptyState: HTMLDivElement;
  private readonly sbsGrid: HTMLDivElement;
  private readonly overlayCanvas: HTMLDivElement;
  private readonly stageLoading: HTMLDivElement;
  private readonly stageBadge: HTMLDivElement;
  private readonly stageFloatingControls: HTMLDivElement;
  private readonly warpOverlay: HTMLDivElement;
  /** "Switch to Side-by-Side" in the Difference CORS notice */
  private corsSwitchBtn!: HTMLButtonElement;
  private readonly warpPolyOuter: SVGPolygonElement;
  private readonly warpPolyInner: SVGPolygonElement;
  private readonly warpHandles: Record<WarpCornerKey, HTMLButtonElement>;
  private readonly wipeUi: HTMLDivElement;
  private readonly wipeDivider: HTMLDivElement;
  private readonly wipeRange: HTMLInputElement;
  private readonly wipeHandle: HTMLDivElement;
  private readonly wipeLabelBase: HTMLSpanElement;
  private readonly wipeLabelCompare: HTMLSpanElement;
  private readonly diffStageLegend: HTMLParagraphElement;
  private corsNoticeText!: HTMLParagraphElement;
  /** Wipe value the user asked for while the flash guard defers it (the range shows it first) */
  private wipeHeld: number | null = null;
  /**
   * Blink's own stills, drawn once at Start from what each participant shows, so ticks only ever
   * swap frozen frames (a live animation, or a responsive candidate swap, can never show mid-Blink)
   */
  private readonly blinkStills = new Map<number, HTMLCanvasElement>();
  /** Where focus went when a loading side made the focused divider inert (restored when it settles) */
  private wipeFocusDisplacedTo: Element | null = null;

  // Persistent DOM pools to avoid recreating <img> nodes or losing focus
  private readonly sbsPanes: PaneRecord[] = [];
  /** Side-by-Side pane order (slot → image index); Flip exchanges the Base and Compare panes */
  private paneOrder: number[] = [];
  private overlayCamera: HTMLDivElement | null = null;
  private overlayRefFrame: HTMLDivElement | null = null;
  private readonly overlayLayers: OverlayLayerRecord[] = [];
  private overlayErrorContainer: HTMLDivElement | null = null;
  private overlayCorsNotice: HTMLDivElement | null = null;
  private lastOverlayErrorSig = '';
  private contributingFailedIndices: number[] = [];
  /** `layout="fill"`: the Fit bar is not shown (the view controls offer Fit and nothing around scrolls) */
  private fitBarSuppressed = false;
  /** `layout="fill"`: Side-by-Side arrangement written inline, or null when the stylesheet decides */
  private sbsArrangement: { cols: number; rows: number } | null = null;
  /** An arrangement was written this frame (at most one write per frame while it does not fit) */
  private sbsWriteLocked = false;
  private sbsRecheckQueued = false;

  public getContributingFailedIndices(): readonly number[] {
    return this.contributingFailedIndices;
  }

  constructor(shadow: ShadowRoot, callbacks: StageRendererCallbacks) {
    this.callbacks = callbacks;

    this.stageShell = shadow.querySelector('.stage-shell')!;
    this.stageViewport = shadow.querySelector('[data-ref="stage-viewport"]')!;
    this.stageInstructions = shadow.querySelector('#y11n-stage-instructions')!;
    this.emptyState = shadow.querySelector('[data-ref="empty-state"]')!;
    this.sbsGrid = shadow.querySelector('[data-ref="sbs-grid"]')!;
    this.overlayCanvas = shadow.querySelector('[data-ref="overlay-canvas"]')!;
    this.stageLoading = shadow.querySelector('[data-ref="stage-loading"]')!;
    this.stageBadge = shadow.querySelector('[data-ref="stage-badge"]')!;
    this.stageFloatingControls = shadow.querySelector('[data-ref="stage-floating-controls"]')!;
    this.warpOverlay = shadow.querySelector('[data-ref="warp-overlay"]')!;
    this.warpPolyOuter = shadow.querySelector('[data-ref="warp-poly-outer"]')!;
    this.warpPolyInner = shadow.querySelector('[data-ref="warp-poly-inner"]')!;
    this.warpHandles = {
      tl: shadow.querySelector('.warp-handle[data-corner="tl"]')!,
      tr: shadow.querySelector('.warp-handle[data-corner="tr"]')!,
      br: shadow.querySelector('.warp-handle[data-corner="br"]')!,
      bl: shadow.querySelector('.warp-handle[data-corner="bl"]')!,
    };
    this.wipeUi = shadow.querySelector('[data-ref="wipe-ui"]')!;
    this.wipeDivider = shadow.querySelector('[data-ref="wipe-divider"]')!;
    this.wipeRange = shadow.querySelector('[data-ref="wipe-range"]')!;
    this.wipeHandle = shadow.querySelector('[data-ref="wipe-handle"]')!;
    this.wipeLabelBase = shadow.querySelector('[data-ref="wipe-label-base"]')!;
    this.wipeLabelCompare = shadow.querySelector('[data-ref="wipe-label-compare"]')!;
    this.diffStageLegend = shadow.querySelector('[data-ref="diff-stage-legend"]')!;

    this.initOverlayScaffold();
  }

  private initOverlayScaffold(): void {
    this.overlayCamera = document.createElement('div');
    this.overlayCamera.className = 'camera-world';

    this.overlayRefFrame = document.createElement('div');
    this.overlayRefFrame.className = 'ref-frame';

    this.overlayCamera.append(this.overlayRefFrame);
    this.overlayCanvas.append(this.overlayCamera);

    this.overlayErrorContainer = document.createElement('div');
    this.overlayErrorContainer.className = 'error-banner';
    addPart(this.overlayErrorContainer, 'error');
    this.overlayErrorContainer.hidden = true;

    this.overlayCorsNotice = document.createElement('div');
    this.overlayCorsNotice.className = 'error-card';
    addPart(this.overlayCorsNotice, 'error');
    this.overlayCorsNotice.hidden = true;
    const corsMsg = document.createElement('p');
    this.corsNoticeText = corsMsg;
    corsMsg.style.margin = '0';
    corsMsg.textContent =
      'Difference view is unavailable for cross-origin images without CORS access or a text description (diffDescription).';
    const sbsBtn = document.createElement('button');
    this.corsSwitchBtn = sbsBtn;
    sbsBtn.type = 'button';
    sbsBtn.className = 'btn btn-compact';
    addPart(sbsBtn, 'button');
    sbsBtn.textContent = 'Switch to Side-by-Side';
    sbsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSwitchToSideBySide();
    });
    this.overlayCorsNotice.append(corsMsg, sbsBtn);

    this.overlayCanvas.append(this.overlayErrorContainer, this.overlayCorsNotice);
  }

  public getStageViewport(): HTMLDivElement {
    return this.stageViewport;
  }

  public setFitBarSuppressed(suppressed: boolean): void {
    this.fitBarSuppressed = suppressed;
  }

  /** Flip in Side-by-Side: the two panes trade positions, the others keep theirs */
  public swapPanes(a: number, b: number): void {
    const ia = this.paneOrder.indexOf(a);
    const ib = this.paneOrder.indexOf(b);
    if (ia < 0 || ib < 0) return;
    this.paneOrder[ia] = b;
    this.paneOrder[ib] = a;
  }

  /** New sources: panes return to image order */
  public resetPaneOrder(): void {
    this.paneOrder = [];
  }

  public getWipeRange(): HTMLInputElement {
    return this.wipeRange;
  }

  public getWipeDivider(): HTMLDivElement {
    return this.wipeDivider;
  }

  public getWipeHandle(): HTMLDivElement {
    return this.wipeHandle;
  }

  /** The first Retry button of the stage's failure card or banner, if one is shown */
  public getStageRetryButton(): HTMLButtonElement | null {
    const container = this.overlayErrorContainer;
    if (!container || container.hidden) return null;
    return container.querySelector<HTMLButtonElement>('button');
  }

  /** Shows `value` on the Wipe range ahead of the stage while the flash guard defers it (null releases it) */
  public setWipeHeld(value: number | null): void {
    this.wipeHeld = value;
  }

  /**
   * Draws one still per Blink participant from the frame it shows now (capped at 4096 px on the
   * long edge, at most 128 MiB in all). All or nothing: on failure nothing is kept. Returns why it
   * failed, or null.
   */
  public beginBlinkStills(indices: readonly number[], images: readonly ResolvedImage[]): string | null {
    this.endBlinkStills();
    const MAX_EDGE = 4096;
    const BUDGET = 128 * 1024 * 1024;
    const drawn = new Map<number, HTMLCanvasElement>();
    let bytes = 0;
    const fail = (why: string): string => {
      for (const c of drawn.values()) {
        c.width = 0;
        c.height = 0;
      }
      return why;
    };
    for (const i of indices) {
      const rec = this.overlayLayers[i];
      const image = images[i];
      if (!rec || !image || image.status !== 'loaded') return fail('Blink needs every image loaded');
      const still = rec.stillCanvas && !rec.stillCanvas.hidden ? rec.stillCanvas : null;
      const source: HTMLImageElement | HTMLCanvasElement = still ?? rec.img;
      const sw = still ? still.width : rec.img.naturalWidth;
      const sh = still ? still.height : rec.img.naturalHeight;
      if (!(sw > 0 && sh > 0) || (!still && (!rec.img.complete || rec.img.style.visibility === 'hidden'))) {
        return fail('Blink is unavailable: an image cannot be shown as a still frame');
      }
      const scale = Math.min(1, MAX_EDGE / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * scale));
      const h = Math.max(1, Math.round(sh * scale));
      bytes += w * h * 4;
      if (bytes > BUDGET) return fail('Blink is unavailable: the images are too large to hold as still frames');
      const canvas = document.createElement('canvas');
      canvas.className = 'still-canvas blink-still';
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return fail('Blink is unavailable: an image cannot be shown as a still frame');
      try {
        ctx.drawImage(source, 0, 0, w, h);
      } catch {
        return fail('Blink is unavailable: an image cannot be shown as a still frame');
      }
      // Each still keeps its image's accessible alternative
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', image.alt);
      canvas.hidden = true;
      drawn.set(i, canvas);
    }
    for (const [i, canvas] of drawn) {
      this.overlayLayers[i]!.layer.append(canvas);
      this.blinkStills.set(i, canvas);
    }
    return null;
  }

  /** Releases Blink's stills (their pixel buffers too) */
  public endBlinkStills(): void {
    for (const canvas of this.blinkStills.values()) {
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
    }
    this.blinkStills.clear();
  }

  /** Puts the Wipe range back on the painted (or held) value without a full render */
  public syncWipeRange(state: CompareState): void {
    const value = this.wipeHeld ?? state.wipe;
    this.wipeRange.value = String(value);
    this.wipeRange.setAttribute('aria-valuetext', `Base ${value}%, Compare ${100 - value}%`);
  }

  /** Viewport x (local CSS px) of the Wipe divider for a percentage */
  public wipeDividerX(state: CompareState, pct: number): number {
    return (this.getViewportDimensions(state).width * pct) / 100;
  }

  public getStageShell(): HTMLDivElement {
    return this.stageShell;
  }

  public getPaneViewport(index: number): HTMLDivElement | null {
    return this.sbsPanes[index]?.viewport ?? null;
  }

  public getRenderedImageElement(
    index: number,
    mode: CompareState['mode'],
  ): HTMLImageElement | null {
    if (mode === 'side-by-side') {
      return this.sbsPanes[index]?.img ?? null;
    }
    return this.overlayLayers[index]?.img ?? null;
  }

  /**
   * Returns the pixel source the user actually sees for an image: the paused still-frame
   * canvas when an animated image is frozen, otherwise the live <img>. Difference metrics
   * use this so the announced percentage matches the visible (paused) frame.
   */
  public getDiffSourceElement(
    index: number,
    mode: CompareState['mode'],
  ): HTMLImageElement | HTMLCanvasElement | null {
    const record = mode === 'side-by-side' ? this.sbsPanes[index] : this.overlayLayers[index];
    if (!record) return null;
    if (record.stillCanvas && !record.stillCanvas.hidden && record.img.hidden) {
      return record.stillCanvas;
    }
    return record.img;
  }

  /**
   * True when an overlay image must show a frozen frame but none could be drawn (no 2D context):
   * the decoded <img> is kept invisible, so its pixels are not what the reader sees.
   */
  public isStillUnavailable(index: number): boolean {
    const record = this.overlayLayers[index];
    if (!record) return false;
    const img = record.img;
    return (
      img.style.visibility === 'hidden' &&
      img.complete &&
      img.naturalWidth > 0 &&
      (!record.stillCanvas || record.stillCanvas.hidden)
    );
  }

  /**
   * Measures unscaled local CSS layout dimensions (clientWidth / clientHeight)
   * so ancestors with `transform: scale(...)` never corrupt layout math.
   */
  public getViewportDimensions(state: CompareState, paneIndex?: number): Dimensions {
    let targetEl: HTMLElement = this.stageViewport;
    if (state.mode === 'side-by-side') {
      const idx = paneIndex ?? state.activeIndex;
      const paneVp = this.sbsPanes[idx]?.viewport ?? this.sbsPanes[0]?.viewport;
      if (paneVp) targetEl = paneVp;
    }
    const cw = targetEl.clientWidth;
    const ch = targetEl.clientHeight;
    if (cw > 10 && ch > 10) {
      return { width: cw, height: ch };
    }
    const rect = targetEl.getBoundingClientRect();
    return {
      width: rect.width > 10 ? rect.width : 640,
      height: rect.height > 10 ? rect.height : 420,
    };
  }

  /**
   * Computes a single shared Fit scale across all visible Side-by-Side panes
   * (using the most constrained pane) so wrapped pane headers never give panes
   * different magnifications.
   */
  public getFitScale(state: CompareState, ref?: Dimensions): number {
    const r = ref ?? computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    if (state.mode === 'side-by-side' && state.images.length > 0) {
      let minScale = Number.POSITIVE_INFINITY;
      for (let i = 0; i < state.images.length; i++) {
        const vp = this.getViewportDimensions(state, i);
        const s = computeFitScale(vp, r);
        if (s < minScale) minScale = s;
      }
      if (Number.isFinite(minScale)) return minScale;
    }
    const vp = this.getViewportDimensions(state);
    return computeFitScale(vp, r);
  }

  public getEffectiveScale(state: CompareState, _paneIndex?: number): number {
    return state.isFit ? this.getFitScale(state) : state.zoom;
  }

  private getDifferenceVisibility(state: CompareState): {
    hideCameraVisual: boolean;
    showCorsNotice: boolean;
  } {
    if (state.mode !== 'difference') {
      return { hideCameraVisual: false, showCorsNotice: false };
    }
    if (resolvePairDiffDescription(state) !== '') {
      return { hideCameraVisual: false, showCorsNotice: false };
    }
    if (state.diffReadbackState === 'readable') {
      return { hideCameraVisual: false, showCorsNotice: false };
    }
    if (state.diffReadbackState === 'blocked' || state.diffReadbackState === 'failed') {
      return { hideCameraVisual: true, showCorsNotice: true };
    }
    // Pending verification: keep visual map hidden until readback succeeds or blocks
    return { hideCameraVisual: true, showCorsNotice: false };
  }

  private syncAnimatedPresentation(
    record: {
      layer: HTMLDivElement;
      img: HTMLImageElement;
      stillCanvas: HTMLCanvasElement | null;
      stillDrawnKey: string;
    },
    image: ResolvedImage,
    state: CompareState,
  ): void {
    const shouldPause = isAnimationFrozen(image, state);
    if (!shouldPause) {
      record.img.hidden = false;
      record.img.style.visibility = '';
      if (image.animated === false) {
        // Known static: the still frame will never be needed again, free its backing store
        this.releaseStillCanvas(record);
      } else if (record.stillCanvas) {
        record.stillCanvas.hidden = true;
      }
      return;
    }

    const readyToDraw =
      image.status === 'loaded' &&
      record.img.complete &&
      record.img.naturalWidth > 0 &&
      record.img.naturalHeight > 0;

    if (readyToDraw) {
      if (!record.stillCanvas) {
        const canvas = document.createElement('canvas');
        canvas.className = 'still-canvas';
        canvas.setAttribute('role', 'img');
        record.stillCanvas = canvas;
        record.layer.append(canvas);
      }
      const drawKey = `${image.requestKey}:${image.loadRevision}`;
      if (record.stillDrawnKey !== drawKey) {
        const maxEdge = 2048;
        const scale = Math.min(1, maxEdge / Math.max(record.img.naturalWidth, record.img.naturalHeight));
        const w = Math.max(1, Math.round(record.img.naturalWidth * scale));
        const h = Math.max(1, Math.round(record.img.naturalHeight * scale));
        record.stillCanvas.width = w;
        record.stillCanvas.height = h;
        record.stillCanvas.dataset['naturalWidth'] = String(record.img.naturalWidth);
        record.stillCanvas.dataset['naturalHeight'] = String(record.img.naturalHeight);
        const ctx = record.stillCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(record.img, 0, 0, w, h);
          record.stillDrawnKey = drawKey;
        }
      }
      if (record.stillDrawnKey === drawKey) {
        record.stillCanvas.setAttribute('aria-label', `${image.alt} (animation paused)`);
        record.stillCanvas.hidden = false;
        record.img.hidden = true;
        record.img.style.visibility = '';
        return;
      }
    }

    // While loading or if canvas 2D is unavailable, keep animated img invisible so it never autoplays (WCAG 2.2.2)
    if (record.stillCanvas) {
      record.stillCanvas.hidden = true;
    }
    record.img.hidden = false;
    record.img.style.visibility = 'hidden';
  }

  /** Hides a still-frame canvas AND drops its pixel buffer (a 2048² canvas holds ~16 MiB). */
  private releaseStillCanvas(record: { stillCanvas: HTMLCanvasElement | null; stillDrawnKey: string }): void {
    const canvas = record.stillCanvas;
    if (!canvas) return;
    canvas.hidden = true;
    if (canvas.width !== 0 || canvas.height !== 0) {
      canvas.width = 0;
      canvas.height = 0;
    }
    record.stillDrawnKey = '';
  }

  private hideSafely(el: HTMLElement): void {
    if (!el.hidden) {
      const active = this.callbacks.getActiveElement();
      if (active && (active === el || el.contains(active))) {
        this.callbacks.onPreserveFocus(el);
      }
      el.hidden = true;
    }
  }

  public render(state: CompareState): void {
    const active = canCompare(state);
    this.stageViewport.classList.toggle('is-crisp', state.crispPixels);
    this.stageViewport.classList.toggle('is-toggle-cursor', active && state.mode === 'toggle');
    const panOn = isFeatureOn(state, 'pan');
    this.stageViewport.classList.toggle('is-pannable', active && panOn && state.mode !== 'toggle');
    // A zoomed stage reserves touch for panning (touch-action: none), and the Fit (Unlock Scroll)
    // button is the way out. Without pan, or without zoom (no unlock button), keep vertical touch
    // scrolling for the page instead so it can never be trapped.
    // Component zoom off: let the browser's own pinch-zoom through (it is the user's only zoom).
    // Neither pan nor zoom: the stage handles no touch gesture, so leave all of them to the page
    // (e.g. a horizontal scroller around a barebones comparison). Taps still reach Toggle.
    const zoomOn = isFeatureOn(state, 'zoom');
    this.stageViewport.classList.toggle('native-pinch', !zoomOn);
    this.stageViewport.classList.toggle('native-touch', !zoomOn && !panOn);
    this.stageViewport.classList.toggle(
      'is-zoomed',
      active && panOn && isFeatureOn(state, 'zoom') && !state.isFit,
    );

    // The stage is a tab stop only while it has keyboard input (author opt-outs can remove all of it)
    const hasKeyboardInput =
      panOn ||
      shortcutsActive(state) ||
      state.mode === 'toggle' ||
      (state.mode === 'side-by-side' && state.keyboardCrosshairActive);

    // Instructions for keys that do nothing would only mislead screen-reader users
    this.stageInstructions.hidden = active && !hasKeyboardInput;

    if (active && hasKeyboardInput) {
      if (this.stageViewport.getAttribute('tabindex') !== '0') {
        this.stageViewport.setAttribute('tabindex', '0');
      }
      this.stageViewport.setAttribute('aria-roledescription', 'interactive image viewport');
      this.stageViewport.setAttribute('aria-describedby', 'y11n-stage-instructions');
      this.stageInstructions.textContent = this.describeStageKeyboard(state);
    } else if (active) {
      // Only when the stage *leaves* the Tab order; a stage clicked while out of it keeps focus
      if (
        this.callbacks.getActiveElement() === this.stageViewport &&
        this.stageViewport.getAttribute('tabindex') === '0'
      ) {
        this.callbacks.onPreserveFocus(this.stageViewport);
      }
      // Out of the Tab order, but still able to hold focus when no other control is left
      this.stageViewport.setAttribute('tabindex', '-1');
      this.stageViewport.removeAttribute('aria-roledescription');
      this.stageViewport.removeAttribute('aria-describedby');
    } else {
      if (this.callbacks.getActiveElement() === this.stageViewport) {
        this.callbacks.onPreserveFocus(this.stageViewport);
      }
      // Empty stage: not a Tab stop. If nothing else could take focus (e.g. `barebones` while the
      // app swaps datasets), keep holding it programmatically so it isn't dropped to <body>.
      if (this.callbacks.getActiveElement() === this.stageViewport) {
        this.stageViewport.setAttribute('tabindex', '-1');
      } else {
        this.stageViewport.removeAttribute('tabindex');
      }
      this.stageViewport.removeAttribute('aria-roledescription');
      this.stageViewport.removeAttribute('aria-describedby');
    }

    if (!active) {
      this.contributingFailedIndices = [];
      this.hideSafely(this.stageFloatingControls);
      this.renderEmptyState(state);
      this.hideSafely(this.sbsGrid);
      this.hideSafely(this.overlayCanvas);
      this.stageLoading.hidden = true;
      this.stageBadge.hidden = true;
      this.hideSafely(this.warpOverlay);
      this.hideWipeUi();
      this.diffStageLegend.hidden = true;
      this.retireUnusedPools(state.images.length, 'empty');
      return;
    }

    if (!this.emptyState.hidden) {
      const active = this.callbacks.getActiveElement();
      const hadEmptyFocus = active !== null && (active === this.emptyState || this.emptyState.contains(active));
      this.emptyState.hidden = true;
      if (hadEmptyFocus) {
        this.stageViewport.focus();
      }
    }
    // Without pan the stage never reserves touch, so there is no scroll to unlock: just "Fit"
    const unlockBtn = this.stageFloatingControls.querySelector<HTMLButtonElement>('button')!;
    const reservesTouch = isFeatureOn(state, 'pan');
    unlockBtn.textContent = reservesTouch ? 'Fit (Unlock Scroll)' : 'Fit';
    unlockBtn.title = reservesTouch ? 'Reset zoom to Fit and unlock page scrolling' : 'Reset zoom to Fit';
    if (state.isFit || !isFeatureOn(state, 'zoom') || this.fitBarSuppressed) {
      this.hideSafely(this.stageFloatingControls);
    } else {
      this.stageFloatingControls.hidden = false;
    }

    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));

    if (state.mode === 'side-by-side') {
      this.sbsGrid.hidden = false;
      this.hideSafely(this.overlayCanvas);
      this.stageLoading.hidden = true;
      this.stageBadge.hidden = true;
      this.hideWipeUi();
      this.diffStageLegend.hidden = true;
      this.renderSideBySide(state, ref);
      this.retireUnusedPools(state.images.length, 'side-by-side');
    } else {
      this.hideSafely(this.sbsGrid);
      this.overlayCanvas.hidden = false;
      this.renderOverlayMode(state, ref);
      this.retireUnusedPools(state.images.length, 'overlay');
    }

    this.renderWarpOverlay(state, ref);
  }

  /** Clears retired pool image sources and bumps generation so late/queued writes never fire. */
  private retireUnusedPools(activeCount: number, activePool: 'empty' | 'side-by-side' | 'overlay'): void {
    for (let i = 0; i < this.sbsPanes.length; i++) {
      const pane = this.sbsPanes[i]!;
      if (activePool !== 'side-by-side' || i >= activeCount) {
        if (pane.currentSrcKey !== '') {
          pane.loadGeneration++;
          pane.currentSrcKey = '';
          pane.currentIdentityKey = '';
          pane.img.removeAttribute('srcset');
          pane.img.removeAttribute('src');
          pane.stillDrawnKey = '';
          this.releaseStillCanvas(pane);
        }
      }
    }
    for (let i = 0; i < this.overlayLayers.length; i++) {
      const rec = this.overlayLayers[i]!;
      if (activePool !== 'overlay' || i >= activeCount) {
        if (rec.currentSrcKey !== '') {
          rec.loadGeneration++;
          rec.currentSrcKey = '';
          rec.currentIdentityKey = '';
          rec.img.removeAttribute('srcset');
          rec.img.removeAttribute('src');
          rec.stillDrawnKey = '';
          this.releaseStillCanvas(rec);
        }
      }
    }
  }

  /** Screen-reader instructions for the focused stage, listing only the keys that currently work. */
  private describeStageKeyboard(state: CompareState): string {
    const text = this.describeStageKeyboardBase(state);
    return state.mode === 'wipe'
      ? `${text} In Wipe mode, tap or click the image to move the divider there, or use the Wipe divider control that follows the viewport in the Tab order.`
      : text;
  }

  private describeStageKeyboardBase(state: CompareState): string {
    if (state.mode === 'side-by-side' && state.keyboardCrosshairActive) {
      return 'Crosshair cursor active in comparison viewport. Use arrow keys to move crosshair 10 pixels, Shift plus arrow keys for 1 pixel, Home to center, and Escape to exit crosshair mode.';
    }
    if (state.disabledFeatures.size === 0 && state.allowedModes.length === VALID_MODES.length) {
      return state.shortcutsEnabled
        ? 'Interactive comparison viewport. When focused, use arrow keys to pan (or press C in Side-by-Side mode for keyboard crosshair cursor), plus and minus to zoom, 0 to reset view, 1 through 6 to select images, and Space or Enter in Toggle mode to switch images. Single-pointer pan and alignment buttons are available in Transform and Align.'
        : 'Interactive comparison viewport. When focused, use arrow keys to pan and Space or Enter in Toggle mode to switch images. Single-character shortcuts are currently disabled. Single-pointer pan and alignment buttons are available in Transform and Align.';
    }

    const shortcuts = shortcutsActive(state);
    const keys: string[] = [];
    if (isFeatureOn(state, 'pan')) keys.push('arrow keys to pan');
    if (shortcuts && isFeatureOn(state, 'crosshair') && state.mode === 'side-by-side') {
      keys.push('C for keyboard crosshair cursor');
    }
    if (shortcuts && isFeatureOn(state, 'zoom')) keys.push('plus and minus to zoom, 0 to reset view');
    if (shortcuts) keys.push('1 through 6 to select images');
    if (state.mode === 'toggle') keys.push('Space or Enter to switch images');
    // Without the toolbar's Help button, `?` is the only way into Help: say so
    if (shortcuts && isFeatureOn(state, 'help') && !isFeatureOn(state, 'toolbar')) {
      keys.push('question mark for help');
    }

    let text = 'Interactive comparison viewport.';
    if (keys.length > 0) {
      const list = keys.length > 1 ? `${keys.slice(0, -1).join(', ')}, and ${keys[keys.length - 1]}` : keys[0];
      text += ` When focused, use ${list}.`;
    }
    if (!state.shortcutsEnabled && isFeatureOn(state, 'shortcuts')) {
      text += ' Single-character shortcuts are currently disabled.';
    }
    if (inspectorAvailable(state) && isFeatureOn(state, 'pan')) {
      text += ' Single-pointer pan and alignment buttons are available in Transform and Align.';
    }
    return text;
  }

  /** Fast path for synced crosshair updates during pointermove without full layout/homography re-render. */
  public renderCrosshair(state: CompareState): void {
    if (state.mode !== 'side-by-side' || !canCompare(state)) return;
    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    const scale = state.isFit ? this.getFitScale(state, ref) : state.zoom;
    const count = state.images.length;
    for (let i = 0; i < count; i++) {
      const pane = this.sbsPanes[i];
      if (!pane) continue;
      if (state.syncCrosshair && state.crosshairWorld) {
        const vp = this.getViewportDimensions(state, i);
        const pt = worldToScreen(state.crosshairWorld, vp, ref, state.panX, state.panY, scale);
        const inside = pt.x >= 0 && pt.x <= vp.width && pt.y >= 0 && pt.y <= vp.height;
        pane.crosshairX.hidden = !inside;
        pane.crosshairY.hidden = !inside;
        if (inside) {
          pane.crosshairX.style.top = `${pt.y}px`;
          pane.crosshairY.style.left = `${pt.x}px`;
        }
      } else {
        pane.crosshairX.hidden = true;
        pane.crosshairY.hidden = true;
      }
    }
  }

  private renderEmptyState(state: CompareState): void {
    this.emptyState.hidden = false;
    const count = state.images.length;
    const single = state.images[0];

    const key = `${count}:${single?.requestKey ?? ''}:${single?.label ?? ''}:${single?.alt ?? ''}:${single?.status ?? ''}:${single ? (isAnimationFrozen(single, state) ? 'frozen' : 'live') : ''}`;
    if (this.emptyState.dataset['renderKey'] === key) {
      return;
    }
    this.emptyState.dataset['renderKey'] = key;
    const active = this.callbacks.getActiveElement();
    if (active && this.emptyState.contains(active)) {
      this.callbacks.onPreserveFocus(this.emptyState);
    }
    this.emptyState.replaceChildren();

    const heading = document.createElement('strong');
    const detail = document.createElement('p');
    detail.style.margin = '0';

    if (count === 0) {
      heading.textContent = 'No images to compare';
      detail.textContent =
        'Add 2 to 6 <img> elements inside <y11n-image-compare> or set the .images property.';
      this.emptyState.append(heading, detail);
    } else if (single) {
      heading.textContent =
        single.status === 'error'
          ? `Failed to load ${single.label}`
          : 'Add at least 1 more image to compare';
      if (single.status === 'error') {
        detail.textContent = `Could not load ${single.label}. Retry loading or add 2 to 6 images to compare.`;
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn-compact';
        addPart(retryBtn, 'button', 'retry-button');
        retryBtn.textContent = 'Retry';
        retryBtn.setAttribute('aria-label', `Retry ${single.label}`);
        retryBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onRetryImage(0);
        });
        this.emptyState.append(heading, detail, retryBtn);
      } else {
        detail.textContent =
          single.status === 'loaded'
            ? `1 image loaded (${single.label}). Supports 2 to 6 images.`
            : `1 image loading (${single.label}). Supports 2 to 6 images.`;
        const preview = document.createElement('img');
        preview.className = 'single-preview';
        const reqKey = single.requestKey;
        const pauseSingle = isAnimationFrozen(single, state);
        preview.addEventListener('load', () => {
          if (preview.naturalWidth > 0 && preview.naturalHeight > 0) {
            this.callbacks.onImageLoad(
              0,
              reqKey,
              preview.naturalWidth,
              preview.naturalHeight,
              preview.currentSrc || preview.src,
              preview,
            );
          }
        });
        preview.addEventListener('error', () => {
          this.callbacks.onImageError(0, reqKey, preview.currentSrc || preview.src);
        });
        this.applyImageAttributes(
          { img: preview, currentSrcKey: single.requestKey, loadGeneration: 0 },
          single,
          false,
          0,
          single.requestKey,
        );
        if (pauseSingle) {
          // Paint the first decoded frame onto a canvas (works for opaque cross-origin images too,
          // since drawImage needs no readback) and keep the animated <img> invisible (WCAG 2.2.2)
          const stillPreview = document.createElement('canvas');
          stillPreview.className = 'single-preview-still still-canvas';
          stillPreview.setAttribute('role', 'img');
          stillPreview.setAttribute('aria-label', `${single.alt} (animation paused)`);
          stillPreview.hidden = true;
          preview.style.visibility = 'hidden';
          const paintStill = (): void => {
            if (!preview.complete || preview.naturalWidth === 0 || preview.naturalHeight === 0) return;
            const maxEdge = 2048;
            const scale = Math.min(1, maxEdge / Math.max(preview.naturalWidth, preview.naturalHeight));
            stillPreview.width = Math.max(1, Math.round(preview.naturalWidth * scale));
            stillPreview.height = Math.max(1, Math.round(preview.naturalHeight * scale));
            const ctx = stillPreview.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(preview, 0, 0, stillPreview.width, stillPreview.height);
            stillPreview.hidden = false;
            preview.hidden = true;
            preview.style.visibility = '';
          };
          preview.addEventListener('load', paintStill);
          paintStill();
          this.emptyState.append(heading, detail, stillPreview, preview);
        } else {
          this.emptyState.append(heading, detail, preview);
        }
      }
    }
  }

  /** Puts the pane elements in `paneOrder`, keeping focus on a moved pane's control */
  private syncPaneOrder(count: number): void {
    const valid =
      this.paneOrder.length === count &&
      [...this.paneOrder].sort((x, y) => x - y).every((v, i) => v === i);
    if (!valid) this.paneOrder = Array.from({ length: count }, (_, i) => i);
    const roots = this.paneOrder.map((i) => this.sbsPanes[i]!.root);
    const current = [...this.sbsGrid.children].filter((c) => roots.includes(c as HTMLDivElement));
    if (current.length === roots.length && current.every((c, i) => c === roots[i])) return;
    const active = this.callbacks.getActiveElement() as HTMLElement | null;
    const restore = active && roots.some((r) => r.contains(active)) ? active : null;
    for (const root of roots) this.sbsGrid.append(root);
    // Retired panes (beyond `count`) stay after the visible ones
    for (let i = count; i < this.sbsPanes.length; i++) this.sbsGrid.append(this.sbsPanes[i]!.root);
    if (restore && this.callbacks.getActiveElement() !== restore) restore.focus({ preventScroll: true });
  }

  private ensureSideBySidePanes(count: number): void {
    while (this.sbsPanes.length < count) {
      const idx = this.sbsPanes.length;
      const pane = this.createPaneRecord(idx);
      this.sbsPanes.push(pane);
      this.sbsGrid.append(pane.root);
    }
    for (let i = 0; i < this.sbsPanes.length; i++) {
      const pane = this.sbsPanes[i]!;
      if (i >= count) {
        this.hideSafely(pane.root);
      } else {
        pane.root.hidden = false;
      }
    }
  }

  /**
   * `layout="fill"`: picks the pane grid from the stage's own size (`chooseSbsGrid`) and writes it
   * inline; any other layout removes it so the container queries apply again.
   */
  private arrangeSideBySideForFill(state: CompareState, count: number, ref: Dimensions): void {
    const grid = this.sbsGrid;
    if (state.layout !== 'fill') {
      if (this.sbsArrangement !== null || grid.hasAttribute('data-fits')) {
        grid.style.removeProperty('grid-template-columns');
        grid.style.removeProperty('grid-template-rows');
        grid.removeAttribute('data-fits');
        this.sbsArrangement = null;
      }
      return;
    }
    const { height: headerH, minWidth: headerMinW } = this.measurePaneHeader(count);
    const bar = this.stageFloatingControls;
    const barH = bar.hidden ? 0 : bar.getBoundingClientRect().height;
    const stageW = this.stageViewport.clientWidth;
    const stageH = Math.max(0, this.stageShell.clientHeight - barH);
    const prefExtra = parseFloat(getComputedStyle(grid).getPropertyValue('--y11n-pane-min-height'));
    const choice = chooseSbsGrid(
      count,
      stageW,
      stageH,
      { preferred: Math.max(140, headerMinW), hard: Math.max(120, headerMinW) },
      { preferred: headerH + (Number.isFinite(prefExtra) ? prefExtra : 48), hard: headerH + 12 },
      {
        headerHeight: headerH,
        aspect: ref.height > 0 ? ref.width / ref.height : 1,
        current: this.sbsArrangement,
      },
    );
    grid.dataset['fits'] = String(choice.fits);
    const cur = this.sbsArrangement;
    if (cur && cur.cols === choice.cols && cur.rows === choice.rows) return;
    // Not fitting, the rows' minimum can resize the stage and notify the ResizeObserver again: at
    // most one arrangement change per frame, the next one is re-checked after it
    if (!choice.fits && this.sbsWriteLocked) {
      if (!this.sbsRecheckQueued) {
        this.sbsRecheckQueued = true;
        requestAnimationFrame(() => {
          this.sbsRecheckQueued = false;
          this.callbacks.onRequestRender();
        });
      }
      return;
    }
    grid.style.gridTemplateColumns = `repeat(${choice.cols}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `repeat(${choice.rows}, minmax(0, 1fr))`;
    this.sbsArrangement = { cols: choice.cols, rows: choice.rows };
    this.sbsWriteLocked = true;
    requestAnimationFrame(() => {
      this.sbsWriteLocked = false;
    });
  }

  /**
   * Height of a pane header (one line in fill, the same for every pane) and its minimum width:
   * index chip + gaps + widest pane button + padding (the name ellipsizes, the dimensions hide).
   */
  private measurePaneHeader(count: number): { height: number; minWidth: number } {
    const panes = this.sbsPanes.slice(0, count).filter((p) => !p.header.hidden && !p.root.hidden);
    const first = panes[0];
    if (!first) return { height: 0, minWidth: 0 };
    const px = (v: string) => parseFloat(v) || 0;
    const header = getComputedStyle(first.header);
    const title = getComputedStyle(first.headerIndex.parentElement!);
    let button = 0;
    for (const p of panes) button = Math.max(button, p.setBaseBtn.getBoundingClientRect().width);
    const minWidth =
      px(header.paddingLeft) +
      px(header.paddingRight) +
      px(header.borderLeftWidth) +
      px(header.borderRightWidth) +
      px(header.columnGap) +
      first.headerIndex.getBoundingClientRect().width +
      px(title.columnGap) +
      button;
    return { height: first.header.getBoundingClientRect().height, minWidth: Math.ceil(minWidth) };
  }

  private createPaneRecord(index: number): PaneRecord {
    const root = document.createElement('div');
    root.className = 'sbs-pane';
    addPart(root, 'pane');
    root.dataset['paneIndex'] = String(index);

    const header = document.createElement('div');
    header.className = 'sbs-pane-header';
    addPart(header, 'pane-header');

    const title = document.createElement('div');
    title.className = 'sbs-pane-title';
    addPart(title, 'pane-title');
    const headerIndex = document.createElement('span');
    headerIndex.className = 'chip-index tabular';
    addPart(headerIndex, 'index-badge');
    headerIndex.textContent = String(index + 1);
    const headerName = document.createElement('span');
    headerName.className = 'sbs-pane-name';
    title.append(headerIndex, headerName);

    const meta = document.createElement('div');
    meta.className = 'sbs-pane-meta';
    const headerDims = document.createElement('span');
    headerDims.className = 'tabular';
    addPart(headerDims, 'pane-dimensions');
    const setBaseBtn = document.createElement('button');
    setBaseBtn.type = 'button';
    setBaseBtn.className = 'btn btn-compact';
    addPart(setBaseBtn, 'button', 'set-base-button');
    setBaseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSetBaseImage(index);
    });
    meta.append(headerDims, setBaseBtn);
    header.append(title, meta);

    const viewport = document.createElement('div');
    viewport.className = 'sbs-pane-viewport';
    addPart(viewport, 'pane-viewport');
    viewport.dataset['paneIndex'] = String(index);

    const camera = document.createElement('div');
    camera.className = 'camera-world';

    const refFrame = document.createElement('div');
    refFrame.className = 'ref-frame';

    const layer = document.createElement('div');
    layer.className = 'stage-layer';

    const img = document.createElement('img');
    img.decoding = 'async';

    const record: PaneRecord = {
      root,
      header,
      headerIndex,
      headerName,
      headerDims,
      setBaseBtn,
      viewport,
      camera,
      refFrame,
      layer,
      img,
      stillCanvas: null,
      stillDrawnKey: '',
      errorCard: document.createElement('div'),
      errorText: document.createElement('span'),
      retryBtn: document.createElement('button'),
      crosshairX: document.createElement('div'),
      crosshairY: document.createElement('div'),
      currentSrcKey: '',
      currentIdentityKey: '',
      loadGeneration: 0,
    };

    img.addEventListener('load', () => {
      if (!record.currentSrcKey || (img.getAttribute('src') === null && img.getAttribute('srcset') === null)) return;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        this.callbacks.onImageLoad(
          index,
          record.currentSrcKey,
          img.naturalWidth,
          img.naturalHeight,
          img.currentSrc || img.src,
          img,
        );
      }
    });
    img.addEventListener('error', () => {
      if (!record.currentSrcKey || (img.getAttribute('src') === null && img.getAttribute('srcset') === null)) return;
      this.callbacks.onImageError(index, record.currentSrcKey, img.currentSrc || img.src);
    });

    layer.append(img);
    refFrame.append(layer);
    camera.append(refFrame);

    record.errorCard.className = 'error-card';
    addPart(record.errorCard, 'error');
    record.errorCard.hidden = true;
    record.retryBtn.type = 'button';
    record.retryBtn.className = 'btn btn-compact';
    addPart(record.retryBtn, 'button', 'retry-button');
    record.retryBtn.textContent = 'Retry';
    record.retryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.callbacks.getActiveElement() === record.retryBtn) {
        this.stageViewport.focus();
      }
      this.callbacks.onRetryImage(index);
    });
    record.errorCard.append(record.errorText, record.retryBtn);

    record.crosshairX.className = 'crosshair-x';
    addPart(record.crosshairX, 'crosshair', 'crosshair-x');
    record.crosshairX.hidden = true;
    record.crosshairX.setAttribute('aria-hidden', 'true');

    record.crosshairY.className = 'crosshair-y';
    addPart(record.crosshairY, 'crosshair', 'crosshair-y');
    record.crosshairY.hidden = true;
    record.crosshairY.setAttribute('aria-hidden', 'true');

    viewport.append(camera, record.errorCard, record.crosshairX, record.crosshairY);
    root.append(header, viewport);

    return record;
  }

  private renderSideBySide(state: CompareState, ref: Dimensions): void {
    const count = state.images.length;
    this.sbsGrid.dataset['count'] = String(count);
    this.ensureSideBySidePanes(count);
    this.syncPaneOrder(count);

    const failedIndices: number[] = [];

    // First pass: update headers/sources/error cards so pane viewport heights reflect wrapped headers before measuring shared Fit scale
    for (let i = 0; i < count; i++) {
      const image = state.images[i]!;
      const pane = this.sbsPanes[i]!;

      pane.root.setAttribute('aria-label', `${i + 1}. ${image.label}`);
      if (!state.showLabels || !isFeatureOn(state, 'labels')) {
        this.hideSafely(pane.header);
      } else {
        pane.header.hidden = false;
      }

      pane.headerName.textContent = image.label;
      pane.headerName.title = image.label;
      const animPausedSuffix = image.animated === true && isAnimationFrozen(image, state) ? ' · Paused' : '';
      pane.headerDims.textContent =
        image.status === 'loaded'
          ? `${image.naturalWidth}×${image.naturalHeight}${animPausedSuffix}`
          : image.status === 'error'
            ? 'Error'
            : 'Loading…';

      const isBase = i === state.activeIndex;
      pane.root.classList.toggle('is-base-pane', isBase);
      pane.root.classList.toggle('is-warp-target', state.fit === 'warp' && i === state.warpTargetIndex);
      const btnText = isBase ? 'Base (A)' : 'Set Base';
      pane.setBaseBtn.textContent = btnText;
      pane.setBaseBtn.setAttribute('aria-pressed', String(isBase));
      pane.setBaseBtn.setAttribute('aria-label', `${btnText}: ${image.label}`);
      pane.retryBtn.setAttribute('aria-label', `Retry ${image.label}`);

      this.syncImageSource(pane, image);
      this.syncAnimatedPresentation(pane, image, state);

      if (image.status === 'error') {
        failedIndices.push(i);
        pane.errorCard.hidden = false;
        pane.errorText.textContent = `Failed to load ${image.label}`;
        pane.layer.hidden = true;
      } else {
        this.hideSafely(pane.errorCard);
        pane.layer.hidden = false;
      }
    }

    this.arrangeSideBySideForFill(state, count, ref);

    const sharedScale = state.isFit ? this.getFitScale(state, ref) : state.zoom;

    for (let i = 0; i < count; i++) {
      const image = state.images[i]!;
      const pane = this.sbsPanes[i]!;
      const vp = this.getViewportDimensions(state, i);
      const origin = worldToScreen({ x: 0, y: 0 }, vp, ref, state.panX, state.panY, sharedScale);

      pane.camera.style.transform = `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${sharedScale})`;
      pane.refFrame.style.width = `${ref.width}px`;
      pane.refFrame.style.height = `${ref.height}px`;

      const imgW = image.naturalWidth || ref.width;
      const imgH = image.naturalHeight || ref.height;
      const placement = computeImagePlacement(
        imgW,
        imgH,
        ref,
        state.fit,
        state.anchor,
        getImageOffset(state, i),
        getImageWarp(state, i),
      );
      pane.refFrame.classList.toggle('is-clipped', placement.clipToRef);
      this.applyLayerPlacement(pane.layer, placement);

      if (state.syncCrosshair && state.crosshairWorld) {
        const pt = worldToScreen(state.crosshairWorld, vp, ref, state.panX, state.panY, sharedScale);
        const inside = pt.x >= 0 && pt.x <= vp.width && pt.y >= 0 && pt.y <= vp.height;
        pane.crosshairX.hidden = !inside;
        pane.crosshairY.hidden = !inside;
        if (inside) {
          pane.crosshairX.style.top = `${pt.y}px`;
          pane.crosshairY.style.left = `${pt.x}px`;
        }
      } else {
        pane.crosshairX.hidden = true;
        pane.crosshairY.hidden = true;
      }
    }
    this.contributingFailedIndices = failedIndices;
  }

  private ensureOverlayLayers(count: number): void {
    if (!this.overlayRefFrame) return;
    while (this.overlayLayers.length < count) {
      const idx = this.overlayLayers.length;
      const surface = document.createElement('div');
      surface.style.display = 'contents';

      const layer = document.createElement('div');
      layer.className = 'stage-layer';
      layer.dataset['imageIndex'] = String(idx);

      const img = document.createElement('img');
      img.decoding = 'async';

      const rec: OverlayLayerRecord = {
        surface,
        layer,
        img,
        stillCanvas: null,
        stillDrawnKey: '',
        currentSrcKey: '',
        currentIdentityKey: '',
        loadGeneration: 0,
      };

      img.addEventListener('load', () => {
        if (!rec.currentSrcKey || (img.getAttribute('src') === null && img.getAttribute('srcset') === null)) return;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.callbacks.onImageLoad(
            idx,
            rec.currentSrcKey,
            img.naturalWidth,
            img.naturalHeight,
            img.currentSrc || img.src,
            img,
          );
        }
      });
      img.addEventListener('error', () => {
        if (!rec.currentSrcKey || (img.getAttribute('src') === null && img.getAttribute('srcset') === null)) return;
        this.callbacks.onImageError(idx, rec.currentSrcKey, img.currentSrc || img.src);
      });

      layer.append(img);
      surface.append(layer);
      this.overlayRefFrame.append(surface);
      this.overlayLayers.push(rec);
    }
    for (let i = 0; i < this.overlayLayers.length; i++) {
      this.overlayLayers[i]!.layer.hidden = i >= count;
      this.overlayLayers[i]!.surface.hidden = i >= count;
    }
  }

  private renderOverlayMode(state: CompareState, ref: Dimensions): void {
    if (!this.overlayCamera || !this.overlayRefFrame) return;

    const count = state.images.length;
    this.ensureOverlayLayers(count);

    const vp = this.getViewportDimensions(state);
    const scale = state.isFit ? computeFitScale(vp, ref) : state.zoom;
    const origin = worldToScreen({ x: 0, y: 0 }, vp, ref, state.panX, state.panY, scale);

    this.overlayCamera.style.transform = `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${scale})`;
    this.overlayRefFrame.style.width = `${ref.width}px`;
    this.overlayRefFrame.style.height = `${ref.height}px`;

    const isDiff = state.mode === 'difference';
    const isFade = state.mode === 'fade';
    const useOnionAdditive =
      state.mode === 'onion-skin' &&
      state.onionScope === 'all' &&
      count > 2 &&
      supportsPlusLighter();

    const diffVis = this.getDifferenceVisibility(state);
    if (this.overlayCorsNotice) {
      if (diffVis.showCorsNotice) {
        this.overlayCorsNotice.hidden = false;
        // Terminal failure text belongs on the stage too (no-controls removes the options bar)
        this.corsNoticeText.textContent =
          state.diffReadbackState === 'failed'
            ? `Difference view could not read this pair's pixels in this browser.${
                isFeatureOn(state, 'controls') ? ' Try Measure again, or switch to another view.' : ''
              }`
            : 'Difference view is unavailable for cross-origin images without CORS access or a text description (diffDescription).';
        // Offer the way out only when the user may switch modes and `modes` allows Side-by-Side
        const canSwitch =
          state.allowedModes.includes('side-by-side') &&
          isFeatureOn(state, 'mode-switcher') &&
          isFeatureOn(state, 'toolbar');
        if (!canSwitch) this.hideSafely(this.corsSwitchBtn);
        else this.corsSwitchBtn.hidden = false;
      } else {
        this.hideSafely(this.overlayCorsNotice);
      }
    }
    if (diffVis.showCorsNotice) {
      this.overlayCamera.hidden = true;
      this.overlayCamera.style.visibility = '';
    } else if (diffVis.hideCameraVisual) {
      // Pending readback check: keep visual map invisible while allowing <img> elements to load & decode immediately
      this.overlayCamera.hidden = false;
      this.overlayCamera.style.visibility = 'hidden';
    } else {
      this.overlayCamera.hidden = false;
      this.overlayCamera.style.visibility = '';
    }

    this.overlayRefFrame.classList.toggle('is-diff-root', isDiff);
    this.overlayRefFrame.classList.toggle('is-fade-root', isFade);
    this.overlayRefFrame.classList.toggle('is-onion-all-root', useOnionAdditive);
    this.overlayRefFrame.classList.toggle(
      'show-ghost-outline',
      state.mode === 'toggle' && state.fit === 'warp',
    );
    this.overlayRefFrame.classList.toggle(
      'show-ref-bounds',
      state.mode === 'toggle' && state.fit !== 'warp' && hasDimensionMismatch(state.images),
    );

    if (isDiff) {
      this.overlayRefFrame.style.setProperty('--_diff-gain', String(state.diffGain));
      this.overlayRefFrame.style.setProperty('--_diff-invert', state.diffInvert ? '1' : '0');
    } else {
      this.overlayRefFrame.style.removeProperty('--_diff-gain');
      this.overlayRefFrame.style.removeProperty('--_diff-invert');
    }

    let anyClip = false;

    const opacities = new Map<number, number>();
    const zOrders = new Map<number, number>();
    const classes = new Map<
      number,
      {
        diffCompare?: boolean;
        tintBase?: boolean;
        tintCompare?: boolean;
        tintLayerOrder?: number;
        fadeLayer?: boolean;
        onionAdditive?: boolean;
      }
    >();

    const failedCheckedOnionIndices: number[] = [];

    const isWipe = state.mode === 'wipe';
    if (state.mode === 'toggle') {
      const shown = state.blinkDisplayIndex ?? state.activeIndex;
      opacities.set(shown, 1);
      zOrders.set(shown, 2);
    } else if (isWipe) {
      opacities.set(state.activeIndex, 1);
      zOrders.set(state.activeIndex, 1);
      if (state.compareIndex !== state.activeIndex) {
        opacities.set(state.compareIndex, 1);
        zOrders.set(state.compareIndex, 2);
      }
    } else if (state.mode === 'fade') {
      if (state.fadeScope === 'sequence' && count > 2) {
        const seq = computeFadeSequence(state.fade, count);
        opacities.set(seq.lowerIndex, seq.lowerOpacity);
        zOrders.set(seq.lowerIndex, 1);
        classes.set(seq.lowerIndex, { fadeLayer: true });
        if (seq.upperIndex !== seq.lowerIndex) {
          opacities.set(seq.upperIndex, seq.upperOpacity);
          zOrders.set(seq.upperIndex, 2);
          classes.set(seq.upperIndex, { fadeLayer: true });
        }
      } else {
        const pair = computeFadePairOpacities(state.fade);
        opacities.set(state.activeIndex, pair.baseOpacity);
        zOrders.set(state.activeIndex, 1);
        classes.set(state.activeIndex, { fadeLayer: true });
        opacities.set(state.compareIndex, pair.compareOpacity);
        zOrders.set(state.compareIndex, 2);
        classes.set(state.compareIndex, { fadeLayer: true });
      }
    } else if (state.mode === 'onion-skin') {
      if (state.onionScope === 'all' && count > 2) {
        const validOverlays: number[] = [];
        for (let i = 0; i < count; i++) {
          if (i !== state.activeIndex && state.onionLayerVisibility[i] !== false) {
            if (state.images[i]?.status === 'error') {
              if (state.onionOpacity > 0) {
                failedCheckedOnionIndices.push(i);
              }
            } else {
              validOverlays.push(i);
            }
          }
        }
        if (useOnionAdditive) {
          // Order-independent equal-weight additive composition (works identically for opaque & transparent layers)
          const weights = computeOnionAllLayerAdditiveWeights(validOverlays, state.onionOpacity);
          opacities.set(state.activeIndex, weights.baseOpacity);
          zOrders.set(state.activeIndex, 1);
          classes.set(state.activeIndex, {
            tintBase: state.onionTint,
            onionAdditive: true,
          });
          validOverlays.forEach((imgIdx, orderIdx) => {
            const overlaySlot = imgIdx < state.activeIndex ? imgIdx : imgIdx - 1;
            opacities.set(imgIdx, weights.overlayOpacities[imgIdx] ?? 0);
            zOrders.set(imgIdx, orderIdx + 2);
            classes.set(imgIdx, {
              tintLayerOrder: state.onionTint ? overlaySlot % 5 : undefined,
              onionAdditive: true,
            });
          });
        } else {
          opacities.set(state.activeIndex, 1);
          zOrders.set(state.activeIndex, 1);
          if (state.onionTint) {
            classes.set(state.activeIndex, { tintBase: true });
          }
          const normalized = computeOnionAllLayerOpacities(validOverlays, state.onionOpacity);
          validOverlays.forEach((imgIdx, orderIdx) => {
            const overlaySlot = imgIdx < state.activeIndex ? imgIdx : imgIdx - 1;
            opacities.set(imgIdx, normalized[imgIdx] ?? 0);
            zOrders.set(imgIdx, orderIdx + 2);
            if (state.onionTint) {
              classes.set(imgIdx, { tintLayerOrder: overlaySlot % 5 });
            }
          });
        }
      } else {
        opacities.set(state.activeIndex, 1);
        zOrders.set(state.activeIndex, 1);
        if (state.onionTint) {
          classes.set(state.activeIndex, { tintBase: true });
        }
        opacities.set(state.compareIndex, state.onionOpacity / 100);
        zOrders.set(state.compareIndex, 2);
        if (state.onionTint) {
          classes.set(state.compareIndex, { tintCompare: true });
        }
      }
    } else if (state.mode === 'difference') {
      opacities.set(state.activeIndex, 1);
      zOrders.set(state.activeIndex, 1);
      opacities.set(state.compareIndex, 1);
      zOrders.set(state.compareIndex, 2);
      classes.set(state.compareIndex, { diffCompare: true });
    }

    const failedVisibleIndices: number[] = [...failedCheckedOnionIndices];
    let validVisibleCount = 0;
    let anyLoadingVisible = false;
    // Wipe: complementary clips in viewport space, so transparent Compare pixels never reveal Base.
    // The divider is converted into reference-frame coordinates on every render (camera changes
    // move the images under a divider that stays put).
    const wipeWorldX = isWipe ? (this.wipeDividerX(state, state.wipe) - origin.x) / scale : 0;
    const FAR = 1_000_000;

    for (let i = 0; i < count; i++) {
      const image = state.images[i]!;
      const rec = this.overlayLayers[i]!;
      this.syncImageSource(rec, image);
      this.syncAnimatedPresentation(rec, image, state);
      // While Blink runs, a participant shows only the still Blink drew at Start
      const blinkStill = state.mode === 'toggle' && state.blinkParticipants ? this.blinkStills.get(i) : undefined;
      for (const [j, canvas] of this.blinkStills) if (j === i) canvas.hidden = !blinkStill;
      if (blinkStill) {
        rec.img.hidden = true;
        if (rec.stillCanvas) rec.stillCanvas.hidden = true;
      }

      const opacity = opacities.get(i);
      const isParticipating = opacity !== undefined;
      const isContributing = isParticipating && opacity > 0;

      if (isContributing) {
        if (image.status === 'error') {
          if (!failedVisibleIndices.includes(i)) {
            failedVisibleIndices.push(i);
          }
        } else {
          if (image.status === 'loading') anyLoadingVisible = true;
          validVisibleCount++;
        }
      }

      const cls = classes.get(i);
      const hideNode = !isParticipating || image.status === 'error';

      // Configure Difference matte surface vs passthrough wrapper
      if (isWipe && isParticipating && image.status !== 'error') {
        rec.surface.hidden = false;
        rec.surface.style.display = 'block';
        rec.surface.classList.remove('diff-surface', 'is-diff-compare');
        rec.surface.classList.add('wipe-surface');
        rec.surface.style.zIndex = String(zOrders.get(i) ?? 1);
        const x = `${wipeWorldX}px`;
        rec.surface.style.clipPath =
          i === state.activeIndex
            ? `polygon(${-FAR}px ${-FAR}px, ${x} ${-FAR}px, ${x} ${FAR}px, ${-FAR}px ${FAR}px)`
            : `polygon(${x} ${-FAR}px, ${FAR}px ${-FAR}px, ${FAR}px ${FAR}px, ${x} ${FAR}px)`;
      } else if (isDiff && isParticipating && image.status !== 'error') {
        rec.surface.classList.remove('wipe-surface');
        rec.surface.style.clipPath = '';
        rec.surface.hidden = false;
        rec.surface.style.display = 'block';
        rec.surface.classList.add('diff-surface');
        rec.surface.classList.toggle('is-diff-compare', Boolean(cls?.diffCompare));
        rec.surface.style.zIndex = String(zOrders.get(i) ?? 1);
      } else {
        rec.surface.hidden = hideNode;
        rec.surface.style.display = hideNode ? '' : 'contents';
        rec.surface.classList.remove('diff-surface', 'is-diff-compare', 'wipe-surface');
        rec.surface.style.zIndex = '';
        rec.surface.style.clipPath = '';
      }

      rec.layer.hidden = hideNode;
      if (!isParticipating) {
        rec.layer.removeAttribute('aria-hidden');
        continue;
      }

      if (opacity <= 0) {
        rec.layer.setAttribute('aria-hidden', 'true');
      } else {
        rec.layer.removeAttribute('aria-hidden');
      }

      rec.layer.style.opacity = String(opacity);
      rec.layer.style.zIndex = isDiff ? '1' : String(zOrders.get(i) ?? 1);

      rec.layer.classList.remove(
        'is-diff-compare',
        'is-tint-layer-0',
        'is-tint-layer-1',
        'is-tint-layer-2',
        'is-tint-layer-3',
        'is-tint-layer-4',
      );
      rec.layer.classList.toggle('is-fade-layer', Boolean(cls?.fadeLayer));
      rec.layer.classList.toggle('is-onion-additive', Boolean(cls?.onionAdditive));
      rec.layer.classList.toggle('is-tint-base', Boolean(cls?.tintBase));
      rec.layer.classList.toggle('is-tint-compare', Boolean(cls?.tintCompare));
      if (cls?.tintLayerOrder !== undefined) {
        rec.layer.classList.add(`is-tint-layer-${cls.tintLayerOrder}`);
      }

      const imgW = image.naturalWidth || ref.width;
      const imgH = image.naturalHeight || ref.height;
      const placement = computeImagePlacement(
        imgW,
        imgH,
        ref,
        state.fit,
        state.anchor,
        getImageOffset(state, i),
        getImageWarp(state, i),
      );
      if (placement.clipToRef) anyClip = true;
      this.applyLayerPlacement(rec.layer, placement);
    }

    this.overlayRefFrame.classList.toggle('is-clipped', anyClip || isDiff);

    // Render non-blocking per-image error banner for contributing failures only
    this.contributingFailedIndices = failedVisibleIndices;
    this.stageLoading.hidden = !anyLoadingVisible || diffVis.showCorsNotice;
    this.renderOverlayErrors(state, failedVisibleIndices, validVisibleCount);
    this.renderStageBadge(state);
    this.renderWipeUi(state, failedVisibleIndices.length > 0 && validVisibleCount === 0, origin.y);
    this.renderDiffStageLegend(state, diffVis.hideCameraVisual);
  }

  private renderDiffStageLegend(state: CompareState, mapHidden: boolean): void {
    const show = state.mode === 'difference' && !isFeatureOn(state, 'controls') && !mapHidden;
    this.diffStageLegend.hidden = !show;
    if (!show) return;
    // An authored description keeps the map on screen after a failure: the stage still says so
    const failed = state.diffReadbackState === 'failed' || state.diffReadbackState === 'blocked';
    // The map stays visible here (an authored description): say it was not measured, and keep the legend
    this.diffStageLegend.textContent = failed
      ? `The difference could not be measured in this browser. ${diffLegendText(state.diffInvert)}`
      : diffLegendText(state.diffInvert);
  }

  private hideWipeUi(): void {
    this.wipeFocusDisplacedTo = null;
    if (this.wipeUi.hidden) return;
    this.hideSafely(this.wipeUi);
  }

  private renderWipeUi(state: CompareState, allFailed = false, imageTopY = 0): void {
    if (state.mode !== 'wipe') {
      this.hideWipeUi();
      return;
    }
    this.wipeUi.hidden = false;
    const vp = this.getViewportDimensions(state);
    const x = this.wipeDividerX(state, state.wipe);
    this.wipeDivider.style.left = `${x}px`;
    // The grip's hit area and focus ring stay inside the viewport at 1 and 99
    const half = 22 + 6;
    const gripX = vp.width > half * 2 ? Math.min(Math.max(x, half), vp.width - half) : vp.width / 2;
    this.wipeHandle.style.left = `${gripX}px`;
    this.wipeRange.style.left = `${gripX}px`;

    const requested = this.wipeHeld ?? state.wipe;
    if (this.wipeRange.value !== String(requested)) this.wipeRange.value = String(requested);
    const base = state.images[state.activeIndex];
    const compare = state.images[state.compareIndex];
    // Names which image is on which side (the visible side labels are presentation only)
    this.wipeRange.setAttribute(
      'aria-valuetext',
      `Base ${requested}%, Compare ${100 - requested}%`,
    );
    this.wipeRange.setAttribute(
      'aria-description',
      `Base on the left: ${base?.label ?? 'none'}. Compare on the right: ${compare?.label ?? 'none'}.`,
    );

    // A failed (or still loading, e.g. retrying) side leaves nothing to compare: the divider is
    // inert (disabled, so the value cannot change either), and its description says why
    const failed = base?.status === 'error' || compare?.status === 'error';
    const unready = failed || base?.status !== 'loaded' || compare?.status !== 'loaded';
    const focusRetry = (): void => {
      const retry = this.getStageRetryButton();
      if (retry) retry.focus();
      else this.callbacks.onPreserveFocus(this.wipeRange);
    };
    // Focus parked while a side loaded: send it to Retry if the load failed, back to the divider
    // if it succeeded (only if the user has not moved it since)
    const displaced = this.wipeFocusDisplacedTo;
    if (displaced && (failed || !unready)) {
      this.wipeFocusDisplacedTo = null;
      if (this.callbacks.getActiveElement() === displaced) {
        if (failed) focusRetry();
        else {
          this.wipeRange.disabled = false;
          this.wipeRange.focus();
        }
      }
    }
    if (failed && !this.wipeRange.disabled && this.callbacks.getActiveElement() === this.wipeRange) {
      focusRetry();
    }
    if (unready && !failed && !this.wipeRange.disabled && this.callbacks.getActiveElement() === this.wipeRange) {
      this.callbacks.onPreserveFocus(this.wipeRange);
      this.wipeFocusDisplacedTo = this.callbacks.getActiveElement();
    }
    this.wipeRange.disabled = unready;
    this.wipeUi.classList.toggle('is-wipe-disabled', unready);
    if (failed) {
      const names = [base, compare].filter((img) => img?.status === 'error').map((img) => img!.label);
      this.wipeRange.setAttribute('aria-description', `Unavailable: failed to load ${names.join(' and ')}.`);
    } else if (unready) {
      this.wipeRange.setAttribute('aria-description', 'Unavailable while the images load.');
    }

    const showLabels = state.showLabels && isFeatureOn(state, 'labels') && !allFailed;
    const leftWidth = x;
    const rightWidth = vp.width - x;
    const labelTop = Math.max(8, Math.min(Math.max(8, vp.height - 40), Math.round(imageTopY) + 8));
    // Hidden when its side is too narrow for a clean single-letter badge without ellipsis
    this.wipeLabelBase.hidden = !showLabels || !base || leftWidth < 48;
    this.wipeLabelCompare.hidden = !showLabels || !compare || rightWidth < 48;
    this.wipeLabelBase.textContent = base
      ? leftWidth < 72
        ? 'A'
        : leftWidth < 110
          ? base.label
          : `Base: ${base.label}`
      : '';
    this.wipeLabelCompare.textContent = compare
      ? rightWidth < 72
        ? 'B'
        : rightWidth < 110
          ? compare.label
          : `Compare: ${compare.label}`
      : '';
    this.wipeLabelBase.style.top = `${labelTop}px`;
    this.wipeLabelCompare.style.top = `${labelTop}px`;
    this.wipeLabelBase.style.setProperty('--_side-width', `${leftWidth}px`);
    this.wipeLabelCompare.style.setProperty('--_side-width', `${rightWidth}px`);
  }

  private renderOverlayErrors(
    state: CompareState,
    failedIndices: readonly number[],
    validVisibleCount: number,
  ): void {
    const container = this.overlayErrorContainer;
    if (!container) return;

    if (failedIndices.length === 0) {
      this.lastOverlayErrorSig = '';
      this.hideSafely(container);
      return;
    }

    const allFailed = validVisibleCount === 0;
    const sig = `${allFailed ? 'card' : 'banner'}:${failedIndices
      .map((i) => `${i}:${state.images[i]?.label ?? ''}`)
      .join('|')}`;
    container.hidden = false;
    container.className = allFailed ? 'error-card' : 'error-banner';

    if (sig === this.lastOverlayErrorSig) return;
    this.lastOverlayErrorSig = sig;

    const active = this.callbacks.getActiveElement();
    if (active && container.contains(active)) {
      this.stageViewport.focus();
    }
    container.replaceChildren();

    for (const idx of failedIndices) {
      const img = state.images[idx];
      if (!img) continue;
      const row = document.createElement('div');
      row.className = 'error-banner-row';
      const txt = document.createElement('span');
      txt.textContent = `Failed to load ${img.label}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-compact';
      addPart(btn, 'button', 'retry-button');
      btn.textContent = 'Retry';
      btn.setAttribute('aria-label', `Retry ${img.label}`);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.callbacks.getActiveElement() === btn) {
          this.stageViewport.focus();
        }
        this.callbacks.onRetryImage(idx);
      });
      row.append(txt, btn);
      container.append(row);
    }
  }

  private renderStageBadge(state: CompareState): void {
    if (!state.showLabels || !isFeatureOn(state, 'labels')) {
      this.stageBadge.hidden = true;
      return;
    }

    const base = state.images[state.activeIndex];
    const compare = state.images[state.compareIndex];
    if (!base) {
      this.stageBadge.hidden = true;
      return;
    }

    if (state.mode === 'wipe') {
      // Wipe pins each label to its side instead
      this.stageBadge.hidden = true;
      return;
    }
    this.stageBadge.hidden = false;
    if (state.mode === 'toggle' && state.blinkParticipants) {
      // Never name an image the stage is not showing
      const parts = state.blinkParticipants;
      this.stageBadge.textContent =
        parts.length === 2
          ? `Blinking ${state.images[parts[0]!]?.label ?? ''} ↔ ${state.images[parts[1]!]?.label ?? ''}`
          : 'Blinking all images';
    } else if (state.mode === 'toggle') {
      const dims = base.status === 'loaded' ? ` · ${base.naturalWidth}×${base.naturalHeight}` : '';
      const paused = base.animated === true && isAnimationFrozen(base, state) ? ' · Paused' : '';
      const roleTag =
        state.toggleScope === 'pair' && state.images.length > 2
          ? state.activeIndex === state.referenceIndex
            ? 'Base (A) · '
            : 'Compare (B) · '
          : '';
      this.stageBadge.textContent = `${roleTag}${state.activeIndex + 1}/${state.images.length} · ${base.label}${dims}${paused}`;
    } else if (state.mode === 'fade') {
      if (state.fadeScope === 'sequence' && state.images.length > 2) {
        const seq = computeFadeSequence(state.fade, state.images.length);
        const low = state.images[seq.lowerIndex]!;
        const high = state.images[seq.upperIndex]!;
        if (seq.upperOpacity === 0) {
          this.stageBadge.textContent = `${seq.lowerIndex + 1}/${state.images.length} · ${low.label} (${Math.round(state.fade)}%)`;
        } else if (seq.lowerOpacity === 0) {
          this.stageBadge.textContent = `${seq.upperIndex + 1}/${state.images.length} · ${high.label} (${Math.round(state.fade)}%)`;
        } else {
          this.stageBadge.textContent = `${low.label} → ${high.label} (${Math.round(state.fade)}%)`;
        }
      } else {
        this.stageBadge.textContent = `${base.label} ↔ ${compare?.label ?? ''} (${Math.round(state.fade)}%)`;
      }
    } else if (state.mode === 'onion-skin') {
      if (state.onionScope === 'all' && state.images.length > 2) {
        this.stageBadge.textContent = `Base: ${base.label} + Layers (${Math.round(state.onionOpacity)}%)`;
      } else {
        this.stageBadge.textContent = `${base.label} + ${compare?.label ?? ''} (${Math.round(state.onionOpacity)}%)`;
      }
    } else if (state.mode === 'difference') {
      this.stageBadge.textContent = `Diff: ${base.label} vs ${compare?.label ?? ''} (${state.diffGain}×${state.diffInvert ? ' inverted' : ''})`;
    }
  }

  private renderWarpOverlay(state: CompareState, ref: Dimensions): void {
    const diffVis = this.getDifferenceVisibility(state);
    // Warp handles edit the transform, so they go with the Transform & Align panel (`no-inspector`)
    // Hidden in Wipe (the whole stage is its tap track) and while Blink runs (no editing an image
    // that is not the one shown)
    const showWarp =
      state.fit === 'warp' &&
      canCompare(state) &&
      !diffVis.hideCameraVisual &&
      isFeatureOn(state, 'inspector') &&
      state.mode !== 'wipe' &&
      state.blinkParticipants === null;
    if (!showWarp) {
      this.hideSafely(this.warpOverlay);
      return;
    }
    this.warpOverlay.hidden = false;

    const targetIdx = state.warpTargetIndex;
    const quad: Quad = getImageWarp(state, targetIdx) ?? createDefaultQuad(ref.width, ref.height);
    const offset = getImageOffset(state, targetIdx);

    const shellRect = this.stageShell.getBoundingClientRect();
    const shellClientW = this.stageShell.clientWidth;
    const shellClientH = this.stageShell.clientHeight;
    const cssScaleX = shellRect.width > 0 && shellClientW > 0 ? shellClientW / shellRect.width : 1;
    const cssScaleY = shellRect.height > 0 && shellClientH > 0 ? shellClientH / shellRect.height : 1;

    let vpEl: HTMLElement = this.stageViewport;
    let paneIdx: number | undefined;
    if (state.mode === 'side-by-side') {
      paneIdx = targetIdx;
      const paneVp = this.sbsPanes[targetIdx]?.viewport;
      if (paneVp) vpEl = paneVp;
    }

    const vpRect = vpEl.getBoundingClientRect();
    const vpDims = this.getViewportDimensions(state, paneIdx);
    const scale = state.isFit ? this.getFitScale(state, ref) : state.zoom;

    // Position warpOverlay in local unscaled CSS coordinates matching the active viewport (including below sticky unlock bar)
    if (shellRect.width > 0 && vpRect.width > 0) {
      this.warpOverlay.style.left = `${(vpRect.left - shellRect.left) * cssScaleX}px`;
      this.warpOverlay.style.top = `${(vpRect.top - shellRect.top) * cssScaleY}px`;
      this.warpOverlay.style.width = `${vpDims.width}px`;
      this.warpOverlay.style.height = `${vpDims.height}px`;
      this.warpOverlay.style.right = 'auto';
      this.warpOverlay.style.bottom = 'auto';
    } else {
      this.warpOverlay.style.left = '';
      this.warpOverlay.style.top = '';
      this.warpOverlay.style.width = '';
      this.warpOverlay.style.height = '';
      this.warpOverlay.style.right = '';
      this.warpOverlay.style.bottom = '';
    }

    const screenPts: Point2D[] = quad.map((pt) =>
      worldToScreen(
        { x: pt.x + offset.x, y: pt.y + offset.y },
        vpDims,
        ref,
        state.panX,
        state.panY,
        scale,
      ),
    );

    const pointsAttr = screenPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    this.warpPolyOuter.setAttribute('points', pointsAttr);
    this.warpPolyInner.setAttribute('points', pointsAttr);

    CORNER_KEYS.forEach((key, idx) => {
      const btn = this.warpHandles[key];
      const sp = screenPts[idx]!;
      const wp = quad[idx]!;
      btn.style.left = `${sp.x}px`;
      btn.style.top = `${sp.y}px`;
      // With `no-pan` nothing can bring an off-screen handle into view: keep it out of the Tab order
      const clipped = sp.x < 0 || sp.x > vpDims.width || sp.y < 0 || sp.y > vpDims.height;
      btn.tabIndex = !isFeatureOn(state, 'pan') && clipped ? -1 : 0;
      btn.setAttribute('aria-pressed', String(state.selectedWarpCorner === key));
      btn.setAttribute(
        'aria-label',
        `${key.toUpperCase()} — ${CORNER_NAMES[key]} warp handle, X ${Math.round(wp.x)}, Y ${Math.round(wp.y)}. Use arrow keys to move, Shift plus arrow for 10 pixels, Backspace to reset.`,
      );
    });
  }

  private applyLayerPlacement(
    layer: HTMLDivElement,
    placement: ReturnType<typeof computeImagePlacement>,
  ): void {
    layer.style.width = `${placement.width}px`;
    layer.style.height = `${placement.height}px`;
    if (placement.matrix3d) {
      layer.style.transform =
        placement.x !== 0 || placement.y !== 0
          ? `translate3d(${placement.x}px, ${placement.y}px, 0) ${placement.matrix3d}`
          : placement.matrix3d;
    } else if (placement.scaleX !== 1 || placement.scaleY !== 1) {
      layer.style.transform = `translate3d(${placement.x}px, ${placement.y}px, 0) scale(${placement.scaleX}, ${placement.scaleY})`;
    } else {
      layer.style.transform = `translate3d(${placement.x}px, ${placement.y}px, 0)`;
    }
  }

  private syncImageSource(
    record: {
      img: HTMLImageElement;
      currentSrcKey: string;
      currentIdentityKey: string;
      loadGeneration: number;
    },
    resolved: ResolvedImage,
  ): void {
    const { img } = record;
    const key = resolved.requestKey;
    img.alt = resolved.alt;

    const hasSourceAttr = img.getAttribute('src') !== null || img.getAttribute('srcset') !== null;

    if (key === record.currentSrcKey) {
      if (resolved.status === 'loading' && img.complete && hasSourceAttr) {
        const expectedKey = key;
        const expectedGen = record.loadGeneration;
        const idx = resolved.index;
        queueMicrotask(() => {
          if (record.loadGeneration !== expectedGen || record.currentSrcKey !== expectedKey) return;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            this.callbacks.onImageLoad(
              idx,
              expectedKey,
              img.naturalWidth,
              img.naturalHeight,
              img.currentSrc || img.src,
              img,
            );
          } else if (resolved.src || resolved.srcset) {
            this.callbacks.onImageError(idx, expectedKey, img.currentSrc || img.src);
          }
        });
      }
      return;
    }

    const isRetry =
      record.currentIdentityKey !== '' &&
      record.currentIdentityKey === resolved.sourceIdentityKey;

    record.loadGeneration++;
    const gen = record.loadGeneration;
    record.currentSrcKey = key;
    record.currentIdentityKey = resolved.sourceIdentityKey;

    this.applyImageAttributes(record, resolved, isRetry, gen, key);

    if (!isRetry && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const expectedKey = key;
      const idx = resolved.index;
      queueMicrotask(() => {
        if (record.loadGeneration !== gen || record.currentSrcKey !== expectedKey) return;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.callbacks.onImageLoad(
            idx,
            expectedKey,
            img.naturalWidth,
            img.naturalHeight,
            img.currentSrc || img.src,
            img,
          );
        }
      });
    }
  }

  private applyImageAttributes(
    record: {
      img: HTMLImageElement;
      currentSrcKey: string;
      loadGeneration: number;
    },
    resolved: ResolvedImage,
    forceReload: boolean,
    expectedGen: number,
    expectedKey: string,
  ): void {
    const { img } = record;
    img.alt = resolved.alt;

    if (forceReload) {
      // Clear attributes cleanly before re-assigning so srcset, fragments (#id), and signed URLs reload intact
      img.removeAttribute('srcset');
      img.removeAttribute('src');
    }

    if (resolved.crossorigin !== undefined) {
      img.setAttribute('crossorigin', resolved.crossorigin);
    } else {
      img.removeAttribute('crossorigin');
    }
    if (resolved.referrerpolicy !== undefined) {
      img.setAttribute('referrerpolicy', resolved.referrerpolicy);
    } else {
      img.removeAttribute('referrerpolicy');
    }
    if (resolved.sizes !== undefined) {
      img.setAttribute('sizes', resolved.sizes);
    } else {
      img.removeAttribute('sizes');
    }

    const assignSources = () => {
      // Guard against newer image replacements arriving before the retry microtask executes
      if (record.loadGeneration !== expectedGen || record.currentSrcKey !== expectedKey) {
        return;
      }
      if (resolved.srcset !== undefined && resolved.srcset !== '') {
        img.setAttribute('srcset', resolved.srcset);
      } else {
        img.removeAttribute('srcset');
      }
      if (resolved.src !== '') {
        img.src = resolved.src;
      } else {
        img.removeAttribute('src');
      }
    };

    if (forceReload) {
      queueMicrotask(assignSources);
    } else {
      assignSources();
    }
  }
}
