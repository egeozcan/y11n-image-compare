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

/**
 * SMIL elements with any namespace prefix (e.g. `<s:animate>` with xmlns:s=SVG), CSS keyframes,
 * and CSS `animation` declarations all make an SVG animated.
 */
export function isAnimatedSvgText(raw: string): boolean {
  // Normalize what the browser will see: XML character references (&#64; &#x61; &amp; ...) are
  // expanded by the XML parser, and CSS escapes (\61 nimation, @\6b eyframes) by the CSS tokenizer.
  // Pure string transforms only (no DOMParser), so this stays Trusted Types/CSP-safe.
  const xml = decodeXmlReferences(raw);
  const text = decodeCssEscapes(stripCssComments(xml));
  if (
    /<\s*(?:[A-Za-z_][\w.-]*:)?(animate|animateTransform|animateMotion|animateColor|set)\b/i.test(xml) ||
    /@(?:-webkit-)?keyframes\b/i.test(text) ||
    /\banimation(?:-name)?\s*:/i.test(text)
  ) {
    return true;
  }
  return svgEmbedsAnimation(raw, text);
}

let svgEmbedDepth = 0;
const MAX_SVG_EMBED_DEPTH = 3;

/**
 * SVG-as-image cannot load external resources, but it CAN paint embedded `data:` images
 * (`<image href>`, `<feImage>`, CSS `url(data:...)`), e.g. an SVG mask wrapping a looping GIF.
 * Classify each embedded data: source with bounded recursion; too-deep nesting is unverified.
 */
function svgEmbedsAnimation(raw: string, cssText: string): boolean {
  const hrefs: string[] = [];
  const attrRe = /<\s*(?:[A-Za-z_][\w.-]*:)?(?:image|feImage)\b[^>]*?\b(?:[A-Za-z_][\w.-]*:)?href\s*=\s*(["'])([\s\S]*?)\1/gi;
  for (let m = attrRe.exec(raw); m; m = attrRe.exec(raw)) hrefs.push(decodeXmlReferences(m[2]!).trim());
  const urlRe = /url\(\s*(["']?)(data:[^"')]+)\1\s*\)/gi;
  for (let m = urlRe.exec(cssText); m; m = urlRe.exec(cssText)) hrefs.push(m[2]!.trim());
  for (const href of hrefs) {
    if (!/^data:/i.test(href)) continue;
    if (svgEmbedDepth >= MAX_SVG_EMBED_DEPTH) return true;
    svgEmbedDepth++;
    try {
      if (detectImageAnimationSync(href) !== false) return true;
    } finally {
      svgEmbedDepth--;
    }
  }
  return false;
}

function decodeXmlReferences(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  // Two passes cover &amp;#64; style double encoding inside CDATA-free attribute/text content
  let out = text;
  for (let pass = 0; pass < 2; pass++) {
    out = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ref: string) => {
      if (ref[0] === '#') {
        const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return named[ref.toLowerCase()] ?? m;
    });
  }
  return out;
}

function stripCssComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

function decodeCssEscapes(text: string): string {
  return text.replace(/\\(?:([0-9a-f]{1,6})\s?|([^\n0-9a-f]))/gi, (_m, hex: string | undefined, ch: string | undefined) => {
    if (hex) {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
    }
    return ch ?? '';
  });
}

/** Detects AVIF image sequences (ISOBMFF `ftyp` major or compatible brand `avis`). */
export function isAnimatedAvifBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || asciiAt(bytes, 4, 4) !== 'ftyp') return false;
  const boxSize = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
  const end = Math.min(bytes.length, Math.max(16, boxSize));
  if (asciiAt(bytes, 8, 4) === 'avis') return true;
  for (let pos = 16; pos + 4 <= end; pos += 4) {
    if (asciiAt(bytes, pos, 4) === 'avis') return true;
  }
  return false;
}

export function isAnimatedImageBytes(bytes: Uint8Array): boolean {
  return (
    isAnimatedGifBytes(bytes) ||
    isAnimatedPngBytes(bytes) ||
    isAnimatedWebpBytes(bytes) ||
    isAnimatedAvifBytes(bytes)
  );
}

/**
 * Formats the detector can positively classify. Anything else (HEIC, JPEG XL, unknown) is
 * UNVERIFIED and must stay paused rather than be assumed static (WCAG 2.2.2).
 */
export function isKnownRasterFormat(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true; // JPEG
  if (bytes[0] === 0x89 && asciiAt(bytes, 1, 3) === 'PNG') return true;
  const six = asciiAt(bytes, 0, 6);
  if (six === 'GIF87a' || six === 'GIF89a') return true;
  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') return true;
  if (asciiAt(bytes, 0, 2) === 'BM') return true; // BMP
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return true; // ICO
  if (asciiAt(bytes, 4, 4) === 'ftyp') {
    const brands = asciiAt(bytes, 8, 4) + asciiAt(bytes, 16, Math.max(0, Math.min(bytes.length, 64) - 16));
    return /avif|avis/.test(brands);
  }
  return false;
}

/** Animated => true; known static raster => false; unrecognized => true (unverified, keep paused). */
function classifyRasterBytes(bytes: Uint8Array): boolean {
  if (isAnimatedImageBytes(bytes)) return true;
  return !isKnownRasterFormat(bytes);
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
      return classifyRasterBytes(decoded.bytes);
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
  /** Deadline after which the source is reported unverified (default 4000 ms). */
  timeoutMs?: number;
  /** Reports the media kind actually read (lets Difference treat blob:/extensionless SVGs as vector). */
  onKind?: (kind: 'svg' | 'raster') => void;
  /**
   * Called when the verdict is a fallback guess (bytes unreadable, failed or timed out), not an
   * inspection: a `false` then is not verification that the source is static.
   */
  onUnverified?: () => void;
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

  // When the bytes cannot be read:
  // - same-origin/blob: unverified => keep paused with Play available (WCAG 2.2.2);
  // - cross-origin: play by default (product decision), pausing only obvious GIF/APNG URLs.
  //   Authors can opt in with `animated: true` / `data-animated="true"`.
  const fallbackMaybeAnimated = sameOrigin ? true : /\.(gif|apng)(\?|#|$)/i.test(url);

  if (!fetchFn) {
    ctx.onUnverified?.();
    return fallbackMaybeAnimated;
  }

  try {
    // Mirror the <img> request's privacy settings: never disclose more referrer than the image did
    const init: RequestInit = { headers: { Accept: IMAGE_ACCEPT } };
    // HTML enumerated attribute: ASCII case-insensitive, NO trimming (" unsafe-url " is invalid)
    const policy = (referrerpolicy ?? '').toLowerCase();
    if (VALID_REFERRER_POLICIES.has(policy)) init.referrerPolicy = policy as ReferrerPolicy;
    if (!sameOrigin) {
      init.mode = 'cors';
      init.credentials = crossorigin === 'use-credentials' ? 'include' : 'omit';
    }
    // A stalled inspection must not leave the image frozen without a Play control: time out to
    // "unverified" so Play becomes available
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller) init.signal = controller.signal;
    const timeoutMs = ctx.timeoutMs ?? 4000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller?.abort();
        resolve('timeout');
      }, timeoutMs);
    });
    const work = (async (): Promise<boolean> => {
    const res = await fetchFn(url, init);
    if (!res.ok) {
      ctx.onUnverified?.();
      return fallbackMaybeAnimated;
    }
    // Content negotiation means the bytes we read may not be the bytes the <img> displays: an
    // inspected "static" answer cannot be trusted, so keep the source unverified (paused)
    // Any Vary dimension other than the ones our request provably shares with the <img> request
    // (Accept-Encoding; Origin when the image itself is a CORS request) means the bytes we read may
    // not be the displayed representation (e.g. Sec-Fetch-Dest: image vs empty)
    const varyTokens = (res.headers.get('vary') ?? '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const benign = new Set(['accept-encoding']);
    if (crossorigin !== undefined) benign.add('origin');
    const negotiated = varyTokens.some((t) => !benign.has(t));
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const bytes = new Uint8Array(await res.arrayBuffer());
    const isSvg = contentType.includes('svg') || /\.svg(\?|#|$)/i.test(url) || looksLikeSvgOrXml(bytes);
    ctx.onKind?.(isSvg ? 'svg' : 'raster');
    if (isSvg) {
      const text = decodeSvgBytes(bytes);
      if (text === null || isAnimatedSvgText(text)) return true;
      return negotiated ? true : false;
    }
    if (isAnimatedImageBytes(bytes)) return true;
    if (negotiated) return true;
    if (!isKnownRasterFormat(bytes)) return true;
    // Cross-check that the inspected raster is the displayed representation
    if (ctx.expectedWidth && ctx.expectedHeight && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(new Blob([bytes], contentType ? { type: contentType } : undefined));
        // naturalWidth/Height are density-corrected (srcset 2x => half the bitmap size), so compare
        // in a density-independent way: a uniform scale with identical aspect ratio is the same image
        const sx = bmp.width / ctx.expectedWidth;
        const sy = bmp.height / ctx.expectedHeight;
        const matches = sx > 0 && sy > 0 && Math.abs(sx - sy) <= Math.max(sx, sy) * 0.01 + 1 / Math.min(ctx.expectedWidth, ctx.expectedHeight);
        bmp.close?.();
        if (!matches) return true;
      } catch {
        // Not decodable as the displayed raster: unverified
        return true;
      }
    }
    return false;
    })();
    try {
      const outcome = await Promise.race([work, timeout]);
      if (outcome === 'timeout') ctx.onUnverified?.();
      return outcome === 'timeout' ? fallbackMaybeAnimated : outcome;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  } catch {
    ctx.onUnverified?.();
    return fallbackMaybeAnimated;
  }
}
