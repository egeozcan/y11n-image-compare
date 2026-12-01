import { describe, expect, it } from 'vitest';
import {
  isAnimatedGifBytes,
  isAnimatedSvgText,
} from '../../src/core/animation-detect';
import {
  clampPan,
  computeContentBounds,
  computeFadePairOpacities,
  computeFadeSequence,
  computeFitScale,
  computeImagePlacement,
  computeOnionAllLayerAdditiveWeights,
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
    currentSrc: `img-${index}.png`,
    loadRevision: 0,
    sourceIdentityKey: JSON.stringify([`img-${index}.png`, '', '', '', '']),
    requestKey: JSON.stringify([`img-${index}.png`, '', '', '', '', 0]),
    generation: index + 1,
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

  it('clamps extreme pan values so image stays reachable and allows panning full overflow content', () => {
    const clamped = clampPan(999999, -999999, { width: 800, height: 600 }, { width: 800, height: 600 }, 2);
    expect(clamped.panX).toBeLessThan(1000);
    expect(clamped.panY).toBeGreaterThan(-1000);

    // At 200% zoom, clamping keeps at least some image inside the viewport (not pushed out of sight)
    const ref = { width: 800, height: 600 };
    const vp = { width: 800, height: 600 };
    const maxRight = clampPan(99999, 0, vp, ref, 2);
    const leftEdgeScreen = worldToScreen({ x: 0, y: 0 }, vp, ref, maxRight.panX, maxRight.panY, 2).x;
    expect(leftEdgeScreen).toBeLessThan(vp.width - 10);

    // Overflowing Actual-size 2000x2000 image over 100x100 base must be reachable to its edges
    const smallRef = { width: 100, height: 100 };
    const imgs = [makeImg(0, 100, 100), makeImg(1, 2000, 2000)];
    const bounds = computeContentBounds(imgs, smallRef, 'none', 'center', {}, {});
    expect(bounds.minX).toBe(-950);
    expect(bounds.maxX).toBe(1050);
    const panToLeftEdge = clampPan(2000, 0, { width: 800, height: 600 }, smallRef, 1, bounds);
    const bigLeftScreen = worldToScreen({ x: bounds.minX, y: 0 }, { width: 800, height: 600 }, smallRef, panToLeftEdge.panX, 0, 1).x;
    expect(bigLeftScreen).toBeGreaterThanOrEqual(0);
  });

  it('allows Auto-Fit scale below 10% for ultra-high-resolution images', () => {
    const fit = computeFitScale({ width: 1198, height: 420 }, { width: 8000, height: 6000 }, 24);
    expect(fit).toBeLessThan(0.1);
    expect(fit).toBeGreaterThan(0.05);
    expect(8000 * fit).toBeLessThanOrEqual(1198);
    expect(6000 * fit).toBeLessThanOrEqual(420);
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

  it('provides continuous crossfade weights in Fade pair and sequence modes without 99%->100% jump', () => {
    expect(computeFadePairOpacities(0)).toEqual({ baseOpacity: 1, compareOpacity: 0 });
    expect(computeFadePairOpacities(50)).toEqual({ baseOpacity: 0.5, compareOpacity: 0.5 });
    expect(computeFadePairOpacities(99).baseOpacity).toBeCloseTo(0.01, 4);
    expect(computeFadePairOpacities(99).compareOpacity).toBeCloseTo(0.99, 4);
    expect(computeFadePairOpacities(100)).toEqual({ baseOpacity: 0, compareOpacity: 1 });

    const seqMid = computeFadeSequence(50, 3);
    expect(seqMid.lowerIndex).toBe(1);
    expect(seqMid.upperIndex).toBe(2);
    expect(seqMid.lowerOpacity).toBe(1);
    expect(seqMid.upperOpacity).toBe(0);

    const seqQuarter = computeFadeSequence(25, 3);
    expect(seqQuarter.lowerIndex).toBe(0);
    expect(seqQuarter.upperIndex).toBe(1);
    expect(seqQuarter.lowerOpacity).toBeCloseTo(0.5, 4);
    expect(seqQuarter.upperOpacity).toBeCloseTo(0.5, 4);

    const seqEnd = computeFadeSequence(100, 3);
    expect(seqEnd.upperIndex).toBe(2);
    expect(seqEnd.upperOpacity).toBe(1);
    expect(seqEnd.lowerOpacity).toBe(0);
  });

  it('normalizes Onion Skin all-layers opacity for exact equal overlay weights at any master opacity', () => {
    const ops100 = computeOnionAllLayerOpacities([1, 2, 3, 4], 100);
    expect(ops100[1]).toBeCloseTo(0.5, 4);
    expect(ops100[2]).toBeCloseTo(1 / 3, 4);
    expect(ops100[3]).toBeCloseTo(0.25, 4);
    expect(ops100[4]).toBeCloseTo(0.2, 4);

    // At 50% master opacity with 2 overlays, both overlays must have identical final composited weights
    const ops50 = computeOnionAllLayerOpacities([1, 2], 50);
    const a1 = ops50[1]!;
    const a2 = ops50[2]!;
    const finalWeight1 = a1 * (1 - a2);
    const finalWeight2 = a2;
    expect(finalWeight1).toBeCloseTo(finalWeight2, 6);
    expect(finalWeight1).toBeCloseTo(1 / 6, 6);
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

  it('composes fine offset separately from warp matrix3d and supports large-source to tiny-destination warps', () => {
    // 800x500 with TR X = 999999 + offset X = +10 must keep matrix3d intact (no fallback to stretch)
    const placement = computeImagePlacement(
      800,
      500,
      { width: 800, height: 500 },
      'warp',
      'center',
      { x: 10, y: 0 },
      [
        { x: 0, y: 0 },
        { x: 999999, y: 0 },
        { x: 800, y: 500 },
        { x: 0, y: 500 },
      ],
    );
    expect(placement.matrix3d).toMatch(/^matrix3d\(/);
    expect(placement.x).toBe(10);

    // 100x100 source warped to tiny 3x3 destination quad with TL at (-1, 0) must succeed
    const tinyDst = computeImagePlacement(
      100,
      100,
      { width: 3, height: 3 },
      'warp',
      'center',
      { x: 0, y: 0 },
      [
        { x: -1, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 3 },
        { x: 0, y: 3 },
      ],
    );
    expect(tinyDst.matrix3d).toMatch(/^matrix3d\(/);

    // Order-independent additive Onion Skin All-Layers weights
    const add = computeOnionAllLayerAdditiveWeights([1, 2], 100);
    expect(add.baseOpacity).toBeCloseTo(1 / 3, 6);
    expect(add.overlayOpacities[1]).toBeCloseTo(1 / 3, 6);
    expect(add.overlayOpacities[2]).toBeCloseTo(1 / 3, 6);

    // Rounded integer stops in Fade Sequence snap cleanly to pure intermediate frames (e.g. 4 images: 0, 33, 67, 100)
    expect(computeFadeSequence(33, 4)).toEqual({
      lowerIndex: 1,
      upperIndex: 2,
      lowerOpacity: 1,
      upperOpacity: 0,
    });
    expect(computeFadeSequence(67, 4)).toEqual({
      lowerIndex: 2,
      upperIndex: 3,
      lowerOpacity: 1,
      upperOpacity: 0,
    });

    // Clipped Difference bounds stay strictly within ref frame even with +4000 offset
    const clipped = computeContentBounds(
      [makeImg(0, 400, 300), makeImg(1, 400, 300)],
      { width: 400, height: 300 },
      'contain',
      'center',
      { 1: { x: 4000, y: 0 } },
      {},
      [0, 1],
      true,
    );
    expect(clipped).toEqual({ minX: 0, minY: 0, maxX: 400, maxY: 300 });

    // Animated GIF / SVG detection
    const twoFrameGif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0,
      0xff, 0, 0, 0, 0, 0xff,
      0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
      0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,
      0x3b,
    ]);
    const singleFrameGif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0,
      0xff, 0, 0, 0, 0, 0xff,
      0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0,
      0x3b,
    ]);
    expect(isAnimatedGifBytes(twoFrameGif)).toBe(true);
    expect(isAnimatedGifBytes(singleFrameGif)).toBe(false);
    expect(isAnimatedSvgText('<svg><rect><animate attributeName="x" dur="2s"/></rect></svg>')).toBe(true);
    expect(isAnimatedSvgText('<svg><rect width="10" height="10"/></svg>')).toBe(false);
  });
});
