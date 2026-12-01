import { describe, expect, it } from 'vitest';
import { isAnimatedSvgText } from '../../src/core/animation-detect';
import { resolveImages } from '../../src/core/state';

describe('Pi Review Round 10 unit regressions', () => {
  it('never reuses a request generation when the same URL is removed and re-added; keeps it for metadata edits (P0-5)', () => {
    const input = [{ src: '/same.svg', alt: 'A' }, { src: '/other.png', alt: 'B' }];
    const first = resolveImages(input, []).images;
    const cleared = resolveImages([], first).images;
    const readded = resolveImages(input, cleared).images;
    expect(readded[0]!.generation).not.toBe(first[0]!.generation);
    expect(readded[0]!.requestKey).toBe(first[0]!.requestKey);
    const relabeled = resolveImages([{ ...input[0]!, alt: 'Renamed' }, input[1]!], readded).images;
    expect(relabeled[0]!.generation).toBe(readded[0]!.generation);
  });

  it('detects SVG CSS animation hidden behind XML character references and CSS escapes (P0-3)', () => {
    expect(isAnimatedSvgText('<style>&#64;keyframes k{} rect{&#97;nimation:k 1s infinite}</style>')).toBe(true);
    expect(isAnimatedSvgText('<style>&#x40;keyframes k{}</style>')).toBe(true);
    expect(isAnimatedSvgText('<style>rect{\\61 nimation:k 1s infinite}</style>')).toBe(true);
    expect(isAnimatedSvgText('<style>@\\6b eyframes k{}</style>')).toBe(true);
    expect(isAnimatedSvgText('<style>rect{fill:red}</style>')).toBe(false);
  });
});
