/*
  Every English line on the public site lives in this file.
  It must have exactly the same keys as vi.ts; TypeScript checks that.
*/
import type { MessageKey } from './vi';

export const en: Record<MessageKey, string> = {
  'boot.loading': 'Tuning the guitar…', // WAITING: candidate 1. Candidate 2: 'One sec, the clouds are drifting in…'
  'opening.continue.tap': 'Tap to continue',
  'opening.continue.click': 'Click to continue',
  'opening.wait': 'Tuning the guitar…', // WAITING
  'opening.lang': 'Language',
  'opening.lang.en': 'English',
  'opening.lang.vi': 'Tiếng Việt',
  'opening.music': 'Music',
  'opening.music.on': 'Music is on',
  'opening.music.off': 'Music is off',

  'header.home': 'Back to the top',
  'header.login': 'Log in',
  'header.logout': 'Log out',
  'header.tickets': 'My tickets',

  'poster.kicker': 'Yorushika Tribute',
  'poster.band': 'kodomare band',
  'poster.book': 'Book tickets',
  'poster.programme': 'See the programme',
  'poster.tickets': 'View tickets',
  'poster.time': '{date}, {time}',
  'poster.venue.pending': '[Venue]',
  'poster.title.note': 'working title',

  'programme.heading': 'Programme',
  'programme.set': 'Set {n}',
  'programme.guest': 'Guest {n}',
  'programme.hidden': 'Song not announced yet',
  'programme.doors': 'Doors {time}',
  'programme.ends': 'Ends {time}',

  'guests.heading': 'Guest bands',
  'guests.soon': 'To be announced',
  'guests.name.pending': '[Band name]',

  'know.heading': 'Good to know',
  'know.ages.title': 'All ages',
  'know.ages.body': 'Everyone can come in. There is no age limit.',
  'know.parking.title': 'Parking',
  'know.parking.body': '[copy needed]',
  'know.refund.title': 'No refunds',
  'know.refund.body': 'Tickets cannot be refunded once bought.',

  'hall.heading': 'Seats sold',
  'hall.count': '{sold} / {capacity} seats',
  'hall.capacity.pending': '[capacity]',
  'hall.mark': 'Mark {n}',
  'hall.reward.pending': '[copy needed]',

  'last.support': 'Need help? Write to us:',

  'label.placeholder': 'placeholder',
  'label.sample': 'sample content',

  'stub.booking': 'Booking is not built in this preview yet.',
  'stub.tickets': 'The tickets page is not built in this preview yet.',
  'stub.login': 'The log-in page is not built in this preview yet.',
  'stub.back': 'Back to the main page',
};
