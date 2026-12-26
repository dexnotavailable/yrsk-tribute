import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { LangSwitch } from '../components/LangSwitch';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { usePageVisible } from './hooks';
import { ShoreTitle } from './ShoreTitle';
import './Poster.css';

const PORTRAIT = '(max-aspect-ratio: 3/4)';
const STILL = '(prefers-reduced-motion: reduce), (prefers-reduced-data: reduce)';
const VISIBLE_FRACTION = 0.25;
type DataConnection = EventTarget & { saveData?: boolean };

function useTideMedia() {
  const [portrait] = useState(() => matchMedia(PORTRAIT));
  const [still] = useState(() => matchMedia(STILL));
  const connection = (navigator as Navigator & { connection?: DataConnection }).connection;
  const readMedia = useCallback(() => ({
    path: portrait.matches ? '/shore/tide-portrait' : '/shore/tide',
    animate: !still.matches && !connection?.saveData,
  }), [portrait, still, connection]);
  const [media, setMedia] = useState(readMedia);

  useEffect(() => {
    const update = () => setMedia(readMedia());
    const sources = [portrait, still, connection];
    sources.forEach((source) => source?.addEventListener?.('change', update));
    return () => sources.forEach((source) => source?.removeEventListener?.('change', update));
  }, [portrait, still, connection, readMedia]);

  return media;
}

type TideProps = {
  path: string;
  active: boolean;
  paused: boolean;
  onToggle: () => void;
};

function Tide({ path, active, paused, onToggle }: TideProps) {
  const translate = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setOnScreen(!!entry && entry.intersectionRatio >= VISIBLE_FRACTION),
      { threshold: VISIBLE_FRACTION },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.pause();
      if (element.hasAttribute('src')) {
        element.removeAttribute('src');
        element.load();
      }
    };
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element || !active || !onScreen || failed || paused) return;
    if (!element.hasAttribute('src')) element.src = path + '.mp4';
    let current = true;
    void element.play().catch(() => {
      if (current) setFailed(true);
    });
    return () => {
      current = false;
      element.pause();
    };
  }, [active, onScreen, failed, paused, path]);

  return (
    <>
      <video
        ref={video}
        className="poster__media"
        data-ready={ready && !failed}
        aria-hidden="true"
        muted
        playsInline
        loop
        preload="none"
        disablePictureInPicture
        onPlaying={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      {(ready || paused) && !failed && (
        <button
          type="button"
          className="poster__motion u-pop"
          aria-label={translate(paused ? 'poster.resume' : 'poster.pause')}
          onClick={onToggle}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
            <path d={paused ? 'M5 3 17 10 5 17Z' : 'M5 3h3v14H5zm7 0h3v14h-3z'} />
          </svg>
        </button>
      )}
    </>
  );
}

export function Poster({ active }: { active: boolean }) {
  const translate = useT();
  const visible = usePageVisible();
  const { path, animate } = useTideMedia();
  const [paused, setPaused] = useState(false);

  return (
    <section id="poster" className="poster" aria-labelledby="poster-title">
      <img
        className="poster__media"
        src={path + '.webp'}
        alt=""
        fetchPriority="high"
        onError={(event) => { event.currentTarget.hidden = true; }}
        onLoad={(event) => { event.currentTarget.hidden = false; }}
      />
      <ShoreTitle />
      <LangSwitch className="poster__lang" ground="dark" />
      <Button className="poster__ticket" tone="ink" size="lg" href={ROUTES.booking}>
        <span>{translate('poster.buy')}</span>
        <svg aria-hidden="true" viewBox="0 0 32 24" width="32" height="24" fill="none">
          <path d="M2 12h26M18 3l10 9-10 9" stroke="currentColor" strokeWidth="3.2" strokeLinecap="square" />
        </svg>
      </Button>
      {animate && (
        <Tide
          key={path}
          path={path}
          active={visible && active}
          paused={paused}
          onToggle={() => setPaused(!paused)}
        />
      )}
      <a className="poster__programme" href="#chuong-trinh">
        {translate('poster.programme')}
      </a>
    </section>
  );
}
