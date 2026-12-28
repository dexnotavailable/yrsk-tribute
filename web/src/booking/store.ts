/*
  Everything the standing-show booking steps know and can do, in one place.

  The four steps (your details, choose tickets, pay, done) are pure views of
  this state. No seat selection step (standing show, max 300 capacity).

  Rules this file keeps:
  - A pressed button cannot be pressed twice while `busy` is set.
  - A failed request never looks like a success: every failure lands in
    `failure` with the server's code, and the step stays where it was.
  - Counts, countdowns, and coupon eligibility use the server's clock.
  - Exact integer VND breakdown (base price, Early Bird shared-pool discount,
    single-ticket Wave 2 survey coupon capped at 150,000 VND with NO 1,000đ
    rounding) matches `public.place_order()` 1:1.
*/
import { useSyncExternalStore } from 'react';
import {
  api,
  isApiError,
  type ApiErrorCode,
  type Buyer,
  type Coupon,
  type Order,
  type OrderItemInput,
  type Tier,
  type User,
} from '../api';
import { refreshSession } from '../state/session';

/** `login` comes before the path. The four steps on the path, in order. */
export type StepId = 'login' | 'details' | 'tier' | 'pay' | 'done';
export const PATH: readonly StepId[] = ['details', 'tier', 'pay', 'done'];

/** What is being waited for right now. */
export type Busy = 'start' | 'login' | 'register' | 'order' | 'test-pay' | 'cancel';

/** A request that failed. The step shows its own words for `code`. */
export type Failure = {
  during: Busy;
  code: ApiErrorCode;
  /** Extra facts from the server, e.g. `max` for too_many_seats, `left` for tier_sold_out. */
  details: Record<string, unknown>;
};

export type CheckoutEstimate = {
  ticketCount: number;
  subtotalVnd: number;
  ebCount: number;
  ebDiscountVnd: number;
  couponDiscountVnd: number;
  couponCode: string | null;
  couponPct: number | null;
  totalVnd: number;
};

export type BookingState = {
  /** False until the first load has finished: who is logged in, the tiers, the server's clock. */
  loaded: boolean;
  step: StepId;
  user: User | null;
  tiers: Tier[];
  coupons: Coupon[];
  /** Whether to auto-apply the account's eligible Wave 2 survey coupon on checkout. */
  useCoupon: boolean;
  /** Standing show metadata returned by server_time() / list_tiers(). */
  standingMode: boolean;
  standingCapacity: number | null;
  standingLeft: number | null;
  ebPoolCap: number | null;
  ebPoolLeft: number | null;
  ebEndsAt: string | null;
  couponMaxDiscountVnd: number;
  /** The server's time minus this device's time, in milliseconds. */
  clockOffsetMs: number;
  /** The server says it is in preview mode (test payments work, nothing is real). */
  preview: boolean;
  /** One name, phone and email for the whole order. */
  buyer: Buyer;
  /** How many tickets of each tier, by tier id. */
  counts: Record<string, number>;
  /** The order, from the moment "pay" is pressed. */
  order: Order | null;
  busy: Busy | null;
  failure: Failure | null;
};

/** The server allows up to this many tickets in one order. */
export const MAX_TICKETS = 10;
export const MAX_SEATS = MAX_TICKETS;
const POLL_MS = 3000;
const NUDGE_MS = 5000;
const SAVED_KEY = 'yrsk.booking.v2';
const SOURCE_KEY = 'yrsk.from';

const EMPTY_BUYER: Buyer = { name: '', phone: '', email: '' };

function readSaved(): Pick<BookingState, 'buyer' | 'counts'> {
  try {
    const raw = sessionStorage.getItem(SAVED_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BookingState>;
      return {
        buyer: { ...EMPTY_BUYER, ...saved.buyer },
        counts: saved.counts ?? {},
      };
    }
  } catch {
    // nothing saved, or storage refused
  }
  return { buyer: EMPTY_BUYER, counts: {} };
}

let state: BookingState = {
  loaded: false,
  step: 'login',
  user: null,
  tiers: [],
  coupons: [],
  useCoupon: true,
  standingMode: true,
  standingCapacity: null,
  standingLeft: null,
  ebPoolCap: null,
  ebPoolLeft: null,
  ebEndsAt: null,
  couponMaxDiscountVnd: 150000,
  clockOffsetMs: 0,
  preview: false,
  ...readSaved(),
  order: null,
  busy: null,
  failure: null,
};

const listeners = new Set<() => void>();

function set(patch: Partial<BookingState>): void {
  state = { ...state, ...patch };
  try {
    sessionStorage.setItem(SAVED_KEY, JSON.stringify({ buyer: state.buyer, counts: state.counts }));
  } catch {
    // storage refused: choices last until the page is closed
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBooking(): BookingState {
  return state;
}

export function useBooking(): BookingState {
  return useSyncExternalStore(subscribe, getBooking, getBooking);
}

function fail(during: Busy, error: unknown): Failure {
  if (isApiError(error)) return { during, code: error.code, details: error.details };
  return { during, code: 'bad_response', details: {} };
}

// --- Derived calculations ------------------------------------------------------

export function ticketCount(s: BookingState = state): number {
  return Object.values(s.counts).reduce((sum, n) => sum + n, 0);
}

function isWave2Coupon(c: Coupon): boolean {
  return c.source === 'wave2_survey' || c.source === 'survey:wave2';
}

/** The account's best eligible Wave 2 survey coupon right now (if any). */
export function activeSurveyCoupon(s: BookingState = state): Coupon | null {
  const candidates = s.coupons
    .filter((c) => isWave2Coupon(c) && c.status === 'active' && c.eligibleNow !== false)
    .sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0));
  return candidates[0] ?? null;
}

/** Any Wave 2 coupon on the account (even if expired or used), for showing status copy. */
export function anySurveyCoupon(s: BookingState = state): Coupon | null {
  return s.coupons.find((c) => isWave2Coupon(c)) ?? null;
}

/**
 * Exact client-side preview matching `public.place_order()`:
 * 1. Allocates shared EB pool + per-tier EB sub-cap highest-value tier first.
 * 2. Applies 1-ticket Wave 2 survey coupon to the single highest-priced eligible
 *    ticket (tierKind !== 'merch'), capped at maxDiscountVnd (150,000 VND), with
 *    exact integer đồng (NO 1,000đ rounding).
 */
export function estimateCheckout(s: BookingState = state): CheckoutEstimate {
  const slots: { tier: Tier; basePrice: number; ebPrice: number | null; ebCap: number | null; isTicket: boolean }[] = [];
  for (const tier of s.tiers) {
    const qty = s.counts[tier.id] ?? 0;
    if (qty <= 0) continue;
    const basePrice = tier.basePriceVnd ?? tier.priceVnd;
    const ebPrice = tier.ebPriceVnd ?? null;
    const ebCap = tier.ebCap ?? null;
    const isTicket = tier.tierKind !== 'merch';
    for (let i = 0; i < qty; i += 1) {
      slots.push({ tier, basePrice, ebPrice, ebCap, isTicket });
    }
  }

  // Allocate shared EB slots highest base-price eligible tier first (matches SQL ORDER BY).
  slots.sort((a, b) => {
    const aEb = a.ebPrice !== null ? 1 : 0;
    const bEb = b.ebPrice !== null ? 1 : 0;
    if (bEb !== aEb) return bEb - aEb;
    return b.basePrice - a.basePrice;
  });

  const sharedEbOpen = s.ebPoolCap !== null && (s.ebEndsAt === null || serverNow(s) <= Date.parse(s.ebEndsAt));
  let ebPoolLeft = sharedEbOpen ? Math.max(0, s.ebPoolLeft ?? 0) : 0;
  const tierEbLeft = new Map<string, number>();
  for (const tier of s.tiers) {
    if (typeof tier.ebLeft === 'number') tierEbLeft.set(tier.id, tier.ebLeft);
  }

  let subtotalVnd = 0;
  let ebCount = 0;
  let ebDiscountVnd = 0;
  let highestEligibleTicketPrice = 0;

  for (const slot of slots) {
    subtotalVnd += slot.basePrice;
    const tEbLeft = tierEbLeft.get(slot.tier.id) ?? 0;
    const canEb =
      sharedEbOpen &&
      slot.ebPrice !== null &&
      ebPoolLeft > 0 &&
      (slot.ebCap === null || tEbLeft > 0);

    let unitPrice = slot.basePrice;
    if (canEb && slot.ebPrice !== null) {
      ebPoolLeft -= 1;
      if (slot.ebCap !== null) tierEbLeft.set(slot.tier.id, Math.max(0, tEbLeft - 1));
      ebCount += 1;
      unitPrice = slot.ebPrice;
      ebDiscountVnd += Math.max(0, slot.basePrice - slot.ebPrice);
    }

    if (slot.isTicket && unitPrice > highestEligibleTicketPrice) {
      highestEligibleTicketPrice = unitPrice;
    }
  }

  let couponDiscountVnd = 0;
  let couponCode: string | null = null;
  let couponPct: number | null = null;
  const coupon = s.useCoupon ? activeSurveyCoupon(s) : null;
  if (coupon && highestEligibleTicketPrice > 0) {
    const maxCap = coupon.maxDiscountVnd ?? s.couponMaxDiscountVnd ?? 150000;
    let raw = 0;
    if (typeof coupon.discountPct === 'number' && coupon.discountPct > 0) {
      raw = Math.round((highestEligibleTicketPrice * coupon.discountPct) / 100);
      couponPct = coupon.discountPct;
    } else if (typeof coupon.discountVnd === 'number' && coupon.discountVnd > 0) {
      raw = coupon.discountVnd;
    }
    couponDiscountVnd = Math.max(0, Math.min(raw, maxCap, highestEligibleTicketPrice));
    if (couponDiscountVnd > 0) couponCode = coupon.code;
  }

  return {
    ticketCount: slots.length,
    subtotalVnd,
    ebCount,
    ebDiscountVnd,
    couponDiscountVnd,
    couponCode,
    couponPct,
    totalVnd: Math.max(0, subtotalVnd - ebDiscountVnd - couponDiscountVnd),
  };
}

export function totalVnd(s: BookingState = state): number {
  return estimateCheckout(s).totalVnd;
}

/** The server's time right now, in milliseconds. Use this for every countdown. */
export function serverNow(s: BookingState = state): number {
  return Date.now() + s.clockOffsetMs;
}

/** How many more of this tier can be added right now. */
export function roomLeft(tier: Tier, s: BookingState = state): number {
  if (tier.status !== 'on_sale') return 0;
  const mine = s.counts[tier.id] ?? 0;
  const totalSelected = ticketCount(s);
  const byOrder = MAX_TICKETS - totalSelected;
  const byTier = tier.left === null ? Infinity : tier.left - mine;
  const selectedTickets = s.tiers.reduce(
    (sum, t) => sum + (t.tierKind === 'merch' ? 0 : (s.counts[t.id] ?? 0)),
    0,
  );
  const byStanding =
    tier.tierKind === 'merch' || s.standingLeft === null
      ? Infinity
      : s.standingLeft - selectedTickets;
  return Math.max(0, Math.min(byOrder, byTier, byStanding));
}

function buyerComplete(buyer: Buyer): boolean {
  return buyer.name.trim() !== '' && buyer.phone.trim() !== '' && buyer.email.trim() !== '';
}

/** Can the visitor move to this step from where things stand? */
export function canGoTo(step: StepId, s: BookingState = state): boolean {
  if (s.order?.status === 'paid') return step === 'done';
  switch (step) {
    case 'login':
      return s.user === null;
    case 'details':
      return s.user !== null;
    case 'tier':
      return s.user !== null && buyerComplete(s.buyer);
    case 'pay':
      return s.order !== null && (s.order.status === 'held' || s.order.status === 'expired');
    case 'done':
      return false;
  }
}

// --- Starting ------------------------------------------------------------------

let starting: Promise<void> | null = null;

async function fetchCouponsQuietly(): Promise<Coupon[]> {
  try {
    return await api.myCoupons();
  } catch {
    return [];
  }
}

function extractStandingMeta(
  clock: {
    standingMode?: boolean;
    standingCapacity?: number | null;
    standingLeft?: number | null;
    ebPoolCap?: number | null;
    ebPoolLeft?: number | null;
    ebEndsAt?: string | null;
    couponMaxDiscountVnd?: number | null;
  },
  tiers: Tier[],
) {
  const firstWithPool = tiers.find((t) => typeof t.ebPoolCap === 'number');
  return {
    standingMode: clock.standingMode ?? true,
    standingCapacity: clock.standingCapacity ?? null,
    standingLeft: clock.standingLeft ?? null,
    ebPoolCap: clock.ebPoolCap ?? firstWithPool?.ebPoolCap ?? null,
    ebPoolLeft: clock.ebPoolLeft ?? firstWithPool?.ebPoolLeft ?? null,
    ebEndsAt: clock.ebEndsAt ?? firstWithPool?.ebEndsAt ?? null,
    couponMaxDiscountVnd: clock.couponMaxDiscountVnd ?? 150000,
  };
}

/** Load who is logged in, the tiers, coupons and server clock, and pick the first step. */
export function startBooking(): Promise<void> {
  if (starting) return starting;
  set({ loaded: false, busy: 'start', failure: null });
  starting = (async () => {
    try {
      const [clock, tiers] = await Promise.all([api.serverTime(), api.tiers()]);
      let user: User | null = null;
      if (api.isLoggedIn()) {
        try {
          user = await api.me();
        } catch (error) {
          if (!isApiError(error, 'login_needed')) throw error;
        }
      }

      let order: Order | null = null;
      let coupons: Coupon[] = [];
      if (user) {
        const [orders, myCoupons] = await Promise.all([api.myOrders(), fetchCouponsQuietly()]);
        order = orders.find((candidate) => candidate.status === 'held') ?? null;
        coupons = myCoupons;
      }

      const buyer: Buyer = user
        ? {
            name: state.buyer.name || user.name || '',
            phone: state.buyer.phone || user.phone || '',
            email: state.buyer.email || user.email,
          }
        : state.buyer;

      set({
        loaded: true,
        busy: null,
        user,
        tiers,
        coupons,
        ...extractStandingMeta(clock, tiers),
        preview: clock.preview,
        clockOffsetMs: Date.parse(clock.now) - Date.now(),
        buyer,
        counts: pruneCounts(state.counts, tiers),
        order,
        step: order ? 'pay' : firstStep(user, buyer),
      });
      if (order) watchOrder();
    } catch (error) {
      starting = null;
      set({ loaded: true, busy: null, failure: fail('start', error) });
    }
  })();
  return starting;
}

/** Someone who has booked before skips the details step. */
function firstStep(user: User | null, buyer: Buyer): StepId {
  if (!user) return 'login';
  return user.name && user.phone && buyerComplete(buyer) ? 'tier' : 'details';
}

/** Drop counts for tiers that no longer exist or are no longer on sale. */
function pruneCounts(counts: Record<string, number>, tiers: Tier[]): Record<string, number> {
  const next: Record<string, number> = {};
  for (const tier of tiers) {
    const wanted = counts[tier.id] ?? 0;
    if (wanted > 0 && tier.status === 'on_sale') next[tier.id] = Math.min(wanted, tier.left ?? wanted);
  }
  return next;
}

async function refreshInventoryAndCoupons(): Promise<void> {
  try {
    const [clock, tiers, coupons] = await Promise.all([
      api.serverTime(),
      api.tiers(),
      state.user ? fetchCouponsQuietly() : Promise.resolve([]),
    ]);
    set({
      tiers,
      coupons,
      ...extractStandingMeta(clock, tiers),
      clockOffsetMs: Date.parse(clock.now) - Date.now(),
      counts: pruneCounts(state.counts, tiers),
    });
  } catch {
    // Keep prior view on transient network wobble.
  }
}

// --- Logging in ----------------------------------------------------------------

async function enter(kind: 'login' | 'register', email: string, password: string): Promise<boolean> {
  if (state.busy) return false;
  set({ busy: kind, failure: null });
  try {
    const user = kind === 'login' ? await api.login({ email, password }) : await api.register({ email, password });
    const coupons = await fetchCouponsQuietly();
    const buyer: Buyer = {
      name: state.buyer.name || user.name || '',
      phone: state.buyer.phone || user.phone || '',
      email: user.email,
    };
    set({ busy: null, user, coupons, buyer, step: firstStep(user, buyer) });
    void refreshSession();
    return true;
  } catch (error) {
    set({ busy: null, failure: fail(kind, error) });
    return false;
  }
}

export function logIn(email: string, password: string): Promise<boolean> {
  return enter('login', email, password);
}

export function signUp(email: string, password: string): Promise<boolean> {
  return enter('register', email, password);
}

// --- Moving between steps ------------------------------------------------------

/** Go to a step, if the visitor has done what it needs. Returns whether it moved. */
export function goTo(step: StepId): boolean {
  if (state.busy || !canGoTo(step)) return false;
  if (state.step === 'pay' && state.order && step !== 'pay') {
    void cancelOrder(step);
    return true;
  }
  set({ step, failure: null });
  return true;
}

/** Step 1. The name may be a nickname; it is only used at check-in. */
export function saveDetails(buyer: Buyer): boolean {
  const tidy: Buyer = { name: buyer.name.trim(), phone: buyer.phone.trim(), email: buyer.email.trim() };
  if (!buyerComplete(tidy)) return false;
  set({ buyer: tidy, step: 'tier', failure: null });
  return true;
}

/** Step 2. Sets how many tickets of one tier, within stock & 10-ticket order limit. */
export function setCount(tierId: string, wanted: number): void {
  const tier = state.tiers.find((candidate) => candidate.id === tierId);
  if (!tier) return;
  const current = state.counts[tierId] ?? 0;
  const max = current + roomLeft(tier);
  const next = Math.max(0, Math.min(Math.floor(wanted), max));
  if (next === current) return;
  const counts = { ...state.counts, [tierId]: next };
  if (next === 0) delete counts[tierId];
  set({ counts, failure: null });
}

export function setUseCoupon(useCoupon: boolean): void {
  set({ useCoupon, failure: null });
}

// --- Paying --------------------------------------------------------------------

function trackingSource(): string | undefined {
  try {
    return sessionStorage.getItem(SOURCE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function buildStandingItems(s: BookingState = state): OrderItemInput[] {
  const items: OrderItemInput[] = [];
  for (const tier of s.tiers) {
    const qty = s.counts[tier.id] ?? 0;
    if (qty > 0) items.push({ tierId: tier.id, quantity: qty });
  }
  return items;
}

/** "Thanh toán" on the tier step: holds the tickets for 15 minutes and opens the pay step. */
export async function placeOrder(): Promise<boolean> {
  if (state.busy) return false;
  const items = buildStandingItems();
  if (items.length === 0) return false;
  set({ busy: 'order', failure: null });
  try {
    const order = await api.createOrder({
      buyer: state.buyer,
      items,
      source: trackingSource(),
      useCoupon: state.useCoupon,
    });
    set({ busy: null, order, step: 'pay' });
    watchOrder();
    return true;
  } catch (error) {
    const failure = fail('order', error);
    set({ busy: null, failure });
    if (
      failure.code === 'tier_sold_out' ||
      failure.code === 'tier_not_on_sale' ||
      failure.code === 'coupon_expired' ||
      failure.code === 'coupon_unavailable'
    ) {
      await refreshInventoryAndCoupons();
      set({ step: 'tier', failure });
    } else if (failure.code === 'login_needed') {
      set({ user: null, step: 'login', failure });
    }
    return false;
  }
}

let pollTimer: number | null = null;
let nudgeTimer: number | null = null;

function stopWatching(): void {
  if (pollTimer !== null) window.clearInterval(pollTimer);
  if (nudgeTimer !== null) window.clearInterval(nudgeTimer);
  pollTimer = null;
  nudgeTimer = null;
}

function watchOrder(): void {
  stopWatching();
  if (typeof window === 'undefined') return;
  pollTimer = window.setInterval(() => void checkOrder(), POLL_MS);
  nudgeTimer = window.setInterval(() => void nudgePaymentCheck(), NUDGE_MS);
}

async function nudgePaymentCheck(): Promise<void> {
  if (state.order?.status !== 'held') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  try {
    await api.requestPaymentCheck();
  } catch {
    // The order watch carries on regardless.
  }
}

export async function checkOrder(): Promise<void> {
  const code = state.order?.code;
  if (!code || state.order?.status !== 'held') {
    stopWatching();
    return;
  }
  if (typeof document !== 'undefined' && document.hidden) return;
  try {
    const order = await api.getOrder(code);
    if (state.order?.code !== code) return;
    applyOrder(order);
  } catch {
    // Next check is 3 seconds away.
  }
}

function applyOrder(order: Order): void {
  if (order.status === 'paid') {
    stopWatching();
    set({ order, step: 'done', busy: null, failure: null, counts: {} });
    void refreshSession();
    void refreshInventoryAndCoupons();
  } else if (order.status === 'held') {
    set({ order });
  } else {
    stopWatching();
    set({ order });
    void refreshInventoryAndCoupons();
  }
}

/** Preview only: pretend the exact transfer arrived. */
export async function testPay(): Promise<void> {
  const code = state.order?.code;
  if (!code || state.busy) return;
  set({ busy: 'test-pay', failure: null });
  try {
    const order = await api.testPay(code);
    set({ busy: null });
    applyOrder(order);
  } catch (error) {
    set({ busy: null, failure: fail('test-pay', error) });
  }
}

/** Release the held tickets + reserved coupon and return to the tier picker. */
export async function cancelOrder(then: StepId = 'tier'): Promise<void> {
  const order = state.order;
  if (!order || state.busy) return;
  set({ busy: 'cancel', failure: null });
  try {
    if (order.status === 'held') await api.cancelOrder(order.code);
    stopWatching();
    set({ busy: null, order: null, step: canGoTo(then, { ...state, order: null }) ? then : 'tier' });
    await refreshInventoryAndCoupons();
  } catch (error) {
    if (isApiError(error, 'order_not_held')) {
      set({ busy: null });
      try {
        applyOrder(await api.getOrder(order.code));
      } catch {
        set({ failure: fail('cancel', error) });
      }
      return;
    }
    set({ busy: null, failure: fail('cancel', error) });
  }
}

/** After "done": clear the finished order so another booking can start. */
export function bookAgain(): void {
  stopWatching();
  set({ order: null, counts: {}, failure: null, step: firstStep(state.user, state.buyer) });
  void refreshInventoryAndCoupons();
}

export function dismissFailure(): void {
  if (state.failure) set({ failure: null });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkOrder();
  });
}

api.subscribeAuth(() => {
  if (state.busy === 'login' || state.busy === 'register') return;
  const loggedIn = api.isLoggedIn();
  if (loggedIn === (state.user !== null)) return;
  stopWatching();
  starting = null;
  if (!loggedIn) {
    set({ user: null, coupons: [], order: null, step: 'login', failure: null, busy: null });
  } else if (state.loaded) {
    void startBooking();
  }
});
