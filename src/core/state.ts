import {
  MAX_IMAGES,
  MAX_ZOOM,
  MIN_IMAGES,
  MIN_ZOOM,
  VALID_ANCHORS,
  VALID_FITS,
  VALID_FIT_REFERENCES,
  VALID_INSPECTOR_PLACEMENTS,
  VALID_LAYOUTS,
  VALID_MODES,
  VALID_THEMES,
  type AnchorPoint,
  type CompareFeature,
  type CompareImageInput,
  type CompareMode,
  type CompareState,
  type FitMode,
  type FitReference,
  type InspectorPlacement,
  type LayoutMode,
  type Quad,
  type ResolvedImage,
  type ThemeMode,
} from '../types';
import { clamp } from './math';

/**
 * Normalizes a CORS settings attribute value per HTML: absent = No CORS (undefined);
 * "use-credentials" = Use Credentials; empty string, "anonymous", or any invalid value = Anonymous.
 */
export function normalizeCrossOrigin(value: unknown): 'anonymous' | 'use-credentials' | undefined {
  if (typeof value !== 'string') return undefined;
  // ASCII case-insensitive exact match (no trimming): " use-credentials " is an INVALID value => Anonymous
  return value.toLowerCase() === 'use-credentials' ? 'use-credentials' : 'anonymous';
}

let imageGenerationCounter = 0;

/** Returns a never-reused request generation (see `ResolvedImage.generation`). */
export function nextImageGeneration(): number {
  imageGenerationCounter += 1;
  return imageGenerationCounter;
}

/** True when an `.images` entry has a usable `src` or `srcset` (shared by resolution and retry persistence). */
export function isValidImageInput(item: unknown): item is CompareImageInput {
  if (!item || typeof item !== 'object') return false;
  const { src, srcset } = item as CompareImageInput;
  return (typeof src === 'string' && src.trim() !== '') || (typeof srcset === 'string' && srcset.trim() !== '');
}

export function buildImageSourceIdentity(
  item: Pick<
    CompareImageInput,
    'src' | 'srcset' | 'sizes' | 'crossorigin' | 'referrerpolicy'
  >,
): string {
  return JSON.stringify([
    item.src ?? '',
    item.srcset ?? '',
    item.sizes ?? '',
    normalizeCrossOrigin(item.crossorigin) ?? '',
    item.referrerpolicy ?? '',
  ]);
}

export function buildImageRequestKey(
  item: Pick<
    CompareImageInput,
    'src' | 'srcset' | 'sizes' | 'crossorigin' | 'referrerpolicy'
  >,
  retryToken: number,
): string {
  return JSON.stringify([
    item.src ?? '',
    item.srcset ?? '',
    item.sizes ?? '',
    normalizeCrossOrigin(item.crossorigin) ?? '',
    item.referrerpolicy ?? '',
    retryToken,
  ]);
}

export function parseMode(value: string | null): CompareMode {
  return VALID_MODES.includes(value as CompareMode)
    ? (value as CompareMode)
    : 'side-by-side';
}

/**
 * Parses the `modes` attribute: a space- or comma-separated list of modes, kept in the author's
 * order without duplicates. Unknown tokens are returned separately; an empty result means every
 * mode is allowed.
 */
export function parseModes(value: string | null): { modes: CompareMode[]; unknown: string[] } {
  const modes: CompareMode[] = [];
  const unknown: string[] = [];
  for (const token of (value ?? '').split(/[\s,]+/)) {
    if (token === '') continue;
    if (VALID_MODES.includes(token as CompareMode)) {
      if (!modes.includes(token as CompareMode)) modes.push(token as CompareMode);
    } else {
      unknown.push(token);
    }
  }
  return { modes: modes.length > 0 ? modes : [...VALID_MODES], unknown };
}

export function parseFit(value: string | null): FitMode {
  return VALID_FITS.includes(value as FitMode) ? (value as FitMode) : 'contain';
}

export function parseFitReference(value: string | null): FitReference {
  return VALID_FIT_REFERENCES.includes(value as FitReference)
    ? (value as FitReference)
    : 'base';
}

export function parseAnchor(value: string | null): AnchorPoint {
  return VALID_ANCHORS.includes(value as AnchorPoint)
    ? (value as AnchorPoint)
    : 'center';
}

export function parseTheme(value: string | null): ThemeMode {
  return VALID_THEMES.includes(value as ThemeMode) ? (value as ThemeMode) : 'auto';
}

export function parseLayout(value: string | null): LayoutMode {
  return VALID_LAYOUTS.includes(value as LayoutMode) ? (value as LayoutMode) : 'auto';
}

export function parseInspectorPlacement(value: string | null): InspectorPlacement {
  return VALID_INSPECTOR_PLACEMENTS.includes(value as InspectorPlacement) ? (value as InspectorPlacement) : 'auto';
}

export function parseZoom(value: string | number | null): { zoom: number; isFit: boolean } {
  if (value === null || value === '' || value === 'fit') {
    return { zoom: 0, isFit: true };
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return { zoom: 0, isFit: true };
  }
  return { zoom: Number(clamp(num, MIN_ZOOM, MAX_ZOOM).toFixed(4)), isFit: false };
}

export function parseNumberClamped(
  value: string | number | null,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === null || value === '') return fallback;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return clamp(num, min, max);
}

export function createInitialState(): CompareState {
  return {
    images: [],
    totalSuppliedCount: 0,
    clampedCount: false,
    mode: 'side-by-side',
    allowedModes: VALID_MODES,
    fit: 'contain',
    fitReference: 'base',
    anchor: 'center',
    theme: 'auto',
    layout: 'auto',
    accessibleLabel: 'Image comparison',
    diffDescription: '',
    diffDescriptions: {},

    zoom: 0,
    isFit: true,
    panX: 0,
    panY: 0,

    activeIndex: 0,
    compareIndex: 1,
    referenceIndex: 0,

    toggleScope: 'all',
    fade: 50,
    fadeScope: 'pair',
    onionOpacity: 50,
    onionScope: 'pair',
    onionTint: false,
    onionLayerVisibility: {},
    wipe: 50,
    geometryPin: null,
    blinkDisplayIndex: null,
    blinkParticipants: null,
    diffGain: 1,
    diffInvert: false,
    diffPercent: null,
    diffPercentLabel: null,
    diffUnavailableReason: null,
    diffCorsBlocked: false,
    diffReadbackState: 'pending',
    diffSpatialSummary: null,
    diffRegions: [],

    syncCrosshair: true,
    crispPixels: false,
    showLabels: true,
    wheelToZoom: false,
    shortcutsEnabled: true,
    inspectorOpen: false,
    inspectorDetached: false,
    animationsPlaying: false,
    hasAnimatedImages: false,

    offsetTargetIndex: 1,
    offsets: {},
    offsetError: null,
    warpTargetIndex: 1,
    selectedWarpCorner: 'tl',
    warps: {},
    warpError: null,

    crosshairWorld: null,
    keyboardCrosshairActive: false,

    disabledFeatures: new Set(),
  };
}

/**
 * Resolves incoming image inputs safely (handling sparse arrays and invalid entries
 * atomically before clamping to MAX_IMAGES = 6), preserving natural dimensions/load
 * status only when the full structured source identity matches.
 */
export function resolveImages(
  inputs: readonly CompareImageInput[],
  previous: readonly ResolvedImage[],
): {
  images: ResolvedImage[];
  totalSuppliedCount: number;
  clampedCount: boolean;
  droppedInvalidCount: number;
} {
  const validInputs: CompareImageInput[] = [];
  let droppedInvalidCount = 0;

  if (Array.isArray(inputs)) {
    for (let i = 0; i < inputs.length; i++) {
      if (!(i in inputs)) {
        droppedInvalidCount++;
        continue;
      }
      const item = inputs[i];
      if (!isValidImageInput(item)) {
        droppedInvalidCount++;
        continue;
      }
      validInputs.push(item);
    }
  }

  const totalSuppliedCount = validInputs.length;
  const clampedCount = totalSuppliedCount > MAX_IMAGES;
  const slice = validInputs.slice(0, MAX_IMAGES);

  const prevByIdentity = new Map<string, ResolvedImage>();
  for (const prev of previous) {
    prevByIdentity.set(`${prev.index}:${prev.sourceIdentityKey}`, prev);
  }

  const images: ResolvedImage[] = slice.map((item, index) => {
    const normalizedSrc = typeof item.src === 'string' ? item.src : '';
    const sourceIdentityKey = buildImageSourceIdentity({ ...item, src: normalizedSrc });
    const existing = prevByIdentity.get(`${index}:${sourceIdentityKey}`);
    const altText = typeof item.alt === 'string' ? item.alt.trim() : '';
    const labelText = typeof item.label === 'string' ? item.label.trim() : '';
    const label = labelText || altText || `Image ${index + 1}`;
    const alt = altText || label;
    const retryToken = existing ? existing.retryToken : 0;
    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id : `y11n-img-${index}`,
      index,
      src: normalizedSrc,
      alt,
      label,
      srcset: typeof item.srcset === 'string' ? item.srcset : undefined,
      sizes: typeof item.sizes === 'string' ? item.sizes : undefined,
      crossorigin: normalizeCrossOrigin(item.crossorigin),
      referrerpolicy: typeof item.referrerpolicy === 'string' ? item.referrerpolicy : undefined,
      status: existing ? existing.status : 'loading',
      naturalWidth: existing ? existing.naturalWidth : 0,
      naturalHeight: existing ? existing.naturalHeight : 0,
      retryToken,
      currentSrc: existing ? existing.currentSrc : '',
      loadRevision: existing ? existing.loadRevision : 0,
      sourceIdentityKey,
      requestKey: buildImageRequestKey({ ...item, src: normalizedSrc }, retryToken),
      generation: existing ? existing.generation : nextImageGeneration(),
      // Same source in the same slot (metadata-only edit): keep what inspection learned about it
      mediaKind: existing ? existing.mediaKind : undefined,
      kindCheckedSrc: existing ? existing.kindCheckedSrc : undefined,
      authorAnimated: typeof item.animated === 'boolean' ? item.animated : undefined,
      animated:
        typeof item.animated === 'boolean'
          ? item.animated
          : existing
            ? existing.animated
            : undefined,
      staticVerified: typeof item.animated === 'boolean' ? false : existing?.staticVerified,
      animatedCheckedSrc:
        typeof item.animated === 'boolean'
          ? '__author__'
          : existing
            ? existing.animatedCheckedSrc
            : undefined,
    };
  });

  return { images, totalSuppliedCount, clampedCount, droppedInvalidCount };
}

/**
 * Reconciles activeIndex, compareIndex, referenceIndex, offsetTargetIndex, warpTargetIndex,
 * and onionLayerVisibility after an image list update or index change.
 * Guarantees activeIndex !== compareIndex whenever N >= 2.
 */
export function reconcileSelection(
  state: CompareState,
  desiredActive?: number,
  desiredCompare?: number,
): void {
  const count = state.images.length;
  if (count === 0) {
    state.activeIndex = 0;
    state.compareIndex = 0;
    state.referenceIndex = 0;
    state.offsetTargetIndex = 0;
    state.warpTargetIndex = 0;
    return;
  }

  if (count === 1) {
    state.activeIndex = 0;
    state.compareIndex = 0;
    state.referenceIndex = 0;
    state.offsetTargetIndex = 0;
    state.warpTargetIndex = 0;
    return;
  }

  const prevActive = state.activeIndex;
  const prevCompare = state.compareIndex;

  let nextActive =
    desiredActive !== undefined
      ? clamp(Math.trunc(desiredActive), 0, count - 1)
      : clamp(prevActive, 0, count - 1);
  let nextCompare =
    desiredCompare !== undefined
      ? clamp(Math.trunc(desiredCompare), 0, count - 1)
      : clamp(prevCompare, 0, count - 1);

  if (nextActive === nextCompare) {
    if (desiredActive !== undefined && desiredCompare === undefined) {
      nextCompare =
        prevActive !== nextActive
          ? clamp(prevActive, 0, count - 1)
          : (nextActive + 1) % count;
    } else if (desiredCompare !== undefined && desiredActive === undefined) {
      nextActive =
        prevCompare !== nextCompare
          ? clamp(prevCompare, 0, count - 1)
          : (nextCompare + 1) % count;
    } else {
      nextCompare = (nextActive + 1) % count;
    }
  }

  state.activeIndex = nextActive;
  state.compareIndex = nextCompare;
  state.referenceIndex = clamp(state.referenceIndex, 0, count - 1);
  state.offsetTargetIndex = clamp(state.offsetTargetIndex, 0, count - 1);
  state.warpTargetIndex = clamp(state.warpTargetIndex, 0, count - 1);

  for (let i = 0; i < count; i++) {
    if (state.onionLayerVisibility[i] === undefined) {
      state.onionLayerVisibility[i] = true;
    }
  }
}

/** False when the author turned `feature` off with `no-<feature>` or `barebones` */
export function isFeatureOn(state: CompareState, feature: CompareFeature): boolean {
  return !state.disabledFeatures.has(feature);
}

/** Single-character stage shortcuts: the user's toggle in the help dialog AND the author's `no-shortcuts` */
export function shortcutsActive(state: CompareState): boolean {
  return state.shortcutsEnabled && isFeatureOn(state, 'shortcuts');
}

/**
 * Plain-wheel zoom (the user's Wheel Zoom toggle) only counts while a toggle to turn it off is
 * reachable (mode options bar or Transform & Align); otherwise the wheel scrolls the page
 */
export function plainWheelZoomActive(state: CompareState): boolean {
  if (!state.wheelToZoom) return false;
  if (inspectorAvailable(state)) return true;
  // The other toggle is in Side-by-Side's options: it counts only if that mode can be reached
  return isFeatureOn(state, 'controls') && reachableModes(state).includes('side-by-side');
}

/** Modes the user can be in: the allowed ones while the mode switcher is there, else the current one */
export function reachableModes(state: CompareState): readonly CompareMode[] {
  return isFeatureOn(state, 'toolbar') && isFeatureOn(state, 'mode-switcher')
    ? state.allowedModes
    : [state.mode];
}

/**
 * In place, the Transform & Align panel can only be opened from the toolbar, so it needs both; a
 * detached inspector (hosted by a panel) needs no button, so only `no-inspector` removes it
 */
export function inspectorAvailable(state: CompareState): boolean {
  return isFeatureOn(state, 'inspector') && (isFeatureOn(state, 'toolbar') || state.inspectorDetached === true);
}

/**
 * Whether a toolbar group (mode switcher or view controls) is hidden by the author's opt-outs. In
 * place, `no-toolbar` hides it through its `.toolbar` parent; a detached group needs the clause
 * itself, so there is one writer per node wherever it lives.
 */
export function toolbarGroupHidden(opts: {
  /** The group's own feature (`mode-switcher`) and extra conditions (a single allowed mode) */
  groupOff: boolean;
  toolbarOn: boolean;
  detached: boolean;
}): boolean {
  return opts.groupOff || (!opts.toolbarOn && opts.detached);
}

/**
 * The image whose box is the reference box under `fit-reference="base"`: Flip's pin when set,
 * else `referenceIndex`.
 */
export function geometryReferenceIndex(state: Pick<CompareState, 'geometryPin' | 'referenceIndex' | 'images'>): number {
  const pin = state.geometryPin;
  return pin !== null && pin >= 0 && pin < state.images.length ? pin : state.referenceIndex;
}

/** Normalizes a `wipe` value to an integer percentage in 1–99 (default 50) */
export function parseWipe(value: string | number | null): number {
  if (value === null || value === '') return 50;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 50;
  return clamp(Math.round(num), 1, 99);
}

/**
 * Pair views offer Flip: Side-by-Side, Wipe and Difference, and Toggle, Fade and Onion in their
 * effective pair scope (with exactly two images, every scope is effectively a pair).
 */
export function isPairView(state: CompareState): boolean {
  const n = state.images.length;
  if (n < 2) return false;
  switch (state.mode) {
    case 'side-by-side':
    case 'wipe':
    case 'difference':
      return true;
    case 'toggle':
      return n === 2 || state.toggleScope === 'pair';
    case 'fade':
      return n === 2 || state.fadeScope === 'pair';
    case 'onion-skin':
      return n === 2 || state.onionScope === 'pair';
  }
}

export function canCompare(state: CompareState): boolean {
  return state.images.length >= MIN_IMAGES;
}

export function hasDimensionMismatch(images: readonly ResolvedImage[]): boolean {
  const loaded = images.filter(
    (img) => img.status === 'loaded' && img.naturalWidth > 0 && img.naturalHeight > 0,
  );
  if (loaded.length < 2) return false;
  const first = loaded[0]!;
  return loaded.some(
    (img) => img.naturalWidth !== first.naturalWidth || img.naturalHeight !== first.naturalHeight,
  );
}

export function hasActiveTransforms(state: CompareState): boolean {
  if (state.fit !== 'contain' || state.anchor !== 'center' || state.fitReference !== 'base') {
    return true;
  }
  for (const offset of Object.values(state.offsets)) {
    if (offset.x !== 0 || offset.y !== 0) return true;
  }
  if (Object.keys(state.warps).length > 0) return true;
  return false;
}

export function getImageOffset(state: CompareState, index: number): { x: number; y: number } {
  return state.offsets[index] ?? { x: 0, y: 0 };
}

export function getImageWarp(state: CompareState, index: number): Quad | undefined {
  return state.warps[index];
}

/**
 * Single source of truth for whether an image must be shown as a frozen still frame (WCAG 2.2.2):
 * - unverified (pending) sources are always frozen until classified;
 * - animated sources are frozen unless the user pressed Play, and ALWAYS in Difference so the
 *   map and its text alternative describe the same frame (WCAG 1.1.1).
 */
export function isAnimationFrozen(
  image: Pick<ResolvedImage, 'animated'>,
  state: Pick<CompareState, 'animationsPlaying' | 'mode'>,
): boolean {
  if (image.animated === false) return false;
  if (image.animated === undefined) return true;
  return !state.animationsPlaying || state.mode === 'difference';
}
