/*
  The masthead (direction of 2 Dec 2026, type treatment 2): "YORUSHIKA" in
  heavy Inter capitals, "Tribute" in italic Newsreader tucked under its right
  end, navy letters, sized in em of the name so it scales as one.

  The character stands in front of the name, with only its U passing in front
  of the character, and behind "Tribute". Three layers make that:
    1. the name (behind),
    2. the character,
    3. the same name again in exactly the same place, every letter hidden
       except the U, and "Tribute".
  Both copies keep identical metrics (`visibility: hidden`), so the U lines up
  exactly. Everything here is hidden from screen readers; the poster has one
  real <h1>.

  The masthead and the character stay perfectly still: nothing follows the
  mouse or the scroll. The arrival moves them once, from Poster.tsx.
*/
import { EVENT } from '../data/event';
import { Mascot } from './Mascot';

const [NAME, ACCENT] = EVENT.workingTitle;
/** The one letter that passes in front of the character. */
const FRONT = NAME.toLowerCase().indexOf('u');

function Name({ front }: { front: boolean }) {
  return (
    <div
      className={`poster__line poster__name${front ? ' poster__name--front' : ''}`}
      data-arrive="title"
      aria-hidden="true"
    >
      {[...NAME].map((char, i) => (
        <span key={i} data-front={i === FRONT ? 'true' : undefined}>
          {char}
        </span>
      ))}
    </div>
  );
}

export function TitleCopy() {
  return (
    <div className="poster__comp">
      <Name front={false} />
      <div className="poster__mascot">
        <div className="poster__mascot-arrive" data-arrive="mascot">
          <Mascot />
        </div>
      </div>
      <Name front />
      <div className="poster__line poster__accent" data-arrive="title" aria-hidden="true">
        {ACCENT}
      </div>
    </div>
  );
}
