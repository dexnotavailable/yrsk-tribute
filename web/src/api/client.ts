/*
  What the site can ask the backend, one method per call in docs/api.md.

  Two backs answer this interface: supabase.ts (the real Supabase project) and
  standin.ts (a pretend backend in the browser, for building and checking
  screens without touching the hosted project). index.ts picks one. Every
  method gives back the useful thing already unwrapped (a Tier list, an
  Order...) or rejects with an ApiError.

  Logging in is the back's own business (Supabase keeps its session in the
  browser); the site only asks `isLoggedIn()` and listens with `subscribeAuth`.
*/
import type {
  CreateOrderInput,
  Hall,
  LoginInput,
  Order,
  PaymentCheck,
  Progress,
  RegisterInput,
  SeatState,
  ServerTime,
  Ticket,
  Tier,
  UpdateMeInput,
  User,
} from './types';

/** "The seat map, live": one seat changed. `holdExpiresAt` is null unless the seat is held. */
export type SeatChange = (seatId: string, state: SeatState, holdExpiresAt: string | null) => void;

export interface ApiClient {
  /** `server_time()`: the clock for countdowns, and whether preview is on. */
  serverTime(): Promise<ServerTime>;
  /** `list_tiers()` */
  tiers(): Promise<Tier[]>;
  /** `hall()`. Logged in, your own seats show as `mine`. */
  hall(): Promise<Hall>;
  /** `progress()` */
  progress(): Promise<Progress>;
  /**
   * "The seat map, live": calls `onChange` for every seat that changes after
   * this call. Falls back to asking `hall()` every 15 seconds while the live
   * connection is down. Returns the function that stops watching.
   */
  watchSeats(onChange: SeatChange): () => void;

  /** "Logging in", Register. Logged in at once, or `confirm_email` while Supabase wants the email confirmed. */
  register(input: RegisterInput): Promise<User>;
  /** "Logging in", Log in. */
  login(input: LoginInput): Promise<User>;
  /** "Logging in", Log out. Logged out here even if the call fails. */
  logout(): Promise<void>;
  /** Is there a login session in this browser right now? (It may still have run out on the backend.) */
  isLoggedIn(): boolean;
  /** Calls `listener` whenever the visitor logs in or out (here or in another tab). Returns the unsubscribe. */
  subscribeAuth(listener: () => void): () => void;
  /** `me()` */
  me(): Promise<User>;
  /** `update_me(p_name, p_phone)` */
  updateMe(patch: UpdateMeInput): Promise<User>;

  /** `place_order(p_buyer, p_items, p_source)`: holds the seats for 15 minutes. */
  createOrder(input: CreateOrderInput): Promise<Order>;
  /** `get_order(p_code)`. The pay page asks every 3 seconds while `held`. */
  getOrder(code: string): Promise<Order>;
  /** `cancel_order(p_code)` */
  cancelOrder(code: string): Promise<Order>;
  /** `test_pay(p_code)`, preview only. */
  testPay(code: string): Promise<Order>;
  /** `request_payment_check()`: the pay page's nudge, every 5 seconds while `held`. */
  requestPaymentCheck(): Promise<PaymentCheck>;
  /** `my_orders()`, newest first. */
  myOrders(): Promise<Order[]>;
  /** `my_tickets()` */
  myTickets(): Promise<Ticket[]>;
  /** `rename_ticket(p_ticket_id, p_holder_name)` */
  renameTicket(id: number, holderName: string): Promise<Ticket>;
}

/** A logged-in flag with listeners, for a back to keep its auth state in. */
export function createAuthFlag(initial: boolean) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: boolean): void {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
