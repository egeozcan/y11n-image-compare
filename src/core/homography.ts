import { MAX_WARP_COORD, type Point2D, type Quad } from '../types';

const EPSILON = 1e-12;
const DEFAULT_MIN_QUAD_AREA = 16; // default floor for standard images; scale-aware callers pass smaller minArea for tiny images
const MAX_CORNER_ERROR_PX = 0.5;

/** Returns the default unwarped destination quad matching the full reference frame. */
export function createDefaultQuad(refWidth: number, refHeight: number): Quad {
  return [
    { x: 0, y: 0 },
    { x: refWidth, y: 0 },
    { x: refWidth, y: refHeight },
    { x: 0, y: refHeight },
  ];
}

export function cloneQuad(quad: Quad): Quad {
  return [
    { x: quad[0].x, y: quad[0].y },
    { x: quad[1].x, y: quad[1].y },
    { x: quad[2].x, y: quad[2].y },
    { x: quad[3].x, y: quad[3].y },
  ];
}

function cross2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/**
 * Validates that a 4-corner quad is finite, within supported coordinate bounds,
 * strictly convex, non-self-intersecting, and has non-degenerate area.
 */
export function isValidConvexQuad(quad: Quad, minArea = DEFAULT_MIN_QUAD_AREA): boolean {
  for (const pt of quad) {
    if (
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y) ||
      Math.abs(pt.x) > MAX_WARP_COORD ||
      Math.abs(pt.y) > MAX_WARP_COORD
    ) {
      return false;
    }
  }

  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const p1 = quad[i]!;
    const p2 = quad[(i + 1) % 4]!;
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  const area = Math.abs(area2) * 0.5;
  if (area < minArea) {
    return false;
  }

  const minCross = Math.max(1e-6, area * 1e-5);
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = quad[(i + 2) % 4]!;
    const cp = cross2D(a, b, c);
    if (Math.abs(cp) < minCross) {
      return false;
    }
    const currentSign = cp > 0 ? 1 : -1;
    if (sign === 0) {
      sign = currentSign;
    } else if (sign !== currentSign) {
      return false;
    }
  }

  return true;
}

/**
 * Solves Ax = b for an 8x8 linear system using Gaussian elimination with partial pivoting.
 * Returns null if the system is singular or ill-conditioned.
 */
function solveLinear8x8(matrix: number[][], rhs: number[]): number[] | null {
  const n = 8;
  const a = matrix.map((row, idx) => [...row, rhs[idx]!]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(a[col]![col]!);

    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(a[row]![col]!);
      if (candidate > maxVal) {
        maxVal = candidate;
        pivotRow = row;
      }
    }

    if (maxVal < EPSILON) {
      return null;
    }

    if (pivotRow !== col) {
      const tmp = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmp;
    }

    const pivotVal = a[col]![col]!;
    for (let j = col; j <= n; j++) {
      a[col]![j] = a[col]![j]! / pivotVal;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row]![col]!;
      if (Math.abs(factor) < EPSILON) continue;
      for (let j = col; j <= n; j++) {
        a[row]![j] = a[row]![j]! - factor * a[col]![j]!;
      }
    }
  }

  return a.map((row) => row[n]!);
}

/**
 * Computes the 3x3 projective homography mapping source rectangle
 * [(0,0), (srcW,0), (srcW,srcH), (0,srcH)] to destination quad [TL, TR, BR, BL].
 * Solves in normalized unit-square coordinates for numerical conditioning, then
 * un-normalizes back into pixel space.
 */
export function computeHomography(
  srcWidth: number,
  srcHeight: number,
  dstQuad: Quad,
): readonly [number, number, number, number, number, number, number, number, number] | null {
  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    srcWidth <= 0 ||
    srcHeight <= 0 ||
    !isValidConvexQuad(dstQuad, Math.min(DEFAULT_MIN_QUAD_AREA, Math.max(0.25, srcWidth * srcHeight * 0.25)))
  ) {
    return null;
  }

  // Normalize destination coordinates around their centroid & max span for conditioning
  let meanX = 0;
  let meanY = 0;
  for (const pt of dstQuad) {
    meanX += pt.x;
    meanY += pt.y;
  }
  meanX /= 4;
  meanY /= 4;

  let maxSpan = 1;
  for (const pt of dstQuad) {
    maxSpan = Math.max(maxSpan, Math.abs(pt.x - meanX), Math.abs(pt.y - meanY));
  }

  const srcUnit: Quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const dstNorm: Quad = [
    { x: (dstQuad[0].x - meanX) / maxSpan, y: (dstQuad[0].y - meanY) / maxSpan },
    { x: (dstQuad[1].x - meanX) / maxSpan, y: (dstQuad[1].y - meanY) / maxSpan },
    { x: (dstQuad[2].x - meanX) / maxSpan, y: (dstQuad[2].y - meanY) / maxSpan },
    { x: (dstQuad[3].x - meanX) / maxSpan, y: (dstQuad[3].y - meanY) / maxSpan },
  ];

  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = srcUnit[i]!.x;
    const sy = srcUnit[i]!.y;
    const dx = dstNorm[i]!.x;
    const dy = dstNorm[i]!.y;

    a.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    a.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const hn = solveLinear8x8(a, b);
  if (!hn || hn.some((v) => !Number.isFinite(v))) {
    return null;
  }

  // Un-normalize: H = T_dst^-1 * H_norm * T_src
  // T_src = diag(1/srcW, 1/srcH, 1)
  // T_dst^-1 = [[maxSpan, 0, meanX], [0, maxSpan, meanY], [0, 0, 1]]
  const n11 = hn[0]!;
  const n12 = hn[1]!;
  const n13 = hn[2]!;
  const n21 = hn[3]!;
  const n22 = hn[4]!;
  const n23 = hn[5]!;
  const n31 = hn[6]!;
  const n32 = hn[7]!;

  const invW = 1 / srcWidth;
  const invH = 1 / srcHeight;

  const h11 = (maxSpan * n11 + meanX * n31) * invW;
  const h12 = (maxSpan * n12 + meanX * n32) * invH;
  const h13 = maxSpan * n13 + meanX;

  const h21 = (maxSpan * n21 + meanY * n31) * invW;
  const h22 = (maxSpan * n22 + meanY * n32) * invH;
  const h23 = maxSpan * n23 + meanY;

  const h31 = n31 * invW;
  const h32 = n32 * invH;
  const h33 = 1;

  const result = [h11, h12, h13, h21, h22, h23, h31, h32, h33] as const;
  if (result.some((v) => !Number.isFinite(v))) {
    return null;
  }

  // Verify every source corner stays on the positive side of the w-plane and projects accurately
  const srcCorners: Quad = [
    { x: 0, y: 0 },
    { x: srcWidth, y: 0 },
    { x: srcWidth, y: srcHeight },
    { x: 0, y: srcHeight },
  ];
  for (let i = 0; i < 4; i++) {
    const pt = srcCorners[i]!;
    const w = result[6] * pt.x + result[7] * pt.y + result[8];
    if (!Number.isFinite(w) || w <= 1e-6) {
      return null;
    }
    const projected = projectPoint(result, pt);
    const target = dstQuad[i]!;
    if (
      Math.hypot(projected.x - target.x, projected.y - target.y) > MAX_CORNER_ERROR_PX
    ) {
      return null;
    }
  }

  return result;
}

function fmt(n: number): string {
  if (Math.abs(n) < 1e-15) return '0';
  // Preserve full IEEE-754 precision so tiny perspective denominators (h31, h32 ~ 1e-5) never drift
  return String(n);
}

/**
 * Parses a column-major CSS `matrix3d(...)` back into a 3x3 2D homography tuple
 * for round-trip verification and testing.
 */
export function parseCssMatrix3d(
  css: string,
): readonly [number, number, number, number, number, number, number, number, number] | null {
  const match = css.trim().match(/^matrix3d\((.+)\)$/);
  if (!match) return null;
  const nums = match[1]!.split(',').map((part) => Number(part.trim()));
  if (nums.length !== 16 || nums.some((n) => !Number.isFinite(n))) return null;
  // Column-major: [h11, h21, 0, h31, h12, h22, 0, h32, 0, 0, 1, 0, h13, h23, 0, 1]
  return [
    nums[0]!,
    nums[4]!,
    nums[12]!,
    nums[1]!,
    nums[5]!,
    nums[13]!,
    nums[3]!,
    nums[7]!,
    nums[15]!,
  ];
}

/**
 * Formats a 2D projective homography as a column-major CSS `matrix3d(...)` string
 * for an element rendered at `srcWidth x srcHeight` with `transform-origin: 0 0`.
 * Round-trip checks the serialized CSS matrix to ensure all 4 corners land accurately.
 */
export function computeCssMatrix3d(
  srcWidth: number,
  srcHeight: number,
  dstQuad: Quad,
): string | null {
  const h = computeHomography(srcWidth, srcHeight, dstQuad);
  if (!h) return null;

  const [h11, h12, h13, h21, h22, h23, h31, h32] = h;
  const css = `matrix3d(${fmt(h11)}, ${fmt(h21)}, 0, ${fmt(h31)}, ${fmt(h12)}, ${fmt(h22)}, 0, ${fmt(h32)}, 0, 0, 1, 0, ${fmt(h13)}, ${fmt(h23)}, 0, 1)`;

  const parsed = parseCssMatrix3d(css);
  if (!parsed) return null;

  const srcCorners: Quad = [
    { x: 0, y: 0 },
    { x: srcWidth, y: 0 },
    { x: srcWidth, y: srcHeight },
    { x: 0, y: srcHeight },
  ];
  for (let i = 0; i < 4; i++) {
    const projected = projectPoint(parsed, srcCorners[i]!);
    const target = dstQuad[i]!;
    if (
      !Number.isFinite(projected.x) ||
      !Number.isFinite(projected.y) ||
      Math.hypot(projected.x - target.x, projected.y - target.y) > MAX_CORNER_ERROR_PX
    ) {
      return null;
    }
  }

  return css;
}

/** Applies a computed 3x3 homography to a 2D point. */
export function projectPoint(
  h: readonly [number, number, number, number, number, number, number, number, number],
  pt: Point2D,
): Point2D {
  const w = h[6] * pt.x + h[7] * pt.y + h[8];
  return {
    x: (h[0] * pt.x + h[1] * pt.y + h[2]) / w,
    y: (h[3] * pt.x + h[4] * pt.y + h[5]) / w,
  };
}

/** Computes the exact 3x3 inverse of a projective homography (for inverse pixel sampling). */
export function invertHomography3x3(
  h: readonly [number, number, number, number, number, number, number, number, number],
): readonly [number, number, number, number, number, number, number, number, number] | null {
  const [a, b, c, d, e, f, g, i, j] = h;
  const c00 = e * j - f * i;
  const c01 = -(d * j - f * g);
  const c02 = d * i - e * g;
  const c10 = -(b * j - c * i);
  const c11 = a * j - c * g;
  const c12 = -(a * i - b * g);
  const c20 = b * f - c * e;
  const c21 = -(a * f - c * d);
  const c22 = a * e - b * d;

  const det = a * c00 + b * c01 + c * c02;
  if (!Number.isFinite(det) || Math.abs(det) < EPSILON) {
    return null;
  }
  const invDet = 1 / det;
  const inv = [
    c00 * invDet,
    c10 * invDet,
    c20 * invDet,
    c01 * invDet,
    c11 * invDet,
    c21 * invDet,
    c02 * invDet,
    c12 * invDet,
    c22 * invDet,
  ] as const;
  return inv.some((v) => !Number.isFinite(v)) ? null : inv;
}
