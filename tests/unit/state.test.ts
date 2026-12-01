import { describe, expect, it } from 'vitest';
import {
  buildImageRequestKey,
  buildImageSourceIdentity,
  canCompare,
  createInitialState,
  hasActiveTransforms,
  hasDimensionMismatch,
  parseAnchor,
  parseFit,
  parseMode,
  parseTheme,
  parseZoom,
  reconcileSelection,
  resolveImages,
} from '../../src/core/state';
import type { CompareImageInput } from '../../src/types';

describe('state management & validation', () => {
  it('clamps images to maximum 6 and flags clampedCount', () => {
    const inputs = Array.from({ length: 8 }, (_, i) => ({
      src: `img-${i}.png`,
      alt: `Image ${i + 1}`,
    }));
    const res = resolveImages(inputs, []);
    expect(res.images).toHaveLength(6);
    expect(res.totalSuppliedCount).toBe(8);
    expect(res.clampedCount).toBe(true);
  });

  it('requires at least 2 images to compare', () => {
    const state = createInitialState();
    expect(canCompare(state)).toBe(false);
    state.images = resolveImages([{ src: 'a.png', alt: 'A' }], []).images;
    expect(canCompare(state)).toBe(false);
    state.images = resolveImages(
      [
        { src: 'a.png', alt: 'A' },
        { src: 'b.png', alt: 'B' },
      ],
      [],
    ).images;
    expect(canCompare(state)).toBe(true);
  });

  it('auto-swaps A and B when selecting the same index in pairwise modes', () => {
    const state = createInitialState();
    state.images = resolveImages(
      [
        { src: 'a.png', alt: 'A' },
        { src: 'b.png', alt: 'B' },
        { src: 'c.png', alt: 'C' },
      ],
      [],
    ).images;
    state.activeIndex = 0;
    state.compareIndex = 1;

    // User sets activeIndex = 1 (same as compareIndex) -> compareIndex auto-swaps to 0
    reconcileSelection(state, 1, undefined);
    expect(state.activeIndex).toBe(1);
    expect(state.compareIndex).toBe(0);

    // User sets compareIndex = 1 (same as activeIndex) -> activeIndex auto-swaps to 0
    reconcileSelection(state, undefined, 1);
    expect(state.activeIndex).toBe(0);
    expect(state.compareIndex).toBe(1);
  });

  it('falls back gracefully on invalid attribute values', () => {
    expect(parseMode('invalid')).toBe('side-by-side');
    expect(parseFit('bogus')).toBe('contain');
    expect(parseAnchor('nowhere')).toBe('center');
    expect(parseTheme('sepia')).toBe('auto');
    expect(parseZoom('NaN')).toEqual({ zoom: 0, isFit: true });
    expect(parseZoom('999')).toEqual({ zoom: 16, isFit: false });
    expect(parseZoom('0.01')).toEqual({ zoom: 0.1, isFit: false });
  });

  it('detects dimension mismatch and active transforms', () => {
    const state = createInitialState();
    state.images = resolveImages(
      [
        { src: 'a.png', alt: 'A' },
        { src: 'b.png', alt: 'B' },
      ],
      [],
    ).images;
    state.images[0]!.status = 'loaded';
    state.images[0]!.naturalWidth = 800;
    state.images[0]!.naturalHeight = 600;
    state.images[1]!.status = 'loaded';
    state.images[1]!.naturalWidth = 600;
    state.images[1]!.naturalHeight = 600;

    expect(hasDimensionMismatch(state.images)).toBe(true);
    expect(hasActiveTransforms(state)).toBe(false);
    state.fit = 'stretch';
    expect(hasActiveTransforms(state)).toBe(true);
  });

  it('handles sparse arrays without throwing and avoids delimiter collisions in source/request keys', () => {
    const sparse = new Array<CompareImageInput>(2);
    sparse[1] = { src: 'valid.png', alt: 'Valid' };
    const res = resolveImages(sparse, []);
    expect(res.images).toHaveLength(1);
    expect(res.droppedInvalidCount).toBe(1);
    expect(res.images[0]!.src).toBe('valid.png');

    const a = { src: '/first|third', srcset: '/first' };
    const b = { src: '/first', srcset: 'third|/first' };
    expect(buildImageSourceIdentity(a)).not.toBe(buildImageSourceIdentity(b));
    expect(buildImageRequestKey(a, 0)).not.toBe(buildImageRequestKey(b, 0));

    // Accepts srcset-only inputs without requiring src
    const srcsetOnly = resolveImages(
      [
        { srcset: 'a-1x.png 1x, a-2x.png 2x', alt: 'Responsive A' },
        { srcset: 'b-1x.png 1x, b-2x.png 2x', alt: 'Responsive B' },
      ],
      [],
    );
    expect(srcsetOnly.images).toHaveLength(2);
    expect(srcsetOnly.droppedInvalidCount).toBe(0);
    expect(srcsetOnly.images[0]!.srcset).toBe('a-1x.png 1x, a-2x.png 2x');
  });
});
