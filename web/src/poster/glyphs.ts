/*
  Where each title letter's top edge is, so a music bar can grow out of it.

  The letters are drawn once to an off-screen canvas in the poster's face
  (Inter 700, capitals), after the fonts have loaded. For each letter we look
  at the top of the ink column by column and pick a window as wide as a main
  vertical stem where:
    - the ink is at the letter's top (cap height, or the top of a round letter),
    - the top is flat across the window,
    - under every column of the window the ink runs unbroken at least `TUCK`
      deep, so the bar's base hides inside the stroke with no gap,
    - and, of the windows left, the one with the deepest ink below it: that is
      the stem (the middle of a T, the left of an E, R, K, N, L).
  Everything comes back in em, measured from the letter's pen position and
  its baseline, so it scales with the poster.
*/

export type GlyphTop = {
  /** Left edge of the bar, em from the pen position. */
  x: number;
  /** Bar width, em. */
  w: number;
  /** The bar's base, em above the baseline (inside the stroke). */
  base: number;
  /** The ink top across the window, em above the baseline. */
  top: number;
};

export type GlyphTable = {
  /** The font's ascent, em: the top of an inline box sits this far above the baseline. */
  ascent: number;
  glyphs: Record<string, GlyphTop>;
};

/** How deep the bar's base hides inside the stroke. */
export const TUCK = 0.08;
/** Bar widths to try, em. Inter 700's capital stems are about 0.15 em. */
const WIDTHS = [0.17, 0.16, 0.15, 0.14, 0.13, 0.12, 0.11];
const SIZE = 400;
const FONT = `700 ${SIZE}px 'Inter Variable'`;
/** How far below the highest ink a window may start and still count as "the top". */
const TOP_SLACK = 0.03;
/** How uneven a window's top may be and still count as flat. */
const FLAT = 0.015;

let pending: Promise<GlyphTable | null> | null = null;

type Window = { x: number; w: number; low: number; spread: number; depth: number };

function measureOne(ctx: CanvasRenderingContext2D, char: string): GlyphTop | null {
  const pad = Math.round(SIZE * 0.2);
  ctx.font = FONT;
  const width = Math.ceil(ctx.measureText(char).width) + pad * 2;
  const height = Math.round(SIZE * 1.6);
  const baseline = Math.round(SIZE * 1.2);
  ctx.canvas.width = width;
  ctx.canvas.height = height;
  // Resizing the canvas resets its state.
  ctx.font = FONT;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(char, pad, baseline);
  const data = ctx.getImageData(0, 0, width, height).data;

  const ink = (x: number, y: number) => (data[(y * width + x) * 4 + 3] ?? 0) > 140;
  const top = new Array<number>(width).fill(-1);
  const run = new Array<number>(width).fill(0);
  let highest = height;
  for (let x = 0; x < width; x += 1) {
    let y = 0;
    while (y < height && !ink(x, y)) y += 1;
    if (y === height) continue;
    top[x] = y;
    highest = Math.min(highest, y);
    let end = y;
    while (end < height && ink(x, end)) end += 1;
    run[x] = end - y;
  }

  const tuck = TUCK * SIZE;
  const windows: Window[] = [];
  for (const wEm of WIDTHS) {
    const w = Math.round(wEm * SIZE);
    for (let x0 = 0; x0 + w <= width; x0 += 1) {
      let low = -1;
      let high = height;
      let depth = height;
      let ok = true;
      for (let x = x0; x < x0 + w; x += 1) {
        const t = top[x] as number;
        if (t < 0) {
          ok = false;
          break;
        }
        low = Math.max(low, t);
        high = Math.min(high, t);
        depth = Math.min(depth, run[x] as number);
      }
      if (!ok || low > highest + TOP_SLACK * SIZE) continue;
      // Every column must stay solid down to the bar's base.
      if (depth < low - high + tuck + 2) continue;
      windows.push({ x: x0, w, low, spread: low - high, depth });
    }
  }
  if (!windows.length) return null;

  const flat = windows.filter((win) => win.spread <= FLAT * SIZE);
  const pool = flat.length ? flat : windows;
  // A stem runs most of the letter's height; the deepest windows sit on it.
  const deepest = Math.max(...pool.map((win) => win.depth));
  const onStem = pool.filter((win) => win.depth >= deepest - 0.02 * SIZE);
  const widest = Math.max(...onStem.map((win) => win.w));
  const candidates = onStem.filter((win) => win.w === widest);
  // Of equal windows, the middle one, so the bar sits centred on the stem.
  const best = candidates[Math.floor(candidates.length / 2)] as Window;
  return {
    x: (best.x - pad) / SIZE,
    w: best.w / SIZE,
    top: (baseline - best.low) / SIZE,
    base: (baseline - best.low - tuck) / SIZE,
  };
}

/** Measures the letters (capitals) once (cached). Resolves null when there is no canvas or no font. */
export function measureGlyphs(chars: string): Promise<GlyphTable | null> {
  if (pending) return pending;
  const capitals = chars.toUpperCase();
  pending = (async () => {
    try {
      if (document.fonts) {
        await document.fonts.load(FONT, capitals);
        await document.fonts.ready;
      }
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.font = FONT;
      const ascent = ctx.measureText('H').fontBoundingBoxAscent / SIZE;
      const glyphs: Record<string, GlyphTop> = {};
      for (const char of new Set(capitals)) {
        const found = measureOne(ctx, char);
        if (found) glyphs[char] = found;
      }
      return { ascent, glyphs };
    } catch {
      return null;
    }
  })();
  return pending;
}
