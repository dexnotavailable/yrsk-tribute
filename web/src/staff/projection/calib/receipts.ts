import type { ProjectionReceipts } from '../../../api/types';
import { dayIndex, isoFromIndex } from '../model/calendar';
import { finishedDays, observedTickets, type ActualPoint } from './nowcast';

export function matchedHistory(
  receipts: ProjectionReceipts | null,
  launchDate: string,
  asOf: string,
  showDay: number,
): { salesOpen: boolean; actual: ActualPoint[] } {
  const unknown = { salesOpen: false, actual: [] };
  const today = dayIndex(asOf, launchDate);
  if (!receipts || receipts.preview || !Number.isFinite(today) || today < 0) return unknown;

  const rows = [...receipts.byDay].sort((left, right) => left.day.localeCompare(right.day));
  const points = observedTickets(rows, launchDate, today, receipts.preview);
  if (!points.length) return unknown;
  let cash = 0;
  for (const [index, point] of points.entries()) {
    const row = rows[index]!;
    if (row.day !== isoFromIndex(point.day, launchDate) || row.day === rows[index - 1]?.day
      || !Number.isSafeInteger(row.matchedVnd) || row.matchedVnd < 0
      || !Number.isSafeInteger(row.paidTickets) || row.paidTickets < 0) return unknown;
    cash += row.matchedVnd;
    point.cumCashVnd = cash;
  }
  if (cash === 0) return unknown;
  if (points[0]!.day > 0) points.unshift({ day: 0, cumTickets: 0, cumCashVnd: 0 });
  return { salesOpen: true, actual: finishedDays(points, today, showDay) };
}
