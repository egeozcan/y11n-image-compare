import {
  MAX_ZOOM,
  MIN_ZOOM,
  type AnchorPoint,
  type Bounds2D,
  type CompareState,
  type Dimensions,
  type FitMode,
  type FitReference,
  type ImageOffset,
  type ImagePlacement,
  type Point2D,
  type Quad,
  type ResolvedImage,
} from '../types';
import { computeCssMatrix3d, createDefaultQuad } from './homography';

const MIN_FIT_SCALE = 1e-4;
const MIN_SAFE_SCALE = 1e-5;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function getAnchorFactors(anchor: AnchorPoint): { ax: number; ay: number } {
  switch (anchor) {
    case 'top-left':
      return { ax: 0, ay: 0 };
    case 'top-center':
      return { ax: 0.5, ay: 0 };
    case 'top-right':
      return { ax: 1, ay: 0 };
    case 'center-left':
      return { ax: 0, ay: 0.5 };
    case 'center':
      return { ax: 0.5, ay: 0.5 };
    case 'center-right':
      return { ax: 1, ay: 0.5 };
    case 'bottom-left':
      return { ax: 0, ay: 1 };
    case 'bottom-center':
      return { ax: 0.5, ay: 1 };
    case 'bottom-right':
      return { ax: 1, ay: 1 };
  }
}

/**
 * Computes the virtual reference-frame dimensions from loaded images only.
 * Failed/errored images are excluded so broken URLs never collapse or distort layout.
 */
export function computeReferenceDimensions(
  images: readonly ResolvedImage[],
  fitReference: FitReference,
  referenceIndex: number,
): Dimensions {
  const loaded = images.filter(
    (img) => img.status === 'loaded' && img.naturalWidth > 0 && img.naturalHeight > 0,
  );

  if (loaded.length === 0) {
    return { width: 800, height: 600 };
  }

  if (fitReference === 'base') {
    const baseImg = images[referenceIndex];
    if (
      baseImg &&
      baseImg.status === 'loaded' &&
      baseImg.naturalWidth > 0 &&
      baseImg.naturalHeight > 0
    ) {
      return { width: baseImg.naturalWidth, height: baseImg.naturalHeight };
    }
    const first = loaded[0]!;
    return { width: first.naturalWidth, height: first.naturalHeight };
  }

  if (fitReference === 'largest') {
    let maxW = 0;
    let maxH = 0;
    for (const img of loaded) {
      if (img.naturalWidth > maxW) maxW = img.naturalWidth;
      if (img.naturalHeight > maxH) maxH = img.naturalHeight;
    }
    return { width: maxW, height: maxH };
  }

  let minW = Number.POSITIVE_INFINITY;
  let minH = Number.POSITIVE_INFINITY;
  for (const img of loaded) {
    if (img.naturalWidth < minW) minW = img.naturalWidth;
    if (img.naturalHeight < minH) minH = img.naturalHeight;
  }
  return { width: minW, height: minH };
}

/**
 * Computes the Auto-Fit scale factor for a viewport box and reference frame.
 * Allowed to go below MIN_ZOOM (down to 1e-4) so very large images (e.g. 8000x6000)
 * genuinely fit inside the stage without cropping.
 */
export function computeFitScale(
  viewport: Dimensions,
  ref: Dimensions,
  padding = 16,
): number {
  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);
  const scale = Math.min(availW / Math.max(1, ref.width), availH / Math.max(1, ref.height));
  return clamp(scale, MIN_FIT_SCALE, MAX_ZOOM);
}

/** Projects a world-space point (relative to reference frame top-left) to viewport CSS pixels. */
export function worldToScreen(
  worldPt: Point2D,
  viewport: Dimensions,
  ref: Dimensions,
  panX: number,
  panY: number,
  effectiveScale: number,
): Point2D {
  return {
    x: viewport.width / 2 + (worldPt.x - ref.width / 2 + panX) * effectiveScale,
    y: viewport.height / 2 + (worldPt.y - ref.height / 2 + panY) * effectiveScale,
  };
}

/** Projects a viewport CSS pixel coordinate back into reference-frame world space. */
export function screenToWorld(
  screenPt: Point2D,
  viewport: Dimensions,
  ref: Dimensions,
  panX: number,
  panY: number,
  effectiveScale: number,
): Point2D {
  const safeScale = Math.max(MIN_SAFE_SCALE, effectiveScale);
  return {
    x: (screenPt.x - viewport.width / 2) / safeScale + ref.width / 2 - panX,
    y: (screenPt.y - viewport.height / 2) / safeScale + ref.height / 2 - panY,
  };
}

/**
 * Computes the union bounding box in world coordinates of the reference frame and
 * all visible transformed images (including Actual-size overhangs, offsets, and warps).
 */
export function computeContentBounds(
  images: readonly ResolvedImage[],
  ref: Dimensions,
  fit: FitMode,
  anchor: AnchorPoint,
  offsets: Readonly<Record<number, ImageOffset>>,
  warps: Readonly<Record<number, Quad>>,
  visibleIndices?: readonly number[],
  clipToRef = false,
): Bounds2D {
  if (clipToRef) {
    return { minX: 0, minY: 0, maxX: ref.width, maxY: ref.height };
  }
  let minX = 0;
  let minY = 0;
  let maxX = ref.width;
  let maxY = ref.height;

  const indices = visibleIndices ?? images.map((img) => img.index);
  for (const idx of indices) {
    const img = images[idx];
    if (!img) continue;
    const offset = offsets[idx] ?? { x: 0, y: 0 };
    if (fit === 'warp') {
      const quad = warps[idx] ?? createDefaultQuad(ref.width, ref.height);
      for (const pt of quad) {
        minX = Math.min(minX, pt.x + offset.x);
        minY = Math.min(minY, pt.y + offset.y);
        maxX = Math.max(maxX, pt.x + offset.x);
        maxY = Math.max(maxY, pt.y + offset.y);
      }
      continue;
    }

    const imgW = img.naturalWidth || ref.width;
    const imgH = img.naturalHeight || ref.height;
    const placement = computeImagePlacement(imgW, imgH, ref, fit, anchor, offset, warps[idx]);
    const left = placement.clipToRef ? Math.max(0, placement.x) : placement.x;
    const top = placement.clipToRef ? Math.max(0, placement.y) : placement.y;
    const right = placement.clipToRef
      ? Math.min(ref.width, placement.x + placement.width * placement.scaleX)
      : placement.x + placement.width * placement.scaleX;
    const bottom = placement.clipToRef
      ? Math.min(ref.height, placement.y + placement.height * placement.scaleY)
      : placement.y + placement.height * placement.scaleY;

    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Clamps world-space pan based on actual transformed visible-content bounds so that:
 * 1. Every edge of any visible image (including Actual-size overhangs, offsets, and warp corners)
 *    is reachable by panning.
 * 2. At least `minOverlapPx` (up to half the visible content width/height) remains inside the
 *    viewport so the content can never be lost completely off-screen.
 */
export function clampPan(
  panX: number,
  panY: number,
  viewport: Dimensions,
  ref: Dimensions,
  effectiveScale: number,
  bounds?: Bounds2D,
): { panX: number; panY: number } {
  const safeScale = Math.max(MIN_SAFE_SCALE, effectiveScale);
  const b = bounds ?? { minX: 0, minY: 0, maxX: ref.width, maxY: ref.height };
  const contentW = Math.max(1, b.maxX - b.minX);
  const contentH = Math.max(1, b.maxY - b.minY);

  const overlapX = Math.min(64, (contentW * safeScale) / 2, viewport.width / 2) / safeScale;
  const overlapY = Math.min(64, (contentH * safeScale) / 2, viewport.height / 2) / safeScale;
  const halfVpWorldX = viewport.width / (2 * safeScale);
  const halfVpWorldY = viewport.height / (2 * safeScale);

  // Keep content right edge >= left viewport edge + overlapX,
  // and content left edge <= right viewport edge - overlapX.
  const minPanX = ref.width / 2 - b.maxX - halfVpWorldX + overlapX;
  const maxPanX = ref.width / 2 - b.minX + halfVpWorldX - overlapX;
  const minPanY = ref.height / 2 - b.maxY - halfVpWorldY + overlapY;
  const maxPanY = ref.height / 2 - b.minY + halfVpWorldY - overlapY;

  return {
    panX: minPanX <= maxPanX ? clamp(panX, minPanX, maxPanX) : (minPanX + maxPanX) / 2,
    panY: minPanY <= maxPanY ? clamp(panY, minPanY, maxPanY) : (minPanY + maxPanY) / 2,
  };
}

/**
 * Computes new (zoom, panX, panY) when zooming around a specific screen coordinate
 * so the world pixel under the cursor stays stationary.
 */
export function zoomAroundScreenPoint(
  screenPt: Point2D,
  viewport: Dimensions,
  ref: Dimensions,
  currentPanX: number,
  currentPanY: number,
  currentScale: number,
  targetZoom: number,
  bounds?: Bounds2D,
  minZoom = MIN_ZOOM,
): { zoom: number; panX: number; panY: number } {
  const nextZoom = clamp(targetZoom, Math.min(minZoom, MIN_ZOOM), MAX_ZOOM);
  const worldUnderCursor = screenToWorld(
    screenPt,
    viewport,
    ref,
    currentPanX,
    currentPanY,
    currentScale,
  );
  const rawPanX =
    (screenPt.x - viewport.width / 2) / nextZoom + ref.width / 2 - worldUnderCursor.x;
  const rawPanY =
    (screenPt.y - viewport.height / 2) / nextZoom + ref.height / 2 - worldUnderCursor.y;
  const clamped = clampPan(rawPanX, rawPanY, viewport, ref, nextZoom, bounds);
  return {
    zoom: nextZoom,
    panX: clamped.panX,
    panY: clamped.panY,
  };
}

/**
 * Computes new (zoom, panX, panY) for a two-finger pinch gesture that simultaneously
 * scales AND translates so the world point under `startMid` lands on `currentMid`.
 */
export function zoomAndPanPinch(
  startMid: Point2D,
  currentMid: Point2D,
  viewport: Dimensions,
  ref: Dimensions,
  startPanX: number,
  startPanY: number,
  startScale: number,
  targetZoom: number,
  bounds?: Bounds2D,
  minZoom = MIN_ZOOM,
): { zoom: number; panX: number; panY: number } {
  const nextZoom = clamp(targetZoom, Math.min(minZoom, MIN_ZOOM), MAX_ZOOM);
  const worldAnchor = screenToWorld(
    startMid,
    viewport,
    ref,
    startPanX,
    startPanY,
    startScale,
  );
  const rawPanX =
    (currentMid.x - viewport.width / 2) / nextZoom + ref.width / 2 - worldAnchor.x;
  const rawPanY =
    (currentMid.y - viewport.height / 2) / nextZoom + ref.height / 2 - worldAnchor.y;
  const clamped = clampPan(rawPanX, rawPanY, viewport, ref, nextZoom, bounds);
  return {
    zoom: nextZoom,
    panX: clamped.panX,
    panY: clamped.panY,
  };
}

/**
 * Computes how an individual image is sized and positioned inside the reference frame
 * according to the active fit mode, 9-point anchor, fine offset, and optional warp quad.
 */
export function computeImagePlacement(
  imgWidth: number,
  imgHeight: number,
  ref: Dimensions,
  fit: FitMode,
  anchor: AnchorPoint,
  offset: ImageOffset = { x: 0, y: 0 },
  warpQuad?: Quad,
): ImagePlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);

  if (fit === 'warp') {
    const quad = warpQuad ?? createDefaultQuad(ref.width, ref.height);
    // Solve homography in untranslated local coordinates; apply fine offset as separate translation
    const matrix3d = computeCssMatrix3d(safeW, safeH, quad);
    if (matrix3d) {
      return {
        x: offset.x,
        y: offset.y,
        width: safeW,
        height: safeH,
        scaleX: 1,
        scaleY: 1,
        clipToRef: false,
        matrix3d,
      };
    }
  }

  if (fit === 'stretch' || fit === 'warp') {
    return {
      x: offset.x,
      y: offset.y,
      width: safeW,
      height: safeH,
      scaleX: ref.width / safeW,
      scaleY: ref.height / safeH,
      clipToRef: false,
      matrix3d: null,
    };
  }

  let drawW = safeW;
  let drawH = safeH;
  let clipToRef = false;

  if (fit === 'contain') {
    const scale = Math.min(ref.width / safeW, ref.height / safeH);
    drawW = safeW * scale;
    drawH = safeH * scale;
  } else if (fit === 'cover') {
    const scale = Math.max(ref.width / safeW, ref.height / safeH);
    drawW = safeW * scale;
    drawH = safeH * scale;
    clipToRef = true;
  }

  const { ax, ay } = getAnchorFactors(anchor);
  const x = (ref.width - drawW) * ax + offset.x;
  const y = (ref.height - drawH) * ay + offset.y;

  return {
    x,
    y,
    width: drawW,
    height: drawH,
    scaleX: 1,
    scaleY: 1,
    clipToRef,
    matrix3d: null,
  };
}

/**
 * Computes true continuous crossfade weights `(1 - t)` and `t` for Fade Pair mode.
 * Paired with `mix-blend-mode: plus-lighter` inside an isolated fade group, this yields:
 * - Zero checkerboard bleed on overlapping opaque pixels (`(1 - t) + t = 1`), AND
 * - Smooth continuous fade with zero 99%->100% snap on transparent or mismatched-size edges.
 */
export function computeFadePairOpacities(fadePercent: number): {
  baseOpacity: number;
  compareOpacity: number;
} {
  const t = clamp(fadePercent, 0, 100) / 100;
  return {
    baseOpacity: Number((1 - t).toFixed(6)),
    compareOpacity: Number(t.toFixed(6)),
  };
}

/**
 * Computes which two images and continuous crossfade weights are active in Fade Sequence mode.
 * Snaps cleanly to pure frame stops at each rounded integer percentage (e.g. 0, 33, 67, 100 for
 * 4 images) so every intermediate frame is reachable at 100% opacity via slider or keyboard jumps.
 */
export function computeFadeSequence(
  fadePercent: number,
  imageCount: number,
): {
  lowerIndex: number;
  upperIndex: number;
  lowerOpacity: number;
  upperOpacity: number;
} {
  if (imageCount <= 1) {
    return { lowerIndex: 0, upperIndex: 0, lowerOpacity: 1, upperOpacity: 0 };
  }
  const clamped = clamp(fadePercent, 0, 100);

  // Check exact rounded integer stop match (e.g. 33% -> frame 1, 67% -> frame 2 for 4 images)
  for (let k = 0; k < imageCount; k++) {
    const exactStopPct = (k / (imageCount - 1)) * 100;
    if (Math.abs(clamped - Math.round(exactStopPct)) < 1e-6 && Math.abs(clamped - exactStopPct) <= 0.5) {
      const lowerIndex = Math.min(imageCount - 2, k);
      const upperIndex = lowerIndex + 1;
      if (k === upperIndex) {
        return { lowerIndex, upperIndex, lowerOpacity: 0, upperOpacity: 1 };
      }
      return { lowerIndex, upperIndex, lowerOpacity: 1, upperOpacity: 0 };
    }
  }

  const t = clamped / 100;
  const scaled = t * (imageCount - 1);
  const lowerIndex = Math.min(imageCount - 2, Math.floor(scaled));
  const upperIndex = lowerIndex + 1;
  const localT = clamp(scaled - lowerIndex, 0, 1);
  return {
    lowerIndex,
    upperIndex,
    lowerOpacity: Number((1 - localT).toFixed(6)),
    upperOpacity: Number(localT.toFixed(6)),
  };
}

/**
 * Computes source-over CSS opacities for Onion Skin "All Layers" mode so that all M visible
 * overlays receive EXACT equal final composited weight at EVERY master opacity 0%..100%.
 *
 * Target final weights:
 *   each overlay w = (master / 100) / (M + 1)
 *   base        w0 = 1 - M * w
 * Exact Porter-Duff source-over opacity for k-th stacked overlay (k = 1..M):
 *   alpha_k = w / (w0 + k * w)
 */
/**
 * Order-independent equal-weight additive opacities for Onion Skin All Layers
 * paired with `mix-blend-mode: plus-lighter` inside `isolation: isolate`.
 * Both opaque AND transparent overlays produce identical results regardless of layer order.
 */
export function computeOnionAllLayerAdditiveWeights(
  visibleOverlayIndices: readonly number[],
  masterOpacityPercent: number,
): { baseOpacity: number; overlayOpacities: Record<number, number> } {
  const m = clamp(masterOpacityPercent, 0, 100) / 100;
  const M = visibleOverlayIndices.length;
  const overlayOpacities: Record<number, number> = {};
  if (M === 0) {
    return { baseOpacity: 1, overlayOpacities };
  }
  const w = m / (M + 1);
  const baseOpacity = 1 - M * w;
  for (const idx of visibleOverlayIndices) {
    overlayOpacities[idx] = w;
  }
  return { baseOpacity, overlayOpacities };
}

/**
 * Computes exact equal-weight Porter-Duff source-over opacities for Onion Skin All Layers
 * (fallback when `plus-lighter` is unavailable).
 */
export function computeOnionAllLayerOpacities(
  visibleOverlayIndices: readonly number[],
  masterOpacityPercent: number,
): Record<number, number> {
  const m = clamp(masterOpacityPercent, 0, 100) / 100;
  const M = visibleOverlayIndices.length;
  const result: Record<number, number> = {};
  if (M === 0) return result;

  const w = m / (M + 1);
  const w0 = 1 - M * w;

  visibleOverlayIndices.forEach((imgIndex, orderIdx) => {
    const k = orderIdx + 1;
    const denom = w0 + k * w;
    result[imgIndex] = denom > 0 ? w / denom : 0;
  });
  return result;
}

/**
 * Single source of truth for which image indices have non-zero visual contribution
 * in the active comparison mode (used by StageRenderer, Warp target eligibility, and Pan bounds).
 */
export function getVisibleImageIndices(state: CompareState): number[] {
  const count = state.images.length;
  if (count === 0) return [];

  if (state.mode === 'side-by-side') {
    return state.images.map((img) => img.index);
  }
  if (state.mode === 'toggle') {
    // Blink shows every participant in turn: they all count (pan bounds are their union)
    if (state.blinkParticipants && state.blinkParticipants.length > 0) {
      return state.blinkParticipants.filter((i) => i >= 0 && i < count);
    }
    return [clamp(state.activeIndex, 0, count - 1)];
  }
  if (state.mode === 'wipe') {
    return state.compareIndex !== state.activeIndex
      ? [state.activeIndex, state.compareIndex]
      : [state.activeIndex];
  }
  if (state.mode === 'fade') {
    if (state.fadeScope === 'sequence' && count > 2) {
      const seq = computeFadeSequence(state.fade, count);
      const out: number[] = [];
      if (seq.lowerOpacity > 0) out.push(seq.lowerIndex);
      if (seq.upperIndex !== seq.lowerIndex && seq.upperOpacity > 0) out.push(seq.upperIndex);
      return out.length > 0 ? out : [seq.lowerIndex];
    }
    const pair = computeFadePairOpacities(state.fade);
    const out: number[] = [];
    if (pair.baseOpacity > 0) out.push(state.activeIndex);
    if (pair.compareOpacity > 0) out.push(state.compareIndex);
    return out.length > 0 ? out : [state.activeIndex];
  }
  if (state.mode === 'onion-skin') {
    const out = [state.activeIndex];
    if (state.onionOpacity <= 0) return out;
    if (state.onionScope === 'all' && count > 2) {
      for (let i = 0; i < count; i++) {
        if (i !== state.activeIndex && state.onionLayerVisibility[i] !== false) {
          out.push(i);
        }
      }
      return out;
    }
    if (state.compareIndex !== state.activeIndex) {
      out.push(state.compareIndex);
    }
    return out;
  }
  // difference
  return state.compareIndex !== state.activeIndex
    ? [state.activeIndex, state.compareIndex]
    : [state.activeIndex];
}

/** A pane minimum (`layout="fill"` Side-by-Side): the size to aim for, and the least that still works. */
export interface PaneMinimum {
  preferred: number;
  hard: number;
}

export type SbsGridRegime = 'preferred' | 'hard' | 'none';

export interface SbsGridChoice {
  cols: number;
  rows: number;
  /** Every pane meets at least the hard minimums */
  fits: boolean;
  regime: SbsGridRegime;
  /** Fitted image area of one pane (all panes are the same size) */
  score: number;
}

export interface SbsGridOptions {
  /** Pane header height, subtracted from the pane for the image area (default 0) */
  headerHeight?: number;
  /** Reference image aspect ratio, width / height (default 1) */
  aspect?: number;
  /** Grid gap in px (default 2) */
  gap?: number;
  /** Arrangement on screen now: kept unless a candidate in the same regime is better by more than `hysteresis` */
  current?: { cols: number; rows: number } | null;
  /** Relative score gain needed to leave `current` (default 0.08) */
  hysteresis?: number;
}

const REGIME_RANK: Record<SbsGridRegime, number> = { preferred: 2, hard: 1, none: 0 };

/**
 * Chooses the Side-by-Side pane grid for a stage of `stageW × stageH` (`layout="fill"`). Prefers
 * arrangements meeting the preferred pane minimums, then the hard ones, then (nothing fits) the
 * smallest total overflow. Within a regime the score is the fitted image area of a pane; ties go
 * to fewer rows, then fewer columns.
 */
export function chooseSbsGrid(
  count: number,
  stageW: number,
  stageH: number,
  minPaneW: PaneMinimum,
  minPaneH: PaneMinimum,
  options: SbsGridOptions = {},
): SbsGridChoice {
  const n = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
  const W = Number.isFinite(stageW) ? Math.max(0, stageW) : 0;
  const H = Number.isFinite(stageH) ? Math.max(0, stageH) : 0;
  const header = Math.max(0, options.headerHeight ?? 0);
  const aspect = options.aspect !== undefined && options.aspect > 0 && Number.isFinite(options.aspect) ? options.aspect : 1;
  const gap = Math.max(0, options.gap ?? 2);
  const eps = 1e-6;

  type Candidate = SbsGridChoice & { overflow: number };
  const candidates: Candidate[] = [];
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    // Same rows with fewer columns exists: this one only has narrower panes
    if (cols > 1 && Math.ceil(n / (cols - 1)) === rows) continue;
    const paneW = (W - gap * (cols - 1)) / cols;
    const paneH = (H - gap * (rows - 1)) / rows;
    const meets = (m: { w: number; h: number }) => paneW + eps >= m.w && paneH + eps >= m.h;
    const regime: SbsGridRegime = meets({ w: minPaneW.preferred, h: minPaneH.preferred })
      ? 'preferred'
      : meets({ w: minPaneW.hard, h: minPaneH.hard })
        ? 'hard'
        : 'none';
    const w = Math.max(0, paneW);
    const h = Math.max(0, paneH - header);
    const score = Math.min(w, h * aspect) * Math.min(h, w / aspect);
    const overflow =
      Math.max(0, cols * minPaneW.hard + gap * (cols - 1) - W) +
      Math.max(0, rows * minPaneH.hard + gap * (rows - 1) - H);
    candidates.push({ cols, rows, fits: regime !== 'none', regime, score, overflow });
  }

  candidates.sort(
    (a, b) =>
      REGIME_RANK[b.regime] - REGIME_RANK[a.regime] ||
      (a.regime === 'none' ? a.overflow - b.overflow : 0) ||
      b.score - a.score ||
      a.rows - b.rows ||
      a.cols - b.cols,
  );
  let pick = candidates[0]!;
  const cur = options.current;
  if (cur && (cur.cols !== pick.cols || cur.rows !== pick.rows)) {
    const kept = candidates.find((c) => c.cols === cur.cols && c.rows === cur.rows);
    const margin = 1 + (options.hysteresis ?? 0.08);
    if (kept && kept.fits && kept.regime === pick.regime && pick.score <= kept.score * margin) pick = kept;
  }
  return { cols: pick.cols, rows: pick.rows, fits: pick.fits, regime: pick.regime, score: pick.score };
}
