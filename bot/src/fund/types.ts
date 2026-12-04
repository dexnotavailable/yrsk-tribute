// Canonical contract for SePay fund ("sao kê") updates in #finance.
// Matches docs/api.md (`rpc('fund_status')`), shared with the Server lane.
import type { DataKind } from '../sources/types.ts';

export type FundDirection = 'in' | 'out';
export type FundCategory = 'fund' | 'ticket' | 'expense' | 'other';

export interface FundTx {
  id: string;
  direction: FundDirection;
  amountVnd: number;
  /** Public-safe transfer note (sanitized, no personal info). */
  note: string;
  category: FundCategory;
  /** ISO 8601 timestamp. */
  bankTime: string;
}

export interface FundSnapshot {
  /** General event fund label (no bank name or account digits), e.g. "Quỹ sự kiện". */
  accountLabel: string;
  currency: 'VND';
  balanceVnd: number;
  totalInVnd: number;
  totalOutVnd: number;
  targetVnd: number | null;
  txCount: number;
  /** ISO 8601 timestamp, or null before the first successful SePay sync. */
  lastSyncedAt: string | null;
  latestTx: FundTx | null;
  /** Newest 5–6 included transactions. */
  recent: FundTx[];
}

export interface FundRead {
  snapshot: FundSnapshot;
  kind: DataKind;
}

export interface FundDataSource {
  readonly label: string;
  snapshot(): Promise<FundRead>;
}
