import { isElementNode, isHtmlButton, isVisiblyUsable } from '../core/dom-utils';
import {
  detectImageAnimationAsync,
  detectImageAnimationSync,
} from '../core/animation-detect';
import {
  computePixelDiffMetrics,
  diffLegendText,
  formatGainNote,
  isVectorUrl,
  type DiffMetricsResult,
} from '../core/diff-metrics';
import {
  diffPublicationTransition,
  INITIAL_DIFF_PUBLICATION,
  type DiffOutcome,
  type DiffPublicationEvent,
  type DiffPublicationState,
} from '../core/diff-publication';
import {
  cloneQuad,
  computeCssMatrix3d,
  createDefaultQuad,
  isValidConvexQuad,
} from '../core/homography';
import {
  clamp,
  clampPan,
  computeContentBounds,
  computeFadeSequence,
  computeImagePlacement,
  computeReferenceDimensions,
  getVisibleImageIndices,
  screenToWorld,
  worldToScreen,
} from '../core/math';
import {
  buildImageRequestKey,
  buildImageSourceIdentity,
  canCompare,
  createInitialState,
  inspectorAvailable,
  isAnimationFrozen,
  isFeatureOn,
  isPairView,
  getImageOffset,
  getImageWarp,
  hasActiveTransforms,
  isValidImageInput,
  nextImageGeneration,
  parseAnchor,
  parseFit,
  parseFitReference,
  parseMode,
  parseModes,
  parseNumberClamped,
  parseInspectorPlacement,
  parseLayout,
  parseTheme,
  parseWipe,
  parseZoom,
  reconcileSelection,
  resolveImages,
  geometryReferenceIndex,
} from '../core/state';
import {
  FEATURES,
  MAX_IMAGES,
  MAX_OFFSET,
  MAX_WARP_COORD,
  MAX_ZOOM,
  MIN_OFFSET,
  MIN_ZOOM,
  type AnchorPoint,
  type CompareFeature,
  type CompareImageInput,
  type CompareMode,
  type CompareState,
  type CompareWarningDetail,
  type DiffChangeDetail,
  type SelectionChangeDetail,
  type DiffUnavailableReason,
  type FitMode,
  type FitReference,
  type ImageOffset,
  type Point2D,
  type Quad,
  type ResolvedImage,
  type InspectorPlacement,
  type LayoutMode,
  type ThemeMode,
  type WarpCornerKey,
} from '../types';
import { REGION_HOST_KEY, type PanelRegion, type RegionsChangeDetail } from './panel-protocol';
import { PointerController, ZOOM_FACTOR } from './pointer-controller';
import { RegionHost } from './region-host';
import { ShadowRoots } from './shadow-roots';
import { resolvePairDiffDescription, StageRenderer } from './stage-renderer';
import { attachComponentStyles } from './styles';
import { getComponentTemplate } from './template';
import { MODE_LABELS, ToolbarController, type SliderKey } from './toolbar-controller';

const CORNER_INDEX: Record<WarpCornerKey, 0 | 1 | 2 | 3> = {
  tl: 0,
  tr: 1,
  br: 2,
  bl: 3,
};

const CORNER_LABELS: Record<WarpCornerKey, string> = {
  tl: 'Top-left (TL)',
  tr: 'Top-right (TR)',
  br: 'Bottom-right (BR)',
  bl: 'Bottom-left (BL)',
};

const PAN_PAD_STEP_PX = 48;
const ANNOUNCE_DEBOUNCE_MS = 150;
const FLASH_WINDOW_MS = 1000;
const MAX_DIFF_READBACK_CACHE = 16;
/** Blink: switches per second the user can choose (WCAG 2.3.1's threshold is > 3 flashes, ~6 switches) */
const BLINK_MIN_RATE = 1;
const BLINK_MAX_RATE = 3;
/** Blink: minimum spacing after the previous switch was acknowledged as presented (double rAF) */
const BLINK_MIN_SPACING_MS = 350;

interface SlotRetryOverride {
  originalSrc: string;
  originalSrcset: string | undefined;
  originalSizes: string | undefined;
  overrideSrc: string;
  overrideSrcset: string | undefined;
  overrideSizes: string | undefined;
}

/** 53-bit non-cryptographic digest (cyrb53) used for compact in-memory cache keys. */
function compactHash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}:${str.length}`;
}

const MAX_FLASH_TRANSITIONS_PER_SECOND = 4; // max 2 full flashes/sec (strictly below WCAG 2.3.1 3-flashes/sec threshold)

function isHtmlImageElement(el: Element): el is HTMLImageElement {
  return el.namespaceURI === 'http://www.w3.org/1999/xhtml' && el.localName === 'img';
}

// SSR-safe base class so importing the package in Node/SSR never throws ReferenceError
const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined'
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

export class Y11nImageCompare extends BaseHTMLElement {
  public static readonly observedAttributes = [
    'mode',
    'modes',
    'fit',
    'fit-reference',
    'anchor',
    'zoom',
    'fade',
    'wipe',
    'onion-opacity',
    'diff-gain',
    'measure-diff',
    'active-index',
    'compare-index',
    'theme',
    'label',
    'diff-description',
    'style-href',
    'nonce',
    'style-nonce',
    'flash-guard',
    'barebones',
    'no-toolbar',
    'no-mode-switcher',
    'no-controls',
    'no-inspector',
    'no-status-bar',
    'no-labels',
    'no-help',
    'no-zoom',
    'no-pan',
    'no-shortcuts',
    'no-crosshair',
    'layout',
    'inspector-placement',
    // Only for `<y11n-compare-panel for>`: panels waiting for this id re-resolve
    'id',
  ] as const;

  readonly #shadow: ShadowRoot;
  /** The main shadow root plus any root hosting one of the regions (none until panels exist) */
  readonly #roots: ShadowRoots;
  readonly #internals: ElementInternals | null;
  readonly #state: CompareState;
  readonly #renderer: StageRenderer;
  readonly #toolbar: ToolbarController;
  readonly #pointer: PointerController;
  readonly #slot: HTMLSlotElement;
  readonly #liveAnnouncer: HTMLDivElement;
  readonly #diffStatusLive: HTMLDivElement;
  readonly #datasetStatusLive: HTMLDivElement;

  #programmaticImages: CompareImageInput[] | null = null;
  #realmWarningDoc: Document | null = null;
  #savedTogglePairB: number | null = null;
  readonly #retryPending = new WeakSet<ResolvedImage>();
  #slotImageElements: HTMLImageElement[] = [];
  readonly #slotRetryOverrides = new WeakMap<HTMLImageElement, SlotRetryOverride>();
  #mutationObserver: MutationObserver | null = null;
  #resizeObserver: ResizeObserver | null = null;
  /** `layout="fill"`: watches the page (content appended to it can make it scroll) */
  #pageResizeObserver: ResizeObserver | null = null;
  readonly #rootEl: HTMLElement;
  /** Owns which `<y11n-compare-panel>` hosts which region */
  readonly #regionHost: RegionHost;
  readonly #regionEls: Record<PanelRegion, HTMLElement>;
  readonly #stageShellEl: HTMLElement;
  #inspectorPlacement: InspectorPlacement = 'auto';
  /** `layout="fill"`: `.root` got `tabindex="0"` from us because it overflows */
  #rootTabindexAdded = false;
  /** `layout="fill"`: whether something around the comparison can scroll (checked on its triggers) */
  #ancestorCanScroll = false;
  /** `isFit` at the last render, to notice zoom leaving Fit */
  #renderedFit = true;
  #announceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Appended to the next announcement (a transform flip in a detached inspector) */
  #announceExtra = '';
  /** Whether transforms applied at the last render */
  #transformed = false;
  #announceSetTimer: ReturnType<typeof setTimeout> | null = null;
  #diffTimer: ReturnType<typeof setTimeout> | null = null;
  #requestedActiveIndex: number | undefined = undefined;
  #requestedCompareIndex: number | undefined = undefined;
  #reflectingAttribute = false;
  #isDragging = false;
  #connected = false;
  #guardingWarpFocus = false;
  #slotSyncScheduled = false;
  #datasetVersion = 0;
  #lastDiffKey = '';
  /** Diff key without Gain: Gain only rescales the rendered map, never which pixels changed */
  #lastDiffPixelKey = '';
  readonly #diffReadbackCache = new Map<string, 'readable' | 'blocked' | 'failed'>();
  #lastImagesChangeSig = '';
  #lastContributingErrorSig = '';
  #pendingDatasetAnnouncement = false;
  #flashTransitionTimestamps: number[] = [];
  readonly #continuousDirections = new Map<string, { dir: number; t: number }>();
  /** Slider values the flash guard deferred: the thumb already shows them, the stage applies them later */
  readonly #deferredSliderTimers = new Map<SliderKey, ReturnType<typeof setTimeout>>();
  /** Keyboard/Pan Pad target deferred by the flash guard; valid only while the view stays at `from` */
  #deferredPan: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    announcement: string | null;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  readonly #recentModeVisits = new Map<CompareMode, number>();
  /** Opt-in WCAG 2.3.1 flash budget (`flash-guard` attribute); off by default, see README Known Issues */
  #flashGuard = false;
  /** `modes` value last warned about, so re-applying it on connect doesn't warn twice */
  #lastModesWarning: string | null = null;
  /** Warnings raised while applying an attribute, dispatched once render and focus repair are done */
  #pendingWarnings: CompareWarningDetail[] = [];

  #warpDragSnapshot: {
    targetIndex: number;
    sourceIdentityKey: string;
    prevQuad: Quad | undefined;
    prevCorner: WarpCornerKey;
  } | null = null;
  #warpUndoSnapshots: Record<number, Array<{ hasPrev: boolean; prevQuad: Quad | undefined }>> = {};
  /** `measure-diff`: publish Difference's settled results as `y11n-diff-change` */
  #measureDiff = false;
  #diffPublication: DiffPublicationState = INITIAL_DIFF_PUBLICATION;
  /** Raw numbers of the last settled measurement, kept apart from formatting (Gain rebuilds the note) */
  #lastDiffResult: DiffMetricsResult | null = null;
  /** A computation that completed during a drag: delivered after the drag if it still matches */
  #heldDiffOutcome: { pixelKey: string; outcome: DiffOutcome; liveText: string } | null = null;
  /** Difference status text held back during a drag (provisional values are never spoken) */
  #heldDiffLive: string | null = null;
  #diffSettleQueued = false;
  /** measure-diff was turned on mid-drag: publish the settled result when the drag ends */
  #diffEnablePending = false;
  /** Pixel key of a computation that found a source still decoding (Gain must not re-poll it) */
  #diffAwaitingDecodeKey: string | null = null;
  /** Whether the last render could compare (two or more images), for row 2 */
  #lastCouldCompare = false;
  /** Advances on disconnect and controller disposal: older async work does nothing */
  #workEpoch = 0;
  #disposed = false;
  /**
   * Inspections that have not finished (restarted on reconnect), as `<generation>|…|<url>`: keyed by
   * request generation (a relabel replaces the record, not the request) and URL (a candidate's
   * obsolete completion must not clear another candidate's marker).
   */
  readonly #inflightInspections = new Set<string>();
  #inspectionSeq = 0;
  /** Request generation → its latest animation inspection */
  readonly #latestInspection = new Map<number, number>();
  /** Wipe grip drag: the committed (painted) value at its start, for cancellation */
  #wipeGestureStart: number | null = null;

  /** Blink rate in switches per second (UI-only state, 1–3) */
  #blinkRate = 2;
  /** Last visible refusal reason when user clicked Blink on an ineligible pair */
  #blinkErrorReason: string | null = null;
  /**
   * Blink in progress: one owner holds the timer and its epoch (an old epoch's callback does
   * nothing). `restoring`: stopped, holding the last frame until the paced hand-back paints.
   */
  #blink: {
    epoch: number;
    participants: number[];
    /** Index into participants of the image shown */
    shown: number;
    /** The image the selection displays (restored on Stop) */
    home: number;
    timer: ReturnType<typeof setTimeout> | null;
    /** performance.now() of the last Blink-originated commit, and of its acknowledgement */
    lastCommit: number;
    lastAck: number | null;
    restoring: boolean;
    /**
     * A transaction is about to mutate: decided after it (in a microtask) whether it replaced the
     * displayed frame (Blink ends at once) or not (the paced hand-back runs)
     */
    supersede: { home: number; mode: CompareMode; sources: string } | null;
  } | null = null;
  #blinkEpoch = 0;
  /** Acknowledgement time of the last Blink-originated switch, kept across stops and restarts */
  #blinkLastAck = -Infinity;
  #reducedMotionQuery: MediaQueryList | null = null;

  constructor() {
    super();

    this.#shadow = this.attachShadow({ mode: 'open' });
    this.#roots = new ShadowRoots(this.#shadow, {
      onAdd: (root) => this.#toolbar.delegateClicks(root),
      onRemove: (root) => this.#toolbar.stopDelegatingClicks(root),
    });
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : null;

    attachComponentStyles(this.#shadow, this);
    this.#shadow.append(getComponentTemplate(this.ownerDocument).content.cloneNode(true));

    this.#state = createInitialState();
    this.#slot = this.#shadow.querySelector('slot')!;
    this.#liveAnnouncer = this.#shadow.querySelector('[data-ref="live-announcer"]')!;
    this.#diffStatusLive = this.#shadow.querySelector('[data-ref="diff-status-live"]')!;
    this.#datasetStatusLive = this.#shadow.querySelector('[data-ref="dataset-status-live"]')!;
    this.#rootEl = this.#shadow.querySelector('.root')!;
    this.#stageShellEl = this.#shadow.querySelector('.stage-shell')!;
    this.#regionEls = {
      toolbar: this.#shadow.querySelector('.toolbar')!,
      'mode-switcher': this.#shadow.querySelector('.mode-group')!,
      'view-controls': this.#shadow.querySelector('.toolbar > .toolbar-section')!,
      controls: this.#shadow.querySelector('[data-ref="mode-bar"]')!,
      inspector: this.#shadow.querySelector('#y11n-inspector')!,
      'status-bar': this.#shadow.querySelector('.status-bar')!,
    };
    this.#regionHost = new RegionHost(this, this.#shadow, {
      getRegionElement: (region) => this.#regionEls[region],
      getInspectorHome: () => ({
        parent: this.#stageShellEl.parentNode!,
        ref: this.#inspectorPlacement === 'start' ? this.#stageShellEl : null,
      }),
      onRegionsChanged: (detached) => this.#handleRegionsChanged(detached),
      onInspectorReturning: (focusInside) => {
        // Returns visible so the focused control keeps focus
        if (focusInside) this.#state.inspectorOpen = true;
      },
      getActiveElement: () => this.#getActiveElement(),
      focusFallback: (el) => this.#toolbar.focusFallback(el),
      setRegionMoving: (moving) => this.#toolbar.setRegionMoving(moving),
      attachStyles: (root) => attachComponentStyles(root, this),
      addRoot: (root) => this.#roots.add(root),
      removeRoot: (root) => this.#roots.remove(root),
    });
    // Panels recognise a comparison by this brand (never by tag name, so aliases work)
    Object.defineProperty(this, REGION_HOST_KEY, { value: this.#regionHost });
    this.#shadow.addEventListener('focusin', this.#handleFocusInRevealFromStickyBar);

    this.#renderer = new StageRenderer(this.#shadow, {
      onImageLoad: (index, requestKey, width, height, currentSrc, imgEl) =>
        this.#handleImageLoad(index, requestKey, width, height, currentSrc, imgEl),
      onImageError: (index, requestKey, failedUrl) => this.#handleImageError(index, requestKey, failedUrl),
      onRetryImage: (index) => this.#retryImage(index),
      onSetBaseImage: (index) => this.#setBaseFromUser(index),
      onPreserveFocus: (el) => this.#toolbar.focusFallback(el),
      onSwitchToSideBySide: () => this.#setModeFromUser('side-by-side'),
      onRequestRender: () => {
        if (!this.isConnected || this.#disposed) return;
        this.#reclampPan();
        this.#render();
      },
      getActiveElement: () => this.#getActiveElement(),
    });
    // Before panning starts: a page that became scrollable since zoom began gets the Fit bar back
    this.#renderer.getStageViewport().addEventListener('pointerdown', this.#handleFillStagePointerDown, true);

    this.#toolbar = new ToolbarController(this.#shadow, {
      getState: () => this.#state,
      getActiveElement: () => this.#getActiveElement(),
      getHostedRoots: () => this.#roots.hosted,
      getEffectiveScale: () => this.#renderer.getEffectiveScale(this.#state),
      getFitScale: () => this.#renderer.getFitScale(this.#state),
      onModeChange: (mode) => this.#setModeFromUser(mode),
      onZoomStep: (dir) => this.#zoomStepFromUser(dir),
      onZoomToggleFitActual: () => this.#toggleFitActualFromUser(),
      onResetView: () => this.#resetViewFromUser(),
      onResetWipe: () => {
        if (this.#state.mode !== 'wipe') return;
        const base = this.#state.images[this.#state.activeIndex];
        const cmp = this.#state.images[this.#state.compareIndex];
        if (base?.status !== 'loaded' || cmp?.status !== 'loaded') return;
        const requested = this.#wipeHeld ?? this.#state.wipe;
        if (requested === 50) return;
        const prev = this.#state.wipe;
        this.#requestSliderChange('wipe', 50);
        if (this.#state.wipe === 50 && prev !== 50) {
          this.#announce('Wipe divider centered at 50%');
        }
      },
      onToggleAnimation: () => this.#toggleAnimation(),
      onToggleLabels: () => this.#toggleLabels(),
      onToggleInspector: () => this.#toggleInspector(),
      onOpenHelp: () => {
        this.#stopBlink('stop');
        this.#toolbar.openShortcutsDialog();
      },
      onCloseHelp: () => this.#toolbar.closeShortcutsDialog(true),
      onToggleShortcutsEnabled: (enabled) => {
        this.#state.shortcutsEnabled = enabled;
        this.#render();
        this.#announce(
          enabled ? 'Stage keyboard shortcuts enabled' : 'Stage keyboard shortcuts disabled',
        );
      },
      onSelectActiveIndex: (index) => this.#selectActiveFromUser(index),
      onSelectBasePairIndex: (index) => this.#selectBasePairFromUser(index),
      onSelectCompareIndex: (index) => this.#selectCompareFromUser(index),
      onSwapPair: () => this.#swapPairFromUser(),
      onPrevImage: () => this.#toggleStepFromUser(-1),
      onNextImage: () => this.#toggleStepFromUser(1),
      onToggleBlink: () => this.#toggleBlinkFromUser(),
      onBlinkRateChange: (rate) => this.#setBlinkRate(rate),
      getBlinkInfo: () => ({
        running: this.#blink !== null && !this.#blink.restoring,
        rate: this.#blinkRate,
        reducedMotion: this.#prefersReducedMotion(),
        errorReason: this.#blinkErrorReason,
      }),
      onToggleScopeChange: () => {
        this.#stopBlink('mutation');
        this.#blinkErrorReason = null;
        const prevActive = this.#state.activeIndex;
        const prevCompare = this.#state.compareIndex;
        this.#state.toggleScope = this.#state.toggleScope === 'all' ? 'pair' : 'all';
        if (this.#state.toggleScope === 'pair') {
          if (this.#state.referenceIndex === this.#state.compareIndex && this.#state.images.length >= 2) {
            this.#state.compareIndex = (this.#state.referenceIndex + 1) % this.#state.images.length;
            this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
          }
          if (
            this.#state.activeIndex !== this.#state.referenceIndex &&
            this.#state.activeIndex !== this.#state.compareIndex
          ) {
            this.#state.activeIndex = this.#state.referenceIndex;
            this.#reflectAttribute('active-index', String(this.#state.activeIndex));
          }
        }
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        this.#render();
        if (this.#state.activeIndex !== prevActive || this.#state.compareIndex !== prevCompare) {
          this.#emitSelectionChange();
        }
        this.#announce(
          this.#state.toggleScope === 'pair'
            ? 'Toggle mode set to Pair A and B only'
            : 'Toggle mode set to cycle all images',
        );
      },
      onFadeChange: (val) => {
        this.#requestSliderChange('fade', Math.round(clamp(val, 0, 100)));
      },
      onFadeScopeChange: () => {
        if (!this.#guardFrameReplacement()) return;
        this.#state.fadeScope = this.#state.fadeScope === 'pair' ? 'sequence' : 'pair';
        if (this.#state.fadeScope === 'pair') {
          // Leaving Sequence: the alignment base follows Pair A again (frozen only within Sequence)
          this.#state.referenceIndex = this.#state.activeIndex;
        }
        this.#syncSequenceSelectionToFade();
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        this.#render();
        this.#announce(
          this.#state.fadeScope === 'sequence'
            ? 'Fade mode set to all images sequence'
            : 'Fade mode set to Pair A and B',
        );
      },
      onOnionOpacityChange: (val) => {
        this.#requestSliderChange('onion', Math.round(clamp(val, 0, 100)));
      },
      onOnionScopeChange: () => {
        if (!this.#guardFrameReplacement()) return;
        this.#state.onionScope = this.#state.onionScope === 'pair' ? 'all' : 'pair';
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        this.#render();
        this.#announce(
          this.#state.onionScope === 'all'
            ? 'Onion skin set to all layers'
            : 'Onion skin set to Pair A and B',
        );
      },
      onOnionTintChange: () => {
        if (!this.#guardFrameReplacement()) return;
        this.#state.onionTint = !this.#state.onionTint;
        this.#render();
        this.#announce(this.#state.onionTint ? 'Color tint enabled' : 'Color tint disabled');
      },
      onOnionLayerToggle: (idx, visible) => {
        if ((this.#state.onionLayerVisibility[idx] !== false) === visible) return;
        if (!this.#guardFrameReplacement()) return;
        this.#state.onionLayerVisibility[idx] = visible;
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        this.#render();
      },
      onOnionAllLayersToggle: (visible) => {
        let changed = false;
        for (let i = 0; i < this.#state.images.length; i++) {
          if (i !== this.#state.activeIndex && (this.#state.onionLayerVisibility[i] !== false) !== visible) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
        if (!this.#guardFrameReplacement()) return;
        for (let i = 0; i < this.#state.images.length; i++) {
          if (i !== this.#state.activeIndex) {
            this.#state.onionLayerVisibility[i] = visible;
          }
        }
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        this.#render();
        this.#announce(visible ? 'All overlay layers shown' : 'All overlay layers hidden');
      },
      onDiffGainChange: (val) => {
        this.#requestSliderChange('gain', Math.round(clamp(val, 1, 10)));
      },
      onMeasureAgain: () => this.#measureAgain(),
      onDiffInvertChange: () => {
        if (!this.#guardFrameReplacement()) return;
        this.#state.diffInvert = !this.#state.diffInvert;
        this.#render();
        this.#announce(this.#state.diffInvert ? 'Difference inverted' : 'Difference normal');
      },
      onCrosshairToggle: () => {
        this.#state.syncCrosshair = !this.#state.syncCrosshair;
        if (!this.#state.syncCrosshair) {
          this.#state.crosshairWorld = null;
          this.#state.keyboardCrosshairActive = false;
        }
        this.#render();
        this.#announce(
          this.#state.syncCrosshair ? 'Synced crosshair enabled' : 'Synced crosshair disabled',
        );
      },
      onKeyboardCrosshairToggle: () => this.#toggleKeyboardCrosshair(),
      onCrispToggle: () => {
        this.#state.crispPixels = !this.#state.crispPixels;
        this.#invalidateAndScheduleDiffMetrics();
        this.#render();
        this.#announce(
          this.#state.crispPixels ? 'Crisp pixel rendering enabled' : 'Smooth rendering enabled',
        );
      },
      onAnnounce: (message) => this.#announce(message),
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
        if (ref === this.#state.fitReference) return;
        this.#stopBlink('stop');
        if (!this.#guardFrameReplacement()) return;
        this.#endGeometryPin();
        this.#state.fitReference = ref;
        this.#reflectAttribute('fit-reference', ref);
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        if (!this.#renderOwned()) return;
        this.#emitTransformChange();
        this.#announce(`Reference size set to ${ref}`);
      },
      onAnchorChange: (anchor) => {
        if (anchor === this.#state.anchor) return;
        this.#stopBlink('stop');
        if (!this.#guardFrameReplacement()) return;
        this.#state.anchor = anchor;
        this.#reflectAttribute('anchor', anchor);
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        if (!this.#renderOwned()) return;
        this.#emitTransformChange();
        this.#announce(`Alignment anchor set to ${anchor.replace('-', ' ')}`);
      },
      onPanNudge: (dir) => this.#panNudgeFromUser(dir),
      onOffsetTargetChange: (idx) => {
        this.#state.offsetTargetIndex = clamp(idx, 0, Math.max(0, this.#state.images.length - 1));
        this.#state.offsetError = null;
        this.#render();
      },
      onOffsetSet: (axis, value) => this.#updateOffsetFromUser(axis, value, false),
      onOffsetInvalidInput: (axis) => this.#reportInvalidOffsetInput(axis),
      onOffsetStep: (axis, delta) => {
        // Reversing step-button presses share the WCAG 2.3.1 budget (same rule as keyboard nudges)
        const key = `offset-${this.#state.offsetTargetIndex}-${axis}`;
        if (!this.#guardContinuousChange(key, 0, delta, Number.POSITIVE_INFINITY, false)) return;
        this.#updateOffsetFromUser(axis, delta, true);
      },
      onResetTargetOffset: () => {
        const idx = this.#state.offsetTargetIndex;
        const cur = this.#state.offsets[idx];
        if (!cur || (cur.x === 0 && cur.y === 0)) return;
        if (!this.#guardFrameReplacement()) return;
        delete this.#state.offsets[idx];
        this.#state.offsetError = null;
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        if (!this.#renderOwned()) return;
        this.#emitTransformChange();
        this.#announce('Target alignment offset reset');
      },
      onResetOffsets: () => {
        if (Object.keys(this.#state.offsets).length > 0 && !this.#guardFrameReplacement()) return;
        this.#state.offsets = {};
        this.#state.offsetError = null;
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        if (!this.#renderOwned()) return;
        this.#emitTransformChange();
        this.#announce('Alignment offsets reset');
      },
      onResetAllTransforms: () => {
        if (!this.#guardFrameReplacement()) return;
        this.#stopBlink('stop');
        this.#cancelActiveWarpDrag();
        this.#endGeometryPin();
        for (const [k, q] of Object.entries(this.#state.warps)) {
          this.#recordWarpUndo(Number(k), q);
        }
        this.#state.fit = 'contain';
        this.#state.fitReference = 'base';
        this.#state.anchor = 'center';
        this.#state.offsets = {};
        this.#state.offsetError = null;
        this.#state.warps = {};
        this.#state.warpError = null;
        this.#reflectAttribute('fit', 'contain');
        this.#reflectAttribute('fit-reference', 'base');
        this.#reflectAttribute('anchor', 'center');
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        if (!this.#renderOwned()) return;
        this.#emitTransformChange();
        this.#announce('All transform and alignment settings reset');
      },
      onWarpTargetChange: (idx) => this.#selectWarpTargetFromUser(idx),
      onWarpCornerSelect: (corner) => {
        this.#state.selectedWarpCorner = corner;
        this.#state.warpError = null;
        this.#render();
      },
      onWarpCoordSet: (axis, val) => this.#updateWarpCornerCoordFromUser(axis, val, false),
      onWarpInvalidInput: (axis) => this.#reportInvalidWarpInput(axis),
      onWarpCoordStep: (axis, delta) => {
        const key = `warp-${this.#state.warpTargetIndex}-${this.#state.selectedWarpCorner}-${axis}`;
        if (!this.#guardContinuousChange(key, 0, delta, Number.POSITIVE_INFINITY, false)) return;
        this.#updateWarpCornerCoordFromUser(axis, delta, true);
      },
      onUndoWarp: () => this.#undoWarpFromUser(),
      canUndoWarp: () => (this.#warpUndoSnapshots[this.#state.warpTargetIndex]?.length ?? 0) > 0,
      onResetSelectedWarp: () => {
        this.#cancelActiveWarpDrag();
        const idx = this.#state.warpTargetIndex;
        if (!this.#state.warps[idx]) return;
        this.#recordWarpUndo(idx, this.#state.warps[idx]);
        this.resetWarp(idx);
        this.#emitTransformChange();
        this.#announce('Target image warp reset');
      },
      onResetAllWarps: () => {
        this.#cancelActiveWarpDrag();
        for (const [k, q] of Object.entries(this.#state.warps)) {
          this.#recordWarpUndo(Number(k), q);
        }
        this.resetWarp();
        this.#emitTransformChange();
        this.#announce('All image warps reset');
      },
    });

    this.#pointer = new PointerController(this.#shadow, this.#renderer, {
      getState: () => this.#state,
      getActiveElement: () => this.#getActiveElement(),
      onPan: (panX, panY) => {
        this.#state.panX = panX;
        this.#state.panY = panY;
        this.#render();
        this.#emitViewChange();
      },
      onKeyboardPan: (dx, dy) => this.#requestDiscretePan({ dx, dy }, null),
      onZoom: (zoom, panX, panY) => {
        const quantized = Number(clamp(zoom, MIN_ZOOM, MAX_ZOOM).toFixed(4));
        this.#state.zoom = quantized;
        this.#state.isFit = false;
        this.#state.panX = panX;
        this.#state.panY = panY;
        this.#reclampPan();
        this.#reflectAttribute('zoom', String(quantized));
        this.#render();
        this.#emitViewChange();
      },
      onZoomStep: (dir) => this.#zoomStepFromUser(dir),
      onZoomFit: () => {
        if (!this.#guardAbruptZoom(true)) return;
        this.zoomToFit();
        this.#emitViewChange();
        this.#announce('Zoom set to Fit');
      },
      onZoomActual: () => {
        if (!this.#guardAbruptZoom(false)) return;
        this.zoomToActual();
        this.#emitViewChange();
        this.#announce('Zoom set to 100%');
      },
      onDoubleClickZoomToggle: () => this.#toggleFitActualFromUser(),
      onResetView: () => this.#resetViewFromUser(),
      onToggleStep: (dir) => this.#toggleStepFromUser(dir),
      onSelectIndex: (idx) => this.#selectActiveFromUser(idx),
      onCrosshairMove: (worldPt) => {
        this.#state.crosshairWorld = worldPt;
        this.#renderer.renderCrosshair(this.#state);
      },
      onToggleKeyboardCrosshair: () => this.#toggleKeyboardCrosshair(),
      onMoveKeyboardCrosshair: (dx, dy) => this.#moveKeyboardCrosshair(dx, dy),
      onCenterKeyboardCrosshair: () => this.#centerKeyboardCrosshair(),
      onExitKeyboardCrosshair: () => this.#exitKeyboardCrosshair(),
      onWarpCornerSelect: (corner) => {
        if (this.#state.selectedWarpCorner !== corner || this.#state.warpError !== null) {
          this.#state.selectedWarpCorner = corner;
          this.#state.warpError = null;
          this.#render();
        }
      },
      onWarpDragStart: (_corner) => {
        if (this.#warpDragSnapshot) return;
        const idx = this.#state.warpTargetIndex;
        const existing = this.#state.warps[idx];
        // Bind snapshot to stable sourceIdentityKey so dataset replacement mid-drag cannot corrupt new images
        this.#warpDragSnapshot = {
          targetIndex: idx,
          sourceIdentityKey: this.#state.images[idx]?.sourceIdentityKey ?? '',
          prevQuad: existing ? cloneQuad(existing) : undefined,
          prevCorner: this.#state.selectedWarpCorner,
        };
      },
      onWarpCornerPreview: (corner, worldPt) => {
        const snap = this.#warpDragSnapshot;
        if (
          !snap ||
          snap.targetIndex !== this.#state.warpTargetIndex ||
          this.#state.images[snap.targetIndex]?.sourceIdentityKey !== snap.sourceIdentityKey
        ) {
          return;
        }
        this.#setWarpCornerPoint(corner, worldPt, false, false, undefined, snap.targetIndex);
      },
      onWarpDragCommit: (corner) => {
        const snap = this.#warpDragSnapshot;
        this.#warpDragSnapshot = null;
        this.#blinkErrorReason = null;
        if (
          snap &&
          this.#state.images[snap.targetIndex]?.sourceIdentityKey !== snap.sourceIdentityKey
        ) {
          this.#render();
          return;
        }
        this.#state.selectedWarpCorner = corner;
        this.#state.warpError = null;
        if (snap) {
          const cur = this.#state.warps[snap.targetIndex];
          const changed = JSON.stringify(cur ?? null) !== JSON.stringify(snap.prevQuad ?? null);
          if (changed) {
            this.#recordWarpUndo(snap.targetIndex, snap.prevQuad);
            this.#reclampPan();
            this.#invalidateAndScheduleDiffMetrics();
            if (!this.#renderOwned()) return;
            this.#emitTransformChange();
            return;
          }
        }
        this.#render();
      },
      onWarpDragCancel: () => {
        if (!this.#warpDragSnapshot) return;
        const { targetIndex, sourceIdentityKey, prevQuad, prevCorner } = this.#warpDragSnapshot;
        this.#warpDragSnapshot = null;
        this.#blinkErrorReason = null;
        // Never apply an old image's snapshot if the target image was replaced mid-drag
        if (this.#state.images[targetIndex]?.sourceIdentityKey !== sourceIdentityKey) {
          this.#render();
          return;
        }
        if (prevQuad) {
          this.#state.warps[targetIndex] = prevQuad;
        } else {
          delete this.#state.warps[targetIndex];
        }
        this.#state.selectedWarpCorner = prevCorner;
        this.#state.warpError = null;
        this.#render();
        this.#announce('Warp adjustment cancelled');
      },
      onWarpCornerNudge: (corner, dx, dy) => {
        const ref = computeReferenceDimensions(
          this.#state.images,
          this.#state.fitReference,
          geometryReferenceIndex(this.#state),
        );
        const current = cloneQuad(
          getImageWarp(this.#state, this.#state.warpTargetIndex) ??
            createDefaultQuad(ref.width, ref.height),
        );
        const idx = CORNER_INDEX[corner];
        // WCAG 2.3.1: back-and-forth nudging at high zoom can flip large areas (e.g. in Difference);
        // direction reversals share the flash budget, steady nudging in one direction never does
        const guardKey = `warp-${this.#state.warpTargetIndex}-${corner}-${dx !== 0 ? 'x' : 'y'}`;
        if (!this.#guardContinuousChange(guardKey, 0, dx !== 0 ? dx : dy, Number.POSITIVE_INFINITY, false)) {
          return;
        }
        const ok = this.#setWarpCornerPoint(
          corner,
          {
            x: current[idx].x + dx,
            y: current[idx].y + dy,
          },
          true,
          true,
          dx !== 0 ? 'x' : 'y',
        );
        if (ok) {
          this.#ensureWarpCornerVisible(corner, true);
        }
      },
      onWarpCornerReset: (corner) => {
        const ref = computeReferenceDimensions(
          this.#state.images,
          this.#state.fitReference,
          geometryReferenceIndex(this.#state),
        );
        const def = createDefaultQuad(ref.width, ref.height);
        const applied = this.#setWarpCornerPoint(corner, def[CORNER_INDEX[corner]], false, true);
        if (applied) {
          this.#ensureWarpCornerVisible(corner, true);
          this.#announce(`${corner.toUpperCase()} corner reset`);
        }
      },
      onWarpCornerFocus: (corner) => this.#ensureWarpCornerVisible(corner, true),
      onDraggingChange: (dragging) => {
        const was = this.#isDragging;
        // A second finger's release must not end a warp drag's suppression
        this.#isDragging = dragging || this.#pointer.isDraggingWarp();
        this.#syncCustomStates();
        if (!this.#isDragging && this.#blinkErrorReason !== null) {
          this.#blinkErrorReason = null;
          this.#toolbar.sync(this.#state);
        }
        if (was && !dragging) this.#queueDiffSettle();
      },
      onOpenHelp: () => {
        this.#stopBlink('stop');
        this.#toolbar.openShortcutsDialog();
      },
      onWipeGestureStart: () => {
        this.#wipeGestureStart = this.#state.wipe;
      },
      onWipePreview: (pct) => this.#requestSliderChange('wipe', pct),
      onWipeGestureCommit: () => {
        this.#wipeGestureStart = null;
      },
      onWipeGestureCancel: () => {
        const start = this.#wipeGestureStart;
        this.#wipeGestureStart = null;
        if (start === null || this.#state.mode !== 'wipe' || this.#disposed) return;
        if (!this.isConnected) {
          // Disconnecting: nothing is shown, and a deferred rollback would be cancelled with the
          // timers, stranding the abandoned preview as the reflected value
          this.#cancelDeferredSlider('wipe');
          this.#state.wipe = start;
          this.#reflectAttribute('wipe', String(start));
          return;
        }
        // The rollback is itself a guarded change
        this.#requestSliderChange('wipe', start);
        this.#announce('Wipe adjustment cancelled');
      },
      onWipeTap: (pct) => this.#requestSliderChange('wipe', pct),
      onWipeRequest: (pct) => this.#requestSliderChange('wipe', pct),
      getWipeRequested: () => this.#wipeHeld ?? this.#state.wipe,
      getWipeContextToken: () => this.#wipeContextToken,
    });
  }

  // ---------- Lifecycle ----------

  public connectedCallback(): void {
    this.#warnIfForeignRealm();
    attachComponentStyles(this.#shadow, this);
    if (!this.#connected) {
      this.#connected = true;
      this.#upgradeProperties();
      this.#syncAttributesToState();
      this.#slot.addEventListener('slotchange', this.#handleSlotChange);
    }

    this.#setupObservers();
    this.#watchReducedMotion(true);
    if (this.#programmaticImages === null) {
      this.#syncFromSlot(false);
      // A result held for a drag was dropped at disconnect: measure again
      if (this.#state.mode === 'difference') this.#invalidateAndScheduleDiffMetrics(true);
    } else {
      // Inspections a disconnect interrupted restart in this epoch
      this.#inspectAnimationsForDataset();
      this.#invalidateAndScheduleDiffMetrics(true);
      this.#render();
    }
    this.#regionHost.connected();
  }

  public adoptedCallback(): void {
    // Panels left in the old document give their regions back first
    this.#regionHost.adopted();
    this.#warnIfForeignRealm();
    attachComponentStyles(this.#shadow, this);
    this.#render();
  }

  /**
   * Listeners, observers and timers belong to the realm (window) whose module created this element
   * and stop running once that window's document is no longer fully active (e.g. its <iframe> is
   * removed). Moving the element into another window is therefore not supported: warn once per
   * destination document so authors create a new element in that window instead.
   */
  #warnIfForeignRealm(): void {
    const doc = this.ownerDocument;
    const destWin = doc.defaultView;
    if (!destWin || (destWin as unknown) === (globalThis as unknown)) return;
    // Same class registered in the destination registry: same realm (e.g. test environments)
    if (destWin.customElements?.get(this.localName) === this.constructor) return;
    if (this.#realmWarningDoc === doc) return;
    this.#realmWarningDoc = doc;
    this.#dispatch('y11n-warning', {
      code: 'CROSS_REALM_ADOPTION',
      message:
        'Moved into a document from another window. This element keeps working only while its original window stays alive; create a new <y11n-image-compare> in the destination window instead.',
    } satisfies CompareWarningDetail);
  }

  public disconnectedCallback(): void {
    this.#stopBlink('teardown');
    this.#watchReducedMotion(false);
    this.#mutationObserver?.disconnect();
    this.#mutationObserver = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#pageResizeObserver?.disconnect();
    this.#pageResizeObserver = null;
    this.#pointer.resetInteractionState();
    this.#toolbar.closeShortcutsDialogOnDisconnect();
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
    // A deferred Wipe value (a rollback after Escape, or the last request) lands now: nothing is
    // shown while disconnected, and dropping it would strand an abandoned preview as the value
    if (this.#deferredSliderTimers.has('wipe') && this.#wipeHeld !== null && this.#state.mode === 'wipe') {
      this.#state.wipe = this.#wipeHeld;
      this.#reflectAttribute('wipe', String(this.#wipeHeld));
    }
    for (const key of [...this.#deferredSliderTimers.keys()]) this.#cancelDeferredSlider(key);
    this.#cancelDeferredPan();
    this.#advanceWorkEpoch();
    this.#regionHost.disconnected();
  }

  /**
   * Disconnect and controller disposal end all pending work: older timers and async completions
   * check the epoch. Unfinished source inspections are released so a reconnect restarts them.
   */
  #advanceWorkEpoch(): void {
    this.#workEpoch += 1;
    if (this.#diffTimer !== null) {
      clearTimeout(this.#diffTimer);
      this.#diffTimer = null;
    }
    this.#heldDiffOutcome = null;
    this.#heldDiffLive = null;
    const pendingGenerations = new Set([...this.#inflightInspections].map((k) => Number(k.split('|')[0])));
    for (const img of this.#state.images) {
      if (!pendingGenerations.has(img.generation)) continue;
      img.kindCheckedSrc = undefined;
      if (typeof img.authorAnimated !== 'boolean') img.animatedCheckedSrc = undefined;
    }
    this.#inflightInspections.clear();
  }

  public attributeChangedCallback(
    name: string,
    oldVal: string | null,
    newVal: string | null,
  ): void {
    if (name === 'id') {
      if (oldVal !== newVal) this.#regionHost.idChanged();
      return;
    }
    if (this.#reflectingAttribute) return;
    // An author write of the same `wipe` value still supersedes a queued gesture value or rollback
    if (oldVal === newVal && name !== 'wipe') return;
    // Attributes can remove the focused control (opt-outs, `modes`): if focus was inside and has
    // nowhere left once the new state is rendered, move it to the first usable control
    const hadFocus = this.#hasFocusInside();
    this.#applyAttribute(name, newVal);
    this.#render();
    this.#repairFocus(hadFocus);
    // Last, so a listener that moves focus (or changes attributes again) has the final say
    this.#flushPendingWarnings();
  }

  #flushPendingWarnings(): void {
    const pending = this.#pendingWarnings;
    this.#pendingWarnings = [];
    for (const detail of pending) this.#dispatch('y11n-warning', detail);
  }

  /** The focused element in the main shadow root or in a root hosting one of the regions */
  #getActiveElement(): Element | null {
    return this.#roots.getActiveElement();
  }

  /** Focus snapshot before a state change: whether focus is inside, and whether the stage is a Tab stop */
  #hasFocusInside(): { inside: boolean; stageTabStop: boolean } {
    return {
      inside: this.isConnected && this.#getActiveElement() !== null,
      stageTabStop: this.#renderer.getStageViewport().getAttribute('tabindex') === '0',
    };
  }

  /**
   * After a state change, focus that was inside the component must not end on <body>, in a hidden
   * part, or in a just-closed Help dialog (opt-outs, `modes` and mode changes can remove the
   * focused control or the stage's tab stop): move it to the first usable control.
   */
  #repairFocus(before: { inside: boolean; stageTabStop: boolean }): void {
    if (!before.inside || !this.isConnected) return;
    const active = this.#getActiveElement();
    if (active === null || active.closest('[hidden], dialog:not([open])') !== null) {
      this.#toolbar.focusFallback(active ?? undefined);
      return;
    }
    // A focused stage that just left the Tab order (tabindex -1) keeps focus only if nothing else
    // can take it (a stage the user clicked while already out of the Tab order is left alone)
    const stage = this.#renderer.getStageViewport();
    if (active === stage && before.stageTabStop && stage.getAttribute('tabindex') === '-1') {
      this.#toolbar.focusFallback();
    }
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
      ...(typeof img.authorAnimated === 'boolean' ? { animated: img.authorAnimated } : {}),
    }));
  }

  public set images(value: CompareImageInput[] | null) {
    if (value === null) {
      this.#programmaticImages = null;
      this.#syncFromSlot(false);
      return;
    }
    // Copy via explicit length loop to handle sparse arrays safely without throwing
    const copy: CompareImageInput[] = [];
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        if (i in value) {
          copy.push(value[i]!);
        }
      }
    }
    this.#programmaticImages = copy;
    this.#slotImageElements = [];
    this.#applyImages(this.#programmaticImages, false);
  }

  public get mode(): CompareMode {
    return this.#state.mode;
  }
  public set mode(value: CompareMode) {
    const parsed = this.#coerceMode(value);
    const prevMode = this.#state.mode;
    if (prevMode === parsed) {
      // A disallowed request falls back to the current mode: keep the attribute truthful
      if (this.hasAttribute('modes')) this.#reflectAttribute('mode', parsed);
      return;
    }
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    this.#cancelActiveWarpDrag();
    this.#state.mode = parsed;
    if (parsed !== 'side-by-side') {
      this.#state.keyboardCrosshairActive = false;
      this.#state.crosshairWorld = null;
    }
    this.#reconcileOnLeaveToggle(prevMode, parsed);
    this.#reconcileOnEnterTogglePair();
    this.#syncSequenceSelectionToFade(false);
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('mode', parsed);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public get fit(): FitMode {
    return this.#state.fit;
  }
  public set fit(value: FitMode) {
    const parsed = parseFit(value);
    if (this.#state.fit === parsed) return;
    // Alignment changes stop Blink with its paced hand-back (they do not replace the frame)
    this.#stopBlink('stop');
    if (parsed !== 'warp') {
      this.#cancelActiveWarpDrag();
    }
    this.#endGeometryPin();
    this.#state.fit = parsed;
    if (parsed === 'warp') {
      this.#ensureVisibleWarpTarget();
    }
    this.#reclampPan();
    this.#reflectAttribute('fit', parsed);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public get fitReference(): FitReference {
    return this.#state.fitReference;
  }
  public set fitReference(value: FitReference) {
    const parsed = parseFitReference(value);
    if (this.#state.fitReference === parsed) return;
    this.#stopBlink('stop');
    this.#endGeometryPin();
    this.#state.fitReference = parsed;
    this.#reclampPan();
    this.#reflectAttribute('fit-reference', parsed);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public get anchor(): AnchorPoint {
    return this.#state.anchor;
  }
  public set anchor(value: AnchorPoint) {
    const parsed = parseAnchor(value);
    if (this.#state.anchor === parsed) return;
    this.#stopBlink('stop');
    this.#state.anchor = parsed;
    this.#reclampPan();
    this.#reflectAttribute('anchor', parsed);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public get zoom(): number {
    return this.#state.isFit ? 0 : this.#state.zoom;
  }
  public set zoom(value: number) {
    const parsed = parseZoom(value);
    this.#state.zoom = parsed.zoom;
    this.#state.isFit = parsed.isFit;
    this.#reclampPan();
    this.#reflectAttribute('zoom', parsed.isFit ? '0' : String(parsed.zoom));
    this.#render();
  }

  public get fade(): number {
    return this.#state.fade;
  }
  public set fade(value: number) {
    const parsed = Math.round(parseNumberClamped(value, 50, 0, 100));
    this.#cancelDeferredSlider('fade');
    this.#state.fade = parsed;
    this.#syncSequenceSelectionToFade(false);
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('fade', String(parsed));
    this.#render();
  }

  /**
   * Opt-in (`measure-diff`): publish every settled Difference measurement as `y11n-diff-change`.
   * Nothing is measured outside Difference.
   */
  public get measureDiff(): boolean {
    return this.#measureDiff;
  }
  public set measureDiff(value: boolean) {
    // `measure-diff="false"` is off: turning on must replace it, not keep it
    if (value) this.setAttribute('measure-diff', '');
    else this.removeAttribute('measure-diff');
  }

  /** The latest `y11n-diff-change` detail (frozen), or null before the first or while off */
  public get diffSummary(): DiffChangeDetail | null {
    return this.#diffPublication.summary;
  }

  /** Wipe divider position: a percentage (1–99) of the stage width, Base on the left */
  public get wipe(): number {
    return this.#state.wipe;
  }
  public set wipe(value: number) {
    const parsed = parseWipe(value);
    if (this.getAttribute('wipe') === String(parsed)) {
      this.#applyWipeFromAuthor(parsed);
      this.#render();
      return;
    }
    this.setAttribute('wipe', String(parsed));
  }

  public get onionOpacity(): number {
    return this.#state.onionOpacity;
  }
  public set onionOpacity(value: number) {
    const parsed = Math.round(parseNumberClamped(value, 50, 0, 100));
    this.#cancelDeferredSlider('onion');
    this.#state.onionOpacity = parsed;
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('onion-opacity', String(parsed));
    this.#render();
  }

  /**
   * Opt-in WCAG 2.3.1 flash limiter. When on, abrupt high-contrast changes are limited to 4 per
   * second: toggles over budget are skipped, slider and pan input is delayed. Off by default.
   */
  public get flashGuard(): boolean {
    return this.#flashGuard;
  }
  public set flashGuard(value: boolean) {
    if (value) this.setAttribute('flash-guard', '');
    else this.removeAttribute('flash-guard');
  }

  /**
   * Modes the user can switch between (`modes` attribute), in the order given. Every mode when
   * unset. Assign an array or a space-separated string; `null` allows every mode again.
   */
  public get modes(): CompareMode[] {
    return [...this.#state.allowedModes];
  }
  public set modes(value: readonly CompareMode[] | string | null) {
    if (value === null || value === undefined) {
      this.removeAttribute('modes');
      return;
    }
    this.setAttribute('modes', typeof value === 'string' ? value : value.join(' '));
  }

  /** Features the author turned off with `no-<feature>` attributes or `barebones` */
  public get disabledFeatures(): CompareFeature[] {
    return FEATURES.filter((f) => this.#state.disabledFeatures.has(f));
  }

  public get diffGain(): number {
    return this.#state.diffGain;
  }
  public set diffGain(value: number) {
    const parsed = Math.round(parseNumberClamped(value, 1, 1, 10));
    this.#cancelDeferredSlider('gain');
    this.#state.diffGain = parsed;
    this.#reflectAttribute('diff-gain', String(parsed));
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public get activeIndex(): number {
    return this.#state.activeIndex;
  }
  public set activeIndex(value: number) {
    const num = Number(value);
    if (this.#state.images.length < 2) {
      this.#requestedActiveIndex = Number.isFinite(num) ? num : undefined;
      return;
    }
    this.#blinkErrorReason = null;
    this.#applyProgrammaticActiveIndex(num);
    this.#render();
  }

  public get compareIndex(): number {
    return this.#state.compareIndex;
  }
  public set compareIndex(value: number) {
    const num = Number(value);
    if (this.#state.images.length < 2) {
      this.#requestedCompareIndex = Number.isFinite(num) ? num : undefined;
      return;
    }
    this.#blinkErrorReason = null;
    this.#applyProgrammaticCompareIndex(num);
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

  /** `auto` (default) sizes to content; `fill` fills the box its container gives it */
  public get layout(): LayoutMode {
    return this.#state.layout ?? 'auto';
  }
  public set layout(value: LayoutMode) {
    const parsed = parseLayout(value);
    this.#reflectAttribute('layout', parsed);
    this.#applyLayout(parsed);
    this.#render();
  }

  /**
   * Where Transform & Align sits: `auto` (default) docks it at the inline end on wide containers;
   * `end` / `start` dock it at that side from 520px; `bottom` always stacks it below the stage
   */
  public get inspectorPlacement(): InspectorPlacement {
    return this.#inspectorPlacement;
  }
  public set inspectorPlacement(value: InspectorPlacement) {
    const parsed = parseInspectorPlacement(value);
    this.#reflectAttribute('inspector-placement', parsed);
    this.#applyInspectorPlacement(parsed);
    this.#render();
  }

  /** Regions currently hosted by a `<y11n-compare-panel>` */
  public get detachedRegions(): PanelRegion[] {
    return this.#regionHost.detachedRegions;
  }

  /**
   * Panels carry over the `--y11n-*` values set on this element (or between it and their common
   * ancestor). Changes on the element itself, `<html>` / `<body>` and colour-scheme / contrast
   * preferences are followed automatically; call this after any other change that restyles it.
   */
  public refreshPanelStyles(): void {
    this.#regionHost.refreshStyles();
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

  public get diffDescription(): string {
    return this.#state.diffDescription;
  }
  public set diffDescription(value: string) {
    const clean = value?.trim() ?? '';
    this.#state.diffDescription = clean;
    this.#reflectAttribute('diff-description', clean);
    this.#republishDiffStatusIfNeeded();
    this.#render();
  }

  public get diffDescriptions(): Record<string, string> {
    return { ...this.#state.diffDescriptions };
  }
  public set diffDescriptions(value: Record<string, string> | null) {
    const next: Record<string, string> = {};
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (typeof v === 'string' && v.trim()) {
          next[k] = v.trim();
        }
      }
    }
    this.#state.diffDescriptions = next;
    this.#republishDiffStatusIfNeeded();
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
    this.#stopBlink('stop');
    this.#state.offsets = {};
    this.#state.offsetError = null;
    this.#state.anchor = 'center';
    this.#reflectAttribute('anchor', 'center');
    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public resetWarp(index?: number): void {
    this.#stopBlink('stop');
    this.#cancelActiveWarpDrag();
    this.#state.warpError = null;
    if (index !== undefined) {
      delete this.#state.warps[index];
    } else {
      this.#state.warps = {};
    }
    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public zoomIn(): void {
    const current = this.#renderer.getEffectiveScale(this.#state);
    // Keep interactive zoom within [MIN_ZOOM, MAX_ZOOM] with 4-decimal precision matching parseZoom()
    const next = Math.max(MIN_ZOOM, current * ZOOM_FACTOR);
    this.#state.zoom = Number(clamp(next, MIN_ZOOM, MAX_ZOOM).toFixed(4));
    this.#state.isFit = false;
    this.#reclampPan();
    this.#reflectAttribute('zoom', String(this.#state.zoom));
    this.#render();
  }

  public zoomOut(): void {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const fitScale = this.#renderer.getFitScale(this.#state, ref);
    const current = this.#renderer.getEffectiveScale(this.#state);
    const next = current / ZOOM_FACTOR;
    // When Fit is smaller than MIN_ZOOM (e.g. 8000x6000 in 320px), stay in/enter Fit so emitted zoom is always restorable
    if (fitScale < MIN_ZOOM && next < MIN_ZOOM) {
      this.zoomToFit();
      return;
    }
    this.#state.zoom = Number(clamp(next, MIN_ZOOM, MAX_ZOOM).toFixed(4));
    this.#state.isFit = false;
    this.#reclampPan();
    this.#reflectAttribute('zoom', String(this.#state.zoom));
    this.#render();
  }

  public zoomToFit(): void {
    this.#state.zoom = 0;
    this.#state.isFit = true;
    this.#state.panX = 0;
    this.#state.panY = 0;
    this.#reflectAttribute('zoom', '0');
    this.#render();
  }

  public zoomToActual(): void {
    this.#state.zoom = 1;
    this.#state.isFit = false;
    this.#reclampPan();
    this.#reflectAttribute('zoom', '1');
    this.#render();
  }

  public nextImage(): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    this.#stepActiveIndex(1);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  public prevImage(): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    this.#stepActiveIndex(-1);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
  }

  /**
   * Flip: exchange Base and Compare in place, keeping the alignment. Offered in pair views (Side-by-
   * Side, Wipe, Difference, and Toggle, Fade and Onion in their effective pair scope); a no-op
   * elsewhere. Emits one `y11n-selection-change` and shares the flash guard's budget.
   */
  public swapPair(): void {
    this.#flip(false);
  }

  /** The Base and Compare roles of the current pair view (Toggle: Pair A and Pair B) */
  #pairRoles(): { base: number; compare: number } {
    const st = this.#state;
    if (st.mode === 'toggle') {
      const base = st.referenceIndex;
      // With exactly two images the roles are the two distinct images, whatever is displayed
      const compare = st.images.length === 2 ? (base === 0 ? 1 : 0) : st.compareIndex;
      return { base, compare };
    }
    return { base: st.activeIndex, compare: st.compareIndex };
  }

  /** Returns whether the swap happened */
  #flip(fromUser: boolean): boolean {
    const st = this.#state;
    if (!isPairView(st)) return false;
    this.#blinkErrorReason = null;
    const { base, compare } = this.#pairRoles();
    if (base === compare) return false;
    // Rejected by the flash budget: nothing changes, queued writes stay queued
    if (!this.#guardFrameReplacement()) return false;
    // Role-only in Toggle: a pending restoration is kept
    this.#stopBlink('role');
    // Accepted: an older deferred mirror value must not land in the old orientation
    this.#cancelDeferredSlider('fade');
    this.#cancelDeferredSlider('onion');
    // The geometry reference stays where it is (pinned), whatever the roles become
    const geometry = geometryReferenceIndex(st);
    if (st.mode === 'toggle') {
      st.referenceIndex = compare;
      st.compareIndex = base;
      // The displayed image does not change; only its role does
    } else {
      st.activeIndex = compare;
      st.compareIndex = base;
      st.referenceIndex = st.activeIndex;
      if (st.mode === 'fade') {
        st.fade = 100 - st.fade;
        this.#reflectAttribute('fade', String(st.fade));
      } else if (st.mode === 'onion-skin') {
        st.onionOpacity = 100 - st.onionOpacity;
        this.#reflectAttribute('onion-opacity', String(st.onionOpacity));
      } else if (st.mode === 'side-by-side') {
        this.#renderer.swapPanes(base, compare);
      }
    }
    st.geometryPin = geometry === st.referenceIndex ? null : geometry;
    this.#ensureVisibleWarpTarget();
    this.#reflectAttribute('active-index', String(st.activeIndex));
    this.#reflectAttribute('compare-index', String(st.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
    const version = this.#datasetVersion;
    this.#render();
    // A listener (e.g. of the `stale` publication) replaced the inputs or the roles: this Flip lost
    const after = this.#pairRoles();
    if (this.#datasetVersion !== version || after.base !== compare || after.compare !== base) return true;
    this.#emitSelectionChange();
    if (fromUser) {
      const roles = this.#pairRoles();
      const a = st.images[roles.base]?.label ?? 'Base';
      const b = st.images[roles.compare]?.label ?? 'Compare';
      this.#announce(`Swapped: Base is now ${a}, Compare is now ${b}`);
    }
    return true;
  }

  /**
   * Renders, and reports whether this transaction still owns the state afterwards: a listener of a
   * publication during render (e.g. `stale`) may have replaced the images, and then the caller must
   * not report or announce its superseded change
   */
  #renderOwned(): boolean {
    const before = this.#committedKey();
    this.#render();
    return this.#committedKey() === before;
  }

  /** The committed comparison state a transaction reports: images, selection, mode and alignment */
  #committedKey(): string {
    const st = this.#state;
    return JSON.stringify([
      this.#datasetVersion,
      st.mode,
      st.activeIndex,
      st.compareIndex,
      st.referenceIndex,
      st.fit,
      st.fitReference,
      st.anchor,
      st.offsets,
      st.warps,
    ]);
  }

  #selectionKey(): string {
    return this.#committedKey();
  }

  /** Two-image Toggle: Compare is always the image that is not Base, whichever is displayed */
  #normalizeTwoImageToggle(): void {
    const st = this.#state;
    if (st.mode !== 'toggle' || st.images.length !== 2) return;
    const compare = st.referenceIndex === 0 ? 1 : 0;
    if (st.compareIndex === compare) return;
    st.compareIndex = compare;
    this.#reflectAttribute('compare-index', String(compare));
  }

  /** A real Base change, a fit or reference change, or new sources re-resolve the geometry reference */
  #endGeometryPin(): void {
    this.#state.geometryPin = null;
  }

  // ---------- Internal Helpers ----------

  #upgradeProperties(): void {
    const props = [
      'images',
      'modes',
      'mode',
      'fit',
      'fitReference',
      'anchor',
      'zoom',
      'fade',
      'wipe',
      'onionOpacity',
      'diffGain',
      'measureDiff',
      'activeIndex',
      'compareIndex',
      'theme',
      'layout',
      'inspectorPlacement',
      'accessibleLabel',
      'diffDescription',
      'diffDescriptions',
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
    this.#flushPendingWarnings();
  }

  #applyAttribute(name: string, value: string | null): void {
    switch (name) {
      case 'mode': {
        // During upgrade `mode` can run before `modes`: read the allowlist from the attribute
        this.#state.allowedModes = parseModes(this.getAttribute('modes')).modes;
        // Unknown names fall back like unlisted ones (first allowed mode; Side-by-Side by default)
        const requested = parseMode(value);
        const parsed = this.#coerceMode(value ?? requested);
        this.#applyModeFromAuthor(parsed);
        // A mode outside `modes` (or an unknown name, while `modes` is set) falls back to an
        // allowed one: keep the attribute truthful
        if (parsed !== requested || (this.hasAttribute('modes') && value !== null && value !== parsed)) {
          this.#reflectAttribute('mode', parsed);
        }
        break;
      }
      case 'modes': {
        const { modes, unknown } = parseModes(value);
        this.#state.allowedModes = modes;
        // During upgrade `modes` can run before `mode`: honor the author's `mode` attribute, not
        // the default state, so attribute order never changes the starting mode
        const requested = this.hasAttribute('mode')
          ? parseMode(this.getAttribute('mode'))
          : this.#state.mode;
        const next = this.#coerceMode(this.getAttribute('mode') ?? this.#state.mode);
        if (next !== this.#state.mode) this.#applyModeFromAuthor(next);
        const rawMode = this.getAttribute('mode');
        if (next !== requested || (rawMode !== null && rawMode !== next)) {
          this.#reflectAttribute('mode', next);
        }
        // Warn after the mode settles, rendering and focus repair (queued), so listeners see the
        // final state. Connecting re-applies attributes: warn once per value (recorded before
        // dispatch, in case a listener sets `modes` again).
        const warnKey = unknown.length > 0 ? value : null;
        const shouldWarn = warnKey !== null && warnKey !== this.#lastModesWarning;
        this.#lastModesWarning = warnKey;
        if (shouldWarn) {
          this.#pendingWarnings.push({
            code: 'INVALID_MODES',
            message: `Ignored unknown mode${unknown.length === 1 ? '' : 's'} in "modes": ${unknown.join(', ')}.`,
          });
        }
        break;
      }
      case 'fit': {
        this.#stopBlink('stop');
        const parsedFit = parseFit(value);
        if (parsedFit !== 'warp') {
          this.#cancelActiveWarpDrag();
        }
        if (parsedFit !== this.#state.fit) this.#endGeometryPin();
        this.#state.fit = parsedFit;
        if (this.#state.fit === 'warp') {
          this.#ensureVisibleWarpTarget();
        }
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        break;
      }
      case 'fit-reference':
        this.#stopBlink('stop');
        if (parseFitReference(value) !== this.#state.fitReference) this.#endGeometryPin();
        this.#state.fitReference = parseFitReference(value);
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        break;
      case 'anchor':
        this.#stopBlink('stop');
        this.#state.anchor = parseAnchor(value);
        this.#reclampPan();
        this.#invalidateAndScheduleDiffMetrics();
        break;
      case 'zoom': {
        const parsed = parseZoom(value);
        this.#state.zoom = parsed.zoom;
        this.#state.isFit = parsed.isFit;
        this.#reclampPan();
        break;
      }
      case 'fade':
        this.#cancelDeferredSlider('fade');
        this.#state.fade = Math.round(parseNumberClamped(value, 50, 0, 100));
        this.#syncSequenceSelectionToFade(false);
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        break;
      case 'wipe': {
        const parsed = parseWipe(value);
        this.#applyWipeFromAuthor(parsed);
        // Reflect the normalized value (`wipe="150"` reads back 99); removal means the default
        if (value !== null && value !== String(parsed)) this.#reflectAttribute('wipe', String(parsed));
        break;
      }
      case 'onion-opacity':
        this.#cancelDeferredSlider('onion');
        this.#state.onionOpacity = Math.round(parseNumberClamped(value, 50, 0, 100));
        this.#ensureVisibleWarpTarget();
        this.#reclampPan();
        break;
      case 'diff-gain':
        this.#cancelDeferredSlider('gain');
        this.#state.diffGain = Math.round(parseNumberClamped(value, 1, 1, 10));
        this.#invalidateAndScheduleDiffMetrics();
        break;
      case 'active-index': {
        const num = Number(value ?? 0);
        if (this.#state.images.length < 2) {
          this.#requestedActiveIndex = Number.isFinite(num) ? num : undefined;
        } else {
          this.#applyProgrammaticActiveIndex(num);
        }
        break;
      }
      case 'compare-index': {
        const num = Number(value ?? 1);
        if (this.#state.images.length < 2) {
          this.#requestedCompareIndex = Number.isFinite(num) ? num : undefined;
        } else {
          this.#applyProgrammaticCompareIndex(num);
        }
        break;
      }
      case 'theme':
        this.#state.theme = parseTheme(value);
        break;
      case 'layout':
        this.#applyLayout(parseLayout(value));
        break;
      case 'inspector-placement':
        this.#applyInspectorPlacement(parseInspectorPlacement(value));
        break;
      case 'label':
        this.#state.accessibleLabel = value?.trim() || 'Image comparison';
        break;
      case 'measure-diff': {
        const on = value !== null && value !== 'false';
        if (on === this.#measureDiff) break;
        this.#measureDiff = on;
        if (on) this.#enableDiffPublication();
        else {
          this.#diffEnablePending = false;
          this.#publishDiff({ type: 'disable' });
        }
        break;
      }
      case 'flash-guard':
        this.#flashGuard = value !== null && value !== 'false';
        if (!this.#flashGuard) {
          // Start from a clean budget if it is turned on again later
          this.#flashTransitionTimestamps = [];
          this.#continuousDirections.clear();
        }
        break;
      case 'barebones':
      case 'no-toolbar':
      case 'no-mode-switcher':
      case 'no-controls':
      case 'no-inspector':
      case 'no-status-bar':
      case 'no-labels':
      case 'no-help':
      case 'no-zoom':
      case 'no-pan':
      case 'no-shortcuts':
      case 'no-crosshair':
        this.#syncDisabledFeatures();
        break;
      case 'diff-description':
        this.#state.diffDescription = value?.trim() ?? '';
        this.#republishDiffStatusIfNeeded();
        break;
      case 'style-href':
      case 'nonce':
      case 'style-nonce':
        attachComponentStyles(this.#shadow, this);
        for (const root of this.#roots.hosted) attachComponentStyles(root, this);
        break;
    }
  }

  /**
   * An author write applies at once and supersedes any queued gesture value or rollback, and ends
   * the active grip drag (a later Escape or release cannot restore the pre-write value).
   */
  #applyWipeFromAuthor(value: number): void {
    this.#cancelDeferredSlider('wipe');
    // A press already on the stage must not land after (and over) the author's value
    this.#wipeContextToken += 1;
    this.#pointer.endWipeGestureSilently();
    this.#wipeGestureStart = null;
    this.#state.wipe = value;
  }

  /**
   * The author's Difference description when `no-controls` hides the on-screen breakdown that
   * normally shows it (the status region carries it instead), else ''
   */
  #hiddenAuthorDiffText(prefix = ''): string {
    if (isFeatureOn(this.#state, 'controls')) return '';
    const text = resolvePairDiffDescription(this.#state);
    return text ? `${prefix}${text}` : '';
  }

  /** Re-announce the Difference status when the text it carries depends on what just changed */
  #republishDiffStatusIfNeeded(): void {
    if (this.#state.mode === 'difference' && !isFeatureOn(this.#state, 'controls')) {
      this.#invalidateAndScheduleDiffMetrics(true);
    }
  }

  /** `mode` if the `modes` attribute allows it, else the first allowed mode */
  #coerceMode(mode: string | null): CompareMode {
    const allowed = this.#state.allowedModes;
    return allowed.includes(mode as CompareMode) ? (mode as CompareMode) : allowed[0]!;
  }

  /** Mode change requested by the author (attribute); no event, no flash budget */
  #applyModeFromAuthor(next: CompareMode): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    const prevMode = this.#state.mode;
    if (prevMode !== next) {
      this.#cancelActiveWarpDrag();
    }
    this.#state.mode = next;
    if (next !== 'side-by-side') {
      this.#state.keyboardCrosshairActive = false;
      this.#state.crosshairWorld = null;
    }
    this.#reconcileOnLeaveToggle(prevMode, next);
    this.#reconcileOnEnterTogglePair();
    this.#syncSequenceSelectionToFade(false);
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();
  }

  #isBooleanAttributeOn(name: string): boolean {
    const value = this.getAttribute(name);
    return value !== null && value !== 'false';
  }

  /** Recomputes the author's feature opt-outs (`barebones` turns every feature off) */
  #syncDisabledFeatures(): void {
    const all = this.#isBooleanAttributeOn('barebones');
    const disabled = new Set<CompareFeature>();
    for (const feature of FEATURES) {
      if (all || this.#isBooleanAttributeOn(`no-${feature}`)) disabled.add(feature);
    }
    const prev = this.#state.disabledFeatures;
    this.#state.disabledFeatures = disabled;

    // A gesture already in progress must not keep panning, zooming or warping past an opt-out
    if ((['pan', 'zoom', 'inspector'] as const).some((f) => prev.has(f) !== disabled.has(f))) {
      this.#pointer.resetInteractionState();
    }
    // The Play/Pause control lives in the toolbar: without it, animations must not keep playing
    if (!isFeatureOn(this.#state, 'toolbar')) {
      this.#state.animationsPlaying = false;
      // Help hides its shortcuts switch without the toolbar (see ToolbarController): don't leave
      // the user's earlier "off" stuck with no way to turn it back on
      this.#state.shortcutsEnabled = true;
    }
    // The status region carries the author's Difference description only while controls are off
    if (prev.has('controls') !== disabled.has('controls') && this.#state.mode === 'difference') {
      this.#invalidateAndScheduleDiffMetrics(true);
    }

    if (!isFeatureOn(this.#state, 'crosshair')) {
      this.#state.keyboardCrosshairActive = false;
      this.#state.crosshairWorld = null;
    }
    if (!isFeatureOn(this.#state, 'pan')) this.#cancelDeferredPan();
    // Blink is unavailable without controls
    if (!isFeatureOn(this.#state, 'controls')) this.#stopBlink('stop');
    // Hidden sliders must not commit a value the flash guard deferred. Wipe stays: its divider is
    // on the stage and remains its own control under `no-controls`.
    if (!isFeatureOn(this.#state, 'controls')) {
      for (const key of [...this.#deferredSliderTimers.keys()]) {
        if (key !== 'wipe') this.#cancelDeferredSlider(key);
      }
    }
    if (!isFeatureOn(this.#state, 'help')) this.#toolbar.closeShortcutsDialog(false);
    if (!inspectorAvailable(this.#state)) this.#state.inspectorOpen = false;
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
          this.#scheduleSlotSync();
        }
      });
      this.#mutationObserver.observe(this, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'src',
          'alt',
          'srcset',
          'sizes',
          'crossorigin',
          'referrerpolicy',
          'data-label',
          'data-animated',
        ],
      });
    }

    if (typeof ResizeObserver !== 'undefined' && !this.#resizeObserver) {
      this.#resizeObserver = new ResizeObserver(() => {
        // A host resize is one of the Fit bar's scroll-check triggers in fill
        if (this.#state.layout === 'fill') this.#ancestorCanScroll = this.#computeAncestorCanScroll();
        this.#reclampPan();
        this.#render();
      });
      this.#resizeObserver.observe(this.#renderer.getStageShell());
    }
    this.#syncLayoutObservers();
  }

  readonly #handleSlotChange = (): void => {
    if (this.#programmaticImages === null) {
      this.#scheduleSlotSync();
    }
  };

  #scheduleSlotSync(): void {
    if (this.#slotSyncScheduled) return;
    this.#slotSyncScheduled = true;
    queueMicrotask(() => {
      this.#slotSyncScheduled = false;
      if (this.#programmaticImages === null && this.isConnected) {
        this.#syncFromSlot(false);
      }
    });
  }

  #syncFromSlot(fromUser: boolean): void {
    const assigned = this.#slot.assignedElements({ flatten: true });
    const inputs: CompareImageInput[] = [];
    const slotImgs: HTMLImageElement[] = [];
    let droppedSourceless = 0;

    const pushIfValid = (img: HTMLImageElement, caption?: string) => {
      const input = this.#extractImageInput(img, caption);
      // Filter sourceless <img> nodes in lockstep with inputs so slotImageElements[i] matches state.images[i] 1:1
      const hasSource =
        (typeof input.src === 'string' && input.src.trim() !== '') ||
        (typeof input.srcset === 'string' && input.srcset.trim() !== '');
      if (hasSource) {
        inputs.push(input);
        slotImgs.push(img);
      } else {
        droppedSourceless++;
      }
    };

    for (const el of assigned) {
      if (isHtmlImageElement(el)) {
        pushIfValid(el);
      } else if (el.localName === 'figure') {
        const img = el.querySelector('img');
        if (img && isHtmlImageElement(img)) {
          const caption = el.querySelector('figcaption')?.textContent?.trim();
          pushIfValid(img, caption);
        }
      }
    }

    this.#slotImageElements = slotImgs.slice(0, MAX_IMAGES);
    this.#applyImages(inputs, fromUser, droppedSourceless);
  }

  #extractImageInput(img: HTMLImageElement, caption?: string): CompareImageInput {
    const attrSrc = img.getAttribute('src') ?? '';
    const attrSrcset = img.getAttribute('srcset') ?? undefined;
    const attrSizes = img.getAttribute('sizes') ?? undefined;
    let src = attrSrc;
    let srcset = attrSrcset;
    let sizes = attrSizes;
    const override = this.#slotRetryOverrides.get(img);
    if (override) {
      if (
        attrSrc === override.originalSrc &&
        attrSrcset === override.originalSrcset &&
        attrSizes === override.originalSizes
      ) {
        src = override.overrideSrc;
        srcset = override.overrideSrcset;
        sizes = override.overrideSizes;
      } else {
        this.#slotRetryOverrides.delete(img);
      }
    }
    const alt = img.getAttribute('alt') ?? '';
    const dataLabel = img.getAttribute('data-label')?.trim();
    const label = dataLabel || caption || alt || undefined;
    const dataAnimated = img.getAttribute('data-animated')?.trim().toLowerCase();
    return {
      src,
      alt,
      label,
      srcset,
      sizes,
      crossorigin: img.getAttribute('crossorigin') ?? undefined,
      referrerpolicy: img.getAttribute('referrerpolicy') ?? undefined,
      ...(dataAnimated === 'true' || dataAnimated === 'false'
        ? { animated: dataAnimated === 'true' }
        : {}),
    };
  }

  #applyProgrammaticActiveIndex(num: number): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    const count = this.#state.images.length;
    if (count < 2 || !Number.isFinite(num)) return;
    const clamped = clamp(Math.trunc(num), 0, count - 1);
    if (this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence' && count > 2) {
      // Same sequence-selection rule as slider/shortcut/stepping: show that stop, keep the reference
      const targetFade = Math.round((clamped / (count - 1)) * 100);
      this.#state.fade = targetFade;
      this.#state.activeIndex = clamped;
      if (this.#state.compareIndex === clamped) {
        this.#state.compareIndex = (clamped + 1) % count;
      }
      this.#reflectAttribute('fade', String(targetFade));
    } else if (this.#state.mode === 'toggle' && (this.#state.toggleScope === 'pair' || count === 2)) {
      if (count === 2) this.#normalizeTwoImageToggle();
      if (clamped === this.#state.referenceIndex || clamped === this.#state.compareIndex) {
        // Selects what is displayed, not Base: the geometry pin stays
        this.#state.activeIndex = clamped;
      } else {
        this.#endGeometryPin();
        this.#state.referenceIndex = clamped;
        this.#state.activeIndex = clamped;
      }
    } else {
      if (this.#state.mode !== 'toggle' && clamped !== this.#state.activeIndex) this.#endGeometryPin();
      reconcileSelection(this.#state, clamped, undefined);
      if (this.#state.mode !== 'toggle') {
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    }
    this.#normalizeTwoImageToggle();
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
  }

  #applyProgrammaticCompareIndex(num: number): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    const count = this.#state.images.length;
    if (count < 2 || !Number.isFinite(num)) return;
    const clamped = clamp(Math.trunc(num), 0, count - 1);
    if (this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence' && count > 2) {
      // Sequence displays the stop selected by activeIndex: a compare endpoint never moves the
      // displayed stop or the alignment reference (an endpoint equal to the shown stop is ignored)
      if (clamped !== this.#state.activeIndex) this.#state.compareIndex = clamped;
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      this.#invalidateAndScheduleDiffMetrics();
      return;
    }
    if (this.#state.mode === 'toggle' && (this.#state.toggleScope === 'pair' || count === 2)) {
      if (count === 2) this.#normalizeTwoImageToggle();
      const prevB = this.#state.compareIndex;
      if (clamped === this.#state.referenceIndex) {
        // Base becomes the old Compare: a real Base change
        this.#endGeometryPin();
        this.#state.referenceIndex = prevB;
      }
      this.#state.compareIndex = clamped;
      if (
        this.#state.activeIndex !== this.#state.referenceIndex &&
        this.#state.activeIndex !== this.#state.compareIndex
      ) {
        this.#state.activeIndex = this.#state.compareIndex;
      }
    } else {
      const baseBefore = this.#state.activeIndex;
      reconcileSelection(this.#state, undefined, clamped);
      if (this.#state.mode !== 'toggle' && this.#state.activeIndex !== baseBefore) this.#endGeometryPin();
      if (this.#state.mode !== 'toggle') {
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    }
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
  }

  #applyImages(
    inputs: readonly CompareImageInput[],
    _fromUser: boolean,
    extraDroppedInvalid = 0,
  ): void {
    const version = ++this.#datasetVersion;
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    // Readback results are scoped to the current dataset; never retain history across replacements
    this.#diffReadbackCache.clear();
    const prevImages = this.#state.images;
    const prevClamped = this.#state.clampedCount;
    const prevCount = this.#state.totalSuppliedCount;

    const resolved = resolveImages(inputs, prevImages);
    // Index-based memories refer to specific images: drop them when the sources change
    if (
      prevImages.length !== resolved.images.length ||
      prevImages.some((p, i) => p.sourceIdentityKey !== resolved.images[i]?.sourceIdentityKey)
    ) {
      this.#savedTogglePairB = null;
      // New sources: the geometry reference re-resolves and panes return to image order
      this.#endGeometryPin();
      this.#renderer.resetPaneOrder();
      // Play consent was given for the previous images: new sources start paused (WCAG 2.2.2);
      // metadata-only edits (same sources) keep playing
      this.#state.animationsPlaying = false;
    }

    // Keep an active warp drag intact on metadata-only edits to the same source target;
    // otherwise roll back uncommitted preview geometry cleanly before mutating state (WCAG 2.5.2)
    if (this.#warpDragSnapshot || this.#pointer.isDraggingWarp()) {
      const snap = this.#warpDragSnapshot;
      const sameTargetPreserved =
        snap !== null &&
        resolved.images.length >= 2 &&
        resolved.images[snap.targetIndex]?.sourceIdentityKey === snap.sourceIdentityKey;
      if (!sameTargetPreserved) {
        this.#cancelActiveWarpDrag();
      }
    }

    this.#state.images = resolved.images;
    this.#state.totalSuppliedCount = resolved.totalSuppliedCount;
    this.#state.clampedCount = resolved.clampedCount;
    this.#inspectAnimationsForDataset();

    // Prune stale per-image offsets, warps, undo snapshots, and onion visibility when source identity changes
    for (let i = 0; i < resolved.images.length; i++) {
      const prev = prevImages[i];
      const next = resolved.images[i]!;
      if (!prev || prev.sourceIdentityKey !== next.sourceIdentityKey) {
        delete this.#state.offsets[i];
        delete this.#state.warps[i];
        delete this.#state.onionLayerVisibility[i];
        delete this.#warpUndoSnapshots[i];
      }
    }
    for (const key of Object.keys(this.#state.offsets)) {
      if (Number(key) >= resolved.images.length) delete this.#state.offsets[Number(key)];
    }
    for (const key of Object.keys(this.#state.warps)) {
      if (Number(key) >= resolved.images.length) delete this.#state.warps[Number(key)];
    }
    for (const key of Object.keys(this.#warpUndoSnapshots)) {
      if (Number(key) >= resolved.images.length) delete this.#warpUndoSnapshots[Number(key)];
    }
    for (const key of Object.keys(this.#state.onionLayerVisibility)) {
      if (Number(key) >= resolved.images.length) {
        delete this.#state.onionLayerVisibility[Number(key)];
      }
    }

    if (resolved.images.length >= 2) {
      const reqActive = this.#requestedActiveIndex;
      const reqCompare = this.#requestedCompareIndex;
      this.#requestedActiveIndex = undefined;
      this.#requestedCompareIndex = undefined;
      if (
        this.#state.mode === 'toggle' &&
        this.#state.toggleScope === 'pair' &&
        reqActive === undefined &&
        reqCompare === undefined &&
        prevImages.length >= 2
      ) {
        // Reconcile Toggle Pair endpoints separately from activeIndex so metadata-only edits / reconnect preserve B
        const count = resolved.images.length;
        this.#state.referenceIndex = clamp(this.#state.referenceIndex, 0, count - 1);
        this.#state.compareIndex = clamp(this.#state.compareIndex, 0, count - 1);
        if (this.#state.referenceIndex === this.#state.compareIndex) {
          this.#state.compareIndex = (this.#state.referenceIndex + 1) % count;
        }
        if (
          this.#state.activeIndex !== this.#state.referenceIndex &&
          this.#state.activeIndex !== this.#state.compareIndex
        ) {
          this.#state.activeIndex = this.#state.referenceIndex;
        }
        this.#state.offsetTargetIndex = clamp(this.#state.offsetTargetIndex, 0, count - 1);
        this.#state.warpTargetIndex = clamp(this.#state.warpTargetIndex, 0, count - 1);
      } else {
        reconcileSelection(this.#state, reqActive, reqCompare);
        if (prevImages.length < 2) {
          this.#state.offsetTargetIndex = this.#state.compareIndex;
          this.#state.warpTargetIndex = this.#state.compareIndex;
        }
        // Metadata-only edits (same sources in the same slots) never move the alignment reference;
        // Fade Sequence navigation also keeps its reference independent of the displayed stop
        const sameSources =
          prevImages.length === this.#state.images.length &&
          prevImages.every((p, i) => p.sourceIdentityKey === this.#state.images[i]?.sourceIdentityKey);
        const isFadeSequence = this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence';
        if (sameSources || isFadeSequence) {
          this.#state.referenceIndex = clamp(this.#state.referenceIndex, 0, Math.max(0, this.#state.images.length - 1));
        } else if (this.#state.mode !== 'toggle' || reqActive !== undefined) {
          this.#state.referenceIndex = this.#state.activeIndex;
        }
        // Keep Toggle Pair invariant: activeIndex must be either Pair A (referenceIndex) or Pair B (compareIndex)
        if (
          this.#state.mode === 'toggle' &&
          this.#state.toggleScope === 'pair' &&
          this.#state.activeIndex !== this.#state.referenceIndex &&
          this.#state.activeIndex !== this.#state.compareIndex
        ) {
          this.#state.activeIndex = this.#state.referenceIndex;
        }
      }
      if (reqActive !== undefined || this.hasAttribute('active-index')) {
        this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      }
      if (reqCompare !== undefined || this.hasAttribute('compare-index')) {
        this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      }
    } else {
      reconcileSelection(this.#state);
      if (this.hasAttribute('active-index')) {
        this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      }
      if (this.hasAttribute('compare-index')) {
        this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      }
    }

    this.#normalizeTwoImageToggle();
    this.#ensureVisibleWarpTarget();
    this.#state.warpError = null;
    this.#state.offsetError = null;
    this.#reclampPan();
    // Relabelling changes no pixels, but the Difference status names the pair: re-measure it
    const relabelled =
      prevImages.length !== resolved.images.length ||
      prevImages.some((p, i) => p.label !== resolved.images[i]?.label);
    this.#invalidateAndScheduleDiffMetrics(relabelled);

    const totalDroppedInvalid = resolved.droppedInvalidCount + extraDroppedInvalid;
    if (totalDroppedInvalid > 0) {
      this.#dispatch('y11n-warning', {
        code: 'INVALID_IMAGE_INPUT',
        message: `Ignored ${totalDroppedInvalid} empty or invalid image entr${totalDroppedInvalid === 1 ? 'y' : 'ies'}.`,
      } satisfies CompareWarningDetail);
      if (this.#datasetVersion !== version) return;
    }

    const sourcesChanged =
      prevImages.length !== resolved.images.length ||
      resolved.images.some((img, i) => prevImages[i]?.sourceIdentityKey !== img.sourceIdentityKey);

    if (resolved.clampedCount && (!prevClamped || prevCount !== resolved.totalSuppliedCount)) {
      const detail: CompareWarningDetail = {
        code: 'MAX_IMAGES_EXCEEDED',
        message: `Showing first ${MAX_IMAGES} of ${resolved.totalSuppliedCount} images (maximum ${MAX_IMAGES} supported).`,
        totalCount: resolved.totalSuppliedCount,
        activeCount: MAX_IMAGES,
      };
      this.#dispatch('y11n-warning', detail);
      // Abort stale notifications if a synchronous listener replaced the dataset
      if (this.#datasetVersion !== version) return;
      this.#pendingDatasetAnnouncement = false;
      this.#updateDatasetStatus(detail.message);
    } else if (sourcesChanged) {
      if (resolved.images.length === 0) {
        this.#pendingDatasetAnnouncement = false;
        this.#updateDatasetStatus('No images to compare. Add 2 to 6 images.');
      } else if (resolved.images.length === 1) {
        const single = resolved.images[0]!;
        if (single.status === 'error') {
          this.#pendingDatasetAnnouncement = false;
          this.#updateDatasetStatus(`Failed to load ${single.label}.`);
        } else if (single.status === 'loaded') {
          this.#pendingDatasetAnnouncement = false;
          this.#updateDatasetStatus(
            `1 image loaded (${single.label}). Add at least 1 more image to compare.`,
          );
        } else {
          this.#pendingDatasetAnnouncement = true;
          this.#updateDatasetStatus(`Loading 1 image (${single.label})…`);
        }
      } else {
        const allLoaded = resolved.images.every((img) => img.status === 'loaded');
        const anyLoading = resolved.images.some((img) => img.status === 'loading');
        if (allLoaded) {
          this.#pendingDatasetAnnouncement = false;
          this.#updateDatasetStatus(`${resolved.images.length} images ready for comparison.`);
        } else if (anyLoading) {
          this.#pendingDatasetAnnouncement = true;
          this.#updateDatasetStatus(`Loading ${resolved.images.length} images…`);
        }
      }
    }

    // Fade Sequence: keep the selection on the stop the (possibly resized) sequence displays
    this.#syncSequenceSelectionToFade(false);

    // Deduplicate y11n-images-change across simultaneous slotchange + MutationObserver notifications
    const nextSig = JSON.stringify({
      clamped: resolved.clampedCount,
      total: resolved.totalSuppliedCount,
      items: resolved.images.map((i) => [i.id, i.sourceIdentityKey, i.alt, i.label]),
    });
    // A host reading diffSummary in its y11n-images-change listener never sees the old pair as ready
    this.#checkDiffInputs();
    if (this.#datasetVersion !== version) return;
    if (nextSig !== this.#lastImagesChangeSig) {
      this.#lastImagesChangeSig = nextSig;
      const snapshotImages = this.images;
      this.#dispatch('y11n-images-change', {
        count: snapshotImages.length,
        clamped: resolved.clampedCount,
        images: snapshotImages,
      });
      if (this.#datasetVersion !== version) return;
    }

    this.#render();
  }

  #syncHasAnimatedImages(): void {
    const hadAny = this.#state.hasAnimatedImages;
    const hasAny = this.#state.images.some((img) => img.animated === true);
    this.#state.hasAnimatedImages = hasAny;
    if (!hasAny && hadAny) {
      this.#state.animationsPlaying = false;
    }
  }

  /** Media-kind-only inspection for author-declared sources (animation verdict is ignored). */
  #detectMediaKindOnly(index: number, url: string): void {
    const img = this.#state.images[index];
    if (!img || !url || img.kindCheckedSrc === url) return;
    img.kindCheckedSrc = url;
    img.mediaKind = undefined;
    if (/^data:/i.test(url)) {
      img.mediaKind = /^data:image\/svg\+xml/i.test(url) ? 'svg' : 'raster';
      return;
    }
    const expectedGeneration = img.generation;
    const win = this.ownerDocument.defaultView;
    const epoch = this.#workEpoch;
    const inflightKey = `${img.generation}|kind|${url}`;
    this.#inflightInspections.add(inflightKey);
    void detectImageAnimationAsync(url, {
      crossorigin: img.crossorigin,
      referrerpolicy: img.referrerpolicy,
      fetchImpl: win?.fetch ? win.fetch.bind(win) : undefined,
      baseHref: this.ownerDocument.baseURI,
      origin: win?.location?.origin,
      onKind: (kind) => {
        if (epoch !== this.#workEpoch) return;
        const cur = this.#state.images[index];
        if (!cur || cur.generation !== expectedGeneration || cur.kindCheckedSrc !== url) return;
        if (cur.mediaKind === kind) return;
        cur.mediaKind = kind;
        if (this.#state.mode === 'difference') this.#invalidateAndScheduleDiffMetrics();
      },
    })
      .catch(() => undefined)
      .finally(() => {
        if (epoch === this.#workEpoch) this.#inflightInspections.delete(inflightKey);
      });
  }

  #inspectAnimationsForDataset(): void {
    for (let i = 0; i < this.#state.images.length; i++) {
      const img = this.#state.images[i]!;
      // Network sources are inspected ONCE, against the browser-selected absolute `currentSrc` after
      // load (the image stays frozen as pending until then). Only `data:` URLs, which classify
      // synchronously without a request, are checked up front.
      const url = img.currentSrc || (!img.srcset && img.src.startsWith('data:') ? img.src : '');
      this.#detectAnimationFor(i, url);
    }
    this.#syncHasAnimatedImages();
  }

  /**
   * Detects whether the image's *selected* URL is animated. Re-runs whenever the
   * responsive candidate (`currentSrc`) changes, honors an author-supplied `animated`
   * override, and drops stale async results for superseded requests or URLs.
   */
  #detectAnimationFor(index: number, url: string): void {
    const img = this.#state.images[index];
    if (!img || !url) return;
    if (typeof img.authorAnimated === 'boolean') {
      img.animated = img.authorAnimated;
      // An author override is not verification
      img.staticVerified = false;
      // The author decided animation, but Difference still needs the media kind (vector vs raster)
      this.#detectMediaKindOnly(index, url);
      return;
    }
    if (img.animatedCheckedSrc === url) return;
    img.animatedCheckedSrc = url;
    // A different selected source: its media kind is unknown until inspected
    img.mediaKind = undefined;
    const syncResult = detectImageAnimationSync(url);
    if (syncResult !== null) {
      img.animated = syncResult;
      img.staticVerified = syncResult === false;
      return;
    }
    img.staticVerified = false;
    // A new effective candidate is unverified until classified: freeze it (WCAG 2.2.2)
    img.animated = undefined;
    // Key the in-flight check to the SOURCE + candidate URL (not metadata/dataset revisions), so
    // alt/label edits never strand a pending result
    const expectedIdentity = img.sourceIdentityKey;
    const expectedRequest = img.requestKey;
    const expectedGeneration = img.generation;
    const win = this.ownerDocument.defaultView;
    const doc = this.ownerDocument;
    // Bound to the work epoch: a disconnect or disposal releases it, and a reconnect restarts it
    const epoch = this.#workEpoch;
    // A unique token per inspection: revisiting a candidate (A→B→A) starts a new one, and only the
    // latest inspection of an image may apply its verdict or clear its marker
    const seq = ++this.#inspectionSeq;
    const inflightKey = `${img.generation}|${url}|${seq}`;
    this.#latestInspection.set(img.generation, seq);
    this.#inflightInspections.add(inflightKey);
    let unverified = false;
    void detectImageAnimationAsync(url, {
      onUnverified: () => {
        unverified = true;
      },
      crossorigin: img.crossorigin,
      referrerpolicy: img.referrerpolicy,
      fetchImpl: win?.fetch ? win.fetch.bind(win) : undefined,
      baseHref: doc.baseURI,
      origin: win?.location?.origin,
      onKind: (kind) => {
        if (epoch !== this.#workEpoch) return;
        const cur = this.#state.images[index];
        if (!cur || cur.generation !== expectedGeneration || cur.animatedCheckedSrc !== url) return;
        if (cur.mediaKind === kind) return;
        cur.mediaKind = kind;
        if (this.#state.mode === 'difference') this.#invalidateAndScheduleDiffMetrics();
      },
      expectedWidth: img.status === 'loaded' && img.currentSrc === url ? img.naturalWidth : undefined,
      expectedHeight: img.status === 'loaded' && img.currentSrc === url ? img.naturalHeight : undefined,
    }).then((isAnim) => {
      if (epoch !== this.#workEpoch) return;
      this.#inflightInspections.delete(inflightKey);
      if (this.#latestInspection.get(expectedGeneration) !== seq) return;
      const cur = this.#state.images[index];
      if (
        !cur ||
        cur.sourceIdentityKey !== expectedIdentity ||
        cur.requestKey !== expectedRequest ||
        cur.generation !== expectedGeneration ||
        cur.animatedCheckedSrc !== url
      ) {
        return;
      }
      cur.staticVerified = isAnim === false && !unverified;
      const clearedBlinkErr = this.#blinkErrorReason !== null;
      this.#blinkErrorReason = null;
      if (cur.animated === isAnim) {
        if (clearedBlinkErr) this.#toolbar.sync(this.#state);
        return;
      }
      // A participant's presentation is about to change: Blink must not run across it
      if (this.#blink?.participants.includes(index)) this.#stopBlink('mutation');
      cur.animated = isAnim;
      this.#syncHasAnimatedImages();
      this.#invalidateAndScheduleDiffMetrics();
      this.#render();
    });
  }

  #handleImageLoad(
    index: number,
    requestKey: string,
    width: number,
    height: number,
    currentSrc: string,
    _imgEl?: HTMLImageElement,
  ): void {
    const img = this.#state.images[index];
    // Ignore stale completions from retired pools or superseded requests (incl. a pending Retry)
    if (!img || img.requestKey !== requestKey || this.#retryPending.has(img)) return;
    if (
      img.status === 'loaded' &&
      img.naturalWidth === width &&
      img.naturalHeight === height &&
      img.currentSrc === currentSrc
    ) {
      if (
        this.#state.mode === 'difference' &&
        this.#state.diffPercent === null &&
        this.#state.diffUnavailableReason === null
      ) {
        this.#scheduleDiffMetrics();
      }
      return;
    }
    // Blink: a participant's new candidate, or anything that could change the effective reference
    // under Largest/Smallest, stops it before the change commits
    if (
      this.#blink &&
      (this.#blink.participants.includes(index) ? img.currentSrc !== '' && img.currentSrc !== currentSrc : this.#state.fitReference !== 'base')
    ) {
      this.#stopBlink('mutation');
    }
    img.status = 'loaded';
    img.naturalWidth = width;
    img.naturalHeight = height;
    img.currentSrc = currentSrc;
    img.loadRevision += 1;
    this.#blinkErrorReason = null;

    if (currentSrc) {
      this.#detectAnimationFor(index, currentSrc);
      this.#syncHasAnimatedImages();
    }

    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();

    // Derive dataset live announcements from settled load state (WCAG 4.1.3)
    if (this.#state.images.length === 1) {
      this.#pendingDatasetAnnouncement = false;
      this.#updateDatasetStatus(
        `1 image loaded (${img.label}). Add at least 1 more image to compare.`,
      );
    } else if (
      this.#state.images.length >= 2 &&
      this.#state.images.every((item) => item.status === 'loaded') &&
      (this.#pendingDatasetAnnouncement || this.#lastContributingErrorSig !== '')
    ) {
      this.#pendingDatasetAnnouncement = false;
      this.#updateDatasetStatus(`${this.#state.images.length} images ready for comparison.`);
    }

    this.#render();
  }

  #handleImageError(index: number, requestKey: string, failedUrl?: string): void {
    const img = this.#state.images[index];
    // Ignore stale errors from retired pools or superseded requests, and the OLD element's error
    // replayed while a Retry is revalidating (before the new request generation is installed)
    if (!img || img.requestKey !== requestKey || img.status === 'error') return;
    if (this.#retryPending.has(img)) return;
    if (failedUrl) img.lastFailedUrl = failedUrl;
    const version = this.#datasetVersion;
    img.status = 'error';
    img.naturalWidth = 0;
    img.naturalHeight = 0;
    img.currentSrc = '';
    img.loadRevision += 1;
    this.#invalidateAndScheduleDiffMetrics();
    this.#dispatch('y11n-warning', {
      code: 'IMAGE_LOAD_ERROR',
      message: `Failed to load image ${index + 1} (${img.label}).`,
      imageIndex: index,
    } satisfies CompareWarningDetail);
    // Abort if a synchronous listener cleared or replaced the dataset (WCAG 4.1.3)
    if (this.#datasetVersion !== version || this.#state.images[index]?.requestKey !== requestKey) {
      return;
    }
    this.#updateDatasetStatus(`Failed to load ${img.label}`);
    this.#render();
  }

  #retryImage(index: number): void {
    this.#stopBlink('mutation');
    const img = this.#state.images[index];
    if (!img) return;
    const slotEl = this.#programmaticImages === null ? this.#slotImageElements[index] : undefined;

    // Allow callers with signed/responsive URLs to supply a fresh src (clearing stale srcset) or full source tuple
    let sourceUpdated = false;
    let nextSrc = img.src;
    let nextSrcset = img.srcset;
    let nextSizes = img.sizes;

    const retryEvent = new CustomEvent('y11n-retry', {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: {
        index,
        image: { ...img },
        setSrc: (newSrc: string) => {
          sourceUpdated = true;
          nextSrc = newSrc;
          // Clear expired srcset candidate so the replacement src actually loads
          nextSrcset = undefined;
        },
        setSource: (source: { src?: string; srcset?: string; sizes?: string }) => {
          sourceUpdated = true;
          nextSrc = source.src ?? '';
          nextSrcset = source.srcset;
          nextSizes = source.sizes;
        },
      },
    });
    const versionBeforeDispatch = this.#datasetVersion;
    const requestKeyBeforeDispatch = img.requestKey;
    this.dispatchEvent(retryEvent);
    if (retryEvent.defaultPrevented) return;
    // A listener may have replaced or cleared the dataset: never apply a stale retry to it
    if (
      this.#datasetVersion !== versionBeforeDispatch ||
      this.#state.images[index] !== img ||
      img.requestKey !== requestKeyBeforeDispatch
    ) {
      return;
    }

    // Every retry re-inspects: the new response may be a different (e.g. animated) representation
    img.animated = img.authorAnimated;
    img.animatedCheckedSrc = typeof img.authorAnimated === 'boolean' ? '__author__' : undefined;

    if (sourceUpdated) {
      // Another source: the geometry reference re-resolves
      this.#endGeometryPin();
      img.src = nextSrc;
      img.srcset = nextSrcset;
      img.sizes = nextSizes;
      img.sourceIdentityKey = buildImageSourceIdentity(img);
      // Persist complete responsive tuple against the original slotted <img> so unrelated mutations don't revert it
      if (this.#programmaticImages === null && slotEl) {
        this.#slotRetryOverrides.set(slotEl, {
          originalSrc: slotEl.getAttribute('src') ?? '',
          originalSrcset: slotEl.getAttribute('srcset') ?? undefined,
          originalSizes: slotEl.getAttribute('sizes') ?? undefined,
          overrideSrc: nextSrc,
          overrideSrcset: nextSrcset,
          overrideSizes: nextSizes,
        });
      }
    }
    // Persist a successful source replacement in the authoritative programmatic dataset so later
    // re-application (e.g. reconnect) never reverts to the failed URL
    if (sourceUpdated && this.#programmaticImages !== null) {
      let validOrdinal = -1;
      for (let j = 0; j < this.#programmaticImages.length; j++) {
        const input = this.#programmaticImages[j]!;
        if (!isValidImageInput(input)) continue;
        validOrdinal++;
        if (validOrdinal === index) {
          this.#programmaticImages[j] = { ...input, src: nextSrc, srcset: nextSrcset, sizes: nextSizes };
          break;
        }
      }
    }
    img.status = 'loading';
    img.currentSrc = '';
    img.generation = nextImageGeneration();
    this.#retryPending.add(img);
    const retryGeneration = img.generation;
    const retryVersion = this.#datasetVersion;
    this.#announce(`Retrying ${img.label}`);
    this.#render();

    const reload = (): void => {
      this.#retryPending.delete(img);
      // Abandon if the dataset or this image changed while revalidating
      if (
        this.#datasetVersion !== retryVersion ||
        this.#state.images[index] !== img ||
        img.generation !== retryGeneration
      ) {
        return;
      }
      img.retryToken += 1;
      img.requestKey = buildImageRequestKey(img, img.retryToken);
      this.#inspectAnimationsForDataset();
      this.#render();
    };

    // A cached failure (e.g. 404 with Cache-Control: max-age) would be replayed by simply re-setting
    // src: revalidate the URL against the network first so Retry really contacts the server
    const win = this.ownerDocument.defaultView;
    // Revalidate the request that actually failed (selected srcset candidate), unless the
    // listener supplied a new source, in which case the new src is fetched fresh anyway
    const url = (!sourceUpdated && img.lastFailedUrl) || img.src;
    img.lastFailedUrl = undefined;
    let isHttp = false;
    try {
      isHttp = Boolean(url) && /^https?:$/i.test(new URL(url, this.ownerDocument.baseURI).protocol);
    } catch {
      isHttp = false;
    }
    if (win?.fetch && isHttp) {
      const init: RequestInit = {
        cache: 'reload',
        mode: 'no-cors',
        credentials: img.crossorigin === 'use-credentials' ? 'include' : 'same-origin',
      };
      const policy = (img.referrerpolicy ?? '').toLowerCase();
      if (policy) init.referrerPolicy = policy as ReferrerPolicy;
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        reload();
      };
      const timer = win.setTimeout(finish, 3000);
      win
        .fetch(url, init)
        .catch(() => undefined)
        .finally(() => {
          win.clearTimeout(timer);
          finish();
        });
    } else {
      reload();
    }
  }

  // ---------- User Interaction Handlers ----------

  #canExecuteHighContrastTransition(): boolean {
    if (!this.#flashGuard) return true;
    const now = Date.now();
    this.#flashTransitionTimestamps = this.#flashTransitionTimestamps.filter(
      (ts) => now - ts < FLASH_WINDOW_MS,
    );
    if (this.#flashTransitionTimestamps.length >= MAX_FLASH_TRANSITIONS_PER_SECOND) {
      return false;
    }
    this.#flashTransitionTimestamps.push(now);
    return true;
  }

  /**
   * WCAG 2.3.1 policy for continuous controls (sliders). A flash is a PAIR of opposing luminance
   * changes: monotonic steps are never blocked but are counted, while any large jump or any
   * direction reversal within the flash window must fit the shared transition budget.
   */
  #guardContinuousChange(
    key: string,
    prev: number,
    next: number,
    largeJump: number,
    countMonotonic = true,
  ): boolean {
    if (this.#checkContinuousChange(key, prev, next, largeJump, countMonotonic)) return true;
    this.#toolbar.sync(this.#state);
    return false;
  }

  /** {@link #guardContinuousChange} without restoring the toolbar on rejection */
  #checkContinuousChange(
    key: string,
    prev: number,
    next: number,
    largeJump: number,
    countMonotonic = true,
  ): boolean {
    if (!this.#flashGuard) return true;
    const now = Date.now();
    const dir = Math.sign(next - prev);
    if (dir === 0) return true;
    const last = this.#continuousDirections.get(key);
    const reversal =
      last !== undefined && last.dir !== 0 && dir !== 0 && dir !== last.dir && now - last.t < FLASH_WINDOW_MS;
    if (Math.abs(next - prev) >= largeJump || reversal) {
      if (!this.#canExecuteHighContrastTransition()) return false;
    } else if (countMonotonic) {
      // Monotonic steps are never blocked but still count, so a scrub followed by a reversal
      // cannot exceed the per-second transition budget
      this.#flashTransitionTimestamps.push(now);
    }
    this.#continuousDirections.set(key, { dir, t: now });
    return true;
  }

  /**
   * Slider input (Fade, Onion opacity, Gain). WCAG 2.3.1: large jumps AND direction reversals share
   * the flash budget. When the budget is spent, the slider keeps the user's value and the stage
   * catches up as soon as the budget allows, instead of snapping the thumb back mid-drag.
   */
  #requestSliderChange(key: SliderKey, next: number): void {
    if (this.#disposed) return;
    const pending = this.#deferredSliderTimers.get(key);
    if (pending !== undefined) {
      clearTimeout(pending);
      this.#deferredSliderTimers.delete(key);
    }
    const current = this.#sliderStateValue(key);
    if (next === current) {
      if (this.#setHeld(key, null)) this.#syncHeld(key);
      return;
    }
    // Gain: guard 1x <-> 10x jumps and single-step alternation; Fade/Onion/Wipe: jumps of 40% or more
    const largeJump = key === 'gain' ? 3 : 40;
    if (this.#checkContinuousChange(key, current, next, largeJump)) {
      this.#setHeld(key, null);
      this.#applySliderValue(key, next);
      return;
    }
    this.#setHeld(key, next);
    this.#syncHeld(key);
    this.#deferredSliderTimers.set(
      key,
      setTimeout(() => {
        this.#deferredSliderTimers.delete(key);
        this.#requestSliderChange(key, next);
      }, this.#flashBudgetWaitMs()),
    );
  }

  /** Wipe's requested value lives on the stage's range; the others on toolbar sliders */
  #wipeHeld: number | null = null;

  #setHeld(key: SliderKey, value: number | null): boolean {
    if (key === 'wipe') {
      const changed = this.#wipeHeld !== value;
      this.#wipeHeld = value;
      this.#renderer.setWipeHeld(value);
      this.#toolbar.setHeldSliderValue('wipe', value);
      // A released request: the range shows the painted value again at once
      if (value === null && changed) this.#renderer.syncWipeRange(this.#state);
      return changed;
    }
    return this.#toolbar.setHeldSliderValue(key, value);
  }

  #syncHeld(key: SliderKey): void {
    if (key === 'wipe') this.#render();
    else this.#toolbar.sync(this.#state);
  }

  #sliderStateValue(key: SliderKey): number {
    if (key === 'fade') return this.#state.fade;
    if (key === 'onion') return this.#state.onionOpacity;
    if (key === 'wipe') return this.#state.wipe;
    return this.#state.diffGain;
  }

  #applySliderValue(key: SliderKey, next: number): void {
    if (key === 'fade') {
      this.#state.fade = next;
      this.#syncSequenceSelectionToFade();
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('fade', String(next));
    } else if (key === 'onion') {
      this.#state.onionOpacity = next;
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('onion-opacity', String(next));
    } else if (key === 'wipe') {
      // A deferred write lands only while Wipe still shows the same pair (see #cancelDeferredSlider)
      if (this.#state.mode !== 'wipe') return;
      this.#state.wipe = next;
      this.#reflectAttribute('wipe', String(next));
    } else {
      this.#state.diffGain = next;
      this.#reflectAttribute('diff-gain', String(next));
      this.#invalidateAndScheduleDiffMetrics();
    }
    this.#render();
  }

  /** An API/attribute write supersedes a slider value still waiting on the flash budget */
  #cancelDeferredSlider(key: SliderKey): void {
    const pending = this.#deferredSliderTimers.get(key);
    if (pending !== undefined) clearTimeout(pending);
    this.#deferredSliderTimers.delete(key);
    this.#setHeld(key, null);
  }

  /**
   * Leaving Wipe, replacing the pair, losing a side or disposal drops a deferred Wipe write and any
   * grip drag (its rollback would land in another view)
   */
  #dropWipeWork(): void {
    this.#cancelDeferredSlider('wipe');
    this.#pointer.endWipeGestureSilently();
    this.#wipeGestureStart = null;
  }

  /** Time until the shared flash budget has room for one more transition */
  #flashBudgetWaitMs(): number {
    const now = Date.now();
    const live = this.#flashTransitionTimestamps.filter((ts) => now - ts < FLASH_WINDOW_MS).sort((a, b) => a - b);
    const freeing = live[live.length - MAX_FLASH_TRANSITIONS_PER_SECOND];
    return freeing === undefined ? 16 : Math.max(16, freeing + FLASH_WINDOW_MS - now + 1);
  }

  /**
   * Shared WCAG 2.3.1 gate for any discrete control that can abruptly replace a substantial
   * part of the frame (scope switches, layer visibility, tint, invert, fit, anchor). A rejected
   * activation restores the control to the current state and tells assistive tech why.
   */
  /**
   * WCAG 2.3.1: jumping between Fit and 100% (shortcuts F/A/0, Fit/100% toggle) can swap most of the
   * stage between light and dark regions instantly. Any zoom jump of 1.5x or more shares the flash
   * budget; gradual wheel/pinch/step zooms do not reach this path.
   */
  #guardAbruptZoom(toFit: boolean): boolean {
    const current = this.#renderer.getEffectiveScale(this.#state);
    const ref = computeReferenceDimensions(this.#state.images, this.#state.fitReference, geometryReferenceIndex(this.#state));
    const target = toFit ? this.#renderer.getFitScale(this.#state, ref) : 1;
    if (!(current > 0) || !(target > 0)) return true;
    const ratio = Math.max(target / current, current / target);
    if (ratio < 1.5) return true;
    return this.#guardFrameReplacement();
  }

  /**
   * Fade Sequence: the selection follows the dominant (nearest) stop shown by the slider, exactly
   * as shortcuts/API/stepping do, without moving the alignment reference.
   */
  #syncSequenceSelectionToFade(emit = true): void {
    const count = this.#state.images.length;
    if (this.#state.mode !== 'fade' || this.#state.fadeScope !== 'sequence' || count <= 2) return;
    const stop = clamp(Math.round((this.#state.fade / 100) * (count - 1)), 0, count - 1);
    if (stop === this.#state.activeIndex) return;
    this.#state.activeIndex = stop;
    if (this.#state.compareIndex === stop) {
      this.#state.compareIndex = (stop + 1) % count;
    }
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    if (emit) this.#emitSelectionChange();
  }

  #guardFrameReplacement(): boolean {
    if (this.#canExecuteHighContrastTransition()) return true;
    this.#toolbar.sync(this.#state);
    this.#announce('Change skipped to prevent flashing. Try again in a moment.');
    return false;
  }

  /**
   * Toggle Pair displays activeIndex, which must be Pair A (referenceIndex) or Pair B (compareIndex).
   * Other modes (e.g. Fade Sequence) can move activeIndex elsewhere, so re-establish the invariant on
   * every entry into Toggle Pair, not only when enabling pair scope.
   */
  #reconcileOnEnterTogglePair(): void {
    const st = this.#state;
    if (st.mode !== 'toggle' || st.toggleScope !== 'pair' || st.images.length < 2) return;
    const n = st.images.length;
    st.referenceIndex = clamp(st.referenceIndex, 0, n - 1);
    // Pair A and Pair B must be two distinct images: prefer the B the user last had in Toggle Pair
    const saved = this.#savedTogglePairB;
    if (saved !== null && saved >= 0 && saved < n && saved !== st.referenceIndex) {
      st.compareIndex = saved;
    } else if (st.compareIndex === st.referenceIndex || st.compareIndex < 0 || st.compareIndex >= n) {
      st.compareIndex = (st.referenceIndex + 1) % n;
    }
    if (st.activeIndex !== st.referenceIndex && st.activeIndex !== st.compareIndex) {
      st.activeIndex = st.referenceIndex;
    }
    this.#reflectAttribute('active-index', String(st.activeIndex));
    this.#reflectAttribute('compare-index', String(st.compareIndex));
  }

  #reconcileOnLeaveToggle(prevMode: CompareMode, nextMode: CompareMode): void {
    if (nextMode === 'toggle') return;
    // Before the dataset resolves (e.g. upgrade applying `mode` ahead of `active-index` /
    // `compare-index`), never reconcile or reflect placeholder indices over the author's request
    if (this.#state.images.length < 2) return;
    const effectivePair = this.#state.toggleScope === 'pair' || this.#state.images.length === 2;
    if (prevMode === 'toggle' && effectivePair && this.#state.images.length >= 2) {
      // Remember Pair B so returning to Toggle Pair restores the user's pair even if another mode
      // (e.g. Fade Sequence) moves compareIndex in the meantime
      this.#savedTogglePairB = this.#state.compareIndex;
      // Restore Pair A (referenceIndex) so leaving Toggle Pair never collapses A and B to the same image
      this.#state.activeIndex = this.#state.referenceIndex;
      if (this.#state.images.length === 2) this.#state.compareIndex = this.#state.referenceIndex === 0 ? 1 : 0;
    }
    reconcileSelection(this.#state);
    this.#state.referenceIndex = this.#state.activeIndex;
    if (this.hasAttribute('active-index')) {
      this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    }
    if (this.hasAttribute('compare-index')) {
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    }
  }

  #setModeFromUser(mode: CompareMode): void {
    const prevMode = this.#state.mode;
    if (prevMode === mode) return;
    if (!this.#state.allowedModes.includes(mode)) return;
    this.#stopBlink('mutation');

    // Apply WCAG 2.3.1 flash limiter when entering/leaving Difference or oscillating back to a recently visited mode
    const now = Date.now();
    const recentlyVisited = now - (this.#recentModeVisits.get(mode) ?? 0) < FLASH_WINDOW_MS;
    if (mode === 'difference' || prevMode === 'difference' || recentlyVisited) {
      if (!this.#guardFrameReplacement()) return;
    }
    this.#blinkErrorReason = null;
    this.#recentModeVisits.set(prevMode, now);
    this.#recentModeVisits.set(mode, now);

    this.#cancelActiveWarpDrag();
    const prevActive = this.#state.activeIndex;
    const prevCompare = this.#state.compareIndex;
    this.#state.mode = mode;
    this.#state.crosshairWorld = null;
    this.#state.keyboardCrosshairActive = false;
    this.#reconcileOnLeaveToggle(prevMode, mode);
    this.#reconcileOnEnterTogglePair();
    this.#syncSequenceSelectionToFade(false);
    const selectionChanged =
      prevActive !== this.#state.activeIndex || prevCompare !== this.#state.compareIndex;
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('mode', mode);
    this.#invalidateAndScheduleDiffMetrics();
    this.#render();
    // A listener (e.g. of a `stale` publication) changed the mode meanwhile: this transaction lost
    if (this.#state.mode !== mode) return;
    this.#dispatch('y11n-mode-change', { mode });
    if (selectionChanged) this.#emitSelectionChange();
    this.#announce(`Mode switched to ${MODE_LABELS[mode]}${this.#optionsElsewhere()}`);
  }

  #setBaseFromUser(index: number): void {
    if (index === this.#state.activeIndex) return;
    this.#stopBlink('mutation');
    if (!this.#guardFrameReplacement()) return;
    this.#blinkErrorReason = null;
    this.#endGeometryPin();
    reconcileSelection(this.#state, index, undefined);
    this.#state.referenceIndex = this.#state.activeIndex;
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
    {
      const owner = this.#selectionKey();
      this.#render();
      // A listener of a publication during render (e.g. `stale`) changed the selection: this
      // transaction lost, and must not report or announce its superseded result
      if (this.#selectionKey() !== owner) return;
    }
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.activeIndex];
    if (img) this.#announce(`Base image set to ${img.label}`);
  }

  #selectBasePairFromUser(index: number): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    if (index < 0 || index >= this.#state.images.length) return;
    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      if (index !== this.#state.referenceIndex && !this.#guardFrameReplacement()) {
        return;
      }
      const prevA = this.#state.referenceIndex;
      if (index !== prevA) this.#endGeometryPin();
      if (index === this.#state.compareIndex) {
        this.#state.compareIndex = prevA;
      }
      this.#state.referenceIndex = index;
      if (
        this.#state.activeIndex !== this.#state.referenceIndex &&
        this.#state.activeIndex !== this.#state.compareIndex
      ) {
        this.#state.activeIndex = this.#state.referenceIndex;
      }
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      {
        const owner = this.#selectionKey();
        this.#render();
        if (this.#selectionKey() !== owner) return;
      }
      this.#emitSelectionChange();
      const img = this.#state.images[this.#state.referenceIndex];
      if (img) this.#announce(`Base pair image A set to ${img.label}`);
      return;
    }
    this.#selectActiveFromUser(index);
  }

  #selectActiveFromUser(index: number): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    if (index < 0 || index >= this.#state.images.length) return;
    const count = this.#state.images.length;
    if (this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence' && count > 2) {
      const targetFade = Math.round((index / (count - 1)) * 100);
      if (targetFade !== this.#state.fade && !this.#guardFrameReplacement()) {
        return;
      }
      this.#cancelDeferredSlider('fade');
      this.#state.fade = targetFade;
      // Sequence navigation (slider, shortcut, stepping, warp-target jump) never changes the
      // alignment reference, so the same stop always renders with the same geometry
      this.#state.activeIndex = index;
      if (this.#state.compareIndex === index) {
        this.#state.compareIndex = (index + 1) % count;
      }
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('fade', String(targetFade));
      this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      {
        const owner = this.#selectionKey();
        this.#render();
        if (this.#selectionKey() !== owner) return;
      }
      this.#emitSelectionChange();
      const img = this.#state.images[index];
      if (img) {
        this.#announce(`Showing image ${index + 1} of ${count}: ${img.label} (${targetFade}%)`);
      }
      return;
    }
    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      if (index !== this.#state.referenceIndex && index !== this.#state.compareIndex) {
        this.#announce(
          `Pair A and B only is active (images ${this.#state.referenceIndex + 1} and ${this.#state.compareIndex + 1}).${
            isFeatureOn(this.#state, 'controls') ? ' Turn off Pair only to view other images.' : ''
          }`,
        );
        return;
      }
      if (index !== this.#state.activeIndex && !this.#guardFrameReplacement()) {
        return;
      }
      this.#state.activeIndex = index;
    } else if (this.#state.mode === 'toggle' || this.#state.mode === 'side-by-side') {
      // Toggle swaps the displayed image; Side-by-Side re-bases the shared reference frame, which can
      // re-layout every pane at once (light/dark designs of different shapes) — both share the budget
      if (index !== this.#state.activeIndex && !this.#guardFrameReplacement()) return;
      this.#state.activeIndex = index;
      if (count >= 2 && this.#state.compareIndex === index) {
        this.#state.compareIndex = (index + 1) % count;
      }
      if (this.#state.mode === 'side-by-side') {
        if (this.#state.referenceIndex !== index) this.#endGeometryPin();
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    } else {
      if (index !== this.#state.activeIndex && !this.#guardFrameReplacement()) {
        return;
      }
      if (index !== this.#state.activeIndex) this.#endGeometryPin();
      reconcileSelection(this.#state, index, undefined);
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
    {
      const owner = this.#selectionKey();
      this.#render();
      // A listener of a publication during render (e.g. `stale`) changed the selection: this
      // transaction lost, and must not report or announce its superseded result
      if (this.#selectionKey() !== owner) return;
    }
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
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    if (index < 0 || index >= this.#state.images.length) return;
    if (this.#state.mode !== 'side-by-side' && index !== this.#state.compareIndex) {
      if (!this.#guardFrameReplacement()) {
        return;
      }
    }
    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      const prevB = this.#state.compareIndex;
      if (index === this.#state.referenceIndex) {
        this.#endGeometryPin();
        this.#state.referenceIndex = prevB;
      }
      this.#state.compareIndex = index;
      if (
        this.#state.activeIndex !== this.#state.referenceIndex &&
        this.#state.activeIndex !== this.#state.compareIndex
      ) {
        this.#state.activeIndex = this.#state.compareIndex;
      }
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      {
        const owner = this.#selectionKey();
        this.#render();
        if (this.#selectionKey() !== owner) return;
      }
      this.#emitSelectionChange();
      const img = this.#state.images[this.#state.compareIndex];
      if (img) this.#announce(`Compare pair image B set to ${img.label}`);
      return;
    }

    const baseBefore = this.#state.activeIndex;
    reconcileSelection(this.#state, undefined, index);
    if (this.#state.mode !== 'toggle') {
      // Choosing the current Base as Compare promotes another image to Base: a real Base change
      if (this.#state.activeIndex !== baseBefore) this.#endGeometryPin();
      this.#state.referenceIndex = this.#state.activeIndex;
    }
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
    this.#invalidateAndScheduleDiffMetrics();
    {
      const owner = this.#selectionKey();
      this.#render();
      // A listener of a publication during render (e.g. `stale`) changed the selection: this
      // transaction lost, and must not report or announce its superseded result
      if (this.#selectionKey() !== owner) return;
    }
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.compareIndex];
    if (img) this.#announce(`Compare image set to ${img.label}`);
  }

  #swapPairFromUser(): void {
    this.#blinkErrorReason = null;
    this.#flip(true);
  }

  #ensureCrosshairVisible(): boolean {
    if (this.#state.mode !== 'side-by-side' || !this.#state.crosshairWorld) return false;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const vp = this.#renderer.getViewportDimensions(this.#state, this.#state.activeIndex);
    const scale = this.#renderer.getEffectiveScale(this.#state, this.#state.activeIndex);
    const pt = worldToScreen(
      this.#state.crosshairWorld,
      vp,
      ref,
      this.#state.panX,
      this.#state.panY,
      scale,
    );
    if (!isFeatureOn(this.#state, 'pan')) {
      // `no-pan`: the camera never moves; keep the crosshair inside the visible area instead
      // Clamp to what every synced pane shows (panes can differ in height, e.g. wrapped labels),
      // inset by the stroke width so the crosshair is never drawn just outside a pane
      const inset = 2;
      let minX = -Infinity;
      let minY = -Infinity;
      let maxX = Infinity;
      let maxY = Infinity;
      for (let i = 0; i < this.#state.images.length; i++) {
        const pvp = this.#renderer.getViewportDimensions(this.#state, i);
        const ps = this.#renderer.getEffectiveScale(this.#state, i);
        if (pvp.width <= 0 || pvp.height <= 0) continue;
        const tl = screenToWorld({ x: inset, y: inset }, pvp, ref, this.#state.panX, this.#state.panY, ps);
        const br = screenToWorld(
          { x: pvp.width - inset, y: pvp.height - inset },
          pvp,
          ref,
          this.#state.panX,
          this.#state.panY,
          ps,
        );
        minX = Math.max(minX, tl.x);
        minY = Math.max(minY, tl.y);
        maxX = Math.min(maxX, br.x);
        maxY = Math.min(maxY, br.y);
      }
      if (Number.isFinite(minX) && minX <= maxX && minY <= maxY) {
        this.#state.crosshairWorld = {
          x: clamp(this.#state.crosshairWorld.x, Math.ceil(minX), Math.floor(maxX)),
          y: clamp(this.#state.crosshairWorld.y, Math.ceil(minY), Math.floor(maxY)),
        };
      }
      return false;
    }
    const margin = Math.min(24, Math.floor(Math.min(vp.width, vp.height) * 0.15));
    let deltaScreenX = 0;
    let deltaScreenY = 0;
    if (pt.x < margin) deltaScreenX = margin - pt.x;
    else if (pt.x > vp.width - margin) deltaScreenX = vp.width - margin - pt.x;
    if (pt.y < margin) deltaScreenY = margin - pt.y;
    else if (pt.y > vp.height - margin) deltaScreenY = vp.height - margin - pt.y;
    if (deltaScreenX === 0 && deltaScreenY === 0) return false;

    const bounds = computeContentBounds(
      this.#state.images,
      ref,
      this.#state.fit,
      this.#state.anchor,
      this.#state.offsets,
      this.#state.warps,
      getVisibleImageIndices(this.#state),
      false,
    );
    const clamped = clampPan(
      this.#state.panX + deltaScreenX / scale,
      this.#state.panY + deltaScreenY / scale,
      vp,
      ref,
      scale,
      bounds,
    );
    const changed = clamped.panX !== this.#state.panX || clamped.panY !== this.#state.panY;
    this.#state.panX = clamped.panX;
    this.#state.panY = clamped.panY;
    return changed;
  }

  #toggleKeyboardCrosshair(): void {
    if (this.#state.mode !== 'side-by-side' || !canCompare(this.#state)) return;
    if (this.#state.keyboardCrosshairActive) {
      this.#exitKeyboardCrosshair();
      return;
    }
    this.#state.syncCrosshair = true;
    this.#state.keyboardCrosshairActive = true;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    if (!this.#state.crosshairWorld) {
      this.#state.crosshairWorld = {
        x: Math.round(ref.width / 2),
        y: Math.round(ref.height / 2),
      };
    }
    const panned = this.#ensureCrosshairVisible();
    this.#render();
    // Move keyboard focus directly to the interactive viewport so arrow keys control the cursor immediately
    this.#renderer.getStageViewport().focus();
    if (panned) {
      this.#emitViewChange();
    }
    this.#announce(
      `Crosshair cursor on at X ${Math.round(this.#state.crosshairWorld.x)}, Y ${Math.round(this.#state.crosshairWorld.y)}. Use arrow keys to move, Shift plus arrow for 1 pixel, Home to center, Escape to exit.`,
    );
  }

  #moveKeyboardCrosshair(dx: number, dy: number): void {
    if (this.#state.mode !== 'side-by-side' || !this.#state.keyboardCrosshairActive) return;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const bounds = computeContentBounds(
      this.#state.images,
      ref,
      this.#state.fit,
      this.#state.anchor,
      this.#state.offsets,
      this.#state.warps,
      getVisibleImageIndices(this.#state),
      false,
    );
    const cur = this.#state.crosshairWorld ?? {
      x: Math.round(ref.width / 2),
      y: Math.round(ref.height / 2),
    };
    const next = {
      x: clamp(Math.round(cur.x + dx), Math.floor(bounds.minX), Math.ceil(bounds.maxX)),
      y: clamp(Math.round(cur.y + dy), Math.floor(bounds.minY), Math.ceil(bounds.maxY)),
    };
    this.#state.crosshairWorld = next;
    const panned = this.#ensureCrosshairVisible();
    if (panned) {
      this.#render();
      this.#emitViewChange();
    } else {
      this.#renderer.renderCrosshair(this.#state);
    }
    const at = this.#state.crosshairWorld ?? next;
    this.#announce(`Crosshair at X ${at.x}, Y ${at.y}`);
  }

  #centerKeyboardCrosshair(): void {
    if (this.#state.mode !== 'side-by-side' || !this.#state.keyboardCrosshairActive) return;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const panOn = isFeatureOn(this.#state, 'pan');
    if (panOn) {
      this.#state.crosshairWorld = {
        x: Math.round(ref.width / 2),
        y: Math.round(ref.height / 2),
      };
    } else {
      // `no-pan`: the camera can't bring the image center into view, so center in the view
      const vp = this.#renderer.getViewportDimensions(this.#state, this.#state.activeIndex);
      const scale = this.#renderer.getEffectiveScale(this.#state, this.#state.activeIndex);
      const mid = screenToWorld(
        { x: vp.width / 2, y: vp.height / 2 },
        vp,
        ref,
        this.#state.panX,
        this.#state.panY,
        scale,
      );
      this.#state.crosshairWorld = { x: Math.round(mid.x), y: Math.round(mid.y) };
    }
    const panned = this.#ensureCrosshairVisible();
    if (panned) {
      this.#render();
      this.#emitViewChange();
    } else {
      this.#renderer.renderCrosshair(this.#state);
    }
    this.#announce(
      `Crosshair centered${panOn ? '' : ' in view'} at X ${this.#state.crosshairWorld!.x}, Y ${this.#state.crosshairWorld!.y}`,
    );
  }

  #exitKeyboardCrosshair(): void {
    if (!this.#state.keyboardCrosshairActive) return;
    this.#state.keyboardCrosshairActive = false;
    this.#state.crosshairWorld = null;
    this.#render();
    this.#announce('Crosshair cursor off');
  }

  #stepActiveIndex(direction: 1 | -1): void {
    const count = this.#state.images.length;
    if (count < 2) return;

    if (this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence' && count > 2) {
      const seq = computeFadeSequence(this.#state.fade, count);
      const isPureLower = seq.upperOpacity === 0;
      const isPureUpper = seq.lowerOpacity === 0;
      const nextIdx = isPureLower
        ? (seq.lowerIndex + direction + count) % count
        : isPureUpper
          ? (seq.upperIndex + direction + count) % count
          : direction > 0
            ? seq.upperIndex
            : seq.lowerIndex;
      const targetFade = Math.round((nextIdx / (count - 1)) * 100);
      this.#cancelDeferredSlider('fade');
      this.#state.fade = targetFade;
      // Same sequence-navigation rule as slider/shortcut: never move the alignment reference
      this.#state.activeIndex = nextIdx;
      if (this.#state.compareIndex === nextIdx) {
        this.#state.compareIndex = (nextIdx + 1) % count;
      }
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#reflectAttribute('fade', String(targetFade));
      this.#reflectAttribute('active-index', String(this.#state.activeIndex));
      this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
      return;
    }

    if (this.#state.mode === 'toggle' && this.#state.toggleScope === 'pair') {
      // Keep Pair A (referenceIndex) and Pair B (compareIndex) fixed; flip displayed activeIndex between them
      this.#state.activeIndex =
        this.#state.activeIndex === this.#state.referenceIndex
          ? this.#state.compareIndex
          : this.#state.referenceIndex;
    } else if (this.#state.mode === 'toggle' && count === 2) {
      // Two images are always a pair: the roles stay the two distinct images, whichever is shown
      this.#state.activeIndex = (this.#state.activeIndex + direction + count) % count;
      this.#state.compareIndex = this.#state.referenceIndex === 0 ? 1 : 0;
    } else {
      this.#state.activeIndex = (this.#state.activeIndex + direction + count) % count;
      if (this.#state.compareIndex === this.#state.activeIndex) {
        this.#state.compareIndex = (this.#state.activeIndex + 1) % count;
      }
      if (this.#state.mode !== 'toggle') {
        this.#endGeometryPin();
        this.#state.referenceIndex = this.#state.activeIndex;
      }
    }
    this.#ensureVisibleWarpTarget();
    this.#reclampPan();
    this.#reflectAttribute('active-index', String(this.#state.activeIndex));
    this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
  }

  #toggleStepFromUser(direction: 1 | -1): void {
    this.#stopBlink('mutation');
    this.#blinkErrorReason = null;
    // Every mode: in Side-by-Side, [ / ] re-base the shared frame just like 1-6 and Set Base
    if (!this.#guardFrameReplacement()) return;
    this.#stepActiveIndex(direction);
    this.#invalidateAndScheduleDiffMetrics();
    {
      const owner = this.#selectionKey();
      this.#render();
      // A listener of a publication during render (e.g. `stale`) changed the selection: this
      // transaction lost, and must not report or announce its superseded result
      if (this.#selectionKey() !== owner) return;
    }
    this.#emitSelectionChange();
    const img = this.#state.images[this.#state.activeIndex];
    if (img) {
      const suffix =
        this.#state.mode === 'fade' &&
        this.#state.fadeScope === 'sequence' &&
        this.#state.images.length > 2
          ? ` (${this.#state.fade}%)`
          : '';
      this.#announce(
        `Image ${this.#state.activeIndex + 1} of ${this.#state.images.length}: ${img.label}${suffix}`,
      );
    }
  }

  #zoomStepFromUser(dir: 1 | -1): void {
    if (dir > 0) this.zoomIn();
    else this.zoomOut();
    this.#emitViewChange();
    this.#announce(
      this.#state.isFit
        ? 'Zoom set to Fit'
        : `Zoom ${Math.round(this.#renderer.getEffectiveScale(this.#state) * 100)}%`,
    );
  }

  #toggleFitActualFromUser(): void {
    if (!this.#guardAbruptZoom(!this.#state.isFit)) return;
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
    if (!this.#guardAbruptZoom(true)) return;
    this.resetView();
    this.#emitViewChange();
    this.#announce('View reset to Fit');
  }

  #panNudgeFromUser(dir: 'up' | 'down' | 'left' | 'right' | 'center'): void {
    // Pan Pad is the single-pointer alternative to dragging: same rule as keyboard pan
    if (dir === 'center') {
      this.#requestDiscretePan('center', 'Pan centered');
      return;
    }
    const delta = PAN_PAD_STEP_PX / this.#renderer.getEffectiveScale(this.#state);
    const dx = dir === 'left' ? delta : dir === 'right' ? -delta : 0;
    const dy = dir === 'up' ? delta : dir === 'down' ? -delta : 0;
    this.#requestDiscretePan({ dx, dy }, `Panned ${dir}`);
  }

  /**
   * Keyboard / Pan Pad / Center pan. WCAG 2.3.1: only direction REVERSALS share the flash budget;
   * steady panning in one direction is never throttled or counted (product decision). A reversal
   * over budget is never dropped: further steps build on the pending target, and the final target
   * is re-clamped and shown as soon as the budget allows.
   */
  #requestDiscretePan(move: { dx: number; dy: number } | 'center', announcement: string | null): void {
    let baseX = this.#state.panX;
    let baseY = this.#state.panY;
    const pending = this.#deferredPan;
    if (pending && pending.fromX === baseX && pending.fromY === baseY) {
      baseX = pending.toX;
      baseY = pending.toY;
    }
    const target = move === 'center' ? { panX: 0, panY: 0 } : this.#clampPanTo(baseX + move.dx, baseY + move.dy);
    this.#applyDiscretePan(target.panX, target.panY, announcement ?? pending?.announcement ?? null);
  }

  #applyDiscretePan(toX: number, toY: number, announcement: string | null): void {
    this.#cancelDeferredPan();
    const { panX, panY } = this.#state;
    if (
      this.#checkContinuousChange('kpan-x', panX, toX, Number.POSITIVE_INFINITY, false) &&
      this.#checkContinuousChange('kpan-y', panY, toY, Number.POSITIVE_INFINITY, false)
    ) {
      this.#state.panX = toX;
      this.#state.panY = toY;
      this.#render();
      this.#emitViewChange();
      if (announcement) this.#announce(announcement);
      return;
    }
    const timer = setTimeout(() => {
      if (this.#deferredPan !== deferred) return;
      this.#deferredPan = null;
      // Anything else that moved the view meanwhile (drag, zoom, reset, API) supersedes this target
      if (this.#state.panX !== deferred.fromX || this.#state.panY !== deferred.fromY) return;
      // Bounds may have changed while waiting (resize, mode): recompute the final position
      const target = this.#clampPanTo(deferred.toX, deferred.toY);
      this.#applyDiscretePan(target.panX, target.panY, deferred.announcement);
    }, this.#flashBudgetWaitMs());
    const deferred = { fromX: panX, fromY: panY, toX, toY, announcement, timer };
    this.#deferredPan = deferred;
  }

  #cancelDeferredPan(): void {
    if (this.#deferredPan) clearTimeout(this.#deferredPan.timer);
    this.#deferredPan = null;
  }

  // ---------- Blink ----------

  #prefersReducedMotion(): boolean {
    if (this.#reducedMotionQuery) return this.#reducedMotionQuery.matches;
    try {
      return Boolean(this.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    } catch {
      return false;
    }
  }

  readonly #handleReducedMotionChange = (): void => {
    if (this.#prefersReducedMotion() && this.#blink && !this.#blink.restoring) {
      this.#stopBlink('stop');
      this.#announce('Blink stopped because your system asks for reduced motion');
    }
    this.#toolbar.sync(this.#state);
  };

  /** The exact listener is removed on disconnect */
  #watchReducedMotion(on: boolean): void {
    if (!on) {
      this.#reducedMotionQuery?.removeEventListener?.('change', this.#handleReducedMotionChange);
      this.#reducedMotionQuery = null;
      return;
    }
    if (this.#reducedMotionQuery) return;
    try {
      const q = this.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
      q?.addEventListener?.('change', this.#handleReducedMotionChange);
      this.#reducedMotionQuery = q;
    } catch {
      this.#reducedMotionQuery = null;
    }
  }

  /** Who blinks: Toggle's pair (A, B) in its effective pair scope, else every image */
  #blinkParticipants(): number[] {
    const st = this.#state;
    const n = st.images.length;
    if (n === 2 || st.toggleScope === 'pair') {
      const { base, compare } = this.#pairRoles();
      return [base, compare];
    }
    return Array.from({ length: n }, (_, i) => i);
  }

  /** Why Blink cannot run now, or null */
  #blinkIneligibility(participants: readonly number[]): string | null {
    const st = this.#state;
    if (!this.isConnected || this.#disposed) return 'unavailable';
    if (st.mode !== 'toggle' || !canCompare(st)) return 'Blink works in Toggle mode';
    if (!isFeatureOn(st, 'controls')) return 'unavailable';
    if (this.#prefersReducedMotion()) return 'Blink is off because your system asks for reduced motion';
    if (participants.some((i) => st.images[i]?.status !== 'loaded')) return 'Blink needs every image loaded';
    return null;
  }

  #toggleBlinkFromUser(): void {
    if (this.#blink && !this.#blink.restoring) {
      this.#stopBlink('stop');
      this.#announce('Blink stopped');
      return;
    }
    this.#startBlink();
  }

  #failBlinkStart(message: string): void {
    this.#blinkErrorReason = message;
    this.#toolbar.sync(this.#state);
    this.#announce(message);
  }

  #startBlink(): void {
    const st = this.#state;
    const participants = this.#blinkParticipants();
    const reason = this.#blinkIneligibility(participants);
    if (reason) {
      if (reason !== 'unavailable') this.#failBlinkStart(reason);
      return;
    }
    // Never roll back a drag in progress (a warp preview has already moved the geometry)
    if (this.#isDragging || this.#pointer.isDraggingWarp() || this.#pointer.isDraggingWipe()) {
      this.#failBlinkStart('Finish the current adjustment first.');
      return;
    }
    // drawImage paints an animation's first frame, not the one shown: a playing participant
    // cannot be blinked without a visible change
    if (participants.some((i) => st.images[i] && !isAnimationFrozen(st.images[i]!, st) && st.images[i]!.animated === true)) {
      this.#failBlinkStart('Pause animations to use Blink.');
      return;
    }
    // Start must not change what is shown: a still equals the live image only for an image verified
    // static by its bytes (an author override or a fallback guess may be a live animation, whose
    // drawImage() is its first frame), or for an animation already paused on its still
    if (
      participants.some((i) => {
        const img = st.images[i];
        return !img || (img.animated === false ? img.staticVerified !== true : !isAnimationFrozen(img, st));
      })
    ) {
      this.#failBlinkStart('Blink is unavailable: every image must be verified static or paused.');
      return;
    }
    // A still is capped at 4096 px; a larger image would visibly change (resampled) at Start
    if (participants.some((i) => Math.max(st.images[i]?.naturalWidth ?? 0, st.images[i]?.naturalHeight ?? 0) > 4096)) {
      this.#failBlinkStart('Blink is unavailable for images larger than 4096 pixels.');
      return;
    }
    // Ticks swap stills drawn now from what each participant shows, never live images: a live
    // animation or a candidate swap cannot show mid-Blink
    const stillsFailure = this.#renderer.beginBlinkStills(participants, st.images);
    if (stillsFailure) {
      this.#failBlinkStart(stillsFailure);
      return;
    }
    this.#blinkErrorReason = null;
    // Restarting inside a restoration keeps the frame on screen
    const prev = this.#blink;
    if (prev?.timer) clearTimeout(prev.timer);
    const home = st.blinkDisplayIndex ?? st.activeIndex;
    const shownIdx = Math.max(0, participants.indexOf(home));
    this.#blinkEpoch += 1;
    this.#blink = {
      epoch: this.#blinkEpoch,
      participants,
      shown: participants.indexOf(home) >= 0 ? shownIdx : 0,
      home: st.activeIndex,
      timer: null,
      lastCommit: performance.now(),
      lastAck: prev?.lastAck ?? null,
      restoring: false,
      supersede: null,
    };
    st.animationsPlaying = false;
    st.blinkParticipants = participants;
    // No visible change at Start: the participant on screen keeps its exact presentation
    st.blinkDisplayIndex = home;
    this.#repairFocusForBlinkLock();
    this.#render();
    this.#scheduleBlinkTick();
    const names = participants.length === 2
      ? `${st.images[participants[0]!]?.label} and ${st.images[participants[1]!]?.label}`
      : 'all images';
    this.#announce(`Blinking ${names}, up to ${this.#blinkRate} switches per second`);
  }

  /** Next switch: nominal interval between commits, but never sooner than the pacing floor */
  #nextBlinkDelay(): number {
    const b = this.#blink!;
    const now = performance.now();
    const nominal = b.lastCommit + 1000 / this.#blinkRate;
    const floor = this.#blinkLastAck + BLINK_MIN_SPACING_MS;
    return Math.max(0, Math.max(nominal, floor) - now);
  }

  #scheduleBlinkTick(): void {
    const b = this.#blink;
    if (!b) return;
    if (b.timer) clearTimeout(b.timer);
    const epoch = b.epoch;
    b.timer = setTimeout(() => this.#blinkTick(epoch), this.#nextBlinkDelay());
  }

  /** Commit a Blink-originated switch, then acknowledge it two animation frames later */
  #commitBlinkSwitch(display: number | null, epoch: number, after: () => void): void {
    const st = this.#state;
    st.blinkDisplayIndex = display;
    this.#renderer.getStageViewport().dataset['blinkShown'] = display === null ? '' : String(display);
    this.#render();
    if (this.#blink) this.#blink.lastCommit = performance.now();
    this.#blinkLastAck = Infinity;
    const win = this.ownerDocument.defaultView;
    const raf = win?.requestAnimationFrame?.bind(win) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
    raf(() =>
      raf(() => {
        this.#blinkLastAck = performance.now();
        if (this.#blink && this.#blink.epoch === epoch) this.#blink.lastAck = this.#blinkLastAck;
        after();
      }),
    );
  }

  #blinkTick(epoch: number): void {
    const b = this.#blink;
    if (!b || b.epoch !== epoch || b.restoring) return;
    b.timer = null;
    // Not yet acknowledged (a withheld frame): wait for it, never compress the spacing
    if (this.#blinkLastAck === Infinity) {
      b.timer = setTimeout(() => this.#blinkTick(epoch), 16);
      return;
    }
    if (this.#blinkIneligibility(b.participants)) {
      this.#stopBlink('stop');
      return;
    }
    if (this.#nextBlinkDelay() > 0) {
      this.#scheduleBlinkTick();
      return;
    }
    b.shown = (b.shown + 1) % b.participants.length;
    this.#commitBlinkSwitch(b.participants[b.shown]!, epoch, () => {
      if (this.#blink && this.#blink.epoch === epoch && !this.#blink.restoring) this.#scheduleBlinkTick();
    });
  }

  /**
   * Stop Blink. `stop`: hand the display back as a paced switch (a restoring phase holds the last
   * frame until it may paint). `mutation`: a transaction that replaces the displayed frame
   * supersedes it, so no restoration. `role`: a role-only change (Flip) that keeps a pending
   * restoration. `teardown`: disconnect or disposal, nothing paints.
   */
  #stopBlink(kind: 'stop' | 'mutation' | 'role' | 'teardown'): void {
    const b = this.#blink;
    if (!b) return;
    if (b.restoring && kind === 'role') return;
    const st = this.#state;
    if (kind === 'mutation') {
      // Decide after the transaction: only a real replacement of the displayed frame supersedes
      // the paced hand-back (a no-op write, or one a guard rejects, does not). A pending
      // restoration keeps its timer meanwhile; ticks stop.
      if (!b.restoring && b.timer) {
        clearTimeout(b.timer);
        b.timer = null;
      }
      if (!b.supersede) {
        b.supersede = { home: st.activeIndex, mode: st.mode, sources: this.#blinkSourcesKey() };
        const epoch = b.epoch;
        queueMicrotask(() => this.#resolveBlinkSupersede(epoch));
      }
      return;
    }
    if (b.timer) clearTimeout(b.timer);
    b.timer = null;
    const finish = (): void => {
      this.#blink = null;
      st.blinkDisplayIndex = null;
      st.blinkParticipants = null;
      this.#renderer.endBlinkStills();
      this.#renderer.getStageViewport().dataset['blinkShown'] = '';
      // The warp target follows what is shown again
      this.#ensureVisibleWarpTarget();
      // The reclamp to the selection's bounds and the hand-back commit in one frame
      this.#reclampPan();
    };
    b.supersede = null;
    const needsRestore = st.blinkDisplayIndex !== null && st.blinkDisplayIndex !== st.activeIndex;
    if (kind === 'teardown' || !needsRestore) {
      finish();
      // Disposal leaves the element attached: show the selection again, unlocked
      if (kind !== 'teardown' || this.isConnected) this.#render();
      return;
    }
    b.restoring = true;
    const epoch = b.epoch;
    const restore = (): void => {
      const cur = this.#blink;
      if (!cur || cur.epoch !== epoch || !cur.restoring) return;
      if (this.#blinkLastAck === Infinity) {
        cur.timer = setTimeout(restore, 16);
        return;
      }
      const wait = this.#blinkLastAck + BLINK_MIN_SPACING_MS - performance.now();
      if (wait > 0) {
        cur.timer = setTimeout(restore, wait);
        return;
      }
      cur.timer = null;
      this.#commitBlinkSwitch(st.activeIndex, epoch, () => undefined);
      finish();
      this.#render();
    };
    this.#render();
    restore();
  }

  /** What the held frame depends on: the participants' sources and the reference box */
  #blinkSourcesKey(): string {
    const st = this.#state;
    const parts = this.#blink?.participants ?? [];
    const ref = computeReferenceDimensions(st.images, st.fitReference, geometryReferenceIndex(st));
    return `${parts.map((i) => `${st.images[i]?.sourceIdentityKey}|${st.images[i]?.currentSrc}`).join('\n')}#${ref.width}x${ref.height}`;
  }

  #resolveBlinkSupersede(epoch: number): void {
    const b = this.#blink;
    if (!b || b.epoch !== epoch || !b.supersede) return;
    const s = b.supersede;
    b.supersede = null;
    const st = this.#state;
    // A relabel is not a replacement: only another mode, selection or sources are
    const replaced = st.mode !== s.mode || st.activeIndex !== s.home || this.#blinkSourcesKey() !== s.sources;
    if (!replaced && b.restoring) return;
    if (replaced) {
      // The transaction replaced the frame: Blink ends now, nothing of it is restored
      if (b.timer) clearTimeout(b.timer);
      this.#blink = null;
      st.blinkDisplayIndex = null;
      st.blinkParticipants = null;
      this.#renderer.endBlinkStills();
      this.#renderer.getStageViewport().dataset['blinkShown'] = '';
      this.#ensureVisibleWarpTarget();
      this.#reclampPan();
      this.#render();
      return;
    }
    this.#stopBlink('stop');
  }

  #setBlinkRate(rate: number): void {
    const next = clamp(Math.round(rate), BLINK_MIN_RATE, BLINK_MAX_RATE);
    if (next === this.#blinkRate) return;
    this.#blinkRate = next;
    // Takes effect from the next tick, with the same minimum spacing
    if (this.#blink && !this.#blink.restoring) this.#scheduleBlinkTick();
    this.#toolbar.sync(this.#state);
  }

  /** While Blink runs, editing an image that is not shown is locked: move focus off locked controls */
  #repairFocusForBlinkLock(): void {
    const active = this.#getActiveElement();
    if (!active) return;
    if (active.closest('[data-blink-lock]') || active.classList.contains('warp-handle') || active.matches('[data-ref="quick-stretch-btn"]')) {
      this.#toolbar.focusBlinkButton();
    }
  }

  #toggleAnimation(): void {
    if (!this.#state.hasAnimatedImages || this.#state.mode === 'difference') return;
    // Play is suppressed while Blink runs
    if (this.#blink) return;
    this.#blinkErrorReason = null;
    this.#state.animationsPlaying = !this.#state.animationsPlaying;
    this.#render();
    this.#announce(this.#state.animationsPlaying ? 'Animation playing' : 'Animation paused');
  }

  #toggleLabels(): void {
    this.#state.showLabels = !this.#state.showLabels;
    this.#render();
    this.#announce(this.#state.showLabels ? 'Image labels shown' : 'Image labels hidden');
  }

  #toggleInspector(): void {
    this.#state.inspectorOpen = !this.#state.inspectorOpen;
    this.#render();
    // Opened from a button in another shadow root (toolbar detached): no `aria-controls` can point
    // at it, so say where it is
    const inspector = this.#regionEls.inspector;
    if (
      this.#state.inspectorOpen &&
      !this.#state.inspectorDetached &&
      !inspector.hidden &&
      this.#regionEls['view-controls'].getRootNode() !== this.#shadow
    ) {
      const beside = inspector.getBoundingClientRect().top < this.#stageShellEl.getBoundingClientRect().bottom - 1;
      this.#announce(`Transform and Align opened ${beside ? 'beside' : 'below'} the image`);
    }
  }

  /** Mode options detached into another root than the mode buttons: where to find them */
  #optionsElsewhere(): string {
    const bar = this.#regionEls.controls;
    if (!this.#regionHost.isDetached('controls') || bar.hidden) return '';
    if (bar.getRootNode() === this.#regionEls['mode-switcher'].getRootNode()) return '';
    return `. Options in ${bar.getAttribute('aria-label') ?? 'Mode options'}.`;
  }

  #selectWarpTargetFromUser(idx: number): void {
    this.#stopBlink('stop');
    const target = clamp(idx, 0, Math.max(0, this.#state.images.length - 1));
    // Retargeting to a currently invisible layer replaces the painted frame: share the flash budget
    if (
      target !== this.#state.warpTargetIndex &&
      this.#state.mode !== 'side-by-side' &&
      !getVisibleImageIndices(this.#state).includes(target) &&
      !this.#guardFrameReplacement()
    ) {
      return;
    }
    if (target !== this.#state.warpTargetIndex) {
      this.#cancelActiveWarpDrag();
    }
    const prevActive = this.#state.activeIndex;
    const prevCompare = this.#state.compareIndex;
    this.#state.warpTargetIndex = target;
    this.#state.warpError = null;
    // Keep the chosen warp target visibly contributing pixels rather than editing an invisible layer
    const visible = getVisibleImageIndices(this.#state);
    if (!visible.includes(target)) {
      if (this.#state.mode === 'toggle') {
        if (this.#state.toggleScope === 'pair') {
          if (target !== this.#state.referenceIndex && target !== this.#state.compareIndex) {
            this.#state.compareIndex = target;
            this.#reflectAttribute('compare-index', String(target));
          }
          this.#state.activeIndex = target;
          this.#reflectAttribute('active-index', String(target));
        } else {
          this.#state.activeIndex = target;
          if (this.#state.images.length >= 2 && this.#state.compareIndex === target) {
            this.#state.compareIndex = (target + 1) % this.#state.images.length;
            this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
          }
          this.#reflectAttribute('active-index', String(target));
        }
      } else if (this.#state.mode === 'onion-skin' && this.#state.onionScope === 'all' && this.#state.images.length > 2) {
        this.#state.onionLayerVisibility[target] = true;
        if (target !== this.#state.activeIndex && this.#state.onionOpacity <= 0) {
          this.#state.onionOpacity = 50;
          this.#reflectAttribute('onion-opacity', '50');
        }
      } else if (this.#state.mode === 'fade' && this.#state.fadeScope === 'sequence' && this.#state.images.length > 2) {
        this.#state.fade = Math.round((target / (this.#state.images.length - 1)) * 100);
        this.#reflectAttribute('fade', String(this.#state.fade));
        // Selection event is emitted once at the end of this method if anything changed
        this.#syncSequenceSelectionToFade(false);
      } else if (this.#state.mode === 'fade') {
        if (target !== this.#state.activeIndex && target !== this.#state.compareIndex) {
          reconcileSelection(this.#state, undefined, target);
          this.#reflectAttribute('active-index', String(this.#state.activeIndex));
          this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
        }
        if (
          (target === this.#state.compareIndex && this.#state.fade <= 0) ||
          (target === this.#state.activeIndex && this.#state.fade >= 100)
        ) {
          this.#state.fade = 50;
          this.#reflectAttribute('fade', '50');
        }
      } else if (this.#state.mode === 'onion-skin') {
        if (target !== this.#state.activeIndex && target !== this.#state.compareIndex) {
          reconcileSelection(this.#state, undefined, target);
          this.#reflectAttribute('active-index', String(this.#state.activeIndex));
          this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
        }
        if (target !== this.#state.activeIndex && this.#state.onionOpacity <= 0) {
          this.#state.onionOpacity = 50;
          this.#reflectAttribute('onion-opacity', '50');
        }
      } else if (this.#state.mode === 'difference') {
        reconcileSelection(this.#state, undefined, target);
        this.#reflectAttribute('active-index', String(this.#state.activeIndex));
        this.#reflectAttribute('compare-index', String(this.#state.compareIndex));
        this.#invalidateAndScheduleDiffMetrics();
      }
    }
    this.#reclampPan();
    this.#render();
    if (this.#state.activeIndex !== prevActive || this.#state.compareIndex !== prevCompare) {
      this.#emitSelectionChange();
    }
  }

  #reclampPan(): void {
    if (!canCompare(this.#state)) {
      this.#state.panX = 0;
      this.#state.panY = 0;
      return;
    }
    const clamped = this.#clampPanTo(this.#state.panX, this.#state.panY);
    this.#state.panX = clamped.panX;
    this.#state.panY = clamped.panY;
  }

  /** Clamp a pan position against the current view (scale, viewport and content bounds) */
  #clampPanTo(panX: number, panY: number): { panX: number; panY: number } {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const bounds = computeContentBounds(
      this.#state.images,
      ref,
      this.#state.fit,
      this.#state.anchor,
      this.#state.offsets,
      this.#state.warps,
      getVisibleImageIndices(this.#state),
      this.#state.mode === 'difference',
    );
    const vp = this.#renderer.getViewportDimensions(this.#state);
    const scale = this.#renderer.getEffectiveScale(this.#state);
    return clampPan(panX, panY, vp, ref, scale, bounds);
  }

  #guardFocusedWarpHandle(): void {
    if (this.#guardingWarpFocus || this.#pointer.isDraggingWarp()) return;
    if (this.#state.fit !== 'warp' || !canCompare(this.#state)) return;
    const active = this.#getActiveElement();
    if (!isHtmlButton(active) || !active.classList.contains('warp-handle')) {
      return;
    }
    const corner = active.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;

    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const targetIdx = this.#state.warpTargetIndex;
    const quad = getImageWarp(this.#state, targetIdx) ?? createDefaultQuad(ref.width, ref.height);
    const offset = getImageOffset(this.#state, targetIdx);
    const pt = quad[CORNER_INDEX[corner]];
    const paneIdx = this.#state.mode === 'side-by-side' ? targetIdx : undefined;
    const vp = this.#renderer.getViewportDimensions(this.#state, paneIdx);
    const scale = this.#renderer.getEffectiveScale(this.#state, paneIdx);
    const screenPt = worldToScreen(
      { x: pt.x + offset.x, y: pt.y + offset.y },
      vp,
      ref,
      this.#state.panX,
      this.#state.panY,
      scale,
    );

    if (screenPt.x < 0 || screenPt.x > vp.width || screenPt.y < 0 || screenPt.y > vp.height) {
      this.#guardingWarpFocus = true;
      try {
        this.#ensureWarpCornerVisible(corner, true);
      } finally {
        this.#guardingWarpFocus = false;
      }
    }
  }

  /** Rolls back any uncommitted warp drag before changing warp target, mode, or fit. */
  #cancelActiveWarpDrag(announce = false): void {
    if (!this.#warpDragSnapshot && !this.#pointer.isDraggingWarp()) return;
    const snap = this.#warpDragSnapshot;
    this.#warpDragSnapshot = null;
    this.#pointer.abortWarpDragSilently();
    if (
      snap &&
      this.#state.images[snap.targetIndex]?.sourceIdentityKey === snap.sourceIdentityKey
    ) {
      if (snap.prevQuad) {
        this.#state.warps[snap.targetIndex] = snap.prevQuad;
      } else {
        delete this.#state.warps[snap.targetIndex];
      }
      this.#state.selectedWarpCorner = snap.prevCorner;
      this.#state.warpError = null;
    }
    if (announce) {
      this.#announce('Warp adjustment cancelled');
    }
  }

  #ensureVisibleWarpTarget(): void {
    if (this.#state.images.length < 2) return;
    const visible = getVisibleImageIndices(this.#state);
    if (visible.length === 0) return;
    if (!visible.includes(this.#state.warpTargetIndex)) {
      this.#cancelActiveWarpDrag();
      // Prefer compareIndex if visible, otherwise last visible (topmost overlay)
      if (visible.includes(this.#state.compareIndex)) {
        this.#state.warpTargetIndex = this.#state.compareIndex;
      } else {
        this.#state.warpTargetIndex = visible[visible.length - 1]!;
      }
    }
  }

  #ensureWarpCornerVisible(corner: WarpCornerKey, fallbackToInputIfUnreachable: boolean): void {
    if (this.#state.fit !== 'warp' || !canCompare(this.#state)) return;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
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

    // Keep margin strictly smaller than computeFitScale padding (16px) so default Fit corners never spuriously auto-pan.
    // With `no-pan` (no auto-pan to nudge it) only a handle outside the viewport counts, the same
    // rule the renderer uses to keep clipped handles out of the Tab order.
    const margin = isFeatureOn(this.#state, 'pan') ? 10 : 0;
    if (
      screenPt.x < margin ||
      screenPt.x > vp.width - margin ||
      screenPt.y < margin ||
      screenPt.y > vp.height - margin
    ) {
      if (!isFeatureOn(this.#state, 'pan')) {
        // `no-pan`: never move the camera. Edit the off-screen corner through the inspector's
        // inputs (with that corner selected) or, without the inspector, leave the invisible handle.
        if (fallbackToInputIfUnreachable) this.#moveFocusOffUnreachableWarpHandle(corner, false);
        return;
      }
      const bounds = computeContentBounds(
        this.#state.images,
        ref,
        this.#state.fit,
        this.#state.anchor,
        this.#state.offsets,
        this.#state.warps,
        getVisibleImageIndices(this.#state),
      );
      const targetPanX = ref.width / 2 - worldPt.x;
      const targetPanY = ref.height / 2 - worldPt.y;
      const clamped = clampPan(targetPanX, targetPanY, vp, ref, scale, bounds);
      this.#state.panX = clamped.panX;
      this.#state.panY = clamped.panY;
      this.#render();
      this.#emitViewChange();

      // Verify corner is actually visible after clamping; if unreachable, keep focus on visible inspector input
      if (fallbackToInputIfUnreachable) {
        const after = worldToScreen(worldPt, vp, ref, this.#state.panX, this.#state.panY, scale);
        if (after.x < 0 || after.x > vp.width || after.y < 0 || after.y > vp.height) {
          this.#moveFocusOffUnreachableWarpHandle(corner, false);
          return;
        }
      }
    }
    if (fallbackToInputIfUnreachable) {
      this.#revealFocusedWarpHandleInPage(corner);
    }
  }

  /**
   * WCAG 2.4.11: the sticky "Fit (Unlock Scroll)" bar is stuck to the bottom of the scrollport while
   * zoomed, so any focused control (Retry, pane headers, warp handles, ...) could sit entirely behind
   * it. Whenever focus lands on a control the bar overlaps, scroll the nearest scroll container so
   * the control clears the bar's actual bounds.
   */
  readonly #handleFocusInRevealFromStickyBar = (e: Event): void => {
    const target = e.composedPath()[0];
    if (!isElementNode(target)) return;
    const bar = this.#shadow.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]');
    if (!bar || bar.hidden || bar.contains(target)) return;
    this.#scrollClearOfStickyBar(target as HTMLElement, bar);
  };

  #scrollClearOfStickyBar(el: HTMLElement, bar: HTMLElement): boolean {
    const r = el.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const overlapX = Math.min(r.right, b.right) - Math.max(r.left, b.left);
    const overlapY = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
    if (overlapX <= 0 || overlapY <= 0) return false;
    const dy = r.bottom - b.top + 8;
    const scroller = this.#findScrollContainer();
    if (scroller) {
      scroller.scrollTop += dy;
    } else {
      this.ownerDocument.defaultView?.scrollBy(0, dy);
    }
    return true;
  }

  /** Nearest ancestor (across shadow boundaries) that scrolls vertically, or null for the viewport. */
  #findScrollContainer(): HTMLElement | null {
    return this.#scrollContainers(false)[0] ?? null;
  }

  /**
   * Boxes that scroll vertically around the stage, nearest first (the viewport not included): in
   * fill an overflowing `.root` first, then ancestors across shadow boundaries (`all`: every one).
   */
  #scrollContainers(all: boolean): HTMLElement[] {
    const found: HTMLElement[] = [];
    if (this.#state.layout === 'fill' && this.#rootEl.scrollHeight > this.#rootEl.clientHeight) {
      found.push(this.#rootEl);
      if (!all) return found;
    }
    const doc = this.ownerDocument;
    const win = doc.defaultView;
    let node: Node | null = this.parentNode;
    while (node) {
      if (node.nodeType === 11) {
        node = (node as ShadowRoot).host ?? null;
        continue;
      }
      if (node.nodeType !== 1) break;
      const el = node as HTMLElement;
      if (el === doc.body || el === doc.documentElement) break;
      const oy = win?.getComputedStyle(el).overflowY ?? '';
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight) {
        found.push(el);
        if (!all) break;
      }
      node = el.parentNode;
    }
    return found;
  }

  // ---------- Inspector placement and panels ----------

  #applyInspectorPlacement(placement: InspectorPlacement): void {
    if (placement === this.#inspectorPlacement) return;
    this.#inspectorPlacement = placement;
    // `start` puts the inspector before the stage in the DOM so Tab order follows the visual order
    this.#regionHost.placeInspector();
  }

  #handleRegionsChanged(detached: PanelRegion[]): void {
    this.#state.inspectorDetached = detached.includes('inspector');
    this.#render();
    this.#dispatch('y11n-regions-change', { detachedRegions: detached } satisfies RegionsChangeDetail);
  }

  /** Transform & Align can be reached: in place, or detached into a panel the user can see */
  #inspectorVisiblyAvailable(): boolean {
    if (!inspectorAvailable(this.#state)) return false;
    return !this.#state.inspectorDetached || isVisiblyUsable(this.#regionEls.inspector, this.#shadow);
  }

  // ---------- layout="fill" ----------

  #applyLayout(layout: LayoutMode): void {
    if (layout === (this.#state.layout ?? 'auto')) return;
    this.#state.layout = layout;
    this.#ancestorCanScroll = layout === 'fill' && this.isConnected && this.#computeAncestorCanScroll();
    this.#syncLayoutObservers();
    this.#reclampPan();
  }

  /** In fill the ResizeObserver also watches the host and `.root`, and a second one the page */
  #syncLayoutObservers(): void {
    const fill = this.#state.layout === 'fill';
    const ro = this.#resizeObserver;
    if (ro) {
      if (fill) {
        ro.observe(this);
        ro.observe(this.#rootEl);
      } else {
        ro.unobserve(this);
        ro.unobserve(this.#rootEl);
      }
    }
    if (fill && this.isConnected && typeof ResizeObserver !== 'undefined') {
      if (!this.#pageResizeObserver) {
        this.#pageResizeObserver = new ResizeObserver(() => this.#recheckFitBar());
        this.#pageResizeObserver.observe(this.ownerDocument.documentElement);
      }
    } else {
      this.#pageResizeObserver?.disconnect();
      this.#pageResizeObserver = null;
    }
  }

  /**
   * The sticky Fit (Unlock Scroll) bar lets zoomed touch users get page scrolling back. A fill
   * comparison hides it while the view controls offer the same Fit action and nothing around it
   * can scroll; in a scrolling page it stays.
   */
  #fitBarSuppressed(): boolean {
    const st = this.#state;
    return st.layout === 'fill' && isFeatureOn(st, 'toolbar') && isFeatureOn(st, 'zoom') && !this.#ancestorCanScroll;
  }

  #recheckFitBar(): void {
    if (this.#state.layout !== 'fill' || !this.isConnected) return;
    const before = this.#ancestorCanScroll;
    this.#ancestorCanScroll = this.#computeAncestorCanScroll();
    if (before !== this.#ancestorCanScroll && !this.#state.isFit) this.#render();
  }

  readonly #handleFillStagePointerDown = (): void => {
    if (this.#state.layout === 'fill' && !this.#state.isFit) this.#recheckFitBar();
  };

  /** Whether any ancestor (across shadow boundaries) or the page has scrollable overflow, either axis */
  #computeAncestorCanScroll(): boolean {
    const doc = this.ownerDocument;
    const win = doc.defaultView;
    if (!win) return false;
    const scrolls = (v: string) => v === 'auto' || v === 'scroll' || v === 'overlay';
    let node: Node | null = this.parentNode;
    while (node) {
      if (node.nodeType === 11) {
        node = (node as ShadowRoot).host ?? null;
        continue;
      }
      if (node.nodeType !== 1) break;
      const el = node as Element;
      if (el === doc.body || el === doc.documentElement) break;
      const cs = win.getComputedStyle(el);
      if (
        (scrolls(cs.overflowY) && el.scrollHeight > el.clientHeight) ||
        (scrolls(cs.overflowX) && el.scrollWidth > el.clientWidth)
      ) {
        return true;
      }
      node = el.parentNode;
    }
    // The viewport scrolls unless <html> (or <body>, propagated from a visible <html>) blocks it
    const page = doc.scrollingElement ?? doc.documentElement;
    const html = win.getComputedStyle(doc.documentElement);
    const body = doc.body ? win.getComputedStyle(doc.body) : null;
    const blocked = (axis: 'overflowX' | 'overflowY') => {
      const h = html[axis];
      if (h === 'hidden' || h === 'clip') return true;
      const b = body?.[axis] ?? 'visible';
      return h === 'visible' && (b === 'hidden' || b === 'clip');
    };
    return (
      (!blocked('overflowY') && page.scrollHeight > page.clientHeight) ||
      (!blocked('overflowX') && page.scrollWidth > page.clientWidth)
    );
  }

  /**
   * In fill, an overflowing `.root` is a scroller the stage's arrow keys do not scroll: make it a
   * Tab stop (WCAG 2.1.1) while it overflows. The tab stop stays while it has focus (removing it
   * would drop focus to <body>) and goes at its blur. Nothing changes in `auto`.
   */
  #ensureScrollerReachable(el: HTMLElement, label: string): void {
    const overflows =
      this.#state.layout === 'fill' &&
      this.isConnected &&
      (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth);
    if (overflows) {
      if (!el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
        this.#rootTabindexAdded = true;
      }
      if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', label);
      return;
    }
    if (!this.#rootTabindexAdded) return;
    if (this.#getActiveElement() === el) {
      el.addEventListener('blur', this.#handleRootBlur, { once: true });
      return;
    }
    el.removeAttribute('tabindex');
    this.#rootTabindexAdded = false;
  }

  readonly #handleRootBlur = (): void => {
    this.#ensureScrollerReachable(this.#rootEl, this.#state.accessibleLabel);
  };

  /**
   * After any camera re-centering, verify the focused handle's FINAL rectangle against the
   * browser window and the sticky unlock bar (WCAG 2.4.7 / 2.4.11). Scroll it into view, and if
   * it is still hidden or covered, move focus to the equivalent inspector coordinate input.
   */
  #revealFocusedWarpHandleInPage(corner: WarpCornerKey): void {
    const handle = this.#shadow.querySelector<HTMLElement>(`.warp-handle[data-corner="${corner}"]`);
    if (!handle || this.#getActiveElement() !== handle || handle.hidden) return;
    const win = this.ownerDocument.defaultView;
    if (!win) return;
    const bar = this.#shadow.querySelector<HTMLElement>('[data-ref="stage-floating-controls"]');
    // In fill the handle is clipped by every scroller around it (`.root`, then each ancestor)
    const scrollers = this.#state.layout === 'fill' ? this.#scrollContainers(true) : this.#scrollContainers(false);
    /**
     * 'partial': clipped or partly covered; 'full': less than a quarter of the handle shows (a
     * sliver beside the sticky bar or a scroll container's edge cannot be seen or aimed at)
     */
    const obscured = (): 'none' | 'partial' | 'full' => {
      const r = handle.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return 'none';
      const vw = win.innerWidth || this.ownerDocument.documentElement.clientWidth;
      const vh = win.innerHeight || this.ownerDocument.documentElement.clientHeight;
      // Visible part: inside the window and the nearest scroll container, minus the sticky bar
      let top = Math.max(r.top, 0);
      let bottom = Math.min(r.bottom, vh);
      let left = Math.max(r.left, 0);
      let right = Math.min(r.right, vw);
      for (const scroller of scrollers) {
        const c = scroller.getBoundingClientRect();
        top = Math.max(top, c.top);
        bottom = Math.min(bottom, c.bottom);
        left = Math.max(left, c.left);
        right = Math.min(right, c.right);
      }
      let visible = Math.max(0, bottom - top) * Math.max(0, right - left);
      if (visible > 0 && bar && !bar.hidden) {
        const b = bar.getBoundingClientRect();
        const overlapX = Math.min(right, b.right) - Math.max(left, b.left);
        const overlapY = Math.min(bottom, b.bottom) - Math.max(top, b.top);
        if (overlapX > 0 && overlapY > 0) visible -= overlapX * overlapY;
      }
      const total = r.width * r.height;
      if (visible < total / 4) return 'full';
      return visible < total - 0.5 ? 'partial' : 'none';
    };
    // With the inspector, any obscuring moves editing there (WCAG 2.4.11 is met with room to
    // spare). Without it, only a handle that cannot be seen at all gives up focus: a partly
    // visible handle stays focusable, matching the renderer's Tab-order rule.
    const tooHidden = (): boolean => {
      const o = obscured();
      return this.#inspectorVisiblyAvailable() ? o !== 'none' : o === 'full';
    };
    const reveal = (): void => {
      if (this.#getActiveElement() !== handle || handle.hidden || !tooHidden()) return;
      try {
        handle.scrollIntoView({ block: 'center', inline: 'center' });
      } catch {
        // Older engines: ignore
      }
      if (tooHidden()) this.#moveFocusOffUnreachableWarpHandle(corner, true);
    };
    reveal();
    // The browser's own focus scrolling runs after focus events and can move the handle back
    // under the sticky bar or a scroll container's edge: check the settled position too
    win.requestAnimationFrame(reveal);
  }

  /**
   * A focused warp handle that cannot be shown: edit that corner through the inspector's
   * coordinate inputs, or, when the inspector is unavailable (`no-inspector`, `no-toolbar`), move
   * focus off the handles (to a visible control or the stage) without opening the hidden inspector.
   */
  #moveFocusOffUnreachableWarpHandle(corner: WarpCornerKey, announce: boolean): void {
    this.#state.selectedWarpCorner = corner;
    if (this.#inspectorVisiblyAvailable()) {
      this.#state.inspectorOpen = true;
      this.#render();
      this.#toolbar.focusWarpXInput();
      if (announce) {
        this.#announce(`${corner.toUpperCase()} handle is out of view; editing its coordinates in the inspector`);
      }
      return;
    }
    this.#render();
    // Other handles may be clipped too: skip all of them
    const overlay = this.#shadow.querySelector<HTMLElement>('[data-ref="warp-overlay"]');
    this.#toolbar.focusFallback(overlay ?? undefined);
    if (announce) {
      this.#announce(`${corner.toUpperCase()} handle is out of view`);
    }
  }

  #setFitFromUser(fit: FitMode): void {
    // Fit changes can replace most of the painted frame (e.g. Actual <-> Stretch in Difference)
    if (fit !== this.#state.fit && !this.#guardFrameReplacement()) return;
    if (fit !== this.#state.fit) this.#stopBlink('stop');
    if (fit !== 'warp') {
      this.#cancelActiveWarpDrag();
    }
    if (fit !== this.#state.fit) this.#endGeometryPin();
    this.#state.fit = fit;
    this.#state.warpError = null;
    if (fit === 'warp') {
      this.#ensureVisibleWarpTarget();
    }
    this.#reclampPan();
    this.#reflectAttribute('fit', fit);
    this.#invalidateAndScheduleDiffMetrics();
    if (!this.#renderOwned()) return;
    this.#emitTransformChange();
    this.#announce(`Fit mode set to ${fit}`);
  }

  #reportInvalidOffsetInput(axis: 'x' | 'y'): void {
    const idx = this.#state.offsetTargetIndex;
    const prev = getImageOffset(this.#state, idx);
    const msg = `Offset ${axis.toUpperCase()} must be a valid number between ${MIN_OFFSET} and ${MAX_OFFSET}; kept ${Math.round(prev[axis])} pixels.`;
    this.#state.offsetError = { message: msg, targetIndex: idx, axis };
    this.#render();
    this.#announce(msg);
  }

  #reportInvalidWarpInput(axis: 'x' | 'y'): void {
    const idx = this.#state.warpTargetIndex;
    const corner = this.#state.selectedWarpCorner;
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const quad = getImageWarp(this.#state, idx) ?? createDefaultQuad(ref.width, ref.height);
    const prevVal = Math.round(quad[CORNER_INDEX[corner]][axis]);
    const msg = `${CORNER_LABELS[corner]} ${axis.toUpperCase()} must be a valid number; kept ${prevVal}.`;
    this.#state.warpError = { message: msg, targetIndex: idx, corner, axis };
    this.#render();
    this.#announce(msg);
  }

  #recordWarpUndo(index: number, prevQuad: Quad | undefined): void {
    const stack = (this.#warpUndoSnapshots[index] ??= []);
    stack.push({
      hasPrev: true,
      prevQuad: prevQuad ? cloneQuad(prevQuad) : undefined,
    });
    if (stack.length > 25) stack.shift();
  }

  #undoWarpFromUser(): void {
    this.#cancelActiveWarpDrag();
    const idx = this.#state.warpTargetIndex;
    const stack = this.#warpUndoSnapshots[idx];
    if (!stack || stack.length === 0) return;
    const snap = stack.pop()!;
    if (stack.length === 0) delete this.#warpUndoSnapshots[idx];
    if (snap.prevQuad) {
      this.#state.warps[idx] = cloneQuad(snap.prevQuad);
    } else {
      delete this.#state.warps[idx];
    }
    this.#state.warpError = null;
    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();
    if (!this.#renderOwned()) return;
    this.#emitTransformChange();
    this.#announce('Undid last warp adjustment');
  }

  #updateOffsetFromUser(axis: 'x' | 'y', valueOrDelta: number, isDelta: boolean): void {
    this.#stopBlink('stop');
    const idx = this.#state.offsetTargetIndex;
    const prev = this.#state.offsets[idx] ?? { x: 0, y: 0 };
    const rawVal = Math.round(isDelta ? prev[axis] + valueOrDelta : valueOrDelta);
    const clampedVal = clamp(rawVal, MIN_OFFSET, MAX_OFFSET);
    const wasClamped = clampedVal !== rawVal;
    const nextOffset = {
      x: axis === 'x' ? clampedVal : prev.x,
      y: axis === 'y' ? clampedVal : prev.y,
    };
    const clampMsg = `Offset ${axis.toUpperCase()} clamped from ${rawVal} to ${clampedVal} pixels (allowed range ${MIN_OFFSET} to ${MAX_OFFSET}).`;
    this.#state.offsetError = wasClamped
      ? { message: clampMsg, targetIndex: idx, axis, isNotice: true }
      : null;
    this.#state.offsets[idx] = nextOffset;
    this.#reclampPan();
    this.#invalidateAndScheduleDiffMetrics();
    if (!this.#renderOwned()) return;
    this.#emitTransformChange();
    this.#announce(wasClamped ? clampMsg : `Offset ${axis.toUpperCase()} set to ${clampedVal} pixels`);
  }

  #updateWarpCornerCoordFromUser(axis: 'x' | 'y', valueOrDelta: number, isDelta: boolean): void {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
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
      true,
      axis,
    );
  }

  #setWarpCornerPoint(
    corner: WarpCornerKey,
    pt: Point2D,
    announceMove: boolean,
    commitEvent: boolean,
    axis?: 'x' | 'y',
    targetIndexOverride?: number,
  ): boolean {
    const ref = computeReferenceDimensions(
      this.#state.images,
      this.#state.fitReference,
      geometryReferenceIndex(this.#state),
    );
    const idx = targetIndexOverride ?? this.#state.warpTargetIndex;
    const prevExisting = this.#state.warps[idx];
    const nextQuad: Quad = cloneQuad(
      prevExisting ?? createDefaultQuad(ref.width, ref.height),
    );
    nextQuad[CORNER_INDEX[corner]] = { x: pt.x, y: pt.y };

    const targetImg = this.#state.images[idx];
    const srcW = targetImg?.naturalWidth || ref.width;
    const srcH = targetImg?.naturalHeight || ref.height;
    // Scale-aware floor based on destination reference area so large->tiny warps succeed cleanly
    const minArea = Math.min(16, Math.max(0.25, ref.width * ref.height * 0.25));
    const outOfRange =
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y) ||
      Math.abs(pt.x) > MAX_WARP_COORD ||
      Math.abs(pt.y) > MAX_WARP_COORD;

    // Validate range, convexity, AND that a renderable CSS matrix3d succeeds
    const isValid =
      !outOfRange &&
      isValidConvexQuad(nextQuad, minArea) &&
      computeCssMatrix3d(srcW, srcH, nextQuad) !== null;

    if (!isValid) {
      const axisPart = axis ? ` ${axis.toUpperCase()}` : '';
      const msg = outOfRange
        ? `${CORNER_LABELS[corner]}${axisPart} value rejected: enter a coordinate between -${MAX_WARP_COORD} and ${MAX_WARP_COORD}.`
        : `${CORNER_LABELS[corner]}${axisPart} value rejected: warp quad must stay strictly convex and renderable (coordinates between -${MAX_WARP_COORD} and ${MAX_WARP_COORD}).`;
      this.#state.warpError = { message: msg, targetIndex: idx, corner, axis };
      this.#dispatch('y11n-warning', {
        code: 'INVALID_WARP_QUAD',
        message: msg,
        imageIndex: idx,
      } satisfies CompareWarningDetail);
      this.#announce(msg);
      this.#render();
      return false;
    }

    if (commitEvent) {
      this.#recordWarpUndo(idx, prevExisting);
    }
    this.#state.warpError = null;
    this.#state.warps[idx] = nextQuad;
    if (commitEvent) {
      this.#reclampPan();
      this.#invalidateAndScheduleDiffMetrics();
    }
    if (!this.#renderOwned()) return true;
    if (commitEvent) {
      this.#emitTransformChange();
    }
    if (announceMove) {
      this.#announce(
        `${corner.toUpperCase()} corner moved to X ${Math.round(pt.x)}, Y ${Math.round(pt.y)}`,
      );
    }
    return true;
  }

  #computeDiffStateKey(includeGain = true): string {
    const a = this.#state.images[this.#state.activeIndex];
    const b = this.#state.images[this.#state.compareIndex];
    const offA = getImageOffset(this.#state, this.#state.activeIndex);
    const offB = getImageOffset(this.#state, this.#state.compareIndex);
    const warpA = getImageWarp(this.#state, this.#state.activeIndex);
    const warpB = getImageWarp(this.#state, this.#state.compareIndex);
    // The effective reference box (a third image loading under Largest/Smallest changes it)
    const ref = computeReferenceDimensions(this.#state.images, this.#state.fitReference, geometryReferenceIndex(this.#state));
    return JSON.stringify([
      this.#state.mode,
      this.#state.activeIndex,
      this.#state.compareIndex,
      this.#state.referenceIndex,
      ref.width,
      ref.height,
      includeGain ? this.#state.diffGain : null,
      this.#state.crispPixels,
      // Vector (SVG) pairs are compared at the display resolution, so they re-measure on zoom
      this.#isVectorPair() ? Math.round(this.#diffDisplayScale() * 100) / 100 : 0,
      a?.animated ?? null,
      b?.animated ?? null,
      a?.requestKey ?? '',
      a?.status ?? '',
      a?.currentSrc ?? '',
      a?.loadRevision ?? 0,
      a?.naturalWidth ?? 0,
      a?.naturalHeight ?? 0,
      b?.requestKey ?? '',
      b?.status ?? '',
      b?.currentSrc ?? '',
      b?.loadRevision ?? 0,
      b?.naturalWidth ?? 0,
      b?.naturalHeight ?? 0,
      this.#state.fit,
      this.#state.fitReference,
      this.#state.anchor,
      offA.x,
      offA.y,
      offB.x,
      offB.y,
      warpA ?? null,
      warpB ?? null,
    ]);
  }

  /** True when either compared image is an SVG (by inspected media kind, else by URL). */
  #isVectorPair(): boolean {
    const isVector = (img: ResolvedImage | undefined): boolean =>
      Boolean(img) &&
      (img!.mediaKind === 'svg' || (img!.mediaKind === undefined && isVectorUrl(img!.currentSrc || img!.src)));
    return (
      isVector(this.#state.images[this.#state.activeIndex]) ||
      isVector(this.#state.images[this.#state.compareIndex])
    );
  }

  /** Device pixels per reference pixel as currently displayed (zoom × devicePixelRatio). */
  #diffDisplayScale(): number {
    const dpr = this.ownerDocument.defaultView?.devicePixelRatio || 1;
    return Math.max(1, this.#renderer.getEffectiveScale(this.#state) * dpr);
  }

  #getDiffPairReadbackKey(): string {
    const a = this.#state.images[this.#state.activeIndex];
    const b = this.#state.images[this.#state.compareIndex];
    if (!a || !b) return '';
    // Unordered (Flip keeps the same pair, so it must not miss the cache and hide the map); a
    // compact digest so long data:/blob: URLs are never retained as cache keys
    const parts = [`${a.requestKey}|${a.currentSrc}`, `${b.requestKey}|${b.currentSrc}`].sort();
    return compactHash(parts.join('||'));
  }

  #rememberDiffReadback(key: string, value: 'readable' | 'blocked' | 'failed'): void {
    if (!key) return;
    this.#diffReadbackCache.delete(key);
    this.#diffReadbackCache.set(key, value);
    while (this.#diffReadbackCache.size > MAX_DIFF_READBACK_CACHE) {
      const oldest = this.#diffReadbackCache.keys().next().value;
      if (oldest === undefined) break;
      this.#diffReadbackCache.delete(oldest);
    }
  }

  /**
   * Invalidate Difference's measurement after any input change. A Gain-only change is presentation:
   * it reuses the stored pixel result and rebuilds only the amplification note (no readback, no
   * computation, no event), and it never strands a pending computation. `force` re-runs the
   * current measurement (Retry, "Measure again", republishing an author description).
   */
  #invalidateAndScheduleDiffMetrics(force = false): void {
    const nextKey = this.#computeDiffStateKey();
    const nextPixelKey = this.#computeDiffStateKey(false);
    const pixelChanged = nextPixelKey !== this.#lastDiffPixelKey;
    this.#lastDiffKey = nextKey;
    this.#lastDiffPixelKey = nextPixelKey;
    const st = this.#state;

    if (!pixelChanged && !force) {
      const cached = this.#lastDiffResult;
      if (cached && cached.summaryCore !== null && st.diffSpatialSummary !== null) {
        const rebuilt = cached.percentChanged !== null && cached.changedPixelCount > 0
          ? `${cached.summaryCore}${formatGainNote(st.diffGain, cached.maxChannelDelta)}`
          : cached.summaryCore;
        const changedText = rebuilt !== st.diffSpatialSummary;
        st.diffSpatialSummary = rebuilt;
        // Under no-controls the status region is the text alternative: keep it describing this Gain
        if (changedText && st.mode === 'difference' && !isFeatureOn(st, 'controls') && canCompare(st)) {
          const a = st.images[st.activeIndex];
          const b = st.images[st.compareIndex];
          const authorDesc = this.#hiddenAuthorDiffText();
          const detail = `${[authorDesc, rebuilt].filter(Boolean).join(' ')} ${diffLegendText(st.diffInvert)}`;
          const text = `Difference ${a?.label ?? 'Base'} vs ${b?.label ?? 'Compare'}: ${detail}`;
          // A result held for a drag carries text too: it must describe this Gain when delivered
          if (this.#heldDiffOutcome) this.#heldDiffOutcome.liveText = text;
          this.#writeDiffLive(text);
        }
      }
      // Nothing settled and nothing pending yet (e.g. first entry): measure
      if (
        this.#diffTimer === null &&
        !this.#hasSettledDiff() &&
        this.#diffAwaitingDecodeKey !== nextPixelKey
      ) {
        this.#scheduleDiffMetrics();
      }
      return;
    }

    this.#lastDiffResult = null;
    this.#heldDiffOutcome = null;
    this.#diffAwaitingDecodeKey = null;
    st.diffPercent = null;
    st.diffPercentLabel = null;
    st.diffUnavailableReason = null;
    st.diffSpatialSummary = null;
    st.diffRegions = [];
    // Preserve cached readback eligibility across transform changes so the CORS notice never blinks out
    const pairKey = this.#getDiffPairReadbackKey();
    const cachedReadback = pairKey ? this.#diffReadbackCache.get(pairKey) : undefined;
    st.diffReadbackState = force && cachedReadback === 'failed' ? 'pending' : (cachedReadback ?? 'pending');
    st.diffCorsBlocked = st.diffReadbackState === 'blocked';
    if (st.diffCorsBlocked) {
      st.diffUnavailableReason = 'Cross-origin (CORS or diff-description required)';
    } else if (st.diffReadbackState === 'failed') {
      st.diffUnavailableReason = 'Difference could not read the image pixels in this browser.';
    }

    // Explicitly clear or replace obsolete Difference status whenever pair/state changes (WCAG 4.1.3)
    if (st.mode !== 'difference') {
      this.#writeDiffLive('');
    } else if (!canCompare(st)) {
      this.#writeDiffLive('Difference needs at least two images.');
    } else {
      const a = st.images[st.activeIndex];
      const b = st.images[st.compareIndex];
      const pairLabel = `${a?.label ?? 'Base'} vs ${b?.label ?? 'Compare'}`;
      if (a?.status === 'error' || b?.status === 'error') {
        this.#writeDiffLive(`Difference ${pairLabel}: unavailable because an image failed to load.${this.#hiddenAuthorDiffText(' ')}`);
      } else if (!st.diffCorsBlocked && st.diffReadbackState !== 'failed') {
        this.#writeDiffLive('');
      }
    }
    this.#scheduleDiffMetrics();
  }

  /** A settled result (or terminal state) exists for the current Difference inputs */
  #hasSettledDiff(): boolean {
    const st = this.#state;
    return (
      st.diffPercent !== null ||
      st.diffPercentLabel !== null ||
      st.diffUnavailableReason !== null
    );
  }

  /**
   * Difference status for assistive technology. Never written during a drag: the last text is
   * held and spoken after the drag settles (provisional values are an accessibility defect).
   */
  #writeDiffLive(text: string): void {
    if (this.#isDragging) {
      this.#heldDiffLive = text;
      return;
    }
    this.#heldDiffLive = null;
    this.#diffStatusLive.textContent = text;
  }

  #scheduleDiffMetrics(): void {
    if (this.#diffTimer !== null) {
      clearTimeout(this.#diffTimer);
      this.#diffTimer = null;
    }
    if (this.#disposed || !this.isConnected) return;
    if (this.#state.mode !== 'difference') {
      this.#writeDiffLive('');
      return;
    }
    if (!canCompare(this.#state)) {
      this.#writeDiffLive(this.#state.images.length > 0 ? 'Difference needs at least two images.' : '');
      return;
    }
    // Keyed without Gain: a Gain change never strands a pending computation
    const scheduledKey = this.#computeDiffStateKey(false);
    const pairKey = this.#getDiffPairReadbackKey();
    const epoch = this.#workEpoch;
    this.#diffTimer = setTimeout(() => {
      this.#diffTimer = null;
      if (epoch !== this.#workEpoch || this.#disposed) return;
      if (this.#state.mode !== 'difference' || !canCompare(this.#state)) {
        this.#writeDiffLive('');
        return;
      }
      if (this.#computeDiffStateKey(false) !== scheduledKey) return;
      this.#runDiffComputation(scheduledKey, pairKey);
    }, 60);
  }

  #runDiffComputation(scheduledKey: string, pairKey: string): void {
    const st = this.#state;
    const version = this.#datasetVersion;
    const epoch = this.#workEpoch;
    // Measure the decoded source selected for the map (frozen still-frame canvas for animated
    // sources), never pixels that must already be painted
    const imgA = this.#renderer.getDiffSourceElement(st.activeIndex, 'difference');
    const imgB = this.#renderer.getDiffSourceElement(st.compareIndex, 'difference');
    const resolvedA = st.images[st.activeIndex];
    const resolvedB = st.images[st.compareIndex];
    // A frozen frame that could not be drawn, stood in for by a hidden <img>: not what is shown
    const stillFailed =
      this.#renderer.isStillUnavailable(st.activeIndex) || this.#renderer.isStillUnavailable(st.compareIndex);
    const pairLabel = `${resolvedA?.label ?? 'Base'} vs ${resolvedB?.label ?? 'Compare'}`;
    if (resolvedA?.status === 'error' || resolvedB?.status === 'error') {
      st.diffUnavailableReason = 'Difference unavailable because an image failed to load.';
      this.#toolbar.sync(st);
      const text = `Difference ${pairLabel}: unavailable because an image failed to load.${this.#hiddenAuthorDiffText(' ')}`;
      this.#settleDiff(scheduledKey, this.#diffOutcome('unavailable', null, 'load-failed'), text);
      return;
    }
    const ref = computeReferenceDimensions(st.images, st.fitReference, geometryReferenceIndex(st));
    const placement = (img: ResolvedImage | undefined, idx: number) =>
      img
        ? computeImagePlacement(
            img.naturalWidth || ref.width,
            img.naturalHeight || ref.height,
            ref,
            st.fit,
            st.anchor,
            getImageOffset(st, idx),
            getImageWarp(st, idx),
          )
        : undefined;
    const result: DiffMetricsResult = stillFailed
      ? {
          percentChanged: null,
          percentLabel: null,
          changedPixelCount: 0,
          totalPixelCount: 0,
          corsBlocked: false,
          unavailableReason: 'Difference could not read the image pixels in this browser.',
          spatialSummary: null,
          regions: [],
          pending: false,
          failure: 'readback',
          sampled: false,
          inconclusive: false,
          maxChannelDelta: 0,
          summaryCore: null,
        }
      : computePixelDiffMetrics(
          imgA,
          imgB,
          ref,
          placement(resolvedA, st.activeIndex),
          placement(resolvedB, st.compareIndex),
          st.diffGain,
          st.crispPixels,
          this.#diffDisplayScale(),
          this.#isVectorPair(),
        );
    if (this.#computeDiffStateKey(false) !== scheduledKey) return;
    // A source still decoding is pending: nothing is published and the previous summary stands.
    // The decode's load event re-schedules; Gain-only changes do not poll meanwhile.
    if (result.pending) {
      this.#diffAwaitingDecodeKey = scheduledKey;
      return;
    }
    this.#diffAwaitingDecodeKey = null;

    const prevReadbackState = st.diffReadbackState;
    this.#lastDiffResult = result;
    st.diffPercent = result.percentChanged;
    st.diffPercentLabel = result.percentLabel;
    st.diffUnavailableReason = result.unavailableReason;
    st.diffCorsBlocked = result.corsBlocked;
    if (result.failure === 'cors') {
      st.diffReadbackState = 'blocked';
      this.#rememberDiffReadback(pairKey, 'blocked');
    } else if (result.failure === 'readback') {
      st.diffReadbackState = 'failed';
      this.#rememberDiffReadback(pairKey, 'failed');
    } else if (result.totalPixelCount > 0) {
      st.diffReadbackState = 'readable';
      this.#rememberDiffReadback(pairKey, 'readable');
    }
    st.diffSpatialSummary = result.spatialSummary;
    st.diffRegions = result.regions;
    if (prevReadbackState !== st.diffReadbackState) {
      this.#renderer.render(st);
      // Rendering can move focus (a notice hides) and a focus listener can replace the inputs:
      // never stamp these numbers onto them
      if (
        this.#datasetVersion !== version ||
        this.#workEpoch !== epoch ||
        this.#computeDiffStateKey(false) !== scheduledKey
      ) {
        return;
      }
    }
    this.#toolbar.sync(st);

    // Publish the settled result into its persistent polite status region (WCAG 4.1.3). With
    // `no-controls` the on-screen breakdown (and the author's description in it) is gone: the
    // status region then carries the author's text equivalent and the legend too (WCAG 1.1.1)
    const authorDesc = this.#hiddenAuthorDiffText();
    let detail = authorDesc
      ? [authorDesc, result.spatialSummary ?? result.unavailableReason].filter(Boolean).join(' ')
      : result.spatialSummary || result.unavailableReason || '';
    // The legend explains a visible map: also the fallback map an authored description keeps on screen
    if (detail && !isFeatureOn(st, 'controls') && (result.failure === null || authorDesc)) {
      detail = `${detail} ${diffLegendText(st.diffInvert)}`;
    }
    const text = detail ? `Difference ${pairLabel}: ${detail}` : '';
    const outcome =
      result.failure === 'cors'
        ? this.#diffOutcome('unavailable', null, 'cors-blocked')
        : result.failure === 'readback'
          ? this.#diffOutcome('unavailable', null, 'readback-failed')
          : this.#diffOutcome('ready', result, null);
    this.#settleDiff(scheduledKey, outcome, text);
  }

  #diffOutcome(
    status: 'ready' | 'unavailable',
    result: DiffMetricsResult | null,
    reason: DiffUnavailableReason | null,
  ): DiffOutcome {
    const st = this.#state;
    return {
      signature: this.#diffSignature(),
      status,
      percentChanged: result ? (result.percentChanged ?? (result.inconclusive ? 0 : null)) : null,
      label: result?.percentLabel ?? null,
      sampled: result?.sampled ?? false,
      inconclusive: result?.inconclusive ?? false,
      reason,
      baseIndex: canCompare(st) ? st.activeIndex : null,
      compareIndex: canCompare(st) ? st.compareIndex : null,
    };
  }

  /** Delivers a settled outcome now, or holds it until the drag in progress ends */
  #settleDiff(pixelKey: string, outcome: DiffOutcome, liveText: string): void {
    if (this.#isDragging) {
      this.#heldDiffOutcome = { pixelKey, outcome, liveText };
      return;
    }
    this.#heldDiffOutcome = null;
    this.#writeDiffLive(liveText);
    this.#publishDiff({ type: 'outcome', outcome });
  }

  /**
   * After a drag ends (rollback, mode or dataset changes and their events included), in a
   * microtask: deliver a held result whose inputs still match, else let the pending computation
   * deliver, else flush the held status text.
   */
  #queueDiffSettle(): void {
    if (this.#diffSettleQueued) return;
    this.#diffSettleQueued = true;
    const epoch = this.#workEpoch;
    queueMicrotask(() => {
      this.#diffSettleQueued = false;
      if (epoch !== this.#workEpoch || this.#isDragging || this.#disposed) return;
      if (this.#diffEnablePending && this.#measureDiff && !this.#heldDiffOutcome) {
        this.#enableDiffPublication();
      }
      this.#diffEnablePending = false;
      const held = this.#heldDiffOutcome;
      this.#heldDiffOutcome = null;
      if (
        held &&
        this.#state.mode === 'difference' &&
        canCompare(this.#state) &&
        held.pixelKey === this.#computeDiffStateKey(false)
      ) {
        this.#heldDiffLive = null;
        this.#diffStatusLive.textContent = held.liveText;
        this.#publishDiff({ type: 'outcome', outcome: { ...held.outcome, signature: this.#diffSignature() } });
        return;
      }
      if (this.#state.mode === 'difference' && this.#diffTimer !== null) return;
      if (this.#heldDiffLive !== null) {
        const text = this.#heldDiffLive;
        this.#heldDiffLive = null;
        this.#diffStatusLive.textContent = text;
      }
    });
  }

  /** Runs a publication transition and dispatches what it returns */
  #publishDiff(event: DiffPublicationEvent): void {
    if (!this.#measureDiff && event.type !== 'disable') return;
    if (this.#disposed && event.type !== 'disable') return;
    const { state, publish } = diffPublicationTransition(this.#diffPublication, event);
    this.#diffPublication = state;
    if (publish) this.#dispatch('y11n-diff-change', publish);
  }

  /** Turning `measure-diff` on: a settled Difference result for the current inputs is published once */
  #enableDiffPublication(): void {
    const st = this.#state;
    if (this.#isDragging || this.#warpDragSnapshot !== null) {
      this.#diffEnablePending = true;
      return;
    }
    this.#diffEnablePending = false;
    const cached =
      st.mode === 'difference' &&
      canCompare(st) &&
      !this.#isDragging &&
      this.#warpDragSnapshot === null &&
      this.#diffTimer === null &&
      this.#lastDiffKey === this.#computeDiffStateKey()
        ? this.#cachedDiffOutcome()
        : null;
    this.#publishDiff({ type: 'enable', cached });
  }

  #cachedDiffOutcome(): DiffOutcome | null {
    const st = this.#state;
    const a = st.images[st.activeIndex];
    const b = st.images[st.compareIndex];
    if (a?.status === 'error' || b?.status === 'error') return this.#diffOutcome('unavailable', null, 'load-failed');
    if (st.diffReadbackState === 'blocked') return this.#diffOutcome('unavailable', null, 'cors-blocked');
    if (st.diffReadbackState === 'failed') return this.#diffOutcome('unavailable', null, 'readback-failed');
    const r = this.#lastDiffResult;
    return r && r.failure === null && !r.pending ? this.#diffOutcome('ready', r, null) : null;
  }

  /**
   * Staleness signature of the committed inputs a measurement describes: the pair, the sources
   * (compact tokens: request generation and load revision), the effective reference box, fit,
   * anchor, offsets, warps (a warp drag's preview is replaced by its committed quad) and Crisp.
   * Not Gain, the mode or the display scale.
   */
  #diffSignature(): string {
    const st = this.#state;
    if (!canCompare(st)) return `n:${st.images.length}`;
    const ref = computeReferenceDimensions(st.images, st.fitReference, geometryReferenceIndex(st));
    const snap = this.#warpDragSnapshot;
    const committedWarp = (idx: number): Quad | null =>
      snap && snap.targetIndex === idx ? (snap.prevQuad ?? null) : (getImageWarp(st, idx) ?? null);
    const token = (img: ResolvedImage | undefined) =>
      img ? `${img.generation}.${img.loadRevision}.${img.status}.${img.naturalWidth}x${img.naturalHeight}` : '-';
    const a = st.activeIndex;
    const b = st.compareIndex;
    // `<identity>#<load state>`: an unavailable summary goes stale only when the identity changes
    // (pair, sources, alignment), not while the same sources reload (Retry, row 9)
    const identity = JSON.stringify([
      a,
      b,
      compactHash(st.images[a]?.sourceIdentityKey ?? ''),
      compactHash(st.images[b]?.sourceIdentityKey ?? ''),
      st.fit,
      st.anchor,
      getImageOffset(st, a),
      getImageOffset(st, b),
      committedWarp(a),
      committedWarp(b),
      st.crispPixels,
      // Under Largest/Smallest another image can change the reference box: the box itself is
      // identity then (a load that leaves it unchanged changes nothing)
      st.fitReference,
      st.fitReference === 'base' ? null : `${ref.width}x${ref.height}`,
    ]).replaceAll('#', '%23');
    return `${identity}#${JSON.stringify([token(st.images[a]), token(st.images[b]), ref.width, ref.height])}`;
  }

  /**
   * Notification boundary: compare the committed inputs with the published summary (stale once on
   * the first mismatch), and report a pair that dropped below two images. Committed changes are
   * published even mid-drag; only preview results wait.
   */
  #checkDiffInputs(): void {
    const st = this.#state;
    const could = this.#lastCouldCompare;
    this.#lastCouldCompare = canCompare(st);
    if (!this.#measureDiff) return;
    if (!canCompare(st)) {
      // Row 2: the pair dropped below two images (not merely: there never was one)
      if (could) this.#publishDiff({ type: 'too-few', signature: this.#diffSignature() });
      return;
    }
    const summary = this.#diffPublication.summary;
    if (summary === null || summary.status === 'stale') return;
    this.#publishDiff({ type: 'inputs', signature: this.#diffSignature() });
  }

  /** "Measure again" after a readback failure: forget the failure for this pair and re-measure */
  #measureAgain(): void {
    const pairKey = this.#getDiffPairReadbackKey();
    if (pairKey) this.#diffReadbackCache.delete(pairKey);
    this.#state.diffReadbackState = 'pending';
    this.#invalidateAndScheduleDiffMetrics(true);
    this.#render();
    this.#announce('Measuring the difference again');
  }

  #updateDatasetStatus(message: string): void {
    this.#datasetStatusLive.textContent = message;
  }

  #syncContributingErrorStatus(): void {
    const failed = this.#renderer.getContributingFailedIndices();
    const sig = failed.map((i) => `${i}:${this.#state.images[i]?.requestKey ?? ''}`).join(',');
    if (sig === this.#lastContributingErrorSig) return;
    this.#lastContributingErrorSig = sig;
    if (failed.length > 0) {
      const labels = failed
        .map((i) => this.#state.images[i]?.label ?? `Image ${i + 1}`)
        .join(', ');
      this.#updateDatasetStatus(`Failed to load ${labels}. Use Retry to reload.`);
    }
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

  #lastWipeContext = '';
  #wipeContextToken = 0;

  #render(): void {
    const st = this.#state;
    // Leaving Wipe, another pair, new sources or a failed side: drop deferred Wipe work first
    const a = st.images[st.activeIndex];
    const b = st.images[st.compareIndex];
    const wipeContext =
      st.mode === 'wipe' && canCompare(st)
        ? `${st.activeIndex}|${st.compareIndex}|${a?.sourceIdentityKey}|${b?.sourceIdentityKey}|${a?.status === 'loaded' && b?.status === 'loaded'}`
        : '';
    if (wipeContext !== this.#lastWipeContext) {
      if (this.#lastWipeContext !== '') this.#dropWipeWork();
      this.#lastWipeContext = wipeContext;
      this.#wipeContextToken += 1;
    }
    const hadFocus = this.#hasFocusInside();
    const activeBeforeSync = this.#getActiveElement();
    this.#toolbar.syncLayoutPanels(this.#state);
    // Zoom leaving Fit re-checks whether anything around a fill comparison can scroll
    if (st.layout === 'fill' && !st.isFit && this.#renderedFit) {
      this.#ancestorCanScroll = this.#computeAncestorCanScroll();
    }
    this.#renderedFit = st.isFit;
    this.#renderer.setFitBarSuppressed(this.#fitBarSuppressed());
    this.#renderer.render(this.#state);
    // After layout: any change that affects the measured raster (e.g. zoom/resize changing the
    // display scale of a vector pair) must invalidate a settled Difference result (WCAG 1.1.1)
    if (this.#state.mode === 'difference' && this.#computeDiffStateKey() !== this.#lastDiffKey) {
      this.#invalidateAndScheduleDiffMetrics();
    }
    this.#toolbar.sync(this.#state);
    this.#syncContributingErrorStatus();
    this.#syncCustomStates();
    this.#guardFocusedWarpHandle();
    this.#repairFocus(hadFocus);
    this.#checkDiffInputs();
    this.#ensureScrollerReachable(this.#rootEl, st.accessibleLabel);
    this.#regionHost.syncAfterRender(st.theme === 'auto' ? null : st.theme, st.accessibleLabel);
    // A detached inspector has no toolbar dot: a user action there that flips whether transforms
    // apply is announced (the inspector-summary line shows it), never per edit
    const transformed = hasActiveTransforms(st);
    if (transformed !== this.#transformed) {
      this.#transformed = transformed;
      const active = this.#getActiveElement();
      const inDetachedPanel =
        (active !== null && active.getRootNode() !== this.#shadow) ||
        (activeBeforeSync !== null && activeBeforeSync.getRootNode() !== this.#shadow);
      if (st.inspectorDetached && inDetachedPanel) {
        this.#announceExtra = transformed ? 'Transforms applied' : 'No transforms applied';
        if (this.#announceTimer === null) this.#announce('');
      }
    }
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
      this.#liveAnnouncer.textContent = '';
      this.#announceSetTimer = setTimeout(() => {
        this.#announceSetTimer = null;
        this.#liveAnnouncer.textContent = this.#announceExtra ? [message, this.#announceExtra].filter(Boolean).join('. ') : message;
        this.#announceExtra = '';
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
    this.#normalizeTwoImageToggle();
    const st = this.#state;
    this.#dispatch('y11n-selection-change', {
      activeIndex: st.activeIndex,
      compareIndex: st.compareIndex,
      // Toggle's Base role is Pair A, apart from the displayed image
      baseIndex: st.mode === 'toggle' ? st.referenceIndex : st.activeIndex,
    } satisfies SelectionChangeDetail);
  }

  #emitTransformChange(): void {
    // Deep-clone mutable geometry records so listeners cannot corrupt internal state
    const offsetsCopy: Record<number, ImageOffset> = {};
    for (const [k, v] of Object.entries(this.#state.offsets)) {
      offsetsCopy[Number(k)] = { x: v.x, y: v.y };
    }
    const warpsCopy: Record<number, Quad> = {};
    for (const [k, q] of Object.entries(this.#state.warps)) {
      warpsCopy[Number(k)] = cloneQuad(q);
    }

    this.#dispatch('y11n-transform-change', {
      fit: this.#state.fit,
      fitReference: this.#state.fitReference,
      anchor: this.#state.anchor,
      offsets: offsetsCopy,
      warps: warpsCopy,
    });
  }

  /** @internal Cleans up pointer & toolbar listeners when needed. */
  public destroyControllers(): void {
    this.#stopBlink('teardown');
    this.#watchReducedMotion(false);
    // The toolbar's disposal closes Help itself, returning focus that was inside it
    this.#disposed = true;
    for (const key of [...this.#deferredSliderTimers.keys()]) this.#cancelDeferredSlider(key);
    this.#cancelDeferredPan();
    this.#advanceWorkEpoch();
    this.#pointer.dispose();
    this.#toolbar.dispose();
  }
}
