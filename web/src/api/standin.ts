/*
  The stand-in back: a pretend server that runs entirely in the browser.

  It answers every call in ApiClient in the exact shapes of docs/api.md and the
  Wave 2 / staff RPC contract, so every screen (booking, teaser, survey,
  /p/:code links, and pixel /staff/*) works out of the box without touching
  the hosted Supabase project.

  This file must run under plain Node too (web/scripts/check-standin.ts), so it
  imports no CSS and never reads import.meta.env.
*/
import { createAuthFlag, type ApiClient, type SeatChange } from './client';
import { ApiError } from './errors';
import type {
  AccountDetail,
  AccountListResult,
  AccountSummary,
  AdminTicket,
  AdminTicketStatus,
  ApiErrorCode,
  AuthProviders,
  BankTxCategory,
  Buyer,
  CheckInResult,
  Coupon,
  DeleteProjectionSnapshotResult,
  DoorTicket,
  FundStatus,
  FundTx,
  Hall,
  HallLayout,
  LinkEventType,
  Order,
  OrderStatus,
  OrderTicket,
  Payment,
  PaymentCheck,
  ProjectionConfigRow,
  ProjectionInputs,
  ProjectionPinnedSurvey,
  ProjectionSnapshotRow,
  ReferralMetrics,
  Role,
  SaveProjectionSnapshotInput,
  SearchTicketResult,
  Seat,
  SeatState,
  SiteBanner,
  StaffBankTx,
  StaffLink,
  StaffPayment,
  StaffReferralRow,
  StaffReferralStats,
  StaffResetSurveyResult,
  StaffSetSurveyQualityResult,
  StaffStats,
  StaffSurveySummary,
  SurveyQualityCounts,
  SurveyQualityFilter,
  SurveyQualityFlag,
  SurveyQualityStatus,
  SurveyRecentItem,
  SurveyReward,
  Ticket,
  TicketStatus,
  Tier,
  TierStatus,
  User,
} from './types';

// ---------------------------------------------------------------------------
// Fixed facts
// ---------------------------------------------------------------------------

const DEFAULT_CLOCK = '2027-02-08T13:05:00.000Z';
const DEFAULT_HOLD_SECONDS = 15 * 60;
const MAX_SEATS_PER_ORDER = 10;
const ORDER_PREFIX = 'YT';
const STATE_KEY = 'yrsk.standin.v7';
const PAYMENT_CHECK_GAP_MS = 5000;
const SEEDED_HOLD_UNTIL = '2028-02-08T13:05:00.000Z';
const SURVEY_BASE_PCT = 10;
const REFERRAL_BONUS_PCT = 5;
const REFERRAL_MAX_COUNT = 3;
const REFERRAL_MAX_PCT = 25;

const BANK = { bankName: 'MBBank', bankCode: 'MB', accountNumber: null, accountName: null } as const;
const COPY_NEEDED = { vi: ['[copy needed]'], en: ['[copy needed]'] };

type TierDef = {
  id: string;
  name: { vi: string; en: string };
  vip: boolean;
  quantity: number | null;
  saleStartsAt: string;
  saleEndsAt: string | null;
  opensAfter: string | null;
  priceSteps: { from: string; priceVnd: number }[];
};

const EARLY_BIRD_OPENS = '2027-01-09T13:00:00.000Z';
const TIER_DEFS: TierDef[] = [
  {
    id: 'early-bird',
    name: { vi: 'Early Bird', en: 'Early Bird' },
    vip: false,
    quantity: 100,
    saleStartsAt: EARLY_BIRD_OPENS,
    saleEndsAt: null,
    opensAfter: null,
    priceSteps: [{ from: EARLY_BIRD_OPENS, priceVnd: 150000 }],
  },
  {
    id: 'standard',
    name: { vi: 'Standard', en: 'Standard' },
    vip: false,
    quantity: null,
    saleStartsAt: EARLY_BIRD_OPENS,
    saleEndsAt: null,
    opensAfter: 'early-bird',
    priceSteps: [
      { from: EARLY_BIRD_OPENS, priceVnd: 200000 },
      { from: '2027-03-28T17:00:00.000Z', priceVnd: 250000 },
    ],
  },
  {
    id: 'vip',
    name: { vi: 'VIP', en: 'VIP' },
    vip: true,
    quantity: 40,
    saleStartsAt: '2027-02-08T13:00:00.000Z',
    saleEndsAt: null,
    opensAfter: null,
    priceSteps: [{ from: '2027-02-08T13:00:00.000Z', priceVnd: 400000 }],
  },
];

// ---------------------------------------------------------------------------
// The hall
// ---------------------------------------------------------------------------

type BaseSeat = Omit<Seat, 'state' | 'holdExpiresAt'>;

const LAYOUT: HallLayout = {
  id: 'stand-in-hall',
  name: 'Stand-in hall (not the real venue)',
  standIn: true,
  width: 240,
  height: 256,
  levels: [
    { id: 'downstairs', rows: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'] },
    { id: 'upstairs', rows: ['P', 'Q', 'R', 'S'] },
  ],
};

function buildSeats(): BaseSeat[] {
  const seats: BaseSeat[] = [];
  const add = (level: string, row: string, y: number, perSide: number, leftStartX: number) => {
    for (let i = 0; i < perSide; i++) {
      const n = i + 1;
      seats.push({ id: `${row}${n}`, level, block: 'left', row, number: n, x: leftStartX + i * 10, y, zone: null });
    }
    for (let i = 0; i < perSide; i++) {
      const n = perSide + i + 1;
      seats.push({ id: `${row}${n}`, level, block: 'right', row, number: n, x: 135 + i * 10, y, zone: null });
    }
  };
  const down = LAYOUT.levels[0]?.rows ?? [];
  down.forEach((row, i) => add('downstairs', row, 5 + i * 12, 11, 5));
  const up = LAYOUT.levels[1]?.rows ?? [];
  up.forEach((row, i) => {
    const perSide = i === 0 ? 8 : 9;
    add('upstairs', row, 215 + i * 12, perSide, 105 - (perSide - 1) * 10);
  });
  return seats;
}

const SEATS: BaseSeat[] = buildSeats();
const SEAT_BY_ID = new Map(SEATS.map((s) => [s.id, s]));
const SEAT_SORT = new Map(SEATS.map((s, i) => [s.id, i]));

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Seeded = {
  sold: Map<string, string>;
  held: Map<string, string>;
  blocked: Set<string>;
};

function seedSales(): Seeded {
  const random = seeded(2704);
  const weight = (s: BaseSeat) => {
    const back = s.level === 'upstairs' ? 14 + (s.y - 215) / 12 : (s.y - 5) / 12;
    const offCentre = Math.abs(s.x - 120) / 120;
    return Math.exp(-back / 5) * Math.exp(-2.2 * offCentre * offCentre) + 0.02;
  };
  const keyed = SEATS.map((s) => ({ id: s.id, key: Math.pow(random(), 1 / weight(s)) }));
  keyed.sort((a, b) => b.key - a.key);
  const order = keyed.map((k) => k.id);

  const sold = new Map<string, string>();
  order.slice(0, 72).forEach((id, i) => sold.set(id, i % 9 === 4 ? 'vip' : 'early-bird'));
  const rest = order.slice(72);
  const held = new Map<string, string>();
  for (let i = 0; i < 5; i++) {
    const at = Math.floor(random() * Math.min(rest.length, 120));
    const [id] = rest.splice(at, 1);
    if (id) held.set(id, i < 3 ? 'early-bird' : 'vip');
  }
  const blocked = new Set<string>();
  while (blocked.size < 4 && rest.length) {
    const [id] = rest.splice(Math.floor(random() * rest.length), 1);
    if (id) blocked.add(id);
  }
  return { sold, held, blocked };
}

const SEEDED = seedSales();

// ---------------------------------------------------------------------------
// Seeded staff / survey / link data (for rich stand-in console previews)
// ---------------------------------------------------------------------------

type StoredUser = User & {
  passwordHash: string;
  providers?: string[];
  firstSource?: string | null;
  lastSource?: string | null;
  lastSignInAt?: string | null;
  referralCode?: string | null;
};

type StoredTicket = {
  id: number;
  seatId: string;
  tierId: string;
  basePriceVnd?: number;
  priceVnd: number;
  isEarlyBird?: boolean;
  standing?: boolean;
  editionNumber?: number | null;
  editionTotal?: number | null;
  holderName: string;
  status: TicketStatus;
  code: string | null;
  checkedInAt?: string | null;
  checkedInBy?: { id: string; name: string } | null;
};

type StoredOrder = {
  code: string;
  userId: string;
  status: OrderStatus;
  buyer: Buyer;
  subtotalVnd?: number;
  ebDiscountVnd?: number;
  couponCode?: string | null;
  couponDiscountVnd?: number;
  couponTicketId?: number | null;
  totalVnd: number;
  standing?: boolean;
  source: string | null;
  createdAt: string;
  holdExpiresAt: string;
  paidAt: string | null;
  tickets: StoredTicket[];
};

type StoredCoupon = Coupon & {
  userId: string;
  responseId: string | null;
  usedOrderCode?: string | null;
};

type StoredSurveyResponse = {
  id: string;
  visitorId: string;
  userId: string | null;
  userEmail: string | null;
  linkCode: string | null;
  referrerCode?: string | null;
  surveyVersion: string;
  answers: Record<string, unknown>;
  couponCode: string | null;
  createdAt: string;
  durationMs?: number | null;
  questionMs?: Record<string, number> | null;
  fastQuestionCount?: number;
  nudgeShownCount?: number;
  qualityOverride?: SurveyQualityStatus | null;
  ipClusterCount?: number;
};

type StoredReferral = {
  referrerUserId: string;
  referredUserId: string;
  responseId: string;
  createdAt: string;
};

type StoredLink = {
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
  baseMetrics: {
    visits: number;
    surveyStarts: number;
    surveyCompletedAuth: number;
    surveyCompletedAnon: number;
    signups: number;
    ticketsSold: number;
    revenueVnd: number;
  };
};

type StoredLinkEvent = {
  code: string;
  visitorId: string;
  eventType: LinkEventType;
  createdAt: string;
};

type StoredReferralEvent = {
  code: string;
  visitorId: string;
  userId: string | null;
  eventType: LinkEventType;
  createdAt: string;
};

type DemoDoorTicket = {
  id: number;
  orderCode: string;
  code: string;
  holderName: string;
  buyerPhone: string;
  buyerEmail: string;
  seat: { id: string; level: string; row: string; number: number };
  tier: { id: string; name: { vi: string; en: string }; vip: boolean };
  priceVnd: number;
  status: TicketStatus;
  checkedInAt: string | null;
  checkedInBy: { id: string; name: string } | null;
};

type State = {
  v: 7;
  clockOffsetMs: number;
  holdSeconds: number;
  nextTicketId: number;
  nextLinkSeq: number;
  banner: SiteBanner;
  users: StoredUser[];
  currentUserId: string | null;
  orders: StoredOrder[];
  coupons: StoredCoupon[];
  surveyResponses: StoredSurveyResponse[];
  referrals: StoredReferral[];
  referralEvents: StoredReferralEvent[];
  links: StoredLink[];
  linkEvents: StoredLinkEvent[];
  staffPayments: StaffPayment[];
  bankTransactions: StaffBankTx[];
  demoDoorTickets: DemoDoorTicket[];
  projectionConfigs?: Record<string, ProjectionConfigRow>;
  projectionSnapshots?: (ProjectionSnapshotRow & { createdById?: string })[];
  nextProjectionSnapshotId?: number;
};

function makeSeededLinks(): StoredLink[] {
  return [
    {
      code: 'k7m9x2',
      seq: 5,
      postUrl: null,
      platform: null,
      label: null,
      targetPath: '/',
      claimedBy: null,
      claimedAt: null,
      archived: false,
      createdAt: '2026-12-04T09:00:00.000Z',
      baseMetrics: { visits: 0, surveyStarts: 0, surveyCompletedAuth: 0, surveyCompletedAnon: 0, signups: 0, ticketsSold: 0, revenueVnd: 0 },
    },
    {
      code: 'n4v8q3',
      seq: 4,
      postUrl: 'https://www.facebook.com/groups/yorushikavn/posts/991827361',
      platform: 'facebook',
      label: 'Yorushika VN Group teaser post',
      targetPath: '/',
      claimedBy: 'dwmaanx',
      claimedAt: '2026-12-03T12:10:00.000Z',
      archived: false,
      createdAt: '2026-12-03T12:00:00.000Z',
      baseMetrics: { visits: 342, surveyStarts: 184, surveyCompletedAuth: 96, surveyCompletedAnon: 41, signups: 102, ticketsSold: 18, revenueVnd: 3900000 },
    },
    {
      code: 'r2p6w9',
      seq: 3,
      postUrl: 'https://www.tiktok.com/@kodomare.band/video/744102938',
      platform: 'tiktok',
      label: 'Guitar teaser reel #1',
      targetPath: '/',
      claimedBy: 'Dex',
      claimedAt: '2026-12-03T15:30:00.000Z',
      archived: false,
      createdAt: '2026-12-03T15:00:00.000Z',
      baseMetrics: { visits: 518, surveyStarts: 149, surveyCompletedAuth: 64, surveyCompletedAnon: 52, signups: 68, ticketsSold: 11, revenueVnd: 2250000 },
    },
    {
      code: 't8h3c5',
      seq: 2,
      postUrl: 'https://www.instagram.com/p/DKodoTeaser01/',
      platform: 'instagram',
      label: 'IG bio link',
      targetPath: '/',
      claimedBy: 'Kylain',
      claimedAt: '2026-12-02T10:15:00.000Z',
      archived: false,
      createdAt: '2026-12-02T10:00:00.000Z',
      baseMetrics: { visits: 129, surveyStarts: 74, surveyCompletedAuth: 45, surveyCompletedAnon: 16, signups: 49, ticketsSold: 7, revenueVnd: 1650000 },
    },
    {
      code: 'm5d2z7',
      seq: 1,
      postUrl: null,
      platform: 'flyer',
      label: 'Hanoi indie cafe QR standees',
      targetPath: '/',
      claimedBy: 'dwmaanx',
      claimedAt: '2026-12-01T14:00:00.000Z',
      archived: false,
      createdAt: '2026-12-01T13:30:00.000Z',
      baseMetrics: { visits: 64, surveyStarts: 39, surveyCompletedAuth: 24, surveyCompletedAnon: 9, signups: 26, ticketsSold: 4, revenueVnd: 800000 },
    },
  ];
}

function makeSeededSurveyResponses(): StoredSurveyResponse[] {
  return [
    {
      id: 'resp-seed-noise-2',
      visitorId: 'vid-seed-1',
      userId: null,
      userEmail: null,
      linkCode: 'n4v8q3',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['central'],
        venue_vibe: 'either',
        date_fit: ['2027-04-11'],
        time_slot: 'evening',
        group_size: 'pair',
        price_comfort: '150k',
        purchase_intent: 'just_looking',
        gift_bundle_budget: '1200k_1500k',
        merch_interest: ['tshirt'],
      },
      couponCode: null,
      createdAt: '2026-12-04T06:32:00.000Z',
      durationMs: 14800,
      fastQuestionCount: 1,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 2,
    },
    {
      id: 'resp-seed-1',
      visitorId: 'vid-seed-1',
      userId: 'u-seed-1',
      userEmail: 'minh.anh@example.vn',
      linkCode: 'n4v8q3',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['central', 'tay_ho'],
        venue_vibe: 'seated_theater',
        date_fit: ['2027-04-10', '2027-04-11'],
        time_slot: 'evening',
        group_size: 'pair',
        price_comfort: '250k',
        purchase_intent: 'first_week',
        gift_bundle_budget: '400k_600k',
        merch_interest: ['lightstick', 'postcard', 'charm'],
        other_acts: ['j_pop_rock'],
        staff_note: 'Mong âm thanh vocal rõ và có khu check-in chụp ảnh đẹp nha BTC!',
      },
      couponCode: 'W2-7K4M9Q',
      createdAt: '2026-12-04T06:20:00.000Z',
      durationMs: 36400,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-noise-1',
      visitorId: 'vid-seed-noise-1',
      userId: null,
      userEmail: null,
      linkCode: 'r2p6w9',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['tay_ho'],
        venue_vibe: 'seated_theater',
        date_fit: ['2027-04-03'],
        time_slot: 'afternoon',
        group_size: 'solo',
        price_comfort: '150k',
        purchase_intent: 'first_week',
        gift_bundle_budget: 'standard_only',
      },
      couponCode: null,
      createdAt: '2026-12-04T05:12:00.000Z',
      durationMs: 4200,
      fastQuestionCount: 6,
      nudgeShownCount: 1,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-2',
      visitorId: 'vid-seed-2',
      userId: 'u-seed-2',
      userEmail: 'khanh.linh@example.vn',
      linkCode: 'r2p6w9',
      referrerCode: 'minh27',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['tay_ho', 'central'],
        venue_vibe: 'standing_livehouse',
        date_fit: ['2027-04-11'],
        time_slot: 'evening',
        group_size: 'small_group',
        price_comfort: '350k',
        purchase_intent: 'first_week',
        gift_bundle_budget: '800k_1000k',
        merch_interest: ['tshirt', 'lightstick'],
        other_acts: ['j_pop_rock', 'v_rock'],
        staff_note: 'Đặt lịch ngay từ bây giờ luôn, tụi mình kéo cả nhóm đi!',
      },
      couponCode: 'W2-3P8V2N',
      createdAt: '2026-12-04T03:45:00.000Z',
      durationMs: 42800,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-3',
      visitorId: 'vid-seed-3',
      userId: null,
      userEmail: null,
      linkCode: 'r2p6w9',
      referrerCode: 'minh27',
      surveyVersion: 'wave2',
      answers: {
        location: 'travel',
        hanoi_area: ['central'],
        venue_vibe: 'seated_theater',
        date_fit: ['2027-04-04', '2027-04-11'],
        time_slot: 'afternoon',
        group_size: 'solo',
        price_comfort: '200k',
        purchase_intent: 'closer_to_date',
        gift_bundle_budget: 'standard_only',
        merch_interest: ['postcard'],
        other_acts: ['other_genres'],
        staff_note: 'Hy vọng show kết thúc trước 21h30 để kịp chuyến xe về.',
      },
      couponCode: null,
      createdAt: '2026-12-03T16:10:00.000Z',
      durationMs: 28900,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-4',
      visitorId: 'vid-seed-4',
      userId: 'u-seed-4',
      userEmail: 'tuan.kiet@example.vn',
      linkCode: 't8h3c5',
      referrerCode: 'minh27',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['cau_giay', 'central'],
        venue_vibe: 'either',
        date_fit: ['2027-04-10', '2027-04-11'],
        time_slot: 'either',
        group_size: 'pair',
        price_comfort: '350k',
        purchase_intent: 'first_week',
        gift_bundle_budget: 'depends',
        merch_interest: ['tshirt', 'tote', 'charm'],
        other_acts: ['j_pop_rock', 'other'],
        other_acts_other: 'ZUTOMAYO & n-buna acoustic',
        staff_note: 'Ủng hộ Kodomare hết mình!',
      },
      couponCode: 'W2-9X2H5C',
      createdAt: '2026-12-03T11:30:00.000Z',
      durationMs: 49200,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-5',
      visitorId: 'vid-seed-5',
      userId: null,
      userEmail: null,
      linkCode: 'n4v8q3',
      referrerCode: 'linh27',
      surveyVersion: 'wave2',
      answers: {
        location: 'remote',
        remote_note: 'online_merch',
        merch_interest: ['postcard', 'charm'],
        staff_note: 'Mong sau này có show Sài Gòn!',
      },
      couponCode: null,
      createdAt: '2026-12-02T19:05:00.000Z',
      durationMs: 31500,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-6',
      visitorId: 'vid-seed-6',
      userId: 'u-seed-6',
      userEmail: 'ngoc.mai@example.vn',
      linkCode: 'm5d2z7',
      referrerCode: 'linh27',
      surveyVersion: 'wave2',
      answers: {
        location: 'hanoi',
        hanoi_area: ['other'],
        hanoi_area_other: 'Đống Đa',
        venue_vibe: 'seated_theater',
        date_fit: ['2027-04-03', '2027-04-04', '2027-04-11'],
        time_slot: 'evening',
        group_size: 'small_group',
        price_comfort: '200k',
        purchase_intent: 'closer_to_date',
        gift_bundle_budget: 'standard_only',
        merch_interest: ['lightstick', 'tote'],
        other_acts: ['other_genres'],
        staff_note: 'Có bán lightstick tại cửa luôn thì tiện lắm ạ.',
      },
      couponCode: 'W2-5R6D8M',
      createdAt: '2026-12-02T14:50:00.000Z',
      durationMs: 38600,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
    {
      id: 'resp-seed-7',
      visitorId: 'vid-seed-7',
      userId: 'u-seed-7',
      userEmail: 'hoang.nam@example.vn',
      linkCode: 'n4v8q3',
      surveyVersion: 'wave2',
      answers: {
        location: 'unsure',
        hanoi_area: ['central'],
        venue_vibe: 'either',
        date_fit: ['2027-04-11'],
        time_slot: 'either',
        group_size: 'solo',
        price_comfort: '450k_plus',
        purchase_intent: 'depends',
        gift_bundle_budget: '1200k_1500k',
        merch_interest: ['tshirt', 'lightstick', 'charm', 'postcard'],
        other_acts: ['j_pop_rock', 'v_rock'],
        staff_note: 'Hạng TRIBUTE nếu có poster ký tên band thì cháy luôn!',
      },
      couponCode: 'W2-4B9T7K',
      createdAt: '2026-12-02T09:15:00.000Z',
      durationMs: 44100,
      fastQuestionCount: 0,
      nudgeShownCount: 0,
      qualityOverride: null,
      ipClusterCount: 1,
    },
  ];
}

function makeSeededPayments(): StaffPayment[] {
  return [
    {
      id: 101,
      sepayId: '92741',
      source: 'poll',
      amountVnd: 300000,
      note: 'CK ve Yorushika YT104209 Minh',
      code: 'YT104209',
      bankTime: '2026-12-04T07:12:00.000Z',
      receivedAt: '2026-12-04T07:15:00.000Z',
      status: 'queued',
      reason: 'unknown_code',
      orderCode: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    },
    {
      id: 102,
      sepayId: '92738',
      source: 'poll',
      amountVnd: 380000,
      note: 'YT104202 chuyen thieu 20k',
      code: 'YT104202',
      bankTime: '2026-12-04T05:30:00.000Z',
      receivedAt: '2026-12-04T05:35:00.000Z',
      status: 'queued',
      reason: 'wrong_amount',
      orderCode: 'YT104202',
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    },
    {
      id: 103,
      sepayId: '92710',
      source: 'poll',
      amountVnd: 858000,
      note: 'Chuyen tien an trua',
      code: null,
      bankTime: '2026-12-02T05:10:00.000Z',
      receivedAt: '2026-12-02T05:15:00.000Z',
      status: 'dismissed',
      reason: 'no_code',
      orderCode: null,
      resolvedAt: '2026-12-02T06:00:00.000Z',
      resolvedBy: 'dwmaanx',
      resolutionNote: 'Personal transfer on shared account',
    },
  ];
}

function makeSeededBankTx(): StaffBankTx[] {
  return [
    {
      id: 201,
      sepayId: '92745',
      direction: 'in',
      amountVnd: 2500000,
      accumulatedVnd: 18450000,
      rawNote: 'GOP QUY BTC YRSK DOT 1 DEX',
      displayNote: 'BTC fund contribution #1 (Dex)',
      category: 'fund',
      orderCode: null,
      bankTime: '2026-12-04T08:10:00.000Z',
      receivedAt: '2026-12-04T08:15:00.000Z',
      reviewedAt: '2026-12-04T08:20:00.000Z',
      reviewedBy: 'dwmaanx',
      reviewNote: 'Confirmed',
    },
    {
      id: 202,
      sepayId: '92742',
      direction: 'in',
      amountVnd: 2000000,
      accumulatedVnd: 15950000,
      rawNote: 'QUY BTC KODOMARE KYLAIN',
      displayNote: 'BTC fund contribution #1 (Kylain)',
      category: 'fund',
      orderCode: null,
      bankTime: '2026-12-03T13:20:00.000Z',
      receivedAt: '2026-12-03T13:25:00.000Z',
      reviewedAt: '2026-12-03T13:40:00.000Z',
      reviewedBy: 'dwmaanx',
      reviewNote: null,
    },
    {
      id: 203,
      sepayId: '92739',
      direction: 'out',
      amountVnd: 320000,
      accumulatedVnd: 13950000,
      rawNote: 'CHI BTC KODOMARE DOMAIN COM',
      displayNote: 'Domain registration kodomare.com',
      category: 'expense',
      orderCode: null,
      bankTime: '2026-12-04T09:05:00.000Z',
      receivedAt: '2026-12-04T09:10:00.000Z',
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: null,
    },
    {
      id: 204,
      sepayId: '92710',
      direction: 'in',
      amountVnd: 858000,
      accumulatedVnd: 14270000,
      rawNote: 'NGUYEN VAN A CHUYEN TIEN',
      displayNote: null,
      category: 'personal_ignored',
      orderCode: null,
      bankTime: '2026-12-02T05:10:00.000Z',
      receivedAt: '2026-12-02T05:15:00.000Z',
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: null,
    },
    {
      id: 205,
      sepayId: '92705',
      direction: 'in',
      amountVnd: 400000,
      accumulatedVnd: 13412000,
      rawNote: 'YT104201',
      displayNote: 'Ticket YT104201',
      category: 'ticket',
      orderCode: 'YT104201',
      bankTime: '2026-12-01T14:22:00.000Z',
      receivedAt: '2026-12-01T14:25:00.000Z',
      reviewedAt: '2026-12-01T14:30:00.000Z',
      reviewedBy: 'system',
      reviewNote: null,
    },
  ];
}

function makeSeededDoorTickets(): DemoDoorTicket[] {
  return [
    {
      id: 9001,
      orderCode: 'YT104201',
      code: 'YRSK2027VIP00001',
      holderName: 'Nguyễn Minh Anh',
      buyerPhone: '0912345001',
      buyerEmail: 'minh.anh@example.vn',
      seat: { id: 'B8', level: 'downstairs', row: 'B', number: 8 },
      tier: { id: 'vip', name: { vi: 'VIP', en: 'VIP' }, vip: true },
      priceVnd: 400000,
      status: 'valid',
      checkedInAt: null,
      checkedInBy: null,
    },
    {
      id: 9002,
      orderCode: 'YT104202',
      code: 'YRSK2027STD00002',
      holderName: 'Trần Khánh Linh',
      buyerPhone: '0987654002',
      buyerEmail: 'khanh.linh@example.vn',
      seat: { id: 'E12', level: 'downstairs', row: 'E', number: 12 },
      tier: { id: 'early-bird', name: { vi: 'Early Bird', en: 'Early Bird' }, vip: false },
      priceVnd: 150000,
      status: 'valid',
      checkedInAt: null,
      checkedInBy: null,
    },
    {
      id: 9003,
      orderCode: 'YT104203',
      code: 'YRSK2027VIP00003',
      holderName: 'Lê Tuấn Kiệt',
      buyerPhone: '0901122003',
      buyerEmail: 'tuan.kiet@example.vn',
      seat: { id: 'C10', level: 'downstairs', row: 'C', number: 10 },
      tier: { id: 'vip', name: { vi: 'VIP', en: 'VIP' }, vip: true },
      priceVnd: 400000,
      status: 'valid',
      checkedInAt: '2027-04-11T11:18:00.000Z',
      checkedInBy: { id: 'staff-kylain', name: 'Kylain' },
    },
  ];
}

function makeSeededUsers(): StoredUser[] {
  return [
    {
      id: 'u-seed-1',
      email: 'minh.anh@example.vn',
      role: 'buyer',
      name: 'Nguyễn Minh Anh',
      phone: '0912345001',
      createdAt: '2026-12-04T06:15:00.000Z',
      passwordHash: hashPassword('minh.anh@example.vn', 'previewpass'),
      providers: ['google'],
      firstSource: 'n4v8q3',
      lastSource: 'n4v8q3',
      lastSignInAt: '2026-12-04T06:22:00.000Z',
      referralCode: 'minh27',
    },
    {
      id: 'u-seed-2',
      email: 'khanh.linh@example.vn',
      role: 'buyer',
      name: 'Trần Khánh Linh',
      phone: '0987654002',
      createdAt: '2026-12-04T03:40:00.000Z',
      passwordHash: hashPassword('khanh.linh@example.vn', 'previewpass'),
      providers: ['discord'],
      firstSource: 'r2p6w9',
      lastSource: 'r2p6w9',
      lastSignInAt: '2026-12-04T03:48:00.000Z',
      referralCode: 'linh27',
    },
    {
      id: 'u-seed-4',
      email: 'tuan.kiet@example.vn',
      role: 'buyer',
      name: 'Lê Tuấn Kiệt',
      phone: '0901122003',
      createdAt: '2026-12-03T11:20:00.000Z',
      passwordHash: hashPassword('tuan.kiet@example.vn', 'previewpass'),
      providers: ['google', 'email'],
      firstSource: 't8h3c5',
      lastSource: 't8h3c5',
      lastSignInAt: '2026-12-03T11:35:00.000Z',
      referralCode: 'kiet27',
    },
    {
      id: 'u-seed-6',
      email: 'ngoc.mai@example.vn',
      role: 'buyer',
      name: 'Phạm Ngọc Mai',
      phone: '0938112244',
      createdAt: '2026-12-02T14:40:00.000Z',
      passwordHash: hashPassword('ngoc.mai@example.vn', 'previewpass'),
      providers: ['email'],
      firstSource: 'm5d2z7',
      lastSource: 'm5d2z7',
      lastSignInAt: '2026-12-02T14:55:00.000Z',
      referralCode: 'mai27',
    },
    {
      id: 'u-seed-7',
      email: 'hoang.nam@example.vn',
      role: 'buyer',
      name: 'Đỗ Hoàng Nam',
      phone: null,
      createdAt: '2026-12-02T09:05:00.000Z',
      passwordHash: hashPassword('hoang.nam@example.vn', 'previewpass'),
      providers: ['google'],
      firstSource: 'n4v8q3',
      lastSource: 'n4v8q3',
      lastSignInAt: '2026-12-02T09:18:00.000Z',
    },
    {
      id: 'u-staff-mktg',
      email: 'marketing@kodomare.preview',
      role: 'marketing',
      name: 'dwmaanx (Marketing)',
      phone: '0911002200',
      createdAt: '2026-12-01T08:00:00.000Z',
      passwordHash: hashPassword('marketing@kodomare.preview', 'previewpass'),
      providers: ['discord'],
      firstSource: null,
      lastSource: null,
      lastSignInAt: '2026-12-04T09:00:00.000Z',
    },
    {
      id: 'u-staff-door',
      email: 'door@kodomare.preview',
      role: 'door',
      name: 'Kylain (Door)',
      phone: '0911003300',
      createdAt: '2026-12-01T08:05:00.000Z',
      passwordHash: hashPassword('door@kodomare.preview', 'previewpass'),
      providers: ['discord'],
      firstSource: null,
      lastSource: null,
      lastSignInAt: '2026-12-04T08:30:00.000Z',
    },
  ];
}

function makeSeededCoupons(): StoredCoupon[] {
  return [
    {
      code: 'W2-7K4M9Q',
      source: 'survey_wave2',
      discountVnd: null,
      discountPct: 20,
      shareable: true,
      maxUses: 2,
      usesCount: 0,
      status: 'active',
      createdAt: '2026-12-04T06:20:00.000Z',
      userId: 'u-seed-1',
      responseId: 'resp-seed-1',
    },
    {
      code: 'W2-3P8V2N',
      source: 'survey_wave2',
      discountVnd: null,
      discountPct: 15,
      shareable: true,
      maxUses: 2,
      usesCount: 0,
      status: 'active',
      createdAt: '2026-12-04T03:45:00.000Z',
      userId: 'u-seed-2',
      responseId: 'resp-seed-2',
    },
    {
      code: 'W2-9X2H5C',
      source: 'survey_wave2',
      discountVnd: null,
      discountPct: 10,
      shareable: true,
      maxUses: 2,
      usesCount: 0,
      status: 'active',
      createdAt: '2026-12-03T11:30:00.000Z',
      userId: 'u-seed-4',
      responseId: 'resp-seed-4',
    },
    {
      code: 'W2-5R6D8M',
      source: 'survey_wave2',
      discountVnd: null,
      discountPct: 10,
      shareable: true,
      maxUses: 2,
      usesCount: 0,
      status: 'active',
      createdAt: '2026-12-02T14:50:00.000Z',
      userId: 'u-seed-6',
      responseId: 'resp-seed-6',
    },
    {
      code: 'W2-4B9T7K',
      source: 'survey_wave2',
      discountVnd: null,
      discountPct: 10,
      shareable: true,
      maxUses: 2,
      usesCount: 0,
      status: 'active',
      createdAt: '2026-12-02T09:15:00.000Z',
      userId: 'u-seed-7',
      responseId: 'resp-seed-7',
    },
  ];
}

function makeSeededReferralEvents(): StoredReferralEvent[] {
  const out: StoredReferralEvent[] = [];
  const push = (
    code: string,
    visitorId: string,
    eventType: LinkEventType,
    createdAt: string,
    userId: string | null = null,
  ) => {
    out.push({ code, visitorId, userId, eventType, createdAt });
  };

  // minh27 (u-seed-1): 14 unique visits, 8 starts, 3 signups, 2 auth + 1 anon completions
  push('minh27', 'vid-seed-2', 'visit', '2026-12-04T03:30:00.000Z', 'u-seed-2');
  push('minh27', 'vid-seed-2', 'survey_start', '2026-12-04T03:35:00.000Z', 'u-seed-2');
  push('minh27', 'vid-seed-2', 'signup', '2026-12-04T03:40:00.000Z', 'u-seed-2');
  push('minh27', 'vid-seed-2', 'survey_complete', '2026-12-04T03:45:00.000Z', 'u-seed-2');

  push('minh27', 'vid-seed-4', 'visit', '2026-12-03T11:10:00.000Z', 'u-seed-4');
  push('minh27', 'vid-seed-4', 'survey_start', '2026-12-03T11:15:00.000Z', 'u-seed-4');
  push('minh27', 'vid-seed-4', 'signup', '2026-12-03T11:20:00.000Z', 'u-seed-4');
  push('minh27', 'vid-seed-4', 'survey_complete', '2026-12-03T11:30:00.000Z', 'u-seed-4');

  push('minh27', 'vid-seed-3', 'visit', '2026-12-03T16:00:00.000Z', null);
  push('minh27', 'vid-seed-3', 'survey_start', '2026-12-03T16:04:00.000Z', null);
  push('minh27', 'vid-seed-3', 'survey_complete', '2026-12-03T16:10:00.000Z', null);

  for (let i = 1; i <= 11; i++) {
    const vid = `vid-ref-minh-${i}`;
    const ts = `2026-12-04T0${Math.min(9, 1 + (i % 8))}:${String(10 + i * 3).padStart(2, '0')}:00.000Z`;
    push('minh27', vid, 'visit', ts);
    if (i <= 5) push('minh27', vid, 'survey_start', ts);
    if (i === 1) push('minh27', vid, 'signup', ts);
  }

  // linh27 (u-seed-2): 9 unique visits, 5 starts, 2 signups, 1 auth + 1 anon completions
  push('linh27', 'vid-seed-6', 'visit', '2026-12-02T14:30:00.000Z', 'u-seed-6');
  push('linh27', 'vid-seed-6', 'survey_start', '2026-12-02T14:35:00.000Z', 'u-seed-6');
  push('linh27', 'vid-seed-6', 'signup', '2026-12-02T14:40:00.000Z', 'u-seed-6');
  push('linh27', 'vid-seed-6', 'survey_complete', '2026-12-02T14:50:00.000Z', 'u-seed-6');

  push('linh27', 'vid-seed-5', 'visit', '2026-12-02T18:55:00.000Z', null);
  push('linh27', 'vid-seed-5', 'survey_start', '2026-12-02T18:58:00.000Z', null);
  push('linh27', 'vid-seed-5', 'survey_complete', '2026-12-02T19:05:00.000Z', null);

  for (let i = 1; i <= 7; i++) {
    const vid = `vid-ref-linh-${i}`;
    const ts = `2026-12-04T0${Math.min(8, i)}:${String(12 + i * 4).padStart(2, '0')}:00.000Z`;
    push('linh27', vid, 'visit', ts);
    if (i <= 3) push('linh27', vid, 'survey_start', ts);
    if (i === 1) push('linh27', vid, 'signup', ts);
  }

  // kiet27 (u-seed-4): 6 unique visits, 2 starts, 1 anon completion
  for (let i = 1; i <= 6; i++) {
    const vid = `vid-ref-kiet-${i}`;
    const ts = `2026-12-03T1${Math.min(9, 2 + i)}:15:00.000Z`;
    push('kiet27', vid, 'visit', ts);
    if (i <= 2) push('kiet27', vid, 'survey_start', ts);
    if (i === 1) push('kiet27', vid, 'survey_complete', ts);
  }

  // mai27 (u-seed-6): 3 unique visits, 1 start
  for (let i = 1; i <= 3; i++) {
    const vid = `vid-ref-mai-${i}`;
    const ts = `2026-12-03T0${5 + i}:20:00.000Z`;
    push('mai27', vid, 'visit', ts);
    if (i === 1) push('mai27', vid, 'survey_start', ts);
  }

  return out;
}

function freshState(): State {
  return {
    v: 7,
    clockOffsetMs: Date.parse(DEFAULT_CLOCK) - Date.now(),
    holdSeconds: DEFAULT_HOLD_SECONDS,
    nextTicketId: 1,
    nextLinkSeq: 6,
    banner: {
      enabled: false,
      level: 'warning',
      message: { vi: '', en: '' },
      updatedAt: null,
    },
    users: makeSeededUsers(),
    currentUserId: null,
    orders: [],
    coupons: makeSeededCoupons(),
    surveyResponses: makeSeededSurveyResponses(),
    referrals: [
      {
        referrerUserId: 'u-seed-1',
        referredUserId: 'u-seed-2',
        responseId: 'resp-seed-2',
        createdAt: '2026-12-04T03:45:00.000Z',
      },
      {
        referrerUserId: 'u-seed-1',
        referredUserId: 'u-seed-4',
        responseId: 'resp-seed-4',
        createdAt: '2026-12-03T11:30:00.000Z',
      },
      {
        referrerUserId: 'u-seed-2',
        referredUserId: 'u-seed-6',
        responseId: 'resp-seed-6',
        createdAt: '2026-12-02T14:50:00.000Z',
      },
    ],
    referralEvents: makeSeededReferralEvents(),
    links: makeSeededLinks(),
    linkEvents: [],
    staffPayments: makeSeededPayments(),
    bankTransactions: makeSeededBankTx(),
    demoDoorTickets: makeSeededDoorTickets(),
    projectionConfigs: {},
    projectionSnapshots: [],
    nextProjectionSnapshotId: 1,
  };
}

function session(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function load(): State {
  try {
    const raw = session()?.getItem(STATE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as State;
      if (
        saved &&
        saved.v === 7 &&
        Array.isArray(saved.users) &&
        Array.isArray(saved.orders) &&
        Array.isArray(saved.referrals) &&
        Array.isArray(saved.referralEvents) &&
        saved.banner
      ) {
        return saved;
      }
    }
  } catch {
    // Unreadable or refused: start fresh.
  }
  return freshState();
}

let state: State = load();
const auth = createAuthFlag(state.currentUserId !== null);

function save(): void {
  try {
    session()?.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // No sessionStorage (Node, private mode): lives in memory.
  }
}

let delayMs: number | null = null;
const failures = new Map<keyof ApiClient, { code: ApiErrorCode; details?: Record<string, unknown> }>();
const failedLogins = new Map<string, number[]>();
let lastPaymentCheckAt = -Infinity;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const nowMs = () => Date.now() + state.clockOffsetMs;
const nowIso = () => new Date(nowMs()).toISOString();

const STATUS_OF: Record<ApiErrorCode, number> = {
  bad_request: 400,
  login_needed: 401,
  not_allowed: 403,
  not_found: 404,
  rate_limited: 429,
  seat_taken: 409,
  seat_blocked: 409,
  tier_not_on_sale: 409,
  tier_sold_out: 409,
  too_many_seats: 409,
  order_not_held: 409,
  checked_in: 409,
  not_queued: 409,
  code_taken: 409,
  already_claimed: 409,
  cannot_demote_self: 409,
  already_cancelled: 409,
  survey_closed: 410,
  coupon_expired: 409,
  coupon_unavailable: 409,
  wrong_login: 400,
  email_taken: 422,
  too_many_attempts: 429,
  confirm_email: 400,
  network: 0,
  bad_response: 502,
};

const fail = (code: ApiErrorCode, message: string, details: Record<string, unknown> = {}) =>
  new ApiError(STATUS_OF[code], code, message, details);

const badRequest = (message: string, field: string) => fail('bad_request', message, { field });

function hashPassword(email: string, password: string): string {
  let h = 0x811c9dc5;
  const text = `${email}\u0000${password}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fnv1a:${h.toString(16)}:${password.length}`;
}

function randomInt(below: number): number {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1);
    c.getRandomValues(buf);
    return (buf[0] ?? 0) % below;
  }
  return Math.floor(Math.random() * below);
}

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SHORT_LINK_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

function newTicketCode(): string {
  let out = '';
  for (let i = 0; i < 16; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

function newCouponCode(): string {
  let out = 'W2-';
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

function newShortCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let out = '';
    for (let i = 0; i < 6; i++) out += SHORT_LINK_ALPHABET[randomInt(SHORT_LINK_ALPHABET.length)];
    if (!state.links.some((l) => l.code === out)) return out;
  }
  throw new Error('Could not generate unique link code');
}

function newReferralCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let out = '';
    for (let i = 0; i < 6; i++) out += SHORT_LINK_ALPHABET[randomInt(SHORT_LINK_ALPHABET.length)];
    if (!state.users.some((u) => u.referralCode === out)) return out;
  }
  throw new Error('Could not generate unique referral code');
}

function ensureUserReferralCode(user: StoredUser): string {
  if (user.referralCode && /^[a-z0-9]{4,16}$/i.test(user.referralCode)) {
    return user.referralCode.toLowerCase();
  }
  const code = newReferralCode();
  user.referralCode = code;
  return code;
}

function findWave2SurveyCoupon(userId: string): StoredCoupon | undefined {
  return state.coupons.find(
    (c) =>
      c.userId === userId &&
      (c.source === 'survey:wave2' || c.source === 'survey_wave2' || c.source.startsWith('survey:')),
  );
}

function countUserReferrals(userId: string): number {
  const unique = new Set(state.referrals.filter((r) => r.referrerUserId === userId).map((r) => r.referredUserId));
  return unique.size;
}

function buildSurveyReward(user: StoredUser): SurveyReward {
  const emailLower = user.email.toLowerCase();
  const coupon = findWave2SurveyCoupon(user.id);
  const completed =
    Boolean(coupon) ||
    state.surveyResponses.some(
      (r) => r.userId === user.id || (r.userEmail !== null && r.userEmail.toLowerCase() === emailLower),
    );
  const referralCount = countUserReferrals(user.id);
  const computedPct = completed
    ? Math.min(REFERRAL_MAX_PCT, SURVEY_BASE_PCT + Math.min(REFERRAL_MAX_COUNT, referralCount) * REFERRAL_BONUS_PCT)
    : 0;
  const discountPct = completed ? Math.max(computedPct, coupon?.discountPct ?? 0) : 0;
  const referralCode = completed ? ensureUserReferralCode(user) : (user.referralCode ?? null);

  return {
    completed,
    discountPct,
    basePct: SURVEY_BASE_PCT,
    bonusPerReferralPct: REFERRAL_BONUS_PCT,
    maxPct: REFERRAL_MAX_PCT,
    referralCount,
    maxReferrals: REFERRAL_MAX_COUNT,
    referralCode,
    couponStatus: coupon?.status ?? null,
  };
}

function recomputeUserSurveyDiscount(userId: string): void {
  const coupon = findWave2SurveyCoupon(userId);
  if (!coupon || coupon.status !== 'active') return;
  const count = countUserReferrals(userId);
  coupon.discountPct = Math.min(REFERRAL_MAX_PCT, SURVEY_BASE_PCT + Math.min(REFERRAL_MAX_COUNT, count) * REFERRAL_BONUS_PCT);
  coupon.discountVnd = null;
}

const SURVEY_QUALITY_FLAGS: readonly SurveyQualityFlag[] = [
  'duplicate_device',
  'ip_burst',
  'too_fast',
  'all_options_mash',
  'straight_line',
  'budget_mismatch',
  'gibberish_text',
];

const FIRST_OPTION_BY_Q: Record<string, readonly string[]> = {
  location: ['hanoi'],
  hanoi_area: ['tay_ho'],
  venue_vibe: ['seated_theater'],
  time_slot: ['afternoon'],
  group_size: ['solo'],
  price_comfort: ['150k', '150k_200k'],
  purchase_intent: ['first_week'],
  gift_bundle_budget: ['standard_only'],
};

const LAST_OPTION_BY_Q: Record<string, readonly string[]> = {
  location: ['unsure', 'remote'],
  hanoi_area: ['other'],
  venue_vibe: ['either'],
  time_slot: ['either'],
  group_size: ['big_group'],
  price_comfort: ['450k_plus', 'any_price'],
  purchase_intent: ['just_looking'],
  gift_bundle_budget: ['depends'],
};

const CHOICE_QUESTION_IDS = [
  'location',
  'hanoi_area',
  'remote_note',
  'venue_vibe',
  'date_fit',
  'time_slot',
  'group_size',
  'price_comfort',
  'purchase_intent',
  'gift_bundle_budget',
  'merch_interest',
  'other_acts',
] as const;

const FREE_TEXT_ANSWER_KEYS = [
  'staff_note',
  'hanoi_area_other',
  'other_acts_other',
  'song_note',
  'song_wish',
] as const;

function looksLikeGibberish(raw: string): boolean {
  const text = raw.trim();
  if (text.length < 4) return false;
  if (/(.)\1{4,}/iu.test(text)) return true;
  if (/(asdf|qwer|zxcv|hjkl|uiop|dfgh|cvbn|jklm|fghj)/i.test(text)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{7,}/i.test(text)) return true;
  const compact = text.toLowerCase().replace(/\s+/g, '');
  if (compact.length >= 10 && new Set(compact).size <= 3) return true;
  return false;
}

type EvaluatedSurveyQuality = {
  qualityStatus: SurveyQualityStatus;
  qualityAutoStatus: SurveyQualityStatus;
  qualityOverride: SurveyQualityStatus | null;
  qualityFlags: SurveyQualityFlag[];
  ipClusterCount: number;
  deviceResponseCount: number;
};

function evaluateSurveyQuality(
  resp: StoredSurveyResponse,
  versionResponses: StoredSurveyResponse[],
): EvaluatedSurveyQuality {
  const flags: SurveyQualityFlag[] = [];

  // 1. duplicate_device — 2nd+ submission from the exact same visitorId in this version
  const sameVisitor = versionResponses
    .map((r, idx) => ({ r, idx, ts: Date.parse(r.createdAt) || 0 }))
    .filter((entry) => entry.r.visitorId === resp.visitorId)
    .sort((a, b) => a.ts - b.ts || b.idx - a.idx);
  const deviceResponseCount = Math.max(1, sameVisitor.length);
  const rankOnDevice = sameVisitor.findIndex((entry) => entry.r.id === resp.id);
  if (deviceResponseCount > 1 && rankOnDevice > 0) {
    flags.push('duplicate_device');
  }

  // 2. ip_burst — 4+ responses from same IP cluster
  const ipClusterCount = Math.max(1, resp.ipClusterCount ?? 1);
  if (ipClusterCount >= 4) {
    flags.push('ip_burst');
  }

  // 3. too_fast — telemetry duration < 8s across >= 4 choice answers, or 4+ fast questions
  const answers = resp.answers ?? {};
  let answeredChoiceCount = 0;
  for (const qid of CHOICE_QUESTION_IDS) {
    const val = answers[qid];
    if ((typeof val === 'string' && val.trim() !== '') || (Array.isArray(val) && val.length > 0)) {
      answeredChoiceCount += 1;
    }
  }
  const hasDuration = typeof resp.durationMs === 'number' && Number.isFinite(resp.durationMs) && resp.durationMs >= 0;
  const fastCount = typeof resp.fastQuestionCount === 'number' ? resp.fastQuestionCount : 0;
  const isRemote = answers.location === 'remote';
  const minTotalMs = isRemote ? 2500 : 10000;
  const minChoiceForDuration = isRemote ? 2 : 4;
  if ((hasDuration && answeredChoiceCount >= minChoiceForDuration && (resp.durationMs as number) < minTotalMs) || fastCount >= 4) {
    flags.push('too_fast');
  }

  // 4. all_options_mash — ticking every option across >= 2 multi-select questions
  let maxedMultiCount = 0;
  if (Array.isArray(answers.date_fit) && answers.date_fit.length >= 4) maxedMultiCount += 1;
  if (Array.isArray(answers.merch_interest) && answers.merch_interest.length >= 5) maxedMultiCount += 1;
  if (Array.isArray(answers.other_acts) && answers.other_acts.length >= 4) maxedMultiCount += 1;
  if (maxedMultiCount >= 2) {
    flags.push('all_options_mash');
  }

  // 5. straight_line — picking all-first or all-last options across >= 5 Hanoi choice questions quickly (<22s)
  if (!isRemote && (!hasDuration || (resp.durationMs as number) < 22000)) {
    let singleAnswered = 0;
    let allFirst = true;
    let allLast = true;
    for (const [qid, firstVals] of Object.entries(FIRST_OPTION_BY_Q)) {
      const rawVal = answers[qid];
      const val =
        typeof rawVal === 'string'
          ? rawVal
          : Array.isArray(rawVal) && rawVal.length === 1 && typeof rawVal[0] === 'string'
            ? rawVal[0]
            : null;
      if (val !== null && val.trim() !== '') {
        singleAnswered += 1;
        if (!firstVals.includes(val)) allFirst = false;
        if (!(LAST_OPTION_BY_Q[qid] ?? []).includes(val)) allLast = false;
      }
    }
    if (singleAnswered >= 5 && (allFirst || allLast)) {
      flags.push('straight_line');
    }
  }

  // 6. budget_mismatch — lowest ticket ceiling (150k) paired with highest luxury bundle budget
  if (
    (answers.price_comfort === '150k' || answers.price_comfort === '150k_200k') &&
    answers.gift_bundle_budget === '1200k_1500k'
  ) {
    flags.push('budget_mismatch');
  }

  // 7. gibberish_text — keyboard mash / repeated-char spam in free-text fields
  for (const key of FREE_TEXT_ANSWER_KEYS) {
    const val = answers[key];
    if (typeof val === 'string' && looksLikeGibberish(val)) {
      flags.push('gibberish_text');
      break;
    }
  }

  const qualityAutoStatus: SurveyQualityStatus = flags.length > 0 ? 'flagged' : 'clean';
  const qualityOverride: SurveyQualityStatus | null = resp.qualityOverride ?? null;
  const qualityStatus: SurveyQualityStatus = qualityOverride ?? qualityAutoStatus;

  return {
    qualityStatus,
    qualityAutoStatus,
    qualityOverride,
    qualityFlags: flags,
    ipClusterCount,
    deviceResponseCount,
  };
}

function creditReferrerIfEligible(
  referredUserId: string,
  rawReferrerCode: string | null | undefined,
  responseId: string,
  visitorId?: string | null,
): void {
  if (!rawReferrerCode) return;
  const cleanCode = rawReferrerCode.trim().toLowerCase();
  if (!/^[a-z0-9]{4,16}$/.test(cleanCode)) return;
  const referrer = state.users.find((u) => u.referralCode?.toLowerCase() === cleanCode);
  if (!referrer) return;
  // Block self-referral
  if (referrer.id === referredUserId) return;
  // Block duplicate credit for the same referred friend
  if (state.referrals.some((r) => r.referredUserId === referredUserId)) return;
  // Referrer must have completed survey / hold a Wave 2 coupon
  const referrerCoupon = findWave2SurveyCoupon(referrer.id);
  if (!referrerCoupon) return;

  // Same-device anti-farming guard (REQ-015):
  // Block if this device (visitorId) belongs to the referrer OR already submitted a signed-in Wave 2
  // response under another account. Anonymous-to-login rescue on a fresh device still passes cleanly.
  const cleanVid = visitorId?.trim();
  if (cleanVid) {
    const usedByReferrer = state.surveyResponses.some(
      (r) => r.userId === referrer.id && r.visitorId === cleanVid,
    );
    if (usedByReferrer) return;

    const usedByAnotherAccount = state.surveyResponses.some(
      (r) =>
        r.surveyVersion === 'wave2' &&
        r.id !== responseId &&
        r.userId !== null &&
        r.userId !== referredUserId &&
        r.visitorId === cleanVid,
    );
    if (usedByAnotherAccount) return;
  }

  const existingCount = countUserReferrals(referrer.id);
  if (existingCount >= REFERRAL_MAX_COUNT) return;

  state.referrals.push({
    referrerUserId: referrer.id,
    referredUserId,
    responseId,
    createdAt: new Date().toISOString(),
  });
  const nextCount = Math.min(REFERRAL_MAX_COUNT, existingCount + 1);
  const nextPct = Math.min(REFERRAL_MAX_PCT, SURVEY_BASE_PCT + nextCount * REFERRAL_BONUS_PCT);
  if (referrerCoupon.status === 'active') {
    referrerCoupon.discountPct = Math.max(referrerCoupon.discountPct ?? SURVEY_BASE_PCT, nextPct);
    referrerCoupon.discountVnd = null;
  }
}

function newOrderCode(): string {
  for (let i = 0; i < 50; i++) {
    const code = ORDER_PREFIX + String(randomInt(1_000_000)).padStart(6, '0');
    if (!state.orders.some((o) => o.code === code)) return code;
  }
  throw new Error('Could not find a free order code');
}

function newUserId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const hex = () => randomInt(16).toString(16);
  const part = (n: number) => Array.from({ length: n }, hex).join('');
  return `${part(8)}-${part(4)}-4${part(3)}-${(8 + randomInt(4)).toString(16)}${part(3)}-${part(12)}`;
}

function logInAs(user: StoredUser | null): void {
  state.currentUserId = user?.id ?? null;
  auth.set(user !== null);
}

function cleanEmail(v: unknown, field = 'email'): string {
  if (typeof v !== 'string') throw badRequest('Email is required', field);
  const email = v.trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email does not look right', field);
  return email;
}

function cleanName(v: unknown, field = 'name'): string {
  if (typeof v !== 'string' || !v.trim()) throw badRequest('Name is required', field);
  const name = v.trim().replace(/\s+/g, ' ');
  if (name.length > 60) throw badRequest('Name is at most 60 characters', field);
  return name;
}

function cleanPhone(v: unknown, field = 'phone'): string {
  if (typeof v !== 'string') throw badRequest('Phone is required', field);
  const phone = v.replace(/[\s.()-]/g, '');
  if (!/^\+?\d{9,12}$/.test(phone)) throw badRequest('Phone does not look right', field);
  return phone;
}

function cleanSource(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return s || null;
}

function detectPlatform(url: string | null | undefined): string | null {
  if (!url) return null;
  const u = url.toLowerCase();
  if (u.includes('facebook.com') || u.includes('fb.com') || u.includes('fb.watch')) return 'facebook';
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'instagram';
  if (u.includes('threads.net') || u.includes('threads.com')) return 'threads';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('discord.gg') || u.includes('discord.com')) return 'discord';
  return null;
}

const publicUser = (u: StoredUser): User => ({
  id: u.id,
  email: u.email,
  role: u.role,
  name: u.name,
  phone: u.phone,
  createdAt: u.createdAt,
});

const publicCoupon = ({ userId: _uid, responseId: _rid, ...coupon }: StoredCoupon): Coupon => coupon;

function adminTicketStatus(status: TicketStatus, checkedInAt: string | null | undefined): AdminTicketStatus {
  if (checkedInAt) return 'checked_in';
  if (status === 'released' || status === 'cancelled') return 'cancelled';
  return status;
}

function adminTicketFromOrder(order: StoredOrder, t: StoredTicket): AdminTicket {
  const seat = SEAT_BY_ID.get(t.seatId);
  const tier = TIER_DEFS.find((d) => d.id === t.tierId);
  return {
    id: t.id,
    code: t.status === 'valid' ? t.code : null,
    orderCode: order.code,
    orderStatus: order.status,
    seatId: t.seatId,
    level: seat?.level ?? '',
    row: seat?.row ?? '',
    number: seat?.number ?? 0,
    tierId: t.tierId,
    tierName: tier?.name ?? { vi: t.tierId, en: t.tierId },
    vip: tier?.vip ?? false,
    priceVnd: t.priceVnd,
    holderName: t.holderName,
    status: adminTicketStatus(t.status, t.checkedInAt),
    checkedInAt: t.checkedInAt ?? null,
  };
}

function adminTicketFromDemo(d: DemoDoorTicket): AdminTicket {
  return {
    id: d.id,
    code: d.status === 'valid' ? d.code : null,
    orderCode: d.orderCode,
    orderStatus: d.status === 'cancelled' ? 'cancelled' : 'paid',
    seatId: d.seat.id,
    level: d.seat.level,
    row: d.seat.row,
    number: d.seat.number,
    tierId: d.tier.id,
    tierName: d.tier.name,
    vip: d.tier.vip,
    priceVnd: d.priceVnd,
    holderName: d.holderName,
    status: adminTicketStatus(d.status, d.checkedInAt),
    checkedInAt: d.checkedInAt,
  };
}

function orderFromDemo(d: DemoDoorTicket): Order {
  return {
    code: d.orderCode,
    status: d.status === 'cancelled' ? 'cancelled' : 'paid',
    buyer: { name: d.holderName, phone: d.buyerPhone, email: d.buyerEmail },
    totalVnd: d.status === 'cancelled' ? 0 : d.priceVnd,
    createdAt: '2027-02-01T10:00:00.000Z',
    holdExpiresAt: '2027-02-01T10:15:00.000Z',
    paidAt: '2027-02-01T10:04:00.000Z',
    payment: null,
    tickets: [
      {
        id: d.id,
        orderCode: d.orderCode,
        seat: d.seat,
        tier: d.tier,
        priceVnd: d.priceVnd,
        holderName: d.holderName,
        status: d.status,
        code: d.status === 'valid' ? d.code : null,
        checkedInAt: d.checkedInAt,
      },
    ],
  };
}

function recordReferralEventInternal(
  rawCode: string | null | undefined,
  rawVisitorId: string | null | undefined,
  eventType: LinkEventType,
  actingUserId: string | null,
): boolean {
  const cleanCode = (rawCode ?? '').trim().toLowerCase();
  const vid = (rawVisitorId ?? '').trim();
  if (!cleanCode || !vid || !/^[a-z0-9]{4,16}$/.test(cleanCode)) return false;
  const owner = state.users.find((u) => u.referralCode?.toLowerCase() === cleanCode);
  if (!owner) return false;
  // Block self-clicks by the link owner
  if (actingUserId && owner.id === actingUserId) return false;

  const existing = state.referralEvents.find(
    (e) => e.code === cleanCode && e.visitorId === vid && e.eventType === eventType,
  );
  if (existing) {
    if (!existing.userId && actingUserId) existing.userId = actingUserId;
    return false;
  }

  state.referralEvents.push({
    code: cleanCode,
    visitorId: vid,
    userId: actingUserId,
    eventType,
    createdAt: new Date().toISOString(),
  });
  return true;
}

function computeReferralRow(owner: StoredUser): StaffReferralRow {
  const code = (owner.referralCode ?? '').toLowerCase();
  const ev = state.referralEvents.filter((e) => e.code === code);
  const visits = new Set(ev.filter((e) => e.eventType === 'visit').map((e) => e.visitorId)).size;
  const surveyStarts = new Set(ev.filter((e) => e.eventType === 'survey_start').map((e) => e.visitorId)).size;
  const signups = new Set(ev.filter((e) => e.eventType === 'signup').map((e) => e.visitorId)).size;

  const matchingResponses = state.surveyResponses.filter(
    (r) => r.referrerCode?.toLowerCase() === code && r.userId !== owner.id,
  );
  const authVids = new Set<string>();
  const anonVids = new Set<string>();
  for (const r of matchingResponses) {
    if (r.userId !== null) authVids.add(r.visitorId);
    else anonVids.add(r.visitorId);
  }
  for (const e of ev) {
    if (e.eventType !== 'survey_complete') continue;
    if (e.userId !== null) authVids.add(e.visitorId);
    else anonVids.add(e.visitorId);
  }
  for (const vid of authVids) anonVids.delete(vid);

  const surveyCompletedAuth = authVids.size;
  const surveyCompletedAnon = anonVids.size;
  const creditedReferrals = countUserReferrals(owner.id);

  // Attribute paid orders & seeded valid tickets of referred users
  const referredUserIds = new Set<string>();
  for (const ref of state.referrals) {
    if (ref.referrerUserId === owner.id) referredUserIds.add(ref.referredUserId);
  }
  for (const r of matchingResponses) {
    if (r.userId) referredUserIds.add(r.userId);
  }
  for (const e of ev) {
    if (e.userId && e.userId !== owner.id) referredUserIds.add(e.userId);
  }
  const referredEmails = new Set<string>();
  for (const uid of referredUserIds) {
    const u = state.users.find((x) => x.id === uid);
    if (u?.email) referredEmails.add(u.email.toLowerCase());
  }

  let ticketsSold = 0;
  let revenueVnd = 0;
  for (const o of state.orders) {
    if (o.status !== 'paid' || !referredUserIds.has(o.userId)) continue;
    for (const t of o.tickets) {
      if (t.status === 'valid') {
        ticketsSold += 1;
        revenueVnd += t.priceVnd;
      }
    }
  }
  for (const d of state.demoDoorTickets) {
    if (d.status === 'valid' && referredEmails.has(d.buyerEmail.toLowerCase())) {
      ticketsSold += 1;
      revenueVnd += d.priceVnd;
    }
  }

  const conversionPct =
    visits > 0 ? Math.round(((surveyCompletedAuth + surveyCompletedAnon) / visits) * 1000) / 10 : 0;

  let lastActivityAt: string | null = null;
  const considerTime = (iso: string | null | undefined) => {
    if (!iso) return;
    if (!lastActivityAt || Date.parse(iso) > Date.parse(lastActivityAt)) lastActivityAt = iso;
  };
  for (const e of ev) considerTime(e.createdAt);
  for (const r of matchingResponses) considerTime(r.createdAt);
  for (const ref of state.referrals) {
    if (ref.referrerUserId === owner.id) considerTime(ref.createdAt);
  }

  const metrics: ReferralMetrics = {
    visits,
    surveyStarts,
    surveyCompletedAuth,
    surveyCompletedAnon,
    signups,
    conversionPct,
    ticketsSold,
    revenueVnd,
  };

  return {
    userId: owner.id,
    email: owner.email,
    name: owner.name,
    referralCode: code,
    discountPct: buildSurveyReward(owner).discountPct,
    creditedReferrals,
    metrics,
    lastActivityAt,
  };
}

function accountSummaryOf(u: StoredUser): AccountSummary {
  const emailLower = u.email.toLowerCase();
  const userOrders = state.orders.filter((o) => o.userId === u.id);
  const demoTickets = state.demoDoorTickets.filter((d) => d.buyerEmail.toLowerCase() === emailLower);
  const userTickets = [
    ...userOrders.flatMap((o) => o.tickets.map((t) => adminTicketFromOrder(o, t))),
    ...demoTickets.map(adminTicketFromDemo),
  ];
  const ticketsValid = userTickets.filter((t) => t.status === 'valid' || t.status === 'checked_in').length;
  const ticketsHeld = userTickets.filter((t) => t.status === 'held').length;
  const paidOrdersVnd = userOrders
    .filter((o) => o.status === 'paid')
    .reduce((sum, o) => sum + o.tickets.filter((t) => t.status === 'valid').reduce((s, t) => s + t.priceVnd, 0), 0);
  const demoPaidVnd = demoTickets.filter((d) => d.status === 'valid').reduce((sum, d) => sum + d.priceVnd, 0);
  const surveyCompleted = state.surveyResponses.some(
    (r) => r.userId === u.id || (r.userEmail !== null && r.userEmail.toLowerCase() === emailLower),
  );
  const activeCoupons = state.coupons.filter((c) => c.userId === u.id && c.status === 'active').length;

  return {
    id: u.id,
    email: u.email,
    name: u.name,
    phone: u.phone,
    role: u.role,
    providers: u.providers && u.providers.length > 0 ? [...u.providers] : ['email'],
    firstSource: u.firstSource ?? null,
    lastSource: u.lastSource ?? null,
    createdAt: u.createdAt,
    lastSignInAt: u.lastSignInAt ?? u.createdAt,
    surveyCompleted,
    activeCoupons,
    ticketsValid,
    ticketsHeld,
    totalPaidVnd: paidOrdersVnd + demoPaidVnd,
    referralCode: u.referralCode ?? null,
    referralCount: countUserReferrals(u.id),
    referralMetrics: u.referralCode ? computeReferralRow(u).metrics : null,
  };
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

function releaseCouponForOrder(orderCode: string): void {
  for (const c of state.coupons) {
    if (c.usedOrderCode === orderCode) {
      const nextUses = Math.max(0, (c.usesCount ?? 1) - 1);
      c.usesCount = nextUses;
      if (c.status === 'used' && nextUses < (c.maxUses ?? 1)) c.status = 'active';
      c.usedOrderCode = null;
    }
  }
}

function sweepExpired(): void {
  const now = nowMs();
  for (const order of state.orders) {
    if (order.status === 'held' && Date.parse(order.holdExpiresAt) <= now) {
      order.status = 'expired';
      for (const t of order.tickets) if (t.status === 'held') t.status = 'released';
      releaseCouponForOrder(order.code);
    }
  }
}

function currentUser(): StoredUser | null {
  const id = state.currentUserId;
  return id === null ? null : (state.users.find((u) => u.id === id) ?? null);
}

function requireUser(): StoredUser {
  const user = currentUser();
  if (user) return user;
  if (state.currentUserId !== null) logInAs(null);
  throw fail('login_needed', 'Log in first');
}

function requireRole(...allowed: Role[]): StoredUser {
  const user = requireUser();
  if (!allowed.includes(user.role)) throw fail('not_allowed', `Role ${user.role} may not perform this action`);
  return user;
}

function liveTickets(skipOrder?: (o: StoredOrder) => boolean) {
  const bySeat = new Map<string, { tierId: string; userId: string | null; paid: boolean; holdExpiresAt: string | null }>();
  for (const [seatId, tierId] of SEEDED.sold) bySeat.set(seatId, { tierId, userId: null, paid: true, holdExpiresAt: null });
  for (const [seatId, tierId] of SEEDED.held) bySeat.set(seatId, { tierId, userId: null, paid: false, holdExpiresAt: SEEDED_HOLD_UNTIL });
  for (const order of state.orders) {
    if (skipOrder?.(order)) continue;
    for (const t of order.tickets) {
      if (t.status === 'held' || t.status === 'valid') {
        const paid = t.status === 'valid';
        const key = t.standing ? `ga-${t.id}` : t.seatId;
        bySeat.set(key, { tierId: t.tierId, userId: order.userId, paid, holdExpiresAt: paid ? null : order.holdExpiresAt });
      }
    }
  }
  return bySeat;
}

type TierState = { status: TierStatus; priceVnd: number; nextPrice: Tier['nextPrice']; left: number | null };

function tierStates(live = liveTickets()): Map<string, TierState> {
  const counts = new Map<string, number>();
  for (const t of live.values()) counts.set(t.tierId, (counts.get(t.tierId) ?? 0) + 1);
  const byId = new Map(TIER_DEFS.map((t) => [t.id, t]));
  const now = nowMs();
  const leftOf = (t: TierDef) => (t.quantity === null ? null : Math.max(0, t.quantity - (counts.get(t.id) ?? 0)));

  const statusOf = (t: TierDef, seen: Set<string>): TierStatus => {
    if (t.saleEndsAt && now >= Date.parse(t.saleEndsAt)) return 'ended';
    if (leftOf(t) === 0) return 'sold_out';
    if (now < Date.parse(t.saleStartsAt)) return 'not_yet';
    if (t.opensAfter && !seen.has(t.opensAfter)) {
      const before = byId.get(t.opensAfter);
      if (before) {
        const s = statusOf(before, new Set([...seen, t.id]));
        if (s === 'on_sale' || s === 'not_yet') return 'not_yet';
      }
    }
    return 'on_sale';
  };

  const out = new Map<string, TierState>();
  for (const t of TIER_DEFS) {
    const steps = [...t.priceSteps].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
    const current = [...steps].reverse().find((s) => Date.parse(s.from) <= now) ?? steps[0];
    const next = steps.find((s) => Date.parse(s.from) > now);
    out.set(t.id, {
      status: statusOf(t, new Set([t.id])),
      priceVnd: current?.priceVnd ?? 0,
      nextPrice: next ? { priceVnd: next.priceVnd, from: new Date(next.from).toISOString() } : null,
      left: leftOf(t),
    });
  }
  return out;
}

function ticketView(order: StoredOrder, t: StoredTicket): OrderTicket {
  const seat = t.standing ? undefined : SEAT_BY_ID.get(t.seatId);
  const tier = TIER_DEFS.find((d) => d.id === t.tierId);
  return {
    id: t.id,
    orderCode: order.code,
    seat: t.standing
      ? { id: t.seatId || 'GA', level: 'standing', row: 'GA', number: t.editionNumber ?? 0 }
      : { id: t.seatId, level: seat?.level ?? '', row: seat?.row ?? '', number: seat?.number ?? 0 },
    tier: { id: t.tierId, name: tier?.name ?? { vi: t.tierId, en: t.tierId }, vip: tier?.vip ?? false },
    priceVnd: t.priceVnd,
    basePriceVnd: t.basePriceVnd ?? t.priceVnd,
    isEarlyBird: Boolean(t.isEarlyBird),
    standing: Boolean(t.standing),
    editionNumber: t.editionNumber ?? null,
    editionTotal: t.editionTotal ?? null,
    holderName: t.holderName,
    status: t.status,
    code: t.status === 'valid' ? t.code : null,
    checkedInAt: t.checkedInAt ?? null,
  };
}

function orderView(order: StoredOrder): Order {
  const payment: Payment | null =
    order.status === 'held' || order.status === 'expired'
      ? { ...BANK, amountVnd: order.totalVnd, note: order.code, qrImageUrl: null, testPay: true }
      : null;
  const tickets = [...order.tickets].sort((a, b) => (SEAT_SORT.get(a.seatId) ?? 0) - (SEAT_SORT.get(b.seatId) ?? 0) || a.id - b.id);
  const ebDiscountVnd = order.ebDiscountVnd ?? 0;
  const couponDiscountVnd = order.couponDiscountVnd ?? 0;
  const subtotalVnd = order.subtotalVnd ?? order.totalVnd + ebDiscountVnd + couponDiscountVnd;
  return {
    code: order.code,
    status: order.status,
    buyer: { ...order.buyer },
    subtotalVnd,
    ebDiscountVnd,
    couponCode: order.couponCode ?? null,
    couponDiscountVnd,
    couponTicketId: order.couponTicketId ?? null,
    totalVnd: order.totalVnd,
    standing: Boolean(order.standing),
    createdAt: order.createdAt,
    holdExpiresAt: order.holdExpiresAt,
    paidAt: order.paidAt,
    tickets: tickets.map((t) => ticketView(order, t)),
    payment,
  };
}

function ownOrder(user: StoredUser, code: unknown): StoredOrder {
  const wanted = String(code ?? '').trim().toUpperCase();
  const order = state.orders.find((o) => o.code === wanted);
  if (!order) throw fail('not_found', 'No such order');
  if (order.userId !== user.id && user.role !== 'admin') throw fail('not_allowed', 'Not your order');
  return order;
}

function linkView(link: StoredLink): StaffLink {
  const ev = state.linkEvents.filter((e) => e.code === link.code);
  const uniqueOf = (type: LinkEventType) => new Set(ev.filter((e) => e.eventType === type).map((e) => e.visitorId)).size;
  const liveResponses = state.surveyResponses.filter((r) => r.linkCode === link.code && !r.id.startsWith('resp-seed-'));
  const liveAuth = liveResponses.filter((r) => r.userId !== null).length;
  const liveAnon = liveResponses.filter((r) => r.userId === null).length;
  const liveOrders = state.orders.filter((o) => o.status === 'paid' && o.source === link.code);
  const liveTicketsSold = liveOrders.reduce((s, o) => s + o.tickets.length, 0);
  const liveRev = liveOrders.reduce((s, o) => s + o.totalVnd, 0);

  const visits = link.baseMetrics.visits + uniqueOf('visit');
  const surveyStarts = link.baseMetrics.surveyStarts + uniqueOf('survey_start');
  const surveyCompletedAuth = link.baseMetrics.surveyCompletedAuth + liveAuth;
  const surveyCompletedAnon = link.baseMetrics.surveyCompletedAnon + liveAnon;
  const signups = link.baseMetrics.signups + uniqueOf('signup');
  const ticketsSold = link.baseMetrics.ticketsSold + liveTicketsSold;
  const revenueVnd = link.baseMetrics.revenueVnd + liveRev;
  const conversionPct = visits > 0 ? Math.round(((surveyCompletedAuth + surveyCompletedAnon) / visits) * 1000) / 10 : 0;

  return {
    code: link.code,
    seq: link.seq,
    postUrl: link.postUrl,
    platform: link.platform,
    label: link.label,
    targetPath: link.targetPath,
    claimedBy: link.claimedBy,
    claimedAt: link.claimedAt,
    archived: link.archived,
    createdAt: link.createdAt,
    metrics: {
      visits,
      surveyStarts,
      surveyCompletedAuth,
      surveyCompletedAnon,
      signups,
      conversionPct,
      ticketsSold,
      revenueVnd,
    },
  };
}

function demoOrdersForStaff(): Order[] {
  return state.demoDoorTickets.map((t) => ({
    code: t.orderCode,
    status: 'paid' as const,
    buyer: { name: t.holderName, phone: t.buyerPhone, email: t.buyerEmail },
    totalVnd: t.priceVnd,
    createdAt: '2027-02-01T10:00:00.000Z',
    holdExpiresAt: '2027-02-01T10:15:00.000Z',
    paidAt: '2027-02-01T10:04:00.000Z',
    payment: null,
    tickets: [
      {
        id: t.id,
        orderCode: t.orderCode,
        seat: t.seat,
        tier: t.tier,
        priceVnd: t.priceVnd,
        holderName: t.holderName,
        status: t.status,
        code: t.code,
        checkedInAt: t.checkedInAt,
      },
    ],
  }));
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

function wait(): Promise<void> {
  const ms = delayMs ?? 120 + Math.floor(Math.random() * 180);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sampleDetails(code: ApiErrorCode): Record<string, unknown> {
  switch (code) {
    case 'bad_request': return { field: 'items' };
    case 'seat_taken': return { seats: ['A12'] };
    case 'seat_blocked': return { seats: [...SEEDED.blocked].slice(0, 1) };
    case 'tier_not_on_sale': return { tierId: 'early-bird', status: 'sold_out' };
    case 'tier_sold_out': return { tierId: 'vip', left: 1 };
    case 'too_many_seats': return { max: MAX_SEATS_PER_ORDER };
    case 'too_many_attempts': return { retryAfterSeconds: 900 };
    default: return {};
  }
}

async function run<T>(method: keyof ApiClient, answer: () => T | Promise<T>): Promise<T> {
  await wait();
  const forced = failures.get(method);
  if (forced) {
    failures.delete(method);
    throw fail(forced.code, `Stand-in: ${method} failing on purpose with ${forced.code}`, forced.details ?? sampleDetails(forced.code));
  }
  sweepExpired();
  try {
    const result = await answer();
    return structuredClone(result);
  } finally {
    save();
    notifySeatWatchers();
  }
}

// ---------------------------------------------------------------------------
// Live seat watchers
// ---------------------------------------------------------------------------

type SeatRow = { state: Exclude<SeatState, 'mine'>; holdExpiresAt: string | null };

function seatRows(): Map<string, SeatRow> {
  const live = liveTickets();
  const rows = new Map<string, SeatRow>();
  for (const s of SEATS) {
    const t = live.get(s.id);
    rows.set(s.id, t?.paid ? { state: 'sold', holdExpiresAt: null }
      : t ? { state: 'held', holdExpiresAt: t.holdExpiresAt }
      : SEEDED.blocked.has(s.id) ? { state: 'blocked', holdExpiresAt: null }
      : { state: 'free', holdExpiresAt: null });
  }
  return rows;
}

type SeatWatcher = { onChange: SeatChange; last: Map<string, SeatRow> };
const seatWatchers = new Set<SeatWatcher>();
let seatTimer: ReturnType<typeof setInterval> | null = null;

function notifySeatWatchers(): void {
  if (seatWatchers.size === 0) return;
  const now = seatRows();
  for (const watcher of seatWatchers) {
    for (const [id, row] of now) {
      const before = watcher.last.get(id);
      if (before && before.state === row.state && before.holdExpiresAt === row.holdExpiresAt) continue;
      try {
        watcher.onChange(id, row.state, row.holdExpiresAt);
      } catch (err) {
        console.error('Stand-in: a seat watcher threw', err);
      }
    }
    watcher.last = now;
  }
}

// ---------------------------------------------------------------------------
// The calls
// ---------------------------------------------------------------------------

export const standIn: ApiClient = {
  serverTime: () => run('serverTime', () => ({ now: nowIso(), preview: true, surveyEndsAt: null, surveyClosed: false })),

  tiers: () =>
    run('tiers', () => {
      const states = tierStates();
      return TIER_DEFS.map((t): Tier => {
        const s = states.get(t.id)!;
        return {
          id: t.id,
          name: t.name,
          perks: COPY_NEEDED,
          vip: t.vip,
          status: s.status,
          priceVnd: s.priceVnd,
          nextPrice: s.nextPrice,
          quantity: t.quantity,
          left: s.left,
          saleStartsAt: t.saleStartsAt,
          saleEndsAt: t.saleEndsAt,
          opensAfter: t.opensAfter,
        };
      });
    }),

  hall: () =>
    run('hall', (): Hall => {
      const me = currentUser();
      const live = liveTickets();
      return {
        layout: LAYOUT,
        seats: SEATS.map((s): Seat => {
          const t = live.get(s.id);
          const seatState: SeatState =
            t && me && t.userId === me.id ? 'mine'
              : t?.paid ? 'sold'
              : t ? 'held'
              : SEEDED.blocked.has(s.id) ? 'blocked'
              : 'free';
          return { ...s, state: seatState, holdExpiresAt: t && !t.paid ? t.holdExpiresAt : null };
        }),
      };
    }),

  watchSeats(onChange) {
    const watcher: SeatWatcher = { onChange, last: (sweepExpired(), seatRows()) };
    seatWatchers.add(watcher);
    seatTimer ??= setInterval(() => {
      sweepExpired();
      notifySeatWatchers();
    }, 1000);
    return () => {
      seatWatchers.delete(watcher);
      if (seatWatchers.size === 0 && seatTimer !== null) {
        clearInterval(seatTimer);
        seatTimer = null;
      }
    };
  },

  progress: () =>
    run('progress', () => {
      let sold = SEEDED.sold.size;
      for (const o of state.orders) for (const t of o.tickets) if (t.status === 'valid') sold++;
      return { seatsTotal: SEATS.length, ticketsSold: sold, preview: true };
    }),

  getEnabledAuthProviders: () =>
    run('getEnabledAuthProviders', (): AuthProviders => ({
      google: true,
      discord: true,
      facebook: true,
      email: true,
    })),

  signInWithOAuth: (provider) =>
    run('signInWithOAuth', (): User => {
      const email = `${provider}.fan@kodomare.preview`;
      let user = state.users.find((u) => u.email === email);
      if (!user) {
        const label = provider === 'google' ? 'Google' : provider === 'discord' ? 'Discord' : 'Facebook';
        user = {
          id: newUserId(),
          email,
          role: 'buyer',
          name: `Yorushika Fan (${label})`,
          phone: null,
          createdAt: nowIso(),
          passwordHash: 'oauth',
        };
        state.users.push(user);
      }
      logInAs(user);
      return publicUser(user);
    }),

  signInWithGoogleIdToken: (idToken, rawNonce) =>
    run('signInWithGoogleIdToken', (): User => {
      if (!idToken.trim() || !rawNonce.trim()) throw badRequest('Google ID token and nonce are required', 'token');
      const email = 'google.fan@kodomare.preview';
      let user = state.users.find((u) => u.email === email);
      if (!user) {
        user = {
          id: newUserId(),
          email,
          role: 'buyer',
          name: 'Yorushika Fan (Google)',
          phone: null,
          createdAt: nowIso(),
          passwordHash: 'oauth',
        };
        state.users.push(user);
      }
      logInAs(user);
      return publicUser(user);
    }),

  register: (input) =>
    run('register', () => {
      const email = cleanEmail(input?.email);
      const password = input?.password;
      if (typeof password !== 'string' || password.length < 8) throw badRequest('Password must be at least 8 characters', 'password');
      if (password.length > 200) throw badRequest('Password is too long', 'password');
      if (state.users.some((u) => u.email === email)) throw fail('email_taken', 'That email already has an account');
      const user: StoredUser = {
        id: newUserId(),
        email,
        role: 'buyer',
        name: null,
        phone: null,
        createdAt: nowIso(),
        passwordHash: hashPassword(email, password),
      };
      state.users.push(user);
      logInAs(user);
      return publicUser(user);
    }),

  login: (input) =>
    run('login', () => {
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = typeof input?.password === 'string' ? input.password : '';
      const cutoff = Date.now() - 15 * 60_000;
      const recent = (failedLogins.get(email) ?? []).filter((t) => t > cutoff);
      if (recent.length >= 10) {
        const retryAfterSeconds = Math.ceil(((recent[0] ?? Date.now()) + 15 * 60_000 - Date.now()) / 1000);
        throw fail('too_many_attempts', 'Too many failed logins; wait and try again', { retryAfterSeconds });
      }
      const user = state.users.find((u) => u.email === email);
      if (!user || user.passwordHash !== hashPassword(email, password)) {
        failedLogins.set(email, [...recent, Date.now()]);
        throw fail('wrong_login', 'Email or password is wrong');
      }
      failedLogins.delete(email);
      logInAs(user);
      return publicUser(user);
    }),

  logout: async () => {
    try {
      if (state.currentUserId !== null) await run('logout', () => undefined);
    } finally {
      logInAs(null);
      save();
    }
  },

  isLoggedIn: () => auth.get(),
  subscribeAuth: (listener) => auth.subscribe(listener),

  me: () => run('me', () => publicUser(requireUser())),

  updateMe: (patch) =>
    run('updateMe', () => {
      const user = requireUser();
      const name = patch?.name !== undefined ? cleanName(patch.name) : user.name;
      const phone = patch?.phone !== undefined ? cleanPhone(patch.phone) : user.phone;
      user.name = name;
      user.phone = phone;
      return publicUser(user);
    }),

  createOrder: (input) =>
    run('createOrder', () => {
      const user = requireUser();
      const buyer = input?.buyer ?? ({} as Partial<Buyer>);
      const name = cleanName(buyer.name, 'buyer.name');
      const phone = cleanPhone(buyer.phone, 'buyer.phone');
      const email = cleanEmail(buyer.email, 'buyer.email');
      const items = input?.items;
      if (!Array.isArray(items) || items.length === 0) throw badRequest('Pick at least one ticket', 'items');

      const isStanding = items.every((it) => it && (it.seatId === undefined || it.seatId === null));
      const expanded: { tierId: string; seatId: string }[] = [];

      if (isStanding) {
        for (const it of items) {
          if (typeof it?.tierId !== 'string') throw badRequest('Each item needs tierId', 'items');
          const qty = it.quantity === undefined ? 1 : it.quantity;
          if (!Number.isInteger(qty) || qty < 1 || qty > MAX_SEATS_PER_ORDER) {
            throw badRequest(`quantity must be between 1 and ${MAX_SEATS_PER_ORDER}`, 'items');
          }
          for (let i = 0; i < qty; i += 1) expanded.push({ tierId: it.tierId, seatId: 'GA' });
        }
        if (expanded.length > MAX_SEATS_PER_ORDER) {
          throw fail('too_many_seats', `At most ${MAX_SEATS_PER_ORDER} tickets per order`, { max: MAX_SEATS_PER_ORDER });
        }
      } else {
        if (items.length > MAX_SEATS_PER_ORDER) {
          throw fail('too_many_seats', `At most ${MAX_SEATS_PER_ORDER} seats per order`, { max: MAX_SEATS_PER_ORDER });
        }
        const seatIds: string[] = [];
        for (const it of items) {
          if (typeof it?.seatId !== 'string' || typeof it?.tierId !== 'string') throw badRequest('Each item needs seatId and tierId', 'items');
          if (seatIds.includes(it.seatId)) throw badRequest(`Seat ${it.seatId} is in the order twice`, 'items');
          seatIds.push(it.seatId);
          expanded.push({ tierId: it.tierId, seatId: it.seatId });
        }
      }

      const isOld = (o: StoredOrder) => o.userId === user.id && o.status === 'held';
      const live = liveTickets(isOld);

      if (!isStanding) {
        const seatIds = expanded.map((x) => x.seatId);
        const unknown = seatIds.filter((id) => !SEAT_BY_ID.has(id));
        if (unknown.length) throw fail('bad_request', `No such seat: ${unknown.join(', ')}`, { field: 'items', seats: unknown });
        const blocked = seatIds.filter((id) => SEEDED.blocked.has(id));
        if (blocked.length) throw fail('seat_blocked', `Not on sale: ${blocked.join(', ')}`, { seats: blocked });
        const taken = seatIds.filter((id) => live.has(id));
        if (taken.length) throw fail('seat_taken', `No longer free: ${taken.join(', ')}`, { seats: taken });
      }

      const states = tierStates(live);
      const wanted = new Map<string, number>();
      for (const it of expanded) wanted.set(it.tierId, (wanted.get(it.tierId) ?? 0) + 1);
      for (const [tierId, n] of wanted) {
        const st = states.get(tierId);
        if (!st) throw fail('bad_request', `No such tier: ${tierId}`, { field: 'items', tierId });
        if (st.status !== 'on_sale') throw fail('tier_not_on_sale', `${tierId} is ${st.status}`, { tierId, status: st.status });
        if (st.left !== null && st.left < n) throw fail('tier_sold_out', `Only ${st.left} left in ${tierId}`, { tierId, left: st.left });
      }

      for (const old of state.orders.filter(isOld)) {
        old.status = 'cancelled';
        for (const t of old.tickets) if (t.status === 'held') t.status = 'released';
        releaseCouponForOrder(old.code);
      }

      const now = nowMs();
      const tickets: StoredTicket[] = expanded.map((it) => {
        const priceVnd = states.get(it.tierId)!.priceVnd;
        return {
          id: state.nextTicketId++,
          seatId: it.seatId,
          tierId: it.tierId,
          basePriceVnd: priceVnd,
          priceVnd,
          isEarlyBird: it.tierId === 'early-bird',
          standing: isStanding,
          editionNumber: null,
          editionTotal: null,
          holderName: name,
          status: 'held',
          code: null,
        };
      });

      const subtotalVnd = tickets.reduce((sum, t) => sum + t.priceVnd, 0);
      let couponCode: string | null = null;
      let couponDiscountVnd = 0;
      let couponTicketId: number | null = null;

      // In standing checkout (or when explicit couponCode passed), apply 1-ticket Wave 2 survey coupon
      // on the single highest-priced ticket, capped at 150,000 VND, with NO 1,000đ rounding.
      const orderCode = newOrderCode();
      const wantCoupon = input.useCoupon !== false;
      const explicitCode = input.couponCode?.trim().toUpperCase() || null;
      if ((isStanding && wantCoupon) || explicitCode) {
        let coupon: StoredCoupon | undefined;
        if (explicitCode) {
          coupon = state.coupons.find((c) => c.code.toUpperCase() === explicitCode);
          if (!coupon) throw fail('not_found', 'No such coupon', { field: 'couponCode' });
          if (coupon.status !== 'active' || (coupon.usesCount ?? 0) >= (coupon.maxUses ?? 1)) {
            throw fail('coupon_unavailable', 'Coupon is no longer active');
          }
        } else {
          coupon = state.coupons
            .filter(
              (c) =>
                c.userId === user.id &&
                (c.source === 'wave2_survey' || c.source === 'survey:wave2') &&
                c.status === 'active' &&
                (c.usesCount ?? 0) < (c.maxUses ?? 1),
            )
            .sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0))[0];
        }
        if (coupon) {
          const highest = [...tickets].sort((a, b) => b.priceVnd - a.priceVnd || a.id - b.id)[0];
          if (highest) {
            const isW2 = coupon.source === 'wave2_survey' || coupon.source === 'survey:wave2';
            const cap = isW2 ? 150000 : (coupon.maxDiscountVnd ?? Infinity);
            const raw =
              typeof coupon.discountPct === 'number' && coupon.discountPct > 0
                ? Math.round((highest.priceVnd * coupon.discountPct) / 100)
                : (coupon.discountVnd ?? 0);
            couponDiscountVnd = Math.max(0, Math.min(raw, cap, highest.priceVnd));
            if (couponDiscountVnd > 0) {
              couponCode = coupon.code;
              couponTicketId = highest.id;
              const nextUses = (coupon.usesCount ?? 0) + 1;
              coupon.usesCount = nextUses;
              coupon.status = nextUses >= (coupon.maxUses ?? 1) ? 'used' : 'active';
              coupon.usedOrderCode = orderCode;
            }
          }
        }
      }

      const order: StoredOrder = {
        code: orderCode,
        userId: user.id,
        status: 'held',
        buyer: { name, phone, email },
        subtotalVnd,
        ebDiscountVnd: 0,
        couponCode,
        couponDiscountVnd,
        couponTicketId,
        totalVnd: Math.max(0, subtotalVnd - couponDiscountVnd),
        standing: isStanding,
        source: cleanSource(input.source),
        createdAt: new Date(now).toISOString(),
        holdExpiresAt: new Date(now + state.holdSeconds * 1000).toISOString(),
        paidAt: null,
        tickets,
      };
      state.orders.push(order);
      if (user.name === null) user.name = name;
      if (user.phone === null) user.phone = phone;
      return orderView(order);
    }),

  getOrder: (code) => run('getOrder', () => orderView(ownOrder(requireUser(), code))),

  requestPaymentCheck: () =>
    run('requestPaymentCheck', (): PaymentCheck => {
      const user = requireUser();
      const waiting = state.orders.some((o) => o.userId === user.id && o.status === 'held');
      if (!waiting) return { requested: false, reason: 'no_waiting_order' };
      const real = Date.now();
      if (real - lastPaymentCheckAt < PAYMENT_CHECK_GAP_MS) return { requested: false, reason: 'too_soon' };
      lastPaymentCheckAt = real;
      return { requested: true };
    }),

  cancelOrder: (code) =>
    run('cancelOrder', () => {
      const order = ownOrder(requireUser(), code);
      if (order.status !== 'held') throw fail('order_not_held', `Order is ${order.status}`);
      order.status = 'cancelled';
      for (const t of order.tickets) if (t.status === 'held') t.status = 'released';
      releaseCouponForOrder(order.code);
      return orderView(order);
    }),

  testPay: (code) =>
    run('testPay', () => {
      const order = ownOrder(requireUser(), code);
      if (order.status !== 'held') throw fail('order_not_held', `Order is ${order.status}`);
      order.status = 'paid';
      order.paidAt = nowIso();
      for (const t of order.tickets) {
        t.status = 'valid';
        t.code = newTicketCode();
      }
      return orderView(order);
    }),

  myOrders: () =>
    run('myOrders', () => {
      const user = requireUser();
      return state.orders.filter((o) => o.userId === user.id).reverse().map(orderView);
    }),

  myTickets: () =>
    run('myTickets', () => {
      const user = requireUser();
      const out: Ticket[] = [];
      for (const order of [...state.orders].reverse()) {
        if (order.userId !== user.id || order.status !== 'paid') continue;
        const tickets = order.tickets
          .filter((t) => t.status === 'valid' || t.status === 'cancelled')
          .sort((a, b) => (SEAT_SORT.get(a.seatId) ?? 0) - (SEAT_SORT.get(b.seatId) ?? 0));
        for (const t of tickets) out.push(ticketView(order, t));
      }
      return out;
    }),

  renameTicket: (id, holderName) =>
    run('renameTicket', () => {
      const user = requireUser();
      const holder = cleanName(holderName, 'holderName');
      const order = state.orders.find((o) => o.tickets.some((t) => t.id === id));
      const ticket = order?.tickets.find((t) => t.id === id);
      if (!order || !ticket) throw fail('not_found', 'No such ticket');
      if (order.userId !== user.id) throw fail('not_allowed', 'Not your ticket');
      if (ticket.status !== 'valid') throw new ApiError(409, 'bad_request', `Ticket is ${ticket.status}`, {});
      ticket.holderName = holder;
      return ticketView(order, ticket);
    }),

  // --- Survey, Coupons & Opaque Link Attribution ---

  recordLinkEvent: (code, visitorId, eventType) =>
    run('recordLinkEvent', () => {
      const cleanCode = code.trim().toLowerCase();
      if (!cleanCode || !visitorId.trim()) throw badRequest('code and visitorId required', 'code');
      const link = state.links.find((l) => l.code === cleanCode);
      if (!link) return { recorded: false, targetPath: '/' };
      state.linkEvents.push({
        code: link.code,
        visitorId: visitorId.trim(),
        eventType,
        createdAt: new Date().toISOString(),
      });
      return { recorded: true, targetPath: link.targetPath };
    }),

  recordReferralEvent: (code, visitorId, eventType) =>
    run('recordReferralEvent', () => {
      const cleanCode = code.trim().toLowerCase();
      if (!cleanCode || !visitorId.trim()) throw badRequest('code and visitorId required', 'code');
      const recorded = recordReferralEventInternal(cleanCode, visitorId, eventType, currentUser()?.id ?? null);
      return { recorded };
    }),

  submitSurvey: (input) =>
    run('submitSurvey', () => {
      if (!input?.answers || typeof input.answers !== 'object') throw badRequest('answers required', 'answers');
      if (!input.visitorId?.trim()) throw badRequest('visitorId required', 'visitorId');
      const user = currentUser();
      const responseId = newUserId();
      const createdAt = new Date().toISOString();
      const linkCode = input.linkCode ? input.linkCode.trim().toLowerCase() : null;
      const referrerCode =
        input.referrerCode && /^[a-z0-9]{4,16}$/i.test(input.referrerCode.trim())
          ? input.referrerCode.trim().toLowerCase()
          : null;
      const version = input.surveyVersion ?? 'wave2';

      let coupon: Coupon | null = null;
      if (user) {
        const existing = findWave2SurveyCoupon(user.id);
        if (existing) {
          const { userId: _u, responseId: _r, ...pub } = existing;
          coupon = pub;
        } else {
          const created: StoredCoupon = {
            code: newCouponCode(),
            source: `survey:${version}`,
            discountVnd: null,
            discountPct: SURVEY_BASE_PCT,
            shareable: true,
            maxUses: 2,
            usesCount: 0,
            status: 'active',
            createdAt,
            userId: user.id,
            responseId,
          };
          state.coupons.push(created);
          const { userId: _u, responseId: _r, ...pub } = created;
          coupon = pub;
        }
        ensureUserReferralCode(user);
      }

      const tel = input.telemetry ?? null;
      const durationMs =
        tel && typeof tel.durationMs === 'number' && Number.isFinite(tel.durationMs) && tel.durationMs >= 0
          ? Math.round(tel.durationMs)
          : null;
      const fastQuestionCount =
        tel && typeof tel.fastCount === 'number' && Number.isFinite(tel.fastCount) && tel.fastCount >= 0
          ? Math.round(tel.fastCount)
          : 0;
      const nudgeShownCount =
        tel && typeof tel.nudgeShownCount === 'number' && Number.isFinite(tel.nudgeShownCount) && tel.nudgeShownCount >= 0
          ? Math.round(tel.nudgeShownCount)
          : 0;
      const questionMs =
        tel && tel.questionMs && typeof tel.questionMs === 'object' ? { ...tel.questionMs } : null;

      state.surveyResponses.unshift({
        id: responseId,
        visitorId: input.visitorId.trim(),
        userId: user?.id ?? null,
        userEmail: user?.email ?? null,
        linkCode,
        referrerCode,
        surveyVersion: version,
        answers: input.answers,
        couponCode: coupon?.code ?? null,
        createdAt,
        durationMs,
        questionMs,
        fastQuestionCount,
        nudgeShownCount,
        qualityOverride: null,
        ipClusterCount: 1,
      });

      if (user && referrerCode) {
        creditReferrerIfEligible(user.id, referrerCode, responseId, input.visitorId.trim());
      }

      if (referrerCode) {
        recordReferralEventInternal(referrerCode, input.visitorId, 'survey_complete', user?.id ?? null);
        if (user) {
          recordReferralEventInternal(referrerCode, input.visitorId, 'signup', user.id);
        }
      }

      if (linkCode) {
        state.linkEvents.push({
          code: linkCode,
          visitorId: input.visitorId.trim(),
          eventType: 'survey_complete',
          createdAt,
        });
      }

      const reward = user ? buildSurveyReward(user) : null;
      return { responseId, coupon, reward };
    }),

  claimSurveyCoupon: (responseId, visitorId) =>
    run('claimSurveyCoupon', () => {
      const user = requireUser();
      const resp = state.surveyResponses.find((r) => r.id === responseId);
      if (!resp) throw fail('not_found', 'Survey response not found');
      if (resp.visitorId !== visitorId && resp.userId !== user.id) {
        throw fail('not_allowed', 'Cannot claim someone else’s survey response');
      }
      resp.userId = user.id;
      resp.userEmail = user.email;

      let couponOut: Coupon;
      const existing = findWave2SurveyCoupon(user.id);
      if (existing) {
        resp.couponCode = existing.code;
        const { userId: _u, responseId: _r, ...pub } = existing;
        couponOut = pub;
      } else {
        const created: StoredCoupon = {
          code: newCouponCode(),
          source: `survey:${resp.surveyVersion}`,
          discountVnd: null,
          discountPct: SURVEY_BASE_PCT,
          shareable: true,
          maxUses: 2,
          usesCount: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
          userId: user.id,
          responseId: resp.id,
        };
        state.coupons.push(created);
        resp.couponCode = created.code;
        const { userId: _u, responseId: _r, ...pub } = created;
        couponOut = pub;
      }

      ensureUserReferralCode(user);
      if (resp.referrerCode) {
        creditReferrerIfEligible(user.id, resp.referrerCode, resp.id, resp.visitorId);
        recordReferralEventInternal(resp.referrerCode, resp.visitorId, 'signup', user.id);
        recordReferralEventInternal(resp.referrerCode, resp.visitorId, 'survey_complete', user.id);
      }

      return { responseId: resp.id, coupon: couponOut, reward: buildSurveyReward(user) };
    }),

  mySurveyReward: () =>
    run('mySurveyReward', () => {
      const user = requireUser();
      return buildSurveyReward(user);
    }),

  myCoupons: () =>
    run('myCoupons', () => {
      const user = requireUser();
      return state.coupons
        .filter((c) => c.userId === user.id)
        .map(({ userId: _u, responseId: _r, usedOrderCode: _o, ...pub }) => {
          const active = pub.status === 'active' && (pub.usesCount ?? 0) < (pub.maxUses ?? 1);
          const isW2 = pub.source === 'wave2_survey' || pub.source === 'survey:wave2';
          return {
            ...pub,
            maxTickets: pub.maxTickets ?? 1,
            maxDiscountVnd: isW2 ? 150000 : (pub.maxDiscountVnd ?? null),
            eligibleNow: active,
            ineligibleReason: active ? null : pub.status,
          };
        });
    }),

  // --- Staff Backend ---

  staffListLinks: (includeArchived = false) =>
    run('staffListLinks', () => {
      requireRole('marketing', 'admin');
      return state.links
        .filter((l) => includeArchived || !l.archived)
        .sort((a, b) => b.seq - a.seq)
        .map(linkView);
    }),

  staffCreateLink: (input) =>
    run('staffCreateLink', () => {
      requireRole('marketing', 'admin');
      let code: string;
      if (input?.customCode && input.customCode.trim()) {
        code = input.customCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (code.length < 2 || code.length > 32) throw badRequest('Code must be 2–32 chars (a-z, 0-9, -, _)', 'customCode');
        if (state.links.some((l) => l.code === code)) throw fail('bad_request', `Link code "${code}" already exists`, { field: 'customCode' });
      } else {
        code = newShortCode();
      }
      const created: StoredLink = {
        code,
        seq: state.nextLinkSeq++,
        postUrl: null,
        platform: null,
        label: input?.label?.trim() || null,
        targetPath: input?.targetPath?.trim() || '/',
        claimedBy: null,
        claimedAt: null,
        archived: false,
        createdAt: new Date().toISOString(),
        baseMetrics: { visits: 0, surveyStarts: 0, surveyCompletedAuth: 0, surveyCompletedAnon: 0, signups: 0, ticketsSold: 0, revenueVnd: 0 },
      };
      state.links.unshift(created);
      return linkView(created);
    }),

  staffClaimLink: (code) =>
    run('staffClaimLink', () => {
      const user = requireRole('marketing', 'admin');
      const link = state.links.find((l) => l.code === code.trim().toLowerCase());
      if (!link) throw fail('not_found', `No link "${code}"`);
      if (!link.claimedBy) {
        link.claimedBy = user.name ?? user.email;
        link.claimedAt = new Date().toISOString();
      }
      return linkView(link);
    }),

  staffUpdateLink: (code, patch) =>
    run('staffUpdateLink', () => {
      requireRole('marketing', 'admin');
      const link = state.links.find((l) => l.code === code.trim().toLowerCase());
      if (!link) throw fail('not_found', `No link "${code}"`);
      if (patch.postUrl !== undefined) {
        link.postUrl = patch.postUrl?.trim() || null;
        if (patch.platform === undefined) {
          const detected = detectPlatform(link.postUrl);
          if (detected) link.platform = detected;
        }
      }
      if (patch.label !== undefined) link.label = patch.label?.trim() || null;
      if (patch.platform !== undefined) link.platform = patch.platform?.trim().toLowerCase() || null;
      if (patch.archived !== undefined) link.archived = Boolean(patch.archived);
      return linkView(link);
    }),

  staffReferralStats: (limit = 100) =>
    run('staffReferralStats', (): StaffReferralStats => {
      requireRole('marketing', 'admin');
      const maxRows = Math.max(1, Math.min(500, Math.round(limit || 100)));
      const allRows = state.users
        .filter((u) => Boolean(u.referralCode && /^[a-z0-9]{4,16}$/i.test(u.referralCode)))
        .map(computeReferralRow)
        .sort((a, b) => {
          if (b.metrics.visits !== a.metrics.visits) return b.metrics.visits - a.metrics.visits;
          if (b.creditedReferrals !== a.creditedReferrals) return b.creditedReferrals - a.creditedReferrals;
          const tA = a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0;
          const tB = b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0;
          return tB - tA;
        });

      const visits = allRows.reduce((s, r) => s + r.metrics.visits, 0);
      const surveyStarts = allRows.reduce((s, r) => s + r.metrics.surveyStarts, 0);
      const signups = allRows.reduce((s, r) => s + r.metrics.signups, 0);
      const surveyCompletedAuth = allRows.reduce((s, r) => s + r.metrics.surveyCompletedAuth, 0);
      const surveyCompletedAnon = allRows.reduce((s, r) => s + r.metrics.surveyCompletedAnon, 0);
      const creditedReferrals = allRows.reduce((s, r) => s + r.creditedReferrals, 0);
      const ticketsSold = allRows.reduce((s, r) => s + r.metrics.ticketsSold, 0);
      const revenueVnd = allRows.reduce((s, r) => s + r.metrics.revenueVnd, 0);
      const conversionPct =
        visits > 0 ? Math.round(((surveyCompletedAuth + surveyCompletedAnon) / visits) * 1000) / 10 : 0;

      return {
        totals: {
          activeReferrers: allRows.length,
          sharersWithClicks: allRows.filter((r) => r.metrics.visits > 0).length,
          visits,
          surveyStarts,
          signups,
          surveyCompletedAuth,
          surveyCompletedAnon,
          creditedReferrals,
          conversionPct,
          ticketsSold,
          revenueVnd,
        },
        referrers: allRows.slice(0, maxRows),
      };
    }),

  staffSurveySummary: (surveyVersion = 'wave2', quality: SurveyQualityFilter = 'clean') =>
    run('staffSurveySummary', (): StaffSurveySummary => {
      requireRole('marketing', 'admin');
      const filterMode: SurveyQualityFilter =
        quality === 'all' || quality === 'flagged' || quality === 'clean' ? quality : 'clean';
      const versionRows = state.surveyResponses.filter((r) => !surveyVersion || r.surveyVersion === surveyVersion);

      const byFlag = {} as Record<SurveyQualityFlag, number>;
      for (const flag of SURVEY_QUALITY_FLAGS) byFlag[flag] = 0;

      const evaluated = versionRows.map((r) => {
        const q = evaluateSurveyQuality(r, versionRows);
        if (q.qualityStatus === 'flagged') {
          for (const f of q.qualityFlags) {
            byFlag[f] = (byFlag[f] ?? 0) + 1;
          }
        }
        return { r, q };
      });

      const cleanCount = evaluated.filter((e) => e.q.qualityStatus === 'clean').length;
      const flaggedCount = evaluated.length - cleanCount;
      const qualityCounts: SurveyQualityCounts = {
        total: evaluated.length,
        clean: cleanCount,
        flagged: flaggedCount,
        byFlag,
      };

      const matching =
        filterMode === 'all'
          ? evaluated
          : evaluated.filter((e) => e.q.qualityStatus === filterMode);

      const signedUpResponses = matching.filter((e) => e.r.userId !== null).length;
      const anonymousResponses = matching.length - signedUpResponses;
      const couponsIssued = matching.filter((e) => e.r.couponCode !== null).length;

      const dayMap = new Map<string, { date: string; total: number; auth: number; anon: number }>();
      for (const { r } of matching) {
        const day = r.createdAt.slice(0, 10);
        const bucket = dayMap.get(day) ?? { date: day, total: 0, auth: 0, anon: 0 };
        bucket.total += 1;
        if (r.userId) bucket.auth += 1;
        else bucket.anon += 1;
        dayMap.set(day, bucket);
      }
      const byDay = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

      return {
        version: surveyVersion,
        totalResponses: matching.length,
        signedUpResponses,
        anonymousResponses,
        couponsIssued,
        byDay,
        qualityFilter: filterMode,
        qualityCounts,
        recent: matching.slice(0, 100).map(({ r, q }) => {
          const refCode = r.referrerCode ? r.referrerCode.trim().toLowerCase() : null;
          const refOwner = refCode
            ? state.users.find((u) => u.referralCode?.toLowerCase() === refCode)
            : undefined;
          const ownerRefs = refOwner
            ? state.referrals
                .filter((x) => x.referrerUserId === refOwner.id)
                .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
            : [];
          const hitIdx = ownerRefs.findIndex(
            (x) => x.responseId === r.id || (r.userId !== null && x.referredUserId === r.userId),
          );
          let referralCreditStatus: SurveyRecentItem['referralCreditStatus'] = null;
          if (refCode) {
            if (hitIdx >= 0 && hitIdx < REFERRAL_MAX_COUNT) referralCreditStatus = 'credited';
            else if (hitIdx >= REFERRAL_MAX_COUNT) referralCreditStatus = 'cap_reached';
            else if (!r.userId) referralCreditStatus = 'anonymous';
            else if (!refOwner) referralCreditStatus = 'invalid_code';
            else if (refOwner.id === r.userId) referralCreditStatus = 'self_referral';
            else if (state.referrals.some((x) => x.referredUserId === r.userId && x.referrerUserId !== refOwner.id)) {
              referralCreditStatus = 'already_referred';
            } else if (!findWave2SurveyCoupon(refOwner.id)) referralCreditStatus = 'no_referrer_coupon';
            else if (
              state.surveyResponses.some(
                (s) =>
                  s.id !== r.id &&
                  s.visitorId === r.visitorId &&
                  s.userId !== null &&
                  (s.userId === refOwner.id || (s.surveyVersion === r.surveyVersion && s.userId !== r.userId && Date.parse(s.createdAt) <= Date.parse(r.createdAt))),
              )
            ) {
              referralCreditStatus = 'same_device';
            } else {
              referralCreditStatus = 'not_credited';
            }
          }
          return {
            id: r.id,
            createdAt: r.createdAt,
            authenticated: r.userId !== null,
            userEmail: r.userEmail,
            linkCode: r.linkCode,
            referrerCode: refCode,
            referrerEmail: refOwner?.email ?? null,
            referralCreditStatus,
            referralSameIp: false,
            couponCode: r.couponCode,
            answers: r.answers,
            durationMs: r.durationMs ?? null,
            fastQuestionCount: r.fastQuestionCount ?? 0,
            nudgeShownCount: r.nudgeShownCount ?? 0,
            qualityStatus: q.qualityStatus,
            qualityAutoStatus: q.qualityAutoStatus,
            qualityOverride: q.qualityOverride,
            qualityFlags: q.qualityFlags,
            ipClusterCount: q.ipClusterCount,
            deviceResponseCount: q.deviceResponseCount,
          };
        }),
      };
    }),

  staffSetSurveyQuality: (responseId, override) =>
    run('staffSetSurveyQuality', (): StaffSetSurveyQualityResult => {
      requireRole('marketing', 'admin');
      if (override !== null && override !== 'clean' && override !== 'flagged') {
        throw badRequest('override must be clean, flagged, or null', 'override');
      }
      const idStr = String(responseId ?? '').trim();
      const resp = state.surveyResponses.find((r) => r.id === idStr);
      if (!resp) throw fail('not_found', 'Survey response not found');
      resp.qualityOverride = override;
      const versionRows = state.surveyResponses.filter((r) => r.surveyVersion === resp.surveyVersion);
      const q = evaluateSurveyQuality(resp, versionRows);
      return {
        id: resp.id,
        qualityStatus: q.qualityStatus,
        qualityAutoStatus: q.qualityAutoStatus,
        qualityOverride: q.qualityOverride,
        qualityFlags: q.qualityFlags,
      };
    }),

  stats: () =>
    run('stats', (): StaffStats => {
      requireRole('admin', 'stats');
      let sold = SEEDED.sold.size;
      let held = SEEDED.held.size;
      let moneyInVnd = 64 * 150000 + 8 * 400000;
      let ebSold = 64;
      let vipSold = 8;
      let stdSold = 0;

      for (const o of state.orders) {
        if (o.status === 'paid') {
          sold += o.tickets.length;
          moneyInVnd += o.totalVnd;
          for (const t of o.tickets) {
            if (t.tierId === 'vip') vipSold++;
            else if (t.tierId === 'standard') stdSold++;
            else ebSold++;
          }
        } else if (o.status === 'held') {
          held += o.tickets.length;
        }
      }

      return {
        preview: true,
        showDate: '2027-04-04',
        salesOpen: EARLY_BIRD_OPENS,
        seatsTotal: SEATS.length,
        targetTickets: SEATS.length,
        ticketsSold: sold,
        ticketsHeld: held,
        moneyInVnd,
        byTier: [
          { id: 'early-bird', sold: ebSold, valueVnd: ebSold * 150000 },
          { id: 'vip', sold: vipSold, valueVnd: vipSold * 400000 },
          ...(stdSold > 0 ? [{ id: 'standard', sold: stdSold, valueVnd: stdSold * 200000 }] : []),
        ],
        byDay: [
          { date: '2027-01-09', sold: 38, valueVnd: 5700000 },
          { date: '2027-01-12', sold: 14, valueVnd: 2100000 },
          { date: '2027-02-08', sold: 20, valueVnd: 5000000 },
        ],
        bySource: [
          { source: 'n4v8q3', sold: 18 },
          { source: 'r2p6w9', sold: 11 },
          { source: 't8h3c5', sold: 7 },
          { source: null, sold: Math.max(0, sold - 36) },
        ],
        queuedPayments: state.staffPayments.filter((p) => p.status === 'queued').length,
      };
    }),

  fundStatus: (limit = 10) =>
    run('fundStatus', (): FundStatus => {
      requireRole('admin', 'stats');
      const included = state.bankTransactions
        .filter((tx) => tx.category !== 'personal_ignored')
        .sort((a, b) => b.bankTime.localeCompare(a.bankTime));
      const totalInVnd = included.filter((t) => t.direction === 'in').reduce((s, t) => s + t.amountVnd, 0);
      const totalOutVnd = included.filter((t) => t.direction === 'out').reduce((s, t) => s + t.amountVnd, 0);
      const toFundTx = (t: StaffBankTx): FundTx => ({
        id: t.sepayId,
        direction: t.direction,
        amountVnd: t.amountVnd,
        note: t.displayNote ?? (t.orderCode ? `Ticket ${t.orderCode}` : t.rawNote),
        category: t.category,
        bankTime: t.bankTime,
      });
      const recent = included.slice(0, Math.max(1, Math.min(50, limit))).map(toFundTx);
      return {
        preview: true,
        accountLabel: 'Quỹ sự kiện',
        currency: 'VND',
        balanceVnd: totalInVnd - totalOutVnd,
        totalInVnd,
        totalOutVnd,
        targetVnd: 34000000,
        txCount: included.length,
        lastSyncedAt: included[0]?.receivedAt ?? null,
        latestTx: recent[0] ?? null,
        recent,
      };
    }),

  staffOrders: (status = null, q = null) =>
    run('staffOrders', () => {
      requireRole('admin');
      const combined: Order[] = [...state.orders.slice().reverse().map(orderView), ...demoOrdersForStaff()];
      const needle = q?.trim().toLowerCase() ?? '';
      return combined.filter((o) => {
        if (status && status !== 'all' && o.status !== status) return false;
        if (!needle) return true;
        return (
          o.code.toLowerCase().includes(needle) ||
          o.buyer.name.toLowerCase().includes(needle) ||
          o.buyer.phone.toLowerCase().includes(needle) ||
          o.buyer.email.toLowerCase().includes(needle)
        );
      });
    }),

  staffPayments: (status = 'queued') =>
    run('staffPayments', () => {
      requireRole('admin');
      if (!status || status === 'all') return state.staffPayments;
      return state.staffPayments.filter((p) => p.status === status);
    }),

  resolvePayment: (input) =>
    run('resolvePayment', () => {
      const staff = requireRole('admin');
      const payment = state.staffPayments.find((p) => p.id === input.paymentId);
      if (!payment) throw fail('not_found', 'Payment not found');
      if (payment.status !== 'queued') throw fail('not_queued', 'Payment is not queued');

      const now = new Date().toISOString();
      if (input.action === 'dismiss') {
        const note = input.note?.trim();
        if (!note) throw badRequest('A note is required when dismissing a payment', 'note');
        payment.status = 'dismissed';
        payment.resolvedAt = now;
        payment.resolvedBy = staff.name ?? staff.email;
        payment.resolutionNote = note;
        return { payment, order: null };
      }

      const code = input.orderCode?.trim().toUpperCase();
      if (!code) throw badRequest('orderCode is required to attach', 'orderCode');
      const order = state.orders.find((o) => o.code === code);
      payment.status = 'matched';
      payment.orderCode = code;
      payment.resolvedAt = now;
      payment.resolvedBy = staff.name ?? staff.email;
      payment.resolutionNote = input.note?.trim() || 'Attached manually in stand-in';

      if (order && order.status === 'held') {
        order.status = 'paid';
        order.paidAt = nowIso();
        for (const t of order.tickets) {
          t.status = 'valid';
          t.code = newTicketCode();
        }
        return { payment, order: orderView(order) };
      }
      return { payment, order: order ? orderView(order) : null };
    }),

  staffBankTransactions: (category = null, onlyUnreviewed = false) =>
    run('staffBankTransactions', () => {
      requireRole('admin');
      return state.bankTransactions
        .filter((tx) => {
          if (category && category !== 'all' && tx.category !== category) return false;
          if (onlyUnreviewed && tx.reviewedAt !== null) return false;
          return true;
        })
        .sort((a, b) => b.bankTime.localeCompare(a.bankTime));
    }),

  classifyBankTx: (input) =>
    run('classifyBankTx', () => {
      const staff = requireRole('admin');
      const tx = state.bankTransactions.find((t) => t.id === input.txId);
      if (!tx) throw fail('not_found', 'Bank transaction not found');
      tx.category = input.category as BankTxCategory;
      tx.reviewedAt = new Date().toISOString();
      tx.reviewedBy = staff.name ?? staff.email;
      if (input.note !== undefined) tx.reviewNote = input.note?.trim() || null;
      if (input.displayNote !== undefined) tx.displayNote = input.displayNote?.trim() || null;
      return tx;
    }),

  checkIn: (input) =>
    run('checkIn', (): CheckInResult => {
      const staff = requireRole('door', 'admin');
      const cleanCode = input.code?.trim().toUpperCase();
      const ticketId = input.ticketId;

      // Check real stand-in orders first
      for (const o of state.orders) {
        for (const t of o.tickets) {
          if (t.status !== 'valid') continue;
          const match = (cleanCode && t.code === cleanCode) || (ticketId !== undefined && t.id === ticketId);
          if (!match) continue;
          const seat = SEAT_BY_ID.get(t.seatId);
          const tier = TIER_DEFS.find((d) => d.id === t.tierId);
          const doorTicket: DoorTicket = {
            id: t.id,
            orderCode: o.code,
            holderName: t.holderName,
            seat: { id: t.seatId, level: seat?.level ?? '', row: seat?.row ?? '', number: seat?.number ?? 0 },
            tier: { id: t.tierId, name: tier?.name ?? { vi: t.tierId, en: t.tierId }, vip: tier?.vip ?? false },
          };
          if (t.checkedInAt) {
            return {
              result: 'already_used',
              ticket: doorTicket,
              checkedInAt: t.checkedInAt,
              checkedInBy: t.checkedInBy ?? { id: staff.id, name: staff.name ?? staff.email },
            };
          }
          t.checkedInAt = new Date().toISOString();
          t.checkedInBy = { id: staff.id, name: staff.name ?? staff.email };
          return { result: 'ok', ticket: doorTicket, checkedInAt: t.checkedInAt, checkedInBy: t.checkedInBy };
        }
      }

      // Check seeded demo door tickets
      const demo = state.demoDoorTickets.find(
        (t) => (cleanCode && t.code === cleanCode) || (ticketId !== undefined && t.id === ticketId),
      );
      if (demo && demo.status === 'valid') {
        const doorTicket: DoorTicket = {
          id: demo.id,
          orderCode: demo.orderCode,
          holderName: demo.holderName,
          seat: demo.seat,
          tier: demo.tier,
        };
        if (demo.checkedInAt) {
          return {
            result: 'already_used',
            ticket: doorTicket,
            checkedInAt: demo.checkedInAt,
            checkedInBy: demo.checkedInBy ?? { id: staff.id, name: staff.name ?? staff.email },
          };
        }
        demo.checkedInAt = new Date().toISOString();
        demo.checkedInBy = { id: staff.id, name: staff.name ?? staff.email };
        return { result: 'ok', ticket: doorTicket, checkedInAt: demo.checkedInAt, checkedInBy: demo.checkedInBy };
      }

      return { result: 'invalid' };
    }),

  searchTickets: (q) =>
    run('searchTickets', (): SearchTicketResult[] => {
      requireRole('door', 'admin');
      const needle = q.trim().toLowerCase();
      if (needle.length < 2) return [];
      const results: SearchTicketResult[] = [];

      for (const o of state.orders) {
        if (o.status !== 'paid') continue;
        for (const t of o.tickets) {
          if (t.status !== 'valid') continue;
          const hit =
            t.holderName.toLowerCase().includes(needle) ||
            o.code.toLowerCase().includes(needle) ||
            o.buyer.phone.includes(needle) ||
            (t.code?.toLowerCase().includes(needle) ?? false);
          if (!hit) continue;
          const seat = SEAT_BY_ID.get(t.seatId);
          const tier = TIER_DEFS.find((d) => d.id === t.tierId);
          results.push({
            id: t.id,
            orderCode: o.code,
            holderName: t.holderName,
            seat: { id: t.seatId, level: seat?.level ?? '', row: seat?.row ?? '', number: seat?.number ?? 0 },
            tier: { id: t.tierId, name: tier?.name ?? { vi: t.tierId, en: t.tierId }, vip: tier?.vip ?? false },
            status: t.status,
            checkedInAt: t.checkedInAt ?? null,
            buyerPhone: o.buyer.phone,
          });
        }
      }

      for (const d of state.demoDoorTickets) {
        const hit =
          d.holderName.toLowerCase().includes(needle) ||
          d.orderCode.toLowerCase().includes(needle) ||
          d.buyerPhone.includes(needle) ||
          d.code.toLowerCase().includes(needle);
        if (!hit) continue;
        results.push({
          id: d.id,
          orderCode: d.orderCode,
          holderName: d.holderName,
          seat: d.seat,
          tier: d.tier,
          status: d.status,
          checkedInAt: d.checkedInAt,
          buyerPhone: d.buyerPhone,
        });
      }

      return results.slice(0, 50);
    }),

  // --- Emergency Site Banner ---
  siteBanner: () =>
    run('siteBanner', (): SiteBanner => {
      const isAdmin = currentUser()?.role === 'admin';
      if (state.banner.enabled || isAdmin) {
        return {
          enabled: state.banner.enabled,
          level: state.banner.level,
          message: { ...state.banner.message },
          updatedAt: state.banner.updatedAt,
        };
      }
      return {
        enabled: false,
        level: state.banner.level,
        message: { vi: '', en: '' },
        updatedAt: state.banner.updatedAt,
      };
    }),

  staffSetBanner: (input) =>
    run('staffSetBanner', (): SiteBanner => {
      requireRole('admin');
      const level = input.level ?? state.banner.level;
      if (level !== 'warning' && level !== 'critical') {
        throw badRequest('Banner level must be warning or critical', 'level');
      }
      const nextVi = input.messageVi !== undefined ? (input.messageVi ?? '').trim() : state.banner.message.vi;
      const nextEn = input.messageEn !== undefined ? (input.messageEn ?? '').trim() : state.banner.message.en;
      if (input.enabled && !nextVi && !nextEn) {
        throw badRequest('Enter at least one message before enabling the banner', 'messageVi');
      }
      state.banner = {
        enabled: Boolean(input.enabled),
        level,
        message: { vi: nextVi, en: nextEn },
        updatedAt: new Date().toISOString(),
      };
      return {
        enabled: state.banner.enabled,
        level: state.banner.level,
        message: { ...state.banner.message },
        updatedAt: state.banner.updatedAt,
      };
    }),

  // --- Admin Account Ledger, Ticket & Coupon Ops ---
  staffListAccounts: (q = null, role = null, limit = 200) =>
    run('staffListAccounts', (): AccountListResult => {
      requireRole('admin');
      const needle = q?.trim().toLowerCase() || '';
      const maxRows = Math.max(1, Math.min(500, Math.round(limit || 200)));

      let list = state.users.map((u) => ({ user: u, summary: accountSummaryOf(u) }));

      if (role) {
        list = list.filter((entry) => entry.summary.role === role);
      }

      if (needle) {
        list = list.filter(({ user, summary }) => {
          if (summary.email.toLowerCase().includes(needle)) return true;
          if (summary.name && summary.name.toLowerCase().includes(needle)) return true;
          if (summary.phone && summary.phone.toLowerCase().includes(needle)) return true;
          if (summary.firstSource && summary.firstSource.toLowerCase().includes(needle)) return true;
          if (summary.lastSource && summary.lastSource.toLowerCase().includes(needle)) return true;
          // Also match order/ticket codes or seats
          const orders = state.orders.filter((o) => o.userId === user.id);
          for (const o of orders) {
            if (o.code.toLowerCase().includes(needle)) return true;
            for (const t of o.tickets) {
              if (t.seatId.toLowerCase().includes(needle)) return true;
              if (t.code && t.code.toLowerCase().includes(needle)) return true;
              if (t.holderName.toLowerCase().includes(needle)) return true;
            }
          }
          const demos = state.demoDoorTickets.filter(
            (d) => d.buyerEmail.toLowerCase() === user.email.toLowerCase(),
          );
          for (const d of demos) {
            if (d.orderCode.toLowerCase().includes(needle)) return true;
            if (d.code.toLowerCase().includes(needle)) return true;
            if (d.seat.id.toLowerCase().includes(needle)) return true;
          }
          return false;
        });
      }

      list.sort((a, b) => Date.parse(b.summary.createdAt) - Date.parse(a.summary.createdAt));

      return {
        total: list.length,
        accounts: list.slice(0, maxRows).map((entry) => entry.summary),
      };
    }),

  staffAccountDetail: (userId) =>
    run('staffAccountDetail', (): AccountDetail => {
      requireRole('admin');
      const user = state.users.find((u) => u.id === userId);
      if (!user) throw fail('not_found', 'Account not found');

      const emailLower = user.email.toLowerCase();
      const userOrders = state.orders.filter((o) => o.userId === user.id);
      const demoTickets = state.demoDoorTickets.filter((d) => d.buyerEmail.toLowerCase() === emailLower);

      const orders: Order[] = [
        ...userOrders.map(orderView),
        ...demoTickets.map(orderFromDemo),
      ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      const tickets: AdminTicket[] = [
        ...userOrders.flatMap((o) => o.tickets.map((t) => adminTicketFromOrder(o, t))),
        ...demoTickets.map(adminTicketFromDemo),
      ];

      const coupons: Coupon[] = state.coupons
        .filter((c) => c.userId === user.id)
        .map(publicCoupon)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      const resp =
        state.surveyResponses
          .filter((r) => r.userId === user.id || (r.userEmail !== null && r.userEmail.toLowerCase() === emailLower))
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;

      return {
        account: accountSummaryOf(user),
        orders,
        tickets,
        coupons,
        survey: resp
          ? {
              id: resp.id,
              version: resp.surveyVersion,
              answers: resp.answers,
              linkCode: resp.linkCode,
              createdAt: resp.createdAt,
            }
          : null,
      };
    }),

  staffUpdateAccount: (input) =>
    run('staffUpdateAccount', () => {
      const admin = requireRole('admin');
      const user = state.users.find((u) => u.id === input.userId);
      if (!user) throw fail('not_found', 'Account not found');

      if (input.role !== undefined && input.role !== null) {
        const validRoles: Role[] = ['buyer', 'marketing', 'door', 'admin', 'stats'];
        if (!validRoles.includes(input.role)) {
          throw badRequest('Invalid role', 'role');
        }
        if (user.id === admin.id && input.role !== 'admin') {
          throw fail('cannot_demote_self', 'You cannot demote your own admin account');
        }
        user.role = input.role;
      }

      if (input.name !== undefined) {
        if (input.name === null || input.name.trim() === '') {
          user.name = null;
        } else {
          user.name = cleanName(input.name, 'name');
        }
      }

      if (input.phone !== undefined) {
        if (input.phone === null || input.phone.trim() === '') {
          user.phone = null;
        } else {
          user.phone = cleanPhone(input.phone, 'phone');
        }
      }

      return { account: accountSummaryOf(user) };
    }),

  staffGrantTicket: (input) =>
    run('staffGrantTicket', () => {
      requireRole('admin');
      const user = state.users.find((u) => u.id === input.userId);
      if (!user) throw fail('not_found', 'Account not found');

      const tier = TIER_DEFS.find((t) => t.id === input.tierId);
      if (!tier) throw badRequest('Unknown ticket tier', 'tierId');

      const seatId = input.seatId.trim().toUpperCase();
      if (!SEAT_BY_ID.has(seatId)) throw badRequest(`Unknown seat: ${seatId}`, 'seatId');
      if (SEEDED.blocked.has(seatId)) throw fail('seat_blocked', `Seat ${seatId} is blocked`, { seats: [seatId] });

      const live = liveTickets();
      if (live.has(seatId)) throw fail('seat_taken', `Seat ${seatId} is already taken`, { seats: [seatId] });

      const states = tierStates(live);
      const tState = states.get(tier.id)!;
      if (tState.left !== null && tState.left <= 0) {
        throw fail('tier_sold_out', `Tier ${tier.id} is sold out`, { tierId: tier.id, left: 0 });
      }

      const finalPrice =
        input.priceVnd !== undefined && input.priceVnd !== null
          ? Math.max(0, Math.round(input.priceVnd))
          : tState.priceVnd;
      if (!Number.isFinite(finalPrice) || finalPrice < 0) {
        throw badRequest('Invalid ticket price', 'priceVnd');
      }

      const rawHolder = input.holderName?.trim() || user.name || user.email.split('@')[0] || 'Guest';
      const holderName = cleanName(rawHolder, 'holderName');
      const now = nowIso();
      const ticket: StoredTicket = {
        id: state.nextTicketId++,
        seatId,
        tierId: tier.id,
        priceVnd: finalPrice,
        holderName,
        status: 'valid',
        code: newTicketCode(),
        checkedInAt: null,
        checkedInBy: null,
      };
      const order: StoredOrder = {
        code: newOrderCode(),
        userId: user.id,
        status: 'paid',
        buyer: {
          name: user.name || holderName,
          phone: user.phone || '0000000000',
          email: user.email,
        },
        totalVnd: finalPrice,
        source: cleanSource(input.reason ?? 'manual') ?? 'manual',
        createdAt: now,
        holdExpiresAt: now,
        paidAt: now,
        tickets: [ticket],
      };
      state.orders.push(order);

      return {
        order: orderView(order),
        ticket: adminTicketFromOrder(order, ticket),
      };
    }),

  staffUpdateTicket: (input) =>
    run('staffUpdateTicket', () => {
      requireRole('admin');
      // 1. Check real orders first
      for (const order of state.orders) {
        const ticket = order.tickets.find((t) => t.id === input.ticketId);
        if (!ticket) continue;

        if (ticket.checkedInAt) throw fail('checked_in', 'Cannot edit a ticket that has already been checked in');
        if (ticket.status === 'cancelled' || ticket.status === 'released') {
          throw fail('already_cancelled', 'Cannot edit a cancelled ticket');
        }

        if (input.seatId !== undefined && input.seatId !== null && input.seatId.trim() !== '') {
          const nextSeat = input.seatId.trim().toUpperCase();
          if (nextSeat !== ticket.seatId) {
            if (!SEAT_BY_ID.has(nextSeat)) throw badRequest(`Unknown seat: ${nextSeat}`, 'seatId');
            if (SEEDED.blocked.has(nextSeat)) {
              throw fail('seat_blocked', `Seat ${nextSeat} is blocked`, { seats: [nextSeat] });
            }
            const live = liveTickets();
            if (live.has(nextSeat)) {
              throw fail('seat_taken', `Seat ${nextSeat} is already taken`, { seats: [nextSeat] });
            }
            ticket.seatId = nextSeat;
          }
        }

        if (input.tierId !== undefined && input.tierId !== null && input.tierId.trim() !== '') {
          const nextTierId = input.tierId.trim();
          if (nextTierId !== ticket.tierId) {
            const tier = TIER_DEFS.find((t) => t.id === nextTierId);
            if (!tier) throw badRequest('Unknown ticket tier', 'tierId');
            const states = tierStates();
            const tState = states.get(tier.id)!;
            if (tState.left !== null && tState.left <= 0) {
              throw fail('tier_sold_out', `Tier ${tier.id} is sold out`, { tierId: tier.id, left: 0 });
            }
            ticket.tierId = tier.id;
          }
        }

        if (input.holderName !== undefined && input.holderName !== null && input.holderName.trim() !== '') {
          ticket.holderName = cleanName(input.holderName, 'holderName');
        }

        return { ticket: adminTicketFromOrder(order, ticket) };
      }

      // 2. Also support editing seeded demo door tickets
      const demo = state.demoDoorTickets.find((d) => d.id === input.ticketId);
      if (demo) {
        if (demo.checkedInAt) throw fail('checked_in', 'Cannot edit a ticket that has already been checked in');
        if (demo.status === 'cancelled' || demo.status === 'released') {
          throw fail('already_cancelled', 'Cannot edit a cancelled ticket');
        }
        if (input.seatId !== undefined && input.seatId !== null && input.seatId.trim() !== '') {
          const nextSeatId = input.seatId.trim().toUpperCase();
          if (nextSeatId !== demo.seat.id) {
            const seatObj = SEAT_BY_ID.get(nextSeatId);
            if (!seatObj) throw badRequest(`Unknown seat: ${nextSeatId}`, 'seatId');
            if (SEEDED.blocked.has(nextSeatId)) {
              throw fail('seat_blocked', `Seat ${nextSeatId} is blocked`, { seats: [nextSeatId] });
            }
            if (liveTickets().has(nextSeatId)) {
              throw fail('seat_taken', `Seat ${nextSeatId} is already taken`, { seats: [nextSeatId] });
            }
            demo.seat = { id: seatObj.id, level: seatObj.level, row: seatObj.row, number: seatObj.number };
          }
        }
        if (input.tierId !== undefined && input.tierId !== null && input.tierId.trim() !== '') {
          const nextTierId = input.tierId.trim();
          if (nextTierId !== demo.tier.id) {
            const tier = TIER_DEFS.find((t) => t.id === nextTierId);
            if (!tier) throw badRequest('Unknown ticket tier', 'tierId');
            const states = tierStates();
            const tState = states.get(tier.id)!;
            if (tState.left !== null && tState.left <= 0) {
              throw fail('tier_sold_out', `Tier ${tier.id} is sold out`, { tierId: tier.id, left: 0 });
            }
            demo.tier = { id: tier.id, name: tier.name, vip: tier.vip };
          }
        }
        if (input.holderName !== undefined && input.holderName !== null && input.holderName.trim() !== '') {
          demo.holderName = cleanName(input.holderName, 'holderName');
        }
        return { ticket: adminTicketFromDemo(demo) };
      }

      throw fail('not_found', 'Ticket not found');
    }),

  staffRevokeTicket: (ticketId, reason) =>
    run('staffRevokeTicket', () => {
      requireRole('admin');
      if (!reason || !reason.trim()) {
        throw badRequest('Revoke reason is required', 'reason');
      }
      for (const order of state.orders) {
        const ticket = order.tickets.find((t) => t.id === ticketId);
        if (!ticket) continue;
        if (ticket.status === 'cancelled' || ticket.status === 'released') {
          throw fail('already_cancelled', 'Ticket is already cancelled');
        }
        ticket.status = 'cancelled';
        ticket.code = null;
        if (order.tickets.every((t) => t.status === 'cancelled' || t.status === 'released')) {
          order.status = 'cancelled';
        }
        return {
          ticket: adminTicketFromOrder(order, ticket),
          order: orderView(order),
        };
      }

      const demo = state.demoDoorTickets.find((d) => d.id === ticketId);
      if (demo) {
        if (demo.status === 'cancelled' || demo.status === 'released') {
          throw fail('already_cancelled', 'Ticket is already cancelled');
        }
        demo.status = 'cancelled';
        return {
          ticket: adminTicketFromDemo(demo),
          order: orderFromDemo(demo),
        };
      }

      throw fail('not_found', 'Ticket not found');
    }),

  staffManageCoupon: (input) =>
    run('staffManageCoupon', () => {
      requireRole('admin');
      if (input.action === 'grant') {
        if (!input.userId) throw badRequest('User is required to grant a coupon', 'userId');
        const user = state.users.find((u) => u.id === input.userId);
        if (!user) throw fail('not_found', 'Account not found');

        const rawCode = input.couponCode?.trim().toUpperCase();
        let code = rawCode || '';
        if (code) {
          if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
            throw badRequest('Coupon code must be 3–32 chars (A–Z, 0–9, -, _)', 'couponCode');
          }
          if (state.coupons.some((c) => c.code.toUpperCase() === code)) {
            throw fail('code_taken', `Coupon code ${code} already exists`);
          }
        } else {
          do {
            code = `ADM-${newCouponCode().slice(3)}`;
          } while (state.coupons.some((c) => c.code === code));
        }

        const pct = input.discountPct !== undefined && input.discountPct !== null ? Number(input.discountPct) : null;
        const vnd =
          input.discountVnd !== undefined && input.discountVnd !== null
            ? Math.round(Number(input.discountVnd))
            : pct === null
              ? 20000
              : null;
        if (pct !== null && (!Number.isFinite(pct) || pct <= 0 || pct > 100)) {
          throw badRequest('Discount % must be between 1 and 100', 'discountPct');
        }
        if (vnd !== null && (!Number.isFinite(vnd) || vnd < 0)) {
          throw badRequest('Discount VND must be >= 0', 'discountVnd');
        }
        const maxUses = Math.max(1, Math.round(input.maxUses ?? 1));
        const created: StoredCoupon = {
          code,
          source: input.reason?.trim() || 'staff_grant',
          discountVnd: vnd,
          discountPct: pct,
          shareable: maxUses > 1,
          maxUses,
          usesCount: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
          userId: user.id,
          responseId: null,
        };
        state.coupons.push(created);
        return { coupon: publicCoupon(created) };
      }

      const wantedCode = input.couponCode?.trim().toUpperCase();
      if (!wantedCode) throw badRequest('Coupon code is required', 'couponCode');
      const found = state.coupons.find((c) => c.code.toUpperCase() === wantedCode);
      if (!found) throw fail('not_found', `Coupon ${wantedCode} not found`);

      if (input.action === 'revoke') {
        found.status = 'revoked';
        return { coupon: publicCoupon(found) };
      }

      if (input.action === 'update') {
        if (input.discountPct !== undefined) {
          const pct = input.discountPct === null ? null : Number(input.discountPct);
          if (pct !== null && (!Number.isFinite(pct) || pct <= 0 || pct > 100)) {
            throw badRequest('Discount % must be between 1 and 100', 'discountPct');
          }
          found.discountPct = pct;
        }
        if (input.discountVnd !== undefined) {
          const vnd = input.discountVnd === null ? null : Math.round(Number(input.discountVnd));
          if (vnd !== null && (!Number.isFinite(vnd) || vnd < 0)) {
            throw badRequest('Discount VND must be >= 0', 'discountVnd');
          }
          found.discountVnd = vnd;
        }
        if (input.maxUses !== undefined && input.maxUses !== null) {
          const maxUses = Math.max(1, Math.round(input.maxUses));
          found.maxUses = maxUses;
          found.shareable = maxUses > 1;
        }
        return { coupon: publicCoupon(found) };
      }

      throw badRequest('Unknown coupon action', 'action');
    }),

  staffResetSurvey: (input) =>
    run('staffResetSurvey', (): StaffResetSurveyResult => {
      requireRole('admin');
      const user = state.users.find((u) => u.id === input?.userId);
      if (!user) throw fail('not_found', 'Account not found');

      const version = (input.surveyVersion ?? 'wave2').trim().toLowerCase() || 'wave2';
      const revokeCoupon = input.revokeCoupon ?? true;
      const clearEarnedReferrals = input.clearEarnedReferrals ?? false;
      const emailLower = user.email.toLowerCase();

      // 1. Delete matching survey responses for this account & version
      const beforeResp = state.surveyResponses.length;
      const deletedVisitorIds = new Set<string>();
      state.surveyResponses = state.surveyResponses.filter((r) => {
        const matchesUser =
          r.userId === user.id || (r.userEmail !== null && r.userEmail.toLowerCase() === emailLower);
        const matchesVersion = r.surveyVersion.toLowerCase() === version;
        if (matchesUser && matchesVersion) {
          deletedVisitorIds.add(r.visitorId);
          return false;
        }
        return true;
      });
      const responsesDeleted = beforeResp - state.surveyResponses.length;

      // Clear survey_complete referral events tied to reset user so funnel stays accurate
      state.referralEvents = state.referralEvents.filter(
        (e) => !(e.eventType === 'survey_complete' && (e.userId === user.id || deletedVisitorIds.has(e.visitorId))),
      );

      // 2. Optionally clear unused Wave 2 survey coupon(s) so user can re-test from scratch
      let couponCleared = false;
      if (revokeCoupon) {
        const beforeCoupons = state.coupons.length;
        state.coupons = state.coupons.filter((c) => {
          const isTargetUser = c.userId === user.id;
          const isVersionCoupon =
            c.source === `survey:${version}` ||
            c.source === `survey_${version}` ||
            c.source === `${version}_survey`;
          const isUnused = (c.usesCount ?? 0) === 0;
          return !(isTargetUser && isVersionCoupon && isUnused);
        });
        couponCleared = state.coupons.length < beforeCoupons;
      }

      // 3. Clear incoming referral row (if this account gave someone else +5%) and recompute that referrer's %
      let incomingReferralCleared = false;
      const affectedReferrers = new Set<string>();
      const remainingReferrals: StoredReferral[] = [];
      for (const ref of state.referrals) {
        if (ref.referredUserId === user.id) {
          incomingReferralCleared = true;
          affectedReferrers.add(ref.referrerUserId);
        } else {
          remainingReferrals.push(ref);
        }
      }
      state.referrals = remainingReferrals;
      for (const referrerId of affectedReferrers) {
        recomputeUserSurveyDiscount(referrerId);
      }

      // 4. Optionally clear earned referrals (reset this user's referral progress to 0/3)
      let earnedReferralsCleared = 0;
      if (clearEarnedReferrals) {
        const beforeRefs = state.referrals.length;
        state.referrals = state.referrals.filter((ref) => ref.referrerUserId !== user.id);
        earnedReferralsCleared = beforeRefs - state.referrals.length;
        recomputeUserSurveyDiscount(user.id);
      }

      return {
        ok: true,
        responsesDeleted,
        couponCleared,
        incomingReferralCleared,
        earnedReferralsCleared,
        account: accountSummaryOf(user),
      };
    }),

  staffGetProjectionConfig: (key = 'default') =>
    run('staffGetProjectionConfig', (): ProjectionConfigRow | null => {
      requireRole('marketing', 'admin');
      const k = (key ?? 'default').trim().toLowerCase() || 'default';
      if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(k)) throw badRequest('Invalid config key', 'key');
      const row = state.projectionConfigs?.[k];
      return row ? (JSON.parse(JSON.stringify(row)) as ProjectionConfigRow) : null;
    }),

  staffSaveProjectionConfig: (key, config) =>
    run('staffSaveProjectionConfig', (): ProjectionConfigRow => {
      requireRole('admin');
      const actor = currentUser()!;
      const k = (key ?? 'default').trim().toLowerCase() || 'default';
      if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(k)) throw badRequest('Invalid config key', 'key');
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw badRequest('config must be a JSON object', 'config');
      }
      const raw = JSON.stringify(config);
      if (new TextEncoder().encode(raw).length > 65536) {
        throw badRequest('config exceeds 64 KB limit', 'config');
      }
      const safeName = actor.name && !actor.name.includes('@') ? actor.name.trim().slice(0, 40) : actor.role;
      const row: ProjectionConfigRow = {
        key: k,
        config: JSON.parse(raw) as Record<string, unknown>,
        updatedAt: nowIso(),
        updatedByLabel: safeName,
      };
      if (!state.projectionConfigs) state.projectionConfigs = {};
      state.projectionConfigs[k] = row;
      return JSON.parse(JSON.stringify(row)) as ProjectionConfigRow;
    }),

  staffListProjectionSnapshots: (limit = 30) =>
    run('staffListProjectionSnapshots', (): ProjectionSnapshotRow[] => {
      requireRole('marketing', 'admin');
      const lim = Math.min(100, Math.max(1, Math.round(limit || 30)));
      const list = (state.projectionSnapshots ?? []).slice(0, lim).map(({ createdById: _c, ...rest }) => rest);
      return JSON.parse(JSON.stringify(list)) as ProjectionSnapshotRow[];
    }),

  staffSaveProjectionSnapshot: (input: SaveProjectionSnapshotInput) =>
    run('staffSaveProjectionSnapshot', (): ProjectionSnapshotRow => {
      requireRole('marketing', 'admin');
      const actor = currentUser()!;
      const label = (input?.label ?? '').trim();
      if (label.length < 1 || label.length > 80) throw badRequest('label must be 1–80 characters', 'label');
      if (!['worst', 'likely', 'hyper'].includes(input.scenario)) throw badRequest('Invalid scenario', 'scenario');
      if (!['blended', 'opus_conservative', 'gemini_active'].includes(input.priorPreset)) {
        throw badRequest('Invalid priorPreset', 'priorPreset');
      }
      if (typeof input.seed !== 'number' || !Number.isFinite(input.seed)) throw badRequest('seed is required', 'seed');
      if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) {
        throw badRequest('payload must be a JSON object', 'payload');
      }
      const raw = JSON.stringify(input.payload);
      if (new TextEncoder().encode(raw).length > 65536) throw badRequest('payload exceeds 64 KB limit', 'payload');
      const list = (state.projectionSnapshots ??= []);
      const cutoff = nowMs() - 60 * 60 * 1000;
      const recent = list.filter((s) => s.createdById === actor.id && Date.parse(s.createdAt) >= cutoff).length;
      if (recent >= 10) throw fail('rate_limited', 'Snapshot limit reached (max 10 per hour)', { limit: 10 });
      const safeName = actor.name && !actor.name.includes('@') ? actor.name.trim().slice(0, 40) : actor.role;
      const id = (state.nextProjectionSnapshotId ??= 1);
      state.nextProjectionSnapshotId = id + 1;
      const stored = {
        id,
        label,
        scenario: input.scenario,
        priorPreset: input.priorPreset,
        seed: Math.round(input.seed),
        payload: JSON.parse(raw) as Record<string, unknown>,
        createdAt: nowIso(),
        createdByLabel: safeName,
        createdById: actor.id,
      };
      list.unshift(stored);
      const { createdById: _c, ...pub } = stored;
      return JSON.parse(JSON.stringify(pub)) as ProjectionSnapshotRow;
    }),

  staffDeleteProjectionSnapshot: (id: number) =>
    run('staffDeleteProjectionSnapshot', (): DeleteProjectionSnapshotResult => {
      requireRole('admin');
      if (!Number.isFinite(id) || id <= 0) throw badRequest('Invalid snapshot id', 'id');
      const list = (state.projectionSnapshots ??= []);
      const before = list.length;
      state.projectionSnapshots = list.filter((s) => s.id !== id);
      return { deleted: state.projectionSnapshots.length < before, id };
    }),

  staffProjectionReceipts: () =>
    run('staffProjectionReceipts', () => {
      requireRole('admin');
      return { preview: true, byDay: [] };
    }),

  staffProjectionInputs: (version = 'wave2', since = '2026-12-09T13:00:00Z') =>
    run('staffProjectionInputs', (): ProjectionInputs => {
      requireRole('marketing', 'admin');
      const ver = (version ?? 'wave2').trim().toLowerCase() || 'wave2';
      if (!/^[a-z0-9_-]{1,32}$/.test(ver)) throw badRequest('Invalid survey version', 'version');
      // Deterministic anonymized demo cohort shaped like Wave 2 aggregate proportions (zero real rows/PII).
      let rng = 0x20270411;
      const next = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng / 4294967296;
      };
      const pick = <T,>(items: readonly [T, number][]): T => {
        let r = next();
        for (const [val, w] of items) {
          r -= w;
          if (r <= 0) return val;
        }
        return items[items.length - 1]![0];
      };
      const pinnedSurveys: ProjectionPinnedSurvey[] = [];
      for (let i = 1; i <= 210; i++) {
        const isRemote = i > 201;
        const loc = isRemote ? 'remote' : pick<'hanoi' | 'travel' | 'unsure'>([['hanoi', 0.85], ['travel', 0.07], ['unsure', 0.08]]);
        const dates: string[] = [];
        if (!isRemote) {
          if (next() < 0.577) dates.push('2027-04-03');
          if (next() < 0.607) dates.push('2027-04-04');
          if (next() < 0.502) dates.push('2027-04-10');
          if (next() < 0.493) dates.push('2027-04-11');
          if (dates.length === 0) dates.push('2027-04-04');
        }
        const area: string[] = [];
        if (!isRemote) {
          if (next() < 0.49) area.push('tay_ho');
          if (next() < 0.62) area.push('central');
          if (next() < 0.71) area.push('cau_giay');
          if (area.length === 0) area.push('other');
        }
        const merch: string[] = [];
        if (next() < 0.67) merch.push('charm');
        if (next() < 0.563) merch.push('tshirt');
        if (next() < 0.544) merch.push('lightstick');
        if (next() < 0.485) merch.push('postcard');
        if (next() < 0.408) merch.push('tote');
        const isAuth = next() < 0.85;
        pinnedSurveys.push({
          ord: i,
          day: i <= 185 ? '2026-12-10' : '2026-12-11',
          isRemote,
          loc,
          area,
          vibe: isRemote ? null : pick([['seated_theater', 0.204], ['standing_livehouse', 0.343], ['either', 0.453]]),
          dates,
          slot: isRemote ? null : pick([['afternoon', 0.15], ['evening', 0.52], ['either', 0.33]]),
          group: isRemote ? null : pick([['solo', 0.378], ['pair', 0.36], ['small_group', 0.2], ['big_group', 0.062]]),
          price: isRemote ? null : pick([['150k', 0.254], ['200k', 0.299], ['250k', 0.224], ['350k', 0.119], ['450k_plus', 0.104]]),
          intent: isRemote ? null : pick([['first_week', 0.398], ['closer_to_date', 0.139], ['depends', 0.418], ['just_looking', 0.045]]),
          bundle: isRemote ? null : pick([['standard_only', 0.284], ['400k_600k', 0.289], ['800k_1000k', 0.065], ['1200k_1500k', 0.025], ['depends', 0.337]]),
          merch,
          acts: ['j_pop_rock'],
          trustW: next() < 0.86 ? 1 : 0.72,
          couponPct: isAuth ? pick([[10, 0.9], [15, 0.04], [20, 0.02], [25, 0.04]]) : 0,
          isAuth,
          hasRef: next() < 0.18,
          platform: pick([['facebook', 0.62], ['referral', 0.18], ['discord', 0.12], ['direct', 0.08]]),
        });
      }
      return {
        generatedAt: nowIso(),
        version: ver,
        since,
        survey: {
          total: 238,
          clean: 210,
          flagged: 28,
          auth: 202,
          anon: 36,
          hanoiTotal: 229,
          hanoiClean: 201,
          remoteClean: 9,
          uniqueDevices: 226,
          uniqueIps: 194,
          hanoiUniqueIps: 185,
          first24hCount: 210,
          next24hCount: 28,
          nudgedCount: 19,
          weightSumHanoi: 204.6,
          kishNeffHanoi: 192.4,
          byDay: [
            { day: '2026-12-09', total: 88, clean: 79 },
            { day: '2026-12-10', total: 122, clean: 106 },
            { day: '2026-12-11', total: 28, clean: 25 },
          ],
          flags: { duplicate_device: 6, ip_burst: 8, too_fast: 11, all_options_mash: 5, straight_line: 3, budget_mismatch: 2, gibberish_text: 0 },
          cleanCounts: {
            purchase_intent: { first_week: 80, closer_to_date: 28, depends: 84, just_looking: 9 },
            price_comfort: { '150k': 51, '200k': 60, '250k': 45, '350k': 24, '450k_plus': 21 },
            venue_vibe: { seated_theater: 41, standing_livehouse: 69, either: 91 },
            date_fit: { '2027-04-03': 116, '2027-04-04': 122, '2027-04-10': 101, '2027-04-11': 99 },
          },
          weightedCounts: {},
        },
        referrals: {
          visits: 112,
          starts: 64,
          completes: 49,
          authCompletes: 43,
          signups: 38,
          sharersWithClicks: 29,
          totalCredits: 43,
          flaggedCredits: 9,
          sameIpCredits: 14,
          bothFlaggedAndSameIp: 6,
          sameDeviceCredits: 0,
          cleanDistinctIpCredits: 26,
        },
        coupons: {
          total: 202,
          avgDiscountPct: 10.97,
          byPct: [
            { pct: 10, count: 183, redeemedCount: 0 },
            { pct: 15, count: 7, redeemedCount: 0 },
            { pct: 20, count: 4, redeemedCount: 0 },
            { pct: 25, count: 8, redeemedCount: 0 },
          ],
        },
        linksByPlatform: [
          { platform: 'facebook', linkCount: 38, activeLinkCount: 12, visits: 294, starts: 162, completes: 118, signups: 98, paidTickets: 0 },
          { platform: 'discord', linkCount: 8, activeLinkCount: 3, visits: 64, starts: 38, completes: 29, signups: 26, paidTickets: 0 },
          { platform: 'tiktok', linkCount: 5, activeLinkCount: 2, visits: 21, starts: 9, completes: 6, signups: 5, paidTickets: 0 },
        ],
        orders: {
          heldCount: 0,
          paidCount: 0,
          cancelledOrExpiredCount: 0,
          paidTickets: 0,
          heldTickets: 0,
          checkedInTickets: 0,
          surveyCouponRedeemedOrders: 0,
          byDay: [],
          byTier: [],
        },
        surveyToOrder: {
          minCellSize: 5,
          byIntent: [
            { bucket: 'first_week', surveyedClean: 80, paidBuyers: 0, suppressed: false },
            { bucket: 'closer_to_date', surveyedClean: 28, paidBuyers: 0, suppressed: false },
            { bucket: 'depends', surveyedClean: 84, paidBuyers: 0, suppressed: false },
            { bucket: 'just_looking', surveyedClean: 9, paidBuyers: 0, suppressed: false },
          ],
          suppressedIntentPaidTotal: 0,
          byArea: [
            { bucket: 'tay_ho', surveyedClean: 99, paidBuyers: 0, suppressed: false },
            { bucket: 'central', surveyedClean: 125, paidBuyers: 0, suppressed: false },
            { bucket: 'cau_giay', surveyedClean: 143, paidBuyers: 0, suppressed: false },
            { bucket: 'other', surveyedClean: 41, paidBuyers: 0, suppressed: false },
          ],
          suppressedAreaPaidTotal: 0,
        },
        pinnedSurveys,
      };
    }),
};

// ---------------------------------------------------------------------------
// Preview controls
// ---------------------------------------------------------------------------

/** Dev-only stand-in helper: sign into or switch the current preview user to a specific role (admin/marketing/door/buyer). */
export function setStandInRole(role: Role): User {
  const current = currentUser();
  if (current) {
    current.role = role;
    save();
    auth.set(true);
    return publicUser(current);
  }
  const email = `${role}@kodomare.preview`;
  let user = state.users.find((u) => u.email === email);
  if (!user) {
    const names: Record<Role, string> = {
      admin: 'Dex (Admin)',
      marketing: 'dwmaanx (Marketing)',
      door: 'Kylain (Door)',
      buyer: 'Preview Buyer',
      stats: 'Bot Stats',
    };
    user = {
      id: newUserId(),
      email,
      role,
      name: names[role],
      phone: '0912345678',
      createdAt: nowIso(),
      passwordHash: hashPassword(email, 'previewpass'),
    };
    state.users.push(user);
  } else {
    user.role = role;
  }
  logInAs(user);
  save();
  return publicUser(user);
}

export function setStandInClock(iso: string | null): void {
  const target = iso === null ? Date.parse(DEFAULT_CLOCK) : Date.parse(iso);
  if (Number.isNaN(target)) throw new Error(`setStandInClock: not a date: ${iso}`);
  state.clockOffsetMs = target - Date.now();
  save();
}

export function setStandInDelay(ms: number | null): void {
  delayMs = ms === null ? null : Math.max(0, ms);
}

export function setStandInFailure(method: keyof ApiClient | null, code?: ApiErrorCode, details?: Record<string, unknown>): void {
  if (method === null) {
    failures.clear();
    return;
  }
  if (!code) {
    failures.delete(method);
    return;
  }
  failures.set(method, { code, details });
}

export function setStandInHoldSeconds(seconds: number | null): void {
  state.holdSeconds = seconds === null ? DEFAULT_HOLD_SECONDS : Math.max(1, seconds);
  save();
}

export function resetStandIn(): void {
  state = freshState();
  delayMs = null;
  failures.clear();
  failedLogins.clear();
  lastPaymentCheckAt = -Infinity;
  try {
    session()?.removeItem(STATE_KEY);
  } catch {
    // ignore
  }
  auth.set(false);
  notifySeatWatchers();
}
