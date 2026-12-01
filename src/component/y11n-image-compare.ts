import { computePixelDiffMetrics } from '../core/diff-metrics';
import { cloneQuad, createDefaultQuad, isValidConvexQuad } from '../core/homography';
import {
  clamp,
  clampPan,
  computeImagePlacement,
  computeReferenceDimensions,
  worldToScreen,
} from '../core/math';
import {
  canCompare,
  createInitialState,
  getImageOffset,
  getImageWarp,
  parseAnchor,
  parseFit,
  parseFitReference,
  parseMode,
  parseNumberClamped,
  parseTheme,
  parseZoom,
  reconcileSelection,
  resolveImages,
} from '../core/state';
import {
  MAX_IMAGES,
  MAX_ZOOM,
  MIN_ZOOM,
  type AnchorPoint,
  type CompareImageInput,
  type CompareMode,
  type CompareState,
  type CompareWarningDetail,
  type FitMode,
  type FitReference,
  type Point2D,
  type Quad,
  type ThemeMode,
  type WarpCornerKey,
} from '../types';
import { PointerController, ZOOM_FACTOR } from './pointer-controller';
import { StageRenderer } from './stage-renderer';
import { attachComponentStyles } from './styles';
import { getComponentTemplate } from './template';
import { ToolbarController } from './toolbar-controller';

const CORNER_INDEX: Record<WarpCornerKey, 0 | 1 | 2 | 3> = {
  tl: 0,
  tr: 1,
  br: 2,
  bl: 3,
};

const PAN_PAD_STEP_PX = 48;
const ANNOUNCE_DEBOUNCE_MS = 150;

export class Y11nImageCompare extends HTMLElement {
  public static readonly observedAttributes = [
    'mode',
    'fit',
    'fit-reference',
    'anchor',
    'zoom',
    'fade',
    'onion-opacity',
    'diff-gain',
    'active-index',
    'compare-index',
    'theme',
    'label',
  ] as const;

  readonly #shadow: ShadowRoot;
  readonly #internals: ElementInternals | null;
  readonly #state: CompareState;
  readonly #renderer: StageRenderer;
  readonly #toolbar: ToolbarController;
  readonly #pointer: PointerController;
  readonly #slot: HTMLSlotElement;
  readonly #liveAnnouncer: HTMLDivElement;

  #programmaticImages: CompareImageInput[] | null = null;
  #mutationObserver: MutationObserver | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #announceTimer: ReturnType<typeof setTimeout> | null = null;
  #announceSetTimer: ReturnType<typeof setTimeout> | null = null;
  #diffTimer: ReturnType<typeof setTimeout> | null = null;
  #requestedActiveIndex: number | undefined = undefined;
  #requestedCompareIndex: number | undefined = undefined;
  #reflectingAttribute = false;
  #isDragging = false;
  #connected = false;

  constructor() {
    super();

    this.#shadow = this.attachShadow({ mode: 'open' });
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : null;

    attachComponentStyles(this.#shadow);
    this.#shadow.append(getComponentTemplate().content.cloneNode(true));

    this.#state = createInitialState();
    this.#slot = this.#shadow.querySelector('slot')!;
    this.#liveAnnouncer = this.#shadow.querySelector('[data-ref="live-announcer"]')!;

    this.#renderer = new StageRenderer(this.#shadow, {
      onImageLoad: (index, width, height) => this.#handleImageLoad(index, width, height),
      onImageError: (index) => this.#handleImageError(index),
      onRetryImage: (index) => this.#retryImage(index),
      onSetBaseImage: (index) => this.#setBaseFromUser(index),
    });

    this.#toolbar = new ToolbarController(this.#shadow, {
      getState: () => this.#state,
      getEffectiveScale: () => this.#renderer.getEffectiveScale(this.#state),
      onModeChange: (mode) => this.#setModeFromUser(mode),
      onZoomStep: (dir) => this.#zoomStepFromUser(dir),
      onZoomToggleFitActual: () => this.#toggleFitActualFromUser(),
      onResetView: () => this.#resetViewFromUser(),
      onToggleLabels: () => this.#toggleLabels(),
      onToggleInspector: () => this.#toggleInspector(),
      onOpenHelp: () => this.#toolbar.openShortcutsDialog(),
      onCloseHelp: () => this.#toolbar.closeShortcutsDialog(),
      onToggleShortcutsEnabled: (enabled) => {
        this.#state.shortcutsEnabled = enabled;
        this.#render();
        this.#announce(enabled ? 'Stage keyboard shortcuts enabled' : 'Stage keyboard shortcuts disabled');
      },
      onSelectActiveIndex: (index) => this.#selectActiveFromUser(index),
      onSelectCompareIndex: (index) => this.#selectCompareFromUser(index),
      onSwapPair: () => this.#swapPairFromUser(),
      onPrevImage: () => this.#toggleStepFromUser(-1),
      onNextImage: () => this.#toggleStepFromUser(1),
      onToggleScopeChange: () => {
        this.#state.toggleScope = this.#state.toggleScope === 'all' ? 'pair' : 'all';
        this.#render();
        this.#announce(
          this.#state.toggleScope === 'pair'
            ? 'Toggle mode set to Pair A and B only'
            : 'Toggle mode set to cycle all images',
        );
      },
      onFadeChange: (val) => {
        this.#state.fade = clamp(val, 0, 100);
        this.#reflectAttribute('fade', String(Math.round(this.#state.fade)));
        this.#render();
      },
      onFadeScopeChange: () => {
        this.#state.fadeScope = this.#state.fadeScope === 'pair' ? 'sequence' : 'pair';
        this.#ensureVisibleWarpTarget();
        this.#render();
        this.#announce(
          this.#state.fadeScope === 'sequence'
            ? 'Fade mode set to all images sequence'
            : 'Fade mode set to Pair A and B',
        );
      },
      onOnionOpacityChange: (val) => {
        this.#state.onionOpacity = clamp(val, 0, 100);
        this.#reflectAttribute('onion-opacity', String(Math.round(this.#state.onionOpacity)));
        this.#render();
      },
      onOnionScopeChange: () => {
        this.#state.onionScope = this.#state.onionScope === 'pair' ? 'all' : 'pair';
        this.#ensureVisibleWarpTarget();
        this.#render();
        this.#announce(
          this.#state.onionScope === 'all'
            ? 'Onion skin set to all layers'
            : 'Onion skin set to Pair A and B',
        );
      },
      onOnionTintChange: () => {
        this.#state.onionTint = !this.#state.onionTint;
        this.#render();
        this.#announce(this.#state.onionTint ? 'Color tint enabled' : 'Color tint disabled');
      },
      onOnionLayerToggle: (idx, visible) => {
        this.#state.onionLayerVisibility[idx] = visible;
        this.#render();
      },
      onDiffGainChange: (val) => {
        this.#state.diffGain = clamp(val, 1, 10);
        this.#reflectAttribute('diff-gain', String(Math.round(this.#state.diffGain)));
        this.#render();
      },
      onDiffInvertChange: () => {
        this.#state.diffInvert = !this.#state.diffInvert;
        this.#render();
        this.#announce(this.#state.diffInvert ? 'Difference inverted' : 'Difference normal');
      },
      onCrosshairToggle: () => {
        this.#state.syncCrosshair = !this.#state.syncCrosshair;
        if (!this.#state.syncCrosshair) this.#state.crosshairWorld = null;
        this.#render();
        this.#announce(this.#state.syncCrosshair ? 'Synced crosshair enabled' : 'Synced crosshair disabled');
      },
      onCrispToggle: () => {
        this.#state.crispPixels = !this.#state.crispPixels;
        this.#render();
        this.#announce(this.#state.crispPixels ? 'Crisp pixel rendering enabled' : 'Smooth rendering enabled');
      },
      onWheelZoomToggle: () => {
        this.#state.wheelToZoom = !this.#state.wheelToZoom;
        this.#render();
        this.#announce(
          this.#state.wheelToZoom
            ? 'Plain scroll wheel zoom enabled'
            : 'Plain scroll wheel zoom disabled; use Control or Command plus scroll to zoom',
        );
      },
      onFitChange: (fit) => this.#setFitFromUser(fit),
      onFitReferenceChange: (ref) => {
        this.#state.fitReference = ref;
        this.#reflectAttribute('fit-reference', ref);
        this.#scheduleDiffMetrics();
        this.#render();
        this.#emitTransformChange();
        this.#announce(`Reference size set to ${ref}`);
      },
      onAnchorChange: (anchor) => {
        this.#state.anchor = anchor;
        this.#reflectAttribute('anchor', anchor);
        this.#scheduleDiffMetrics();
        this.#render();
        this.#emitTransformChange();
        this.#announce(`Alignment anchor set to ${anchor.replace('-', ' ')}`);
      },
      onPanNudge: (dir) => this.#panNudgeFromUser(dir),
      onOffsetTargetChange: (idx) => {
        this.#state.offsetTargetIndex = clamp(idx, 0, Math.max(0, this.#state.images.length - 1));
        this.#render();
      },
      onOffsetSet: (axis, value) => this.#updateOffsetFromUser(axis, value, false),
      onOffsetStep: (axis, delta) => this.#updateOffsetFromUser(axis, delta, true),
      onResetOffsets: () => {
        this.#state.offsets = {};
        this.#scheduleDiffMetrics();
        this.#render();
        this.#emitTransformChange();
        this.#announce('Alignment offsets reset');
      },
      onWarpTargetChange: (idx) => {
        this.#state.warpTargetIndex = clamp(idx, 0, Math.max(0, this.#state.images.length - 1));
        this.#state.warpError = null;
        this.#render();
      },
      onWarpCornerSelect: (corner) => {
        this.#state.selectedWarpCorner = corner;
        this.#render();
      },
      onWarpCoordSet: (axis, val) => this.#updateWarpCornerCoordFromUser(axis, val, false),
      onWarpCoordStep: (axis, delta) => this.#updateWarpCornerCoordFromUser(axis, delta, true),
      onResetSelectedWarp: () => {
        this.resetWarp(this.#state.warpTargetIndex);
        this.#emitTransformChange();
        this.#announce('Target image warp reset');
      },
      onResetAllWarps: () => {
        this.resetWarp();
        this.#emitTransformChange();
        this.#announce('All image warps reset');
      },
    });

    this.#pointer = new PointerController(this.#shadow, this.#renderer, {
      getState: () => this.#state,
      onPan: (panX, panY) => {
        this.#state.panX = panX;
        this.#state.panY = panY;
        this.#render();
        this.#emitViewChange();
      },
      onZoom: (zoom, panX, panY) => {
        this.#state.zoom = zoom;
        this.#state.isFit = false;
        this.#state.panX = panX;
        this.#state.panY = panY;
        this.#reflectAttribute('zoom', String(Number(zoom.toFixed(3))));
        this.#render();
        this.#emitViewChange();
      },
      onZoomStep: (dir) => this.#zoomStepFromUser(dir),
      onZoomFit: () => {
        this.zoomToFit();
        this.#emitViewChange();
        this.#announce('Zoom set to Fit');
      },
      onZoomActual: () => {
        this.zoomToActual();
        this.#emitViewChange();
        this.#announce('Zoom set to 100%');
      },
      onResetView: () => this.#resetViewFromUser(),
      onToggleStep: (dir) => this.#toggleStepFromUser(dir),
      onSelectIndex: (idx) => this.#selectActiveFromUser(idx),
      onCrosshairMove: (worldPt) => {
        this.#state.crosshairWorld = worldPt;
        this.#renderer.renderCrosshair(this.#state);
      },
      onWarpCornerSelect: (corner) => {
        if (this.#state.selectedWarpCorner !== corner) {
          this.#state.selectedWarpCorner = corner;
          this.#render();
        }
      },
      onWarpCornerMove: (corner, worldPt) => this.#setWarpCornerPoint(corner, worldPt, false),
      onWarpCornerNudge: (corner, dx, dy) => {
        const ref = computeReferenceDimensions(
          this.#state.images,
          this.#state.fitReference,
          this.#state.referenceIndex,
        );
        const current = cloneQuad(
          getImageWarp(this.#state, this.#state.warpTargetIndex) ??
            createDefaultQuad(ref.width, ref.height),
        );
        const idx = CORNER_INDEX[corner];
        this.#setWarpCornerPoint(
          corner,
          {
            x: current[idx].x + dx,
            y: current[idx].y + dy,
          },
          true,
        );
      },
      onWarpCornerReset: (corner) => {
        const ref = computeReferenceDimensions(
          this.#state.images,
          this.#state.fitReference,
          this.#state.referenceIndex,
        );
        const def = createDefaultQuad(ref.width, ref.height);
        this.#setWarpCornerPoint(corner, def[CORNER_INDEX[corner]], false);
        this.#announce(`${corner.toUpperCase()} corner reset`);
      },
      onWarpCornerFocus: (corner) => this.#ensureWarpCornerVisible(corner),
      onDraggingChange: (dragging) => {
        this.#isDragging = dragging;
        this.#syncCustomStates();
      },
      onOpenHelp: () => this.#toolbar.openShortcutsDialog(),
    });
  }

  // ---------- Lifecycle ----------

  public connectedCallback(): void {
    // Idempotent setup safe across re-insertions
    if (!this.#connected) {
      this.#connected = true;
      this.#upgradeProperties();
      this.#syncAttributesToState();
      this.#slot.addEventListener('slotchange', this.#handleSlotChange);
    }

    this.#setupObservers();
    if (this.#programmaticImages === null) {
      this.#syncFromSlot(false);
    } else {
      this.#render();
    }
  }

  public disconnectedCallback(): void {
    this.#mutationObserver?.disconnect();
    this.#mutationObserver = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#pointer.resetInteractionState();
    if (this.#announceTimer !== null) {
      clearTimeout(this.#announceTimer);
      this.#announceTimer = null;
    }
    if (this.#announceSetTimer !== null) {
      clearTimeout(this.#announceSetTimer);
      this.#announceSetTimer = null;
    }
    if (this.#diffTimer !== null) {
      clearTimeout(this.#diffTimer);
      this.#diffTimer = null;
    }
  }

  public attributeChangedCallback(
    name: string,
    oldVal: string | null,
    newVal: string | null,
  ): void {
    if (oldVal === newVal || this.#reflectingAttribute) return;
    this.#applyAttribute(name, newVal);
    this.#render();
  }

  // ---------- Public Properties ----------

  public get images(): CompareImageInput[] {
    return this.#state.images.map((img) => ({
      id: img.id,
      src: img.src,
      alt: img.alt,
      label: img.label,
      srcset: img.srcset,
      sizes: img.sizes,
      crossorigin: img.crossorigin,
      referrerpolicy: img.referrerpolicy,
    }));
  }

  public set images(value: CompareImageInput[] | null) {
    if (value === null) {
      this.#programmaticImages = null;
      this.#syncFromSlot(false);
      return;
    }
    this.#programmaticImages = Array.isArray(value) ? [...value] : [];
    this.#applyImages(this.#programmaticImages, false);
  }

  public get mode(): CompareMode {
    return this.#state.mode;
  }
  public set mode(value: CompareMode) {
    const parsed = parseMode(value);
    if (this.#state.mode === parsed) return;
    this.#state.mode = parsed;
    if (parsed !== 'toggle') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('mode', parsed);
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get fit(): FitMode {
    return this.#state.fit;
  }
  public set fit(value: FitMode) {
    const parsed = parseFit(value);
    if (this.#state.fit === parsed) return;
    this.#state.fit = parsed;
    if (parsed === 'warp') {
      this.#ensureVisibleWarpTarget();
    }
    this.#reflectAttribute('fit', parsed);
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get fitReference(): FitReference {
    return this.#state.fitReference;
  }
  public set fitReference(value: FitReference) {
    const parsed = parseFitReference(value);
    if (this.#state.fitReference === parsed) return;
    this.#state.fitReference = parsed;
    this.#reflectAttribute('fit-reference', parsed);
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get anchor(): AnchorPoint {
    return this.#state.anchor;
  }
  public set anchor(value: AnchorPoint) {
    const parsed = parseAnchor(value);
    if (this.#state.anchor === parsed) return;
    this.#state.anchor = parsed;
    this.#reflectAttribute('anchor', parsed);
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get zoom(): number {
    return this.#state.isFit ? 0 : this.#state.zoom;
  }
  public set zoom(value: number) {
    const parsed = parseZoom(value);
    this.#state.zoom = parsed.zoom;
    this.#state.isFit = parsed.isFit;
    this.#reflectAttribute('zoom', parsed.isFit ? '0' : String(parsed.zoom));
    this.#render();
  }

  public get fade(): number {
    return this.#state.fade;
  }
  public set fade(value: number) {
    const parsed = parseNumberClamped(value, 50, 0, 100);
    this.#state.fade = parsed;
    this.#reflectAttribute('fade', String(Math.round(parsed)));
    this.#render();
  }

  public get onionOpacity(): number {
    return this.#state.onionOpacity;
  }
  public set onionOpacity(value: number) {
    const parsed = parseNumberClamped(value, 50, 0, 100);
    this.#state.onionOpacity = parsed;
    this.#reflectAttribute('onion-opacity', String(Math.round(parsed)));
    this.#render();
  }

  public get diffGain(): number {
    return this.#state.diffGain;
  }
  public set diffGain(value: number) {
    const parsed = parseNumberClamped(value, 1, 1, 10);
    this.#state.diffGain = parsed;
    this.#reflectAttribute('diff-gain', String(Math.round(parsed)));
    this.#render();
  }

  public get activeIndex(): number {
    return this.#state.activeIndex;
  }
  public set activeIndex(value: number) {
    const num = Number(value);
    if (this.#state.images.length === 0) {
      this.#requestedActiveIndex = Number.isFinite(num) ? num : undefined;
      return;
    }
    reconcileSelection(this.#state, num, undefined);
    if (this.#state.mode !== 'toggle') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get compareIndex(): number {
    return this.#state.compareIndex;
  }
  public set compareIndex(value: number) {
    const num = Number(value);
    if (this.#state.images.length === 0) {
      this.#requestedCompareIndex = Number.isFinite(num) ? num : undefined;
      return;
    }
    reconcileSelection(this.#state, undefined, num);
    if (this.#state.mode !== 'toggle') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public get theme(): ThemeMode {
    return this.#state.theme;
  }
  public set theme(value: ThemeMode) {
    const parsed = parseTheme(value);
    this.#state.theme = parsed;
    this.#reflectAttribute('theme', parsed);
    this.#render();
  }

  public get accessibleLabel(): string {
    return this.#state.accessibleLabel;
  }
  public set accessibleLabel(value: string) {
    const clean = value?.trim() || 'Image comparison';
    this.#state.accessibleLabel = clean;
    this.#reflectAttribute('label', clean);
    this.#render();
  }

  // ---------- Public Imperative Methods ----------

  public setImages(images: CompareImageInput[]): void {
    this.images = images;
  }

  public resetView(): void {
    this.#state.zoom = 0;
    this.#state.isFit = true;
    this.#state.panX = 0;
    this.#state.panY = 0;
    this.#reflectAttribute('zoom', '0');
    this.#render();
  }

  public resetAlignment(): void {
    this.#state.offsets = {};
    this.#state.anchor = 'center';
    this.#reflectAttribute('anchor', 'center');
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public resetWarp(index?: number): void {
    this.#state.warpError = null;
    if (index !== undefined) {
      delete this.#state.warps[index];
    } else {
      this.#state.warps = {};
    }
    this.#scheduleDiffMetrics();
    this.#render();
  }

  public zoomIn(): void {
    const current = this.#renderer.getEffectiveScale(this.#state);
    this.#state.zoom = clamp(current * ZOOM_FACTOR, MIN_ZOOM, MAX_ZOOM);
    this.#state.isFit = false;
    this.#reflectAttribute('zoom', String(Number(this.#state.zoom.toFixed(3))));
    this.#render();
  }

  public zoomOut(): void {
    const current = this.#renderer.getEffectiveScale(this.#state);
    this.#state.zoom = clamp(current / ZOOM_FACTOR, MIN_ZOOM, MAX_ZOOM);
    this.#state.isFit = false;
    this.#reflectAttribute('zoom', String(Number(this.#state.zoom.toFixed(3))));
    this.#render();
  }

  public zoomToFit(): void {
    this.#state.zoom = 0;
    this.#state.isFit = true;
    this.#reflectAttribute('zoom', '0');
    this.#render();
  }

  public zoomToActual(): void {
    this.#state.zoom = 1;
    this.#state.isFit = false;
    this.#reflectAttribute('zoom', '1');
    this.#render();
  }

  public nextImage(): void {
    this.#stepActiveIndex(1);
    this.#render();
  }

  public prevImage(): void {
    this.#stepActiveIndex(-1);
    this.#render();
  }

  public swapPair(): void {
    if (this.#state.images.length < 2) return;
    const prevActive = this.#state.activeIndex;
    this.#state.activeIndex = this.#state.compareIndex;
    this.#state.compareIndex = prevActive;
    if (this.#state.mode !== 'toggle') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
  }

  // ---------- Internal Helpers ----------

  #upgradeProperties(): void {
    const props = [
      'images',
      'mode',
      'fit',
      'fitReference',
      'anchor',
      'zoom',
      'fade',
      'onionOpacity',
      'diffGain',
      'activeIndex',
      'compareIndex',
      'theme',
      'accessibleLabel',
    ] as const;

    for (const prop of props) {
      if (Object.prototype.hasOwnProperty.call(this, prop)) {
        const value = (this as unknown as Record<string, unknown>)[prop];
        delete (this as unknown as Record<string, unknown>)[prop];
        (this as unknown as Record<string, unknown>)[prop] = value;
      }
    }
  }

  #syncAttributesToState(): void {
    for (const attr of Y11nImageCompare.observedAttributes) {
      if (this.hasAttribute(attr)) {
        this.#applyAttribute(attr, this.getAttribute(attr));
      }
    }
  }

  #applyAttribute(name: string, value: string | null): void {
    switch (name) {
      case 'mode':
        this.#state.mode = parseMode(value);
        if (this.#state.mode !== 'toggle') {
          this.#state.referenceIndex = this.#state.activeIndex;
        }
        this.#ensureVisibleWarpTarget();
        this.#scheduleDiffMetrics();
        break;
      case 'fit':
        this.#state.fit = parseFit(value);
        if (this.#state.fit === 'warp') {
          this.#ensureVisibleWarpTarget();
        }
        this.#scheduleDiffMetrics();
        break;
      case 'fit-reference':
        this.#state.fitReference = parseFitReference(value);
        this.#scheduleDiffMetrics();
        break;
      case 'anchor':
        this.#state.anchor = parseAnchor(value);
        this.#scheduleDiffMetrics();
        break;
      case 'zoom': {
        const parsed = parseZoom(value);
        this.#state.zoom = parsed.zoom;
        this.#state.isFit = parsed.isFit;
        break;
      }
      case 'fade':
        this.#state.fade = parseNumberClamped(value, 50, 0, 100);
        break;
      case 'onion-opacity':
        this.#state.onionOpacity = parseNumberClamped(value, 50, 0, 100);
        break;
      case 'diff-gain':
        this.#state.diffGain = parseNumberClamped(value, 1, 1, 10);
        break;
      case 'active-index': {
        const num = Number(value ?? 0);
        if (this.#state.images.length === 0) {
          this.#requestedActiveIndex = Number.isFinite(num) ? num : undefined;
        } else {
          reconcileSelection(this.#state, num, undefined);
          if (this.#state.mode !== 'toggle') {
            this.#state.referenceIndex = this.#state.activeIndex;
          }
          this.#ensureVisibleWarpTarget();
          this.#scheduleDiffMetrics();
        }
        break;
      }
      case 'compare-index': {
        const num = Number(value ?? 1);
        if (this.#state.images.length === 0) {
          this.#requestedCompareIndex = Number.isFinite(num) ? num : undefined;
        } else {
          reconcileSelection(this.#state, undefined, num);
          if (this.#state.mode !== 'toggle') {
            this.#state.referenceIndex = this.#state.activeIndex;
          }
          this.#ensureVisibleWarpTarget();
          this.#scheduleDiffMetrics();
        }
        break;
      }
      case 'theme':
        this.#state.theme = parseTheme(value);
        break;
      case 'label':
        this.#state.accessibleLabel = value?.trim() || 'Image comparison';
        break;
    }
  }

  #reflectAttribute(name: string, value: string): void {
    if (this.getAttribute(name) === value) return;
    this.#reflectingAttribute = true;
    try {
      this.setAttribute(name, value);
    } finally {
      this.#reflectingAttribute = false;
    }
  }

  #setupObservers(): void {
    if (typeof MutationObserver !== 'undefined' && !this.#mutationObserver) {
      this.#mutationObserver = new MutationObserver(() => {
        if (this.#programmaticImages === null) {
          this.#syncFromSlot(false);
        }
      });
      this.#mutationObserver.observe(this, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'src',
          'alt',
          'srcset',
          'sizes',
          'crossorigin',
          'referrerpolicy',
          'data-label',
        ],
      });
    }

    if (typeof ResizeObserver !== 'undefined' && !this.#resizeObserver) {
      this.#resizeObserver = new ResizeObserver(() => {
        this.#render();
      });
      this.#resizeObserver.observe(this.#renderer.getStageShell());
    }
  }

  readonly #handleSlotChange = (): void => {
    if (this.#programmaticImages === null) {
      this.#syncFromSlot(false);
    }
  };

  #syncFromSlot(fromUser: boolean): void {
    const assigned = this.#slot.assignedElements({ flatten: true });
    const inputs: CompareImageInput[] = [];

    for (const el of assigned) {
      if (el instanceof HTMLImageElement) {
        inputs.push(this.#extractImageInput(el));
      } else if (el.tagName.toLowerCase() === 'figure') {
        const img = el.querySelector('img');
        if (img) {
          const caption = el.querySelector('figcaption')?.textContent?.trim();
          inputs.push(this.#extractImageInput(img, caption));
        }
      }
    }

    this.#applyImages(inputs, fromUser);
  }

  #extractImageInput(img: HTMLImageElement, caption?: string): CompareImageInput {
    const src = img.getAttribute('src') ?? img.src ?? '';
    const alt = img.getAttribute('alt') ?? '';
    const dataLabel = img.getAttribute('data-label')?.trim();
    const label = dataLabel || caption || alt || undefined;
    return {
      src,
      alt,
      label,
      srcset: img.getAttribute('srcset') ?? undefined,
      sizes: img.getAttribute('sizes') ?? undefined,
      crossorigin: img.getAttribute('crossorigin') ?? undefined,
      referrerpolicy: img.getAttribute('referrerpolicy') ?? undefined,
    };
  }

  #applyImages(inputs: readonly CompareImageInput[], _fromUser: boolean): void {
    const prevImages = this.#state.images;
    const prevClamped = this.#state.clampedCount;
    const prevCount = this.#state.totalSuppliedCount;

    const resolved = resolveImages(inputs, prevImages);
    this.#state.images = resolved.images;
    this.#state.totalSuppliedCount = resolved.totalSuppliedCount;
    this.#state.clampedCount = resolved.clampedCount;

    // Prune stale per-image offsets, warps, and onion visibility entries when sources change or shrink
    for (let i = 0; i < resolved.images.length; i++) {
      const prev = prevImages[i];
      const next = resolved.images[i]!;
      if (!prev || prev.src !== next.src) {
        delete this.#state.offsets[i];
        delete this.#state.warps[i];
      }
    }
    for (const key of Object.keys(this.#state.offsets)) {
      if (Number(key) >= resolved.images.length) delete this.#state.offsets[Number(key)];
    }
    for (const key of Object.keys(this.#state.warps)) {
      if (Number(key) >= resolved.images.length) delete this.#state.warps[Number(key)];
    }
    for (const key of Object.keys(this.#state.onionLayerVisibility)) {
      if (Number(key) >= resolved.images.length) {
        delete this.#state.onionLayerVisibility[Number(key)];
      }
    }

    // Consume pending declarative active-index / compare-index once images arrive
    if (resolved.images.length >= 2) {
      const reqActive = this.#requestedActiveIndex;
      const reqCompare = this.#requestedCompareIndex;
      this.#requestedActiveIndex = undefined;
      this.#requestedCompareIndex = undefined;
      reconcileSelection(this.#state, reqActive, reqCompare);
      if (prevImages.length < 2) {
        this.#state.offsetTargetIndex = this.#state.compareIndex;
        this.#state.warpTargetIndex = this.#state.compareIndex;
      }
      if (this.#state.mode !== 'toggle' || reqActive !== undefined) {
        this.#state.referenceIndex = this.#state.activeIndex;
      }
      if (reqActive !== undefined) {
        this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      }
      if (reqCompare !== undefined) {
        this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      }
    } else {
      reconcileSelection(this.#state);
    }

    this.#ensureVisibleWarpTarget();
    this.#state.warpError = null;
    this.#state.diffPercent = null;
    this.#state.diffUnavailableReason = null;

    if (resolved.clampedCount && (!prevClamped || prevCount !== resolved.totalSuppliedCount)) {
      const detail: CompareWarningDetail = {
        code: 'MAX_IMAGES_EXCEEDED',
        message: `Showing first ${MAX_IMAGES} of ${resolved.totalSuppliedCount} images (maximum ${MAX_IMAGES} supported).`,
        totalCount: resolved.totalSuppliedCount,
        activeCount: MAX_IMAGES,
      };
      this.#dispatch('y11n-warning', detail);
      this.#announce(detail.message);
    }

    this.#dispatch('y11n-images-change', {
      count: resolved.images.length,
      clamped: resolved.clampedCount,
      images: this.images,
    });

    this.#scheduleDiffMetrics();
    this.#render();
  }

  #handleImageLoad(index: number, width: number, height: number): void {
    const img = this.#state.images[index];
    if (!img) return;
    if (img.status === 'loaded' && img.naturalWidth === width && img.naturalHeight === height) {
      // Secondary view pool (e.g. overlayLayers after switching from side-by-side) finished loading
      if (
        this.#state.mode === 'difference' &&
        this.#state.diffPercent === null &&
        this.#state.diffUnavailableReason === null
      ) {
        this.#scheduleDiffMetrics();
      }
      return;
    }
    img.status = 'loaded';
    img.naturalWidth = width;
    img.naturalHeight = height;
    this.#scheduleDiffMetrics();
    this.#render();
  }

  #handleImageError(index: number): void {
    const img = this.#state.images[index];
    if (!img || img.status === 'error') return;
    img.status = 'error';
    img.naturalWidth = 0;
    img.naturalHeight = 0;
    this.#dispatch('y11n-warning', {
      code: 'IMAGE_LOAD_ERROR',
      message: `Failed to load image ${index + 1} (${img.label}).`,
      imageIndex: index,
    } satisfies CompareWarningDetail);
    this.#announce(`Failed to load ${img.label}`);
    this.#render();
  }

  #retryImage(index: number): void {
    const img = this.#state.images[index];
    if (!img) return;
    img.status = 'loading';
    img.retryToken += 1;
    this.#announce(`Retrying ${img.label}`);
    this.#render();
  }

  // ---------- User Interaction Handlers (fire events + announce) ----------

  #setModeFromUser(mode: CompareMode): void {
    if (this.#state.mode === mode) return;
    this.#state.mode = mode;
    this.#state.crosshairWorld = null;
    if (mode !== 'toggle') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('mode', mode);
    this.#scheduleDiffMetrics();
    this.#render();
    this.#dispatch('y11n-mode-change', { mode });
    this.#announce(`Mode switched to ${mode.replace('-', ' ')}`);
  }

  #setBaseFromUser(index: number): void {
    reconcileSelection(this.#state, index, undefined);
    this.#state.referenceIndex = this.#state.activeIndex;
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.activeIndex];
    if (img) this.#announce(`Base image set to ${img.label}`);
  }

  #selectActiveFromUser(index: number): void {
    if (index < 0 || index >= this.#state.images.length) return;
    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      reconcileSelection(this.#state, index, undefined);
      this.#state.referenceIndex = this.#state.activeIndex;
    } else if (this.#state.mode === 'toggle' || this.#state.mode === 'side-by-side') {
      this.#state.activeIndex = index;
      if (this.#state.images.length >= 2 && this.#state.compareIndex === index) {
        this.#state.compareIndex = (index + 1) % this.#state.images.length;
      }
      if (this.#state.mode === 'side-by-side') {
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    } else {
      reconcileSelection(this.#state, index, undefined);
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.activeIndex];
    if (img) {
      this.#announce(
        this.#state.mode === 'side-by-side'
          ? `Base image set to ${img.label}`
          : `Showing image ${this.#state.activeIndex + 1} of ${this.#state.images.length}: ${img.label}`,
      );
    }
  }

  #selectCompareFromUser(index: number): void {
    if (index < 0 || index >= this.#state.images.length) return;
    reconcileSelection(this.#state, undefined, index);
    if (this.#state.mode !== 'toggle' || this.#state.toggleScope === 'pair') {
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.compareIndex];
    if (img) this.#announce(`Compare image set to ${img.label}`);
  }

  #swapPairFromUser(): void {
    this.swapPair();
    this.#ensureVisibleWarpTarget();
    this.#emitSelectionChange();
    const a = this.#state.images[this.#state.activeIndex]?.label ?? 'A';
    const b = this.#state.images[this.#state.compareIndex]?.label ?? 'B';
    this.#announce(`Swapped Base to ${a} and Compare to ${b}`);
  }

  #stepActiveIndex(direction: 1 | -1): void {
    const count = this.#state.images.length;
    if (count < 2) return;

    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      const prevA = this.#state.activeIndex;
      this.#state.activeIndex = this.#state.compareIndex;
      this.#state.compareIndex = prevA;
    } else {
      this.#state.activeIndex = (this.#state.activeIndex + direction + count) % count;
      if (this.#state.compareIndex === this.#state.activeIndex) {
        this.#state.compareIndex = (this.#state.activeIndex + 1) % count;
      }
      if (this.#state.mode !== 'toggle') {
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    }
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
  }

  #toggleStepFromUser(direction: 1 | -1): void {
    this.#stepActiveIndex(direction);
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.activeIndex];
    if (img) {
      this.#announce(`Image ${this.#state.activeIndex + 1} of ${this.#state.images.length}: ${img.label}`);
    }
  }

  #zoomStepFromUser(dir: 1 | -1): void {
    if (dir > 0) this.zoomIn();
    else this.zoomOut();
    this.#emitViewChange();
    this.#announce(`Zoom ${Math.round(this.#renderer.getEffectiveScale(this.#state) * 100)}%`);
  }

  #toggleFitActualFromUser(): void {
    if (this.#state.isFit) {
      this.zoomToActual();
      this.#announce('Zoom set to 100%');
    } else {
      this.zoomToFit();
      this.#announce('Zoom set to Fit');
    }
    this.#emitViewChange();
  }

  #resetViewFromUser(): void {
    this.resetView();
    this.#emitViewChange();
    this.#announce('View reset to Fit');
  }

  #panNudgeFromUser(dir: 'up' | 'down' | 'left' | 'right' | 'center'): void {
    if (dir === 'center') {
      this.#state.panX = 0;
      this.#state.panY = 0;
      this.#render();
      this.#emitViewChange();
      this.#announce('Pan centered');
      return;
    }
    const scale = this.#renderer.getEffectiveScale(this.#state);
    const delta = PAN_PAD_STEP_PX / scale;
    const dx = dir === 'left' ? delta : dir === 'right' ? -delta : 0;
    const dy = dir === 'up' ? delta : dir === 'down' ? -delta : 0;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      this.#state.referenceIndex,
    );
    const vp = this.#renderer.getViewportDimensions(this.#state);
    const clamped = clampPan(this.#state.panX + dx, this.#state.panY + dy, vp, ref, scale);
    this.#state.panX = clamped.panX;
    this.#state.panY = clamped.panY;
    this.#render();
    this.#emitViewChange();
    this.#announce(`Panned ${dir}`);
  }

  #toggleLabels(): void {
    this.#state.showLabels = !this.#state.showLabels;
    this.#render();
    this.#announce(this.#state.showLabels ? 'Image labels shown' : 'Image labels hidden');
  }

  #toggleInspector(): void {
    this.#state.inspectorOpen = !this.#state.inspectorOpen;
    this.#render();
  }

  #ensureVisibleWarpTarget(): void {
    if (this.#state.images.length < 2) return;
    if (this.#state.mode === 'toggle') {
      this.#state.warpTargetIndex = this.#state.activeIndex;
      return;
    }
    if (
      this.#state.mode === 'difference' ||
      (this.#state.mode === 'fade' && this.#state.fadeScope === 'pair') ||
      (this.#state.mode === 'onion-skin' && this.#state.onionScope === 'pair')
    ) {
      if (
        this.#state.warpTargetIndex !== this.#state.activeIndex &&
        this.#state.warpTargetIndex !== this.#state.compareIndex
      ) {
        this.#state.warpTargetIndex = this.#state.compareIndex;
      }
    } else if (this.#state.warpTargetIndex >= this.#state.images.length) {
      this.#state.warpTargetIndex = this.#state.compareIndex;
    }
  }

  #ensureWarpCornerVisible(corner: WarpCornerKey): void {
    if (this.#state.fit !== 'warp' || !canCompare(this.#state)) return;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      this.#state.referenceIndex,
    );
    const targetIdx = this.#state.warpTargetIndex;
    const quad = getImageWarp(this.#state, targetIdx) ?? createDefaultQuad(ref.width, ref.height);
    const offset = getImageOffset(this.#state, targetIdx);
    const cornerPt = quad[CORNER_INDEX[corner]];
    const worldPt = { x: cornerPt.x + offset.x, y: cornerPt.y + offset.y };

    const paneIdx = this.#state.mode === 'side-by-side' ? targetIdx : undefined;
    const vp = this.#renderer.getViewportDimensions(this.#state, paneIdx);
    const scale = this.#renderer.getEffectiveScale(this.#state, paneIdx);
    const screenPt = worldToScreen(worldPt, vp, ref, this.#state.panX, this.#state.panY, scale);

    const margin = 24;
    if (
      screenPt.x < margin ||
      screenPt.x > vp.width - margin ||
      screenPt.y < margin ||
      screenPt.y > vp.height - margin
    ) {
      // Pan so focused warp handle centers cleanly inside visible viewport
      const targetPanX = ref.width / 2 - worldPt.x;
      const targetPanY = ref.height / 2 - worldPt.y;
      const clamped = clampPan(targetPanX, targetPanY, vp, ref, scale);
      this.#state.panX = clamped.panX;
      this.#state.panY = clamped.panY;
      this.#render();
      this.#emitViewChange();
    }
  }

  #setFitFromUser(fit: FitMode): void {
    this.#state.fit = fit;
    this.#state.warpError = null;
    if (fit === 'warp') {
      this.#ensureVisibleWarpTarget();
    }
    this.#reflectAttribute('fit', fit);
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitTransformChange();
    this.#announce(`Fit mode set to ${fit}`);
  }

  #updateOffsetFromUser(axis: 'x' | 'y', valueOrDelta: number, isDelta: boolean): void {
    const idx = this.#state.offsetTargetIndex;
    const prev = this.#state.offsets[idx] ?? { x: 0, y: 0 };
    const nextVal = isDelta ? prev[axis] + valueOrDelta : valueOrDelta;
    const nextOffset = {
      x: axis === 'x' ? clamp(Math.round(nextVal), -4000, 4000) : prev.x,
      y: axis === 'y' ? clamp(Math.round(nextVal), -4000, 4000) : prev.y,
    };
    this.#state.offsets[idx] = nextOffset;
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitTransformChange();
    this.#announce(`Offset ${axis.toUpperCase()} set to ${nextOffset[axis]} pixels`);
  }

  #updateWarpCornerCoordFromUser(axis: 'x' | 'y', valueOrDelta: number, isDelta: boolean): void {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      this.#state.referenceIndex,
    );
    const current = cloneQuad(
      getImageWarp(this.#state, this.#state.warpTargetIndex) ??
        createDefaultQuad(ref.width, ref.height),
    );
    const cornerIdx = CORNER_INDEX[this.#state.selectedWarpCorner];
    const prevPt = current[cornerIdx];
    const nextVal = isDelta ? prevPt[axis] + valueOrDelta : valueOrDelta;
    this.#setWarpCornerPoint(
      this.#state.selectedWarpCorner,
      {
        x: axis === 'x' ? Math.round(nextVal) : prevPt.x,
        y: axis === 'y' ? Math.round(nextVal) : prevPt.y,
      },
      true,
    );
  }

  #setWarpCornerPoint(corner: WarpCornerKey, pt: Point2D, announceMove: boolean): void {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      this.#state.referenceIndex,
    );
    const idx = this.#state.warpTargetIndex;
    const nextQuad: Quad = cloneQuad(
      getImageWarp(this.#state, idx) ?? createDefaultQuad(ref.width, ref.height),
    );
    nextQuad[CORNER_INDEX[corner]] = { x: pt.x, y: pt.y };

    if (!isValidConvexQuad(nextQuad)) {
      const msg = 'Warp quad must stay convex and non-overlapping.';
      this.#state.warpError = msg;
      this.#dispatch('y11n-warning', {
        code: 'INVALID_WARP_QUAD',
        message: msg,
        imageIndex: idx,
      } satisfies CompareWarningDetail);
      this.#announce(msg);
      this.#render();
      return;
    }

    this.#state.warpError = null;
    this.#state.warps[idx] = nextQuad;
    this.#scheduleDiffMetrics();
    this.#render();
    this.#emitTransformChange();
    if (announceMove) {
      this.#announce(`${corner.toUpperCase()} corner moved to X ${Math.round(pt.x)}, Y ${Math.round(pt.y)}`);
    }
  }

  #scheduleDiffMetrics(): void {
    if (this.#diffTimer !== null) {
      clearTimeout(this.#diffTimer);
      this.#diffTimer = null;
    }
    if (this.#state.mode !== 'difference' || !canCompare(this.#state)) {
      return;
    }
    this.#diffTimer = setTimeout(() => {
      this.#diffTimer = null;
      if (this.#state.mode !== 'difference') return;
      const imgA = this.#renderer.getRenderedImageElement(this.#state.activeIndex, 'difference');
      const imgB = this.#renderer.getRenderedImageElement(this.#state.compareIndex, 'difference');
      const resolvedA = this.#state.images[this.#state.activeIndex];
      const resolvedB = this.#state.images[this.#state.compareIndex];
      const ref = computeReferenceDimensions(
        this.#state.images,
        this.#state.fitReference,
        this.#state.referenceIndex,
      );
      const placementA = resolvedA
        ? computeImagePlacement(
            resolvedA.naturalWidth || ref.width,
            resolvedA.naturalHeight || ref.height,
            ref,
            this.#state.fit,
            this.#state.anchor,
            getImageOffset(this.#state, this.#state.activeIndex),
            getImageWarp(this.#state, this.#state.activeIndex),
          )
        : undefined;
      const placementB = resolvedB
        ? computeImagePlacement(
            resolvedB.naturalWidth || ref.width,
            resolvedB.naturalHeight || ref.height,
            ref,
            this.#state.fit,
            this.#state.anchor,
            getImageOffset(this.#state, this.#state.compareIndex),
            getImageWarp(this.#state, this.#state.compareIndex),
          )
        : undefined;
      const result = computePixelDiffMetrics(imgA, imgB, ref, placementA, placementB);
      this.#state.diffPercent = result.percentChanged;
      this.#state.diffUnavailableReason = result.unavailableReason;
      this.#toolbar.sync(this.#state);
    }, 60);
  }

  #syncCustomStates(): void {
    const states = this.#internals?.states;
    if (!states) return;

    const toggle = (name: string, active: boolean) => {
      try {
        if (active) states.add(name);
        else states.delete(name);
      } catch {
        // Ignore unsupported state names in older runtimes
      }
    };

    toggle('empty', !canCompare(this.#state));
    toggle('loading', this.#state.images.some((i) => i.status === 'loading'));
    toggle('zoomed', !this.#state.isFit && this.#state.zoom > 1);
    toggle('dragging', this.#isDragging);
    toggle('warping', this.#state.fit === 'warp');
  }

  #render(): void {
    // Update layout-affecting panels BEFORE measuring stage viewport for auto-fit & warp overlay
    this.#toolbar.syncLayoutPanels(this.#state);
    this.#renderer.render(this.#state);
    this.#toolbar.sync(this.#state);
    this.#syncCustomStates();
  }

  #announce(message: string): void {
    if (this.#announceTimer !== null) {
      clearTimeout(this.#announceTimer);
    }
    if (this.#announceSetTimer !== null) {
      clearTimeout(this.#announceSetTimer);
      this.#announceSetTimer = null;
    }
    this.#announceTimer = setTimeout(() => {
      this.#announceTimer = null;
      // Clear text and defer re-assignment across a real timer tick so consecutive identical announcements trigger AT
      this.#liveAnnouncer.textContent = '';
      this.#announceSetTimer = setTimeout(() => {
        this.#announceSetTimer = null;
        this.#liveAnnouncer.textContent = message;
      }, 30);
    }, ANNOUNCE_DEBOUNCE_MS);
  }

  #dispatch(name: string, detail: unknown): void {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #emitViewChange(): void {
    this.#dispatch('y11n-view-change', {
      zoom: this.#renderer.getEffectiveScale(this.#state),
      panX: this.#state.panX,
      panY: this.#state.panY,
      isFit: this.#state.isFit,
    });
  }

  #emitSelectionChange(): void {
    this.#dispatch('y11n-selection-change', {
      activeIndex: this.#state.activeIndex,
      compareIndex: this.#state.compareIndex,
    });
  }

  #emitTransformChange(): void {
    this.#dispatch('y11n-transform-change', {
      fit: this.#state.fit,
      fitReference: this.#state.fitReference,
      anchor: this.#state.anchor,
      offsets: { ...this.#state.offsets },
      warps: { ...this.#state.warps },
    });
  }

  /** @internal Cleans up pointer & toolbar listeners when needed. */
  public destroyControllers(): void {
    this.#pointer.dispose();
    this.#toolbar.dispose();
  }
}
