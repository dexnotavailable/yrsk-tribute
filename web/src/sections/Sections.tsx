/*
  Everything below the poster, in order: programme, guest bands, good to know,
  seats sold, the last screen. One file per section in this folder.
  All share one frame and grid (sections.css). Sections do not fade or slide
  in as you scroll: they are simply there. Only objects move (cards turn,
  the bar glides, buttons press).
*/
import { Programme } from './Programme';
import { Guests } from './Guests';
import { GoodToKnow } from './GoodToKnow';
import { SeatsSold } from './SeatsSold';
import { LastScreen } from './LastScreen';
import './sections.css';

export function Sections() {
  return (
    <main id="main" className="sections">
      <Programme />
      <Guests />
      <GoodToKnow />
      <SeatsSold />
      <LastScreen />
    </main>
  );
}
