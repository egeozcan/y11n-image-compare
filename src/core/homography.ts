import type { Point2D, Quad } from '../types';

const EPSILON = 1e-9;
const MIN_QUAD_AREA = 16; // minimum 4x4 px area to avoid degenerate matrices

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
 * Validates that a 4-corner quad is finite, strictly convex, non-self-intersecting,
 * and has non-degenerate area.
 */
export function isValidConvexQuad(quad: Quad): boolean {
  for (const pt of quad) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      return false;
    }
  }

  // Signed shoelace area
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const p1 = quad[i]!;
    const p2 = quad[(i + 1) % 4]!;
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  if (Math.abs(area2) * 0.5 < MIN_QUAD_AREA) {
    return false;
  }

  // All 4 corner turns must share the same strict sign (convexity check)
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = quad[(i + 2) % 4]!;
    const cp = cross2D(a, b, c);
    if (Math.abs(cp) < 1e-3) {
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
 * Returns [h11, h12, h13, h21, h22, h23, h31, h32, 1] or null if invalid.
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
    !isValidConvexQuad(dstQuad)
  ) {
    return null;
  }

  const src: Quad = [
    { x: 0, y: 0 },
    { x: srcWidth, y: 0 },
    { x: srcWidth, y: srcHeight },
    { x: 0, y: srcHeight },
  ];

  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i]!.x;
    const sy = src[i]!.y;
    const dx = dstQuad[i]!.x;
    const dy = dstQuad[i]!.y;

    a.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    a.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solveLinear8x8(a, b);
  if (!h || h.some((v) => !Number.isFinite(v))) {
    return null;
  }

  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

function fmt(n: number): string {
  if (Math.abs(n) < 1e-10) return '0';
  return Number(n.toFixed(8)).toString();
}

/**
 * Formats a 2D projective homography as a column-major CSS `matrix3d(...)` string
 * for an element rendered at `srcWidth x srcHeight` with `transform-origin: 0 0`.
 *
 * Column-major layout:
 * matrix3d(h11, h21, 0, h31, h12, h22, 0, h32, 0, 0, 1, 0, h13, h23, 0, 1)
 */
export function computeCssMatrix3d(
  srcWidth: number,
  srcHeight: number,
  dstQuad: Quad,
): string | null {
  const h = computeHomography(srcWidth, srcHeight, dstQuad);
  if (!h) return null;

  const [h11, h12, h13, h21, h22, h23, h31, h32] = h;
  return `matrix3d(${fmt(h11)}, ${fmt(h21)}, 0, ${fmt(h31)}, ${fmt(h12)}, ${fmt(h22)}, 0, ${fmt(h32)}, 0, 0, 1, 0, ${fmt(h13)}, ${fmt(h23)}, 0, 1)`;
}

/** Applies a computed 3x3 homography to a 2D point (primarily for verification/testing). */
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
