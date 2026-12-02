/*
  4. Seats sold. The count, large and left-aligned, and a thin bar with
  three marks on it.

  The numbers come from the server (GET /progress in docs/api.md). While the
  in-browser stand-in is answering they are its made-up numbers, and the bar
  says so. If the request fails the count shows dashes: it never shows a
  number it does not have. The preview knob can draw the bar at any length to
  look at it; then the section carries a sample label, under the heading
  like the other sections' labels.
*/
import { useEffect, useState } from 'react';
import { api, isStandIn, type Progress } from '../api';
import { useT } from '../i18n';
import { HALL } from '../data/standin';
import { usePreview } from '../preview/previewState';
import { SectionHeading } from '../components/SectionHeading';
import { PlaceholderLabel } from '../components/PlaceholderLabel';
import { FillBar, type FillMark } from '../components/FillBar';
import { Words, fillSlots } from './text';
import './SeatsSold.css';

export function SeatsSold() {
  const t = useT();
  const { hallFillSample } = usePreview();
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    let live = true;
    api.progress().then(
      (answer) => {
        if (live) setProgress(answer);
      },
      () => undefined, // no answer: the count stays as dashes
    );
    return () => {
      live = false;
    };
  }, []);

  const capacity = progress?.seatsTotal ?? null;
  const sold = progress?.ticketsSold ?? null;
  const capacityText = capacity === null ? '–' : String(capacity);
  const soldText = sold === null ? '–' : String(sold);

  const sample = hallFillSample > 0;
  const truth = capacity && sold !== null ? Math.min(1, sold / capacity) : 0;
  const shown = sample ? hallFillSample : truth;

  const marks: FillMark[] = HALL.marks.map((mark, i) => ({
    // Real positions are not decided yet, so the marks stand at even spacing.
    at: mark.at !== null && capacity ? mark.at / capacity : (i + 1) / (HALL.marks.length + 1),
    label: t('hall.mark', { n: i + 1 }),
    note: <Words text={mark.reward ?? t('hall.reward.pending')} />,
  }));

  return (
    <section id="so-ghe" className="sec seats" aria-labelledby="so-ghe-h">
      <div className="sec__inner">
        <SectionHeading
          id="so-ghe-h"
          className="sec__head"
          aside={
            sample ? (
              <PlaceholderLabel kind="sample" />
            ) : isStandIn && progress ? (
              <PlaceholderLabel kind="standin" />
            ) : null
          }
        >
          {t('hall.heading')}
        </SectionHeading>
        <div className="sec__body seats__body">
          <p className="seats__count">
            <span className="seats__numbers">
              {fillSlots(t('hall.count.numbers'), {
                sold: soldText,
                capacity: <Words text={capacityText} />,
              })}
            </span>
            <span className="seats__unit">{t('hall.count.unit')}</span>
          </p>
          <div className="seats__bar">
            <FillBar
              value={shown}
              marks={marks}
              label={t('hall.heading')}
              valueNow={sold ?? 0}
              valueMax={capacity ?? undefined}
              valueText={t('hall.count', { sold: soldText, capacity: capacityText })}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
