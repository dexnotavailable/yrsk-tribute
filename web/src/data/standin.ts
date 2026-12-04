/*
  STAND-IN DATA for the preview. None of it is the real programme.

  What is known (docs/spec.md section 1): 12 songs in 3 sets by the host band,
  plus 2 guest sets. Which songs, in what order, and who the guests are is not
  decided. So everything below is marked `sample: true`, and the page shows a
  "sample content" label wherever it appears.

  The song titles are real Yorushika titles, used only to test how Japanese
  type and long names sit in the layout. They are not a promise of the set list.
  When docs/api.md exists, these shapes are replaced by the server's.
*/
import { EVENT } from './event';

export type Song =
  | { kind: 'named'; title: string; reading?: string }
  | { kind: 'hidden' };

export type ProgrammeStop = {
  id: string;
  kind: 'host' | 'guest';
  /** 1-based number among stops of the same kind. */
  number: number;
  songs: Song[];
};

export type Programme = {
  sample: boolean;
  stops: ProgrammeStop[];
};

export const PROGRAMME: Programme = {
  sample: true,
  stops: [
    {
      id: 'set-1',
      kind: 'host',
      number: 1,
      songs: [
        { kind: 'named', title: 'ただ君に晴れ', reading: 'Tada Kimi ni Hare' },
        { kind: 'named', title: '言って。', reading: 'Itte.' },
        { kind: 'hidden' },
        { kind: 'hidden' },
      ],
    },
    { id: 'guest-1', kind: 'guest', number: 1, songs: [] },
    {
      id: 'set-2',
      kind: 'host',
      number: 2,
      songs: [
        { kind: 'named', title: 'だから僕は音楽を辞めた', reading: 'Dakara Boku wa Ongaku wo Yameta' },
        { kind: 'hidden' },
        { kind: 'named', title: '花に亡霊', reading: 'Hana ni Bourei' },
        { kind: 'hidden' },
      ],
    },
    { id: 'guest-2', kind: 'guest', number: 2, songs: [] },
    {
      id: 'set-3',
      kind: 'host',
      number: 3,
      songs: [
        { kind: 'hidden' },
        { kind: 'named', title: '春泥棒', reading: 'Haru Dorobou' },
        { kind: 'hidden' },
        { kind: 'hidden' },
      ],
    },
  ],
};

export type GuestBand = {
  id: string;
  /** null until the band is announced. */
  name: string | null;
  /** ISO date when the card flips. null = no date set. */
  revealOn: string | null;
  /** A picture for the front of the card. Placeholder art until the bands send their own. */
  picture: string | null;
};

export const GUESTS: { sample: boolean; bands: GuestBand[] } = {
  sample: true,
  bands: [
    { id: 'guest-1', name: null, revealOn: null, picture: '/placeholders/A_yorushika/yorushika_album_ghost_in_a_flower_3000.webp' },
    { id: 'guest-2', name: null, revealOn: null, picture: '/placeholders/A_yorushika/yorushika_album_matasaburo_3000.webp' },
  ],
};

export type HallMark = {
  /** Seats sold at which this reward unlocks. null = not decided. */
  at: number | null;
  /** What everyone gets. null = not written yet. */
  reward: string | null;
};

export type HallFill = {
  sample: boolean;
  sold: number;
  capacity: number | null;
  marks: HallMark[];
};

/**
 * Sales are not open, so nothing is sold. The three rewards proposed in
 * docs/selling.md ("The hall fills up together") have no seat counts yet,
 * so the marks are shown as gaps.
 */
export const HALL: HallFill = {
  sample: true,
  sold: 0,
  capacity: EVENT.capacity,
  marks: [
    { at: null, reward: null },
    { at: null, reward: null },
    { at: null, reward: null },
  ],
};
