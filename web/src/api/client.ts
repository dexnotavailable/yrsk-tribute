/*
  What the site can ask the backend, one method per call in docs/api.md
  plus the Wave 2 survey, link attribution, OAuth, and staff backend RPCs.

  Two backs answer this interface: supabase.ts (the real Supabase project) and
  standin.ts (a pretend backend in the browser, for building and checking
  screens without touching the hosted project). index.ts picks one.
*/
import type {
  AuthProviders,
  CheckInResult,
  ClaimCouponResult,
  ClassifyBankTxInput,
  Coupon,
  CreateOrderInput,
  FundStatus,
  Hall,
  LinkEventType,
  LoginInput,
  OAuthProvider,
  Order,
  PaymentCheck,
  Progress,
  RecordLinkEventResult,
  RegisterInput,
  ResolvePaymentInput,
  ResolvePaymentResult,
  SearchTicketResult,
  SeatState,
  ServerTime,
  StaffBankTx,
  StaffCreateLinkInput,
  StaffLink,
  StaffPayment,
  StaffStats,
  StaffSurveySummary,
  StaffUpdateLinkPatch,
  SubmitSurveyInput,
  SubmitSurveyResult,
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

  /** Live Supabase `/auth/v1/settings` external provider flags (all enabled in stand-in). */
  getEnabledAuthProviders(): Promise<AuthProviders>;
  /** OAuth sign-in via Supabase (`google`, `discord`, `facebook`). In stand-in, signs in immediately. */
  signInWithOAuth(provider: OAuthProvider, redirectPath?: string): Promise<User | void>;
  /** Google Identity Services sign-in via Supabase `signInWithIdToken({ provider: 'google', token, nonce })`. */
  signInWithGoogleIdToken(idToken: string, rawNonce: string): Promise<User>;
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

  // --- Survey, Coupons & Opaque Link Attribution ---
  /** `record_link_event(p_code, p_visitor_id, p_event_type)` */
  recordLinkEvent(code: string, visitorId: string, eventType: LinkEventType): Promise<RecordLinkEventResult>;
  /** `submit_survey(p_answers, p_visitor_id, p_link_code?, p_survey_version?)` */
  submitSurvey(input: SubmitSurveyInput): Promise<SubmitSurveyResult>;
  /** `claim_survey_coupon(p_response_id, p_visitor_id)` */
  claimSurveyCoupon(responseId: string, visitorId: string): Promise<ClaimCouponResult>;
  /** `my_coupons()` */
  myCoupons(): Promise<Coupon[]>;

  // --- Staff Backend (/staff/*) ---
  /** `staff_list_links(p_include_archived?)` — marketing, admin */
  staffListLinks(includeArchived?: boolean): Promise<StaffLink[]>;
  /** `staff_create_link(p_custom_code?, p_label?, p_target_path?)` — marketing, admin */
  staffCreateLink(input?: StaffCreateLinkInput): Promise<StaffLink>;
  /** `staff_claim_link(p_code)` — marketing, admin */
  staffClaimLink(code: string): Promise<StaffLink>;
  /** `staff_update_link(p_code, p_post_url?, p_label?, p_platform?, p_archived?)` — marketing, admin */
  staffUpdateLink(code: string, patch: StaffUpdateLinkPatch): Promise<StaffLink>;
  /** `staff_survey_summary(p_survey_version?)` — marketing, admin */
  staffSurveySummary(surveyVersion?: string): Promise<StaffSurveySummary>;
  /** `stats()` — admin, stats */
  stats(): Promise<StaffStats>;
  /** `fund_status(p_limit?)` — admin, stats */
  fundStatus(limit?: number): Promise<FundStatus>;
  /** `staff_orders(p_status?, p_q?)` — admin */
  staffOrders(status?: string | null, q?: string | null): Promise<Order[]>;
  /** `staff_payments(p_status?)` — admin */
  staffPayments(status?: string): Promise<StaffPayment[]>;
  /** `resolve_payment(p_payment_id, p_action, p_order_code?, p_note?)` — admin */
  resolvePayment(input: ResolvePaymentInput): Promise<ResolvePaymentResult>;
  /** `staff_bank_transactions(p_category?, p_only_unreviewed?)` — admin */
  staffBankTransactions(category?: string | null, onlyUnreviewed?: boolean): Promise<StaffBankTx[]>;
  /** `classify_bank_tx(p_tx_id, p_category, p_note?, p_display_note?)` — admin */
  classifyBankTx(input: ClassifyBankTxInput): Promise<StaffBankTx>;
  /** `check_in(p_code?, p_ticket_id?)` — door, admin */
  checkIn(input: { code?: string; ticketId?: number }): Promise<CheckInResult>;
  /** `search_tickets(p_q)` — door, admin */
  searchTickets(q: string): Promise<SearchTicketResult[]>;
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
