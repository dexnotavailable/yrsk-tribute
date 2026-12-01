/*
  One seat on the chart: a real button covering the seat's whole cell (so a
  finger has the full pitch to hit), with the drawn square inside it.

  Memoised on plain values only, so a fresh hall from the server (new
  objects every 20 seconds) re-renders just the seats whose look changed.
  Taps, clicks, hovers and keys are handled once, by the chart around it.
*/
import { memo } from 'react';
import { PITCH, UNIT } from './geometry';

/** What a buyer sees. `held`, `sold` and `blocked` all look `taken`. `mine` is from an earlier order. */
export type SeatLook = 'free' | 'yours' | 'taken' | 'mine';

type Props = {
  id: string;
  number: number;
  cx: number;
  cy: number;
  look: SeatLook;
  label: string;
  /** The one seat that holds the map's tab stop. */
  tabStop: boolean;
  lessMotion: boolean;
};

const CELL_H = 12 * UNIT;

function SeatButtonInner({ id, number, cx, cy, look, label, tabStop, lessMotion }: Props) {
  // Picking a seat: a quick CSS fade to yellow (SeatMap.css), none with less motion.
  return (
    <button
      type="button"
      className="seat"
      data-seat={id}
      data-look={look}
      aria-label={label}
      aria-pressed={look === 'yours'}
      aria-disabled={look === 'taken' || look === 'mine' ? true : undefined}
      tabIndex={tabStop ? 0 : -1}
      style={{ left: cx - PITCH / 2, top: cy - CELL_H / 2 }}
    >
      <span className="seat__square" aria-hidden="true" data-still={lessMotion || undefined}>
        <span className="seat__number">{number}</span>
      </span>
    </button>
  );
}

export const SeatButton = memo(SeatButtonInner);
