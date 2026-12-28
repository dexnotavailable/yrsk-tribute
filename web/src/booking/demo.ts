/*
  PREVIEW ONLY. Jumps straight to one standing-show booking step against the
  in-browser stand-in, never the real server:

      /dat-ve?demo=details | tier | pay | expired | done
*/
import { isStandIn } from '../api';
import { setStandInHoldSeconds } from '../api/standin';
import { getBooking, placeOrder, saveDetails, setCount, signUp, testPay } from './store';

type Demo = 'details' | 'tier' | 'pay' | 'expired' | 'done';
const STOPS: Demo[] = ['details', 'tier', 'pay', 'expired', 'done'];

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

  if (wanted === 'expired') setStandInHoldSeconds(4);
  const placed = await placeOrder();
  if (wanted === 'expired') setStandInHoldSeconds(null);
  if (!placed || wanted === 'pay' || wanted === 'expired') return;

  await testPay();
}
