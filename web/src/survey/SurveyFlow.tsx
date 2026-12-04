/*
  SurveyFlow — 1-question-at-a-time Wave 2 branching audience survey.
  Direction B ("Gallery Poster"):
  - Questions sit directly on #0A0A0A obsidian canvas (no floating grey card box)
  - 2px bone-white progress hairline + minimal editorial header (`YORUSHIKA TRIBUTE · 04 / 10`)
  - Sharp 0px architectural tiles with ASCII `[01]` tags that invert to solid bone-white
    (#F6F3EA bg / #0A0A0A ink) when selected
  - Inline `Other` text input expands seamlessly inside the active inverted bone-white tile
  - Passes stored referral code (`yrsk_referrer_code`) into `api.submitSurvey`
*/
import { useCallback, useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion, type Variants } from 'motion/react';
import { api, isApiError, type Coupon, type SurveyReward } from '../api';
import { pick } from '../booking/format';
import { useLang, useT } from '../i18n';
import { ease, spring } from '../motion/springs';
import {
  clearPendingSurveyRescue,
  getActiveLinkCode,
  getPendingSurveyRescue,
  getVisitorId,
  trackLinkEvent,
} from '../state/attribution';
import { useSession } from '../state/session';
import { clearReferrerCode, getReferrerCode, notifyRewardUpdated } from '../teaser/referral';
import {
  SURVEY_VERSION,
  cleanVisibleAnswers,
  otherAnswerKey,
  visibleQuestions,
  type SurveyAnswers,
  type SurveyOption,
  type SurveyQuestion,
} from './questions';
import { SurveyDone } from './SurveyDone';
import './SurveyFlow.css';

export type SurveyFlowProps = {
  onBack?: () => void;
  onDoneExit?: () => void;
};

type DoneState = {
  responseId: string;
  coupon: Coupon | null;
  reward: SurveyReward | null;
};

const AUTO_ADVANCE_MS = 220;

function isQuestionAnswered(question: SurveyQuestion, answers: SurveyAnswers): boolean {
  const val = answers[question.id];
  if (question.kind === 'single') {
    if (typeof val !== 'string' || val.length === 0) return false;
    const picked = question.options?.find((o) => o.value === val);
    if (picked?.otherText) {
      const otherVal = answers[otherAnswerKey(question.id)];
      return typeof otherVal === 'string' && otherVal.trim().length > 0;
    }
    return true;
  }
  if (question.kind === 'multi') {
    if (!Array.isArray(val) || val.length === 0) return false;
    const needsOther = (question.options ?? []).some((o) => o.otherText && val.includes(o.value));
    if (needsOther) {
      const otherVal = answers[otherAnswerKey(question.id)];
      return typeof otherVal === 'string' && otherVal.trim().length > 0;
    }
    return true;
  }
  return typeof val === 'string' && val.trim().length > 0;
}

const cardVariants: Variants = {
  enter: (custom: { dir: 1 | -1; reduced: boolean }) =>
    custom.reduced
      ? { opacity: 0 }
      : {
          opacity: 0,
          y: custom.dir > 0 ? 28 : -28,
          filter: 'blur(2px)',
        },
  center: (custom: { dir: 1 | -1; reduced: boolean }) =>
    custom.reduced
      ? { opacity: 1, transition: { duration: 0.14 } }
      : {
          opacity: 1,
          y: 0,
          filter: 'blur(0px)',
          transition: { duration: 0.28, ease: ease.out },
        },
  exit: (custom: { dir: 1 | -1; reduced: boolean }) =>
    custom.reduced
      ? { opacity: 0, transition: { duration: 0.1 } }
      : {
          opacity: 0,
          y: custom.dir > 0 ? -24 : 24,
          filter: 'blur(2px)',
          transition: { duration: 0.18, ease: ease.out },
        },
};

export function SurveyFlow({ onBack, onDoneExit }: SurveyFlowProps): JSX.Element {
  const t = useT();
  const lang = useLang();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const headingPrefix = useId();

  // If returning from OAuth rescue, jump straight to SurveyDone to auto-claim
  const [done, setDone] = useState<DoneState | null>(() => {
    const pendingId = getPendingSurveyRescue();
    return pendingId ? { responseId: pendingId, coupon: null, reward: null } : null;
  });

  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Question IDs already advanced past: navigating back to edit won't auto-advance
  const visitedIdsRef = useRef<Set<string>>(new Set());
  const autoAdvanceRef = useRef<number | null>(null);
  const lastStepAdvanceAtRef = useRef<number>(0);
  const startedTrackedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const otherInputRef = useRef<HTMLInputElement>(null);

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceRef.current !== null) {
      window.clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
  }, []);

  useEffect(() => clearAutoAdvance, [clearAutoAdvance]);

  // Track survey_start once on mount when starting fresh (not returning for rescue)
  useEffect(() => {
    if (done !== null || startedTrackedRef.current) return;
    startedTrackedRef.current = true;
    void trackLinkEvent('survey_start');
  }, [done]);

  const questions = visibleQuestions(answers);
  const safeStep = Math.min(Math.max(0, step), Math.max(0, questions.length - 1));
  const current = questions[safeStep];
  const isLast = safeStep >= questions.length - 1;
  const answered = current ? isQuestionAnswered(current, answers) : false;
  const canAdvance = current ? !current.required || answered : false;

  const goBack = useCallback(() => {
    clearAutoAdvance();
    setSubmitError('');
    if (safeStep > 0) {
      setDirection(-1);
      setStep(safeStep - 1);
    } else {
      onBack?.();
    }
  }, [clearAutoAdvance, onBack, safeStep]);

  const goNext = useCallback(() => {
    if (!current || !canAdvance || isLast) return;
    if (Date.now() - lastStepAdvanceAtRef.current < 320) return;
    clearAutoAdvance();
    lastStepAdvanceAtRef.current = Date.now();
    setSubmitError('');
    visitedIdsRef.current.add(current.id);
    setDirection(1);
    setStep((prev) => Math.min(prev + 1, questions.length - 1));
  }, [canAdvance, clearAutoAdvance, current, isLast, questions.length]);

  const handleSubmit = useCallback(async () => {
    if (submitInFlightRef.current || submitting || !canAdvance) return;
    clearAutoAdvance();
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await api.submitSurvey({
        answers: cleanVisibleAnswers(answers),
        visitorId: getVisitorId(),
        linkCode: getActiveLinkCode(),
        surveyVersion: SURVEY_VERSION,
        referrerCode: getReferrerCode(),
      });
      void trackLinkEvent('survey_complete');
      if (res.coupon !== null || res.reward?.completed) {
        clearPendingSurveyRescue();
        clearReferrerCode();
        notifyRewardUpdated();
      }
      setDone({
        responseId: res.responseId,
        coupon: res.coupon,
        reward: res.reward ?? null,
      });
    } catch (err) {
      const msg = isApiError(err, 'network') ? t('error.network') : t('survey.error');
      setSubmitError(msg);
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  }, [answers, canAdvance, clearAutoAdvance, submitting, t]);

  const selectSingle = useCallback(
    (question: SurveyQuestion, optionValue: string) => {
      clearAutoAdvance();
      setSubmitError('');
      const nextAnswers: SurveyAnswers = { ...answers, [question.id]: optionValue };
      setAnswers(nextAnswers);

      const pickedOpt = question.options?.find((o) => o.value === optionValue);
      if (pickedOpt?.otherText) {
        window.requestAnimationFrame(() => otherInputRef.current?.focus());
        return;
      }

      const nextVisible = visibleQuestions(nextAnswers);
      const nextIsLast = safeStep >= nextVisible.length - 1;
      const isEditingBack = visitedIdsRef.current.has(question.id);

      if (!nextIsLast && !isEditingBack) {
        const fromStep = safeStep;
        autoAdvanceRef.current = window.setTimeout(() => {
          autoAdvanceRef.current = null;
          lastStepAdvanceAtRef.current = Date.now();
          visitedIdsRef.current.add(question.id);
          setDirection(1);
          setStep((prev) => (prev === fromStep ? Math.min(prev + 1, nextVisible.length - 1) : prev));
        }, AUTO_ADVANCE_MS);
      }
    },
    [answers, clearAutoAdvance, safeStep],
  );

  const toggleMulti = useCallback((question: SurveyQuestion, opt: SurveyOption) => {
    setSubmitError('');
    const exclusiveValues = new Set((question.options ?? []).filter((o) => o.exclusive).map((o) => o.value));
    let turningOtherOn = false;
    setAnswers((prev) => {
      const raw = prev[question.id];
      const list = Array.isArray(raw) ? raw : [];
      let next: string[];
      if (opt.exclusive) {
        next = list.includes(opt.value) ? [] : [opt.value];
      } else {
        const cleaned = list.filter((v) => !exclusiveValues.has(v));
        const alreadyOn = cleaned.includes(opt.value);
        turningOtherOn = !alreadyOn && Boolean(opt.otherText);
        next = alreadyOn ? cleaned.filter((v) => v !== opt.value) : [...cleaned, opt.value];
      }
      return { ...prev, [question.id]: next };
    });
    if (turningOtherOn) {
      window.requestAnimationFrame(() => otherInputRef.current?.focus());
    }
  }, []);

  const updateText = useCallback((question: SurveyQuestion, rawValue: string) => {
    setSubmitError('');
    const nextValue = question.maxLength ? rawValue.slice(0, question.maxLength) : rawValue;
    setAnswers((prev) => ({ ...prev, [question.id]: nextValue }));
  }, []);

  const updateOtherText = useCallback((question: SurveyQuestion, rawValue: string) => {
    setSubmitError('');
    setAnswers((prev) => ({ ...prev, [otherAnswerKey(question.id)]: rawValue.slice(0, 120) }));
  }, []);

  // Keyboard navigation outside text fields: 1-9 select/toggle, Enter next/submit, Backspace/ArrowLeft back
  useEffect(() => {
    if (done !== null || submitting || !current) return;

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const inEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (inEditable) return;

      if (event.key >= '1' && event.key <= '9') {
        if ((current.kind === 'single' || current.kind === 'multi') && current.options) {
          const opt = current.options[Number(event.key) - 1];
          if (opt) {
            event.preventDefault();
            if (current.kind === 'single') selectSingle(current, opt.value);
            else toggleMulti(current, opt);
          }
        }
        return;
      }

      if (event.key === 'Enter') {
        if (target?.closest('[data-survey-nav]')) return;
        event.preventDefault();
        if (!canAdvance) return;
        if (isLast) void handleSubmit();
        else goNext();
        return;
      }

      if ((event.key === 'Backspace' || event.key === 'ArrowLeft') && safeStep > 0) {
        event.preventDefault();
        goBack();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canAdvance, current, done, goBack, goNext, handleSubmit, isLast, safeStep, selectSingle, submitting, toggleMulti]);

  if (done !== null) {
    return (
      <SurveyDone
        responseId={done.responseId}
        initialCoupon={done.coupon}
        initialReward={done.reward}
        onExit={onDoneExit}
      />
    );
  }

  if (!current) {
    return <div className="sflow" />;
  }

  const progress = questions.length > 0 ? (safeStep + 1) / questions.length : 1;
  const headingId = `${headingPrefix}-${current.id}`;
  const currentSingle = typeof answers[current.id] === 'string' ? (answers[current.id] as string) : '';
  const currentMulti = Array.isArray(answers[current.id]) ? (answers[current.id] as string[]) : [];
  const currentText = typeof answers[current.id] === 'string' ? (answers[current.id] as string) : '';
  const currentOtherRaw = answers[otherAnswerKey(current.id)];
  const currentOtherText = typeof currentOtherRaw === 'string' ? currentOtherRaw : '';
  const maxLen = current.maxLength ?? 300;
  const stepCode = `${String(safeStep + 1).padStart(2, '0')} / ${String(questions.length).padStart(2, '0')}`;

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      if (!canAdvance || submitting) return;
      if (isLast) void handleSubmit();
      else goNext();
    }
  };

  const hasSelection = current.kind === 'multi' ? currentMulti.length > 0 : answered;
  const showSkipStyle = !isLast && !current.required && !hasSelection;

  return (
    <section className="sflow on-dark" aria-label={t('gate.kicker')}>
      <div className="sflow__top">
        <div
          className="sflow__track"
          role="progressbar"
          aria-valuenow={safeStep + 1}
          aria-valuemin={1}
          aria-valuemax={questions.length}
          aria-label={t('survey.progress', { current: safeStep + 1, total: questions.length })}
        >
          <m.div
            className="sflow__fill"
            initial={false}
            animate={{ scaleX: progress }}
            transition={reduced ? { duration: 0 } : spring.progress}
          />
        </div>

        <div className="sflow__meta">
          <div className="sflow__meta-left">
            <span className="sflow__brand">{t('teaser.title.full')}</span>
            <span className="sflow__meta-dot" aria-hidden="true">·</span>
            <span className="sflow__counter" aria-label={t('survey.progress', { current: safeStep + 1, total: questions.length })}>
              {stepCode}
            </span>
          </div>
          {session.user ? (
            <span className="sflow__account">
              <span className="sflow__account-dot" aria-hidden="true" />
              <span>{session.user.email}</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="sflow__stage">
        <AnimatePresence mode="wait" initial={false} custom={{ dir: direction, reduced }}>
          <m.div
            key={current.id}
            className="sflow__card"
            custom={{ dir: direction, reduced }}
            variants={cardVariants}
            initial="enter"
            animate="center"
            exit="exit"
          >
            <div className="sflow__head">
              {!current.required ? <span className="sflow__optional">{t('survey.optional')}</span> : null}
              <h2 id={headingId} className="sflow__prompt">
                {pick(current.prompt, lang)}
              </h2>
              {current.hint ? <p className="sflow__hint">{pick(current.hint, lang)}</p> : null}
            </div>

            {current.kind === 'single' && current.options ? (
              <>
                <div className="sflow__options" role="radiogroup" aria-labelledby={headingId}>
                  {current.options.map((opt, idx) => {
                    const selected = currentSingle === opt.value;
                    const tag = `[${String(idx + 1).padStart(2, '0')}]`;
                    return (
                      <m.div
                        key={opt.value}
                        className="sflow__option-item"
                        data-selected={selected || undefined}
                        initial={reduced ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reduced
                            ? { duration: 0 }
                            : { duration: 0.22, delay: idx * 0.026, ease: ease.out }
                        }
                      >
                        <m.button
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-selected={selected || undefined}
                          className="sflow__option"
                          whileTap={reduced ? undefined : { scale: 0.986 }}
                          transition={spring.tactile}
                          onClick={() => selectSingle(current, opt.value)}
                        >
                          <span className="sflow__key" aria-hidden="true">
                            {tag}
                          </span>
                          <span className="sflow__opt-body">
                            <span className="sflow__opt-label">{pick(opt.label, lang)}</span>
                            {opt.sub ? <span className="sflow__opt-sub">{pick(opt.sub, lang)}</span> : null}
                          </span>
                          <m.svg
                            className="sflow__single-mark"
                            viewBox="0 0 18 18"
                            fill="none"
                            aria-hidden="true"
                            initial={false}
                            animate={{ opacity: selected ? 1 : 0, scale: selected ? 1 : 0.72 }}
                            transition={reduced ? { duration: 0 } : spring.tactile}
                          >
                            <path d="M3.5 9.5L7.2 13.2L14.5 5.2" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
                          </m.svg>
                        </m.button>
                        <AnimatePresence initial={false}>
                          {selected && opt.otherText ? (
                            <m.div
                              key="other"
                              className="sflow__other-collapse"
                              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -4 }}
                              animate={{ opacity: 1, height: 'auto', y: 0 }}
                              exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -4 }}
                              transition={reduced ? { duration: 0.1 } : { duration: 0.22, ease: ease.out }}
                            >
                              <div className="sflow__other-wrap">
                                <input
                                  ref={otherInputRef}
                                  type="text"
                                  className="sflow__other-input"
                                  maxLength={120}
                                  value={currentOtherText}
                                  aria-label={pick(opt.label, lang)}
                                  placeholder={opt.otherPlaceholder ? pick(opt.otherPlaceholder, lang) : undefined}
                                  onChange={(e) => updateOtherText(current, e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      if (!canAdvance || submitting) return;
                                      if (isLast) void handleSubmit();
                                      else goNext();
                                    }
                                  }}
                                />
                              </div>
                            </m.div>
                          ) : null}
                        </AnimatePresence>
                      </m.div>
                    );
                  })}
                </div>
                <p className="sflow__key-hint">{t('survey.key_hint', { n: current.options.length })}</p>
              </>
            ) : null}

            {current.kind === 'multi' && current.options ? (
              <>
                <div className="sflow__options" role="group" aria-labelledby={headingId}>
                  {current.options.map((opt, idx) => {
                    const selected = currentMulti.includes(opt.value);
                    const tag = `[${String(idx + 1).padStart(2, '0')}]`;
                    return (
                      <m.div
                        key={opt.value}
                        className="sflow__option-item"
                        data-selected={selected || undefined}
                        initial={reduced ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reduced
                            ? { duration: 0 }
                            : { duration: 0.22, delay: idx * 0.026, ease: ease.out }
                        }
                      >
                        <m.button
                          type="button"
                          role="checkbox"
                          aria-checked={selected}
                          data-selected={selected || undefined}
                          className="sflow__option"
                          whileTap={reduced ? undefined : { scale: 0.986 }}
                          transition={spring.tactile}
                          onClick={() => toggleMulti(current, opt)}
                        >
                          <span className="sflow__key" aria-hidden="true">
                            {tag}
                          </span>
                          <span className="sflow__opt-body">
                            <span className="sflow__opt-label">{pick(opt.label, lang)}</span>
                            {opt.sub ? <span className="sflow__opt-sub">{pick(opt.sub, lang)}</span> : null}
                          </span>
                          <span className="sflow__check" aria-hidden="true">
                            {selected ? (
                              <m.svg
                                width="13"
                                height="13"
                                viewBox="0 0 14 14"
                                fill="none"
                                initial={reduced ? false : { scale: 0.6, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={spring.tactile}
                              >
                                <path d="M2.5 7.4L5.5 10.4L11.5 3.8" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
                              </m.svg>
                            ) : null}
                          </span>
                        </m.button>
                        <AnimatePresence initial={false}>
                          {selected && opt.otherText ? (
                            <m.div
                              key="other"
                              className="sflow__other-collapse"
                              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -4 }}
                              animate={{ opacity: 1, height: 'auto', y: 0 }}
                              exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -4 }}
                              transition={reduced ? { duration: 0.1 } : { duration: 0.22, ease: ease.out }}
                            >
                              <div className="sflow__other-wrap">
                                <input
                                  ref={otherInputRef}
                                  type="text"
                                  className="sflow__other-input"
                                  maxLength={120}
                                  value={currentOtherText}
                                  aria-label={pick(opt.label, lang)}
                                  placeholder={opt.otherPlaceholder ? pick(opt.otherPlaceholder, lang) : undefined}
                                  onChange={(e) => updateOtherText(current, e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      if (!canAdvance || submitting) return;
                                      if (isLast) void handleSubmit();
                                      else goNext();
                                    }
                                  }}
                                />
                              </div>
                            </m.div>
                          ) : null}
                        </AnimatePresence>
                      </m.div>
                    );
                  })}
                </div>
                <p className="sflow__key-hint">{t('survey.key_hint', { n: current.options.length })}</p>
              </>
            ) : null}

            {current.kind === 'text' ? (
              <div className="sflow__text-wrap">
                <textarea
                  className="sflow__textarea"
                  aria-labelledby={headingId}
                  value={currentText}
                  maxLength={maxLen}
                  placeholder={current.placeholder ? pick(current.placeholder, lang) : undefined}
                  onChange={(e) => updateText(current, e.target.value)}
                  onKeyDown={onTextareaKeyDown}
                />
                <div className="sflow__text-foot">
                  <span
                    className="sflow__char-count"
                    data-near={currentText.length >= maxLen - 30 || undefined}
                  >
                    {currentText.length} / {maxLen}
                  </span>
                </div>
              </div>
            ) : null}
          </m.div>
        </AnimatePresence>
      </div>

      {submitError ? (
        <div className="sflow__error" role="alert">
          <span>{submitError}</span>
          <button type="button" className="sflow__retry" disabled={submitting} onClick={() => void handleSubmit()}>
            {t('error.retry')}
          </button>
        </div>
      ) : null}

      <div className="sflow__actions">
        {safeStep > 0 || onBack ? (
          <button
            type="button"
            data-survey-nav="back"
            className="sflow__btn sflow__btn--back"
            disabled={submitting}
            onClick={goBack}
          >
            <svg className="sflow__btn-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10.5 3.5L5.5 8L10.5 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
            </svg>
            <span>{t('survey.back')}</span>
          </button>
        ) : null}

        {isLast ? (
          <button
            type="button"
            data-survey-nav="next"
            className="sflow__btn sflow__btn--primary"
            disabled={!canAdvance || submitting}
            aria-busy={submitting || undefined}
            onClick={() => void handleSubmit()}
          >
            <span>{submitting ? t('survey.submitting') : t('survey.submit')}</span>
          </button>
        ) : (
          <button
            type="button"
            data-survey-nav="next"
            className={`sflow__btn ${showSkipStyle ? 'sflow__btn--skip' : 'sflow__btn--primary'}`}
            disabled={!canAdvance || submitting}
            onClick={goNext}
          >
            <span>{showSkipStyle ? t('survey.skip') : t('survey.next')}</span>
            <svg className="sflow__btn-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M5.5 3.5L10.5 8L5.5 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
            </svg>
          </button>
        )}
      </div>
    </section>
  );
}
