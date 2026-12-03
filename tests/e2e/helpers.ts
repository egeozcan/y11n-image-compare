import type { Locator, Page } from '@playwright/test';

export interface ImageSpec {
  w: number;
  h: number;
  /** Canvas 2D drawing code; `ctx`, `w` and `h` are in scope */
  draw: string;
}

/** Builds PNG data URLs in the page from canvas drawing code. */
export async function makeImages(page: Page, specs: ImageSpec[]): Promise<string[]> {
  return page.evaluate((list) => {
    return list.map(({ w, h, draw }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      new Function('ctx', 'w', 'h', draw)(ctx, w, h);
      return c.toDataURL('image/png');
    });
  }, specs);
}

export type Rgb = [number, number, number];

/**
 * Screenshots `target` and returns the RGB values at the given points (CSS pixels relative to the
 * target's top-left). Decoding happens in the page, so no PNG library is needed.
 */
export async function samplePixels(page: Page, target: Locator, points: Array<{ x: number; y: number }>): Promise<Rgb[]> {
  const png = await target.screenshot({ animations: 'disabled', scale: 'css' });
  return page.evaluate(
    async ({ b64, pts }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      return pts.map(({ x, y }) => {
        const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        return [d[0]!, d[1]!, d[2]!] as [number, number, number];
      });
    },
    { b64: png.toString('base64'), pts: points },
  );
}

export function near(a: Rgb, b: Rgb, tol = 24): boolean {
  return a.every((v, i) => Math.abs(v - b[i]!) <= tol);
}
