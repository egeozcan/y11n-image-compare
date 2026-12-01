/**
 * Zero-dependency binary/markup animated-image detector & still-frame capturer
 * to support WCAG 2.2.2 Pause, Stop, Hide for animated GIF, APNG, WebP, and SVG inputs.
 */

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i]!);
  }
  return out;
}

/** Detects multi-frame GIF87a / GIF89a streams by counting Image Descriptor blocks (0x2C). */
export function isAnimatedGifBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 14) return false;
  const sig = asciiAt(bytes, 0, 6);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return false;

  let pos = 6;
  const packed = bytes[pos + 4]!;
  pos += 7;
  if (packed & 0x80) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1));
    pos += gctSize;
  }

  let frames = 0;
  while (pos < bytes.length) {
    const b = bytes[pos++]!;
    if (b === 0x3b) break; // Trailer
    if (b === 0x2c) {
      // Image Descriptor
      frames++;
      if (frames >= 2) return true;
      if (pos + 9 > bytes.length) break;
      const imgPacked = bytes[pos + 8]!;
      pos += 9;
      if (imgPacked & 0x80) {
        pos += 3 * (1 << ((imgPacked & 0x07) + 1));
      }
      pos++; // LZW min code size
      while (pos < bytes.length) {
        const subLen = bytes[pos++]!;
        if (subLen === 0) break;
        pos += subLen;
      }
    } else if (b === 0x21) {
      // Extension block
      pos++; // label
      while (pos < bytes.length) {
        const subLen = bytes[pos++]!;
        if (subLen === 0) break;
        pos += subLen;
      }
    } else {
      break;
    }
  }
  return false;
}

/** Detects APNG streams by looking for an `acTL` chunk before `IDAT`. */
export function isAnimatedPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 33) return false;
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return false;
  }
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const len =
      ((bytes[pos]! << 24) |
        (bytes[pos + 1]! << 16) |
        (bytes[pos + 2]! << 8) |
        bytes[pos + 3]!) >>>
      0;
    const type = asciiAt(bytes, pos + 4, 4);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    pos += 12 + len;
  }
  return false;
}

/** Detects animated WebP containers by checking RIFF/WEBP and `ANIM` chunk or VP8X animation flag. */
export function isAnimatedWebpBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false;
  if (asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') return false;
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const chunk = asciiAt(bytes, pos, 4);
    const size =
      (bytes[pos + 4]! |
        (bytes[pos + 5]! << 8) |
        (bytes[pos + 6]! << 16) |
        (bytes[pos + 7]! << 24)) >>>
      0;
    if (chunk === 'ANIM') return true;
    if (chunk === 'VP8X' && pos + 9 <= bytes.length && (bytes[pos + 8]! & 0x02) !== 0) {
      return true;
    }
    pos += 8 + size + (size & 1);
  }
  return false;
}

export function isAnimatedSvgText(text: string): boolean {
  return /<\s*(animate|animateTransform|animateMotion|set)\b|@keyframes\b/i.test(text);
}

export function isAnimatedImageBytes(bytes: Uint8Array): boolean {
  return isAnimatedGifBytes(bytes) || isAnimatedPngBytes(bytes) || isAnimatedWebpBytes(bytes);
}

function decodeDataUrl(url: string): { mime: string; bytes?: Uint8Array; text?: string } | null {
  if (!url.startsWith('data:')) return null;
  const comma = url.indexOf(',');
  if (comma === -1) return null;
  const meta = url.slice(5, comma);
  const payload = url.slice(comma + 1);
  const mime = (meta.split(';')[0] ?? '').toLowerCase();
  const isBase64 = /;base64$/i.test(meta);
  try {
    if (mime === 'image/svg+xml') {
      const raw = isBase64
        ? Uint8Array.from(atob(payload.replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))), (c) => c.charCodeAt(0))
        : percentDecodeToBytes(payload);
      const text = decodeSvgBytes(raw);
      return text === null ? { mime } : { mime, text };
    }
    if (isBase64) {
      const bin = atob(payload.replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\s+/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return { mime, bytes };
    }
    // Percent-encoded (non-base64) binary payload: %XX escapes are raw bytes, other chars are UTF-8
    return { mime, bytes: percentDecodeToBytes(payload) };
  } catch {
    return { mime };
  }
}

/**
 * Decodes SVG/XML bytes per XML encoding rules: BOM first (UTF-8 / UTF-16LE / UTF-16BE), then
 * BOM-less UTF-16 sniffing of '<', then the XML declaration's encoding="...", else UTF-8.
 * Returns null when the encoding is unsupported, so callers treat the source as unverified.
 */
export function decodeSvgBytes(bytes: Uint8Array): string | null {
  if (typeof TextDecoder === 'undefined') return null;
  let label = 'utf-8';
  let offset = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  } else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    label = 'utf-16le';
    offset = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    label = 'utf-16be';
    offset = 2;
  } else if (bytes[0] === 0x3c && bytes[1] === 0x00) {
    label = 'utf-16le';
  } else if (bytes[0] === 0x00 && bytes[1] === 0x3c) {
    label = 'utf-16be';
  } else {
    const head = asciiAt(bytes, 0, Math.min(200, bytes.length));
    const decl = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/i.exec(head);
    if (decl) label = decl[1]!.toLowerCase();
  }
  try {
    return new TextDecoder(label).decode(bytes.subarray(offset));
  } catch {
    return null;
  }
}

function looksLikeSvgOrXml(bytes: Uint8Array): boolean {
  const utf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    (bytes[0] === 0x3c && bytes[1] === 0x00) ||
    (bytes[0] === 0x00 && bytes[1] === 0x3c);
  if (utf16) return true;
  const head = asciiAt(bytes, 0, Math.min(256, bytes.length));
  return /<svg[\s>]|<\?xml/i.test(head);
}

function percentDecodeToBytes(payload: string): Uint8Array {
  const out: number[] = [];
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    if (ch === 0x25 /* % */ && /^[0-9a-f]{2}$/i.test(payload.slice(i + 1, i + 3))) {
      out.push(parseInt(payload.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (ch < 0x80) {
      out.push(ch);
    } else if (encoder) {
      const cp = payload.codePointAt(i)!;
      const chunk = String.fromCodePoint(cp);
      for (const b of encoder.encode(chunk)) out.push(b);
      if (cp > 0xffff) i++;
    } else {
      out.push(ch & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/**
 * Synchronous fast-path check for data: URLs.
 * Returns `boolean` if known synchronously, or `null` if async byte inspection is needed
 * (including empty/srcset-only inputs whose `currentSrc` is not yet selected).
 */
export function detectImageAnimationSync(url: string): boolean | null {
  if (!url) return null;
  if (url.startsWith('data:')) {
    const decoded = decodeDataUrl(url);
    if (!decoded) return false;
    if (decoded.mime === 'image/svg+xml') {
      // Undecodable SVG is unverified: keep it paused with Play available (WCAG 2.2.2)
      return decoded.text !== undefined ? isAnimatedSvgText(decoded.text) : true;
    }
    if (decoded.bytes) {
      if (isAnimatedImageBytes(decoded.bytes)) return true;
      if (looksLikeSvgOrXml(decoded.bytes)) {
        const text = decodeSvgBytes(decoded.bytes);
        return text === null ? true : isAnimatedSvgText(text);
      }
      return false;
    }
    // Payload could not be decoded: unverified, never assume static (WCAG 2.2.2)
    return true;
  }
  return null;
}

/**
 * Asynchronous binary/text inspection for blob:, same-origin, and CORS-readable
 * cross-origin http(s): image URLs, with a conservative extension fallback for opaque URLs.
 */
const VALID_REFERRER_POLICIES = new Set([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url',
]);

export interface AnimationFetchContext {
  crossorigin?: string;
  referrerpolicy?: string;
  /** Fetch bound to the owning document's realm (so adoption into another document keeps working). */
  fetchImpl?: typeof fetch;
  /** The owning document's base URL / origin for same-origin decisions. */
  baseHref?: string;
  origin?: string;
  /** Natural size of the representation the <img> actually displays (for representation cross-checks). */
  expectedWidth?: number;
  expectedHeight?: number;
}

/** Accept header Chromium sends for <img> requests, so negotiated URLs return the same representation. */
const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';

export async function detectImageAnimationAsync(
  url: string,
  ctx: AnimationFetchContext = {},
): Promise<boolean> {
  const { crossorigin, referrerpolicy } = ctx;
  const fetchFn = ctx.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!url) return false;
  const sync = detectImageAnimationSync(url);
  if (sync !== null) return sync;

  // Bytes we cannot read are unverified: stay conservative (paused + Play control) unless the
  // URL names a format that cannot animate. Authors can override with `animated: false`.
  const fallbackMaybeAnimated = !/\.(jpe?g|bmp|ico|tiff?)(\?|#|$)/i.test(url);

  if (!fetchFn) {
    return fallbackMaybeAnimated;
  }

  try {
    const isBlob = url.startsWith('blob:');
    let sameOrigin = isBlob;
    const baseHref = ctx.baseHref ?? (typeof location !== 'undefined' ? location.href : undefined);
    const origin = ctx.origin ?? (typeof location !== 'undefined' ? location.origin : undefined);
    if (!isBlob && baseHref && origin) {
      try {
        sameOrigin = new URL(url, baseHref).origin === origin;
      } catch {
        sameOrigin = false;
      }
    }

    // Mirror the <img> request's privacy settings: never disclose more referrer than the image did
    const init: RequestInit = { headers: { Accept: IMAGE_ACCEPT } };
    const policy = (referrerpolicy ?? '').trim().toLowerCase();
    if (VALID_REFERRER_POLICIES.has(policy)) init.referrerPolicy = policy as ReferrerPolicy;
    if (!sameOrigin) {
      init.mode = 'cors';
      init.credentials = crossorigin === 'use-credentials' ? 'include' : 'omit';
    }
    const res = await fetchFn(url, init);
    if (!res.ok) return fallbackMaybeAnimated;
    // Content negotiation means the bytes we read may not be the bytes the <img> displays: an
    // inspected "static" answer cannot be trusted, so keep the source unverified (paused)
    const vary = (res.headers.get('vary') ?? '').toLowerCase();
    const negotiated = vary.includes('*') || /\baccept\b/.test(vary) || /\buser-agent\b/.test(vary);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const bytes = new Uint8Array(await res.arrayBuffer());
    const isSvg = contentType.includes('svg') || /\.svg(\?|#|$)/i.test(url) || looksLikeSvgOrXml(bytes);
    if (isSvg) {
      const text = decodeSvgBytes(bytes);
      if (text === null || isAnimatedSvgText(text)) return true;
      return negotiated ? true : false;
    }
    if (isAnimatedImageBytes(bytes)) return true;
    if (negotiated) return true;
    // Cross-check that the inspected raster is the displayed representation
    if (ctx.expectedWidth && ctx.expectedHeight && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(new Blob([bytes], contentType ? { type: contentType } : undefined));
        const matches = bmp.width === ctx.expectedWidth && bmp.height === ctx.expectedHeight;
        bmp.close?.();
        if (!matches) return true;
      } catch {
        // Not decodable as the displayed raster: unverified
        return true;
      }
    }
    return false;
  } catch {
    return fallbackMaybeAnimated;
  }
}
