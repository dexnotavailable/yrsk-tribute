/*
  PREVIEW ONLY. A small tab in the corner for the team: replay the opening,
  pretend to be logged in, flip the guest cards, fill the seats bar.
  In English, like the staff screens. Removed at go-live.
*/
import { useState } from 'react';
import { forgetOpening } from '../state/prefs';
import { setPreviewSession, useSession } from '../state/session';
import { setPreview, usePreview } from './previewState';
import './PreviewPanel.css';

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
          <p className="preview__note">Not in service. Pictures, title and music are placeholders.</p>
          <div className="preview__row">
            <button
              type="button"
              className="preview__action"
              onClick={() => {
                forgetOpening();
                location.assign('/');
              }}
            >
              Replay opening (first visit)
            </button>
            <button type="button" className="preview__action" onClick={() => location.assign('/?opening=returning')}>
              Returning visitor
            </button>
          </div>
          <label className="preview__check">
            <input
              type="checkbox"
              checked={ownsTickets}
              onChange={(event) =>
                setPreviewSession(
                  event.target.checked
                    ? { user: { displayName: 'Preview' }, ticketCount: 2 }
                    : { user: null, ticketCount: 0 },
                )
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
        </div>
      ) : null}
    </aside>
  );
}
