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
      const text = isBase64 ? atob(payload) : decodeURIComponent(payload);
      return { mime, text };
    }
    if (isBase64) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return { mime, bytes };
    }
  } catch {
    return { mime };
  }
  return { mime };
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
    if (decoded.mime === 'image/svg+xml' && decoded.text !== undefined) {
      return isAnimatedSvgText(decoded.text);
    }
    if (decoded.bytes) {
      return isAnimatedImageBytes(decoded.bytes);
    }
    return decoded.mime === 'image/gif' || decoded.mime === 'image/apng';
  }
  return null;
}

/**
 * Asynchronous binary/text inspection for blob:, same-origin, and CORS-readable
 * cross-origin http(s): image URLs, with a conservative extension fallback for opaque URLs.
 */
export async function detectImageAnimationAsync(
  url: string,
  crossorigin?: string,
): Promise<boolean> {
  if (!url) return false;
  const sync = detectImageAnimationSync(url);
  if (sync !== null) return sync;

  // Bytes we cannot read are unverified: stay conservative (paused + Play control) unless the
  // URL names a format that cannot animate. Authors can override with `animated: false`.
  const fallbackMaybeAnimated = !/\.(jpe?g|bmp|ico|tiff?)(\?|#|$)/i.test(url);

  if (typeof fetch !== 'function') {
    return fallbackMaybeAnimated;
  }

  try {
    const isBlob = url.startsWith('blob:');
    let sameOrigin = isBlob;
    if (!isBlob && typeof location !== 'undefined') {
      try {
        sameOrigin = new URL(url, location.href).origin === location.origin;
      } catch {
        sameOrigin = false;
      }
    }

    const res = sameOrigin
      ? await fetch(url)
      : await fetch(url, {
          mode: 'cors',
          credentials: crossorigin === 'use-credentials' ? 'include' : 'omit',
        });
    if (!res.ok) return fallbackMaybeAnimated;
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('svg') || /\.svg(\?|#|$)/i.test(url)) {
      const text = await res.text();
      return isAnimatedSvgText(text);
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (isAnimatedImageBytes(bytes)) return true;
    // Also detect SVG delivered with a generic MIME type (e.g. text/plain or application/octet-stream)
    const head = asciiAt(bytes, 0, Math.min(256, bytes.length));
    if (/<svg[\s>]|<\?xml/i.test(head)) {
      const text = new TextDecoder().decode(bytes);
      return isAnimatedSvgText(text);
    }
    return false;
  } catch {
    return fallbackMaybeAnimated;
  }
}
