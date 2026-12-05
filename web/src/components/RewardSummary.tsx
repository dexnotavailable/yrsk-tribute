/*
  The visitor's ticket discount and invite link, printed as a paper ticket.
  - variant "page": the survey finish screen; the ticket, the actions under it, then how to raise it.
  - variant "home": the homepage of someone who already did the survey; compact (360 px), centred.

  The ticket: bone paper, ink type, on the dark matte page. The main part carries the label, the
  percentage as the hero, and the invite link printed along the bottom like a serial line. A dotted
  cut line with a half-circle notch at each end separates the stub. The stub carries the friend
  count and one punch slot per friend who can still raise the discount; finished friends are holes.

  Moments (seconds after `revealDelay`; reduced motion gets the finished ticket in one fade):
  - First sight (finish screen): the ticket feeds down out of a slot at its top edge (0 to ~0.9),
    the percentage counts up from 0 (0.5 to 1.4) and lands with a small pop, any friend holes are
    punched one by one, then one sheen passes across the paper.
  - Raised since this visitor last saw it (remembered per user in localStorage): each new hole is
    punched with a thunk and its paper dot falls away (from 0.3, 0.32 apart), the number counts up
    from the old value, the sheen passes again.
  - At the cap: every slot punched and a "max" stamp lands on the stub.
  - Otherwise the ticket is simply there.
*/
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, m, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import type { SurveyReward } from '../api';
import { useT } from '../i18n';
import { dur, ease, spring, stagger } from '../motion/springs';
import { useSession } from '../state/session';
import {
  buildReferralUrl,
  canNativeShare,
  copyTextToClipboard,
  formatReferralDisplay,
  normalizeReferralCode,
} from '../teaser/referral';
import { Icon } from './icons';
import './RewardSummary.css';

export type RewardSummaryProps = {
  reward: SurveyReward;
  /** "page": finish screen. "home": homepage, compact and centred. */
  variant?: 'page' | 'home';
  /** Seconds before the ticket's own moment starts (its arrival, or the punch of a raise). */
  revealDelay?: number;
  className?: string;
};

/** Seconds, measured from `revealDelay`. */
export const REWARD_BEAT = {
  /** Default `revealDelay`. */
  reveal: 0.35,
  /** The ticket feeds out of its slot. */
  feed: 0,
  /** The percentage starts counting (first sight). */
  count: 0.5,
  /** How long the first count takes. */
  countFor: 0.9,
  /** The buttons and the lines under the ticket arrive, one stagger apart. */
  rest: 0.75,
  /** A raise: the first new hole is punched. */
  punch: 0.3,
  /** Between two punches. */
  punchGap: 0.32,
} as const;

const COPY_HOLD_MS = 2200;
/** Seconds the incoming copy label overlaps the outgoing one. */
const COPY_OVERLAP = 0.06;
const SEEN_KEY = 'yrsk.reward.seen.v1';
/** The paper moves out of the slot with a breath of give at the end, like a ticket let go. */
const FEED = { type: 'spring', visualDuration: 0.9, bounce: 0.1 } as const;
/** A punch: the hole opens past its size and settles. */
const PUNCH = { type: 'spring', visualDuration: 0.42, bounce: 0.5 } as const;

// Values whose count-up has started in this page load. A block mounted again a moment later
// (its host swapped it) starts from here rather than counting from 0 a second time.
const startedThisLoad = new Map<string, number>();

function readSeen(userId: string | null): number | null {
  if (!userId || typeof window === 'undefined') return null;
  const started = startedThisLoad.get(userId);
  if (started !== undefined) return started;
  try {
    const all = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '{}') as Record<string, number>;
    const v = all[userId];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

function writeSeen(userId: string | null, pct: number): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const all = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '{}') as Record<string, number>;
    all[userId] = pct;
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    // storage blocked (private mode in some in-app browsers): no count-up next time, nothing else changes
  }
}

/** True when the finish screen will play the full first-sight moment for this visitor. */
export function rewardIntroPending(userId: string | null, pct: number): boolean {
  return (readSeen(userId) ?? 0) === 0 && pct > 0;
}

/** The discount each friend slot reaches: slot 1 is base + one step, capped at the maximum. */
function slotTiers(reward: SurveyReward): number[] {
  const tiers: number[] = [];
  for (let i = 1; i <= reward.maxReferrals; i++) {
    tiers.push(Math.min(reward.maxPct, reward.basePct + i * reward.bonusPerReferralPct));
  }
  return tiers;
}

export function RewardSummary({ reward, variant = 'page', revealDelay = REWARD_BEAT.reveal, className }: RewardSummaryProps) {
  const t = useT();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const userId = session.user?.id ?? null;
  const pct = reward.discountPct;
  const home = variant === 'home';
  const tiers = slotTiers(reward);
  const friends = Math.max(0, Math.min(reward.referralCount, reward.maxReferrals));
  const maxed = pct >= reward.maxPct || reward.referralCount >= reward.maxReferrals;

  // What this visitor saw last time, read once before anything is written back.
  const [from] = useState<number>(() => {
    const seen = readSeen(userId);
    if (seen !== null) return Math.min(seen, pct);
    return home ? pct : 0;
  });
  // First sight of the discount: the full arrival. A raise since last time: punch and count only.
  const intro = from === 0 && pct > 0;
  const bump = from > 0 && from < pct;
  const still = reduced || (!intro && !bump);

  // Holes already punched when this visitor last looked.
  const [punched, setPunchedState] = useState<number>(() => {
    if (still) return friends;
    if (intro) return 0;
    return Math.min(friends, tiers.filter((tier) => tier <= from).length);
  });
  const punchedRef = useRef(punched);
  const setPunched = (n: number) => {
    punchedRef.current = n;
    setPunchedState(n);
  };
  // Holes punched while this block was on screen play their punch; the others are simply there.
  const [liveFrom, setLiveFrom] = useState<number | null>(null);
  const [stamped, setStamped] = useState<boolean>(() => maxed && (still || punched >= friends));
  const [stampLive, setStampLive] = useState(false);
  const [sheen, setSheen] = useState(0);
  const [feeding, setFeeding] = useState(intro && !reduced);

  const count = useMotionValue(still ? pct : from);
  const shown = useTransform(count, (v) => Math.round(v));
  const pctRef = useRef<HTMLParagraphElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  // Set once the first moment has finished (not when it starts, so a re-run effect replays it whole).
  const introDoneRef = useRef(false);

  useEffect(() => {
    const first = !introDoneRef.current;
    const animating = intro || bump || !first;
    // "Seen" is only written once the visitor has actually watched the value land, so a block that
    // is replaced a moment after mounting does not use up the moment.
    if (reduced || !animating) {
      count.set(pct);
      setPunched(friends);
      setStamped(maxed);
      introDoneRef.current = true;
      writeSeen(userId, pct);
      return;
    }
    if (userId) startedThisLoad.set(userId, pct);

    const timers: number[] = [];
    const at = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, Math.max(0, s) * 1000));
    const fullArrival = first && intro;
    const start = first ? revealDelay : 0.15;
    const startPunched = punchedRef.current;
    const newPunches = Math.max(0, friends - startPunched);

    let countAt: number;
    let countFor: number;
    let punchAt: number;
    if (fullArrival) {
      countAt = start + REWARD_BEAT.count;
      countFor = REWARD_BEAT.countFor;
      punchAt = countAt + countFor + 0.2;
    } else {
      punchAt = start + REWARD_BEAT.punch;
      countAt = punchAt + (newPunches > 0 ? 0.18 : 0);
      countFor = 0.55 + 0.1 * Math.max(1, newPunches);
    }
    const countEnd = countAt + countFor;
    const punchEnd = newPunches > 0 ? punchAt + (newPunches - 1) * REWARD_BEAT.punchGap + 0.35 : 0;
    const landAt = Math.max(countEnd, punchEnd);

    const controls = animate(count, pct, {
      duration: countFor,
      delay: countAt,
      ease: ease.settle,
      onComplete: () => {
        if (pctRef.current) {
          animate(pctRef.current, { scale: [1, 1.07, 1] }, { duration: 0.5, times: [0, 0.32, 1], ease: ['easeOut', 'easeInOut'] });
        }
      },
    });

    for (let k = 0; k < newPunches; k++) {
      at(punchAt + k * REWARD_BEAT.punchGap, () => {
        setLiveFrom((old) => (old === null ? startPunched : Math.min(old, startPunched)));
        setPunched(startPunched + k + 1);
        // The thunk: the paper gives a little under the punch and comes back.
        if (paperRef.current) {
          animate(paperRef.current, { y: [0, 2.5, 0] }, { duration: 0.34, times: [0, 0.3, 1], ease: ['easeOut', 'easeInOut'] });
        }
      });
    }
    at(landAt + 0.05, () => setSheen((n) => n + 1));
    if (maxed) {
      at(landAt + 0.3, () => {
        setStampLive(true);
        setStamped(true);
        if (paperRef.current) {
          animate(paperRef.current, { y: [0, 2, 0] }, { duration: 0.3, delay: 0.12, times: [0, 0.3, 1] });
        }
      });
    }
    at(landAt + 0.1, () => {
      introDoneRef.current = true;
      writeSeen(userId, pct);
    });

    return () => {
      controls.stop();
      timers.forEach((id) => window.clearTimeout(id));
    };
    // Keyed by the values the moment shows; the setters and refs it uses are stable.
  }, [pct, friends, maxed, reduced, userId, count, intro, bump, revealDelay]);

  // Copy: the outline button fills with paper and its face swaps.
  const code = normalizeReferralCode(reward.referralCode);
  const [copied, setCopied] = useState(false);
  const [copyRun, setCopyRun] = useState(0);
  const copyTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );
  const copy = async () => {
    if (!code) return;
    await copyTextToClipboard(buildReferralUrl(code));
    setCopied(true);
    setCopyRun((n) => n + 1);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), COPY_HOLD_MS);
  };
  const share = async () => {
    if (!code || !canNativeShare()) return;
    try {
      await navigator.share({
        title: t('teaser.ref.share_title'),
        text: t('teaser.ref.share_text'),
        url: buildReferralUrl(code),
      });
    } catch {
      // cancelled
    }
  };

  // The printed link may break only before the code, never inside the host or the code.
  const serial = code ? formatReferralDisplay(code) : '';
  const serialCut = serial.lastIndexOf('/') + 1;
  const serialHead = serial.slice(0, serialCut);
  const serialCode = serial.slice(serialCut);

  const countLabel = t('teaser.ref.friends', { count: friends, max: reward.maxReferrals });
  const restAt = revealDelay + REWARD_BEAT.rest;

  // The parts under the ticket. Only the first sight plays their arrival.
  const part = (index: number) =>
    !intro
      ? { initial: false as const }
      : {
          initial: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: reduced ? dur.fade : dur.enter,
            ease: ease.settle,
            delay: reduced ? 0 : restAt + index * stagger.items,
          },
        };

  // Reduced motion: the finished ticket, one plain fade, only when there was something to show.
  const ticketMotion =
    reduced && (intro || bump)
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: dur.fade } }
      : intro
        ? {
            initial: { y: '-102%' },
            animate: { y: '0%' },
            transition: { ...FEED, delay: revealDelay + REWARD_BEAT.feed },
            onAnimationComplete: () => setFeeding(false),
          }
        : { initial: false as const };

  const copyButton = code ? (
    <button type="button" className="reward__copy u-pop" data-copied={copied || undefined} onClick={() => void copy()}>
      <m.span
        className="reward__copy-fill"
        aria-hidden="true"
        initial={false}
        animate={{ scaleX: copied ? 1 : 0, opacity: copied ? 1 : 0 }}
        transition={
          reduced
            ? { duration: 0 }
            : copied
              ? { scaleX: { duration: 0.34, ease: ease.settle }, opacity: { duration: 0.01 } }
              : { scaleX: { duration: 0.01, delay: dur.exit }, opacity: { duration: dur.exit } }
        }
      />
      {/* Both faces share one grid cell: the new label starts about 60 ms before the old one
          has gone, so the button never sits blank. */}
      <AnimatePresence initial={false}>
        <m.span
          key={copied ? 'copied' : 'copy'}
          className="reward__copy-face"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: reduced ? { duration: dur.fade } : { ...spring.snappy, delay: dur.press - COPY_OVERLAP },
          }}
          exit={{ opacity: 0, transition: { duration: dur.press } }}
        >
          <m.span
            className="reward__copy-icon"
            initial={copied && !reduced ? { scale: 0.4, rotate: -12 } : false}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', visualDuration: 0.4, bounce: 0.55, delay: 0.1 }}
          >
            <Icon name={copied ? 'check' : 'copy'} />
          </m.span>
          <span>{t(copied ? 'survey.done.ref.copied' : 'survey.done.ref.copy')}</span>
        </m.span>
      </AnimatePresence>
    </button>
  ) : null;

  const shareButton =
    code && canNativeShare() ? (
      <button
        type="button"
        className="reward__share u-pop"
        aria-label={t('teaser.ref.share')}
        title={t('teaser.ref.share')}
        onClick={() => void share()}
      >
        <Icon name="share" />
      </button>
    ) : null;

  const descLine = maxed
    ? t('survey.done.ref.maxed', { max: reward.maxPct, maxRef: reward.maxReferrals })
    : t('reward.desc', { step: reward.bonusPerReferralPct });

  return (
    <section
      className={['reward', `reward--${variant}`, className].filter(Boolean).join(' ')}
      aria-label={t('reward.label')}
      data-maxed={maxed || undefined}
    >
      {/* What a screen reader hears: the label and the final figure, once. */}
      <p className="sr-only">
        {t('reward.label')}: {pct}%. {countLabel}.
      </p>

      <div className="reward__slot" data-feeding={feeding || undefined}>
        <m.div className="reward__ticket" {...ticketMotion}>
          <div ref={paperRef} className="reward__paper">
            <div className="reward__main">
              <p className="reward__label" aria-hidden="true">
                {t('reward.label')}
              </p>
              <p ref={pctRef} className="reward__pct" aria-hidden="true">
                <m.span>{shown}</m.span>
                <span className="reward__pct-sign">%</span>
              </p>
              {code ? (
                <p className="reward__serial" title={buildReferralUrl(code)}>
                  <span className="reward__serial-text">
                    {serialHead}
                    <wbr />
                    {serialCode}
                  {copyRun > 0 && !reduced ? (
                    <m.span
                      key={copyRun}
                      className="reward__serial-mark"
                      aria-hidden="true"
                      initial={{ scaleX: 0, opacity: 1 }}
                      animate={{ scaleX: 1, opacity: [1, 1, 0] }}
                      transition={{
                        scaleX: { duration: 0.42, ease: ease.settle },
                        opacity: { duration: 1.6, times: [0, 0.6, 1] },
                      }}
                    />
                  ) : null}
                  </span>
                </p>
              ) : null}
            </div>

            <div className="reward__stub" aria-hidden="true">
              <span className="reward__notch reward__notch--top" />
              <span className="reward__notch reward__notch--bottom" />
              {/* Follows the punches, so the count ticks with each hole. */}
              <p className="reward__count">{t('teaser.ref.friends', { count: punched, max: reward.maxReferrals })}</p>
              {/* In the flow, so the ticket keeps one height before and after the stamp lands. */}
              {maxed ? (
                <m.span
                  className="reward__stamp"
                  initial={false}
                  animate={stamped ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 1.5 }}
                  transition={
                    stampLive
                      ? { opacity: { duration: 0.12 }, scale: { type: 'spring', visualDuration: 0.4, bounce: 0.35 } }
                      : { duration: 0 }
                  }
                >
                  {t('reward.stamp')}
                </m.span>
              ) : null}
              <ol className="reward__slots">
                {tiers.map((tier, i) => {
                  const done = i < punched;
                  const live = done && liveFrom !== null && i >= liveFrom;
                  return (
                    <li key={i} className="reward__slot-row" data-done={done || undefined}>
                      <span className="reward__hole-wrap">
                        <span className="reward__ring" />
                        {done ? (
                          <>
                            <m.span
                              className="reward__hole"
                              initial={live ? { scale: 0 } : false}
                              animate={{ scale: 1 }}
                              transition={PUNCH}
                            />
                            {live ? (
                              <m.span
                                className="reward__chad"
                                initial={{ opacity: 1, x: 0, y: 0, rotate: 0 }}
                                animate={{
                                  opacity: [1, 1, 0],
                                  y: [0, -4, 150],
                                  x: [0, i % 2 ? -1 : 1, i % 2 ? -14 : 12],
                                  scaleY: [1, 1, 0.55],
                                }}
                                transition={{
                                  duration: 0.8,
                                  times: [0, 0.12, 1],
                                  ease: ['easeOut', [0.45, 0, 0.95, 0.55]],
                                  opacity: { duration: 0.8, times: [0, 0.82, 1] },
                                }}
                              />
                            ) : null}
                          </>
                        ) : null}
                      </span>
                      <span className="reward__tier">{tier}%</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <span className="reward__sheen-clip" aria-hidden="true">
              {sheen > 0 ? (
                <m.span
                  key={sheen}
                  className="reward__sheen"
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ duration: 1.1, ease: ease.inOut }}
                />
              ) : null}
            </span>
          </div>
        </m.div>
      </div>

      {code ? (
        <m.div className="reward__actions" {...part(0)}>
          {copyButton}
          {shareButton}
        </m.div>
      ) : null}

      <m.div className="reward__boost" {...part(1)}>
        {!home && !maxed ? <h2 className="reward__boost-title">{t('reward.boost', { max: reward.maxPct })}</h2> : null}
        <p className="reward__desc">{descLine}</p>
      </m.div>

      {!home ? (
        <m.div className="reward__note" {...part(2)}>
          <p>{t('survey.done.attached_to')}</p>
          {session.user?.email ? (
            <p className="reward__email" title={session.user.email}>
              {session.user.email}
            </p>
          ) : null}
        </m.div>
      ) : null}

      <span className="sr-only" aria-live="polite">
        {copied ? t('survey.done.ref.copied') : ''}
      </span>
    </section>
  );
}

