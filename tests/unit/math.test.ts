import { describe, expect, it } from 'vitest';
import {
  clampPan,
  computeFadePairOpacities,
  computeFadeSequence,
  computeImagePlacement,
  computeOnionAllLayerOpacities,
  computeReferenceDimensions,
  getAnchorFactors,
  screenToWorld,
  worldToScreen,
  zoomAndPanPinch,
  zoomAroundScreenPoint,
} from '../../src/core/math';
import type { ResolvedImage } from '../../src/types';

function makeImg(index: number, w: number, h: number, status: 'loaded' | 'error' = 'loaded'): ResolvedImage {
  return {
    id: `img-${index}`,
    index,
    src: `img-${index}.png`,
    alt: `Image ${index + 1}`,
    label: `Image ${index + 1}`,
    status,
    naturalWidth: status === 'loaded' ? w : 0,
    naturalHeight: status === 'loaded' ? h : 0,
    retryToken: 0,
  };
}

describe('math & geometry', () => {
  it('computes reference dimensions for base, largest, smallest and excludes errored images', () => {
    const imgs = [
      makeImg(0, 800, 600, 'loaded'),
      makeImg(1, 0, 0, 'error'),
      makeImg(2, 1200, 400, 'loaded'),
    ];
    expect(computeReferenceDimensions(imgs, 'base', 0)).toEqual({ width: 800, height: 600 });
    expect(computeReferenceDimensions(imgs, 'largest', 0)).toEqual({ width: 1200, height: 600 });
    expect(computeReferenceDimensions(imgs, 'smallest', 0)).toEqual({ width: 800, height: 400 });
  });

  it('round-trips worldToScreen and screenToWorld cleanly', () => {
    const vp = { width: 1000, height: 600 };
    const ref = { width: 800, height: 500 };
    const world = { x: 123, y: 277 };
    const screen = worldToScreen(world, vp, ref, 35, -20, 2.5);
    const back = screenToWorld(screen, vp, ref, 35, -20, 2.5);
    expect(back.x).toBeCloseTo(world.x, 5);
    expect(back.y).toBeCloseTo(world.y, 5);
  });

  it('keeps the world point under the cursor stationary when zooming around cursor', () => {
    const vp = { width: 800, height: 600 };
    const ref = { width: 800, height: 600 };
    const cursor = { x: 250, y: 180 };
    const beforeWorld = screenToWorld(cursor, vp, ref, 10, -15, 1.0);
    const zoomed = zoomAroundScreenPoint(cursor, vp, ref, 10, -15, 1.0, 3.0);
    const afterWorld = screenToWorld(cursor, vp, ref, zoomed.panX, zoomed.panY, zoomed.zoom);
    expect(afterWorld.x).toBeCloseTo(beforeWorld.x, 4);
    expect(afterWorld.y).toBeCloseTo(beforeWorld.y, 4);
  });

  it('clamps extreme pan values so image stays reachable', () => {
    const clamped = clampPan(999999, -999999, { width: 800, height: 600 }, { width: 800, height: 600 }, 2);
    expect(clamped.panX).toBeLessThan(1000);
    expect(clamped.panY).toBeGreaterThan(-1000);
  });

  it('computes 9-point anchor positions and fit modes accurately', () => {
    expect(getAnchorFactors('top-left')).toEqual({ ax: 0, ay: 0 });
    expect(getAnchorFactors('center')).toEqual({ ax: 0.5, ay: 0.5 });
    expect(getAnchorFactors('bottom-right')).toEqual({ ax: 1, ay: 1 });

    const ref = { width: 800, height: 600 };

    // Actual size anchored bottom-right + fine offset
    const noneBR = computeImagePlacement(400, 200, ref, 'none', 'bottom-right', { x: -10, y: 5 });
    expect(noneBR.width).toBe(400);
    expect(noneBR.height).toBe(200);
    expect(noneBR.x).toBe(390);
    expect(noneBR.y).toBe(405);

    // Contain preserves aspect ratio
    const contain = computeImagePlacement(400, 400, ref, 'contain', 'center');
    expect(contain.width).toBe(600);
    expect(contain.height).toBe(600);
    expect(contain.x).toBe(100);
    expect(contain.y).toBe(0);

    // Cover clips overflow
    const cover = computeImagePlacement(400, 400, ref, 'cover', 'top-left');
    expect(cover.width).toBe(800);
    expect(cover.height).toBe(800);
    expect(cover.clipToRef).toBe(true);

    // Stretch scales non-uniformly via scaleX/scaleY so both raster and SVG images fill ref edge-to-edge
    const stretch = computeImagePlacement(400, 200, ref, 'stretch', 'center');
    expect(stretch.width * stretch.scaleX).toBeCloseTo(800, 4);
    expect(stretch.height * stretch.scaleY).toBeCloseTo(600, 4);
    expect(stretch.scaleX).toBeCloseTo(2, 4);
    expect(stretch.scaleY).toBeCloseTo(3, 4);
    expect(stretch.x).toBe(0);
    expect(stretch.y).toBe(0);

    // Warp outputs matrix3d
    const warp = computeImagePlacement(400, 200, ref, 'warp', 'center');
    expect(warp.matrix3d).toMatch(/^matrix3d\(/);
  });

  it('prevents checkerboard bleed-through in Fade pair and sequence modes', () => {
    expect(computeFadePairOpacities(0)).toEqual({ baseOpacity: 1, compareOpacity: 0 });
    expect(computeFadePairOpacities(50)).toEqual({ baseOpacity: 1, compareOpacity: 0.5 });
    expect(computeFadePairOpacities(100)).toEqual({ baseOpacity: 0, compareOpacity: 1 });

    const seqMid = computeFadeSequence(50, 3);
    expect(seqMid.lowerIndex).toBe(1);
    expect(seqMid.upperIndex).toBe(2);
    expect(seqMid.lowerOpacity).toBe(1);
    expect(seqMid.upperOpacity).toBe(0);

    const seqEnd = computeFadeSequence(100, 3);
    expect(seqEnd.upperIndex).toBe(2);
    expect(seqEnd.upperOpacity).toBe(1);
    expect(seqEnd.lowerOpacity).toBe(0);
  });

  it('normalizes Onion Skin all-layers opacity so Base image is not washed out', () => {
    const ops = computeOnionAllLayerOpacities([1, 2, 3, 4], 100);
    expect(ops[1]).toBeCloseTo(0.5, 4);
    expect(ops[2]).toBeCloseTo(1 / 3, 4);
    expect(ops[3]).toBeCloseTo(0.25, 4);
    expect(ops[4]).toBeCloseTo(0.2, 4);
  });

  it('simultaneously zooms and translates during two-finger pinch without anchor drift', () => {
    const vp = { width: 800, height: 600 };
    const ref = { width: 800, height: 600 };
    const startMid = { x: 300, y: 250 };
    const currentMid = { x: 380, y: 290 };
    const anchorBefore = screenToWorld(startMid, vp, ref, 0, 0, 1);

    const pinched = zoomAndPanPinch(startMid, currentMid, vp, ref, 0, 0, 1, 2);
    const screenAfter = worldToScreen(anchorBefore, vp, ref, pinched.panX, pinched.panY, pinched.zoom);
    expect(screenAfter.x).toBeCloseTo(currentMid.x, 4);
    expect(screenAfter.y).toBeCloseTo(currentMid.y, 4);
  });
});
