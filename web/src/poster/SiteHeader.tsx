/*
  The strip at the top of every page: the band's mark, the small language and
  music switches, and log in.

  Wide screens: the top cinema bar, Night, the mark in Paper.
  Phones, over the poster: a transparent row on the Sky, the mark in Ink; once
  the page has scrolled past the poster it gets a Paper ground and a hairline.
  Mark on the left gutter; the three tools on the right gutter, evenly spaced,
  sharing one centre line.
  On other pages (`variant="page"`) it is the Night bar (wide) or Paper (phone)
  from the start.

  It arrives with the poster; the timings are in choreography.ts.
*/
import { useEffect, useRef, useState } from 'react';
import { useAnimate, useMotionValueEvent, useScroll, type AnimationPlaybackControls } from 'motion/react';
import { Link } from 'wouter';
import { LogoMark } from '../components/LogoMark';
import { Switch } from '../components/Switch';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { setMusicOn } from '../audio/music';
import { setLang, usePrefs } from '../state/prefs';
import { useSession } from '../state/session';
import { choreography, fadeAt, glideAt, onSkip } from './choreography';
import { useWide } from './hooks';
import './SiteHeader.css';

export type SiteHeaderProps = {
  /**
   * 'full' | 'quick': arrives as part of the page assembling, once `play` is true.
   * 'none': simply there.
   */
  arrival: 'full' | 'quick' | 'none';
  play: boolean;
  /** 'poster': sitting over the Sky poster on the home page. 'page': on a plain Paper page. */
  variant?: 'poster' | 'page';
};

/** A small speaker, drawn to sit beside the music switch. */
function Speaker() {
  return (
    <svg className="site-header__speaker" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 7.5h3.2L10.5 4v12l-4.3-3.5H3z" />
      <path className="site-header__waves" d="M13.2 7.3c1 .8 1.5 1.7 1.5 2.7s-.5 1.9-1.5 2.7M15.4 5.2c1.6 1.3 2.4 3 2.4 4.8s-.8 3.5-2.4 4.8" />
    </svg>
  );
}

export function SiteHeader({ arrival, play, variant = 'poster' }: SiteHeaderProps) {
  const t = useT();
  const prefs = usePrefs();
  const session = useSession();
  const wide = useWide();
  const [scope, animate] = useAnimate<HTMLElement>();
  const [stage, setStage] = useState<'waiting' | 'done'>(arrival === 'none' ? 'done' : 'waiting');
  const [pastPoster, setPastPoster] = useState(false);
  const wideRef = useRef(wide);
  wideRef.current = wide;

  // Phones: a Paper ground once the poster has scrolled away.
  const { scrollY } = useScroll();
  const check = (value: number) => {
    const poster = document.getElementById('poster');
    const header = scope.current;
    if (!poster || !header) return;
    const past = value >= poster.offsetTop + poster.offsetHeight - header.offsetHeight;
    setPastPoster((previous) => (previous === past ? previous : past));
  };
  useMotionValueEvent(scrollY, 'change', check);
  useEffect(() => {
    if (variant === 'poster') check(window.scrollY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  // Arrival, in step with the poster.
  useEffect(() => {
    if (arrival === 'none') {
      setStage('done');
      return;
    }
    if (!play || stage === 'done') return;
    const root = scope.current;
    if (!root) return;
    const c = choreography(arrival);
    const controls: AnimationPlaybackControls[] = [];
    if (wideRef.current) {
      // Wide: the top bar fades in, gliding down a short way.
      controls.push(animate(root, { y: [-12, 0] }, glideAt(c.bars, c, 0.7) as never));
      controls.push(animate(root, { opacity: [0, 1] }, fadeAt(c.bars, c, 0.6) as never));
    } else {
      // Phones: the header fades in with the small lines of text.
      controls.push(animate(root, { opacity: [0, 1] }, fadeAt(c.text, c) as never));
    }
    let live = true;
    const stopSkip = onSkip(() => controls.forEach((control) => control.complete()));
    void Promise.all(controls.map((control) => control.finished)).then(() => {
      if (!live) return;
      stopSkip();
      setStage('done');
    });
    return () => {
      live = false;
      stopSkip();
      controls.forEach((control) => control.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrival, play]);

  const loggedIn = session.user !== null;
  const ground = variant === 'page' || pastPoster ? 'paper' : 'clear';

  return (
    <header
      ref={scope}
      className={`site-header site-header--${variant}${wide ? ' on-night' : ''}`}
      data-ground={ground}
      data-stage={stage}
    >
      <Link href={ROUTES.home} className="site-header__home" aria-label={t('header.home')}>
        <LogoMark tone={wide ? 'paper' : 'ink'} className="site-header__mark" />
      </Link>

      <div className="site-header__tools">
        <Switch
          size="sm"
          checked={prefs.lang === 'vi'}
          onChange={(vi) => setLang(vi ? 'vi' : 'en')}
          label={t('opening.lang')}
          offColor="var(--lang-en)"
          onColor="var(--lang-vi)"
          before={<span className="site-header__lang">{t('header.lang.en')}</span>}
          after={<span className="site-header__lang">{t('header.lang.vi')}</span>}
        />
        <Switch
          size="sm"
          checked={prefs.music}
          onChange={setMusicOn}
          label={t('opening.music')}
          onColor="var(--deep-sky)"
          before={<Speaker />}
        />
        {loggedIn ? (
          <Link href={ROUTES.tickets} className="site-header__login">
            {t('header.tickets')}
          </Link>
        ) : (
          <Link href={ROUTES.login} className="site-header__login">
            {t('header.login')}
          </Link>
        )}
      </div>
    </header>
  );
}
