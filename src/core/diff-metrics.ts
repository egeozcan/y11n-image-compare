import type { DiffRegionSummary, Dimensions, ImagePlacement } from '../types';

const MAX_DIFF_EDGE = 512;
const CHANNEL_THRESHOLD = 4; // ignore 1-3 bit rounding noise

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
  unavailableReason: string | null;
  spatialSummary: string | null;
  regions: DiffRegionSummary[];
}

/**
 * Computes a downscaled (<= 512px) offscreen pixel-difference summary AND a 3x3
 * spatial region breakdown (WCAG 1.1.1 text alternative for the visual difference map)
 * between two loaded HTMLImageElements.
 *
 * Uses the exact same reference-frame extent and independently black-matted input surfaces
 * as the visual CSS Difference stage so transparent and mismatched images stay in parity.
 */
export function computePixelDiffMetrics(
  imgA: HTMLImageElement | null,
  imgB: HTMLImageElement | null,
  ref?: Dimensions,
  placementA?: ImagePlacement,
  placementB?: ImagePlacement,
): DiffMetricsResult {
  const empty: DiffMetricsResult = {
    percentChanged: null,
    unavailableReason: null,
    spatialSummary: null,
    regions: [],
  };

  if (!imgA || !imgB) return empty;
  if (
    !imgA.complete ||
    !imgB.complete ||
    imgA.naturalWidth === 0 ||
    imgA.naturalHeight === 0 ||
    imgB.naturalWidth === 0 ||
    imgB.naturalHeight === 0
  ) {
    return empty;
  }

  if (typeof document === 'undefined') return empty;

  if (placementA?.matrix3d || placementB?.matrix3d) {
    return {
      percentChanged: null,
      unavailableReason: 'Visual diff only (4-corner warp)',
      spatialSummary: 'Visual difference map with 4-corner warp active; numeric breakdown unavailable.',
      regions: [],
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

    if (!ctxA || !ctxB) return empty;

    // Independently flatten each input onto opaque black inside the shared reference frame
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, width, height);
    ctxB.fillStyle = '#000000';
    ctxB.fillRect(0, 0, width, height);

    if (placementA) {
      ctxA.save();
      ctxA.translate(placementA.x * scale, placementA.y * scale);
      ctxA.scale(placementA.scaleX * scale, placementA.scaleY * scale);
      ctxA.drawImage(imgA, 0, 0, placementA.width, placementA.height);
      ctxA.restore();
    } else {
      ctxA.drawImage(imgA, 0, 0, width, height);
    }

    if (placementB) {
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
    const regionChanged = new Uint32Array(9);
    const regionTotal = new Uint32Array(9);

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
        const da = Math.abs(dataA[i + 3]! - dataB[i + 3]!);

        if (
          dr > CHANNEL_THRESHOLD ||
          dg > CHANNEL_THRESHOLD ||
          db > CHANNEL_THRESHOLD ||
          da > CHANNEL_THRESHOLD
        ) {
          changed++;
          regionChanged[cell] = regionChanged[cell]! + 1;
        }
      }
    }

    const percentChanged = Number(((changed / totalPixels) * 100).toFixed(2));
    const regions: DiffRegionSummary[] = REGION_NAMES.map((region, idx) => {
      const tot = regionTotal[idx] || 1;
      const pct = Number(((regionChanged[idx]! / tot) * 100).toFixed(1));
      return { region, percentChanged: pct };
    });

    const hottest = [...regions]
      .filter((r) => r.percentChanged > 0)
      .sort((a, b) => b.percentChanged - a.percentChanged)
      .slice(0, 3);

    const spatialSummary =
      percentChanged === 0
        ? '0% changed; images appear pixel-identical within the compared frame.'
        : hottest.length > 0
          ? `${percentChanged}% changed overall; most differences in ${hottest
              .map((r) => `${r.region} (${r.percentChanged}%)`)
              .join(', ')}.`
          : `${percentChanged}% changed overall.`;

    return {
      percentChanged,
      unavailableReason: null,
      spatialSummary,
      regions,
    };
  } catch {
    return {
      percentChanged: null,
      unavailableReason: 'Visual diff only (cross-origin)',
      spatialSummary: 'Visual difference map active; pixel metrics unavailable due to cross-origin restrictions.',
      regions: [],
    };
  }
}
