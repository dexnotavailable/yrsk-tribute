/*
  Every starting number the simulator uses, with its source tag.

  [worst, likely, hyper]. Where the two advisor presets disagree, `opus` and
  `gemini` hold their values and "blended" takes the midpoint. Staff can
  override any knob from the UI; overrides are saved in the private config
  row, never in git.

  Wave 1 numbers below are aggregate percentages only (n = 177, 28 Nov to
  8 Dec 2026). The raw file never enters the repo.
*/
import type { Bill, DraftConfig, KnobDef, KnobId, Params, PriorPreset, Scenario, SourceTag } from './types';
import { COUPON_CAP_K, COUPON_DAYS } from './pricing';

export const ANNOUNCEMENT = '2027-01-09';
export const REF_LAUNCH = '2027-01-16';

export const KNOBS: readonly KnobDef[] = [
  // Audience pool. Sum: 12,000 / 25,000 / 46,000.
  { id: 'poolCore', tag: 'ASSUMPTION', unit: 'count', label: 'Core Yorushika / Kodomare fans reachable in Hanoi', basis: 'Includes every real Wave 2 answer (DATA) plus Wave 1-only fans; the rest is a guess', values: [1200, 1800, 3000] },
  { id: 'poolAdj', tag: 'ASSUMPTION', unit: 'count', label: 'Adjacent communities (VnRock, VN Osu!, Tai Nghe)', basis: '152,436 members (DATA) x 32% in Hanoi x 30% active x 0.8 overlap (guesses)', values: [5000, 9000, 14000] },
  { id: 'poolJcult', tag: 'ASSUMPTION', unit: 'count', label: 'J-culture, festival and cosplay crowd', basis: 'Net of the two groups above; no member count known', values: [2500, 6000, 10000] },
  { id: 'poolBands', tag: 'ASSUMPTION', unit: 'count', label: 'Guest-band followers, VNMC, Discord', basis: 'VNMC drew about 200 (DATA); guest bands not confirmed', values: [1300, 2500, 4000] },
  { id: 'poolCasual', tag: 'ASSUMPTION', unit: 'count', label: 'Casual Hanoi students who see a reel or flyer', basis: 'Only the slice actually exposed; 700k+ enrolled is the outer bound (BENCHMARK)', values: [2000, 5700, 15000] },

  { id: 'poolPartnerOnly', tag: 'ASSUMPTION', unit: 'count', label: 'Hanoi fans who only follow partner fan pages', basis: 'Extra people, on top of the pool above, reached only when a partner page (YRSKVN etc.) posts. Follower counts not collected yet: ask the page admins', values: [500, 1500, 4000] },

  // Real survey answers -> a ticket. Applied before the price check.
  { id: 'pFirstWeek', tag: 'ASSUMPTION', unit: 'share', label: '"Buy in the first week" -> actually buys', basis: 'Stated intent shrinks before purchase (Morwitz / Juster); the size of the shrink is our guess', values: [0.28, 0.40, 0.58] },
  { id: 'pCloser', tag: 'ASSUMPTION', unit: 'share', label: '"Going, buying closer to the date" -> buys', basis: 'More plans change before they buy', values: [0.12, 0.25, 0.40] },
  { id: 'pDepends', tag: 'ASSUMPTION', unit: 'share', label: '"Depends on schedule / friends" -> buys', basis: 'Needs both the date and a companion to work', values: [0.05, 0.12, 0.22] },
  { id: 'pJustLooking', tag: 'ASSUMPTION', unit: 'share', label: '"Just looking" -> buys', basis: 'Passive curiosity', values: [0.01, 0.03, 0.07] },
  { id: 'pWave1Only', tag: 'ASSUMPTION', unit: 'mult', label: 'Wave 1-only fans vs the same Wave 2 answer', basis: 'Older answer, no Hanoi question asked; "yes" uses the "closer" rate, "hesitating" the "depends" rate', values: [0.6, 0.8, 1.0] },
  { id: 'unsureFactor', tag: 'ASSUMPTION', unit: 'mult', label: '"Not sure I will be in Hanoi" factor', basis: 'Half as likely as a Hanoi answer', values: [0.35, 0.5, 0.7] },

  { id: 'intentCooling', tag: 'ASSUMPTION', unit: 'mult', label: 'Survey follow-through kept per month the launch slips past 16 Jan', basis: 'Interest cools between answering and being able to buy; not measured. Opening earlier than 16 Jan lifts it at the same rate', values: [0.80, 0.90, 0.97] },
  { id: 'firstWeekSpeed', tag: 'ASSUMPTION', unit: 'share', label: '"First week" buyers who really pay in days 0-6', basis: 'The answer names the week (DATA); how many slip later is a guess. Drives how early the money lands', values: [0.70, 0.85, 0.93] },

  // People who were never surveyed: see a post -> visit -> buy.
  { id: 'cvrWarm', tag: 'ASSUMPTION', unit: 'share', label: 'Warm visitor -> paid (core, guest-band fans)', basis: 'Near warm music-event web conversion 2.5-5% (BENCHMARK)', values: [0.03, 0.06, 0.10] },
  { id: 'cvrAdj', tag: 'ASSUMPTION', unit: 'share', label: 'Adjacent visitor -> paid', basis: 'Near cold music-event conversion 0.8-1.5% (BENCHMARK)', values: [0.008, 0.02, 0.04] },
  { id: 'cvrCasual', tag: 'ASSUMPTION', unit: 'share', label: 'Casual visitor -> paid', basis: 'Below the cold benchmark', values: [0.002, 0.005, 0.012] },
  { id: 'coldDeferShare', tag: 'ASSUMPTION', unit: 'share', label: 'New visitors who decide to buy but pay later', basis: 'Guess: they pay in the back half of the sales window that is left. Drives how early the money lands', values: [0.60, 0.45, 0.30] },
  { id: 'ctrCore', tag: 'ASSUMPTION', unit: 'share', label: 'Core fan who sees a post -> visits the site', basis: 'Our KDMR_KS2 link: 168 visits -> 72 answers (DATA) shows a warm crowd clicks; click share itself unmeasured', values: [0.25, 0.35, 0.45] },
  { id: 'ctrAdj', tag: 'ASSUMPTION', unit: 'share', label: 'Adjacent member who sees a post -> visits', basis: 'Unmeasured', values: [0.05, 0.08, 0.12] },
  { id: 'ctrJcult', tag: 'ASSUMPTION', unit: 'share', label: 'J-culture person who sees a post -> visits', basis: 'Unmeasured', values: [0.04, 0.06, 0.10] },
  { id: 'ctrBands', tag: 'ASSUMPTION', unit: 'share', label: 'Guest-band follower who sees a post -> visits', basis: 'Unmeasured', values: [0.06, 0.10, 0.15] },
  { id: 'ctrCasual', tag: 'ASSUMPTION', unit: 'share', label: 'Casual student who sees a reel -> visits', basis: 'Unmeasured', values: [0.02, 0.04, 0.07] },

  // Friends. One rule: a linked partner may join; referrals only reach non-partners.
  { id: 'kReferral', tag: 'ASSUMPTION', unit: 'share', label: 'New buying groups per buying group, via a fan\'s own link', basis: '43 referral credits so far, 26 from a different network and not flagged (DATA); the buy rate behind it is a guess', values: [0.03, 0.07, 0.15] },
  { id: 'shareRate', tag: 'ASSUMPTION', unit: 'share', label: 'Buyers who share their link', basis: 'Unmeasured until tickets sell', values: [0.25, 0.35, 0.45] },
  { id: 'partyTarget', tag: 'ASSUMPTION', unit: 'mult', label: 'Tickets per buying group (target)', basis: 'Wave 2 average group about 2 (DATA), cut for people who both answered and for friends who drop out. One friend each, so the reachable top is about 1.3: the panel shows what was achieved', values: [1.15, 1.32, 1.55] },
  { id: 'pairLinkShare', tag: 'DATA', unit: 'share', label: 'People who plan to come with someone', basis: 'Wave 2 clean Hanoi: 62.2% did not pick "solo"', values: [0.622, 0.622, 0.622] },
  { id: 'dualRespondentShare', tag: 'ASSUMPTION', unit: 'share', label: 'Survey answers whose friend also answered', basis: 'Pairs both counted once, so friends are not double-counted', values: [0.45, 0.35, 0.25] },
  { id: 'socialPullK', tag: 'ASSUMPTION', unit: 'k', label: 'Extra price a friend will stretch to (k VND)', basis: 'Guess: being asked along by a friend makes a slightly higher price acceptable', values: [20, 40, 60] },

  // Reach and fade.
  { id: 'halfLifeSocial', tag: 'DATA', unit: 'days', label: 'Post response half-life (Facebook groups, page, Discord)', basis: 'Wave 2 210 -> 28 (0.36 d); Wave 1 44 -> 8 (0.41 d), 110 -> 44 (0.76 d)', values: [0.30, 0.45, 0.75] },
  { id: 'halfLifeTiktok', tag: 'ASSUMPTION', unit: 'days', label: 'Post response half-life (TikTok, Reels)', basis: 'Feeds keep showing a video longer; unmeasured for us', values: [1.0, 1.5, 2.5] },
  { id: 'repeatFatigue', tag: 'ASSUMPTION', unit: 'mult', label: 'Reach kept on a repeat post in the same channel, right after the last one', basis: 'Same members see it again; guess. The loss fades as the channel rests (see recovery days)', values: [0.60, 0.70, 0.82], opus: [0.55, 0.65, 0.78], gemini: [0.65, 0.75, 0.86] },
  { id: 'fatigueRecoveryDays', tag: 'ASSUMPTION', unit: 'days', label: 'Days for a channel to recover from an earlier post', basis: 'Wave 2 push, 11 days after Wave 1, drew 246 answers vs 177 (DATA): no drop seen, but it carried a coupon, so the speed stays a guess', values: [45, 21, 10] },
  { id: 'personalFatigue', tag: 'ASSUMPTION', unit: 'mult', label: 'Click chance kept each time the same person sees another post', basis: 'Guess: warm fans stop clicking repeat posts. Unlike channel reach, this does not come back with time', values: [0.5, 0.6, 0.7] },
  { id: 'partnerActivation', tag: 'ASSUMPTION', unit: 'mult', label: 'Partner pages (YRSKVN etc.) actually posting', basis: 'Paused on purpose since 9 Dec; advisors disagree', values: [0.3, 0.65, 1.0], opus: [0.15, 0.3, 0.6], gemini: [0.6, 1.0, 1.3] },
  { id: 'tetReach', tag: 'ASSUMPTION', unit: 'mult', label: 'Reach during Tết (30 Jan - 14 Feb)', basis: 'Students home, feeds busy; advisors disagree', values: [0.4, 0.4, 0.4], opus: [0.15, 0.15, 0.2], gemini: [0.55, 0.65, 0.75] },
  { id: 'tetWallet', tag: 'ASSUMPTION', unit: 'mult', label: 'Lucky-money budget lift, first 6 days of Tết', basis: 'Gemini preset only', values: [1.1, 1.12, 1.15], opus: [1.0, 1.0, 1.0], gemini: [1.2, 1.25, 1.3] },
  { id: 'examDampener', tag: 'ASSUMPTION', unit: 'mult', label: 'Student reach during January exams', basis: 'Exam season in selling.md calendar', values: [0.6, 0.7, 0.85] },

  // Show day.
  { id: 'noShowHanoi', tag: 'BENCHMARK', unit: 'share', label: 'Paid no-show, Hanoi', basis: 'Paid low/mid-price concerts 3-10% (venuera.com, jubiliq.com)', values: [0.08, 0.05, 0.03] },
  { id: 'noShowTravel', tag: 'ASSUMPTION', unit: 'share', label: 'Paid no-show, travelling in', basis: 'Higher than Hanoi; guess', values: [0.20, 0.12, 0.08] },
  { id: 'noShowU18', tag: 'ASSUMPTION', unit: 'share', label: 'Paid no-show, under 18', basis: 'Curfew and parents; guess', values: [0.18, 0.10, 0.06] },
  { id: 'noShowVip', tag: 'ASSUMPTION', unit: 'share', label: 'Paid no-show, VIP', basis: 'Paid more, comes more', values: [0.04, 0.02, 0.01] },
  { id: 'rainChance', tag: 'ASSUMPTION', unit: 'share', label: 'Chance of a heavy-rain evening', basis: 'April showers; guess', values: [0.15, 0.15, 0.15] },
  { id: 'rainAddPp', tag: 'ASSUMPTION', unit: 'pp', label: 'Extra no-show if it pours (points)', basis: 'Motorbike city; guess', values: [8, 4, 2] },
  { id: 'thanhMinhAddPp', tag: 'ASSUMPTION', unit: 'pp', label: 'Extra no-show on the Thanh Minh weekend (points)', basis: 'Family grave visits around 4-5 Apr; guess', values: [5, 3, 1] },

  // Merch.
  { id: 'attachRate', tag: 'ASSUMPTION', unit: 'share', label: 'Ticket holders who buy any merch', basis: 'Small venues 10-20% (BENCHMARK chartlex.com, atvenu.com); fan tribute with QR pay assumed higher', values: [0.20, 0.35, 0.50] },
  { id: 'itemsPerBuyer', tag: 'ASSUMPTION', unit: 'mult', label: 'Items per merch buyer', basis: 'Wave 2 wish lists (DATA) shrunk 3-5x', values: [1.25, 1.70, 2.05] },
  { id: 'vipPackOverlap', tag: 'ASSUMPTION', unit: 'mult', label: 'VIP holder still buys an item already in the pack', basis: 'Guess: the pack has the keychain and an art print', values: [0.3, 0.3, 0.3] },
  { id: 'preorderShareBig', tag: 'ASSUMPTION', unit: 'share', label: 'Pre-order instead of booth (tee, tote)', basis: 'Sizes and price push early ordering; guess', values: [0.45, 0.55, 0.65] },
  { id: 'preorderOnlyKeep', tag: 'ASSUMPTION', unit: 'share', label: 'Booth-type buyer who still orders a pre-order-only item', basis: 'Guess: half of the people who would have bought at the table order ahead instead', values: [0.3, 0.5, 0.7] },
  { id: 'preorderShareSmall', tag: 'ASSUMPTION', unit: 'share', label: 'Pre-order instead of booth (small items)', basis: 'Impulse items sell at the booth; guess', values: [0.2, 0.3, 0.4] },

  // Price and fit.
  { id: 'below150Share', tag: 'ASSUMPTION', unit: 'share', label: 'Of the "150k" answers, share whose real limit is under 150k', basis: '150k was the lowest button, so it means "150k or less". Wave 1: 46.6% of under-200k answers chose 100-150k (DATA)', values: [0.45, 0.30, 0.18] },
  { id: 'wtpSoftK', tag: 'ASSUMPTION', unit: 'k', label: 'How soft the price limit is (k VND)', basis: 'A person 15k under their limit still sometimes buys', values: [12, 15, 18] },
  { id: 'wtpDeflator', tag: 'ASSUMPTION', unit: 'mult', label: 'Real wallet vs stated limit', basis: 'Stated limits run above real spend (hypothetical bias)', values: [0.85, 0.95, 1.0] },
  { id: 'dateMissFactor', tag: 'ASSUMPTION', unit: 'mult', label: 'Buy chance if the show date was not one they picked', basis: 'Some rearrange plans', values: [0.15, 0.25, 0.35] },
  { id: 'slotMissFactor', tag: 'ASSUMPTION', unit: 'mult', label: 'Buy chance if the show time is the other one they picked', basis: 'Guess: afternoon vs evening answer (DATA) mismatched', values: [0.75, 0.85, 0.92] },
  { id: 'seatedAtStanding', tag: 'ASSUMPTION', unit: 'mult', label: 'Wants a seat, standing venue, chairs gone', basis: 'About 40 edge chairs at Hub (verbal, unconfirmed)', values: [0.5, 0.6, 0.75] },
  { id: 'standingAtSeated', tag: 'ASSUMPTION', unit: 'mult', label: 'Wants a live-house, venue is seated', basis: 'Guess: most standing fans still come to a seated hall', values: [0.85, 0.92, 0.97] },
  { id: 'vipTake', tag: 'ASSUMPTION', unit: 'share', label: 'Buyer with a 400k+ gift budget picks VIP', basis: 'Wave 2 gift-budget answers (DATA) shrunk', values: [0.25, 0.40, 0.55] },
  { id: 'vipUpgrade', tag: 'ASSUMPTION', unit: 'share', label: 'Earlier buyer with a 400k+ budget upgrades at VIP launch', basis: 'Guess: "+200k on any ticket" plan in selling.md', values: [0.15, 0.25, 0.35] },
  { id: 'doorWalkup', tag: 'ASSUMPTION', unit: 'share', label: 'Site visitor without a ticket who walks up at the door', basis: 'Guess: only Standard is sold at the door', values: [0.01, 0.02, 0.04] },
  { id: 'w1Overlap', tag: 'ASSUMPTION', unit: 'share', label: 'Wave 1 answers who also answered Wave 2', basis: 'Same communities; not linkable, so guessed. Wave 1-only fans also x 0.85 for being in Hanoi (guess)', values: [0.5, 0.4, 0.3] },

  // Run-to-run uncertainty (how far each world drifts from the knob value).
  { id: 'macroSigmaReach', tag: 'ASSUMPTION', unit: 'mult', label: 'Run-to-run spread: reach', basis: 'Log-sd of the per-world draw', values: [0.3, 0.3, 0.3] },
  { id: 'macroSigmaCvr', tag: 'ASSUMPTION', unit: 'mult', label: 'Run-to-run spread: conversion', basis: 'Log-sd of the per-world draw', values: [0.3, 0.3, 0.3] },
  { id: 'macroSigmaIntent', tag: 'ASSUMPTION', unit: 'mult', label: 'Run-to-run spread: survey follow-through', basis: 'Log-sd of the per-world draw', values: [0.15, 0.15, 0.15] },
  { id: 'macroSigmaK', tag: 'ASSUMPTION', unit: 'mult', label: 'Run-to-run spread: referrals', basis: 'Log-sd of the per-world draw', values: [0.4, 0.4, 0.4] },
];

/**
 * Numbers the engine uses that are not sliders. Listed so nothing is hidden;
 * each one is a guess unless tagged otherwise.
 */
export const FIXED_ASSUMPTIONS: readonly { id: string; tag: SourceTag; label: string; value: string; basis: string }[] = [
  { id: 'channelReach', tag: 'ASSUMPTION', label: 'Share of a channel\'s followers who see one post', value: 'FB groups 22%, page 10%, TikTok 12%, Discord 30%, partner pages 15%, guest bands 20%, flyers 8%, survey list 65%', basis: 'Unmeasured. A tracked link on every post turns these into data' },
  { id: 'subscribe', tag: 'ASSUMPTION', label: 'Who follows which channel', value: 'One table of 5 crowds x 7 channels (priors.ts SUBSCRIBE)', basis: 'Unmeasured' },
  { id: 'timingCloser', tag: 'ASSUMPTION', label: 'When "closer to the date" buyers pay', value: '60% in the last 2 weeks, 40% in the 3 weeks before that', basis: 'The answer gives the direction (DATA); the split is a guess' },
  { id: 'timingDepends', tag: 'ASSUMPTION', label: 'When "depends" buyers pay', value: '25% in the first 2 weeks, 25% mid-campaign, 50% in the last 3 weeks', basis: 'Guess: the answer says nothing about when' },
  { id: 'travelShare', tag: 'DATA', label: 'People coming from outside Hanoi', value: '6.7% of never-surveyed people', basis: 'Wave 2: 14 answers said they would travel in, 6.3 to 7.0% of the Hanoi-bound answers depending on the cut' },
  { id: 'travelFriction', tag: 'ASSUMPTION', label: 'Buy chance lost to distance', value: '0 to 8% by home area and venue (priors.ts TRAVEL)', basis: 'Guess; Wave 2 area answers (DATA) say who lives where' },
  { id: 'ageWallet', tag: 'ASSUMPTION', label: 'Price limit by age', value: 'under 18 x0.90, 18-25 x1.00, 26-30 x1.15, 31+ x1.10', basis: 'Guess: neither survey asked age and price together' },
  { id: 'ageEager', tag: 'DATA', label: 'New-visitor buy chance by age', value: 'under 18 x0.68, 18-25 x1.09, 26-30 x0.67', basis: 'Wave 1 "will register: yes" share by age band' },
  { id: 'visitShare', tag: 'ASSUMPTION', label: 'Visitor who does not buy but passes the link on', value: '5%, to 2 people', basis: 'Guess: unmeasured until share links are tracked on the ticket page' },
  { id: 'pairWindow', tag: 'ASSUMPTION', label: 'Friend-join lift around Valentine and White Day', value: 'x1.3 for 5 days', basis: 'Guess: couples are likelier to book together around the two dates' },
  { id: 'vipAllocation', tag: 'ASSUMPTION', label: 'VIP add-on during Early Bird', value: 'Keeps the EB slot', basis: 'A buyer upgrading to a VIP bundle keeps their original allocation. A later upgrade adds only the VIP minus Standard price step.' },
  { id: 'referralSameCrowd', tag: 'ASSUMPTION', label: 'Referral lands in the sharer\'s own crowd', value: '70%', basis: 'Guess: friends mostly share a fandom' },
  { id: 'vipCeiling', tag: 'ASSUMPTION', label: 'VIP price limit from the gift-budget answer', value: '400-600k -> 500k, 800k-1M -> 900k, 1.2-1.5M -> 1.35M, "depends" -> 420k', basis: 'Midpoint of the chosen band (DATA); "depends" is a guess' },
  { id: 'guessCorrelation', tag: 'ASSUMPTION', label: 'How much the guesses lean the same way ("all guesses varied")', value: '0.3', basis: 'If the community is smaller than we think, reach, conversion and referrals tend to fall together. Without it the cautious line would be too rosy' },
];

export const KNOB_BY_ID: ReadonlyMap<KnobId, KnobDef> = new Map(KNOBS.map((k) => [k.id, k]));

const SCEN_INDEX: Record<Scenario, 0 | 1 | 2> = { worst: 0, likely: 1, hyper: 2 };

export function knobValue(def: KnobDef, scenario: Scenario, preset: PriorPreset): number {
  const i = SCEN_INDEX[scenario];
  if (preset === 'opus_conservative' && def.opus) return def.opus[i];
  if (preset === 'gemini_active' && def.gemini) return def.gemini[i];
  if (preset === 'blended' && def.opus && def.gemini) return (def.opus[i] + def.gemini[i]) / 2;
  return def.values[i];
}

export function resolveParams(
  scenario: Scenario,
  preset: PriorPreset,
  overrides: Partial<Record<KnobId, number>> = {},
): Params {
  const out = {} as Params;
  for (const def of KNOBS) {
    const o = overrides[def.id];
    out[def.id] = typeof o === 'number' && Number.isFinite(o) ? o : knobValue(def, scenario, preset);
  }
  return out;
}

/** Wave 1 aggregates (DATA, n = 177). Percent of respondents. */
export const WAVE1 = {
  n: 177,
  age: { '<18': 15.8, '18-25': 75.7, '26-30': 7.3, '31+': 1.2 },
  /** "Will you register?" yes / hesitating / no. */
  register: { yes: 57.6, hesitating: 41.2, no: 1.1 },
  /** Eager ("yes") share within each age band, from the age x register table. */
  eagerByAge: { '<18': 11 / 28, '18-25': 84 / 134, '26-30': 5 / 13, '31+': 1 },
  /** Never been to a live music show (all three "not yet" answers). */
  firstTimerPct: 59.9,
  eagerFirstTimer: 59 / 106,
  eagerExperienced: 43 / 71,
  /** Minimum comfortable spend band. */
  priceBand: { '100-150': 30.5, '150-200': 35.0, '200-250': 15.8, '250-300': 8.5, '300+': 10.2 },
  byDay: [110, 44, 8, 6],
} as const;

/** Wave 2 clean-Hanoi fallback mix (DATA, 11 Dec 17:56, n = 201) for when no live rows load. */
export const WAVE2_FALLBACK = {
  priceCeiling: { '150k': 51, '200k': 60, '250k': 45, '350k': 24, '450k_plus': 21 },
  intent: { first_week: 80, closer_to_date: 28, depends: 84, just_looking: 9 },
  decay: { first24h: 210, next21_5h: 28 },
} as const;

/** Ticket ceilings implied by each price button, in thousands of VND. */
export const WTP_BUCKETS: Record<string, { lo: number; hi: number }> = {
  // Lowest button: "150k or less". Split by below150Share into (90, 150) and [150, 200).
  '150k': { lo: 90, hi: 200 },
  '200k': { lo: 200, hi: 250 },
  '250k': { lo: 250, hi: 350 },
  '350k': { lo: 350, hi: 450 },
  '450k_plus': { lo: 450, hi: 700 },
};

/** Ceiling for a VIP pack, from the gift-bundle budget answer (k VND). 0 = would not buy VIP. */
export const VIP_CEILING_K: Record<string, number> = {
  standard_only: 0,
  '400k_600k': 500,
  '800k_1000k': 900,
  '1200k_1500k': 1350,
  depends: 420,
};

export const POOL_DEFAULTS: Record<Scenario, number> = { worst: 12000, likely: 25000, hyper: 46000 };

/** Channel base reach per post (share of that channel's audience who sees it). All ASSUMPTION. */
export const CHANNEL_REACH = [0.22, 0.10, 0.12, 0.30, 0.15, 0.20, 0.08, 0.65] as const;

/** Chance a member of each segment follows each channel. All ASSUMPTION. */
export const SUBSCRIBE: readonly (readonly number[])[] = [
  // fb, page, tiktok, discord, partners, bands, offline, survey_list
  [0.5, 0.7, 0.4, 0.35, 0.6, 0.1, 0.2, 0],
  [0.9, 0.15, 0.35, 0.15, 0.1, 0.15, 0.1, 0],
  [0.3, 0.1, 0.5, 0.15, 0.3, 0.05, 0.5, 0],
  [0.3, 0.15, 0.3, 0.5, 0.1, 0.8, 0.1, 0],
  [0.05, 0.05, 0.7, 0.05, 0.05, 0.05, 0.25, 0],
];

/** Travel friction: buy-chance factor by home area for each venue. ASSUMPTION. */
export const TRAVEL: Record<'tay_ho' | 'central', readonly number[]> = {
  // tay_ho, central, cau_giay, other, out_of_town
  tay_ho: [1.0, 0.97, 0.96, 0.92, 0.95],
  central: [0.97, 1.0, 0.96, 0.97, 0.97],
};

function beats(): DraftConfig['beats'] {
  const src = 'docs/selling.md calendar';
  return [
    { id: 'launch', label: { en: 'Early Bird opens', vi: 'Mở bán Early Bird' }, date: 'launch+0', channels: [0, 1, 2, 3, 4, 7], mult: 1.0, enabled: true, effect: 'launch', source: 'REQ-018' },
    { id: 'color_fiesta', label: { en: 'Color Fiesta #18 flyers', vi: 'Phát tờ rơi Color Fiesta #18' }, date: '2027-01-10', channels: [6, 2], mult: 2.5, enabled: true, source: src },
    { id: 'guest_band_1', label: { en: 'Guest band 1 reveal', vi: 'Công bố band khách 1' }, date: '2027-01-20', channels: [5, 1, 0], mult: 1.0, enabled: true, source: src },
    { id: 'tet_vip', label: { en: 'Tết: VIP opens', vi: 'Tết: mở bán VIP' }, date: '2027-02-08', channels: [1, 0, 7], mult: 1.0, enabled: true, effect: 'vip_open', source: src },
    { id: 'valentine_pair', label: { en: 'Valentine pair offer', vi: 'Ưu đãi cặp Valentine' }, date: '2027-02-14', channels: [1, 2], mult: 1.0, enabled: true, effect: 'pair_promo', source: src },
    { id: 'students_return', label: { en: 'Students back: second push', vi: 'Sinh viên trở lại: đẩy lần 2' }, date: '2027-02-22', channels: [0, 2, 6], mult: 1.0, enabled: true, source: src },
    { id: 'womens_day', label: { en: '8/3 post', vi: 'Bài 8/3' }, date: '2027-03-08', channels: [1, 2], mult: 0.8, enabled: true, source: src },
    { id: 'white_day_band_2', label: { en: 'White Day pair + guest band 2', vi: 'White Day + band khách 2' }, date: '2027-03-14', channels: [5, 1, 2], mult: 1.0, enabled: true, effect: 'pair_promo', source: src },
    { id: 'song_reveals', label: { en: 'Setlist teasers', vi: 'Hé lộ setlist' }, date: '2027-03-21', channels: [0, 1, 3, 2], mult: 0.9, enabled: true, source: 'ASSUMPTION' },
    { id: 'late_price', label: { en: 'Standard ends: last call', vi: 'Hết giá Standard' }, date: '2027-03-28', channels: [1, 0, 7], mult: 1.0, enabled: true, effect: 'late_step', source: src },
    { id: 'final_week', label: { en: 'Final week push', vi: 'Tuần cuối' }, date: 'show-7', channels: [0, 1, 2, 3], mult: 1.1, enabled: true, source: 'ASSUMPTION' },
    { id: 'partner_push', label: { en: 'Partner pages post (YRSKVN etc.)', vi: 'Fanpage đối tác đăng bài' }, date: 'launch+0', channels: [4], mult: 1.5, enabled: false, source: 'lever' },
    { id: 'tiktok_push', label: { en: 'Extra TikTok reels', vi: 'Thêm reels TikTok' }, date: '2027-02-25', channels: [2], mult: 1.8, enabled: false, source: 'lever' },
  ];
}

/**
 * The starting setup. Prices are the proposal already written in the public
 * docs/selling.md (Early Bird 150k, Standard 200k, door 250k, VIP 400k), shown
 * with a PROPOSAL badge. Team drafts replace them from the private config row.
 * Budgets start empty, so break-even stays blank until someone enters one.
 */
export function defaultDraftConfig(): DraftConfig {
  return {
    version: 2,
    venue: 'hub',
    showDate: '2027-04-11',
    slot: 'evening',
    launchDate: REF_LAUNCH,
    vipOpenDate: '2027-02-08',
    lateStepDate: '2027-03-28',
    couponDays: COUPON_DAYS,
    couponCapK: COUPON_CAP_K,
    prices: { ebK: 150, standardK: 200, lateK: 250, doorK: 250, vipK: 400, pairDiscountPct: 0 },
    priceSource: 'proposal',
    ebCap: 100,
    ebDays: null,
    vipCap: 40,
    venues: {
      hub: {
        label: 'Hub Cổng Nối',
        area: 'tay_ho',
        kind: 'standing',
        capacity: 300,
        capacityTag: 'ASSUMPTION',
        capacityNote: 'Verbal "maybe 300" in Discord, 7 Dec; not confirmed in writing (venues.md lists 200+ seated / up to ~400 standing)',
        comps: 30,
        chairs: 40,
        fixedBudgetVnd: null,
      },
      dai_nam: {
        label: 'Rạp Đại Nam',
        area: 'central',
        kind: 'seated',
        capacity: 400,
        capacityTag: 'DATA',
        capacityNote: 'About 400 seats (venues.md)',
        comps: 30,
        chairs: 400,
        fixedBudgetVnd: null,
      },
    },
    merch: {
      charm: { mode: 'both', priceK: 30, costK: 10, boothStock: 60 },
      tshirt: { mode: 'preorder', priceK: 220, costK: 110, boothStock: 0 },
      wristband: { mode: 'booth', priceK: 40, costK: 15, boothStock: 60 },
      postcard: { mode: 'booth', priceK: 20, costK: 4, boothStock: 80 },
      tote: { mode: 'preorder', priceK: 90, costK: 32, boothStock: 0 },
    },
    merchLockDays: 10,
    vipPackCostK: 67,
    giftCardCostK: 0,
    beats: beats(),
    toggles: { janExams: true, tetDip: true, thanhMinhRisk: true, aprilExamRisk: false, rainShock: true },
    poolSize: null,
    knobOverrides: {},
    // Float and bills are the team's private numbers: they start empty here and live in the config row.
    cash: { floatVnd: null, bills: [], autoPrintBill: true },
  };
}

/** A blank bill. Half up front, the rest on show day, is the usual supplier pattern. */
export function newBill(id: string, label: string, amountVnd = 0): Bill {
  return {
    id,
    label,
    amountVnd,
    depositVnd: Math.round(amountVnd / 2),
    depositDue: 'launch+0',
    balanceDue: 'show+0',
    venue: 'any',
    enabled: true,
    source: '',
  };
}

function cleanBill(raw: unknown, k: number): Bill | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Bill>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);
  const amount = num(r.amountVnd);
  const str = (x: unknown, fallback: string) => (typeof x === 'string' && x.length > 0 && x.length <= 80 ? x : fallback);
  return {
    id: str(r.id, `bill_${k}`),
    ...(r.refund === true ? { refund: true } : {}),
    label: str(r.label, `Bill ${k + 1}`),
    amountVnd: amount,
    depositVnd: Math.min(amount, num(r.depositVnd)),
    depositDue: str(r.depositDue, 'launch+0'),
    balanceDue: str(r.balanceDue, 'show+0'),
    venue: r.venue === 'hub' || r.venue === 'dai_nam' ? r.venue : 'any',
    enabled: r.enabled !== false,
    source: typeof r.source === 'string' ? r.source.slice(0, 160) : '',
  };
}

/**
 * Reads a saved or imported draft of any version into today's shape. Unknown
 * fields fall back to the defaults; a version 1 launch post pinned to the old
 * launch day becomes "launch day", so it follows the launch date from now on.
 */
export function mergeDraft(raw: unknown): DraftConfig {
  const base = defaultDraftConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Partial<DraftConfig> & { version?: number };
  const beats =
    Array.isArray(r.beats) && r.beats.length > 0
      ? r.beats.map((b) => (b.id === 'launch' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && (r.version ?? 1) < 2 ? { ...b, date: 'launch+0' } : b))
      : base.beats;
  const cashRaw = (r.cash ?? {}) as Partial<DraftConfig['cash']>;
  const bills = Array.isArray(cashRaw.bills) ? cashRaw.bills.map(cleanBill).filter((b): b is Bill => b !== null).slice(0, 40) : [];
  return {
    ...base,
    ...r,
    version: 2,
    prices: { ...base.prices, ...(r.prices ?? {}) },
    ebDays: typeof r.ebDays === 'number' && r.ebDays > 0 ? Math.round(r.ebDays) : null,
    venues: {
      hub: { ...base.venues.hub, ...(r.venues?.hub ?? {}) },
      dai_nam: { ...base.venues.dai_nam, ...(r.venues?.dai_nam ?? {}) },
    },
    merch: {
      charm: { ...base.merch.charm, ...(r.merch?.charm ?? {}) },
      tshirt: { ...base.merch.tshirt, ...(r.merch?.tshirt ?? {}) },
      wristband: { ...base.merch.wristband, ...(r.merch?.wristband ?? {}) },
      postcard: { ...base.merch.postcard, ...(r.merch?.postcard ?? {}) },
      tote: { ...base.merch.tote, ...(r.merch?.tote ?? {}) },
    },
    toggles: { ...base.toggles, ...(r.toggles ?? {}) },
    beats,
    knobOverrides: r.knobOverrides && typeof r.knobOverrides === 'object' ? r.knobOverrides : {},
    cash: {
      floatVnd: typeof cashRaw.floatVnd === 'number' && Number.isFinite(cashRaw.floatVnd) ? Math.max(0, Math.round(cashRaw.floatVnd)) : null,
      bills,
      autoPrintBill: cashRaw.autoPrintBill !== false,
    },
  };
}

/** Where each merch number comes from (shown as badges). */
export const MERCH_SOURCE: Record<string, { cost: string; price: string }> = {
  charm: { cost: 'BENCHMARK: printers 9-10k at ~100 (selling.md)', price: 'BENCHMARK: anime shops 28-30k (selling.md)' },
  tshirt: { cost: 'BENCHMARK: about 110k at 50 plus screen fees (selling.md)', price: 'PLACEHOLDER: 2x cost' },
  wristband: { cost: 'ASSUMPTION: not in selling.md', price: 'PLACEHOLDER' },
  postcard: { cost: 'BENCHMARK: 2-5k (selling.md)', price: 'PLACEHOLDER' },
  tote: { cost: 'BENCHMARK: 32k, minimum 50 (selling.md)', price: 'PLACEHOLDER' },
};
