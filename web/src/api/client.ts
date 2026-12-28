/*
  What the site can ask the backend, one method per call in docs/api.md
  plus the Wave 2 survey, link attribution, OAuth, and staff backend RPCs.

  Two backs answer this interface: supabase.ts (the real Supabase project) and
  standin.ts (a pretend backend in the browser, for building and checking
  screens without touching the hosted project). index.ts picks one.
*/
import type {
  AccountDetail,
  AccountListResult,
  AccountSummary,
  AdminTicket,
  AuthProviders,
  CheckInResult,
  ClaimCouponResult,
  ClassifyBankTxInput,
  Coupon,
  CreateOrderInput,
  DeleteProjectionSnapshotResult,
  FundStatus,
  Hall,
  LinkEventType,
  LoginInput,
  OAuthProvider,
  Order,
  PaymentCheck,
  Progress,
  ProjectionConfigRow,
  ProjectionInputs,
  ProjectionReceipts,
  ProjectionSnapshotRow,
  RecordLinkEventResult,
  RecordReferralEventResult,
  RegisterInput,
  ResolvePaymentInput,
  ResolvePaymentResult,
  Role,
  SaveProjectionSnapshotInput,
  SearchTicketResult,
  SeatState,
  ServerTime,
  SetSiteBannerInput,
  SiteBanner,
  StaffBankTx,
  StaffCreateLinkInput,
  StaffGrantTicketInput,
  StaffLink,
  StaffManageCouponInput,
  StaffPayment,
  StaffReferralStats,
  StaffResetSurveyInput,
  StaffResetSurveyResult,
  StaffSetSurveyQualityResult,
  StaffStats,
  StaffSurveySummary,
  StaffUpdateAccountInput,
  StaffUpdateLinkPatch,
  StaffUpdateTicketInput,
  SubmitSurveyInput,
  SubmitSurveyResult,
  SurveyQualityFilter,
  SurveyQualityStatus,
  SurveyReward,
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
  /** `record_referral_event(p_code, p_visitor_id, p_event_type)` */
  recordReferralEvent(code: string, visitorId: string, eventType: LinkEventType): Promise<RecordReferralEventResult>;
  /** `submit_survey(p_answers, p_visitor_id, p_link_code?, p_survey_version?, p_referrer_code?)` */
  submitSurvey(input: SubmitSurveyInput): Promise<SubmitSurveyResult>;
  /** `claim_survey_coupon(p_response_id, p_visitor_id)` */
  claimSurveyCoupon(responseId: string, visitorId: string): Promise<ClaimCouponResult>;
  /** `my_survey_reward()` — current user's account-bound Wave 2 discount & viral referral status */
  mySurveyReward(): Promise<SurveyReward>;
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
  /** `staff_referral_stats(p_limit?)` — marketing, admin */
  staffReferralStats(limit?: number): Promise<StaffReferralStats>;
  /** `staff_survey_summary(p_survey_version?, p_quality?)` — marketing, admin */
  staffSurveySummary(surveyVersion?: string, quality?: SurveyQualityFilter): Promise<StaffSurveySummary>;
  /** `staff_set_survey_quality(p_response_id, p_override)` — marketing, admin */
  staffSetSurveyQuality(responseId: string, override: SurveyQualityStatus | null): Promise<StaffSetSurveyQualityResult>;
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

  // --- Emergency Site Banner ---
  /** `site_banner()` — anon, authenticated (returns draft message for admins when disabled) */
  siteBanner(): Promise<SiteBanner>;
  /** `staff_set_banner(p_enabled, p_level?, p_message_vi?, p_message_en?)` — admin */
  staffSetBanner(input: SetSiteBannerInput): Promise<SiteBanner>;

  // --- Admin Account Ledger, Ticket & Coupon Ops ---
  /** `staff_list_accounts(p_q?, p_role?, p_limit?)` — admin */
  staffListAccounts(q?: string | null, role?: Role | null, limit?: number): Promise<AccountListResult>;
  /** `staff_account_detail(p_user_id)` — admin */
  staffAccountDetail(userId: string): Promise<AccountDetail>;
  /** `staff_update_account(p_user_id, p_name?, p_phone?, p_role?)` — admin */
  staffUpdateAccount(input: StaffUpdateAccountInput): Promise<{ account: AccountSummary }>;
  /** `staff_grant_ticket(p_user_id, p_tier_id, p_seat_id, p_holder_name?, p_price_vnd?, p_reason?)` — admin */
  staffGrantTicket(input: StaffGrantTicketInput): Promise<{ order: Order; ticket: AdminTicket }>;
  /** `staff_update_ticket(p_ticket_id, p_holder_name?, p_seat_id?, p_tier_id?)` — admin */
  staffUpdateTicket(input: StaffUpdateTicketInput): Promise<{ ticket: AdminTicket }>;
  /** `staff_revoke_ticket(p_ticket_id, p_reason)` — admin */
  staffRevokeTicket(ticketId: number, reason: string): Promise<{ ticket: AdminTicket; order: Order }>;
  /** `staff_manage_coupon(p_action, ...)` — admin */
  staffManageCoupon(input: StaffManageCouponInput): Promise<{ coupon: Coupon }>;
  /** `staff_reset_survey(p_user_id, ...)` — admin */
  staffResetSurvey(input: StaffResetSurveyInput): Promise<StaffResetSurveyResult>;

  // --- Projection Simulator (/staff/projection) ---
  /** `staff_get_projection_config(p_key?)` — marketing, admin */
  staffGetProjectionConfig(key?: string): Promise<ProjectionConfigRow | null>;
  /** `staff_save_projection_config(p_key, p_config)` — admin */
  staffSaveProjectionConfig(key: string, config: Record<string, unknown>): Promise<ProjectionConfigRow>;
  /** `staff_list_projection_snapshots(p_limit?)` — marketing, admin */
  staffListProjectionSnapshots(limit?: number): Promise<ProjectionSnapshotRow[]>;
  /** `staff_save_projection_snapshot(...)` — marketing, admin (10/hr rate limit) */
  staffSaveProjectionSnapshot(input: SaveProjectionSnapshotInput): Promise<ProjectionSnapshotRow>;
  /** `staff_delete_projection_snapshot(p_id)` — admin */
  staffDeleteProjectionSnapshot(id: number): Promise<DeleteProjectionSnapshotResult>;
  /** `staff_projection_inputs(p_version?, p_since?)` — marketing, admin */
  staffProjectionInputs(version?: string, since?: string): Promise<ProjectionInputs>;
  staffProjectionReceipts(): Promise<ProjectionReceipts>;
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
