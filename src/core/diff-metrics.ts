import type { DiffRegionSummary, Dimensions, ImagePlacement } from '../types';
import { invertHomography3x3, parseCssMatrix3d } from './homography';

const TILE_SIZE = 512;
const MAX_EXACT_PIXELS = 4_194_304; // 2048x2048 exact full-res pixel comparison before any downsampling
const MAX_WARP_DIFF_EDGE = 1024;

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
    const srcMaxEdge = 2048;
    const srcScale = Math.min(1, srcMaxEdge / Math.max(1, placement.width, placement.height));
    const srcW = Math.max(1, Math.round(placement.width * srcScale));
    const srcH = Math.max(1, Math.round(placement.height * srcScale));
    srcCanvas.width = srcW;
    srcCanvas.height = srcH;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return null;

    srcCtx.imageSmoothingEnabled = !crispPixels;
    srcCtx.clearRect(0, 0, srcW, srcH);
    srcCtx.drawImage(img, 0, 0, srcW, srcH);
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

    const dstImageData = ctx.getImageData(0, 0, width, height);
    const dst = dstImageData.data;
    const invScale = 1 / scale;

    if (crispPixels) {
      for (let y = 0; y < height; y++) {
        const wy = (y + 0.5) * invScale - placement.y;
        for (let x = 0; x < width; x++) {
          const wx = (x + 0.5) * invScale - placement.x;
          const w = invH[6] * wx + invH[7] * wy + invH[8];
          if (Math.abs(w) < 1e-9) continue;
          const sx = (invH[0] * wx + invH[1] * wy + invH[2]) / w;
          const sy = (invH[3] * wx + invH[4] * wy + invH[5]) / w;
          if (sx < 0 || sx >= placement.width || sy < 0 || sy >= placement.height) continue;

          const ix = Math.min(srcW - 1, Math.max(0, Math.floor(sx * srcScale)));
          const iy = Math.min(srcH - 1, Math.max(0, Math.floor(sy * srcScale)));
          const si = (iy * srcW + ix) * 4;
          const alpha = srcData[si + 3]! / 255;
          const di = (y * width + x) * 4;
          dst[di] = Math.round(srcData[si]! * alpha);
          dst[di + 1] = Math.round(srcData[si + 1]! * alpha);
          dst[di + 2] = Math.round(srcData[si + 2]! * alpha);
          dst[di + 3] = 255;
        }
      }
      return dst;
    }

    // 2x2 stratified bilinear supersampling per destination pixel so minified warps
    // (e.g. 128x64 alternating 1px stripes warped to 64x64) match browser area/bilinear resampling
    const sampleOffsets = [0.25, 0.75] as const;

    const sampleBilinear = (fx: number, fy: number): [number, number, number] => {
      const cx = fx - 0.5;
      const cy = fy - 0.5;
      const x0 = Math.min(srcW - 1, Math.max(0, Math.floor(cx)));
      const y0 = Math.min(srcH - 1, Math.max(0, Math.floor(cy)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const tx = Math.min(1, Math.max(0, cx - x0));
      const ty = Math.min(1, Math.max(0, cy - y0));

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;

      // Premultiply onto opaque black matte at each source texel before filtering
      const a00 = srcData[i00 + 3]! / 255;
      const a10 = srcData[i10 + 3]! / 255;
      const a01 = srcData[i01 + 3]! / 255;
      const a11 = srcData[i11 + 3]! / 255;

      const r =
        srcData[i00]! * a00 * w00 +
        srcData[i10]! * a10 * w10 +
        srcData[i01]! * a01 * w01 +
        srcData[i11]! * a11 * w11;
      const g =
        srcData[i00 + 1]! * a00 * w00 +
        srcData[i10 + 1]! * a10 * w10 +
        srcData[i01 + 1]! * a01 * w01 +
        srcData[i11 + 1]! * a11 * w11;
      const b =
        srcData[i00 + 2]! * a00 * w00 +
        srcData[i10 + 2]! * a10 * w10 +
        srcData[i01 + 2]! * a01 * w01 +
        srcData[i11 + 2]! * a11 * w11;
      return [r, g, b];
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

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;

        // Adaptive sampling: where one destination pixel covers <= ~1 source texel (identity or
        // magnification) take ONE bilinear sample at the exact pixel centre, matching the browser's
        // compositing and preserving single-texel differences; supersample only when minifying.
        const c0 = mapToSource(x + 0.5, y + 0.5);
        const cx1 = mapToSource(x + 1.5, y + 0.5);
        const cy1 = mapToSource(x + 0.5, y + 1.5);
        const footprint =
          c0 && cx1 && cy1
            ? Math.max(Math.hypot(cx1[0] - c0[0], cx1[1] - c0[1]), Math.hypot(cy1[0] - c0[0], cy1[1] - c0[1]))
            : 2;
        if (footprint <= 1.01) {
          const di = (y * width + x) * 4;
          dst[di + 3] = 255;
          if (!c0) continue;
          const sxw = c0[0] / srcScale;
          const syw = c0[1] / srcScale;
          if (sxw < 0 || sxw >= placement.width || syw < 0 || syw >= placement.height) continue;
          const [r, g, b] = sampleBilinear(c0[0], c0[1]);
          dst[di] = Math.round(r);
          dst[di + 1] = Math.round(g);
          dst[di + 2] = Math.round(b);
          continue;
        }

        for (let syi = 0; syi < 2; syi++) {
          const wy = (y + sampleOffsets[syi]!) * invScale - placement.y;
          for (let sxi = 0; sxi < 2; sxi++) {
            const wx = (x + sampleOffsets[sxi]!) * invScale - placement.x;
            const w = invH[6] * wx + invH[7] * wy + invH[8];
            if (Math.abs(w) < 1e-9) continue;
            const sx = (invH[0] * wx + invH[1] * wy + invH[2]) / w;
            const sy = (invH[3] * wx + invH[4] * wy + invH[5]) / w;
            if (sx < 0 || sx >= placement.width || sy < 0 || sy >= placement.height) continue;

            const [r, g, b] = sampleBilinear(sx * srcScale, sy * srcScale);
            sumR += r;
            sumG += g;
            sumB += b;
          }
        }

        const di = (y * width + x) * 4;
        dst[di] = Math.round(sumR * 0.25);
        dst[di + 1] = Math.round(sumG * 0.25);
        dst[di + 2] = Math.round(sumB * 0.25);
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
  });

  if (!imgA || !imgB) return empty;
  const dimsA = getSourceDimensions(imgA);
  const dimsB = getSourceDimensions(imgB);
  if (!dimsA.ready || !dimsB.ready) {
    return empty;
  }

  if (typeof document === 'undefined') {
    return blocked('Canvas 2D readback unavailable (diff-description required)');
  }

  try {
    // Only true perspective warps need the per-pixel sampler; affine warps use the exact tiled path
    const hasWarp = isProjectivePlacement(placementA) || isProjectivePlacement(placementB);
    const baseW = ref ? Math.max(1, ref.width) : Math.max(dimsA.width, dimsB.width);
    const baseH = ref ? Math.max(1, ref.height) : Math.max(dimsA.height, dimsB.height);

    let scale: number;
    if (hasWarp) {
      scale = Math.min(1, MAX_WARP_DIFF_EDGE / Math.max(baseW, baseH));
    } else {
      const basePixels = baseW * baseH;
      scale = basePixels > MAX_EXACT_PIXELS ? Math.sqrt(MAX_EXACT_PIXELS / basePixels) : 1;
    }

    const width = Math.max(1, Math.round(baseW * scale));
    const height = Math.max(1, Math.round(baseH * scale));
    const wasDownsampled = width < Math.round(baseW) || height < Math.round(baseH);

    let changed = 0;
    let maxChannelDelta = 0;
    const totalPixels = width * height;
    const regionChanged = new Uint32Array(9);
    const regionTotal = new Uint32Array(9);

    if (hasWarp) {
      const dataA = renderMattedLayer(imgA, width, height, scale, placementA, crispPixels);
      const dataB = renderMattedLayer(imgB, width, height, scale, placementB, crispPixels);
      if (!dataA || !dataB) {
        return blocked('Canvas 2D readback unavailable (diff-description required)');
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
        return blocked('Canvas 2D readback unavailable (diff-description required)');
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
    if (changed === 0 && wasDownsampled) {
      return {
        percentChanged: null,
        percentLabel: 'Sampled ~0% (inconclusive)',
        changedPixelCount: 0,
        totalPixelCount: totalPixels,
        corsBlocked: false,
        unavailableReason: null,
        spatialSummary: `Sampled preview (${width}×${height} of ${Math.round(baseW)}×${Math.round(baseH)}) found no differences; full-resolution fine differences may remain.`,
        regions: [],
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

    const sampleQualifier = wasDownsampled
      ? ` (sampled at ${width}×${height} of ${Math.round(baseW)}×${Math.round(baseH)})`
      : '';
    const countNote =
      changed > 0 && overall.label === '<0.01%'
        ? ` (${changed} of ${totalPixels} pixels)`
        : '';
    const gainNote =
      diffGain > 1 && maxChannelDelta > 0
        ? ` Max channel delta ${maxChannelDelta}/255 (amplified ${diffGain}×).`
        : maxChannelDelta > 0
          ? ` Max channel delta ${maxChannelDelta}/255.`
          : '';

    let spatialSummary: string;
    if (changed === 0) {
      spatialSummary = '0% changed; no RGB channel differences detected across the compared frame.';
    } else if (hottest.length > 0) {
      spatialSummary = `${overall.label} changed${countNote}${sampleQualifier}; most differences in ${hottest
        .map((r) => `${r.region} (${r.label})`)
        .join(', ')}.${gainNote}`;
    } else {
      spatialSummary = `${overall.label} changed${countNote}${sampleQualifier}.${gainNote}`;
    }

    return {
      percentChanged: overall.value,
      percentLabel: wasDownsampled ? `~${overall.label} (sampled)` : overall.label,
      changedPixelCount: changed,
      totalPixelCount: totalPixels,
      corsBlocked: false,
      unavailableReason: null,
      spatialSummary,
      regions,
    };
  } catch {
    return blocked('Cross-origin (CORS or diff-description required)');
  }
}
