// What the bot needs from wherever the ticket numbers come from.
// The shape is Supabase rpc('stats') (docs/api.md), so the made-up files in
// bot/fixtures/ and the real backend are read the same way.

export interface DayStat { date: string; sold: number; valueVnd: number }
export interface TierStat { id: string; sold: number; valueVnd: number }
export interface SourceStat { source: string | null; sold: number }

/** The answer from Supabase rpc('stats') (docs/api.md). */
export interface Stats {
  preview?: boolean;
  showDate?: string;
  salesOpen?: string;
  seatsTotal: number;
  targetTickets: number;
  ticketsSold: number;
  ticketsHeld?: number;
  moneyInVnd: number;
  byTier: TierStat[];
  /** Vietnam dates, YYYY-MM-DD, days with sales. */
  byDay: DayStat[];
  bySource?: SourceStat[];
  queuedPayments?: number;
}

export type DataKind = 'fixture' | 'preview' | 'real';

export interface Snapshot {
  /** The moment the numbers describe: the server's clock (which can be a pretend date in preview), or a fixture's day. */
  now: Date;
  stats: Stats;
  /** Made-up file, the server's preview (test) data, or real sales. The chart labels the first two. */
  kind: DataKind;
}

export interface DataSource {
  readonly label: string;
  snapshot(): Promise<Snapshot>;
}
