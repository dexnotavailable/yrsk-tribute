/*
  The visitor's ticket discount and invite link, as one block.
  - variant "page": the survey finish screen, left-aligned, full.
  - variant "home": the homepage of someone who already did the survey; centred, compact (about 360 px).

  The one celebratory beat:
  - First time this visitor sees their discount (finish screen, signed in): the percentage arrives alone
    and counts up from 0, its meter segment fills, then the rest follows one stagger apart.
  - When the discount is higher than the value this visitor last saw (a friend finished the survey
    through their link; remembered per user in localStorage), it counts up from the old value and the
    next segment fills.
  - Otherwise it is simply there. Reduced motion: no counting, a plain fade.

  The 10 / 15 / 20 / 25% strip is a meter, not a row of buttons: thin bars, small figures under them.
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
  /** "page": finish screen, left-aligned. "home": homepage, centred and compact. */
  variant?: 'page' | 'home';
  className?: string;
};

/** Seconds from the block's arrival (owner's timing for the finish-screen beat). */
export const REWARD_BEAT = {
  /** The percentage arrives alone. */
  number: 0.35,
  /** How long it counts up. */
  count: 0.7,
  /** Its meter segment fills. */
  meter: 1.1,
  /** Everything else, one stagger apart. */
  rest: 1.3,
} as const;

const COPY_HOLD_MS = 2000;
/** Seconds the incoming copy label overlaps the outgoing one. */
const COPY_OVERLAP = 0.06;
const SEEN_KEY = 'yrsk.reward.seen.v1';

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

/** True when the finish screen will play the full first-sight beat for this visitor. */
export function rewardIntroPending(userId: string | null, pct: number): boolean {
  return (readSeen(userId) ?? 0) === 0 && pct > 0;
}

function buildTiers(reward: SurveyReward): number[] {
  const tiers: number[] = [];
  for (let i = 0; i <= reward.maxReferrals; i++) {
    tiers.push(Math.min(reward.maxPct, reward.basePct + i * reward.bonusPerReferralPct));
  }
  return tiers;
}

export function RewardSummary({ reward, variant = 'page', className }: RewardSummaryProps) {
  const t = useT();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const userId = session.user?.id ?? null;
  const pct = reward.discountPct;
  const home = variant === 'home';

  // What this visitor saw last time, read once before anything is written back.
  const [from] = useState<number>(() => {
    const seen = readSeen(userId);
    if (seen !== null) return Math.min(seen, pct);
    return home ? pct : 0;
  });
  // First sight of the discount: the full beat. A raise since last time: count and fill only.
  const intro = from === 0 && pct > 0;
  const bump = from > 0 && from < pct;

  const count = useMotionValue(reduced || (!intro && !bump) ? pct : from);
  const shown = useTransform(count, (v) => Math.round(v));
  const [meterValue, setMeterValue] = useState<number>(reduced || (!intro && !bump) ? pct : from);
  // Set once the first count has finished (not when it starts, so a re-run effect replays it whole).
  const introDoneRef = useRef(false);

  useEffect(() => {
    const first = !introDoneRef.current;
    const animating = intro || bump || !first;
    // "Seen" is only written once the visitor has actually watched the value land, so a block that
    // is replaced a moment after mounting does not use up the count-up.
    if (reduced || !animating) {
      count.set(pct);
      setMeterValue(pct);
      introDoneRef.current = true;
      writeSeen(userId, pct);
      return;
    }
    if (userId) startedThisLoad.set(userId, pct);
    const start = first ? REWARD_BEAT.number : 0;
    const controls = animate(count, pct, {
      duration: REWARD_BEAT.count,
      delay: start,
      ease: ease.settle,
      onComplete: () => {
        introDoneRef.current = true;
        writeSeen(userId, pct);
      },
    });
    const fillAt = first ? REWARD_BEAT.meter : REWARD_BEAT.count;
    const timer = window.setTimeout(() => setMeterValue(pct), fillAt * 1000);
    return () => {
      controls.stop();
      window.clearTimeout(timer);
    };
  }, [pct, reduced, userId, count, intro, bump]);

  // Copy: the button keeps its fill; only the icon and label swap.
  const code = normalizeReferralCode(reward.referralCode);
  const [copied, setCopied] = useState(false);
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

  const tiers = buildTiers(reward);
  const friends = Math.min(reward.referralCount, reward.maxReferrals);
  const maxed = pct >= reward.maxPct || reward.referralCount >= reward.maxReferrals;
  const countLabel = t('teaser.ref.friends', { count: friends, max: reward.maxReferrals });

  // Arrival of the parts. Only the first sight plays the sequence; otherwise everything is at rest.
  const part = (index: number) =>
    !intro
      ? { initial: false as const }
      : {
          initial: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: reduced ? dur.fade : dur.enter,
            ease: ease.settle,
            delay: reduced ? 0 : REWARD_BEAT.rest + index * stagger.items,
          },
        };

  const numberMotion = !intro
    ? { initial: false as const }
    : reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: dur.fade } }
      : {
          initial: { opacity: 0, scale: 0.96 },
          animate: { opacity: 1, scale: 1 },
          transition: {
            opacity: { duration: dur.enter, ease: ease.settle, delay: REWARD_BEAT.number },
            scale: { ...spring.hero, delay: REWARD_BEAT.number },
          },
        };

  // The label arrives with the number it names.
  const labelMotion = !intro
    ? { initial: false as const }
    : {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        transition: { duration: reduced ? dur.fade : dur.enter, ease: ease.settle, delay: reduced ? 0 : REWARD_BEAT.number },
      };

  // "Attached to {email} · …": the address may break anywhere, the rest wraps normally.
  const attachedTo = (email: string) => {
    const [before, after = ''] = t('survey.done.attached_to', { email: '\u0000' }).split('\u0000');
    return (
      <>
        {before}
        <span className="reward__email">{email}</span>
        {after}
      </>
    );
  };

  const meter = (
    <div className="reward__meter-wrap">
      <div className="reward__meter" role="img" aria-label={`${pct}% / ${reward.maxPct}%`}>
        {tiers.map((tier) => {
          const lit = meterValue >= tier;
          return (
            <span key={tier} className="reward__seg">
              <m.span
                className="reward__seg-fill"
                initial={false}
                animate={{ scaleX: lit ? 1 : 0 }}
                transition={reduced ? { duration: 0 } : { duration: dur.enter, ease: ease.settle }}
              />
            </span>
          );
        })}
      </div>
      <div className="reward__ticks" aria-hidden="true">
        {tiers.map((tier) => (
          <span key={tier} data-lit={meterValue >= tier || undefined}>
            {tier}%
          </span>
        ))}
      </div>
    </div>
  );

  const copyButton = code ? (
    <button type="button" className="reward__copy u-pop" onClick={() => void copy()}>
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
          <Icon name={copied ? 'check' : 'copy'} />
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

  return (
    <section
      className={['reward', `reward--${variant}`, className].filter(Boolean).join(' ')}
      aria-label={t('reward.label')}
    >
      <div className="reward__hero">
        <m.p className="reward__label" {...labelMotion}>
          {t('reward.label')}
        </m.p>
        <m.p className="reward__pct" {...numberMotion}>
          <m.span>{shown}</m.span>%
        </m.p>
        {!home ? (
          <m.p className="reward__note" {...part(0)}>
            {session.user?.email ? attachedTo(session.user.email) : t('survey.done.attached_note')}
          </m.p>
        ) : null}
      </div>

      <m.div className="reward__boost" {...part(1)}>
        {!home ? <h2 className="reward__boost-title">{t('survey.done.ref.kicker')}</h2> : null}
        {meter}
        <p className="reward__count">{countLabel}</p>
        <p className="reward__desc">
          {maxed
            ? t('survey.done.ref.maxed', { max: reward.maxPct, maxRef: reward.maxReferrals })
            : t('survey.done.ref.desc')}
        </p>
      </m.div>

      {code ? (
        <m.div className="reward__link" {...part(2)}>
          {!home ? (
            <span className="reward__url" title={buildReferralUrl(code)}>
              {formatReferralDisplay(code)}
            </span>
          ) : null}
          <div className="reward__link-actions">
            {copyButton}
            {shareButton}
          </div>
        </m.div>
      ) : null}

      <span className="sr-only" aria-live="polite">
        {copied ? t('survey.done.ref.copied') : ''}
      </span>
    </section>
  );
}
