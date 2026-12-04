/*
  Direction B — "Gallery Poster" dark teaser landing page (`/` when siteMode === 'teaser',
  or `/teaser`, `/r/:code`).
  Pure #0A0A0A obsidian stillness with a crisp 1px inset editorial gallery margin frame,
  native Vietnamese typography (Be Vietnam Pro), centered transparent Kodomare mark,
  wide-tracked uppercase YORUSHIKA TRIBUTE headline, HÀ NỘI · 2027, and either:
    - Before survey: a single inverted bone-white CTA (`Làm khảo sát →`), zero extra subtitles
    - After survey (logged in): live auto-updating checkmark + account discount (`X%`) + referral bar
*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Link } from 'wouter';
import { api, type SurveyReward } from '../api';
import { LangSwitch } from '../components/LangSwitch';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { spring } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { logOut, useSession } from '../state/session';
import { SurveyFlow } from '../survey/SurveyFlow';
import { SplitGate } from './SplitGate';
import {
  REWARD_UPDATED_EVENT,
  buildReferralUrl,
  canNativeShare,
  copyTextToClipboard,
} from './referral';
import './TeaserPage.css';

export type TeaserView = 'landing' | 'gate' | 'survey';

export type TeaserPageProps = {
  initialView?: TeaserView;
};

const REWARD_POLL_MS = 60_000;

function resolveInitialView(initialView?: TeaserView): TeaserView {
  if (getPendingSurveyRescue()) return 'survey';
  if (typeof window !== 'undefined') {
    try {
      const param = new URLSearchParams(window.location.search).get('view');
      if (param === 'gate' || param === 'survey' || param === 'landing') {
        return param;
      }
    } catch {
      // ignore malformed URL state
    }
  }
  return initialView ?? 'landing';
}

function buildSurveyRedirectPath(): string {
  if (typeof window === 'undefined') return '/?view=survey';
  const params = new URLSearchParams(window.location.search);
  params.set('view', 'survey');
  return `${window.location.pathname}?${params.toString()}`;
}

function clearViewQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('view')) return;
    url.searchParams.delete('view');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', clean);
  } catch {
    // ignore history restriction
  }
}

function buildRewardTiers(reward: SurveyReward): number[] {
  const tiers: number[] = [];
  for (let i = 0; i <= reward.maxReferrals; i++) {
    tiers.push(Math.min(reward.maxPct, reward.basePct + i * reward.bonusPerReferralPct));
  }
  return tiers;
}

export function TeaserPage(props?: TeaserPageProps) {
  const initialView = props?.initialView;
  const t = useT();
  const session = useSession();
  const [view, setView] = useState<TeaserView>(() => resolveInitialView(initialView));
  const [reward, setReward] = useState<SurveyReward | null>(null);
  const [refCopied, setRefCopied] = useState(false);
  const [discordCopied, setDiscordCopied] = useState(false);

  const refTimerRef = useRef<number | null>(null);
  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    document.getElementById('boot')?.remove();
    return () => {
      if (refTimerRef.current !== null) window.clearTimeout(refTimerRef.current);
      if (discordTimerRef.current !== null) window.clearTimeout(discordTimerRef.current);
    };
  }, []);

  const fetchReward = useCallback(async () => {
    if (!session.user) {
      setReward(null);
      return;
    }
    try {
      const next = await api.mySurveyReward();
      setReward(next);
    } catch {
      // Keep prior reward silently if transient network/rpc error occurs
    }
  }, [session.user]);

  // Fetch on sign-in, silent refresh on focus / visibilitychange / reward event / 60s visible-tab poll
  useEffect(() => {
    if (!session.user) {
      setReward(null);
      return;
    }
    void fetchReward();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchReward();
      }
    };
    const onFocus = () => void fetchReward();
    const onRewardEvent = () => void fetchReward();

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(REWARD_UPDATED_EVENT, onRewardEvent);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchReward();
      }
    }, REWARD_POLL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(REWARD_UPDATED_EVENT, onRewardEvent);
      window.clearInterval(intervalId);
    };
  }, [session.user, fetchReward]);

  const handleCopyDiscord = async () => {
    await copyTextToClipboard('dexnotavailable');
    setDiscordCopied(true);
    if (discordTimerRef.current !== null) window.clearTimeout(discordTimerRef.current);
    discordTimerRef.current = window.setTimeout(() => setDiscordCopied(false), 1800);
  };

  const handleCopyReferral = async () => {
    if (!reward?.referralCode) return;
    const url = buildReferralUrl(reward.referralCode);
    await copyTextToClipboard(url);
    setRefCopied(true);
    if (refTimerRef.current !== null) window.clearTimeout(refTimerRef.current);
    refTimerRef.current = window.setTimeout(() => setRefCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!reward?.referralCode || !canNativeShare()) return;
    try {
      await navigator.share({
        title: t('teaser.ref.share_title'),
        text: t('teaser.ref.share_text'),
        url: buildReferralUrl(reward.referralCode),
      });
    } catch {
      // User dismissed share sheet; ignore cleanly
    }
  };

  useEffect(() => {
    if (prevInitialRef.current !== initialView) {
      prevInitialRef.current = initialView;
      setView(resolveInitialView(initialView));
    }
  }, [initialView]);

  const goToLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
    if (session.user) {
      void fetchReward();
    }
  }, [fetchReward, session.user]);

  const handleStart = () => {
    if (session.user) {
      setView('survey');
    } else {
      setView('gate');
    }
  };

  const showCompletedHome = Boolean(session.user && reward?.completed);
  const rewardTiers = reward ? buildRewardTiers(reward) : [];
  const isMaxed = Boolean(reward && (reward.discountPct >= reward.maxPct || reward.referralCount >= reward.maxReferrals));
  const nativeShareAvailable = canNativeShare();

  return (
    <div className="teaser on-dark" data-view={view}>
      <div className="teaser__frame" aria-hidden="true" />

      <header className="teaser__bar">
        <div className="teaser__bar-left">
          {view !== 'landing' ? (
            <button type="button" className="teaser__back" onClick={goToLanding}>
              <span aria-hidden="true">←</span>
              <span>{t('teaser.back')}</span>
            </button>
          ) : session.user ? (
            <div className="teaser__account">
              <span className="teaser__account-email" title={session.user.email}>
                {t('teaser.signed_in_as', { email: session.user.email })}
              </span>
              <button
                type="button"
                className="teaser__signout"
                onClick={() => void logOut()}
              >
                {t('header.logout')}
              </button>
            </div>
          ) : null}
        </div>

        <div className="teaser__bar-right">
          <LangSwitch ground="dark" />
        </div>
      </header>

      <main className="teaser__main">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'landing' ? (
            <m.div
              key="landing"
              className="teaser__landing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.land}
            >
              <div className="teaser__brand">
                <KodomareLogo className="teaser__logo" onDark />
              </div>

              <span className="teaser__rule" aria-hidden="true" />

              <h1 className="teaser__masthead">{t('teaser.title.full')}</h1>

              <p className="teaser__meta">{t('teaser.location')}</p>

              <div className="teaser__action">
                {showCompletedHome && reward ? (
                  <div className="teaser__completed">
                    <div className="teaser__done-badge">
                      <svg className="teaser__done-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path
                          d="M3 8.5L6.4 11.8L13 4.5"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="square"
                        />
                      </svg>
                      <span>{t('teaser.done.badge')}</span>
                    </div>

                    <p className="teaser__done-sub">
                      {t('teaser.done.thank_you', { pct: reward.discountPct })}
                    </p>

                    <div className="teaser__ref">
                      <div className="teaser__ref-tiers" aria-label={t('teaser.ref.friends', { count: reward.referralCount, max: reward.maxReferrals })}>
                        <div className="teaser__ref-steps">
                          {rewardTiers.map((pct, idx) => {
                            const reached = reward.discountPct >= pct;
                            const current =
                              reached &&
                              (idx === rewardTiers.length - 1 || reward.discountPct < (rewardTiers[idx + 1] ?? 100));
                            return (
                              <span
                                key={pct}
                                className="teaser__ref-step"
                                data-reached={reached || undefined}
                                data-current={current || undefined}
                              >
                                {pct}%
                              </span>
                            );
                          })}
                        </div>
                        <span className="teaser__ref-count">
                          {t('teaser.ref.friends', { count: reward.referralCount, max: reward.maxReferrals })}
                        </span>
                      </div>

                      {isMaxed ? (
                        <p className="teaser__ref-maxed">
                          {t('teaser.ref.maxed', { max: reward.maxPct, maxRef: reward.maxReferrals })}
                        </p>
                      ) : reward.referralCode ? (
                        <div className="teaser__ref-actions">
                          <button
                            type="button"
                            className="teaser__ref-copy"
                            data-copied={refCopied || undefined}
                            onClick={() => void handleCopyReferral()}
                          >
                            {refCopied ? (
                              <>
                                <svg className="teaser__ref-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                  <path d="M3 8.5L6.4 11.8L13 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
                                </svg>
                                <span>{t('teaser.ref.copied')}</span>
                              </>
                            ) : (
                              <span>{t('teaser.ref.copy_cta')}</span>
                            )}
                          </button>

                          {nativeShareAvailable ? (
                            <button
                              type="button"
                              className="teaser__ref-share"
                              aria-label={t('teaser.ref.share')}
                              title={t('teaser.ref.share')}
                              onClick={() => void handleNativeShare()}
                            >
                              <svg className="teaser__ref-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path d="M8 2.5V10M8 2.5L5 5.5M8 2.5L11 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                                <path d="M3 9.5V13.5H13V9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                              </svg>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <button type="button" className="teaser__cta" onClick={handleStart}>
                    <span>{t('teaser.cta')}</span>
                    <span className="teaser__cta-arrow" aria-hidden="true">→</span>
                  </button>
                )}
              </div>
            </m.div>
          ) : view === 'gate' ? (
            <m.div
              key="gate"
              className="teaser__stage"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.calm}
            >
              <SplitGate
                onAuthenticated={() => setView('survey')}
                onAnonymous={() => setView('survey')}
                redirectPath={buildSurveyRedirectPath()}
              />
            </m.div>
          ) : (
            <m.div
              key="survey"
              className="teaser__stage"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.calm}
            >
              <SurveyFlow onBack={goToLanding} onDoneExit={goToLanding} />
            </m.div>
          )}
        </AnimatePresence>
      </main>

      {view === 'landing' ? (
        <footer className="teaser__foot">
          <button
            type="button"
            className="teaser__foot-link teaser__foot-copy"
            onClick={() => void handleCopyDiscord()}
            title="Discord: dexnotavailable"
          >
            <svg className="teaser__foot-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
            </svg>
            <span>Discord: dexnotavailable</span>
            {discordCopied ? (
              <span className="teaser__foot-copied" role="status" aria-live="polite">
                {t('teaser.discord_copied')}
              </span>
            ) : null}
          </button>
          <span className="teaser__foot-sep" aria-hidden="true">·</span>
          <a href={`mailto:${EVENT.supportEmail}`} className="teaser__foot-link">
            {EVENT.supportEmail}
          </a>
          <span className="teaser__foot-sep" aria-hidden="true">·</span>
          <Link href={ROUTES.privacy} className="teaser__foot-link">
            {t('teaser.privacy')}
          </Link>
        </footer>
      ) : null}
    </div>
  );
}
