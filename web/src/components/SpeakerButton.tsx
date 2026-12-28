/*
  The sound button (web/README.md, "The direction (2 Dec 2026)").

  The speaker itself is the button: no box, no frame. A 30 px glyph in a 44 px
  tap area, in the colour of the text around it (navy on light, white on black).
  - On: the two sound waves pulse gently with the music. Each note landing
    (onHit, audio/music.ts) nudges them outward 1 to 3 px by its strength, and
    they fall back in about 0.4 s. The engine sends no notes while the sound
    is off, the tab is hidden or less motion is asked, so nothing pulses then.
  - Off: the waves fold away, a small x takes their place, the icon dims.
  - Press: the same small squish as the language switch.
*/
import { useEffect, useState, type MouseEvent } from 'react';
import { animate, m, useMotionValue, useReducedMotion, useTransform, type AnimationPlaybackControls } from 'motion/react';
import { useT } from '../i18n';
import { loadMusic, onHit, setMusicOn, useMusicStatus } from '../audio/music';
import { setMusic, usePrefs } from '../state/prefs';
import './SpeakerButton.css';

export type SpeakerButtonProps = {
  /**
   * The opening: only record the choice (and fetch the track). The sound starts
   * with the "continue" click. Elsewhere a press starts or stops it at once.
   */
  deferStart?: boolean;
  className?: string;
};

/** Notes weaker than this barely move the waves; the engine already drops those under 0.4. */
const WEAK = 0.4;
const NUDGE_MIN = 1;
const NUDGE_MAX = 3;
const FALL_S = 0.42;

export function SpeakerButton({ deferStart = false, className }: SpeakerButtonProps) {
  const t = useT();
  const { music: enabled } = usePrefs();
  const status = useMusicStatus();
  const music = enabled && (deferStart || status === 'playing' || status === 'loading');
  const lessMotion = useReducedMotion() ?? false;
  const [presses, setPresses] = useState(0);

  // How far the outer wave is pushed out right now, px. The inner one moves a little less.
  const nudge = useMotionValue(0);
  const nudgeInner = useTransform(nudge, (value) => value * 0.6);

  useEffect(() => {
    if (!music || lessMotion) return;
    let controls: AnimationPlaybackControls | null = null;
    const stop = onHit((hit) => {
      const strength = Math.min(1, Math.max(0, (hit.strength - WEAK) / (1 - WEAK)));
      const reach = NUDGE_MIN + (NUDGE_MAX - NUDGE_MIN) * strength;
      controls?.stop();
      controls = animate(nudge, [nudge.get(), reach, 0], {
        duration: FALL_S,
        times: [0, 0.14, 1],
        ease: ['easeOut', [0.22, 1, 0.36, 1]],
      });
    });
    return () => {
      stop();
      controls?.stop();
      nudge.set(0);
    };
  }, [music, lessMotion, nudge]);

  const onClick = (event: MouseEvent) => {
    event.stopPropagation(); // on the opening, a press here is not "continue"
    setPresses((count) => count + 1);
    const next = !music;
    if (deferStart) {
      setMusic(next);
      if (next) void loadMusic();
    } else {
      setMusicOn(next);
    }
  };

  return (
    <button
      type="button"
      className={['speaker', 'u-pop', className].filter(Boolean).join(' ')}
      aria-pressed={music}
      aria-label={t('opening.music')}
      data-on={music}
      onClick={onClick}
    >
      <svg
        className="speaker__glyph"
        data-squish={presses === 0 ? undefined : presses % 2 ? 'a' : 'b'}
        width="30"
        height="30"
        viewBox="0 0 30 30"
        aria-hidden="true"
        focusable="false"
      >
        <path className="speaker__body" d="M5.5 11.6H9.9L16.1 6.6V23.4L9.9 18.4H5.5Z" />
        <g className="speaker__waves">
          <m.g style={{ x: nudgeInner }}>
            <path d="M19.3 11.9A4.2 4.2 0 0 1 19.3 18.1" />
          </m.g>
          <m.g style={{ x: nudge }}>
            <path d="M21.9 8.6A8.4 8.4 0 0 1 21.9 21.4" />
          </m.g>
        </g>
        <path className="speaker__x" d="M19 12L25 18M25 12L19 18" />
      </svg>
    </button>
  );
}
