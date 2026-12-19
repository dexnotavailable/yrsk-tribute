/*
  Shared types for the /staff/projection simulator.

  Every number the model uses is a Knob with a source tag:
    DATA       observed in our own surveys, links or sales
    BENCHMARK  an outside reference (not Hanoi-specific); the note names where
    ASSUMPTION an editable guess
  The UI shows the tag next to every value. Nothing here holds a final ticket
  price or the team budget: those come from the private Supabase config row.
*/

export type Scenario = 'worst' | 'likely' | 'hyper';
export type PriorPreset = 'blended' | 'opus_conservative' | 'gemini_active';
export type SourceTag = 'DATA' | 'BENCHMARK' | 'ASSUMPTION';

export type VenueId = 'hub' | 'dai_nam';
export type ShowDateId = '2027-04-03' | '2027-04-04' | '2027-04-10' | '2027-04-11';
export const SHOW_DATES: readonly ShowDateId[] = ['2027-04-03', '2027-04-04', '2027-04-10', '2027-04-11'];

export type MerchItem = 'charm' | 'tshirt' | 'wristband' | 'postcard' | 'tote';
export const MERCH_ITEMS: readonly MerchItem[] = ['charm', 'tshirt', 'wristband', 'postcard', 'tote'];
export type ShelfMode = 'preorder' | 'booth' | 'both' | 'off';

/** Segment index: 0 core Yorushika/Kodomare, 1 adjacent communities, 2 J-culture/fes, 3 guest bands/VNMC, 4 casual students. */
export const SEGMENTS = ['A', 'B', 'C', 'D', 'E'] as const;
export const SEG_CORE = 0;
export const SEG_ADJ = 1;
export const SEG_JCULT = 2;
export const SEG_BANDS = 3;
export const SEG_CASUAL = 4;

/** Channels a post can go out on. */
export const CHANNELS = ['fb_groups', 'kodomare_page', 'tiktok', 'discord', 'partners', 'guest_bands', 'offline', 'survey_list'] as const;
export type ChannelId = (typeof CHANNELS)[number];
export const CH_FB = 0;
export const CH_PAGE = 1;
export const CH_TIKTOK = 2;
export const CH_DISCORD = 3;
export const CH_PARTNERS = 4;
export const CH_BANDS = 5;
export const CH_OFFLINE = 6;
export const CH_SURVEY = 7;

/** Area index. Multi-area survey answers keep every area; travel friction uses the nearest. */
export const AREAS = ['tay_ho', 'central', 'cau_giay', 'other', 'out_of_town'] as const;
export type AreaId = (typeof AREAS)[number];

/** Intent bucket. 4 = never surveyed (cold), 5 = surveyed remote (cannot come). */
export const INTENTS = ['first_week', 'closer_to_date', 'depends', 'just_looking', 'cold', 'remote'] as const;
export const INTENT_COLD = 4;
export const INTENT_REMOTE = 5;

export const AGE_BANDS = ['<18', '18-25', '26-30', '31+'] as const;

/** Ticket tiers as stored on an agent. */
export const TIERS = ['none', 'early_bird', 'standard', 'late', 'door', 'vip'] as const;
export const TIER_NONE = 0;
export const TIER_EB = 1;
export const TIER_STD = 2;
export const TIER_LATE = 3;
export const TIER_DOOR = 4;
export const TIER_VIP = 5;

/** How a ticket came about. Every ticket is one agent: no multipliers. */
export const VIA = ['none', 'direct', 'partner', 'referral', 'door'] as const;
export const VIA_DIRECT = 1;
export const VIA_PARTNER = 2;
export const VIA_REFERRAL = 3;
export const VIA_DOOR = 4;

/** Milestone flags (bit set). */
export const F_SAW = 1;
export const F_SURVEYED = 2;
export const F_VISITED = 4;
export const F_SHARED = 8;
export const F_BOUGHT = 16;
export const F_CHECKED_IN = 32;
export const F_WAITLIST = 64;
export const F_COMP = 128;

/** "Never" for the Int16 milestone-day arrays, so `day <= t` is false for every t. */
export const NEVER = 32767;

export type KnobId =
  | 'poolCore' | 'poolAdj' | 'poolJcult' | 'poolBands' | 'poolCasual'
  | 'pFirstWeek' | 'pCloser' | 'pDepends' | 'pJustLooking' | 'pWave1Only' | 'unsureFactor'
  | 'cvrWarm' | 'cvrAdj' | 'cvrCasual'
  | 'ctrCore' | 'ctrAdj' | 'ctrJcult' | 'ctrBands' | 'ctrCasual'
  | 'kReferral' | 'shareRate' | 'partyTarget' | 'pairLinkShare' | 'dualRespondentShare' | 'socialPullK'
  | 'halfLifeSocial' | 'halfLifeTiktok' | 'repeatFatigue' | 'personalFatigue'
  | 'partnerActivation' | 'tetReach' | 'tetWallet' | 'examDampener'
  | 'noShowHanoi' | 'noShowTravel' | 'noShowU18' | 'noShowVip' | 'rainChance' | 'rainAddPp' | 'thanhMinhAddPp'
  | 'attachRate' | 'itemsPerBuyer' | 'vipPackOverlap' | 'preorderShareBig' | 'preorderShareSmall'
  | 'below150Share' | 'wtpSoftK' | 'wtpDeflator' | 'dateMissFactor' | 'slotMissFactor'
  | 'seatedAtStanding' | 'standingAtSeated' | 'vipTake' | 'vipUpgrade' | 'doorWalkup' | 'w1Overlap'
  | 'poolPartnerOnly' | 'fatigueRecoveryDays' | 'intentCooling' | 'firstWeekSpeed' | 'coldDeferShare' | 'preorderOnlyKeep'
  | 'macroSigmaReach' | 'macroSigmaCvr' | 'macroSigmaIntent' | 'macroSigmaK';

export type KnobDef = {
  id: KnobId;
  tag: SourceTag;
  /** Short plain-English label. */
  label: string;
  /** Where the number comes from, shown in the tooltip. */
  basis: string;
  unit: 'count' | 'share' | 'days' | 'mult' | 'k' | 'pp';
  /** [worst, likely, hyper] */
  values: readonly [number, number, number];
  /** Optional per-preset values; blended takes the midpoint of the two. */
  opus?: readonly [number, number, number];
  gemini?: readonly [number, number, number];
};

export type Params = Record<KnobId, number>;

export type Beat = {
  id: string;
  label: { en: string; vi: string };
  /** ISO date (Vietnam calendar day), or relative: 'launch+N' / 'show-N' days. */
  date: string;
  channels: number[];
  /** Reach multiplier for this post on top of the channel's base reach. */
  mult: number;
  enabled: boolean;
  /** Optional effect while the beat window is open. */
  effect?: 'pair_promo' | 'vip_open' | 'late_step' | 'launch' | 'none';
  /** Where the date comes from. */
  source: string;
};

export type VenueDraft = {
  label: string;
  area: 'tay_ho' | 'central';
  kind: 'standing' | 'seated';
  capacity: number;
  capacityTag: SourceTag;
  capacityNote: string;
  comps: number;
  chairs: number;
  /** Team draft fixed budget. null = not entered, so break-even and net are null too. */
  fixedBudgetVnd: number | null;
};

/**
 * One cost. Most suppliers take part up front to book and the rest later, so a
 * bill has a deposit and a balance, each with its own due date.
 * Dates are ISO days, or relative: 'launch+N', 'show-N', 'show+N'.
 */
export type Bill = {
  id: string;
  refund?: boolean;
  label: string;
  /** Full cost of the item. */
  amountVnd: number;
  /** Part paid up front. 0 = nothing up front. */
  depositVnd: number;
  depositDue: string;
  balanceDue: string;
  /** Only counted when this venue is selected. */
  venue: VenueId | 'any';
  enabled: boolean;
  /** Where the number comes from (sheet row, quote, guess). */
  source: string;
};

/** Money on hand and money owed. Private: saved in the config row, never in git. */
export type CashDraft = {
  /** Cash in hand before sales open. null = not entered. */
  floatVnd: number | null;
  bills: Bill[];
  /** Count the model's own print costs (merch, VIP packs, gift cards) as a bill on the merch lock date. */
  autoPrintBill: boolean;
};

export type MerchDraft = { mode: ShelfMode; priceK: number; costK: number; boothStock: number };

export type PriceDraft = {
  ebK: number;
  standardK: number;
  lateK: number;
  doorK: number;
  vipK: number;
  pairDiscountPct: number;
};

/** The team's working setup. Saved privately in public.projection_configs, never in git. */
export type DraftConfig = {
  version: 2;
  venue: VenueId;
  showDate: ShowDateId;
  slot: 'afternoon' | 'evening';
  launchDate: string;
  vipOpenDate: string;
  lateStepDate: string;
  couponDays: number;
  couponCapK: number;
  prices: PriceDraft;
  /** Where the prices came from, shown as a badge. */
  priceSource: 'proposal' | 'team' | 'live';
  ebCap: number;
  /** Early Bird also ends after this many sales days. null = only the ticket cap ends it. */
  ebDays: number | null;
  vipCap: number;
  venues: Record<VenueId, VenueDraft>;
  merch: Record<MerchItem, MerchDraft>;
  merchLockDays: number;
  vipPackCostK: number;
  giftCardCostK: number;
  beats: Beat[];
  toggles: { janExams: boolean; tetDip: boolean; thanhMinhRisk: boolean; aprilExamRisk: boolean; rainShock: boolean };
  /** null = scenario default (12k / 25k / 46k). */
  poolSize: number | null;
  knobOverrides: Partial<Record<KnobId, number>>;
  cash: CashDraft;
};

/** How the worlds of a batch are spread: one scenario's point values, or every guess drawn across its range. */
export type Spread = 'point' | 'range';

/** One real survey answer, already reduced to buckets by the database (no ids, no free text). */
export type PinnedSurvey = {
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

export type MacroDraw = {
  reach: number;
  ctr: number;
  cvr: number;
  intent: number;
  k: number;
  attach: number;
  rain: boolean;
};

export type MerchItemResult = {
  preorderUnits: number;
  boothDemand: number;
  boothSold: number;
  stockouts: number;
  leftover: number;
  revenueVnd: number;
  cogsVnd: number;
  lostPreorderAfterLock: number;
  /** Would have bought at the table, but the item is pre-order only and they did not order ahead. */
  lostNoBooth: number;
};

export type WorldSummary = {
  seed: number;
  paidTickets: number;
  ticketsByTier: Record<'early_bird' | 'standard' | 'late' | 'door' | 'vip', number>;
  vipUpgrades: number;
  waitlist: number;
  sellableCap: number;
  /** People in this world's crowd (the roster can hold more than one world uses). */
  crowdSize: number;
  grossTicketVnd: number;
  ebDiscountVnd: number;
  couponDiscountVnd: number;
  couponRedemptions: number;
  pairDiscountVnd: number;
  ticketReceiptsVnd: number;
  refundsVnd: number;
  /** Cumulative paid tickets at the end of each sales day, index 0 = launch day. */
  cumTickets: number[];
  /** Cumulative ticket cash (VND) by day. */
  cumCashVnd: number[];
  upgradesByDayVnd: number[];
  preordersByDayVnd: number[];
  /**
   * Cash position by day with the float left out: all money in (tickets, merch
   * pre-orders, booth) minus all bills due so far. One slot longer than the
   * sales days: the last slot is "settled after the show".
   */
  cumNetCashVnd: number[];
  /** All money in by day (same length as cumNetCashVnd). */
  cumInflowVnd: number[];
  /** Bills due before sales open (negative or 0): the position before the first ticket. */
  preLaunchNetVnd: number;
  /** Lowest point of the cash position, float left out, and the slot it happens in (-1 = before sales open). */
  minNetCashVnd: number;
  minNetCashDay: number;
  /** Cash position just before each payment in the bill schedule, float left out (same order as the schedule). */
  billCashBeforeVnd: number[];
  /** Sum of the bills entered for this venue, and of the model's own print bill. */
  billsTotalVnd: number;
  printBillVnd: number;
  /** Simulated buying accounts from signed-in survey rows, by intent and day. */
  intentPaidCum: number[][];
  /** First-3-day site visitors (days 0-2), to compare with a real push. */
  launchVisitors: number;
  originatingParties: number;
  partnerJoins: number;
  referralParties: number;
  pinnedBuyers: number;
  wave1Buyers: number;
  coldBuyers: number;
  doorBuyers: number;
  partyRatio: number;
  checkedIn: number;
  noShows: number;
  rain: boolean;
  exposed: number;
  visited: number;
  shared: number;
  surveyed: number;
  merch: Record<MerchItem, MerchItemResult>;
  merchRevenueVnd: number;
  merchCogsVnd: number;
  vipPackCogsVnd: number;
  giftCardCogsVnd: number;
  contributionBeforeFixedVnd: number;
  /** null when neither bills nor a venue budget are entered. */
  netProfitVnd: number | null;
  /** How the friend and referral strengths landed on this roster (the same for every world of a batch). */
  coupling: Coupling | null;
};

/** One payment in the schedule, resolved to a sales day. */
export type ScheduledPayment = {
  billId: string;
  refund?: boolean;
  label: string;
  part: 'deposit' | 'balance' | 'print';
  amountVnd: number;
  /** Sales day; -1 = before sales open; showDay + 1 = after the show. */
  day: number;
  iso: string;
};

export type BillOutlook = ScheduledPayment & {
  /** Cash position before paying, float included (0 when not entered). */
  cashBefore: Quantiles;
  /** Share of worlds where the payment is covered. */
  coveredShare: number;
};

export type Runway = {
  floatVnd: number;
  floatEntered: boolean;
  /** Share of worlds where the balance dips below zero at any point. */
  shortOdds: number;
  lowestBalance: Quantiles;
  /** Slot of the lowest point in the median world (-1 = before sales open). */
  lowestDay: number;
  endBalance: Quantiles;
  payments: BillOutlook[];
};

/** How well the friend and referral strengths hit their targets on this crowd. */
export type Coupling = {
  pJoin: number;
  refBoost: number;
  targetRatio: number;
  achievedRatio: number;
  targetK: number;
  achievedK: number;
  /** True when every friend already joins and the target is still out of reach. */
  capped: boolean;
};

export type Quantiles = { p10: number; p50: number; p90: number };

export type McSummary = {
  runs: number;
  seed: number;
  scenario: Scenario;
  preset: PriorPreset;
  paidTickets: Quantiles;
  meanTickets: number;
  /** People in the crowd per world (moves only when pool guesses vary). */
  crowdSize: Quantiles;
  contributionVnd: Quantiles;
  netProfitVnd: Quantiles | null;
  /** Share of runs with net >= 0. null when the budget is not entered. */
  breakEvenOdds: number | null;
  waitlist: Quantiles;
  partyRatio: Quantiles;
  /** Per sales day P10/P50/P90 cumulative tickets. */
  curve: { p10: number[]; p50: number[]; p90: number[] };
  cashCurve: { p10: number[]; p50: number[]; p90: number[] };
  /** Cash position by slot, float left out (one slot longer than the sales days). */
  netCashCurve: { p10: number[]; p50: number[]; p90: number[] };
  /** Position before sales open (bills due before launch), float left out. */
  preLaunchNetVnd: number;
  runway: Runway;
  spread: Spread;
  /** Simulated buying accounts by intent. */
  intentPaidCurve: { p10: number[]; p50: number[]; p90: number[]; mean: number[] }[];
  launchVisitors: Quantiles;
  coupling: Coupling | null;
  /** Run number of the world closest to the median (replayed for the tile view). */
  medoidRun: number;
  /** Booth demand per item across runs, for the sweet-spot calculator. */
  boothDemand: Record<MerchItem, number[]>;
  mix: { pinned: Quantiles; wave1: Quantiles; cold: Quantiles; partner: Quantiles; referral: Quantiles; door: Quantiles };
  soldOutShare: number;
  salesDays: number;
};
