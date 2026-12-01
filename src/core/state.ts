import {
  MAX_IMAGES,
  MAX_ZOOM,
  MIN_IMAGES,
  MIN_ZOOM,
  VALID_ANCHORS,
  VALID_FITS,
  VALID_FIT_REFERENCES,
  VALID_MODES,
  VALID_THEMES,
  type AnchorPoint,
  type CompareImageInput,
  type CompareMode,
  type CompareState,
  type FitMode,
  type FitReference,
  type Quad,
  type ResolvedImage,
  type ThemeMode,
} from '../types';
import { clamp } from './math';

export function buildImageRequestKey(
  item: Pick<
    CompareImageInput,
    'src' | 'srcset' | 'sizes' | 'crossorigin' | 'referrerpolicy'
  >,
  retryToken: number,
): string {
  return `${item.src}|${item.srcset ?? ''}|${item.sizes ?? ''}|${item.crossorigin ?? ''}|${item.referrerpolicy ?? ''}|${retryToken}`;
}

export function parseMode(value: string | null): CompareMode {
  return VALID_MODES.includes(value as CompareMode)
    ? (value as CompareMode)
    : 'side-by-side';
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

export function parseZoom(value: string | number | null): { zoom: number; isFit: boolean } {
  if (value === null || value === '' || value === 'fit') {
    return { zoom: 0, isFit: true };
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return { zoom: 0, isFit: true };
  }
  return { zoom: clamp(num, MIN_ZOOM, MAX_ZOOM), isFit: false };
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
    fit: 'contain',
    fitReference: 'base',
    anchor: 'center',
    theme: 'auto',
    accessibleLabel: 'Image comparison',
    diffDescription: '',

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
    diffGain: 1,
    diffInvert: false,
    diffPercent: null,
    diffUnavailableReason: null,
    diffSpatialSummary: null,
    diffRegions: [],

    syncCrosshair: true,
    crispPixels: false,
    showLabels: true,
    wheelToZoom: false,
    shortcutsEnabled: true,
    inspectorOpen: false,

    offsetTargetIndex: 1,
    offsets: {},
    warpTargetIndex: 1,
    selectedWarpCorner: 'tl',
    warps: {},
    warpError: null,

    crosshairWorld: null,
  };
}

/**
 * Resolves incoming image inputs, enforcing the maximum of 6 images while
 * preserving existing natural dimensions/load status only when the full
 * source identity (src, srcset, sizes, crossorigin, referrerpolicy) matches.
 */
export function resolveImages(
  inputs: readonly CompareImageInput[],
  previous: readonly ResolvedImage[],
): {
  images: ResolvedImage[];
  totalSuppliedCount: number;
  clampedCount: boolean;
} {
  const totalSuppliedCount = inputs.length;
  const clampedCount = totalSuppliedCount > MAX_IMAGES;
  const slice = inputs.slice(0, MAX_IMAGES);

  const prevByIdentity = new Map<string, ResolvedImage>();
  for (const prev of previous) {
    const baseIdentity = buildImageRequestKey(prev, 0);
    prevByIdentity.set(`${prev.index}:${baseIdentity}`, prev);
  }

  const images: ResolvedImage[] = slice.map((item, index) => {
    const baseIdentity = buildImageRequestKey(item, 0);
    const existing = prevByIdentity.get(`${index}:${baseIdentity}`);
    const label = item.label?.trim() || item.alt.trim() || `Image ${index + 1}`;
    const alt = item.alt.trim() || label;
    const retryToken = existing ? existing.retryToken : 0;
    return {
      id: item.id || `y11n-img-${index}`,
      index,
      src: item.src,
      alt,
      label,
      srcset: item.srcset,
      sizes: item.sizes,
      crossorigin: item.crossorigin,
      referrerpolicy: item.referrerpolicy,
      status: existing ? existing.status : 'loading',
      naturalWidth: existing ? existing.naturalWidth : 0,
      naturalHeight: existing ? existing.naturalHeight : 0,
      retryToken,
      requestKey: buildImageRequestKey(item, retryToken),
    };
  });

  return { images, totalSuppliedCount, clampedCount };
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
