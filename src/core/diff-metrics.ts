import type { Dimensions, ImagePlacement } from '../types';

const MAX_DIFF_EDGE = 512;
const CHANNEL_THRESHOLD = 4; // ignore 1-3 bit rounding noise

export interface DiffMetricsResult {
  percentChanged: number | null;
  unavailableReason: string | null;
}

/**
 * Attempts a downscaled (<= 512px) offscreen pixel-difference calculation between
 * two already-loaded HTMLImageElements, respecting their current reference frame,
 * fit mode, anchor alignment, and fine pixel offsets so the numeric readout matches
 * the visual Difference view. Gracefully handles cross-origin canvas tainting.
 */
export function computePixelDiffMetrics(
  imgA: HTMLImageElement | null,
  imgB: HTMLImageElement | null,
  ref?: Dimensions,
  placementA?: ImagePlacement,
  placementB?: ImagePlacement,
): DiffMetricsResult {
  if (!imgA || !imgB) {
    return { percentChanged: null, unavailableReason: null };
  }
  if (
    !imgA.complete ||
    !imgB.complete ||
    imgA.naturalWidth === 0 ||
    imgA.naturalHeight === 0 ||
    imgB.naturalWidth === 0 ||
    imgB.naturalHeight === 0
  ) {
    return { percentChanged: null, unavailableReason: null };
  }

  if (typeof document === 'undefined') {
    return { percentChanged: null, unavailableReason: null };
  }

  if (placementA?.matrix3d || placementB?.matrix3d) {
    return {
      percentChanged: null,
      unavailableReason: 'Visual diff only (4-corner warp)',
    };
  }

  try {
    const baseW = ref ? Math.max(1, ref.width) : Math.max(imgA.naturalWidth, imgB.naturalWidth);
    const baseH = ref ? Math.max(1, ref.height) : Math.max(imgA.naturalHeight, imgB.naturalHeight);
    const scale = Math.min(1, MAX_DIFF_EDGE / Math.max(baseW, baseH));
    const width = Math.max(1, Math.round(baseW * scale));
    const height = Math.max(1, Math.round(baseH * scale));

    const canvasA = document.createElement('canvas');
    canvasA.width = width;
    canvasA.height = height;
    const ctxA = canvasA.getContext('2d', { willReadFrequently: true });

    const canvasB = document.createElement('canvas');
    canvasB.width = width;
    canvasB.height = height;
    const ctxB = canvasB.getContext('2d', { willReadFrequently: true });

    if (!ctxA || !ctxB) {
      return { percentChanged: null, unavailableReason: null };
    }

    // Match the isolated black matte used in visual Difference mode
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, width, height);
    ctxB.fillStyle = '#000000';
    ctxB.fillRect(0, 0, width, height);

    if (placementA && !placementA.matrix3d) {
      ctxA.save();
      ctxA.translate(placementA.x * scale, placementA.y * scale);
      ctxA.scale(placementA.scaleX * scale, placementA.scaleY * scale);
      ctxA.drawImage(imgA, 0, 0, placementA.width, placementA.height);
      ctxA.restore();
    } else {
      ctxA.drawImage(imgA, 0, 0, width, height);
    }

    if (placementB && !placementB.matrix3d) {
      ctxB.save();
      ctxB.translate(placementB.x * scale, placementB.y * scale);
      ctxB.scale(placementB.scaleX * scale, placementB.scaleY * scale);
      ctxB.drawImage(imgB, 0, 0, placementB.width, placementB.height);
      ctxB.restore();
    } else {
      ctxB.drawImage(imgB, 0, 0, width, height);
    }

    const dataA = ctxA.getImageData(0, 0, width, height).data;
    const dataB = ctxB.getImageData(0, 0, width, height).data;

    let changed = 0;
    const totalPixels = width * height;

    for (let i = 0; i < dataA.length; i += 4) {
      const dr = Math.abs(dataA[i]! - dataB[i]!);
      const dg = Math.abs(dataA[i + 1]! - dataB[i + 1]!);
      const db = Math.abs(dataA[i + 2]! - dataB[i + 2]!);
      const da = Math.abs(dataA[i + 3]! - dataB[i + 3]!);

      if (
        dr > CHANNEL_THRESHOLD ||
        dg > CHANNEL_THRESHOLD ||
        db > CHANNEL_THRESHOLD ||
        da > CHANNEL_THRESHOLD
      ) {
        changed++;
      }
    }

    const percentChanged = Number(((changed / totalPixels) * 100).toFixed(2));
    return { percentChanged, unavailableReason: null };
  } catch {
    return {
      percentChanged: null,
      unavailableReason: 'Visual diff only (cross-origin)',
    };
  }
}
