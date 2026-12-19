import { useEffect, useLayoutEffect, useState } from 'react';
import { unlockMusic } from '../audio/music';
import { useSmoothScroll } from '../motion/useSmoothScroll';
import { Opening, type OpeningProps } from '../opening/Opening';
import { Poster } from '../poster/Poster';
import { SiteHeader } from '../poster/SiteHeader';
import { Sections } from '../sections/Sections';
import { markOpeningSeen } from '../state/prefs';

function previewOpening(): OpeningProps['mode'] | null {
  const mode = new URLSearchParams(location.search).get('opening');
  return !location.hash && (mode === 'first' || mode === 'returning') ? mode : null;
}

export function Home() {
  const [opening, setOpening] = useState(previewOpening);
  useSmoothScroll(!opening);

  useLayoutEffect(() => {
    document.getElementById('boot')?.remove();
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);

  useEffect(() => {
    if (!opening) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = previous;
    };
  }, [opening]);

  return (
    <>
      <Poster active={!opening} />
      <SiteHeader variant="poster" />
      <Sections />
      {opening && (
        <Opening
          mode={opening}
          ready
          onContinue={(point) => {
            if (point) unlockMusic();
            markOpeningSeen();
          }}
          onGone={() => setOpening(null)}
        />
      )}
    </>
  );
}
