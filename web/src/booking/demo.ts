/*
  PREVIEW ONLY. Jumps straight to one booking step, so a step can be looked at
  without clicking through the ones before it. Works only against the
  in-browser stand-in, never the real server.

      /dat-ve?demo=details | tier | seats | pay | expired | done

  It makes a throwaway account, fills in the details, puts two Early Bird
  tickets and one VIP in the basket, picks three free seats, and stops at the
  step that was asked for. `expired` shortens the seat hold to a few seconds
  so the "time ran out" screen can be seen.
*/
import { isStandIn } from '../api';
import { setStandInHoldSeconds } from '../api/standin';
import { getBooking, goTo, placeOrder, refreshHall, saveDetails, setCount, signUp, testPay, toggleSeat } from './store';

type Demo = 'details' | 'tier' | 'seats' | 'pay' | 'expired' | 'done';
const STOPS: Demo[] = ['details', 'tier', 'seats', 'pay', 'expired', 'done'];

export async function runDemoFromUrl(): Promise<void> {
  if (!isStandIn) return;
  const wanted = new URLSearchParams(location.search).get('demo') as Demo | null;
  if (!wanted || !STOPS.includes(wanted)) return;

  if (!getBooking().user) {
    const ok = await signUp(`demo-${Date.now()}@example.test`, 'demo-password');
    if (!ok) return;
  }
  if (wanted === 'details') return;

  saveDetails({ name: 'Bạn Xem Trước', phone: '0912345678', email: getBooking().user?.email ?? 'demo@example.test' });
  const onSale = getBooking().tiers.filter((tier) => tier.status === 'on_sale');
  const vip = onSale.find((tier) => tier.vip);
  const plain = onSale.find((tier) => !tier.vip);
  if (plain) setCount(plain.id, 2);
  if (vip) setCount(vip.id, 1);
  if (wanted === 'tier') return;

  goTo('seats');
  await refreshHall();
  if (wanted === 'seats') return;

  const free = (getBooking().hall?.seats ?? []).filter((seat) => seat.state === 'free' && seat.row === 'F').slice(4, 7);
  free.forEach((seat) => toggleSeat(seat.id));
  if (wanted === 'expired') setStandInHoldSeconds(4);
  const placed = await placeOrder();
  if (wanted === 'expired') setStandInHoldSeconds(null);
  if (!placed || wanted === 'pay' || wanted === 'expired') return;

  await testPay();
}
