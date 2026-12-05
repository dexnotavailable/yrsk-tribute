/*
  Small decorative marks for a summer night and music. Original drawings for
  this site (polish round, 5 Dec 2026); nothing here copies Yorushika's
  artwork or anyone else's.

  Rules for using them: they are seasoning, never content. One mark per view
  area at most, small, in a quiet colour (usually the muted text colour, or the
  bone white at reduced opacity). They draw with currentColor, are hidden from
  screen readers, and never take a tap.

      <StarMark />                 10 px four-point star
      <CrescentMark />             12 px thin moon
      <WaveMark />                 25 x 11 waveform tick
      <RuleMark width={96} />      hairline with a star at its centre
      <StubMark width={280} />     ticket-stub perforation with end notches
*/
import { useId, type CSSProperties } from 'react';

type MarkProps = {
  className?: string;
  style?: CSSProperties;
};

const hidden = { 'aria-hidden': true, focusable: false } as const;

/**
 * A tiny four-point star, slimmer than the `sparkle` icon.
 * Sits well: between footer items (instead of a middle dot), beside "HÀ NỘI · 2027",
 * on a chosen answer card's corner.
 */
export function StarMark({ size = 10, className, style }: MarkProps & { size?: number }) {
  return (
    <svg {...hidden} className={['mark mark--star', className].filter(Boolean).join(' ')} style={style} width={size} height={size} viewBox="0 0 10 10">
      <path fill="currentColor" d="M5 0Q5.4 4.6 10 5 5.4 5.4 5 10 4.6 5.4 0 5 4.6 4.6 5 0z" />
    </svg>
  );
}

/**
 * A thin crescent moon, opening to the upper right.
 * Sits well: beside the thanks line on the finish screen; above the night
 * date on a future ticket.
 */
export function CrescentMark({ size = 12, className, style }: MarkProps & { size?: number }) {
  const id = `mk-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg {...hidden} className={['mark mark--crescent', className].filter(Boolean).join(' ')} style={style} width={size} height={size} viewBox="0 0 12 12">
      <mask id={id}>
        <rect width="12" height="12" fill="#fff" />
        <circle cx="7.6" cy="4.5" r="4.6" fill="#000" />
      </mask>
      <circle cx="6" cy="6" r="5.25" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}

/**
 * A short waveform: nine 1 px bars, like a moment of a song.
 * Sits well: beside the discount line ("giảm 10%"), as the heading tick on a
 * music question card, before the Discord handle in the footer.
 */
const WAVE = [3, 6, 4, 9, 11, 7, 9, 5, 2];
export function WaveMark({ className, style }: MarkProps) {
  return (
    <svg {...hidden} className={['mark mark--wave', className].filter(Boolean).join(' ')} style={style} width={25} height={11} viewBox="0 0 25 11">
      {WAVE.map((h, i) => (
        <rect key={i} x={i * 3} y={(11 - h) / 2} width="1" height={h} fill="currentColor" />
      ))}
    </svg>
  );
}

/**
 * A fine hairline with a small star at its centre, the lines a little quieter
 * than the star. Sits well: the rule under the logo on the teaser (replacing
 * the plain line), closing a long page, between the gate's two halves.
 */
export function RuleMark({ width = 96, className, style }: MarkProps & { width?: number }) {
  const mid = width / 2;
  const gap = 9; // air either side of the star
  return (
    <svg {...hidden} className={['mark mark--rule', className].filter(Boolean).join(' ')} style={style} width={width} height={10} viewBox={`0 0 ${width} 10`}>
      <path d={`M0 5.5H${mid - gap}M${mid + gap} 5.5H${width}`} stroke="currentColor" strokeWidth="1" strokeOpacity="0.45" />
      <path fill="currentColor" transform={`translate(${mid - 4} 1.5)`} d="M4 0Q4.32 3.68 8 4 4.32 4.32 4 8 3.68 4.32 0 4 3.68 3.68 4 0z" />
    </svg>
  );
}

/**
 * A ticket-stub perforation: a dashed hairline between two half-round notches.
 * Sits well: across a card that holds a code or link (the finish screen's
 * invite link box, the discount box), splitting "what you get" from "the
 * thing to copy". Set its width to the card's inner width.
 */
export function StubMark({ width = 280, className, style }: MarkProps & { width?: number }) {
  return (
    <svg {...hidden} className={['mark mark--stub', className].filter(Boolean).join(' ')} style={style} width={width} height={12} viewBox={`0 0 ${width} 12`}>
      <path d={`M0 .5A5.5 5.5 0 0 1 0 11.5M${width} .5A5.5 5.5 0 0 0 ${width} 11.5`} fill="none" stroke="currentColor" strokeWidth="1" />
      <path d={`M10 6.5H${width - 10}`} stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" strokeOpacity="0.6" />
    </svg>
  );
}
