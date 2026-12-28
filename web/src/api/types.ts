/*
  The shapes the backend sends and accepts, for the public site, teaser/survey,
  link attribution, and the /staff backend. Mirrors docs/api.md and the
  canonical RPC contract.
*/

/** "The basics": text shown to buyers comes in both languages. "[copy needed]" means nobody has written it yet. */
export type LocalText = { vi: string; en: string };
export type LocalizedText = LocalText;

/** "me()": `stats` is the bot's account. Every registered person is a buyer; staff roles are given by hand. */
export type Role = 'buyer' | 'marketing' | 'door' | 'admin' | 'stats';

// ---------------------------------------------------------------------------
// Auth providers (OAuth + email)
// ---------------------------------------------------------------------------

export type OAuthProvider = 'google' | 'discord' | 'facebook';

export type AuthProviders = {
  google: boolean;
  discord: boolean;
  facebook: boolean;
  email: boolean;
};

// ---------------------------------------------------------------------------
// For everyone, no login
// ---------------------------------------------------------------------------

/** "server_time()": the database's clock, pretend (in preview) or real. Use `now` for countdowns, never the phone's clock. */
export type ServerTime = {
  now: string;
  preview: boolean;
  surveyEndsAt?: string | null;
  surveyClosed?: boolean;
  standingMode?: boolean;
  standingCapacity?: number | null;
  standingLeft?: number | null;
  ebPoolCap?: number | null;
  ebPoolLeft?: number | null;
  ebEndsAt?: string | null;
  salesOpenAt?: string | null;
  couponEndsAt?: string | null;
  couponMaxDiscountVnd?: number | null;
};

/** "list_tiers()": where a tier stands right now. */
export type TierStatus = 'not_yet' | 'on_sale' | 'sold_out' | 'ended';

/** "list_tiers()": the next price step, for the price clock. */
export type NextPrice = { priceVnd: number; from: string };

/** "list_tiers()": one tier card. */
export type Tier = {
  id: string;
  name: LocalText;
  perks: { vi: string[]; en: string[] };
  vip: boolean;
  tierKind?: 'ticket' | 'merch';
  status: TierStatus;
  /** Whole đồng (effective price for the next ticket: EB price when EB active, else base price). */
  priceVnd: number;
  basePriceVnd?: number;
  ebPriceVnd?: number | null;
  ebActive?: boolean;
  ebCap?: number | null;
  ebLeft?: number;
  ebPoolCap?: number | null;
  ebPoolLeft?: number | null;
  ebEndsAt?: string | null;
  numberedCap?: number | null;
  nextPrice: NextPrice | null;
  quantity: number | null;
  /** Honest number still free in this tier; null when the tier has no cap of its own. */
  left: number | null;
  saleStartsAt: string;
  saleEndsAt: string | null;
  /** Id of a tier this one waits for (Standard waits for Early Bird). */
  opensAfter: string | null;
};

/** "list_tiers()" answer. */
export type TiersResponse = { tiers: Tier[] };

/** "hall()": one floor of the hall and its rows, front to back. */
export type HallLevel = { id: string; rows: string[] };

/** "hall()": the layout. While `standIn` is true the site must say the map is a stand-in. `width`, `height` frame every seat. */
export type HallLayout = {
  id: string;
  name: string;
  standIn: boolean;
  width: number;
  height: number;
  levels: HallLevel[];
};

/** "hall()": a seat's state. `mine` means it is in your own live order or tickets. */
export type SeatState = 'free' | 'held' | 'sold' | 'blocked' | 'mine';

/**
 * "hall()": one seat. `x`, `y` are its centre in layout units: one seat is 10
 * units wide, the stage is above y = 0, bigger y is further back.
 */
export type Seat = {
  id: string;
  level: string;
  block: string;
  row: string;
  number: number;
  x: number;
  y: number;
  /** For priced blocks later; null today, any tier works with any seat. */
  zone: string | null;
  state: SeatState;
  /** "The seat map, live": a `held` seat whose hold has passed counts as free. Null unless held. */
  holdExpiresAt: string | null;
};

/** "hall()" answer. */
export type Hall = { layout: HallLayout; seats: Seat[] };

/** "progress()": the seats-sold bar on the front page. */
export type Progress = { seatsTotal: number; ticketsSold: number; preview: boolean };

// ---------------------------------------------------------------------------
// Logging in
// ---------------------------------------------------------------------------

/** "me()": `name` and `phone` are null until given; the first booking fills them in. `id` is a uuid. */
export type User = {
  id: string;
  email: string;
  role: Role;
  name: string | null;
  phone: string | null;
  createdAt: string;
};

/** "Logging in", Register: `auth.signUp({ email, password })`. */
export type RegisterInput = { email: string; password: string };

/** "Logging in", Log in: `auth.signInWithPassword({ email, password })`. */
export type LoginInput = { email: string; password: string };

/** "update_me(p_name, p_phone)": either or both. */
export type UpdateMeInput = { name?: string; phone?: string };

/** "me()" and "update_me()" answer. */
export type UserResponse = { user: User };

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------

/** "place_order()", `p_buyer`: one name (a nickname is fine), phone and email for the whole order. */
export type Buyer = { name: string; phone: string; email: string };

/** "place_order()", `p_items`: standing `{ tierId, quantity? }` or legacy seated `{ tierId, seatId }`. */
export type OrderItemInput = { tierId: string; seatId?: string; quantity?: number };

/** "place_order()": `items` 1 to 10 tickets (`p_items`); `source` the `?from=` or `/p/<code>` tag (`p_source`). */
export type CreateOrderInput = {
  buyer: Buyer;
  items: OrderItemInput[];
  source?: string;
  useCoupon?: boolean;
  couponCode?: string | null;
};

/** "place_order()", Order: where an order stands. */
export type OrderStatus = 'held' | 'paid' | 'expired' | 'cancelled';

/**
 * "place_order()", Order: how to pay. `accountNumber`, `accountName` and
 * `qrImageUrl` are null until the ticket account is filled into the settings.
 * `testPay` is true only in preview.
 */
export type Payment = {
  bankName: string;
  bankCode: string;
  accountNumber: string | null;
  accountName: string | null;
  amountVnd: number;
  /** The transfer note: the order code alone. */
  note: string;
  qrImageUrl: string | null;
  testPay: boolean;
};

/** "my_tickets()", Ticket: where a ticket stands. */
export type TicketStatus = 'held' | 'valid' | 'released' | 'cancelled';

/** "my_tickets()", Ticket: the seat part. */
export type TicketSeat = { id: string; level: string; row: string; number: number };

/** "my_tickets()", Ticket: the tier part. */
export type TicketTier = { id: string; name: LocalText; vip: boolean };

/**
 * "my_tickets()", Ticket. `code` exists only on `valid` tickets (null
 * otherwise). The site draws the QR from `code` (see `ticketQrSvg` in qr.ts).
 */
export type Ticket = {
  id: number;
  orderCode: string;
  seat: TicketSeat;
  tier: TicketTier;
  priceVnd: number;
  basePriceVnd?: number;
  isEarlyBird?: boolean;
  standing?: boolean;
  editionNumber?: number | null;
  editionTotal?: number | null;
  holderName: string;
  status: TicketStatus;
  code: string | null;
  checkedInAt: string | null;
};

/** "place_order()", Order: tickets inside an order have the same shape as Ticket. */
export type OrderTicket = Ticket;

/** "place_order()", Order. `payment` is there while held or expired, null once paid or cancelled. */
export type Order = {
  /** The order code, also the transfer note. */
  code: string;
  status: OrderStatus;
  buyer: Buyer;
  subtotalVnd?: number;
  ebDiscountVnd?: number;
  couponCode?: string | null;
  couponDiscountVnd?: number;
  couponTicketId?: number | null;
  totalVnd: number;
  standing?: boolean;
  createdAt: string;
  holdExpiresAt: string;
  paidAt: string | null;
  tickets: OrderTicket[];
  payment: Payment | null;
};

/** "place_order()", "get_order()", "cancel_order()", "test_pay()" answer. */
export type OrderResponse = { order: Order };

/** "my_orders()" answer, newest first. */
export type OrdersResponse = { orders: Order[] };

/** "my_tickets()" answer. */
export type TicketsResponse = { tickets: Ticket[] };

/** "rename_ticket()" answer. */
export type TicketResponse = { ticket: Ticket };

/** "request_payment_check()" answer. Either way, keep watching the order. */
export type PaymentCheck =
  | { requested: true }
  | { requested: false; reason: 'no_waiting_order' | 'too_soon' };

// ---------------------------------------------------------------------------
// Survey, Coupons & Opaque Link Attribution
// ---------------------------------------------------------------------------

export type LinkEventType = 'visit' | 'survey_start' | 'survey_complete' | 'signup';

export type RecordLinkEventResult = {
  recorded: boolean;
  targetPath?: string | null;
};

export type RecordReferralEventResult = {
  recorded: boolean;
};

export type ReferralMetrics = {
  visits: number;
  surveyStarts: number;
  surveyCompletedAuth: number;
  surveyCompletedAnon: number;
  signups: number;
  conversionPct: number;
  ticketsSold: number;
  revenueVnd: number;
};

export type StaffReferralRow = {
  userId: string;
  email: string | null;
  name: string | null;
  referralCode: string;
  discountPct: number;
  creditedReferrals: number;
  metrics: ReferralMetrics;
  lastActivityAt: string | null;
};

export type StaffReferralTotals = {
  activeReferrers: number;
  sharersWithClicks: number;
  visits: number;
  surveyStarts: number;
  signups: number;
  surveyCompletedAuth: number;
  surveyCompletedAnon: number;
  creditedReferrals: number;
  conversionPct: number;
  ticketsSold: number;
  revenueVnd: number;
};

export type StaffReferralStats = {
  totals: StaffReferralTotals;
  referrers: StaffReferralRow[];
};

export type Coupon = {
  code: string;
  source: string;
  discountVnd: number | null;
  discountPct?: number | null;
  shareable?: boolean;
  maxUses?: number;
  usesCount?: number;
  maxTickets?: number;
  maxDiscountVnd?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
  eligibleNow?: boolean;
  ineligibleReason?: string | null;
  status: string;
  createdAt: string;
};

export type SurveyReward = {
  completed: boolean;
  discountPct: number;
  basePct: number;
  bonusPerReferralPct: number;
  maxPct: number;
  referralCount: number;
  maxReferrals: number;
  referralCode: string | null;
  couponStatus: string | null;
};

export type SurveyQualityFlag =
  | 'duplicate_device'
  | 'ip_burst'
  | 'too_fast'
  | 'all_options_mash'
  | 'straight_line'
  | 'budget_mismatch'
  | 'gibberish_text';

export type SurveyQualityStatus = 'clean' | 'flagged';
export type SurveyQualityFilter = 'clean' | 'all' | 'flagged';

export type SurveyTelemetry = {
  durationMs: number;
  questionMs: Record<string, number>;
  fastCount: number;
  nudgeShownCount: number;
};

export type SurveyQualityCounts = {
  total: number;
  clean: number;
  flagged: number;
  byFlag: Record<SurveyQualityFlag, number>;
};

export type StaffSetSurveyQualityResult = {
  id: string;
  qualityStatus: SurveyQualityStatus;
  qualityAutoStatus: SurveyQualityStatus;
  qualityOverride: SurveyQualityStatus | null;
  qualityFlags: SurveyQualityFlag[];
};

export type SubmitSurveyInput = {
  answers: Record<string, unknown>;
  visitorId: string;
  linkCode?: string | null;
  surveyVersion?: string;
  referrerCode?: string | null;
  telemetry?: SurveyTelemetry | null;
};

export type SubmitSurveyResult = {
  responseId: string;
  coupon: Coupon | null;
  reward: SurveyReward | null;
};

export type ClaimCouponResult = {
  responseId?: string;
  coupon: Coupon;
  reward: SurveyReward | null;
};

export type CouponsResponse = {
  coupons: Coupon[];
};

// ---------------------------------------------------------------------------
// Staff Backend (/staff/*)
// ---------------------------------------------------------------------------

export type StaffLinkMetrics = {
  visits: number;
  surveyStarts: number;
  surveyCompletedAuth: number;
  surveyCompletedAnon: number;
  signups: number;
  conversionPct: number;
  ticketsSold: number;
  revenueVnd: number;
};

export type StaffLink = {
  code: string;
  seq: number;
  postUrl: string | null;
  platform: string | null;
  label: string | null;
  targetPath: string;
  claimedBy: string | null;
  claimedAt: string | null;
  archived: boolean;
  createdAt: string;
  metrics: StaffLinkMetrics;
};

export type StaffCreateLinkInput = {
  customCode?: string | null;
  label?: string | null;
  targetPath?: string | null;
};

export type StaffUpdateLinkPatch = {
  postUrl?: string | null;
  label?: string | null;
  platform?: string | null;
  archived?: boolean;
};

export type SurveyDayBucket = {
  date: string;
  total: number;
  auth: number;
  anon: number;
};

export type SurveyReferralCreditStatus =
  | 'credited'
  | 'cap_reached'
  | 'anonymous'
  | 'same_device'
  | 'self_referral'
  | 'already_referred'
  | 'no_referrer_coupon'
  | 'invalid_code'
  | 'not_credited';

export type SurveyRecentItem = {
  id: string;
  createdAt: string;
  authenticated: boolean;
  userEmail?: string | null;
  linkCode: string | null;
  referrerCode?: string | null;
  referrerEmail?: string | null;
  referralCreditStatus?: SurveyReferralCreditStatus | null;
  referralSameIp?: boolean;
  couponCode: string | null;
  answers: Record<string, unknown>;
  durationMs?: number | null;
  fastQuestionCount?: number;
  nudgeShownCount?: number;
  qualityStatus?: SurveyQualityStatus;
  qualityAutoStatus?: SurveyQualityStatus;
  qualityOverride?: SurveyQualityStatus | null;
  qualityFlags?: SurveyQualityFlag[];
  ipClusterCount?: number;
  deviceResponseCount?: number;
};

export type StaffSurveySummary = {
  version: string;
  totalResponses: number;
  signedUpResponses: number;
  anonymousResponses: number;
  couponsIssued: number;
  byDay: SurveyDayBucket[];
  recent: SurveyRecentItem[];
  qualityFilter?: SurveyQualityFilter;
  qualityCounts?: SurveyQualityCounts;
};

export type StaffStats = {
  preview: boolean;
  showDate: string;
  salesOpen: string;
  seatsTotal: number;
  targetTickets: number;
  ticketsSold: number;
  ticketsHeld: number;
  moneyInVnd: number;
  byTier: { id: string; sold: number; valueVnd: number }[];
  byDay: { date: string; sold: number; valueVnd: number }[];
  bySource: { source: string | null; sold: number }[];
  queuedPayments: number;
};

export type FundTx = {
  id: string;
  direction: 'in' | 'out';
  amountVnd: number;
  note: string;
  category: string;
  bankTime: string;
};

export type FundStatus = {
  preview: boolean;
  accountLabel: string;
  currency: string;
  balanceVnd: number;
  totalInVnd: number;
  totalOutVnd: number;
  targetVnd: number;
  txCount: number;
  lastSyncedAt: string | null;
  latestTx: FundTx | null;
  recent: FundTx[];
};

export type StaffPaymentStatus = 'queued' | 'matched' | 'dismissed';

export type StaffPayment = {
  id: number;
  sepayId: string;
  source: 'poll' | 'webhook' | 'test';
  amountVnd: number;
  note: string;
  code: string | null;
  bankTime: string;
  receivedAt: string;
  status: StaffPaymentStatus;
  reason: string | null;
  orderCode: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
};

export type ResolvePaymentInput = {
  paymentId: number;
  action: 'attach' | 'dismiss';
  orderCode?: string | null;
  note?: string | null;
};

export type ResolvePaymentResult = {
  payment: StaffPayment;
  order: Order | null;
};

export type BankTxCategory = 'fund' | 'ticket' | 'expense' | 'other' | 'personal_ignored';

export type StaffBankTx = {
  id: number;
  sepayId: string;
  direction: 'in' | 'out';
  amountVnd: number;
  accumulatedVnd: number | null;
  rawNote: string;
  displayNote: string | null;
  category: BankTxCategory;
  orderCode: string | null;
  bankTime: string;
  receivedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
};

export type ClassifyBankTxInput = {
  txId: number;
  category: BankTxCategory;
  note?: string | null;
  displayNote?: string | null;
};

export type DoorTicket = {
  id: number;
  orderCode: string;
  holderName: string;
  seat: TicketSeat;
  tier: TicketTier;
};

export type CheckInResult =
  | {
      result: 'ok';
      ticket: DoorTicket;
      checkedInAt: string;
      checkedInBy: { id: string; name: string };
    }
  | {
      result: 'already_used';
      ticket: DoorTicket;
      checkedInAt: string;
      checkedInBy: { id: string; name: string };
    }
  | { result: 'invalid' };

export type SearchTicketResult = DoorTicket & {
  status: TicketStatus;
  checkedInAt: string | null;
  buyerPhone: string;
};

// ---------------------------------------------------------------------------
// Emergency Site Banner
// ---------------------------------------------------------------------------

export type SiteBannerLevel = 'warning' | 'critical';

export type SiteBanner = {
  enabled: boolean;
  level: SiteBannerLevel;
  message: LocalText;
  updatedAt: string | null;
};

export type SetSiteBannerInput = {
  enabled: boolean;
  level?: SiteBannerLevel;
  messageVi?: string | null;
  messageEn?: string | null;
};

// ---------------------------------------------------------------------------
// Admin Account Ledger, Ticket & Coupon Ops (/staff/accounts)
// ---------------------------------------------------------------------------

export interface AccountSummary {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: 'buyer' | 'marketing' | 'door' | 'admin' | 'stats';
  providers: string[];
  firstSource: string | null;
  lastSource: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  surveyCompleted: boolean;
  activeCoupons: number;
  ticketsValid: number;
  ticketsHeld: number;
  totalPaidVnd: number;
  referralCode?: string | null;
  referralCount?: number;
  referralMetrics?: ReferralMetrics | null;
}

export type AccountListResult = {
  total: number;
  accounts: AccountSummary[];
};

export type AdminTicketStatus = 'held' | 'valid' | 'released' | 'checked_in' | 'cancelled';

export interface AdminTicket {
  id: number;
  code: string | null;
  orderCode: string;
  orderStatus: string;
  seatId: string;
  level: string;
  row: string;
  number: number;
  tierId: string;
  tierName: LocalizedText;
  vip: boolean;
  priceVnd: number;
  holderName: string;
  status: AdminTicketStatus;
  checkedInAt: string | null;
}

export type AccountSurveyDetail = {
  id: number | string;
  version: string;
  answers: Record<string, unknown>;
  linkCode: string | null;
  createdAt: string;
};

export type AccountDetail = {
  account: AccountSummary;
  orders: Order[];
  tickets: AdminTicket[];
  coupons: Coupon[];
  survey: AccountSurveyDetail | null;
};

export type StaffUpdateAccountInput = {
  userId: string;
  name?: string | null;
  phone?: string | null;
  role?: AccountSummary['role'] | null;
};

export type StaffGrantTicketInput = {
  userId: string;
  tierId: string;
  seatId: string;
  holderName?: string | null;
  priceVnd?: number | null;
  reason?: string;
};

export type StaffUpdateTicketInput = {
  ticketId: number;
  holderName?: string | null;
  seatId?: string | null;
  tierId?: string | null;
};

export type StaffManageCouponInput = {
  action: 'grant' | 'update' | 'revoke';
  userId?: string | null;
  couponCode?: string | null;
  discountPct?: number | null;
  discountVnd?: number | null;
  maxUses?: number | null;
  reason?: string | null;
};

export type StaffResetSurveyInput = {
  userId: string;
  reason?: string | null;
  revokeCoupon?: boolean;
  clearEarnedReferrals?: boolean;
  surveyVersion?: string;
};

export type StaffResetSurveyResult = {
  ok: boolean;
  responsesDeleted: number;
  couponCleared: boolean;
  incomingReferralCleared: boolean;
  earnedReferralsCleared: number;
  account: AccountSummary;
};

// ---------------------------------------------------------------------------
// Projection Simulator (/staff/projection) — zero PII aggregates & drafts
// ---------------------------------------------------------------------------

export type ProjectionScenarioKey = 'worst' | 'likely' | 'hyper';
export type ProjectionPriorKey = 'blended' | 'opus_conservative' | 'gemini_active';

export type ProjectionConfigRow = {
  key: string;
  config: Record<string, unknown>;
  updatedAt: string;
  updatedByLabel: string | null;
};

export type ProjectionSnapshotRow = {
  id: number;
  label: string;
  scenario: ProjectionScenarioKey;
  priorPreset: ProjectionPriorKey;
  seed: number;
  payload: Record<string, unknown>;
  createdAt: string;
  createdByLabel: string | null;
};

export type SaveProjectionSnapshotInput = {
  label: string;
  scenario: ProjectionScenarioKey;
  priorPreset: ProjectionPriorKey;
  seed: number;
  payload: Record<string, unknown>;
};

export type DeleteProjectionSnapshotResult = {
  deleted: boolean;
  id: number;
};

export type ProjectionCrossCell = {
  bucket: string;
  surveyedClean: number | null;
  paidBuyers: number | null;
  suppressed: boolean;
};

export type ProjectionPinnedSurvey = {
  ord: number;
  day: string;
  isRemote: boolean;
  loc: 'hanoi' | 'travel' | 'unsure' | 'remote';
  area: string[];
  vibe: string | null;
  dates: string[];
  slot: string | null;
  group: string | null;
  price: string | null;
  intent: string | null;
  bundle: string | null;
  merch: string[];
  acts: string[];
  trustW: number;
  couponPct: number;
  isAuth: boolean;
  hasRef: boolean;
  platform: string;
};

export type ProjectionReceipts = {
  preview: boolean;
  byDay: { day: string; matchedVnd: number; paidTickets: number }[];
};

export type ProjectionInputs = {
  generatedAt: string;
  version: string;
  since: string;
  survey: {
    total: number;
    clean: number;
    flagged: number;
    auth: number;
    anon: number;
    hanoiTotal: number;
    hanoiClean: number;
    remoteClean: number;
    uniqueDevices: number;
    uniqueIps: number;
    hanoiUniqueIps: number;
    first24hCount: number;
    next24hCount: number;
    nudgedCount: number;
    weightSumHanoi: number;
    kishNeffHanoi: number;
    byDay: { day: string; total: number; clean: number }[];
    flags: Record<string, number>;
    cleanCounts: Record<string, Record<string, number>>;
    weightedCounts: Record<string, Record<string, number>>;
  };
  referrals: {
    visits: number;
    starts: number;
    completes: number;
    authCompletes: number;
    signups: number;
    sharersWithClicks: number;
    totalCredits: number;
    flaggedCredits: number;
    sameIpCredits: number;
    bothFlaggedAndSameIp: number;
    sameDeviceCredits: number;
    cleanDistinctIpCredits: number;
  };
  coupons: {
    total: number;
    avgDiscountPct: number;
    byPct: { pct: number; count: number; redeemedCount: number }[];
  };
  linksByPlatform: {
    platform: string | null;
    linkCount: number;
    activeLinkCount: number;
    visits: number;
    starts: number;
    completes: number;
    signups: number;
    paidTickets: number;
  }[];
  orders: {
    heldCount: number;
    paidCount: number;
    cancelledOrExpiredCount: number;
    paidTickets: number;
    heldTickets: number;
    checkedInTickets: number;
    surveyCouponRedeemedOrders: number;
    byDay: { day: string; paidOrders: number; paidTickets: number }[];
    byTier: { tierId: string; paidTickets: number; checkedInTickets: number; grossVnd: number }[];
  };
  surveyToOrder: {
    minCellSize: number;
    byIntent: ProjectionCrossCell[];
    suppressedIntentPaidTotal: number | null;
    byArea: ProjectionCrossCell[];
    suppressedAreaPaidTotal: number | null;
  };
  pinnedSurveys: ProjectionPinnedSurvey[];
};

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * "Errors": every code in the contract's errors table, plus the ones only the
 * site makes (marked). The site shows its own words for each code.
 */
export type ApiErrorCode =
  | 'bad_request'
  | 'login_needed'
  | 'not_allowed'
  | 'not_found'
  | 'rate_limited'
  | 'seat_taken'
  | 'seat_blocked'
  | 'tier_not_on_sale'
  | 'tier_sold_out'
  | 'too_many_seats'
  | 'order_not_held'
  | 'checked_in'
  | 'not_queued'
  | 'code_taken'
  | 'already_claimed'
  | 'cannot_demote_self'
  | 'already_cancelled'
  | 'survey_closed'
  | 'coupon_expired'
  | 'coupon_unavailable'
  /** The site's own, from Supabase's login: wrong email or password. */
  | 'wrong_login'
  /** The site's own, from Supabase's login: that email already has an account. */
  | 'email_taken'
  /** The site's own, from Supabase's login: its rate limits. */
  | 'too_many_attempts'
  /** The site's own, from Supabase's login: the email must be confirmed before logging in. */
  | 'confirm_email'
  /** The site's own: the request never got an answer (offline, backend down, blocked). Status 0. */
  | 'network'
  /** The site's own: an answer came back that is not the contract's shape (or a code this file does not know). */
  | 'bad_response';
