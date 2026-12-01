import { describe, expect, it } from 'vitest';
import {
  detectImageAnimationAsync,
  detectImageAnimationSync,
  isAnimatedAvifBytes,
  isAnimatedSvgText,
  isKnownRasterFormat,
} from '../../src/core/animation-detect';

const ctxBase = { baseHref: 'https://site.example/page', origin: 'https://site.example' };

function fakeFetch(body: Uint8Array | string, headers: Record<string, string>, calls: RequestInit[] = []) {
  return (async (_url: string, init?: RequestInit) => {
    calls.push(init ?? {});
    return new Response(body as BodyInit, { status: 200, headers });
  }) as unknown as typeof fetch;
}

function ftyp(major: string, compat: string[]): Uint8Array {
  const size = 16 + compat.length * 4;
  const out = new Uint8Array(size + 8);
  out.set([0, 0, 0, size], 0);
  out.set([...'ftyp'].map((c) => c.charCodeAt(0)), 4);
  out.set([...major].map((c) => c.charCodeAt(0)), 8);
  compat.forEach((b, i) => out.set([...b].map((c) => c.charCodeAt(0)), 16 + i * 4));
  return out;
}

describe('Pi Review Round 9 unit regressions', () => {
  it('detects namespace-prefixed SMIL and CSS animation declarations in SVG (P0-3)', () => {
    expect(isAnimatedSvgText('<s:animate attributeName="x"/>')).toBe(true);
    expect(isAnimatedSvgText('<svg:animateTransform type="rotate"/>')).toBe(true);
    expect(isAnimatedSvgText('<rect style="animation: spin 1s infinite"/>')).toBe(true);
    expect(isAnimatedSvgText('<rect fill="red"/>')).toBe(false);
  });

  it('recognizes AVIF image sequences and keeps unknown formats unverified (P0-3)', () => {
    expect(isAnimatedAvifBytes(ftyp('avis', ['avif', 'mif1']))).toBe(true);
    expect(isAnimatedAvifBytes(ftyp('avif', ['mif1', 'avis']))).toBe(true);
    expect(isAnimatedAvifBytes(ftyp('avif', ['mif1', 'miaf']))).toBe(false);
    expect(isKnownRasterFormat(ftyp('avif', ['mif1', 'miaf']))).toBe(true);
    expect(isKnownRasterFormat(ftyp('heic', ['mif1', 'heix']))).toBe(false);
    const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
    expect(detectImageAnimationSync(`data:image/avif;base64,${b64(ftyp('avis', ['avif']))}`)).toBe(true);
    expect(detectImageAnimationSync(`data:image/heic;base64,${b64(ftyp('heic', ['mif1']))}`)).toBe(true);
  });

  it('parses exact Vary tokens: Accept-Encoding is benign, Sec-Fetch-Dest is not (P0-4)', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);
    expect(
      await detectImageAnimationAsync('/a.jpg', {
        ...ctxBase,
        fetchImpl: fakeFetch(jpeg, { 'content-type': 'image/jpeg', vary: 'Accept-Encoding' }),
      }),
    ).toBe(false);
    expect(
      await detectImageAnimationAsync('/b.jpg', {
        ...ctxBase,
        fetchImpl: fakeFetch(jpeg, { 'content-type': 'image/jpeg', vary: 'Sec-Fetch-Dest' }),
      }),
    ).toBe(true);
  });

  it('treats unreadable responses as unverified regardless of file extension (P0-5)', async () => {
    const notFound = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect(await detectImageAnimationAsync('/photo.jpg', { ...ctxBase, fetchImpl: notFound })).toBe(true);
  });

  it('never trims an invalid referrerpolicy into a valid one (P1-9)', async () => {
    const calls: RequestInit[] = [];
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);
    await detectImageAnimationAsync('https://site.example/x.jpg', {
      ...ctxBase,
      referrerpolicy: ' unsafe-url ',
      fetchImpl: fakeFetch(jpeg, { 'content-type': 'image/jpeg' }, calls),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.referrerPolicy).toBeUndefined();
  });
});
