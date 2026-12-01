/*
  Everything the booking steps know and can do, in one place.

  The five steps (your details, tier, seats, pay, done) are only pictures of
  this state. They read it with `useBooking()` and change it through the
  functions below. No step talks to the server by itself.

  Rules this file keeps (docs/lanes/web.md, "The bar to clear"):
  - A pressed button cannot be pressed twice: while `busy` is set, the same
    action is ignored.
  - A failed request never looks like a success: every failure lands in
    `failure` with the server's code, and the step stays where it was.
  - Counts and countdowns use the server's clock, not the phone's.
  - While the seats step is open the map follows the backend live
    (`api.watchSeats`), seat by seat, and stops when the step closes.
*/
import { useSyncExternalStore } from 'react';
import {
  api,
  isApiError,
  type ApiErrorCode,
  type Buyer,
  type Hall,
  type Order,
  type OrderItemInput,
  type Seat,
  type SeatState,
  type Tier,
  type User,
} from '../api';
import { refreshSession } from '../state/session';

/** `login` comes before the path. The other five are the stops on it, in order. */
export type StepId = 'login' | 'details' | 'tier' | 'seats' | 'pay' | 'done';
export const PATH: readonly StepId[] = ['details', 'tier', 'seats', 'pay', 'done'];

/** What is being waited for right now. */
export type Busy = 'start' | 'login' | 'register' | 'hall' | 'order' | 'test-pay' | 'cancel';

/** A request that failed. The step shows its own words for `code`. */
export type Failure = {
  during: Busy;
  code: ApiErrorCode;
  /** Extra facts from the server, e.g. `seats` for seat_taken, `max` for too_many_seats. */
  details: Record<string, unknown>;
};

export type BookingState = {
  /** False until the first load has finished: who is logged in, the tiers, the server's clock. */
  loaded: boolean;
  step: StepId;
  user: User | null;
  tiers: Tier[];
  /** Loaded when the seats step opens, and again after a seat error. */
  hall: Hall | null;
  /** The server's time minus this device's time, in milliseconds. */
  clockOffsetMs: number;
  /** The server says it is in preview mode (test payments work, nothing is real). */
  preview: boolean;
  /** One name, phone and email for the whole order. */
  buyer: Buyer;
  /** How many tickets of each tier, by tier id. */
  counts: Record<string, number>;
  /** Chosen seats, in the order they were picked. */
  seatIds: string[];
  /** The order, from the moment "pay" is pressed. */
  order: Order | null;
  busy: Busy | null;
  failure: Failure | null;
};

/** The server allows up to this many seats in one order (docs/api.md, POST /orders). */
export const MAX_SEATS = 10;
/** The pay step asks about the order this often while waiting for the money (docs/api.md, "Waiting for the payment"). */
const POLL_MS = 3000;
/** ...and nudges the payment check this often (docs/api.md, "request_payment_check()"). */
const NUDGE_MS = 5000;
/** How often the seats step looks for holds that have run out (docs/api.md, "The seat map, live"). */
const EXPIRY_SWEEP_MS = 5000;
const SAVED_KEY = 'yrsk.booking.v1';
const SOURCE_KEY = 'yrsk.from';

const EMPTY_BUYER: Buyer = { name: '', phone: '', email: '' };

function readSaved(): Pick<BookingState, 'buyer' | 'counts' | 'seatIds'> {
  try {
    const raw = sessionStorage.getItem(SAVED_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BookingState>;
      return {
        buyer: { ...EMPTY_BUYER, ...saved.buyer },
        counts: saved.counts ?? {},
        seatIds: Array.isArray(saved.seatIds) ? saved.seatIds : [],
      };
    }
  } catch {
    // nothing saved, or storage refused
  }
  return { buyer: EMPTY_BUYER, counts: {}, seatIds: [] };
}

let state: BookingState = {
  loaded: false,
  step: 'login',
  user: null,
  tiers: [],
  hall: null,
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
    sessionStorage.setItem(SAVED_KEY, JSON.stringify({ buyer: state.buyer, counts: state.counts, seatIds: state.seatIds }));
  } catch {
    // storage refused: choices last until the page is closed
  }
  syncSeatWatch();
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

// --- Things worked out from the state -----------------------------------------

export function ticketCount(s: BookingState = state): number {
  return Object.values(s.counts).reduce((sum, n) => sum + n, 0);
}

export function totalVnd(s: BookingState = state): number {
  return s.tiers.reduce((sum, tier) => sum + (s.counts[tier.id] ?? 0) * tier.priceVnd, 0);
}

/** The server's time right now, in milliseconds. Use this for every countdown. */
export function serverNow(s: BookingState = state): number {
  return Date.now() + s.clockOffsetMs;
}

/**
 * Which tier each chosen seat is bought at. Any tier works with any seat, so
 * seats take tiers in the order they were picked: VIP tickets first, then the
 * rest in the order the tier cards are shown.
 */
export function assignTiers(s: BookingState = state): OrderItemInput[] {
  const pool: string[] = [];
  const ordered = [...s.tiers].sort((a, b) => Number(b.vip) - Number(a.vip));
  for (const tier of ordered) {
    for (let i = 0; i < (s.counts[tier.id] ?? 0); i += 1) pool.push(tier.id);
  }
  return s.seatIds.slice(0, pool.length).map((seatId, i) => ({ seatId, tierId: pool[i] as string }));
}

/** How many more of this tier can be added right now. */
export function roomLeft(tier: Tier, s: BookingState = state): number {
  if (tier.status !== 'on_sale') return 0;
  const mine = s.counts[tier.id] ?? 0;
  const byOrder = MAX_SEATS - ticketCount(s);
  const byTier = tier.left === null ? Infinity : tier.left - mine;
  return Math.max(0, Math.min(byOrder, byTier));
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
    case 'seats':
      return canGoTo('tier', s) && ticketCount(s) > 0;
    case 'pay':
      return s.order !== null && (s.order.status === 'held' || s.order.status === 'expired');
    case 'done':
      return false;
  }
}

// --- Starting -------------------------------------------------------------------

let starting: Promise<void> | null = null;

/** Load who is logged in, the tiers and the server's clock, and pick the first step. Safe to call again. */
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
          if (!isApiError(error, 'login_needed')) throw error; // the login ran out: start logged out
        }
      }

      // Came back in the middle of paying (a reload, a trip to the banking app)? Pick it up again.
      let order: Order | null = null;
      if (user) {
        const orders = await api.myOrders();
        order = orders.find((candidate) => candidate.status === 'held') ?? null;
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
        preview: clock.preview,
        clockOffsetMs: Date.parse(clock.now) - Date.now(),
        buyer,
        counts: pruneCounts(state.counts, tiers),
        order,
        step: order ? 'pay' : firstStep(user, buyer),
      });
      if (order) {
        set({ seatIds: order.tickets.map((ticket) => ticket.seat.id) });
        watchOrder();
      }
    } catch (error) {
      starting = null; // let "try again" work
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

// --- Logging in -------------------------------------------------------------------

async function enter(kind: 'login' | 'register', email: string, password: string): Promise<boolean> {
  if (state.busy) return false;
  set({ busy: kind, failure: null });
  try {
    const user = kind === 'login' ? await api.login({ email, password }) : await api.register({ email, password });
    const buyer: Buyer = {
      name: state.buyer.name || user.name || '',
      phone: state.buyer.phone || user.phone || '',
      email: user.email,
    };
    set({ busy: null, user, buyer, step: firstStep(user, buyer) });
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

// --- Moving between steps -----------------------------------------------------------

/** Go to a step, if the visitor has done what it needs. Returns whether it moved. */
export function goTo(step: StepId): boolean {
  if (state.busy || !canGoTo(step)) return false;
  // Leaving the pay step for an earlier one: give the held seats back first,
  // so there is never a waiting order the visitor cannot see.
  if (state.step === 'pay' && state.order && step !== 'pay') {
    void cancelOrder(step);
    return true;
  }
  set({ step, failure: null });
  if (step === 'seats') void refreshHall();
  return true;
}

/** Step 1. The name may be a nickname; it is only used at check-in. */
export function saveDetails(buyer: Buyer): boolean {
  const tidy: Buyer = { name: buyer.name.trim(), phone: buyer.phone.trim(), email: buyer.email.trim() };
  if (!buyerComplete(tidy)) return false;
  set({ buyer: tidy, step: 'tier', failure: null });
  return true;
}

/** Step 2. Sets how many tickets of one tier, within what is left and the 10-seat limit. */
export function setCount(tierId: string, wanted: number): void {
  const tier = state.tiers.find((candidate) => candidate.id === tierId);
  if (!tier) return;
  const current = state.counts[tierId] ?? 0;
  const max = current + roomLeft(tier);
  const next = Math.max(0, Math.min(Math.floor(wanted), max));
  if (next === current) return;
  const counts = { ...state.counts, [tierId]: next };
  if (next === 0) delete counts[tierId];
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  // Fewer tickets than seats picked: let go of the seats picked last.
  set({ counts, seatIds: state.seatIds.slice(0, total), failure: null });
}

// --- Seats ----------------------------------------------------------------------------

let hallRequest = 0;

/** Fetch the seat map again. Seats that have been taken meanwhile are dropped from the choice. */
export async function refreshHall(): Promise<void> {
  const request = (hallRequest += 1);
  const quiet = state.hall !== null;
  if (!quiet && !state.busy) set({ busy: 'hall' });
  try {
    const fetched = await api.hall();
    if (request !== hallRequest) return; // a newer answer is on its way
    const hall: Hall = { ...fetched, seats: fetched.seats.map((seat) => withExpiredHold(seat)) };
    const free = new Set(hall.seats.filter((seat) => seat.state === 'free').map((seat) => seat.id));
    const kept = state.seatIds.filter((id) => free.has(id));
    const lost = state.seatIds.filter((id) => !free.has(id));
    set({
      hall,
      seatIds: kept,
      busy: state.busy === 'hall' ? null : state.busy,
      // Someone else took a seat the visitor had picked: say so, do not just make it vanish.
      ...(lost.length > 0 && !state.failure ? { failure: { during: 'order' as Busy, code: 'seat_taken' as ApiErrorCode, details: { seats: lost } } } : {}),
    });
  } catch (error) {
    if (request !== hallRequest) return;
    set({ busy: state.busy === 'hall' ? null : state.busy, failure: fail('hall', error) });
  }
}

/** "Treat a held seat whose hold has passed as free": the backend frees it within a minute. */
function withExpiredHold(seat: Seat, now: number = serverNow()): Seat {
  if (seat.state !== 'held' || seat.holdExpiresAt === null || Date.parse(seat.holdExpiresAt) > now) return seat;
  return { ...seat, state: 'free', holdExpiresAt: null };
}

/**
 * One seat changed on the backend: update it in place on the map, without
 * fetching the whole hall. The live feed does not know whose seat it is, so a
 * seat already shown as `mine` stays `mine` while it is held or sold.
 */
function applySeatChange(seatId: string, incoming: SeatState, holdExpiresAt: string | null): void {
  const hall = state.hall;
  if (!hall) return;
  const index = hall.seats.findIndex((seat) => seat.id === seatId);
  const current = hall.seats[index];
  if (!current) return;
  const keepMine = current.state === 'mine' && (incoming === 'held' || incoming === 'sold' || incoming === 'mine');
  const next = withExpiredHold({ ...current, state: keepMine ? 'mine' : incoming, holdExpiresAt });
  if (next.state === current.state && next.holdExpiresAt === current.holdExpiresAt) return;
  const seats = hall.seats.slice();
  seats[index] = next;
  const lost = next.state !== 'free' && state.seatIds.includes(seatId);
  set({
    hall: { ...hall, seats },
    ...(lost
      ? {
          seatIds: state.seatIds.filter((id) => id !== seatId),
          // Someone else took a seat the visitor had picked: say so, do not just make it vanish.
          ...(!state.failure ? { failure: { during: 'order' as Busy, code: 'seat_taken' as ApiErrorCode, details: { seats: [seatId] } } } : {}),
        }
      : {}),
  });
}

let stopSeatFeed: (() => void) | null = null;
let expiryTimer: ReturnType<typeof setInterval> | null = null;

/** Follow the seat map live exactly while the seats step is open. Called on every change of state. */
function syncSeatWatch(): void {
  const wanted = state.step === 'seats' && typeof window !== 'undefined';
  if (wanted && !stopSeatFeed) {
    stopSeatFeed = api.watchSeats(applySeatChange);
    expiryTimer = setInterval(() => {
      const hall = state.hall;
      if (!hall) return;
      const now = serverNow();
      const seats = hall.seats.map((seat) => withExpiredHold(seat, now));
      if (seats.some((seat, i) => seat !== hall.seats[i])) set({ hall: { ...hall, seats } });
    }, EXPIRY_SWEEP_MS);
  } else if (!wanted && stopSeatFeed) {
    const stop = stopSeatFeed;
    stopSeatFeed = null;
    if (expiryTimer !== null) clearInterval(expiryTimer);
    expiryTimer = null;
    stop();
  }
}

/**
 * Step 3. Tap a free seat to take it, tap it again to let it go. With every
 * ticket already seated, a new tap moves the seat that was picked first.
 */
export function toggleSeat(seatId: string): void {
  const seat = state.hall?.seats.find((candidate) => candidate.id === seatId);
  if (!seat) return;
  if (state.seatIds.includes(seatId)) {
    set({ seatIds: state.seatIds.filter((id) => id !== seatId), failure: null });
    return;
  }
  if (seat.state !== 'free') return; // taken, or already yours from an earlier order
  const wanted = ticketCount();
  if (wanted === 0) return;
  const kept = state.seatIds.length >= wanted ? state.seatIds.slice(state.seatIds.length - wanted + 1) : state.seatIds;
  set({ seatIds: [...kept, seatId], failure: null });
}

// --- Paying ---------------------------------------------------------------------------

function trackingSource(): string | undefined {
  try {
    return sessionStorage.getItem(SOURCE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** "Pay" on the seats step: holds the seats for 15 minutes and opens the pay step. */
export async function placeOrder(): Promise<boolean> {
  if (state.busy) return false;
  const items = assignTiers();
  if (items.length === 0 || items.length !== ticketCount()) return false;
  set({ busy: 'order', failure: null });
  try {
    const order = await api.createOrder({ buyer: state.buyer, items, source: trackingSource() });
    set({ busy: null, order, step: 'pay' });
    watchOrder();
    return true;
  } catch (error) {
    const failure = fail('order', error);
    set({ busy: null, failure });
    if (failure.code === 'seat_taken' || failure.code === 'seat_blocked') {
      // Someone was quicker. Drop those seats and show the map as it is now.
      const gone = new Set(Array.isArray(failure.details.seats) ? (failure.details.seats as string[]) : []);
      set({ seatIds: state.seatIds.filter((id) => !gone.has(id)) });
      await refreshHall();
      set({ failure }); // refreshHall clears nothing, but keep the reason on screen
    } else if (failure.code === 'tier_sold_out' || failure.code === 'tier_not_on_sale') {
      try {
        const tiers = await api.tiers();
        set({ tiers, counts: pruneCounts(state.counts, tiers), step: 'tier', failure });
      } catch {
        set({ step: 'tier', failure });
      }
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

/**
 * While the order is held: ask about it every 3 seconds, and nudge the
 * payment check every 5, until it is paid, expired or cancelled.
 */
function watchOrder(): void {
  stopWatching();
  if (typeof window === 'undefined') return;
  pollTimer = window.setInterval(() => void checkOrder(), POLL_MS);
  nudgeTimer = window.setInterval(() => void nudgePaymentCheck(), NUDGE_MS);
}

/** "It is cheap and safe": its answer only makes the green tick come sooner, so neither answer nor failure is shown. */
async function nudgePaymentCheck(): Promise<void> {
  if (state.order?.status !== 'held') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  try {
    await api.requestPaymentCheck();
  } catch {
    // The order watch carries on regardless.
  }
}

/** One look at the order. Also called when the tab comes back to the front. */
export async function checkOrder(): Promise<void> {
  const code = state.order?.code;
  if (!code || state.order?.status !== 'held') {
    stopWatching();
    return;
  }
  if (typeof document !== 'undefined' && document.hidden) return;
  try {
    const order = await api.getOrder(code);
    if (state.order?.code !== code) return; // the visitor moved on meanwhile
    applyOrder(order);
  } catch {
    // A missed look is not a failure: the next one is 3 seconds away, and the
    // pay step still shows what to transfer.
  }
}

function applyOrder(order: Order): void {
  if (order.status === 'paid') {
    stopWatching();
    set({ order, step: 'done', busy: null, failure: null, counts: {}, seatIds: [] });
    void refreshSession();
  } else if (order.status === 'held') {
    set({ order });
  } else {
    // expired or cancelled: the pay step says so and offers the way back
    stopWatching();
    set({ order });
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

/** Give the seats back and return to the seat map (or to an earlier step, when asked). */
export async function cancelOrder(then: StepId = 'seats'): Promise<void> {
  const order = state.order;
  if (!order || state.busy) return;
  set({ busy: 'cancel', failure: null });
  try {
    if (order.status === 'held') await api.cancelOrder(order.code);
    stopWatching();
    set({ busy: null, order: null, step: canGoTo(then, { ...state, order: null }) ? then : 'seats' });
    void refreshHall();
  } catch (error) {
    if (isApiError(error, 'order_not_held')) {
      // It was paid or ran out in the meantime: look again rather than guess.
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
  set({ order: null, counts: {}, seatIds: [], failure: null, step: firstStep(state.user, state.buyer) });
  void api.tiers().then((tiers) => set({ tiers }), () => undefined);
}

/** Hide the current failure once the visitor has seen it. */
export function dismissFailure(): void {
  if (state.failure) set({ failure: null });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkOrder();
  });
}

// Logged out, or logged in, somewhere other than the booking steps (the log-in
// page, another tab): what this file knows about the visitor is stale. Start again.
api.subscribeAuth(() => {
  if (state.busy === 'login' || state.busy === 'register') return; // our own doing, handled in enter()
  const loggedIn = api.isLoggedIn();
  if (loggedIn === (state.user !== null)) return;
  stopWatching();
  starting = null;
  if (!loggedIn) {
    set({ user: null, order: null, hall: null, seatIds: [], step: 'login', failure: null, busy: null });
  } else if (state.loaded) {
    void startBooking();
  }
});
