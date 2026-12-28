/*
  2. Guest bands. Two equal square cards on the grid. Face down until the
  band is announced: a flat Sky block with one large "?". On its reveal day
  the card turns over to show the band's picture. Under each card, on its
  left edge, the card's label: "coming soon", or the band's name once shown.
*/
import { useState } from 'react';
import { useT } from '../i18n';
import { GUESTS, type GuestBand } from '../data/standin';
import { usePreview } from '../preview/previewState';
import { SectionHeading } from '../components/SectionHeading';
import { PlaceholderLabel } from '../components/PlaceholderLabel';
import { FlipCard } from '../components/FlipCard';
import { Words } from './text';
import './Guests.css';

function isRevealed(band: GuestBand, forced: boolean): boolean {
  if (forced) return true;
  if (!band.revealOn) return false;
  return new Date().toISOString().slice(0, 10) >= band.revealOn;
}

function CardBack() {
  return (
    <div className="gcard-back">
      <span className="gcard-back__mark" aria-hidden="true">
        ?
      </span>
    </div>
  );
}

function CardFront({ band }: { band: GuestBand }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="gcard-front">
      {band.picture && !broken ? (
        <img src={band.picture} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : null}
      {band.picture ? <PlaceholderLabel corner="top-left" /> : null}
    </div>
  );
}

export function Guests() {
  const t = useT();
  const { revealGuests } = usePreview();
  return (
    <section id="khach-moi" className="sec guests" aria-labelledby="khach-moi-h">
      <div className="sec__inner">
        <SectionHeading
          id="khach-moi-h"
          className="sec__head"
          aside={GUESTS.sample ? <PlaceholderLabel kind="sample" /> : null}
        >
          {t('guests.heading')}
        </SectionHeading>
        <div className="sec__body guests__body">
          <ul className="guests__cards" data-count={GUESTS.bands.length}>
            {GUESTS.bands.map((band, i) => {
              const up = isRevealed(band, revealGuests);
              return (
                <li key={band.id} className="guests__card">
                  <h3 className="sr-only">{t('programme.guest', { n: i + 1 })}</h3>
                  <FlipCard faceUp={up} down={<CardBack />} up={<CardFront band={band} />} />
                  <p className="guests__label">
                    {up ? <Words text={band.name ?? t('guests.name.pending')} /> : t('guests.soon')}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
