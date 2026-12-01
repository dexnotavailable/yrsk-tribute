/*
  One copy of a pair of giant title rows. The poster draws every pair twice in
  the same place: a back copy (behind the character) and a front copy (in
  front of it). Each copy hides the letters that belong to the other layer
  with `visibility: hidden`, so both copies keep identical metrics and the
  letters line up exactly.

  Every copy is hidden from screen readers; the poster has one real <h1>.

  Letters of the upright pair carry their music bar. A hidden letter hides its
  bar too, so a bar is covered by the character, or not, exactly like its letter.
*/
import { useEffect, useRef } from 'react';
import { BAR_RISE, registerBar } from './bars';
import { TUCK, type GlyphTable } from './glyphs';

/** Row height, em: the rows nearly touch. Must match --row in Poster.css. */
export const ROW = 0.86;

export type TitleRow = {
  text: string;
  /** Where the row starts along the diagonal, em. */
  x: number;
  /** Letters (index within the row) that pass in front of the character. */
  front: readonly number[];
};

type Props = {
  rows: readonly TitleRow[];
  layer: 'back' | 'front';
  glyphs: GlyphTable | null;
  /** Bar index of the first letter; omit for a copy without bars. */
  barFrom?: number;
};

function Bar({ index, char, glyphs }: { index: number; char: string; glyphs: GlyphTable }) {
  const ref = useRef<HTMLSpanElement>(null);
  const spot = glyphs.glyphs[char.toUpperCase()];
  const height = TUCK + BAR_RISE;

  useEffect(() => {
    const element = ref.current;
    if (!element || !spot) return;
    return registerBar(index, element, TUCK / height);
  }, [index, spot, height]);

  if (!spot) return null;
  // The inline box of the letter starts `ascent` above the baseline.
  const style = {
    left: `${spot.x}em`,
    width: `${spot.w}em`,
    height: `${height}em`,
    top: `${glyphs.ascent - spot.base - height}em`,
  };
  return <span ref={ref} className="title__bar" style={style} />;
}

export function TitleCopy({ rows, layer, glyphs, barFrom }: Props) {
  let index = barFrom ?? 0;
  return (
    <div className={`title title--${layer}`} aria-hidden="true">
      {rows.map((row, rowIndex) => {
        const letters = [...row.text].map((char, i) => {
          const barIndex = index;
          index += 1;
          const mine = row.front.includes(i) === (layer === 'front');
          return (
            <span key={i} className="title__glyph" data-hidden={mine ? undefined : 'true'}>
              {char}
              {glyphs && barFrom !== undefined ? <Bar index={barIndex} char={char} glyphs={glyphs} /> : null}
            </span>
          );
        });
        return (
          <div key={rowIndex} className="title__row" style={{ left: `${row.x}em`, top: `${rowIndex * ROW}em` }}>
            <span className="title__ink" data-arrive={layer}>
              {letters}
            </span>
          </div>
        );
      })}
    </div>
  );
}
