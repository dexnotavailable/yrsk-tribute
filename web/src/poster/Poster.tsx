/*
  The poster at the top of the main page, as Dex approved it on 2 Dec 2026
  (web/README.md, "The direction"; the scratch mock is
  public/placeholders/mock-poster.html, type 2, "wheat + moon, toned").

  - Computers and sideways phones: a letterbox. The section is one screen
    tall and black; the picture frame keeps a 2:1 shape in the middle
    (--lb-frame, --lb-bar, shared with the header) and black fills the rest.
    The top bar belongs to the header's corners; the bottom bar holds only a
    quiet "Xem chương trình" link. Scrolling down, the poster simply scrolls away.
    Upright phones: no bars, the frame is the whole screen.
  - Everything inside the frame is sized from the frame (container units), so
    nothing is clipped at any shape. One centred column: masthead, the
    Kodomare logo, room, the date line, the button. Nothing in it shrinks;
    when room runs short the masthead gets smaller instead.
  - The background picture sways slowly by itself. The masthead and the
    character stay perfectly still.

  Arrival timings live in choreography.ts, shared with the header.
*/
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'wouter';
import { useAnimate, useReducedMotion, type AnimationPlaybackControls } from 'motion/react';
import { Button } from '../components/Button';
import { PlaceholderLabel } from '../components/PlaceholderLabel';
import { EVENT, ROUTES } from '../data/event';
import { formatShowDate, useLang, useT } from '../i18n';
import { scrollToId } from '../motion/useSmoothScroll';
import { useSession } from '../state/session';
import { choreography, fadeAt, glideAt, onSkip } from './choreography';
import { useOnScreen, usePageVisible } from './hooks';
import { KodomareLogo } from './KodomareLogo';
import { TitleCopy } from './TitleCopy';
import './Poster.css';

export type PosterProps = {
  /**
   * 'full': first visit, the layers arrive one by one.
   * 'quick': a returning visitor, a short version of the same.
   * 'none': everything is simply there (direct links, less motion).
   */
  arrival: 'full' | 'quick' | 'none';
  /** Layers wait, hidden, until this turns true. Ignored when arrival is 'none'. */
  play: boolean;
  /** The last layer (the booking button) has landed. */
  onArrived?: () => void;
};

/** The stand-in picture (git-ignored). Until the team's own art: flat Sky if it is missing. */
export const SKY_URL = '/placeholders/hd/wheat-moon.webp';

type PictureState = 'loading' | 'ready' | 'missing';

function usePicture(src: string): PictureState {
  const [state, setState] = useState<PictureState>('loading');
  useEffect(() => {
    let live = true;
    const image = new Image();
    image.onload = () => live && setState('ready');
    image.onerror = () => live && setState('missing');
    image.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return state;
}

export function Poster({ arrival, play, onArrived }: PosterProps) {
  const t = useT();
  const lang = useLang();
  const lessMotion = useReducedMotion() ?? false;
  const session = useSession();
  const [scope, animate] = useAnimate<HTMLElement>();
  const still = arrival === 'none' || lessMotion;
  const [stage, setStage] = useState<'waiting' | 'done'>(still ? 'done' : 'waiting');
  const picture = usePicture(SKY_URL);
  const onScreen = useOnScreen(scope);
  const pageVisible = usePageVisible();
  const arrivedRef = useRef(onArrived);
  arrivedRef.current = onArrived;

  // Arrival: tranquil and short, in reading order.
  useEffect(() => {
    if (still) {
      setStage('done');
      return;
    }
    if (!play || stage === 'done') return;
    const root = scope.current;
    if (!root) return;
    const c = choreography(arrival);
    const all = (name: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-arrive="${name}"]`));
    const controls: AnimationPlaybackControls[] = [];
    const run = (elements: HTMLElement[], keyframes: Record<string, unknown>, transition: Record<string, unknown>) => {
      if (elements.length) controls.push(animate(elements, keyframes as never, transition as never));
    };

    // The picture is not faded in: the opening's growing circle is its entrance, so it must already be there.
    run(all('title'), { y: [8, 0], opacity: [0, 1] }, glideAt(c.title, c, 0.9));
    run(all('mascot'), { y: [10, 0], opacity: [0, 1] }, glideAt(c.mascot, c, 0.9));
    run(all('logo'), { opacity: [0, 1] }, fadeAt(c.logo, c, 0.7));
    run(all('date'), { opacity: [0, 1] }, fadeAt(c.date, c, 0.6));
    run(all('button'), { y: [8, 0], opacity: [0, 1] }, glideAt(c.button, c, 0.7));
    run(all('link'), { opacity: [0, 1] }, fadeAt(c.link, c, 0.6));

    let live = true;
    const finish = () => controls.forEach((control) => control.complete());
    const stopSkip = onSkip(finish);
    void Promise.all(controls.map((control) => control.finished)).then(() => {
      if (!live) return;
      stopSkip();
      setStage('done');
      arrivedRef.current?.();
    });
    return () => {
      live = false;
      stopSkip();
      controls.forEach((control) => control.stop());
    };
    // Runs once per arrival; `stage` only guards against replaying it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrival, play, still]);

  // The visitor never saw an arrival: still tell the page we are there.
  useEffect(() => {
    if (still) arrivedRef.current?.();
  }, [still]);

  const goToProgramme = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    scrollToId('chuong-trinh');
  }, []);

  const date = formatShowDate(lang, EVENT.date);
  const venue: ReactNode = EVENT.venue ?? <span className="copy-needed">{t('poster.venue.pending')}</span>;
  const ownsTickets = session.user !== null && session.ticketCount > 0;

  return (
    <section
      ref={scope}
      id="poster"
      className="poster"
      data-stage={stage}
      data-picture={picture}
      data-sway={onScreen && pageVisible ? undefined : 'paused'}
      aria-labelledby="poster-title"
    >
      <h1 id="poster-title" className="sr-only">
        {EVENT.workingTitle.join(' ')}
      </h1>

      <div className="poster__frame">
        <div className="poster__sky-arrive" data-arrive="sky" aria-hidden="true">
          <div className="poster__sky" style={{ backgroundImage: `url('${SKY_URL}')` }} />
        </div>
        {picture === 'ready' ? <PlaceholderLabel corner="bottom-right" className="poster__ph" /> : null}

        <div className="poster__col">
          <TitleCopy />
          <div className="poster__logo" data-arrive="logo">
            <KodomareLogo className="poster__logo-mark" />
          </div>
          <p className="poster__when" data-arrive="date">
            {date}
            {' — '}
            {venue}
          </p>
          <div className="poster__cta" data-arrive="button">
            <Button tone="marker" size="lg" href={ROUTES.booking}>
              {t('poster.book')}
            </Button>
          </div>
          <div className="poster__links">
            {ownsTickets ? (
              <Link className="poster__link" href={ROUTES.tickets} data-arrive="link">
                {t('poster.tickets')}
              </Link>
            ) : null}
            {/* Upright phones: under the button. Landscape shows the copy in the bottom bar instead. */}
            <a className="poster__link poster__programme--column" href="#chuong-trinh" onClick={goToProgramme} data-arrive="link">
              {t('poster.programme')}
            </a>
          </div>
        </div>
      </div>

      {/* Computers and sideways phones: centred in the empty bottom bar, light on black. */}
      <div className="poster__bottom">
        <a className="poster__link poster__programme--bar" href="#chuong-trinh" onClick={goToProgramme} data-arrive="link">
          {t('poster.programme')}
        </a>
      </div>
    </section>
  );
}
