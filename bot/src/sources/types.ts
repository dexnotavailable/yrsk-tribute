// What the bot needs from wherever the ticket numbers come from.
// The shape is the server's GET /stats answer (docs/api.md), so the made-up files in
// bot/fixtures/ and the real server are read the same way.

export interface DayStat { date: string; sold: number; moneyVnd: number }
export interface TierStat { id: string; sold: number; moneyVnd: number }

/** The parts of GET /stats the bot reads. */
export interface Stats {
  preview?: boolean;
  seatsTotal: number;
  targetTickets: number;
  ticketsSold: number;
  moneyInVnd: number;
  byTier: TierStat[];
  /** Vietnam dates, YYYY-MM-DD, first sale to today. */
  byDay: DayStat[];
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
