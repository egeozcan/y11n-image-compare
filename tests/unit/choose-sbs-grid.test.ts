import { describe, expect, it } from 'vitest';
import { chooseSbsGrid, type PaneMinimum } from '../../src/core/math';

const H = 37; // fill pane header height (fine pointer)
const W_MIN: PaneMinimum = { preferred: 140, hard: 120 };
const H_MIN: PaneMinimum = { preferred: H + 48, hard: H + 12 };
const OPTS = { headerHeight: H, aspect: 4 / 3 };
const GAP = 2;

const paneSize = (w: number, h: number, cols: number, rows: number) => ({
  pw: (w - GAP * (cols - 1)) / cols,
  ph: (h - GAP * (rows - 1)) / rows,
});

/** Every arrangement without an empty row or a spare column */
function arrangements(count: number): Array<{ cols: number; rows: number }> {
  const out: Array<{ cols: number; rows: number }> = [];
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    if (cols > 1 && Math.ceil(count / (cols - 1)) === rows) continue;
    out.push({ cols, rows });
  }
  return out;
}

const meets = (w: number, h: number, a: { cols: number; rows: number }, mw: number, mh: number) => {
  const { pw, ph } = paneSize(w, h, a.cols, a.rows);
  return pw >= mw - 1e-6 && ph >= mh - 1e-6;
};

describe('chooseSbsGrid', () => {
  const widths = [120, 200, 260, 320, 390, 480, 600, 720, 800, 1024, 1440, 2560];
  const heights = [40, 60, 100, 140, 200, 260, 320, 480, 640, 900, 1440];

  for (let count = 2; count <= 6; count++) {
    it(`picks a valid arrangement in the right regime for ${count} images over a size grid`, () => {
      for (const w of widths) {
        for (const h of heights) {
          const c = chooseSbsGrid(count, w, h, W_MIN, H_MIN, OPTS);
          // Holds every image, with no empty row
          expect(c.cols * c.rows).toBeGreaterThanOrEqual(count);
          expect((c.rows - 1) * c.cols).toBeLessThan(count);
          const all = arrangements(count);
          const anyPreferred = all.some((a) => meets(w, h, a, W_MIN.preferred, H_MIN.preferred));
          const anyHard = all.some((a) => meets(w, h, a, W_MIN.hard, H_MIN.hard));
          if (anyPreferred) {
            expect(c.regime).toBe('preferred');
            expect(meets(w, h, c, W_MIN.preferred, H_MIN.preferred)).toBe(true);
          } else if (anyHard) {
            expect(c.regime).toBe('hard');
            expect(meets(w, h, c, W_MIN.hard, H_MIN.hard)).toBe(true);
          } else {
            expect(c.regime).toBe('none');
          }
          expect(c.fits).toBe(c.regime !== 'none');
          // Best score among the arrangements of its regime
          if (c.fits) {
            const [mw, mh] = c.regime === 'preferred' ? [W_MIN.preferred, H_MIN.preferred] : [W_MIN.hard, H_MIN.hard];
            for (const a of all.filter((x) => meets(w, h, x, mw, mh))) {
              expect(c.score).toBeGreaterThanOrEqual(chooseSbsGrid(count, w, h, W_MIN, H_MIN, { ...OPTS, current: a, hysteresis: 0 }).score - 1e-9);
            }
          }
        }
      }
    });
  }

  it('is deterministic', () => {
    for (let count = 2; count <= 6; count++) {
      for (const [w, h] of [[800, 320], [320, 320], [1440, 900], [390, 844]] as const) {
        const a = chooseSbsGrid(count, w, h, W_MIN, H_MIN, OPTS);
        const b = chooseSbsGrid(count, w, h, W_MIN, H_MIN, OPTS);
        expect(a).toEqual(b);
      }
    }
  });

  it('puts a short wide stage in one row and a tall narrow one in one column', () => {
    expect(chooseSbsGrid(3, 1400, 300, W_MIN, H_MIN, OPTS)).toMatchObject({ cols: 3, rows: 1, regime: 'preferred' });
    expect(chooseSbsGrid(3, 300, 1400, W_MIN, H_MIN, OPTS)).toMatchObject({ cols: 1, rows: 3, regime: 'preferred' });
  });

  it('falls back to the hard minimums, then reports that nothing fits', () => {
    // 6 panes, 320 wide: 2 columns of 159px, 3 rows need 3 × 49 + 4 = 151px at the hard minimum
    const hard = chooseSbsGrid(6, 320, 160, W_MIN, H_MIN, OPTS);
    expect(hard).toMatchObject({ cols: 2, rows: 3, regime: 'hard', fits: true });
    const none = chooseSbsGrid(6, 320, 60, W_MIN, H_MIN, OPTS);
    expect(none.fits).toBe(false);
    expect(none.regime).toBe('none');
    // Smallest total overflow at the hard minimums: 3 × 2 overflows 44px wide + 40px tall = 84,
    // 2 × 3 overflows 91px tall, 1 × 6 overflows 244px tall
    expect(none).toMatchObject({ cols: 3, rows: 2 });
  });

  it('breaks score ties by fewer rows, then fewer columns', () => {
    // Labels off and an empty stage: every arrangement scores 0 in the "none" regime with equal
    // overflow only if both dimensions fit; use a size where all fit and score ties at 0
    const tie = chooseSbsGrid(2, 0, 0, { preferred: 0, hard: 0 }, { preferred: 0, hard: 0 });
    expect(tie).toMatchObject({ cols: 2, rows: 1 });
    // Square stage, square images: 2 × 1 and 1 × 2 give the same pane image area → fewer rows
    const sq = chooseSbsGrid(2, 402, 402, { preferred: 0, hard: 0 }, { preferred: 0, hard: 0 }, { aspect: 1 });
    expect(sq).toMatchObject({ cols: 2, rows: 1 });
  });

  it('keeps the current arrangement unless the best is better by more than 8% in the same regime', () => {
    const zero = { preferred: 0, hard: 0 };
    const opts = { aspect: 1, current: { cols: 1, rows: 2 } };
    // 402 × 395: 2 × 1 panes 200 × 395 (image 200²) vs 1 × 2 panes 402 × 196.5 (196.5²): 3.6% better → kept
    expect(chooseSbsGrid(2, 402, 395, zero, zero, opts)).toMatchObject({ cols: 1, rows: 2 });
    // 402 × 380: 200² vs 189²: 12% better → switches
    expect(chooseSbsGrid(2, 402, 380, zero, zero, opts)).toMatchObject({ cols: 2, rows: 1 });
    // Without a current arrangement the better one is taken
    expect(chooseSbsGrid(2, 402, 395, zero, zero, { aspect: 1 })).toMatchObject({ cols: 2, rows: 1 });
    // A 1px change around a boundary never flips back and forth
    let current: { cols: number; rows: number } | null = null;
    const seen: string[] = [];
    for (const w of [700, 701, 700, 701, 700]) {
      const c = chooseSbsGrid(4, w, 420, W_MIN, H_MIN, { ...OPTS, current });
      current = { cols: c.cols, rows: c.rows };
      seen.push(`${c.cols}x${c.rows}`);
    }
    expect(new Set(seen).size).toBe(1);
  });

  it('never keeps a current arrangement that no longer meets the hard minimums', () => {
    const c = chooseSbsGrid(6, 320, 320, W_MIN, H_MIN, { ...OPTS, current: { cols: 6, rows: 1 } });
    expect(c.cols).not.toBe(6);
    expect(c.fits).toBe(true);
  });

  it('leaves the preferred regime only when nothing meets it', () => {
    // The current arrangement only meets the hard minimums while another meets the preferred ones
    const c = chooseSbsGrid(4, 600, 200, W_MIN, H_MIN, { ...OPTS, current: { cols: 1, rows: 4 } });
    expect(c.regime).toBe('preferred');
  });

  it('handles degenerate inputs', () => {
    expect(chooseSbsGrid(Number.NaN, Number.NaN, -5, W_MIN, H_MIN)).toMatchObject({ cols: 1, rows: 1, fits: false });
    expect(chooseSbsGrid(1, 500, 500, W_MIN, H_MIN)).toMatchObject({ cols: 1, rows: 1, fits: true });
  });
});
