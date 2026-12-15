export type CompareMode =
  | 'side-by-side'
  | 'toggle'
  | 'fade'
  | 'wipe'
  | 'onion-skin'
  | 'difference';

export type FitMode = 'none' | 'contain' | 'cover' | 'stretch' | 'warp';

export type FitReference = 'base' | 'largest' | 'smallest';

export type AnchorPoint =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type ThemeMode = 'auto' | 'light' | 'dark';

/** `layout` attribute: `auto` sizes to content, `fill` fills the box the container gives it */
export type LayoutMode = 'auto' | 'fill';

/**
 * `inspector-placement` attribute: `auto` docks Transform & Align at the inline end on wide
 * containers (≥ 860px) and stacks it below the stage otherwise; `end` / `start` dock it at that side
 * from 520px; `bottom` always stacks it
 */
export type InspectorPlacement = 'auto' | 'end' | 'start' | 'bottom';

export type { PanelRegion, PanelWarningDetail, RegionsChangeDetail } from './component/panel-protocol';

/**
 * Optional features an author can turn off with a `no-<feature>` attribute (or all at once with
 * `barebones`). Turning a feature off removes its UI and its pointer/keyboard input; the matching
 * properties and attributes (e.g. `zoom`, `mode`) keep working for programmatic control.
 */
export type CompareFeature =
  | 'toolbar'
  | 'mode-switcher'
  | 'controls'
  | 'inspector'
  | 'status-bar'
  | 'labels'
  | 'help'
  | 'zoom'
  | 'pan'
  | 'shortcuts'
  | 'crosshair';

export type ToggleScope = 'all' | 'pair';
export type FadeScope = 'pair' | 'sequence';
export type OnionScope = 'pair' | 'all';
export type WarpCornerKey = 'tl' | 'tr' | 'br' | 'bl';

export interface Point2D {
  x: number;
  y: number;
}

/** Destination quad in reference-frame world coordinates: [TL, TR, BR, BL]. */
export type Quad = [Point2D, Point2D, Point2D, Point2D];

export interface ImageOffset {
  x: number;
  y: number;
}

export interface Bounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CompareImageInput {
  id?: string;
  src?: string;
  alt: string;
  label?: string;
  srcset?: string;
  sizes?: string;
  crossorigin?: string;
  referrerpolicy?: string;
  animated?: boolean;
}

export type ImageLoadStatus = 'loading' | 'loaded' | 'error';

export interface ResolvedImage {
  id: string;
  index: number;
  src: string;
  alt: string;
  label: string;
  srcset?: string;
  sizes?: string;
  crossorigin?: string;
  referrerpolicy?: string;
  status: ImageLoadStatus;
  naturalWidth: number;
  naturalHeight: number;
  retryToken: number;
  currentSrc: string;
  loadRevision: number;
  sourceIdentityKey: string;
  requestKey: string;
  /**
   * Monotonic request generation: unique per load request, survives removal/re-addition of the same
   * URL (never reused), preserved across metadata-only edits, bumped on every Retry.
   */
  generation: number;
  /** URL of the request that last failed (selected srcset candidate or src); Retry revalidates it. */
  lastFailedUrl?: string;
  /** Media kind read by animation inspection ('svg' => compared as vector in Difference). */
  mediaKind?: 'svg' | 'raster';
  /** Source URL whose media kind was inspected for an author-declared (animated) image. */
  kindCheckedSrc?: string;
  authorAnimated?: boolean;
  animated?: boolean;
  /** `animated === false` was established by inspecting the bytes (not an author override or a fallback guess) */
  staticVerified?: boolean;
  animatedCheckedSrc?: string;
}

export interface Dimensions {
  width: number;
  height: number;
}

export interface ViewportTransform {
  zoom: number;
  isFit: boolean;
  panX: number;
  panY: number;
}

export interface ImagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  clipToRef: boolean;
  matrix3d: string | null;
}

export interface DiffRegionSummary {
  region: string;
  percentChanged: number;
  changedCount: number;
  label: string;
}

export interface WarpFieldError {
  message: string;
  targetIndex: number;
  corner: WarpCornerKey;
  axis?: 'x' | 'y';
}

export interface OffsetFieldError {
  message: string;
  targetIndex: number;
  axis: 'x' | 'y';
  isNotice?: boolean;
}

export interface CompareWarningDetail {
  code:
    | 'MAX_IMAGES_EXCEEDED'
    | 'INVALID_WARP_QUAD'
    | 'IMAGE_LOAD_ERROR'
    | 'INVALID_IMAGE_INPUT'
    | 'INVALID_MODES'
    | 'CROSS_REALM_ADOPTION';
  message: string;
  totalCount?: number;
  activeCount?: number;
  imageIndex?: number;
}

export interface CompareState {
  images: ResolvedImage[];
  totalSuppliedCount: number;
  clampedCount: boolean;
  mode: CompareMode;
  /** Modes the user can switch between (`modes` attribute), in the author's order; never empty */
  allowedModes: readonly CompareMode[];
  fit: FitMode;
  fitReference: FitReference;
  anchor: AnchorPoint;
  theme: ThemeMode;
  /** `layout` attribute (optional so existing state literals keep compiling; absent = `auto`) */
  layout?: LayoutMode;
  accessibleLabel: string;
  diffDescription: string;
  diffDescriptions: Record<string, string>;

  // Camera (world-space)
  zoom: number;
  isFit: boolean;
  panX: number;
  panY: number;

  // Selection
  activeIndex: number;
  compareIndex: number;
  referenceIndex: number;

  // Mode-specific controls
  toggleScope: ToggleScope;
  fade: number;
  fadeScope: FadeScope;
  onionOpacity: number;
  onionScope: OnionScope;
  onionTint: boolean;
  onionLayerVisibility: Record<number, boolean>;
  /** Wipe divider position as a percentage (1–99) of the stage viewport's width (painted value) */
  wipe: number;
  /**
   * Geometry reference pinned by Flip: the image whose box defines the reference box under
   * `fit-reference="base"`, held apart from the Base role until Base really changes. `null`: the
   * geometry reference is `referenceIndex`.
   */
  geometryPin: number | null;
  /** Blink (Toggle): the image the stage shows instead of the selection, or null when not blinking */
  blinkDisplayIndex: number | null;
  /** Blink participants while it runs or restores (pan bounds are their union), else null */
  blinkParticipants: readonly number[] | null;
  diffGain: number;
  diffInvert: boolean;
  diffPercent: number | null;
  diffPercentLabel: string | null;
  diffUnavailableReason: string | null;
  diffCorsBlocked: boolean;
  diffReadbackState: 'pending' | 'readable' | 'blocked' | 'failed';
  diffSpatialSummary: string | null;
  diffRegions: DiffRegionSummary[];

  // Visual helpers & ergonomics
  syncCrosshair: boolean;
  crispPixels: boolean;
  showLabels: boolean;
  wheelToZoom: boolean;
  shortcutsEnabled: boolean;
  inspectorOpen: boolean;
  /**
   * @internal Not part of the public API: Transform & Align is hosted by a `<y11n-compare-panel>`.
   * Optional so existing state literals keep compiling; absent reads as `false`.
   */
  inspectorDetached?: boolean;
  animationsPlaying: boolean;
  hasAnimatedImages: boolean;

  // Per-image alignment & warp
  offsetTargetIndex: number;
  offsets: Record<number, ImageOffset>;
  offsetError: OffsetFieldError | null;
  warpTargetIndex: number;
  selectedWarpCorner: WarpCornerKey;
  warps: Record<number, Quad>;
  warpError: WarpFieldError | null;

  // Live synced crosshair in world coordinates (null when pointer left & keyboard crosshair off)
  crosshairWorld: Point2D | null;
  keyboardCrosshairActive: boolean;

  /** Features turned off by `no-<feature>` / `barebones` attributes */
  disabledFeatures: ReadonlySet<CompareFeature>;
}

/** Why Difference has no measurement for the current inputs (see `y11n-diff-change`) */
export type DiffUnavailableReason =
  | 'too-few-images'
  | 'load-failed'
  | 'cors-blocked'
  | 'readback-failed'
  | 'disabled';

/**
 * Detail of `y11n-diff-change` and the value of `diffSummary` (`measure-diff`). Frozen.
 * `revision` counts published measurements; it does not advance for `stale` or `unavailable`.
 */
export interface DiffChangeDetail {
  readonly status: 'ready' | 'stale' | 'unavailable';
  readonly revision: number;
  /** Share of the reference box where the two black-matted layers differ at all, 0–100 */
  readonly percentChanged: number | null;
  /** Formatted value as shown in the Difference panel, e.g. "12.5%" or "~0.4% (sampled)" */
  readonly label: string | null;
  /** The comparison ran on a downsampled grid */
  readonly sampled: boolean;
  /** A sampled comparison found no difference; finer differences may remain */
  readonly inconclusive: boolean;
  readonly reason: DiffUnavailableReason | null;
  readonly baseIndex: number | null;
  readonly compareIndex: number | null;
}

export interface SelectionChangeDetail {
  /** The displayed image (Toggle) or the Base image (other modes) */
  activeIndex: number;
  compareIndex: number;
  /** The Base role: Pair A in Toggle Pair, otherwise equal to `activeIndex` */
  baseIndex: number;
}

export const MIN_IMAGES = 2;
export const MAX_IMAGES = 6;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 16;
export const MIN_OFFSET = -4000;
export const MAX_OFFSET = 4000;
export const MAX_WARP_COORD = 1_000_000;

export const VALID_MODES: readonly CompareMode[] = [
  'side-by-side',
  'toggle',
  'fade',
  'wipe',
  'onion-skin',
  'difference',
];

export const VALID_FITS: readonly FitMode[] = [
  'none',
  'contain',
  'cover',
  'stretch',
  'warp',
];

export const VALID_FIT_REFERENCES: readonly FitReference[] = [
  'base',
  'largest',
  'smallest',
];

export const VALID_ANCHORS: readonly AnchorPoint[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export const FEATURES: readonly CompareFeature[] = [
  'toolbar',
  'mode-switcher',
  'controls',
  'inspector',
  'status-bar',
  'labels',
  'help',
  'zoom',
  'pan',
  'shortcuts',
  'crosshair',
];

export const VALID_THEMES: readonly ThemeMode[] = ['auto', 'light', 'dark'];

export const VALID_LAYOUTS: readonly LayoutMode[] = ['auto', 'fill'];

export const VALID_INSPECTOR_PLACEMENTS: readonly InspectorPlacement[] = ['auto', 'end', 'start', 'bottom'];
