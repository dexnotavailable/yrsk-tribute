/*
  The band's logo arriving glyph by glyph: コ, ド, マ, レ each rise in with a little
  bounce, then KODOMARE settles beneath them, then a soft light crosses the mark once.

  How: the same picture is stacked five times, each copy clipped to one glyph's box
  (clip-path in percentages) and animated on its own. The clip boxes meet in the fully
  transparent gaps between glyphs, so at rest the copies tile the picture exactly: no
  overlap, no seams, identical to the plain image at any size. Two details keep it
  pixel-identical (checked by diffing screenshots against the plain <img>):
  - every copy is sized by the same class as the plain picture, never by 100% + object-fit,
    so they are all resampled the same way;
  - outer clip edges sit well outside the picture (polygon, -10% / 110%), so the
    anti-aliased edge rows are never trimmed.
  The light that crosses the mark is removed once it has passed.

  The boxes were measured from the alpha channel of kodomare-logo-website.webp (1200 x 479),
  not guessed. Ink columns: コ 0-271, ド 317-580, マ 604-915, レ 954-1199 (rows 0-358);
  the wordmark KODOMARE sits in rows 401-478. Cuts are made in the middle of each gap.
  If the picture is ever replaced, measure again.

  For the small places (headers), keep using LogoMark: this one is for the hero only.

  Timing: glyphs at rest ~1.1 s after it starts, the light gone ~2.4 s after. Short enough
  to sit beside the ~3 s hand-drawn title (round 2): start it with `delay`, or keep it
  waiting with `hold` and release it when the title is done.
*/
import { useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { dur, ease, spring, stagger } from '../motion/springs';
import './LogoReveal.css';

const SRC = '/brand/kodomare-logo-website.webp';
const W = 1200;
const H = 479;
/** Horizontal cut between glyphs and the wordmark (ink ends 358, wordmark starts 401). */
const CUT_Y = 380;
/** Cuts between glyphs, each in the middle of a transparent gap. */
const CUTS_X = [0, 294, 592, 934.5, W];
/** Lowest ink row of each glyph, so each one lands on its own baseline. */
const FOOT_Y = [358, 358, 329, 349];

const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(4)}%`;
/** Outer edges of the clip, well outside the picture. */
const OUT_LO = '-10%';
const OUT_HI = '110%';
const box = (x0: string, y0: string, x1: string, y1: string) => `polygon(${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1})`;

const GLYPHS = FOOT_Y.map((foot, i) => {
  const left = CUTS_X[i] ?? 0;
  const right = CUTS_X[i + 1] ?? W;
  const x0 = i === 0 ? OUT_LO : pct(left, W);
  const x1 = i === FOOT_Y.length - 1 ? OUT_HI : pct(right, W);
  return {
    clip: box(x0, OUT_LO, x1, pct(CUT_Y, H)),
    origin: `${pct((left + right) / 2, W)} ${pct(foot, H)}`,
  };
});
const WORDMARK_CLIP = box(OUT_LO, pct(CUT_Y, H), OUT_HI, OUT_HI);

/** How long the light takes to cross the mark. Slow on purpose: it should be noticed late, if at all. */
const SHEEN_S = 1.4;

/** When each part starts, in seconds after `delay`. Exported so a page can pace around it. */
export const LOGO_REVEAL = {
  glyph: (i: number) => i * stagger.letters,
  wordmark: 3 * stagger.letters + 0.3,
  sheen: 3 * stagger.letters + 0.75,
  /** Roughly when the mark is at rest (the sheen runs on a little after). */
  settled: 3 * stagger.letters + 0.95,
} as const;

type Props = {
  /** Sizes the logo exactly like the plain <img> would (height, max-width...). */
  className?: string;
  /** False: show it at rest straight away (a returning visitor). */
  play?: boolean;
  /** Seconds before the first glyph. */
  delay?: number;
  /**
   * True: keep the mark hidden, waiting. Flip it to false to start the entrance then
   * (for example from another element's onDone). `delay` still applies after the flip.
   * The space stays reserved while waiting, so nothing below it moves.
   */
  hold?: boolean;
  /** True: go to rest now, within ~300 ms, whatever stage it is at (a tap during the intro). */
  rush?: boolean;
  label?: string;
  /**
   * True: when its page changes, this logo whips off (or back in from) the left edge with a speed
   * stretch instead of travelling with the rest of the page (motion/depth.ts, data-depth-swing).
   */
  swing?: boolean;
};

/** Seconds to come to rest when rushed. */
const RUSH_S = 0.26;
/** Even when rushed the glyphs keep a short cascade, so they never land as one block. */
const RUSH_CASCADE_S = 0.04;

/*
  The glyphs rise about a third of the picture's height (34%) from 85% size and land with
  spring.hero's bounce: at the 120-150 px signature size that is a ~16 px rise with a
  visible 2-3 px overshoot, so the bounce actually reads.
*/
const GLYPH_HIDDEN = { opacity: 0, y: '34%', scale: 0.85 };
const GLYPH_REST = { opacity: 1, y: '0%', scale: 1 };
const WORDMARK_HIDDEN = { opacity: 0, y: '4%' };
const WORDMARK_REST = { opacity: 1, y: '0%' };
/*
  Rushed: the same rest, written with values motion sees as different ('0px' vs '0%',
  0.9999 vs 1), otherwise switching from 'shown' would not retarget a delayed or running
  animation. Scale goes to rest by its own short tween (1 -> 1 is "no change" too, so it is
  set through the transition's `scale` override with a keyframe pair).
*/
const GLYPH_RUSHED = { opacity: 0.9999, y: '0px', scale: [null, 1] };
const WORDMARK_RUSHED = { opacity: 0.9999, y: '0px' };

export function LogoReveal({ className, play = true, delay = 0, hold = false, rush = false, label = 'Kodomare', swing = false }: Props) {
  const reduced = useReducedMotion() ?? false;
  const [sheenDone, setSheenDone] = useState(false);
  const state = hold && !rush ? 'hidden' : rush ? 'rest' : 'shown';
  const swingAttr = swing ? 'left' : undefined;

  // Less motion, or nothing to play: one plain picture, faded in or simply there.
  if (reduced || !play) {
    return (
      <m.span
        className="logo-reveal"
        data-depth-swing={swingAttr}
        initial={play ? { opacity: 0 } : false}
        animate={{ opacity: play && state === 'hidden' ? 0 : 1 }}
        transition={{ duration: dur.fade, delay: rush ? 0 : delay }}
      >
        <img src={SRC} alt={label} width={W} height={H} decoding="async" draggable={false} className={className} />
      </m.span>
    );
  }

  const wordmarkVariants = {
    hidden: WORDMARK_HIDDEN,
    shown: { ...WORDMARK_REST, transition: { duration: dur.enter, ease: ease.settle, delay: delay + LOGO_REVEAL.wordmark } },
    rest: { ...WORDMARK_RUSHED, transition: { duration: RUSH_S, ease: ease.out, delay: 4 * RUSH_CASCADE_S } },
  };

  return (
    <span className="logo-reveal" role="img" aria-label={label} data-depth-swing={swingAttr}>
      {/* The wordmark copy is the one in the flow: it gives the whole mark its size. */}
      <m.img
        src={SRC}
        alt=""
        width={W}
        height={H}
        decoding="async"
        draggable={false}
        className={['logo-reveal__piece logo-reveal__sizer', className].filter(Boolean).join(' ')}
        style={{ clipPath: WORDMARK_CLIP }}
        variants={wordmarkVariants}
        initial="hidden"
        animate={state}
      />

      {GLYPHS.map((glyph, i) => {
        const at = delay + LOGO_REVEAL.glyph(i);
        const variants = {
          hidden: GLYPH_HIDDEN,
          shown: {
            ...GLYPH_REST,
            transition: {
              y: { ...spring.hero, delay: at },
              scale: { ...spring.hero, delay: at },
              opacity: { duration: dur.enter * 0.6, ease: ease.settle, delay: at },
            },
          },
          rest: { ...GLYPH_RUSHED, transition: { duration: RUSH_S, ease: ease.out, delay: i * RUSH_CASCADE_S } },
        };
        return (
          <m.img
            key={i}
            src={SRC}
            alt=""
            width={W}
            height={H}
            decoding="async"
            draggable={false}
            className={['logo-reveal__piece logo-reveal__glyph', className].filter(Boolean).join(' ')}
            style={{ clipPath: glyph.clip, transformOrigin: glyph.origin }}
            variants={variants}
            initial="hidden"
            animate={state}
          />
        );
      })}

      {/* One soft light crossing the mark, clipped to its shape. Transform and opacity only. Skipped when rushed. */}
      {sheenDone || rush ? null : (
        <span
          className="logo-reveal__sheen"
          aria-hidden="true"
          style={{ maskImage: `url(${SRC})`, WebkitMaskImage: `url(${SRC})` }}
        >
          <m.span
            className="logo-reveal__band"
            initial={{ x: '-100%', opacity: 0 }}
            animate={hold ? { x: '-100%', opacity: 0 } : { x: '360%', opacity: [0, 1, 1, 0] }}
            transition={{
              x: { duration: SHEEN_S, ease: ease.inOut, delay: delay + LOGO_REVEAL.sheen },
              opacity: { duration: SHEEN_S, times: [0, 0.2, 0.75, 1], delay: delay + LOGO_REVEAL.sheen },
            }}
            onAnimationComplete={() => {
              if (!hold) setSheenDone(true);
            }}
          />
        </span>
      )}
    </span>
  );
}
