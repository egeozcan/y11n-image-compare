import type { DiffRegionSummary, Dimensions, ImagePlacement } from '../types';
import { invertHomography3x3, parseCssMatrix3d } from './homography';

const TILE_SIZE = 512;
const MAX_EXACT_PIXELS = 4_194_304; // 2048x2048 exact full-res pixel comparison before any downsampling
const MAX_WARP_DIFF_EDGE = 1024;
/** Upper bound on per-layer source samples for perspective warps (keeps the main thread responsive). */
const WARP_SAMPLE_BUDGET = 8_388_608;

const REGION_NAMES = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const;

export interface DiffMetricsResult {
  percentChanged: number | null;
  percentLabel: string | null;
  changedPixelCount: number;
  totalPixelCount: number;
  corsBlocked: boolean;
  unavailableReason: string | null;
  spatialSummary: string | null;
  regions: DiffRegionSummary[];
  /** A source was not decoded yet: nothing was measured (not a failure) */
  pending: boolean;
  /** Why nothing could be measured: a real SecurityError (taint), or any other readback/context failure */
  failure: 'cors' | 'readback' | null;
  /** The comparison ran on a downsampled or sampled grid */
  sampled: boolean;
  /** A sampled comparison found no difference: finer differences may remain */
  inconclusive: boolean;
  /** Largest per-channel difference (0–255); with `summaryCore`, rebuilds the Gain note without re-measuring */
  maxChannelDelta: number;
  /** `spatialSummary` without the Gain-dependent note */
  summaryCore: string | null;
}

/** The Gain-dependent tail of the spatial summary (presentation only: Gain never changes which pixels differ) */
export function formatGainNote(diffGain: number, maxChannelDelta: number): string {
  if (maxChannelDelta <= 0) return '';
  return diffGain > 1
    ? ` Max channel delta ${maxChannelDelta}/255 (amplified ${diffGain}×).`
    : ` Max channel delta ${maxChannelDelta}/255.`;
}

/** One-line legend for the Difference map (it ranks nothing by brightness) */
export function diffLegendText(invert: boolean): string {
  return invert
    ? 'White: no difference. Any other colour: the images differ there.'
    : 'Black: no difference. Any other colour: the images differ there.';
}

/** True for a canvas taint (cross-origin) error, as opposed to any other readback failure */
function isSecurityError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'SecurityError';
}

function formatOverallPercent(changed: number, total: number): { value: number; label: string } {
  if (changed <= 0 || total <= 0) {
    return { value: 0, label: '0%' };
  }
  const rawPct = (changed / total) * 100;
  if (rawPct < 0.01) {
    return { value: Number(rawPct.toFixed(6)), label: '<0.01%' };
  }
  const rounded = Number(rawPct.toFixed(2));
  return { value: rounded, label: `${rounded}%` };
}

function formatRegionPercent(changed: number, total: number): { value: number; label: string } {
  if (changed <= 0 || total <= 0) {
    return { value: 0, label: '0%' };
  }
  const rawPct = (changed / total) * 100;
  if (rawPct < 0.1) {
    return { value: Number(rawPct.toFixed(4)), label: '<0.1%' };
  }
  const rounded = Number(rawPct.toFixed(1));
  return { value: rounded, label: `${rounded}%` };
}

type DiffImageSource = HTMLImageElement | HTMLCanvasElement;

/** True for SVG URLs (path extension or data:image/svg+xml). */
export function isVectorUrl(url: string): boolean {
  return /^data:image\/svg\+xml/i.test(url) || /\.svgz?(?:[?#]|$)/i.test(url);
}

function isVectorSource(src: DiffImageSource): boolean {
  if (!('naturalWidth' in src)) return false;
  return isVectorUrl(src.currentSrc || src.src || '');
}

/**
 * Returns the canvas 2D affine transform [a, b, c, d, e, f] equivalent to a warp homography when
 * it has no perspective component (e.g. the default identity 4-corner warp), else null.
 */
function affineFromMatrix3d(css: string): [number, number, number, number, number, number] | null {
  const h = parseCssMatrix3d(css);
  if (!h) return null;
  const h8 = h[8];
  if (Math.abs(h8) < 1e-12) return null;
  if (Math.abs(h[6] / h8) > 1e-9 || Math.abs(h[7] / h8) > 1e-9) return null;
  return [h[0] / h8, h[3] / h8, h[1] / h8, h[4] / h8, h[2] / h8, h[5] / h8];
}

/**
 * Source texels per world (reference) pixel for a placed layer: 1 / scale for fit/stretch, and the
 * maximum inverse-Jacobian footprint (sampled at the corners and centre) for warps.
 */
/**
 * Decoded-raster pixels per CSS (natural) pixel for an <img>. `naturalWidth` is density-corrected,
 * so a `2x` srcset candidate holds twice as many pixels as it reports. Parses the element's srcset
 * to find the selected candidate; `known: false` when the selection cannot be identified.
 */
function rasterDensityOf(src: DiffImageSource): { density: number; known: boolean } {
  if (!('naturalWidth' in src)) return { density: 1, known: true };
  const srcset = src.getAttribute('srcset');
  if (!srcset || !srcset.trim()) return { density: 1, known: true };
  const current = src.currentSrc;
  if (!current) return { density: 1, known: false };
  const resolve = (u: string): string => {
    try {
      return new URL(u, src.baseURI).href;
    } catch {
      return u;
    }
  };
  // Collect the densities of EVERY candidate that resolves to the selected URL (srcset first; `src`
  // is an implicit 1x candidate only when srcset has no 1x entry). One distinct density => known;
  // several (e.g. src="shot.png" + srcset="shot.png 2x") => ambiguous => never claim exact results.
  const matches = new Set<number>();
  let hasExplicit1x = false;
  let i = 0;
  const n = srcset.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(srcset[i]!)) i++;
    if (i >= n) break;
    let j = i;
    while (j < n && !/\s/.test(srcset[j]!)) j++;
    let url = srcset.slice(i, j);
    let descriptor = '';
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
      i = j;
    } else {
      let k = j;
      while (k < n && srcset[k] !== ',') k++;
      descriptor = srcset.slice(j, k).trim().toLowerCase();
      i = k + 1;
    }
    let density = 1;
    const x = /^([\d.]+)x$/.exec(descriptor);
    const w = /^(\d+)w$/.exec(descriptor);
    if (x) density = Number(x[1]) || 1;
    else if (w && src.naturalWidth > 0) density = Number(w[1]) / src.naturalWidth;
    if (density === 1) hasExplicit1x = true;
    if (url === current || resolve(url) === current) matches.add(density);
  }
  const srcAttr = src.getAttribute('src');
  if (!hasExplicit1x && srcAttr && (srcAttr === current || resolve(srcAttr) === current)) matches.add(1);
  if (matches.size === 1) return { density: [...matches][0]!, known: true };
  if (matches.size > 1) return { density: Math.max(...matches), known: false };
  return { density: 1, known: false };
}

/**
 * Source raster texels per world (reference) pixel for a placed layer, combining the decoded raster
 * density, the drawn size (contain/cover shrink via width; stretch via scaleX/Y), and the maximum
 * inverse-Jacobian footprint (corners + centre) for warps.
 */
function sourceDensity(
  placement: ImagePlacement | undefined,
  dims: { width: number; height: number },
  raster: number,
): number {
  if (!placement) return raster;
  const drawnW = Math.abs(placement.width * (placement.scaleX || 1)) || 1;
  const drawnH = Math.abs(placement.height * (placement.scaleY || 1)) || 1;
  const natPerPlacementUnit = Math.max(dims.width / (placement.width || 1), dims.height / (placement.height || 1));
  if (!placement.matrix3d) {
    return raster * Math.max(dims.width / drawnW, dims.height / drawnH);
  }
  return raster * natPerPlacementUnit * warpFootprint(placement);
}

function warpFootprint(placement: ImagePlacement): number {
  if (placement.matrix3d) {
    const h = parseCssMatrix3d(placement.matrix3d);
    const inv = h ? invertHomography3x3(h) : null;
    if (!h || !inv) return 1;
    const toSource = (x: number, y: number): [number, number] | null => {
      const w = inv[6] * x + inv[7] * y + inv[8];
      if (Math.abs(w) < 1e-9) return null;
      return [(inv[0] * x + inv[1] * y + inv[2]) / w, (inv[3] * x + inv[4] * y + inv[5]) / w];
    };
    const W = placement.width;
    const H = placement.height;
    let maxD = 0;
    for (const [sx, sy] of [[0, 0], [W, 0], [W, H], [0, H], [W / 2, H / 2]] as const) {
      const w = h[6] * sx + h[7] * sy + h[8];
      if (Math.abs(w) < 1e-9) continue;
      const wx = (h[0] * sx + h[1] * sy + h[2]) / w;
      const wy = (h[3] * sx + h[4] * sy + h[5]) / w;
      const p0 = toSource(wx, wy);
      const px = toSource(wx + 1, wy);
      const py = toSource(wx, wy + 1);
      if (!p0 || !px || !py) continue;
      maxD = Math.max(maxD, Math.hypot(px[0] - p0[0], px[1] - p0[1]), Math.hypot(py[0] - p0[0], py[1] - p0[1]));
    }
    return Number.isFinite(maxD) && maxD > 0 ? maxD : 1;
  }
  return 1;
}

function isProjectivePlacement(placement?: ImagePlacement): boolean {
  return Boolean(placement?.matrix3d) && affineFromMatrix3d(placement!.matrix3d!) === null;
}

function getSourceDimensions(src: DiffImageSource): { width: number; height: number; ready: boolean } {
  if ('naturalWidth' in src) {
    return {
      width: src.naturalWidth,
      height: src.naturalHeight,
      ready: src.complete && src.naturalWidth > 0 && src.naturalHeight > 0,
    };
  }
  // Still-frame canvases may be downscaled; report the source image's natural size so placement math matches
  const naturalW = Number(src.dataset?.['naturalWidth']) || src.width;
  const naturalH = Number(src.dataset?.['naturalHeight']) || src.height;
  return {
    width: naturalW,
    height: naturalH,
    ready: src.width > 0 && src.height > 0 && naturalW > 0 && naturalH > 0,
  };
}

/**
 * Renders a source image onto an opaque black-matted sample buffer, supporting
 * both affine (translate/scale) and 4-corner projective homography (`matrix3d`) warps
 * composed with separate world-space fine offsets (`placement.x, placement.y`).
 */
function renderMattedLayer(
  img: DiffImageSource,
  width: number,
  height: number,
  scale: number,
  placement?: ImagePlacement,
  crispPixels = false,
  sampling: { undersampled: boolean } = { undersampled: false },
  vector = false,
): Uint8ClampedArray | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = !crispPixels;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  if (placement?.matrix3d) {
    const h = parseCssMatrix3d(placement.matrix3d);
    const invH = h ? invertHomography3x3(h) : null;
    if (!invH) return null;

    const srcCanvas = document.createElement('canvas');
    const srcMaxEdge = 4096;
    // Size the source buffer from the DECODED raster (e.g. a 2x srcset candidate holds twice the
    // pixels its naturalWidth reports), so Retina detail survives into the warp sampler
    const raster = rasterDensityOf(img);
    const dims = getSourceDimensions(img);
    let texelsPerUnit =
      raster.density *
      Math.max(dims.width / Math.max(1, placement.width), dims.height / Math.max(1, placement.height));
    // Vector sources have no intrinsic grid: rasterize them at least as densely as the output grid
    // (scaled by the warp's magnification) so sub-pixel strokes survive into the sampler
    if (vector) {
      const footprint = warpFootprint(placement);
      texelsPerUnit = Math.max(texelsPerUnit, scale / Math.max(0.05, Math.min(1, footprint)));
    }
    const srcScale = Math.min(texelsPerUnit, srcMaxEdge / Math.max(1, placement.width, placement.height));
    const srcW = Math.max(1, Math.round(placement.width * srcScale));
    const srcH = Math.max(1, Math.round(placement.height * srcScale));
    srcCanvas.width = srcW;
    srcCanvas.height = srcH;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return null;
    // A source buffer below the decoded raster density can drop thin features: report as sampled
    if (srcScale < texelsPerUnit * 0.999 || !raster.known) sampling.undersampled = true;

    srcCtx.imageSmoothingEnabled = !crispPixels;
    srcCtx.clearRect(0, 0, srcW, srcH);
    srcCtx.drawImage(img, 0, 0, srcW, srcH);
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

    const dstImageData = ctx.getImageData(0, 0, width, height);
    const dst = dstImageData.data;
    const invScale = 1 / scale;

    // Premultiplied-on-black texel fetch
    const texel = (ix: number, iy: number, out: [number, number, number], weight: number): void => {
      const i = (iy * srcW + ix) * 4;
      const a = (srcData[i + 3]! / 255) * weight;
      out[0] += srcData[i]! * a;
      out[1] += srcData[i + 1]! * a;
      out[2] += srcData[i + 2]! * a;
    };
    const sample = (fx: number, fy: number, out: [number, number, number], weight: number): void => {
      if (crispPixels) {
        const ix = Math.min(srcW - 1, Math.max(0, Math.floor(fx)));
        const iy = Math.min(srcH - 1, Math.max(0, Math.floor(fy)));
        texel(ix, iy, out, weight);
        return;
      }
      const cx = fx - 0.5;
      const cy = fy - 0.5;
      const x0 = Math.min(srcW - 1, Math.max(0, Math.floor(cx)));
      const y0 = Math.min(srcH - 1, Math.max(0, Math.floor(cy)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const tx = Math.min(1, Math.max(0, cx - x0));
      const ty = Math.min(1, Math.max(0, cy - y0));
      texel(x0, y0, out, weight * (1 - tx) * (1 - ty));
      texel(x1, y0, out, weight * tx * (1 - ty));
      texel(x0, y1, out, weight * (1 - tx) * ty);
      texel(x1, y1, out, weight * tx * ty);
    };
    const mapToSource = (px: number, py: number): [number, number] | null => {
      const wx = px * invScale - placement.x;
      const wy = py * invScale - placement.y;
      const w = invH[6] * wx + invH[7] * wy + invH[8];
      if (Math.abs(w) < 1e-9) return null;
      return [
        ((invH[0] * wx + invH[1] * wy + invH[2]) / w) * srcScale,
        ((invH[3] * wx + invH[4] * wy + invH[5]) / w) * srcScale,
      ];
    };

    // Adaptive area sampling: N×N stratified samples where N covers the pixel's source footprint
    // (1 exact centre sample at identity/magnification), bounded by a total sample budget.
    const maxN = Math.max(1, Math.min(16, Math.floor(Math.sqrt(WARP_SAMPLE_BUDGET / Math.max(1, width * height)))));
    const acc: [number, number, number] = [0, 0, 0];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c0 = mapToSource(x + 0.5, y + 0.5);
        const cx1 = mapToSource(x + 1.5, y + 0.5);
        const cy1 = mapToSource(x + 0.5, y + 1.5);
        const footprint =
          c0 && cx1 && cy1
            ? Math.max(Math.hypot(cx1[0] - c0[0], cx1[1] - c0[1]), Math.hypot(cy1[0] - c0[0], cy1[1] - c0[1]))
            : 2;
        const needed = Math.max(1, Math.ceil(footprint - 0.01));
        const n = Math.min(needed, maxN);
        if (needed > n) sampling.undersampled = true;

        acc[0] = 0;
        acc[1] = 0;
        acc[2] = 0;
        const weight = 1 / (n * n);
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            const pt = mapToSource(x + (i + 0.5) / n, y + (j + 0.5) / n);
            if (!pt) continue;
            if (pt[0] < 0 || pt[0] >= srcW || pt[1] < 0 || pt[1] >= srcH) continue;
            sample(pt[0], pt[1], acc, weight);
          }
        }
        const di = (y * width + x) * 4;
        dst[di] = Math.round(acc[0]);
        dst[di + 1] = Math.round(acc[1]);
        dst[di + 2] = Math.round(acc[2]);
        dst[di + 3] = 255;
      }
    }
    return dst;
  }

  if (placement) {
    ctx.save();
    ctx.translate(placement.x * scale, placement.y * scale);
    ctx.scale(placement.scaleX * scale, placement.scaleY * scale);
    ctx.drawImage(img, 0, 0, placement.width, placement.height);
    ctx.restore();
  } else {
    ctx.drawImage(img, 0, 0, width, height);
  }

  return ctx.getImageData(0, 0, width, height).data;
}

function renderMattedTile(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  img: DiffImageSource,
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number,
  scale: number,
  placement?: ImagePlacement,
  crispPixels = false,
): Uint8ClampedArray {
  if (canvas.width !== tileW) canvas.width = tileW;
  if (canvas.height !== tileH) canvas.height = tileH;
  ctx.imageSmoothingEnabled = !crispPixels;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, tileW, tileH);

  ctx.save();
  ctx.translate(-tileX, -tileY);
  const affine = placement?.matrix3d ? affineFromMatrix3d(placement.matrix3d) : null;
  if (placement && affine) {
    // Affine (incl. identity) warp: let the browser resample exactly as the CSS map does
    ctx.scale(scale, scale);
    ctx.translate(placement.x, placement.y);
    ctx.transform(...affine);
    ctx.drawImage(img, 0, 0, placement.width, placement.height);
  } else if (placement) {
    ctx.translate(placement.x * scale, placement.y * scale);
    ctx.scale(placement.scaleX * scale, placement.scaleY * scale);
    ctx.drawImage(img, 0, 0, placement.width, placement.height);
  } else {
    const dims = getSourceDimensions(img);
    ctx.drawImage(img, 0, 0, Math.round(dims.width * scale), Math.round(dims.height * scale));
  }
  ctx.restore();

  return ctx.getImageData(0, 0, tileW, tileH).data;
}

/**
 * Computes an offscreen pixel-difference summary AND a 3x3 spatial region breakdown
 * (WCAG 1.1.1 text alternative for the visual difference map) between two loaded
 * image/canvas sources — including full-resolution tiled comparison up to 2048×2048,
 * Crisp Pixels nearest-neighbor parity, 4-corner projective warps, and single-pixel diffs.
 */
export function computePixelDiffMetrics(
  imgA: DiffImageSource | null,
  imgB: DiffImageSource | null,
  ref?: Dimensions,
  placementA?: ImagePlacement,
  placementB?: ImagePlacement,
  diffGain = 1,
  crispPixels = false,
  displayScale = 1,
  vectorHint?: boolean,
): DiffMetricsResult {
  const empty: DiffMetricsResult = {
    percentChanged: null,
    percentLabel: null,
    changedPixelCount: 0,
    totalPixelCount: 0,
    corsBlocked: false,
    unavailableReason: null,
    spatialSummary: null,
    regions: [],
    pending: true,
    failure: null,
    sampled: false,
    inconclusive: false,
    maxChannelDelta: 0,
    summaryCore: null,
  };

  const blocked = (reason: string): DiffMetricsResult => ({
    percentChanged: null,
    percentLabel: null,
    changedPixelCount: 0,
    totalPixelCount: 0,
    corsBlocked: true,
    unavailableReason: reason,
    spatialSummary: null,
    regions: [],
    pending: false,
    failure: 'cors',
    sampled: false,
    inconclusive: false,
    maxChannelDelta: 0,
    summaryCore: null,
  });

  // Any readback or context failure that is not a canvas taint: terminal, but not CORS
  const readbackFailed = (): DiffMetricsResult => ({
    ...blocked('Difference could not read the image pixels in this browser.'),
    corsBlocked: false,
    failure: 'readback',
  });

  if (!imgA || !imgB) return empty;
  const dimsA = getSourceDimensions(imgA);
  const dimsB = getSourceDimensions(imgB);
  if (!dimsA.ready || !dimsB.ready) {
    return empty;
  }

  if (typeof document === 'undefined') {
    return readbackFailed();
  }

  try {
    // Only true perspective warps need the per-pixel sampler; affine warps use the exact tiled path
    const hasWarp = isProjectivePlacement(placementA) || isProjectivePlacement(placementB);
    const baseW = ref ? Math.max(1, ref.width) : Math.max(dimsA.width, dimsB.width);
    const baseH = ref ? Math.max(1, ref.height) : Math.max(dimsA.height, dimsB.height);

    // Compare on a grid at least as fine as the densest source: averaging several source texels into
    // one reference pixel BEFORE differencing would cancel opposite fine detail (inverse 1px stripes
    // squeezed by Smallest/Stretch) that the on-screen map shows at higher zoom.
    const rasterA = rasterDensityOf(imgA);
    const rasterB = rasterDensityOf(imgB);
    const density = Math.max(
      1,
      sourceDensity(placementA, dimsA, rasterA.density),
      sourceDensity(placementB, dimsB, rasterB.density),
    );
    const capScale = hasWarp
      ? MAX_WARP_DIFF_EDGE / Math.max(baseW, baseH)
      : Math.sqrt(MAX_EXACT_PIXELS / (baseW * baseH));
    // Fractional placement (e.g. centring a 33px image on a 32px reference shifts it by 0.5px) must
    // land on comparison-grid pixel edges, or both layers get resampled identically and a visible
    // misalignment differences out to an exact 0%. Pick the smallest grid multiple (≤8) that makes
    // every layer edge integral; if none exists, an exact 0% is reported as inconclusive.
    const edges: number[] = [];
    // Skewed/rotated affine warps place texel edges off any axis-aligned grid: never exact
    let skewed = false;
    for (const p of [placementA, placementB]) {
      if (!p) continue;
      if (!p.matrix3d) {
        edges.push(p.x, p.y, p.x + p.width * p.scaleX, p.y + p.height * p.scaleY);
        continue;
      }
      const aff = affineFromMatrix3d(p.matrix3d);
      if (!aff) continue; // projective: handled by the adaptive sampler's own undersampling flag
      const [a, b, c, d, e, f] = aff;
      if (Math.abs(b) > 1e-9 || Math.abs(c) > 1e-9) {
        skewed = true;
        continue;
      }
      edges.push(p.x + e, p.y + f, p.x + e + a * p.width, p.y + f + d * p.height);
    }
    const integralAt = (k: number) => edges.every((v) => Math.abs(v * k - Math.round(v * k)) < 0.01);
    let align = 1;
    let alignExact = !skewed;
    if (!integralAt(1)) {
      align = 0;
      for (let k = 2; k <= 8; k++) {
        if (integralAt(k)) {
          align = k;
          break;
        }
      }
      if (align === 0) {
        align = 4;
        alignExact = false;
      }
    }
    // Vector sources (SVG) have no intrinsic pixel grid: the map shows them rasterized at the current
    // display scale, so compare at least at that resolution (bounded by the pixel budget below)
    const vector = vectorHint ?? (isVectorSource(imgA) || isVectorSource(imgB));
    const wanted = vector ? Math.max(density, displayScale) : density;
    const targetScale = Math.ceil(wanted / align - 1e-9) * align;
    const scale = Math.min(targetScale, capScale);

    const width = Math.max(1, Math.round(baseW * scale));
    const height = Math.max(1, Math.round(baseH * scale));
    const warpSampling = { undersampled: false };
    // Unknown raster density (unidentifiable srcset selection) can hide detail: never claim exact 0%
    let wasDownsampled =
      scale < targetScale * 0.999 ||
      width < Math.round(baseW) ||
      height < Math.round(baseH) ||
      !rasterA.known ||
      !rasterB.known;

    let changed = 0;
    let maxChannelDelta = 0;
    const totalPixels = width * height;
    const regionChanged = new Uint32Array(9);
    const regionTotal = new Uint32Array(9);

    if (hasWarp) {
      const dataA = renderMattedLayer(imgA, width, height, scale, placementA, crispPixels, warpSampling, vector);
      const dataB = renderMattedLayer(imgB, width, height, scale, placementB, crispPixels, warpSampling, vector);
      // Sampled warps that could not cover every source texel are approximate, never definitive
      if (warpSampling.undersampled) wasDownsampled = true;
      if (!dataA || !dataB) {
        return readbackFailed();
      }
      for (let y = 0; y < height; y++) {
        const row = Math.min(2, Math.floor((y * 3) / height));
        for (let x = 0; x < width; x++) {
          const col = Math.min(2, Math.floor((x * 3) / width));
          const cell = row * 3 + col;
          regionTotal[cell] = regionTotal[cell]! + 1;

          const i = (y * width + x) * 4;
          const dr = Math.abs(dataA[i]! - dataB[i]!);
          const dg = Math.abs(dataA[i + 1]! - dataB[i + 1]!);
          const db = Math.abs(dataA[i + 2]! - dataB[i + 2]!);
          const pixelMax = Math.max(dr, dg, db);
          if (pixelMax > maxChannelDelta) maxChannelDelta = pixelMax;
          if (pixelMax > 0) {
            changed++;
            regionChanged[cell] = regionChanged[cell]! + 1;
          }
        }
      }
    } else {
      // Compare full-resolution pixels in 512×512 tiles BEFORE any aggregation so 1px shifted stripes never average out
      const canvasA = document.createElement('canvas');
      const canvasB = document.createElement('canvas');
      const ctxA = canvasA.getContext('2d', { willReadFrequently: true });
      const ctxB = canvasB.getContext('2d', { willReadFrequently: true });
      if (!ctxA || !ctxB) {
        return readbackFailed();
      }
      for (let ty = 0; ty < height; ty += TILE_SIZE) {
        const tileH = Math.min(TILE_SIZE, height - ty);
        for (let tx = 0; tx < width; tx += TILE_SIZE) {
          const tileW = Math.min(TILE_SIZE, width - tx);
          const dataA = renderMattedTile(canvasA, ctxA, imgA, tx, ty, tileW, tileH, scale, placementA, crispPixels);
          const dataB = renderMattedTile(canvasB, ctxB, imgB, tx, ty, tileW, tileH, scale, placementB, crispPixels);

          for (let ly = 0; ly < tileH; ly++) {
            const gy = ty + ly;
            const row = Math.min(2, Math.floor((gy * 3) / height));
            for (let lx = 0; lx < tileW; lx++) {
              const gx = tx + lx;
              const col = Math.min(2, Math.floor((gx * 3) / width));
              const cell = row * 3 + col;
              regionTotal[cell] = regionTotal[cell]! + 1;

              const i = (ly * tileW + lx) * 4;
              const dr = Math.abs(dataA[i]! - dataB[i]!);
              const dg = Math.abs(dataA[i + 1]! - dataB[i + 1]!);
              const db = Math.abs(dataA[i + 2]! - dataB[i + 2]!);
              const pixelMax = Math.max(dr, dg, db);
              if (pixelMax > maxChannelDelta) maxChannelDelta = pixelMax;
              if (pixelMax > 0) {
                changed++;
                regionChanged[cell] = regionChanged[cell]! + 1;
              }
            }
          }
        }
      }
    }

    // If a downsampled preview reports 0 changed pixels, treat as inconclusive rather than falsely claiming 0% changed
    // Unresolved fractional geometry makes any result approximate, zero or not
    if (!alignExact) wasDownsampled = true;
    if (changed === 0 && wasDownsampled) {
      const summary = warpSampling.undersampled
        ? `Sampled warp comparison (${width}×${height}) found no differences, but the warp compresses more source pixels than were sampled; fine differences may remain.`
        : `Sampled preview (${width}×${height} of ${Math.round(baseW)}×${Math.round(baseH)}) found no differences; full-resolution fine differences may remain.`;
      return {
        percentChanged: null,
        percentLabel: 'Sampled ~0% (inconclusive)',
        changedPixelCount: 0,
        totalPixelCount: totalPixels,
        corsBlocked: false,
        unavailableReason: null,
        spatialSummary: summary,
        regions: [],
        pending: false,
        failure: null,
        sampled: true,
        inconclusive: true,
        maxChannelDelta: 0,
        summaryCore: summary,
      };
    }

    const overall = formatOverallPercent(changed, totalPixels);
    const regions: DiffRegionSummary[] = REGION_NAMES.map((region, idx) => {
      const tot = regionTotal[idx] || 1;
      const cnt = regionChanged[idx]!;
      const formatted = formatRegionPercent(cnt, tot);
      return {
        region,
        percentChanged: formatted.value,
        changedCount: cnt,
        label: formatted.label,
      };
    });

    const hottest = [...regions]
      .filter((r) => r.changedCount > 0)
      .sort((a, b) => b.changedCount - a.changedCount)
      .slice(0, 3);

    const sampleQualifier = warpSampling.undersampled
      ? ` (sampled warp at ${width}×${height})`
      : wasDownsampled
        ? ` (sampled at ${width}×${height} of ${Math.round(baseW)}×${Math.round(baseH)})`
        : '';
    const countNote =
      changed > 0 && overall.label === '<0.01%'
        ? ` (${changed} of ${totalPixels} pixels)`
        : '';
    let summaryCore: string;
    if (changed === 0) {
      summaryCore = '0% changed; no RGB channel differences detected across the compared frame.';
    } else if (hottest.length > 0) {
      summaryCore = `${overall.label} changed${countNote}${sampleQualifier}; most differences in ${hottest
        .map((r) => `${r.region} (${r.label})`)
        .join(', ')}.`;
    } else {
      summaryCore = `${overall.label} changed${countNote}${sampleQualifier}.`;
    }

    return {
      percentChanged: overall.value,
      percentLabel: wasDownsampled ? `~${overall.label} (sampled)` : overall.label,
      changedPixelCount: changed,
      totalPixelCount: totalPixels,
      corsBlocked: false,
      unavailableReason: null,
      spatialSummary: changed === 0 ? summaryCore : `${summaryCore}${formatGainNote(diffGain, maxChannelDelta)}`,
      regions,
      pending: false,
      failure: null,
      sampled: wasDownsampled,
      inconclusive: false,
      maxChannelDelta,
      summaryCore: changed === 0 ? summaryCore : summaryCore,
    };
  } catch (err) {
    // Only a real taint is CORS; anything else is a readback failure
    return isSecurityError(err) ? blocked('Cross-origin (CORS or diff-description required)') : readbackFailed();
  }
}
