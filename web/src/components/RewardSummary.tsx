/*
  The visitor's ticket discount and invite link, as one block. Used on the survey finish screen
  (variant "page", left-aligned) and on the homepage of someone who already did the survey
  (variant "home", centred and compact).

  FIRST PASS: a plain stand-in so both screens can place it. The survey builder owns this file
  and replaces the inside; the props below are the contract and stay.
*/
import { useState } from 'react';
import type { SurveyReward } from '../api';
import { useT } from '../i18n';
import { buildReferralUrl, copyTextToClipboard, normalizeReferralCode } from '../teaser/referral';
import { Icon } from './icons';
import './RewardSummary.css';

export type RewardSummaryProps = {
  reward: SurveyReward;
  /** "page": finish screen, left-aligned. "home": homepage, centred and compact. */
  variant?: 'page' | 'home';
  className?: string;
};

export function RewardSummary({ reward, variant = 'page', className }: RewardSummaryProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const code = normalizeReferralCode(reward.referralCode);
  const copy = async () => {
    if (!code) return;
    await copyTextToClipboard(buildReferralUrl(code));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className={['reward', `reward--${variant}`, className].filter(Boolean).join(' ')}>
      <p className="reward__label">{t('reward.label')}</p>
      <p className="reward__pct">{reward.discountPct}%</p>
      <p className="reward__count">
        {t('teaser.ref.friends', { count: Math.min(reward.referralCount, reward.maxReferrals), max: reward.maxReferrals })}
      </p>
      {code ? (
        <button type="button" className="reward__copy u-pop" onClick={() => void copy()}>
          <Icon name={copied ? 'check' : 'copy'} />
          <span>{copied ? t('survey.done.ref.copied') : t('survey.done.ref.copy')}</span>
        </button>
      ) : null}
    </section>
  );
}
