/*
  The main page: the opening on top, the poster under it, then the sections.

  Who does what:
  - This file decides WHICH opening a visitor gets and when the page may start
    assembling. It also starts the music on the click.
  - Opening.tsx draws the white screen and tells us when the visitor continues.
  - Poster.tsx and SiteHeader.tsx assemble themselves when `play` turns true.
*/
import { useCallback, useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Opening } from '../opening/Opening';
import { Poster, SKY_URL } from '../poster/Poster';
import { SiteHeader } from '../poster/SiteHeader';
import { Sections } from '../sections/Sections';
import { getPrefs, markOpeningSeen } from '../state/prefs';
import { loadMusic, unlockMusic } from '../audio/music';
import { useSmoothScroll } from '../motion/useSmoothScroll';

type OpeningMode = 'first' | 'returning' | 'none';

/** Longest we make anyone wait for fonts and music before "continue" wakes up. */
const READY_TIMEOUT_MS = 6000;

function chooseOpening(): OpeningMode {
  const params = new URLSearchParams(location.search);
  // Preview helpers: ?opening=first | returning | none
  const forced = params.get('opening');
  if (forced === 'first' || forced === 'returning' || forced === 'none') return forced;
  // A link to a spot on the page (#chuong-trinh) goes straight there.
  if (location.hash.length > 1) return 'none';
  return getPrefs().seenOpening ? 'returning' : 'first';
}

/** Preview helper: ?arrive=full | quick plays the page assembling with no opening in front of it. */
function forcedArrival(): 'full' | 'quick' | null {
  const value = new URLSearchParams(location.search).get('arrive');
  return value === 'full' || value === 'quick' ? value : null;
}

function removeBootScreen(): void {
  document.getElementById('boot')?.remove();
}

export function Home() {
  const lessMotion = useReducedMotion() ?? false;
  const [forced] = useState(forcedArrival);
  const [mode] = useState<OpeningMode>(() => (forced ? 'none' : chooseOpening()));
  const [stage, setStage] = useState<'opening' | 'assembling' | 'done'>(mode === 'none' && !forced ? 'done' : 'opening');
  const [ready, setReady] = useState(false);

  // The heavy things load behind the white screen.
  useEffect(() => {
    let alive = true;
    const fonts = document.fonts?.ready ?? Promise.resolve();
    // The poster's picture too, so the reveal after "continue" uncovers the finished poster.
    const sky = new Image();
    sky.src = SKY_URL;
    const picture = sky.decode().catch(() => undefined);
    const music = getPrefs().music ? loadMusic() : Promise.resolve();
    const everything = Promise.allSettled([fonts, music, picture]);
    const timeout = new Promise((resolve) => window.setTimeout(resolve, READY_TIMEOUT_MS));
    void Promise.race([everything, timeout]).then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // No opening: the boot screen can go as soon as we are on the page.
  useEffect(() => {
    if (mode === 'none') removeBootScreen();
  }, [mode]);

  // Preview helper (?arrive=): start assembling shortly after load.
  useEffect(() => {
    if (!forced) return;
    const timer = window.setTimeout(() => setStage('done'), 300);
    return () => window.clearTimeout(timer);
  }, [forced]);

  // A returning visitor never clicked "continue", so the first touch anywhere unlocks the music.
  useEffect(() => {
    if (mode === 'first') return;
    const unlock = () => unlockMusic();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [mode]);

  const handleContinue = useCallback((point: { x: number; y: number } | null) => {
    if (point) unlockMusic(); // a real click: the browser now lets sound play
    markOpeningSeen();
    setStage('assembling');
  }, []);

  const handleGone = useCallback(() => setStage('done'), []);

  useSmoothScroll(stage !== 'opening');

  // The page must not scroll under the white screen.
  useEffect(() => {
    if (stage !== 'opening') return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = previous;
    };
  }, [stage]);

  const arrival = lessMotion ? 'none' : (forced ?? (mode === 'none' ? 'none' : mode === 'first' ? 'full' : 'quick'));
  const play = stage !== 'opening';

  return (
    <>
      <SiteHeader arrival={arrival} play={play} variant="poster" />
      <Poster arrival={arrival} play={play} />
      <Sections />
      {mode !== 'none' && stage !== 'done' ? (
        <Opening mode={mode} ready={ready} onContinue={handleContinue} onGone={handleGone} />
      ) : null}
    </>
  );
}
