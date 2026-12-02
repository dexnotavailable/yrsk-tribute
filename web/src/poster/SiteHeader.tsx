/*
  The strip at the top of every page (web/README.md, "The direction (2 Dec 2026)").
  Utility controls live in the corners, nothing in the middle:
  "Đăng nhập" (or "Vé của tôi") top-left; the language switch and the sound
  button top-right.

  Home page, at the top (`variant="poster"`): transparent, laid over the poster.
  - Computers and sideways phones: exactly as tall as the poster's top cinema
    bar (--lb-bar), contents centred in it: white text, solid-white switch.
  - Upright phones (no bars): a transparent row over the picture, under the
    safe area: navy text, solid-white switch, navy speaker.
  - Once the black bar has scrolled out from under it, the same transparent
    row in navy, so nothing white sits on the picture.
  After scrolling past the poster, and on every other page: a solid bar.
  Computers: black, --bar tall, white text. Phones: Paper with a hairline,
  navy text, framed switch. Other pages also put the wide Kodomare logo
  top-left as the way home, and log in moves into the right-hand group.

  The poster paints the bars and the picture; this only overlays them.
  It arrives with the poster's small lines; the timings are in choreography.ts.
*/
import { useEffect, useRef, useState } from 'react';
import { useAnimate, useMotionValueEvent, useScroll, type AnimationPlaybackControls } from 'motion/react';
import { Link } from 'wouter';
import { LangSwitch } from '../components/LangSwitch';
import { LogoMark } from '../components/LogoMark';
import { SpeakerButton } from '../components/SpeakerButton';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { useSession } from '../state/session';
import { choreography, fadeAt, onSkip } from './choreography';
import { useWide } from './hooks';
import './SiteHeader.css';

export type SiteHeaderProps = {
  /**
   * 'full' | 'quick': arrives as part of the page assembling, once `play` is true.
   * 'none': simply there.
   */
  arrival: 'full' | 'quick' | 'none';
  play: boolean;
  /** 'poster': laid over the poster on the home page. 'page': a solid bar on an ordinary page. */
  variant?: 'poster' | 'page';
};

/**
 * Other pages: the wide logo top-left as the way home, log in on the right.
 * Waiting for Dex's look; false puts log in back top-left with no logo.
 */
const HOME_LOGO_ON_PAGES = true;

/** Upright phones have no bar; the row there is at least this tall (px). Matches SiteHeader.css. */
const ROW = 56;

/** What is under the header right now. */
type Over = 'bar' | 'picture' | 'past';

export function SiteHeader({ arrival, play, variant = 'poster' }: SiteHeaderProps) {
  const t = useT();
  const session = useSession();
  const wide = useWide();
  const [scope, animate] = useAnimate<HTMLElement>();
  const probeRef = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<'waiting' | 'done'>(arrival === 'none' ? 'done' : 'waiting');
  const [over, setOver] = useState<Over>('bar');

  // Over the poster: is the black top bar still under us, the picture, or is the poster gone?
  // The thresholds come from --lb-bar (the probe), never from our own height, which
  // changes between the looks and would make the header flicker at the edge.
  const check = () => {
    if (variant !== 'poster') return;
    const poster = document.getElementById('poster');
    const bar = probeRef.current?.offsetHeight ?? 0;
    if (!poster) return;
    const box = poster.getBoundingClientRect();
    let next: Over;
    if (box.bottom <= Math.max(bar, ROW)) next = 'past';
    // With a letterbox, the header becomes the solid black bar as soon as scrolling starts,
    // so its white text never sits half on the bar and half on the picture.
    else if (bar > 0) next = box.top > -2 ? 'bar' : 'past';
    else next = 'picture';
    setOver((previous) => (previous === next ? previous : next));
  };
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, 'change', check);
  useEffect(() => {
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  // Arrival: the corners fade in with the poster's small lines of text.
  useEffect(() => {
    if (arrival === 'none') {
      setStage('done');
      return;
    }
    if (!play || stage === 'done') return;
    const root = scope.current;
    if (!root) return;
    const c = choreography(arrival);
    const controls: AnimationPlaybackControls[] = [animate(root, { opacity: [0, 1] }, fadeAt(c.text, c, 0.45) as never)];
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

  const solid = variant === 'page' || over === 'past';
  const look = solid ? (wide ? 'black' : 'paper') : over === 'bar' ? 'over-bar' : 'over-picture';
  const onDark = look === 'black' || look === 'over-bar'; // white text
  const logoHome = variant === 'page' && HOME_LOGO_ON_PAGES;

  const account =
    session.user !== null ? (
      <Link href={ROUTES.tickets} className="site-header__login">
        {t('header.tickets')}
      </Link>
    ) : (
      <Link href={ROUTES.login} className="site-header__login">
        {t('header.login')}
      </Link>
    );

  return (
    <header
      ref={scope}
      className={`site-header site-header--${variant}${onDark ? ' on-night' : ''}`}
      data-look={look}
      data-stage={stage}
    >
      <span ref={probeRef} className="site-header__probe" aria-hidden="true" />

      <div className="site-header__left">
        {logoHome ? (
          <Link href={ROUTES.home} className="site-header__home" aria-label={t('header.home')}>
            <LogoMark tone={onDark ? 'paper' : 'ink'} className="site-header__mark" />
          </Link>
        ) : (
          account
        )}
      </div>

      <div className="site-header__right">
        {logoHome ? account : null}
        <LangSwitch ground={look === 'paper' ? 'light' : 'dark'} />
        <SpeakerButton />
      </div>
    </header>
  );
}
