/*
  The visitor's ticket discount and invite link, printed as a paper ticket.
  - variant "page": the survey finish screen; the ticket, the actions under it, then how to raise it.
  - variant "home": the homepage of someone who already did the survey; compact (360 px), centred.

  The ticket: bone paper, ink type, on the dark matte page. The main part carries the label, the
  percentage as the hero, and the invite link printed along the bottom like a serial line. A dotted
  cut line with a half-circle notch at each end separates the stub. The stub carries the friend
  count and a progress track: the base discount at the top, one node per friend down to the cap,
  joined by a line that is ink up to the current node. Reached nodes are punched holes.

  Moments (seconds after `revealDelay`; reduced motion gets the finished ticket in one fade):
  - First sight (finish screen): the ticket feeds down out of a slot at its top edge (0 to ~0.9),
    the percentage counts up from 0 (0.5 to 1.4) and lands with a small pop; with no friends yet the
    sheen crosses the paper on that same beat.
  - Each new friend (a raise since the last visit, remembered per user in localStorage, or friends
    already there at first sight): the line inks down to the next node (0.24), the node punches with
    a thunk and its paper dot falls away, the number and the count step with it; 0.62 per friend.
    Then the sheen.
  - At the cap: the whole track is ink and a "max" stamp lands where the count was, then the sheen.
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
  /** The percentage starts counting (first sight): as its row leaves the slot, so the first
      thing a visitor reads on their ticket is a number already climbing, never a resting "0%". */
  count: 0.3,
  /** How long the first count takes. */
  countFor: 0.9,
  /** The buttons and the lines under the ticket arrive, one stagger apart. */
  rest: 0.75,
  /** A raise: the line starts toward the first new node. */
  punch: 0.3,
  /** Between two friends' steps (line, then punch). */
  punchGap: 0.62,
  /** The line inks down to the next node before it punches. */
  ink: 0.24,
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

/** Forget that this visitor has seen their ticket, so its first-sight moment plays again.
    Used when an admin resets their own survey from the teaser to walk the flow again. */
export function forgetRewardSeen(userId: string | null): void {
  if (!userId || typeof window === 'undefined') return;
  startedThisLoad.delete(userId);
  try {
    const all = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '{}') as Record<string, number>;
    delete all[userId];
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    // storage blocked: nothing was remembered there either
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
  // The track's nodes: the base discount (reached by finishing the survey), then one per friend.
  const nodes = [Math.min(reward.maxPct, reward.basePct), ...tiers];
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
  // How far the line is inked (in friends); it runs a moment ahead of each punch.
  const [inked, setInked] = useState<number>(punched);
  const [stamped, setStamped] = useState<boolean>(() => maxed && (still || punched >= friends));
  const [stampLive, setStampLive] = useState(false);
  const [sheen, setSheen] = useState(0);
  const [sheenDone, setSheenDone] = useState(0);
  const [feeding, setFeeding] = useState(intro && !reduced);

  const count = useMotionValue(still ? pct : from);
  const shown = useTransform(count, (v) => Math.round(v));
  const pctRef = useRef<HTMLParagraphElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  // Set once the first moment has finished (not when it starts, so a re-run effect replays it whole).
  const introDoneRef = useRef(false);

  useEffect(() => {
    const first = !introDoneRef.current;
    // After the first moment, only a real change plays (a friend's survey landing while the block
    // is on screen). A re-run with the same values, such as the homepage settling its own timing
    // after the ticket was carried over from the finish screen, must not pop and shine again.
    const changed = count.get() !== pct || friends > punchedRef.current;
    const animating = intro || bump || (!first && changed);
    // "Seen" is only written once the visitor has actually watched the value land, so a block that
    // is replaced a moment after mounting does not use up the moment.
    if (reduced || !animating) {
      count.set(pct);
      setPunched(friends);
      setInked(friends);
      setStamped(maxed);
      introDoneRef.current = true;
      writeSeen(userId, pct);
      return;
    }
    if (userId) startedThisLoad.set(userId, pct);

    const timers: number[] = [];
    const runs: { stop: () => void }[] = [];
    const at = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, Math.max(0, s) * 1000));
    const pop = () => {
      if (pctRef.current) {
        animate(pctRef.current, { scale: [1, 1.07, 1] }, { duration: 0.5, times: [0, 0.32, 1], ease: ['easeOut', 'easeInOut'] });
      }
    };
    // Started on a timer, not with a delay: a new animation on the same value stops the one before it.
    // The pop (and `onLand`) fire when the shown figure reaches its value, not at the end of the
    // curve's long tail.
    const countTo = (value: number, delay: number, duration: number, onLand?: () => void) => {
      at(delay, () => {
        let landed = false;
        const land = () => {
          if (landed) return;
          landed = true;
          pop();
          onLand?.();
        };
        runs.push(
          animate(count, value, {
            duration,
            ease: ease.settle,
            onUpdate: (v) => {
              if (Math.round(v) === Math.round(value)) land();
            },
            onComplete: land,
          }),
        );
      });
    };
    const ding = () => setSheen((n) => n + 1);
    const fullArrival = first && intro;
    const start = first ? revealDelay : 0.15;
    const startPunched = punchedRef.current;
    const newPunches = Math.max(0, friends - startPunched);
    // The figure each node stands for, from the reward data; the last step lands on the real value.
    const tierAt = (n: number) => Math.min(reward.maxPct, reward.basePct + n * reward.bonusPerReferralPct);
    const stepTarget = (k: number) => (k === newPunches - 1 ? pct : Math.min(pct, tierAt(startPunched + k + 1)));

    // First sight: the number counts up to where the track stands before any new punch.
    let stepsAt = start + REWARD_BEAT.punch;
    let countEnd = start;
    if (fullArrival) {
      const countAt = start + REWARD_BEAT.count;
      countTo(newPunches > 0 ? Math.min(pct, tierAt(startPunched)) : pct, countAt, REWARD_BEAT.countFor, newPunches > 0 ? undefined : ding);
      countEnd = countAt + REWARD_BEAT.countFor;
      stepsAt = countEnd + 0.2;
    } else if (newPunches === 0) {
      countTo(pct, start + REWARD_BEAT.punch, 0.65, ding);
      countEnd = start + REWARD_BEAT.punch + 0.65;
    }

    // Each new friend: the line inks down to the next node, then the node punches and the
    // number and the count step with it.
    for (let k = 0; k < newPunches; k++) {
      const lineAt = stepsAt + k * REWARD_BEAT.punchGap;
      const punchAt = lineAt + REWARD_BEAT.ink;
      at(lineAt, () => {
        setLiveFrom((old) => (old === null ? startPunched : Math.min(old, startPunched)));
        setInked(startPunched + k + 1);
      });
      at(punchAt, () => {
        setPunched(startPunched + k + 1);
        // The thunk: the paper gives a little under the punch and comes back.
        if (paperRef.current) {
          animate(paperRef.current, { y: [0, 2.5, 0] }, { duration: 0.34, times: [0, 0.3, 1], ease: ['easeOut', 'easeInOut'] });
        }
      });
      countTo(stepTarget(k), punchAt, 0.32);
    }
    const landAt =
      newPunches > 0 ? stepsAt + (newPunches - 1) * REWARD_BEAT.punchGap + REWARD_BEAT.ink + 0.4 : countEnd;

    // No punch: the sheen starts as the figure lands, with its pop (one "ding", see countTo).
    // Punches: the sheen follows the last punch, and the stamp too at the cap.
    const stampAt = landAt + 0.2;
    if (newPunches > 0) at(maxed ? stampAt + 0.4 : landAt + 0.05, ding);
    if (maxed) {
      at(stampAt, () => {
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
      runs.forEach((r) => r.stop());
      timers.forEach((id) => window.clearTimeout(id));
    };
    // Keyed by the values the moment shows; the setters and refs it uses are stable.
  }, [pct, friends, maxed, reduced, userId, count, intro, bump, revealDelay, reward.basePct, reward.bonusPerReferralPct, reward.maxPct]);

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

  // The lines under the ticket tell the cap only once the ticket shows it (stamp landed).
  const capShown = maxed && stamped;
  const descLine = capShown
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

      {/* One piece for the screen-to-screen camera move (motion/depth.ts): split at the cut line,
          the stub's rings showed below the slot before the ticket had fed out. */}
      <div className="reward__slot" data-depth-whole="" data-depth-carry="ticket" data-feeding={feeding || undefined}>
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
              {/* The head of the stub: the count, which ticks with each punch. At the cap the stamp
                  lands in the same cell and the count steps back under it (the figure stays in the
                  screen-reader line). The cell is sized for both, so the ticket never changes height. */}
              <div className="reward__head" data-stamped={(stamped && maxed) || undefined}>
                <p className="reward__count">
                  <span className="reward__count-now">
                    {t('teaser.ref.friends', { count: punched, max: reward.maxReferrals })}
                  </span>
                  {/* Every count the stub can show, hidden in the same cell: the stub keeps the
                      width of the widest one, so nothing reflows as it ticks. */}
                  {nodes.map((_, i) => (
                    <span key={i} className="reward__count-sizer">
                      {t('teaser.ref.friends', { count: i, max: reward.maxReferrals })}
                    </span>
                  ))}
                </p>
                <m.span
                  className="reward__stamp"
                  data-reserved={!maxed || undefined}
                  initial={false}
                  animate={stamped && maxed ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 1.5 }}
                  transition={
                    stampLive
                      ? { opacity: { duration: 0.12 }, scale: { type: 'spring', visualDuration: 0.4, bounce: 0.35 } }
                      : { duration: 0 }
                  }
                >
                  {t('reward.stamp')}
                </m.span>
              </div>

              {/* The track: base discount at the top, one node per friend down to the cap. The line
                  up to the current node is ink; the rest is a light printed line. */}
              <div className="reward__track">
                <span className="reward__line" />
                <m.span
                  className="reward__line-ink"
                  initial={false}
                  animate={{ scaleY: reward.maxReferrals > 0 ? inked / reward.maxReferrals : 1 }}
                  transition={liveFrom !== null && !reduced ? { duration: REWARD_BEAT.ink, ease: ease.inOut } : { duration: 0 }}
                />
                <ol className="reward__nodes">
                {nodes.map((figure, j) => {
                  const done = j <= punched;
                  const live = done && j > 0 && liveFrom !== null && j > liveFrom;
                  const state = j === punched ? 'current' : j < punched ? 'reached' : 'ahead';
                  return (
                    <li key={j} className="reward__node" data-state={state}>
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
                                initial={{ opacity: 1, x: 0, y: 0 }}
                                animate={{
                                  opacity: [1, 1, 0],
                                  y: [0, -4, 150],
                                  x: [0, j % 2 ? 1 : -1, j % 2 ? 12 : -14],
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
                      <span className="reward__tier">{figure}%</span>
                    </li>
                  );
                })}
                </ol>
              </div>
            </div>

            <span className="reward__sheen-clip" aria-hidden="true">
              {/* Only while it crosses: its blend needs a surface of its own, so it does not stay. */}
              {sheen > 0 && sheenDone !== sheen ? (
                <m.span
                  key={sheen}
                  className="reward__sheen"
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ duration: 0.85, ease: ease.inOut }}
                  onAnimationComplete={() => setSheenDone(sheen)}
                />
              ) : null}
            </span>
          </div>
        </m.div>
      </div>

      {code ? (
        <m.div className="reward__actions" data-depth-carry="copy" {...part(0)}>
          {copyButton}
          {shareButton}
        </m.div>
      ) : null}

      <m.div className="reward__boost" {...part(1)}>
        <AnimatePresence initial={false}>
          {!home && !capShown ? (
            <m.h2
              key="boost"
              className="reward__boost-title"
              exit={{ opacity: 0, transition: { duration: dur.exit } }}
            >
              {t('reward.boost', { max: reward.maxPct })}
            </m.h2>
          ) : null}
        </AnimatePresence>
        <AnimatePresence mode="wait" initial={false}>
          <m.p
            key={capShown ? 'cap' : 'more'}
            className="reward__desc"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: dur.fade, ease: ease.settle } }}
            exit={{ opacity: 0, transition: { duration: dur.exit } }}
          >
            {descLine}
          </m.p>
        </AnimatePresence>
      </m.div>

      {!home ? (
        <m.div className="reward__note" {...part(2)}>
          <p>{t('survey.done.attached_to')}</p>
          {session.user?.email ? (
            <p className="reward__email" title={session.user.email}>
              {session.user.email}
            </p>
          ) : null}
          <p className="reward__terms">{t('survey.done.terms')}</p>
        </m.div>
      ) : null}

      <span className="sr-only" aria-live="polite">
        {copied ? t('survey.done.ref.copied') : ''}
      </span>
    </section>
  );
}

