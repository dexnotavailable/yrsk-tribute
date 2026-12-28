/*
  The facts about the show, in one place. Nothing here is invented:
  each line says where it came from. `null` means "not decided yet" and the
  page shows a [bracketed] gap for it.
*/
export const EVENT = {
  /** Locked target date (Option A, backup 11/04/2027). Synced 21 Dec 2026. */
  date: '2027-04-04',
  /** Doors and end time. docs/decisions.md, 1 Dec 2026. */
  doors: '18:00',
  ends: '21:00',
  /** Venue stays hidden on the public website in January until official reveal. */
  venue: null as string | null,
  /** How many seats the chosen hall has. Unknown until the venue is signed. */
  capacity: null as number | null,
  /** docs/decisions.md, 1 Dec 2026. */
  supportEmail: 'kodomareband@gmail.com',
  /** The show's working name (docs/spec.md section 3). Still a placeholder for the drawn title. */
  workingTitle: ['Yorushika', 'Tribute'] as const,
} as const;

/** Addresses inside the site. Vietnamese, without accents, plus teaser/survey/privacy/staff. */
export const ROUTES = {
  home: '/',
  teaser: '/teaser',
  survey: '/survey',
  privacy: '/privacy',
  staff: '/staff',
  booking: '/dat-ve',
  tickets: '/ve-cua-toi',
  login: '/dang-nhap',
} as const;
