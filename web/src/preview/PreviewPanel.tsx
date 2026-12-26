/*
  PREVIEW ONLY. A small tab in the corner for the team: replay the opening,
  pretend to be logged in, flip the guest cards, fill the seats bar, and try
  the art variants (the language switch's corners and look).
  In English, like the staff screens. Removed at go-live.
*/
import { useState } from 'react';
import { forgetOpening } from '../state/prefs';
import { setPreviewSession, useSession } from '../state/session';
import { setPreview, usePreview, type SwitchCorners, type SwitchLook } from './previewState';
import './PreviewPanel.css';

const CORNERS: [SwitchCorners, string][] = [
  ['square', 'Square'],
  ['rounded', 'Rounded (4 px)'],
];

const LOOKS: [SwitchLook, string][] = [
  ['auto', 'Framed on white, solid on dark'],
  ['framed', 'Framed everywhere'],
  ['solid', 'Solid everywhere'],
];

export function PreviewPanel() {
  const [open, setOpen] = useState(false);
  const session = useSession();
  const preview = usePreview();
  const ownsTickets = session.user !== null && session.ticketCount > 0;

  return (
    <aside className="preview" data-open={open} aria-label="Preview tools">
      <button type="button" className="preview__tab" aria-expanded={open} onClick={() => setOpen(!open)}>
        preview
      </button>
      {open ? (
        <div className="preview__body">
          <p className="preview__note">Preview only. No real ticket sales. Title treatment and music are provisional.</p>
          <div className="preview__row">
            <button
              type="button"
              className="preview__action"
              onClick={() => {
                forgetOpening();
                location.assign('/?opening=first');
              }}
            >
              Replay opening (first visit)
            </button>
            <button type="button" className="preview__action" onClick={() => location.assign('/?opening=returning')}>
              Returning visitor
            </button>
            <button type="button" className="preview__action" onClick={() => location.assign('/teaser')}>
              Dark teaser
            </button>
            <button type="button" className="preview__action" onClick={() => location.assign('/staff')}>
              Staff console
            </button>
          </div>
          <label className="preview__check">
            <input
              type="checkbox"
              checked={ownsTickets}
              onChange={(event) =>
                setPreviewSession(event.target.checked ? { user: { displayName: 'Preview' }, ticketCount: 2 } : null)
              }
            />
            Logged in and owns tickets
          </label>
          <label className="preview__check">
            <input
              type="checkbox"
              checked={preview.revealGuests}
              onChange={(event) => setPreview({ revealGuests: event.target.checked })}
            />
            Guest cards revealed
          </label>
          <label className="preview__range">
            Seats bar, sample fill: {Math.round(preview.hallFillSample * 100)}%
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(preview.hallFillSample * 100)}
              onChange={(event) => setPreview({ hallFillSample: Number(event.target.value) / 100 })}
            />
          </label>
          <fieldset className="preview__group">
            <legend>Art: language switch</legend>
            <div className="preview__choices" role="radiogroup" aria-label="Corners">
              {CORNERS.map(([value, name]) => (
                <label key={value} className="preview__check">
                  <input
                    type="radio"
                    name="ls-corners"
                    checked={preview.switchCorners === value}
                    onChange={() => setPreview({ switchCorners: value })}
                  />
                  {name}
                </label>
              ))}
            </div>
            <div className="preview__choices preview__choices--stack" role="radiogroup" aria-label="Look">
              {LOOKS.map(([value, name]) => (
                <label key={value} className="preview__check">
                  <input
                    type="radio"
                    name="ls-look"
                    checked={preview.switchLook === value}
                    onChange={() => setPreview({ switchLook: value })}
                  />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      ) : null}
    </aside>
  );
}
