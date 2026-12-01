// SVG -> PNG with resvg, using only the fonts shipped in bot/assets/fonts (same output on any PC).
import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FONT_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
const FONT_FILES = readdirSync(FONT_DIR)
  .filter((f) => f.endsWith('.ttf'))
  .map((f) => FONT_DIR + f);

const BASE: ResvgRenderOptions = {
  font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Be Vietnam Pro' },
  shapeRendering: 2,
  textRendering: 2,
};

/** Render at `scale` times the SVG's own size; 1.5 keeps text crisp when Discord's viewer zooms. */
export function renderPng(svg: string, scale = 1.5): Buffer {
  const r = new Resvg(svg, { ...BASE, fitTo: { mode: 'zoom', value: scale } });
  return r.render().asPng();
}

export interface FontSpec { family: string; weight: number; size: number; letterSpacing?: number }

const cache = new Map<string, number>();

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Width of a line of text in SVG units, measured by laying it out with resvg itself. */
export function measure(text: string, f: FontSpec): number {
  const key = `${f.family}|${f.weight}|${f.size}|${f.letterSpacing ?? 0}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="400">` +
    `<text x="10" y="300" font-family="${f.family}" font-weight="${f.weight}" font-size="${f.size}" ` +
    `letter-spacing="${f.letterSpacing ?? 0}">${esc(text)}</text></svg>`;
  const box = new Resvg(svg, BASE).getBBox();
  const w = box ? box.width : 0;
  cache.set(key, w);
  return w;
}
