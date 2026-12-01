import { describe, expect, it } from 'vitest';
import { detectImageAnimationAsync, detectImageAnimationSync } from '../../src/core/animation-detect';
import {
  buildImageRequestKey,
  buildImageSourceIdentity,
  isAnimationFrozen,
  normalizeCrossOrigin,
} from '../../src/core/state';

describe('Pi Review Round 7 unit regressions', () => {
  it('normalizes CORS settings: absent stays No CORS, empty/invalid/anonymous are Anonymous (P1-8)', () => {
    expect(normalizeCrossOrigin(undefined)).toBeUndefined();
    expect(normalizeCrossOrigin('')).toBe('anonymous');
    expect(normalizeCrossOrigin('anonymous')).toBe('anonymous');
    expect(normalizeCrossOrigin('bogus')).toBe('anonymous');
    expect(normalizeCrossOrigin('USE-CREDENTIALS')).toBe('use-credentials');
    // Round 8 P1-10: whitespace-padded value is invalid in HTML and must stay anonymous
    expect(normalizeCrossOrigin(' use-credentials ')).toBe('anonymous');
    const base = { src: 'https://x.test/a.png' };
    expect(buildImageSourceIdentity({ ...base, crossorigin: '' })).toBe(
      buildImageSourceIdentity({ ...base, crossorigin: 'anonymous' }),
    );
    expect(buildImageRequestKey({ ...base, crossorigin: '' }, 0)).not.toBe(buildImageRequestKey(base, 0));
  });

  it('freezes unverified sources, and animated sources in Difference even while playing (P0-3 / P1-10)', () => {
    expect(isAnimationFrozen({ animated: undefined }, { animationsPlaying: true, mode: 'toggle' })).toBe(true);
    expect(isAnimationFrozen({ animated: true }, { animationsPlaying: true, mode: 'difference' })).toBe(true);
    expect(isAnimationFrozen({ animated: true }, { animationsPlaying: true, mode: 'fade' })).toBe(false);
    expect(isAnimationFrozen({ animated: true }, { animationsPlaying: false, mode: 'fade' })).toBe(true);
    expect(isAnimationFrozen({ animated: false }, { animationsPlaying: false, mode: 'difference' })).toBe(false);
  });

  it('decodes percent-encoded binary data: URLs instead of assuming static (P0-4)', () => {
    // Minimal PNG signature + IHDR stub + acTL chunk header (detector stops at acTL)
    const bytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const enc = bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
    expect(detectImageAnimationSync(`data:image/png,${enc}`)).toBe(true);
    // Static PNG (no acTL before IDAT) percent-encoded stays static
    const staticBytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0,
    ];
    const staticEnc = staticBytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
    expect(detectImageAnimationSync(`data:image/png,${staticEnc}`)).toBe(false);
  });

  it('mirrors the image referrer policy and CORS mode on inspection fetches (P1-7)', async () => {
    const calls: RequestInit[] = [];
    const fakeFetch = (async (_url: string, init?: RequestInit) => {
      calls.push(init ?? {});
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }) as unknown as typeof fetch;
    await detectImageAnimationAsync('https://site.example/a.png', {
      referrerpolicy: 'no-referrer',
      fetchImpl: fakeFetch,
      baseHref: 'https://site.example/page',
      origin: 'https://site.example',
    });
    expect(calls[0]?.referrerPolicy).toBe('no-referrer');
    // Round 10: cross-origin sources are never fetched (CORS hides Vary) and stay unverified
    const crossResult = await detectImageAnimationAsync('https://cdn.example/x.png', {
      fetchImpl: fakeFetch,
      baseHref: 'https://site.example/page',
      origin: 'https://site.example',
    });
    expect(crossResult).toBe(true);
    expect(calls).toHaveLength(1);
    // Invalid policies are never forwarded (would make fetch throw)
    await detectImageAnimationAsync('https://site.example/b.png', {
      referrerpolicy: 'nonsense',
      fetchImpl: fakeFetch,
      baseHref: 'https://site.example/page',
      origin: 'https://site.example',
    });
    expect(calls[1]?.referrerPolicy).toBeUndefined();
  });
});
