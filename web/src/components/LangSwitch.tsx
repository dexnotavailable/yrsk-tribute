/*
  The language switch (web/README.md, "The direction (2 Dec 2026)").

  One box, 80 x 34. The knob IS the chosen language's flag; the code sits in
  the other half: Vietnamese reads "VN" then the flag, English the flag then "EN".
  On a press the code fades out, the flag slides across with a small squish and
  turns into the other flag on the way, and the new code fades in where the
  flag left. No flipping. With less motion everything changes at once.

  On the dark matte pages (teaser, survey; polish round 2, 5 Dec 2026) the boxed switch with
  its saturated flag was the loudest thing on the page, louder than the main button. There it
  is just text: "VN / EN", the chosen code in bone, the other at 45%. Same role, label and
  keyboard behaviour; a 44 px tall tap area.

  All of the movement is plain CSS (LangSwitch.css), so it costs nothing at rest.
  The art panel's variants (rounded corners, framed or solid) arrive as data
  attributes on <html>, set by src/preview/previewState.ts.
*/
import { useId, useState, type MouseEvent } from 'react';
import { useT } from '../i18n';
import { setLang, usePrefs, type Lang } from '../state/prefs';
import { FlagUK } from './icons/FlagUK';
import { FlagVN } from './icons/FlagVN';
import './LangSwitch.css';

export type LangSwitchProps = {
  /** 'light': on white or Paper (navy frame). 'dark': on black or over a picture (solid white). */
  ground?: 'light' | 'dark';
  /** Show "Ngôn ngữ / Language" above the box. The opening only. */
  showLabel?: boolean;
  className?: string;
};

/** The codes are the same in both languages. */
const CODE: Record<Lang, string> = { vi: 'VN', en: 'EN' };

export function LangSwitch({ ground = 'light', showLabel = false, className }: LangSwitchProps) {
  const t = useT();
  const { lang } = usePrefs();
  const vi = lang === 'vi';
  const labelId = useId();
  const nowId = useId();

  // Which way the flag last travelled: picks the squish's anchor (its trailing
  // edge). Null until the first change, so nothing squishes on arrival.
  const [last, setLast] = useState(lang);
  const [dir, setDir] = useState<'right' | 'left' | null>(null);
  if (last !== lang) {
    setLast(lang);
    setDir(vi ? 'right' : 'left');
  }

  const onClick = (event: MouseEvent) => {
    event.stopPropagation(); // on the opening, a press here is not "continue"
    setLang(vi ? 'en' : 'vi');
  };

  const label = t('lang.switch');

  if (ground === 'dark' && !showLabel) {
    return (
      <span className={['ls-wrap', className].filter(Boolean).join(' ')}>
        <button
          type="button"
          role="switch"
          aria-checked={vi}
          aria-label={label}
          aria-describedby={nowId}
          className="ls-quiet"
          data-lang={lang}
          onClick={onClick}
        >
          <span id={nowId} className="sr-only" lang={lang}>
            {t(vi ? 'opening.lang.vi' : 'opening.lang.en')}
          </span>
          <span className="ls-quiet__code" data-on={vi} aria-hidden="true">
            {CODE.vi}
          </span>
          <span className="ls-quiet__sep" aria-hidden="true">
            /
          </span>
          <span className="ls-quiet__code" data-on={!vi} aria-hidden="true">
            {CODE.en}
          </span>
        </button>
      </span>
    );
  }

  return (
    <span className={['ls-wrap', className].filter(Boolean).join(' ')}>
      {showLabel ? (
        <span id={labelId} className="ls-label">
          {label}
        </span>
      ) : null}
      <button
        type="button"
        role="switch"
        aria-checked={vi}
        aria-labelledby={showLabel ? labelId : undefined}
        aria-label={showLabel ? undefined : label}
        aria-describedby={nowId}
        className="ls u-pop"
        data-ground={ground}
        data-lang={lang}
        onClick={onClick}
      >
        <span id={nowId} className="sr-only" lang={lang}>
          {t(vi ? 'opening.lang.vi' : 'opening.lang.en')}
        </span>
        <span className="ls__code ls__code--vi" data-on={vi} aria-hidden="true">
          {CODE.vi}
        </span>
        <span className="ls__code ls__code--en" data-on={!vi} aria-hidden="true">
          {CODE.en}
        </span>
        <span className="ls__knob" aria-hidden="true">
          <span className="ls__squish" data-dir={dir ?? undefined}>
            <span className="ls__flag" data-on={vi}>
              <FlagVN />
            </span>
            <span className="ls__flag" data-on={!vi}>
              <FlagUK />
            </span>
          </span>
        </span>
      </button>
    </span>
  );
}
