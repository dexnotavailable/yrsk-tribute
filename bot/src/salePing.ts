// The one-line ping on every paid ticket: "vé #124 — còn 276".
// Switched off with SALE_PING=off. During quiet hours pings are held, then rolled into one line.
// New tickets are spotted by the sold count going up between checks of GET /stats.
import type { WORDS } from './copy.ts';

type Words = (typeof WORDS)['vi'];

export class SalePinger {
  private held: number[] = [];
  private readonly capacity: number;
  private readonly words: Words;
  private readonly send: (line: string) => void;

  constructor(capacity: number, words: Words, send: (line: string) => void) {
    this.capacity = capacity;
    this.words = words;
    this.send = send;
  }

  /** Ticket numbers sold since the last check, oldest first. */
  handle(ticketNumbers: number[], quiet: boolean): void {
    if (ticketNumbers.length === 0) return;
    if (quiet) {
      this.held.push(...ticketNumbers);
      return;
    }
    this.flushHeld();
    for (const n of ticketNumbers) this.send(this.words.salePing(n, Math.max(0, this.capacity - n)));
  }

  /** Called when quiet hours end: one line for everything held overnight. */
  flushHeld(): void {
    if (this.held.length === 0) return;
    const first = this.held[0]!;
    const last = this.held[this.held.length - 1]!;
    const left = Math.max(0, this.capacity - last);
    this.send(
      this.held.length === 1 ? this.words.salePing(first, left) : this.words.saleRollup(this.held.length, first, last, left),
    );
    this.held = [];
  }
}

/** Numbers of the tickets between two sold counts: 121, 122, ... */
export function newTicketNumbers(before: number, after: number): number[] {
  return after > before ? Array.from({ length: after - before }, (_, i) => before + i + 1) : [];
}
