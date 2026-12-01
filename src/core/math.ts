import {
  MAX_ZOOM,
  MIN_ZOOM,
  type AnchorPoint,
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
  activeIndex: number,
): Dimensions {
  const loaded = images.filter(
    (img) => img.status === 'loaded' && img.naturalWidth > 0 && img.naturalHeight > 0,
  );

  if (loaded.length === 0) {
    return { width: 800, height: 600 };
  }

  if (fitReference === 'base') {
    const active = images[activeIndex];
    if (active && active.status === 'loaded' && active.naturalWidth > 0 && active.naturalHeight > 0) {
      return { width: active.naturalWidth, height: active.naturalHeight };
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

  // smallest
  let minW = Number.POSITIVE_INFINITY;
  let minH = Number.POSITIVE_INFINITY;
  for (const img of loaded) {
    if (img.naturalWidth < minW) minW = img.naturalWidth;
    if (img.naturalHeight < minH) minH = img.naturalHeight;
  }
  return { width: minW, height: minH };
}

/** Computes the Auto-Fit scale factor for a viewport box and reference frame. */
export function computeFitScale(
  viewport: Dimensions,
  ref: Dimensions,
  padding = 16,
): number {
  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);
  const scale = Math.min(availW / Math.max(1, ref.width), availH / Math.max(1, ref.height));
  return clamp(scale, MIN_ZOOM, MAX_ZOOM);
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
  const safeScale = Math.max(MIN_ZOOM / 10, effectiveScale);
  return {
    x: (screenPt.x - viewport.width / 2) / safeScale + ref.width / 2 - panX,
    y: (screenPt.y - viewport.height / 2) / safeScale + ref.height / 2 - panY,
  };
}

/**
 * Clamps world-space pan so at least 25% of the reference frame stays reachable
 * inside the viewport (prevents losing the image off-screen).
 */
export function clampPan(
  panX: number,
  panY: number,
  viewport: Dimensions,
  ref: Dimensions,
  effectiveScale: number,
): { panX: number; panY: number } {
  const safeScale = Math.max(MIN_ZOOM / 10, effectiveScale);
  const maxPanX = ref.width * 0.75 + (viewport.width / safeScale) * 0.25;
  const maxPanY = ref.height * 0.75 + (viewport.height / safeScale) * 0.25;
  return {
    panX: clamp(panX, -maxPanX, maxPanX),
    panY: clamp(panY, -maxPanY, maxPanY),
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
): { zoom: number; panX: number; panY: number } {
  const nextZoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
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
  const clamped = clampPan(rawPanX, rawPanY, viewport, ref, nextZoom);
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
): { zoom: number; panX: number; panY: number } {
  const nextZoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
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
  const clamped = clampPan(rawPanX, rawPanY, viewport, ref, nextZoom);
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
    const shiftedQuad: Quad = [
      { x: quad[0].x + offset.x, y: quad[0].y + offset.y },
      { x: quad[1].x + offset.x, y: quad[1].y + offset.y },
      { x: quad[2].x + offset.x, y: quad[2].y + offset.y },
      { x: quad[3].x + offset.x, y: quad[3].y + offset.y },
    ];
    const matrix3d = computeCssMatrix3d(safeW, safeH, shiftedQuad);
    if (matrix3d) {
      return {
        x: 0,
        y: 0,
        width: safeW,
        height: safeH,
        scaleX: 1,
        scaleY: 1,
        clipToRef: false,
        matrix3d,
      };
    }
    // Fallback to stretch if warp matrix somehow fails
  }

  if (fit === 'stretch' || fit === 'warp') {
    // Use non-uniform CSS scale(scaleX, scaleY) on natural dimensions so BOTH
    // raster images AND SVGs (whose default preserveAspectRatio is "xMidYMid meet")
    // genuinely stretch edge-to-edge to match the reference frame.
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
 * Computes layer opacities for Fade mode with ZERO checkerboard bleed-through on opaque images:
 * Base stays at opacity 1 while t < 1 (dropping to 0 at t === 1 so transparent parts of top
 * image don't expose base), while top fades cleanly from 0 -> 1.
 */
export function computeFadePairOpacities(fadePercent: number): {
  baseOpacity: number;
  compareOpacity: number;
} {
  const t = clamp(fadePercent, 0, 100) / 100;
  return {
    baseOpacity: t >= 1 ? 0 : 1,
    compareOpacity: t,
  };
}

/**
 * Computes which two images and opacities are active in Fade Sequence mode across N images.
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
  const t = clamp(fadePercent, 0, 100) / 100;
  const scaled = t * (imageCount - 1);
  const lowerIndex = Math.min(imageCount - 2, Math.floor(scaled));
  const upperIndex = lowerIndex + 1;
  const localT = clamp(scaled - lowerIndex, 0, 1);
  return {
    lowerIndex,
    upperIndex,
    lowerOpacity: localT >= 1 ? 0 : 1,
    upperOpacity: localT,
  };
}

/**
 * Computes equal-weight normalized opacities for Onion Skin "All Layers" mode so
 * stacking 3-6 images never washes out the Base image to ~3%.
 *
 * For visible overlay k (1-indexed above Base):
 *   opacity_k = (masterOpacity / 100) / (k + 1)
 */
export function computeOnionAllLayerOpacities(
  visibleOverlayIndices: readonly number[],
  masterOpacityPercent: number,
): Record<number, number> {
  const master = clamp(masterOpacityPercent, 0, 100) / 100;
  const result: Record<number, number> = {};
  visibleOverlayIndices.forEach((imgIndex, orderIdx) => {
    const k = orderIdx + 1;
    result[imgIndex] = master / (k + 1);
  });
  return result;
}
