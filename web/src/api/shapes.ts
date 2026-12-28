/*
  Checks that an answer from the backend has the shape types.ts says, before
  any screen sees it. Used by supabase.ts on every answer (a wrong shape
  becomes 'bad_response') and by web/scripts/check-supabase.ts. Extra fields
  are allowed; missing or wrongly typed required ones are not.
*/
import type {
  AccountDetail,
  AccountListResult,
  AccountSummary,
  AdminTicket,
  CheckInResult,
  ClaimCouponResult,
  Coupon,
  DeleteProjectionSnapshotResult,
  FundStatus,
  Hall,
  Order,
  PaymentCheck,
  Progress,
  ProjectionConfigRow,
  ProjectionInputs,
  ProjectionReceipts,
  ProjectionSnapshotRow,
  RecordLinkEventResult,
  RecordReferralEventResult,
  ResolvePaymentResult,
  SearchTicketResult,
  ServerTime,
  SiteBanner,
  StaffBankTx,
  StaffLink,
  StaffPayment,
  StaffReferralStats,
  StaffResetSurveyResult,
  StaffSetSurveyQualityResult,
  StaffStats,
  StaffSurveySummary,
  SubmitSurveyResult,
  SurveyReward,
  Ticket,
  Tier,
  User,
} from './types';

export class ShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShapeError';
  }
}

type Check = (value: unknown, at: string) => void;

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'string') return `"${value.length > 40 ? `${value.slice(0, 40)}…` : value}"`;
  return typeof value === 'object' ? 'an object' : `${typeof value} ${String(value)}`;
}

const bad = (at: string, want: string, value: unknown): never => {
  throw new ShapeError(`${at}: expected ${want}, got ${describe(value)}`);
};

const anyObj: Check = (v, at) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(at, 'an object', v);
};
const str: Check = (v, at) => void (typeof v === 'string' || bad(at, 'text', v));
const num: Check = (v, at) => void ((typeof v === 'number' && Number.isFinite(v)) || bad(at, 'a number', v));
const int: Check = (v, at) => void (Number.isInteger(v) || bad(at, 'a whole number', v));
const bool: Check = (v, at) => void (typeof v === 'boolean' || bad(at, 'true or false', v));
const time: Check = (v, at) => void ((typeof v === 'string' && !Number.isNaN(Date.parse(v))) || bad(at, 'an ISO time', v));
const oneOf = (...allowed: readonly unknown[]): Check => (v, at) =>
  void (allowed.includes(v) || bad(at, allowed.map((a) => JSON.stringify(a)).join(' | '), v));
const nullable = (inner: Check): Check => (v, at) => {
  if (v !== null) inner(v, at);
};
const optional = (inner: Check): Check => (v, at) => {
  if (v !== undefined) inner(v, at);
};
const list = (inner: Check): Check => (v, at) => {
  if (!Array.isArray(v)) bad(at, 'a list', v);
  (v as unknown[]).forEach((item, i) => inner(item, `${at}[${i}]`));
};
const obj = (fields: Record<string, Check>, optFields: Record<string, Check> = {}): Check => (v, at) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(at, 'an object', v);
  const record = v as Record<string, unknown>;
  for (const [key, check] of Object.entries(fields)) {
    if (!(key in record)) throw new ShapeError(`${at}.${key}: missing`);
    check(record[key], `${at}.${key}`);
  }
  for (const [key, check] of Object.entries(optFields)) {
    if (key in record && record[key] !== undefined) check(record[key], `${at}.${key}`);
  }
};

const localText = obj({ vi: str, en: str });

/** ServerTime */
const serverTime = obj(
  { now: time, preview: bool },
  {
    surveyEndsAt: nullable(time),
    surveyClosed: bool,
    standingMode: bool,
    standingCapacity: nullable(int),
    standingLeft: nullable(int),
    ebPoolCap: nullable(int),
    ebPoolLeft: nullable(int),
    ebEndsAt: nullable(time),
    salesOpenAt: nullable(time),
    couponEndsAt: nullable(time),
    couponMaxDiscountVnd: nullable(int),
  },
);

/** Tier */
const tier = obj(
  {
    id: str,
    name: localText,
    perks: obj({ vi: list(str), en: list(str) }),
    vip: bool,
    status: oneOf('not_yet', 'on_sale', 'sold_out', 'ended'),
    priceVnd: int,
    nextPrice: nullable(obj({ priceVnd: int, from: time })),
    quantity: nullable(int),
    left: nullable(int),
    saleStartsAt: time,
    saleEndsAt: nullable(time),
    opensAfter: nullable(str),
  },
  {
    tierKind: oneOf('ticket', 'merch'),
    basePriceVnd: int,
    ebPriceVnd: nullable(int),
    ebActive: bool,
    ebCap: nullable(int),
    ebLeft: int,
    ebPoolCap: nullable(int),
    ebPoolLeft: nullable(int),
    ebEndsAt: nullable(time),
    numberedCap: nullable(int),
  },
);

/** Seat */
const seat = obj({
  id: str,
  level: str,
  block: str,
  row: str,
  number: int,
  x: num,
  y: num,
  zone: nullable(str),
  state: oneOf('free', 'held', 'sold', 'blocked', 'mine'),
  holdExpiresAt: nullable(time),
});

/** Hall */
const hall = obj({
  layout: obj({
    id: str,
    name: str,
    standIn: bool,
    width: num,
    height: num,
    levels: list(obj({ id: str, rows: list(str) })),
  }),
  seats: list(seat),
});

/** Progress */
const progress = obj({ seatsTotal: int, ticketsSold: int, preview: bool });

/** User */
const user = obj({
  id: str,
  email: str,
  role: oneOf('buyer', 'marketing', 'door', 'admin', 'stats'),
  name: nullable(str),
  phone: nullable(str),
  createdAt: time,
});

/** Ticket */
const ticket = obj(
  {
    id: int,
    orderCode: str,
    seat: obj({ id: str, level: str, row: str, number: int }),
    tier: obj({ id: str, name: localText, vip: bool }),
    priceVnd: int,
    holderName: str,
    status: oneOf('held', 'valid', 'released', 'cancelled'),
    code: nullable(str),
    checkedInAt: nullable(time),
  },
  {
    basePriceVnd: int,
    isEarlyBird: bool,
    standing: bool,
    editionNumber: nullable(int),
    editionTotal: nullable(int),
  },
);

/** Payment */
const payment = obj({
  bankName: str,
  bankCode: str,
  accountNumber: nullable(str),
  accountName: nullable(str),
  amountVnd: int,
  note: str,
  qrImageUrl: nullable(str),
  testPay: bool,
});

/** Order */
const order = obj(
  {
    code: str,
    status: oneOf('held', 'paid', 'expired', 'cancelled'),
    buyer: obj({ name: str, phone: str, email: str }),
    totalVnd: int,
    createdAt: time,
    holdExpiresAt: time,
    paidAt: nullable(time),
    tickets: list(ticket),
    payment: nullable(payment),
  },
  {
    subtotalVnd: int,
    ebDiscountVnd: int,
    couponCode: nullable(str),
    couponDiscountVnd: int,
    couponTicketId: nullable(int),
    standing: bool,
  },
);

/** PaymentCheck */
const paymentCheck: Check = (v, at) => {
  obj({ requested: bool })(v, at);
  if ((v as { requested: boolean }).requested === false) obj({ reason: oneOf('no_waiting_order', 'too_soon') })(v, at);
};

// --- Survey, Coupons & Links ---

const coupon = obj(
  {
    code: str,
    source: str,
    discountVnd: nullable(int),
    status: str,
    createdAt: time,
  },
  {
    discountPct: nullable(num),
    shareable: bool,
    maxUses: int,
    usesCount: int,
    maxTickets: int,
    maxDiscountVnd: nullable(int),
    validFrom: nullable(time),
    validUntil: nullable(time),
    eligibleNow: bool,
    ineligibleReason: nullable(str),
  },
);

const strOrInt: Check = (v, at) => {
  if (typeof v !== 'string' && !Number.isInteger(v)) bad(at, 'text or whole number', v);
};

const claimedByCheck: Check = (v, at) => {
  if (v === null || typeof v === 'string') return;
  obj({ id: str, name: str })(v, at);
};

const surveyReward = obj({
  completed: bool,
  discountPct: num,
  basePct: num,
  bonusPerReferralPct: num,
  maxPct: num,
  referralCount: int,
  maxReferrals: int,
  referralCode: nullable(str),
  couponStatus: nullable(str),
});

const recordLinkEvent = obj({ recorded: bool }, { targetPath: nullable(str) });
const recordReferralEvent = obj({ recorded: bool });

const referralMetrics = obj({
  visits: num,
  surveyStarts: num,
  surveyCompletedAuth: num,
  surveyCompletedAnon: num,
  signups: num,
  conversionPct: num,
  ticketsSold: num,
  revenueVnd: num,
});

const staffReferralRow = obj({
  userId: str,
  email: nullable(str),
  name: nullable(str),
  referralCode: str,
  discountPct: num,
  creditedReferrals: int,
  metrics: referralMetrics,
  lastActivityAt: nullable(time),
});

const staffReferralTotals = obj({
  activeReferrers: int,
  sharersWithClicks: int,
  visits: num,
  surveyStarts: num,
  signups: num,
  surveyCompletedAuth: num,
  surveyCompletedAnon: num,
  creditedReferrals: int,
  conversionPct: num,
  ticketsSold: num,
  revenueVnd: num,
});

const staffReferralStats = obj({
  totals: staffReferralTotals,
  referrers: list(staffReferralRow),
});

const submitSurvey = obj(
  {
    responseId: strOrInt,
    coupon: nullable(coupon),
  },
  {
    reward: nullable(surveyReward),
  },
);

const claimCoupon = obj(
  { coupon },
  {
    responseId: strOrInt,
    reward: nullable(surveyReward),
  },
);

const staffLinkMetrics = obj({
  visits: num,
  surveyStarts: num,
  surveyCompletedAuth: num,
  surveyCompletedAnon: num,
  signups: num,
  conversionPct: num,
  ticketsSold: num,
  revenueVnd: num,
});

const staffLink = obj({
  code: str,
  seq: int,
  postUrl: nullable(str),
  platform: nullable(str),
  label: nullable(str),
  targetPath: str,
  claimedBy: claimedByCheck,
  claimedAt: nullable(time),
  archived: bool,
  createdAt: time,
  metrics: staffLinkMetrics,
});

const surveyQualityFlag = oneOf(
  'duplicate_device',
  'ip_burst',
  'too_fast',
  'all_options_mash',
  'straight_line',
  'budget_mismatch',
  'gibberish_text',
);
const surveyQualityStatus = oneOf('clean', 'flagged');
const surveyQualityFilter = oneOf('clean', 'all', 'flagged');
const surveyQualityByFlag = obj(
  {},
  {
    duplicate_device: int,
    ip_burst: int,
    too_fast: int,
    all_options_mash: int,
    straight_line: int,
    budget_mismatch: int,
    gibberish_text: int,
  },
);
const surveyQualityCounts = obj({
  total: int,
  clean: int,
  flagged: int,
  byFlag: surveyQualityByFlag,
});

const surveyRecent = obj(
  {
    id: strOrInt,
    createdAt: time,
    answers: anyObj,
  },
  {
    signedUp: bool,
    authenticated: bool,
    isAuthenticated: bool,
    userEmail: nullable(str),
    linkCode: nullable(str),
    referrerCode: nullable(str),
    referrerEmail: nullable(str),
    referralCreditStatus: nullable(
      oneOf(
        'credited',
        'cap_reached',
        'anonymous',
        'same_device',
        'self_referral',
        'already_referred',
        'no_referrer_coupon',
        'invalid_code',
        'not_credited',
      ),
    ),
    referralSameIp: bool,
    couponCode: nullable(str),
    durationMs: nullable(num),
    fastQuestionCount: int,
    nudgeShownCount: int,
    qualityStatus: surveyQualityStatus,
    qualityAutoStatus: surveyQualityStatus,
    qualityOverride: nullable(surveyQualityStatus),
    qualityFlags: list(surveyQualityFlag),
    ipClusterCount: int,
    deviceResponseCount: int,
  },
);

const staffSurveySummary = obj(
  {
    version: str,
    totalResponses: int,
    signedUpResponses: int,
    anonymousResponses: int,
    couponsIssued: int,
    byDay: list(obj({ date: str, auth: int, anon: int }, { total: int })),
    recent: list(surveyRecent),
  },
  {
    qualityFilter: surveyQualityFilter,
    qualityCounts: surveyQualityCounts,
  },
);

const staffSetSurveyQuality = obj({
  id: strOrInt,
  qualityStatus: surveyQualityStatus,
  qualityAutoStatus: surveyQualityStatus,
  qualityOverride: nullable(surveyQualityStatus),
  qualityFlags: list(surveyQualityFlag),
});

const staffStats = obj({
  preview: bool,
  showDate: str,
  salesOpen: str,
  seatsTotal: int,
  targetTickets: int,
  ticketsSold: int,
  ticketsHeld: int,
  moneyInVnd: int,
  byTier: list(obj({ id: str, sold: int, valueVnd: int })),
  byDay: list(obj({ date: str, sold: int, valueVnd: int })),
  bySource: list(obj({ source: nullable(str), sold: int })),
  queuedPayments: int,
});

const fundTx = obj({
  id: str,
  direction: oneOf('in', 'out'),
  amountVnd: int,
  note: str,
  category: str,
  bankTime: time,
});

const fundStatus = obj({
  preview: bool,
  accountLabel: str,
  currency: str,
  balanceVnd: int,
  totalInVnd: int,
  totalOutVnd: int,
  targetVnd: int,
  txCount: int,
  lastSyncedAt: nullable(time),
  latestTx: nullable(fundTx),
  recent: list(fundTx),
});

const staffPayment = obj({
  id: int,
  sepayId: str,
  source: oneOf('poll', 'webhook', 'test'),
  amountVnd: int,
  note: str,
  code: nullable(str),
  bankTime: time,
  receivedAt: time,
  status: oneOf('queued', 'matched', 'dismissed'),
  reason: nullable(str),
  orderCode: nullable(str),
  resolvedAt: nullable(time),
  resolvedBy: nullable(str),
  resolutionNote: nullable(str),
});

const staffBankTx = obj({
  id: int,
  sepayId: str,
  direction: oneOf('in', 'out'),
  amountVnd: int,
  accumulatedVnd: nullable(int),
  rawNote: str,
  displayNote: nullable(str),
  category: oneOf('fund', 'ticket', 'expense', 'other', 'personal_ignored'),
  orderCode: nullable(str),
  bankTime: time,
  receivedAt: time,
  reviewedAt: nullable(time),
  reviewedBy: nullable(str),
  reviewNote: nullable(str),
});

const doorTicket = obj({
  id: int,
  orderCode: str,
  holderName: str,
  seat: obj({ id: str, level: str, row: str, number: int }),
  tier: obj({ id: str, name: localText, vip: bool }),
});

const checkInResult: Check = (v, at) => {
  obj({ result: oneOf('ok', 'already_used', 'invalid') })(v, at);
  const res = (v as { result: string }).result;
  if (res === 'ok' || res === 'already_used') {
    obj({
      ticket: doorTicket,
      checkedInAt: time,
      checkedInBy: obj({ id: str, name: str }),
    })(v, at);
  }
};

const searchTicketResult = obj({
  id: int,
  orderCode: str,
  holderName: str,
  seat: obj({ id: str, level: str, row: str, number: int }),
  tier: obj({ id: str, name: localText, vip: bool }),
  status: oneOf('held', 'valid', 'released', 'cancelled'),
  checkedInAt: nullable(time),
  buyerPhone: str,
});

const siteBanner = obj({
  enabled: bool,
  level: oneOf('warning', 'critical'),
  message: localText,
  updatedAt: nullable(time),
});

const accountSummary = obj(
  {
    id: str,
    email: nullable(str),
    name: nullable(str),
    phone: nullable(str),
    role: oneOf('buyer', 'marketing', 'door', 'admin', 'stats'),
    providers: list(str),
    firstSource: nullable(str),
    lastSource: nullable(str),
    createdAt: time,
    lastSignInAt: nullable(time),
    surveyCompleted: bool,
    activeCoupons: int,
    ticketsValid: int,
    ticketsHeld: int,
    totalPaidVnd: int,
  },
  {
    referralCode: nullable(str),
    referralCount: int,
    referralMetrics: nullable(referralMetrics),
  },
);

const adminTicket = obj({
  id: int,
  code: nullable(str),
  orderCode: str,
  orderStatus: str,
  seatId: str,
  level: str,
  row: str,
  number: int,
  tierId: str,
  tierName: localText,
  vip: bool,
  priceVnd: int,
  holderName: str,
  status: oneOf('held', 'valid', 'released', 'checked_in', 'cancelled'),
  checkedInAt: nullable(time),
});

const accountSurveyDetail = obj({
  id: strOrInt,
  version: str,
  answers: anyObj,
  linkCode: nullable(str),
  createdAt: time,
});

const accountDetail = obj({
  account: accountSummary,
  orders: list(order),
  tickets: list(adminTicket),
  coupons: list(coupon),
  survey: nullable(accountSurveyDetail),
});

function checker<T>(check: Check): (value: unknown, at: string) => T {
  return (value, at) => {
    check(value, at);
    return value as T;
  };
}

/** Each returns the value typed, or throws a ShapeError saying which field is wrong. */
export const shapes = {
  serverTime: checker<ServerTime>(serverTime),
  tiers: checker<{ tiers: Tier[] }>(obj({ tiers: list(tier) })),
  hall: checker<Hall>(hall),
  progress: checker<Progress>(progress),
  user: checker<{ user: User }>(obj({ user })),
  order: checker<{ order: Order }>(obj({ order })),
  orders: checker<{ orders: Order[] }>(obj({ orders: list(order) })),
  tickets: checker<{ tickets: Ticket[] }>(obj({ tickets: list(ticket) })),
  ticket: checker<{ ticket: Ticket }>(obj({ ticket })),
  paymentCheck: checker<PaymentCheck>(paymentCheck),
  recordLinkEvent: checker<RecordLinkEventResult>(recordLinkEvent),
  recordReferralEvent: checker<RecordReferralEventResult>(recordReferralEvent),
  submitSurvey: checker<SubmitSurveyResult>(submitSurvey),
  claimCoupon: checker<ClaimCouponResult>(claimCoupon),
  surveyReward: checker<SurveyReward>(surveyReward),
  coupons: checker<{ coupons: Coupon[] }>(obj({ coupons: list(coupon) })),
  staffLinks: checker<{ links: StaffLink[] }>(obj({ links: list(staffLink) })),
  staffLink: checker<{ link: StaffLink }>(obj({ link: staffLink })),
  staffReferralStats: checker<StaffReferralStats>(staffReferralStats),
  staffSurveySummary: checker<StaffSurveySummary>(staffSurveySummary),
  staffSetSurveyQuality: checker<StaffSetSurveyQualityResult>(staffSetSurveyQuality),
  staffStats: checker<StaffStats>(staffStats),
  fundStatus: checker<FundStatus>(fundStatus),
  staffPayments: checker<{ payments: StaffPayment[] }>(obj({ payments: list(staffPayment) })),
  resolvePayment: checker<ResolvePaymentResult>(obj({ payment: staffPayment, order: nullable(order) })),
  staffBankTransactions: checker<{ transactions: StaffBankTx[] }>(obj({ transactions: list(staffBankTx) })),
  staffBankTx: checker<{ transaction: StaffBankTx }>(obj({ transaction: staffBankTx })),
  checkInResult: checker<CheckInResult>(checkInResult),
  searchTickets: checker<{ tickets: SearchTicketResult[] }>(obj({ tickets: list(searchTicketResult) })),
  siteBanner: checker<SiteBanner>(siteBanner),
  accountList: checker<AccountListResult>(obj({ total: int, accounts: list(accountSummary) })),
  accountDetail: checker<AccountDetail>(accountDetail),
  staffUpdateAccount: checker<{ account: AccountSummary }>(obj({ account: accountSummary })),
  staffGrantTicket: checker<{ order: Order; ticket: AdminTicket }>(obj({ order, ticket: adminTicket })),
  staffUpdateTicket: checker<{ ticket: AdminTicket }>(obj({ ticket: adminTicket })),
  staffRevokeTicket: checker<{ ticket: AdminTicket; order: Order }>(obj({ ticket: adminTicket, order })),
  staffManageCoupon: checker<{ coupon: Coupon }>(obj({ coupon })),
  staffResetSurvey: checker<StaffResetSurveyResult>(
    obj({
      ok: bool,
      responsesDeleted: int,
      couponCleared: bool,
      incomingReferralCleared: bool,
      earnedReferralsCleared: int,
      account: accountSummary,
    }),
  ),
  projectionConfig: checker<ProjectionConfigRow | null>(
    nullable(
      obj({
        key: str,
        config: anyObj,
        updatedAt: time,
        updatedByLabel: nullable(str),
      }),
    ),
  ),
  projectionConfigRow: checker<ProjectionConfigRow>(
    obj({
      key: str,
      config: anyObj,
      updatedAt: time,
      updatedByLabel: nullable(str),
    }),
  ),
  projectionSnapshot: checker<ProjectionSnapshotRow>(
    obj({
      id: num,
      label: str,
      scenario: oneOf('worst', 'likely', 'hyper'),
      priorPreset: oneOf('blended', 'opus_conservative', 'gemini_active'),
      seed: num,
      payload: anyObj,
      createdAt: time,
      createdByLabel: nullable(str),
    }),
  ),
  projectionSnapshots: checker<ProjectionSnapshotRow[]>(
    list(
      obj({
        id: num,
        label: str,
        scenario: oneOf('worst', 'likely', 'hyper'),
        priorPreset: oneOf('blended', 'opus_conservative', 'gemini_active'),
        seed: num,
        payload: anyObj,
        createdAt: time,
        createdByLabel: nullable(str),
      }),
    ),
  ),
  deleteProjectionSnapshot: checker<DeleteProjectionSnapshotResult>(
    obj({
      deleted: bool,
      id: num,
    }),
  ),
  projectionReceipts: checker<ProjectionReceipts>(
    obj({ preview: bool, byDay: list(obj({ day: str, matchedVnd: int, paidTickets: int })) }),
  ),
  projectionInputs: checker<ProjectionInputs>(
    obj({
      generatedAt: time,
      version: str,
      since: time,
      survey: obj({
        total: int,
        clean: int,
        flagged: int,
        auth: int,
        anon: int,
        hanoiTotal: int,
        hanoiClean: int,
        remoteClean: int,
        uniqueDevices: int,
        uniqueIps: int,
        hanoiUniqueIps: int,
        first24hCount: int,
        next24hCount: int,
        nudgedCount: int,
        weightSumHanoi: num,
        kishNeffHanoi: num,
        byDay: list(obj({ day: str, total: int, clean: int })),
        flags: anyObj,
        cleanCounts: anyObj,
        weightedCounts: anyObj,
      }),
      referrals: obj({
        visits: int,
        starts: int,
        completes: int,
        authCompletes: int,
        signups: int,
        sharersWithClicks: int,
        totalCredits: int,
        flaggedCredits: int,
        sameIpCredits: int,
        bothFlaggedAndSameIp: int,
        sameDeviceCredits: int,
        cleanDistinctIpCredits: int,
      }),
      coupons: obj({
        total: int,
        avgDiscountPct: num,
        byPct: list(obj({ pct: int, count: int, redeemedCount: int })),
      }),
      linksByPlatform: list(
        obj({
          platform: nullable(str),
          linkCount: int,
          activeLinkCount: int,
          visits: int,
          starts: int,
          completes: int,
          signups: int,
          paidTickets: int,
        }),
      ),
      orders: obj({
        heldCount: int,
        paidCount: int,
        cancelledOrExpiredCount: int,
        paidTickets: int,
        heldTickets: int,
        checkedInTickets: int,
        surveyCouponRedeemedOrders: int,
        byDay: list(obj({ day: str, paidOrders: int, paidTickets: int })),
        byTier: list(obj({ tierId: str, paidTickets: int, checkedInTickets: int, grossVnd: num })),
      }),
      surveyToOrder: obj({
        minCellSize: int,
        byIntent: list(obj({ bucket: str, surveyedClean: nullable(int), paidBuyers: nullable(int), suppressed: bool })),
        suppressedIntentPaidTotal: nullable(int),
        byArea: list(obj({ bucket: str, surveyedClean: nullable(int), paidBuyers: nullable(int), suppressed: bool })),
        suppressedAreaPaidTotal: nullable(int),
      }),
      pinnedSurveys: list(
        obj({
          ord: int,
          day: str,
          isRemote: bool,
          loc: oneOf('hanoi', 'travel', 'unsure', 'remote'),
          area: list(str),
          vibe: nullable(str),
          dates: list(str),
          slot: nullable(str),
          group: nullable(str),
          price: nullable(str),
          intent: nullable(str),
          bundle: nullable(str),
          merch: list(str),
          acts: list(str),
          trustW: num,
          couponPct: int,
          isAuth: bool,
          hasRef: bool,
          platform: nullable(str),
        }),
      ),
    }),
  ),
  optional,
};
