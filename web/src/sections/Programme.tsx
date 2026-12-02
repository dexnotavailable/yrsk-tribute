/*
  1. Programme. A timetable: one straight, thin dotted line from the doors
  opening to the end of the show, with a stop for each set. A host set is a
  solid Ink disc with its number; a guest set is a hollow disc. Under each
  host set, its songs as rows between hairlines; a song not announced yet is
  a quiet "?" row.

  Vertical on every screen (Dex, 2 Dec 2026): the line runs down the left,
  "doors" at its top and "ends" at its bottom; every stop's label and rows
  share one left edge to the right of the line. From 900px the timeline sits
  in columns 5-12 beside the heading, which holds its place as it scrolls by.

  Nothing here moves. The layout is all CSS (Programme.css).
*/
import { useEffect } from 'react';
import { useT } from '../i18n';
import { EVENT } from '../data/event';
import { PROGRAMME, type ProgrammeStop, type Song } from '../data/standin';
import { SectionHeading } from '../components/SectionHeading';
import { PlaceholderLabel } from '../components/PlaceholderLabel';
import { fillSlots } from './text';
import './Programme.css';

function End({ text, time, className }: { text: string; time: string; className: string }) {
  return <p className={`prog__end ${className}`}>{fillSlots(text, { time: <span className="prog__time">{time}</span> })}</p>;
}

function SongRow({ song }: { song: Song }) {
  const t = useT();
  if (song.kind === 'hidden') {
    return (
      <li className="song song--hidden">
        <span className="song__hidden" role="img" aria-label={t('programme.hidden')}>
          ?
        </span>
      </li>
    );
  }
  return (
    <li className="song">
      <span className="song__title jp" lang="ja">
        {song.title}
      </span>
      {song.reading ? <span className="song__reading">{song.reading}</span> : null}
    </li>
  );
}

function Stop({ stop }: { stop: ProgrammeStop }) {
  const t = useT();
  const host = stop.kind === 'host';
  return (
    <li className={host ? 'stop stop--host' : 'stop stop--guest'}>
      <div className="stop__head">
        <span className="stop__disc" aria-hidden="true">
          {host ? stop.number : null}
        </span>
        <h3 className="stop__label">{t(host ? 'programme.set' : 'programme.guest', { n: stop.number })}</h3>
      </div>
      {host ? (
        <ul className="stop__songs">
          {stop.songs.map((song, i) => (
            <SongRow key={i} song={song} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function Programme() {
  // The Japanese typeface's stylesheet is heavy, so it is fetched here, once the
  // programme is on the page, instead of with the site's main styles.
  useEffect(() => {
    void import('@fontsource/shippori-mincho-b1/500.css');
  }, []);
  const t = useT();
  return (
    <section id="chuong-trinh" className="sec prog" aria-labelledby="chuong-trinh-h">
      <div className="sec__inner">
        <SectionHeading
          id="chuong-trinh-h"
          className="sec__head"
          aside={PROGRAMME.sample ? <PlaceholderLabel kind="sample" /> : null}
        >
          {t('programme.heading')}
        </SectionHeading>
        <div className="sec__body prog__body">
          <div className="prog__track">
            <span className="prog__line" aria-hidden="true" />
            <End text={t('programme.doors')} time={EVENT.doors} className="prog__end--doors" />
            <ol className="prog__stops">
              {PROGRAMME.stops.map((stop) => (
                <Stop key={stop.id} stop={stop} />
              ))}
            </ol>
            <End text={t('programme.ends')} time={EVENT.ends} className="prog__end--ends" />
          </div>
        </div>
      </div>
    </section>
  );
}
