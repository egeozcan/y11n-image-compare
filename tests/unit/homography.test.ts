import { describe, expect, it } from 'vitest';
import {
  computeCssMatrix3d,
  computeHomography,
  createDefaultQuad,
  isValidConvexQuad,
  projectPoint,
} from '../../src/core/homography';
import type { Quad } from '../../src/types';

describe('homography', () => {
  it('computes identity transform when destination matches source rectangle', () => {
    const quad = createDefaultQuad(400, 300);
    const h = computeHomography(400, 300, quad);
    expect(h).not.toBeNull();
    expect(projectPoint(h!, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(projectPoint(h!, { x: 400, y: 0 }).x).toBeCloseTo(400, 5);
    expect(projectPoint(h!, { x: 400, y: 300 }).y).toBeCloseTo(300, 5);
    expect(projectPoint(h!, { x: 0, y: 300 }).y).toBeCloseTo(300, 5);
  });

  it('computes non-uniform stretch transform accurately', () => {
    const dst = createDefaultQuad(800, 400);
    const h = computeHomography(400, 500, dst);
    expect(h).not.toBeNull();
    const mid = projectPoint(h!, { x: 200, y: 250 });
    expect(mid.x).toBeCloseTo(400, 4);
    expect(mid.y).toBeCloseTo(200, 4);
  });

  it('computes 4-corner perspective trapezoid warp and formats column-major CSS matrix3d', () => {
    const dst: Quad = [
      { x: 40, y: 20 },
      { x: 760, y: 50 },
      { x: 790, y: 510 },
      { x: 10, y: 490 },
    ];
    const h = computeHomography(800, 500, dst);
    expect(h).not.toBeNull();

    const pTL = projectPoint(h!, { x: 0, y: 0 });
    const pTR = projectPoint(h!, { x: 800, y: 0 });
    const pBR = projectPoint(h!, { x: 800, y: 500 });
    const pBL = projectPoint(h!, { x: 0, y: 500 });

    expect(pTL.x).toBeCloseTo(40, 4);
    expect(pTL.y).toBeCloseTo(20, 4);
    expect(pTR.x).toBeCloseTo(760, 4);
    expect(pTR.y).toBeCloseTo(50, 4);
    expect(pBR.x).toBeCloseTo(790, 4);
    expect(pBR.y).toBeCloseTo(510, 4);
    expect(pBL.x).toBeCloseTo(10, 4);
    expect(pBL.y).toBeCloseTo(490, 4);

    const css = computeCssMatrix3d(800, 500, dst);
    expect(css).toMatch(/^matrix3d\(/);
    // 16 numeric arguments
    const args = css!.replace(/^matrix3d\(/, '').replace(/\)$/, '').split(',');
    expect(args).toHaveLength(16);
  });

  it('rejects concave, bow-tie, and degenerate quads', () => {
    const bowTie: Quad = [
      { x: 0, y: 0 },
      { x: 400, y: 400 },
      { x: 400, y: 0 },
      { x: 0, y: 400 },
    ];
    const concave: Quad = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 400 },
    ];
    const collapsed: Quad = [
      { x: 10, y: 10 },
      { x: 11, y: 10 },
      { x: 11, y: 11 },
      { x: 10, y: 11 },
    ];

    expect(isValidConvexQuad(bowTie)).toBe(false);
    expect(isValidConvexQuad(concave)).toBe(false);
    expect(isValidConvexQuad(collapsed)).toBe(false);
    expect(computeCssMatrix3d(400, 300, bowTie)).toBeNull();
    expect(computeCssMatrix3d(400, 300, concave)).toBeNull();
  });
});
