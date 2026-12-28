/*
  SurveyFlow — one question per screen, with branching.
  - A thin progress line is the only sense of place; screen readers get "Question n of N".
  - One Back control, top left, beside the progress line (previous question, or the gate on Q1).
  - Single-choice answers move on by themselves after a short beat; the main button only
    appears where it is needed (multi-choice, "other" text, an answer kept from before, the last step).
  - Number keys and Enter still work, silently.
  - Question to question (motion round 5): the camera moves on the same depth axis as the screen
    changes, ~520 ms: forward, everything above the tapped answer slides up and under the line
    below the progress row, the tapped answer and everything below it grow toward the viewer and
    leave through the bottom of the screen, all fully opaque until they have crossed; the next
    question grows out of depth, dim while far. Back the reverse. The progress row stays put.
    The last question to the finish screen is a full screen change toward the centre (a new place).
  - Passes stored referral code (`yrsk_referrer_code`) into `api.submitSurvey`.
  - Browser history (REQ-011, flowHistory.ts): each next question is a history entry, so the
    phone's Back steps back a question; the in-page Back goes through history too, so the two
    never drift apart. The answers so far are kept in sessionStorage, so Back, Forward and a
    reload keep them, and a reload stays on the same question.
*/
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { api, isApiError, type Coupon, type SurveyReward } from '../api';
import { pick } from '../booking/format';
import { useLang, useT } from '../i18n';
import { Icon } from '../components/icons';
import { DepthStage } from '../motion/DepthStage';
import { dur, ease, spring } from '../motion/springs';
import {
  clearPendingSurveyRescue,
  getActiveLinkCode,
  getPendingSurveyRescue,
  getVisitorId,
  trackLinkEvent,
} from '../state/attribution';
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
import {
  loadDraft,
  markDone,
  pushEntry,
  readPosition,
  retagEntry,
  saveDraft,
  stepBack,
  subscribeFlow,
} from './flowHistory';
import { keepTogether } from './keepTogether';
import './SurveyFlow.css';

export type SurveyFlowProps = {
  onBack?: () => void;
  /** Called once the answers are sent and the finish screen is showing. */
  onFinished?: () => void;
  onDoneExit?: () => void;
};

type DoneState = {
  responseId: string;
  coupon: Coupon | null;
  reward: SurveyReward | null;
};

/** The beat between picking a single answer and moving on: long enough to see it land,
    short enough that the next question is readable about a second after the tap (owner-tuned). */
const AUTO_ADVANCE_MS = 480;

/** Cap any single question visit at 2 minutes so an idle open tab does not inflate reading time. */
const MAX_VISIT_INCREMENT_MS = 120_000;

/** Portion of the DepthStage step zoom-in before the incoming prompt is settled and readable. */
const STEP_SETTLE_GRACE_MS = 350;

const SHORT_CHOICE_IDS: ReadonlySet<string> = new Set([
  'location',
  'hanoi_area',
  'remote_note',
  'time_slot',
  'group_size',
  'price_comfort',
  'purchase_intent',
]);

const LONG_CHOICE_IDS: ReadonlySet<string> = new Set([
  'venue_vibe',
  'date_fit',
  'gift_bundle_budget',
  'merch_interest',
  'other_acts',
]);

/** Lenient per-question reading floor before a tap counts as rushed (0 = never nudged). */
function speedFloorMs(question: SurveyQuestion): number {
  if (question.kind === 'text') return 0;
  if (SHORT_CHOICE_IDS.has(question.id)) return 1200;
  if (LONG_CHOICE_IDS.has(question.id)) return 1600;
  return question.kind === 'multi' ? 1600 : 1200;
}

function nowPerfMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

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

/**
  The step taken from history may land on: 0 is the show intro screen, 1..N are the visible
  questions (which depend on earlier answers), never past the first unanswered required question.
*/
function reachableStep(answers: SurveyAnswers, step: number): number {
  if (step <= 0) return 0;
  const list = visibleQuestions(answers);
  if (list.length === 0) return 0;
  const clamped = Math.min(step, list.length);
  for (let i = 0; i < clamped - 1; i += 1) {
    const q = list[i];
    if (q?.required && !isQuestionAnswered(q, answers)) return i + 1;
  }
  return clamped;
}

/** Lets a textarea grow with its text instead of showing a resize grip. */
function growToFit(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

/** The finish screen arrives as a whole-screen change; every return below is this same stage. */
function FinishStage({ finished, children }: { finished: boolean; children: ReactNode }): JSX.Element {
  return (
    <DepthStage screenKey={finished ? 'done' : 'questions'} direction={1} scrollToTop centred>
      {children}
    </DepthStage>
  );
}

export function SurveyFlow({ onBack, onFinished, onDoneExit }: SurveyFlowProps): JSX.Element {
  const t = useT();
  const lang = useLang();
  const reduced = useReducedMotion() ?? false;
  const headingPrefix = useId();

  // If returning from OAuth rescue, jump straight to SurveyDone to auto-claim
  const [done, setDone] = useState<DoneState | null>(() => {
    const pendingId = getPendingSurveyRescue();
    return pendingId ? { responseId: pendingId, coupon: null, reward: null } : null;
  });

  // Start from the answers kept so far and the question this history entry is on, so Back,
  // Forward and a reload all come back to where the visitor was.
  const [answers, setAnswers] = useState<SurveyAnswers>(loadDraft);
  const [step, setStep] = useState(() => {
    const pos = readPosition();
    return pos?.view === 'survey' && !pos.done ? reachableStep(answers, pos.step) : 0;
  });
  const [direction, setDirection] = useState<1 | -1>(1);
  // Back: the main button comes in with the returning answers (up from below the bottom edge,
  // on their timing), not ahead of them. Read by the bar's ref when it mounts.
  const barBack = useRef(false);
  barBack.current = direction < 0 && !reduced;
  const barRef = useCallback((el: HTMLDivElement | null) => {
    if (!el || !barBack.current) return;
    const r = el.getBoundingClientRect();
    if (r.height === 0) return;
    const vh = window.innerHeight;
    // Starts beyond the bottom edge and a bar's height behind the last answer, so it never
    // overtakes them.
    const dy = Math.max(0, vh - r.top) + r.height + 8;
    const arrive = dur.cameraStep * 1.05 * 1000;
    const a = el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0px)' }], {
      duration: arrive,
      delay: arrive * 0.14,
      easing: `cubic-bezier(${ease.cameraReturn.join(', ')})`,
      fill: 'backwards',
    });
    void a.finished.then(() => a.cancel()).catch(() => {});
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [speedNudge, setSpeedNudge] = useState(false);

  const [autoPending, setAutoPending] = useState(false);
  const autoAdvanceRef = useRef<number | null>(null);
  const lastStepAdvanceAtRef = useRef<number>(0);
  const startedTrackedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const otherInputRef = useRef<HTMLInputElement>(null);
  const arrivalRef = useRef<{ id: string; picked: ReadonlySet<string> } | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  // Per-question active reading telemetry (paused when the tab is hidden; revisits accumulate)
  const questionMsRef = useRef<Record<string, number>>({});
  const activeQuestionIdRef = useRef<string | null>(null);
  const activeStartRef = useRef<number | null>(null);
  const visitElapsedRef = useRef<number>(0);
  const fastRecordedThisVisitRef = useRef<boolean>(false);
  const consecutiveFastRef = useRef<number>(0);
  const fastQuestionsRef = useRef<Set<string>>(new Set());
  const nudgeShownCountRef = useRef<number>(0);
  const nudgeActiveThisStepRef = useRef<boolean>(false);

  const flushActiveTime = useCallback((): number => {
    const start = activeStartRef.current;
    if (start !== null) {
      const now = nowPerfMs();
      const rawDelta = Math.max(0, Math.round(now - start));
      const remainingCap = Math.max(0, MAX_VISIT_INCREMENT_MS - visitElapsedRef.current);
      const delta = Math.min(rawDelta, remainingCap);
      activeStartRef.current = now;
      if (delta > 0) {
        visitElapsedRef.current += delta;
        const qid = activeQuestionIdRef.current;
        if (qid) {
          questionMsRef.current[qid] = (questionMsRef.current[qid] ?? 0) + delta;
        }
      }
    }
    return visitElapsedRef.current;
  }, []);

  const evaluateChoicePace = useCallback(
    (question: SurveyQuestion): boolean => {
      const floor = speedFloorMs(question);
      if (floor <= 0) return false;
      const elapsed = flushActiveTime();
      if (elapsed < floor) {
        if (!fastRecordedThisVisitRef.current) {
          fastRecordedThisVisitRef.current = true;
          consecutiveFastRef.current += 1;
          fastQuestionsRef.current.add(question.id);
        }
        if (consecutiveFastRef.current >= 2 || fastQuestionsRef.current.size >= 3) {
          if (!nudgeActiveThisStepRef.current) {
            nudgeActiveThisStepRef.current = true;
            nudgeShownCountRef.current += 1;
            setSpeedNudge(true);
          }
          return true;
        }
        return false;
      }
      consecutiveFastRef.current = 0;
      return false;
    },
    [flushActiveTime],
  );

  // On phones the main button is pinned to the bottom of the screen. It lines up with this
  // column whichever page hosts the survey, so measure the column's edges and hand them over.
  useLayoutEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      el.style.setProperty('--sf-left', `${Math.max(0, box.left)}px`);
      el.style.setProperty('--sf-right', `${Math.max(0, document.documentElement.clientWidth - box.right)}px`);
    };
    measure();
    // The host page may still be settling in (a small rise or scale); measure again once it has.
    const settled = window.setTimeout(measure, (dur.enter + dur.exit) * 1000);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(settled);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [done, step]);

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceRef.current !== null) {
      window.clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
    setAutoPending(false);
  }, []);

  useEffect(() => clearAutoAdvance, [clearAutoAdvance]);

  // Keep the answers so far on every change (not once sent: the draft is cleared then).
  useEffect(() => {
    if (done === null) saveDraft(answers);
  }, [answers, done]);

  // Arriving back from a sign-in on the finish screen: this entry is a finished run's.
  useEffect(() => {
    if (done !== null && getPendingSurveyRescue()) markDone();
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A reload whose entry pointed past what the answers allow: the entry follows the screen.
  useEffect(() => {
    const pos = readPosition();
    if (pos?.view === 'survey' && !pos.done && pos.step !== step) retagEntry('survey', step);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track survey_start once on mount when starting fresh (not returning for rescue)
  useEffect(() => {
    if (done !== null || startedTrackedRef.current) return;
    startedTrackedRef.current = true;
    void trackLinkEvent('survey_start');
  }, [done]);

  const questions = visibleQuestions(answers);
  const safeStep = Math.min(Math.max(0, step), questions.length);
  const isIntro = safeStep === 0;
  const qIndex = safeStep - 1;
  const current = isIntro ? undefined : questions[qIndex];
  const isLast = !isIntro && qIndex >= questions.length - 1;
  const answered = current ? isQuestionAnswered(current, answers) : false;
  const canAdvance = isIntro ? questions.length > 0 : current ? !current.required || answered : false;

  // Read by the history listener and the auto-advance timer, which outlive a render.
  const stepRef = useRef(safeStep);
  stepRef.current = safeStep;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const doneRef = useRef(done !== null);
  doneRef.current = done !== null;

  // The browser's Back and Forward (and the in-page Back, which goes through history): the
  // entry says which question. The host page handles entries that are not a question.
  useEffect(
    () =>
      subscribeFlow((move) => {
        const pos = move.position;
        // A Back during the auto-advance wait must not let the timer push after it.
        clearAutoAdvance();
        if (doneRef.current || move.home || pos?.view !== 'survey') return;
        setSubmitError('');
        const target = reachableStep(answersRef.current, pos.step);
        if (target !== pos.step) retagEntry('survey', target);
        setDirection(move.direction);
        setStep(target);
      }),
    [clearAutoAdvance],
  );

  const goBack = useCallback(() => {
    clearAutoAdvance();
    setSubmitError('');
    if (safeStep > 0) {
      // Through history when there is an entry of ours below; the popstate makes the change.
      if (stepBack()) return;
      setDirection(-1);
      setStep(safeStep - 1);
      retagEntry('survey', safeStep - 1);
    } else {
      onBack?.();
    }
  }, [clearAutoAdvance, onBack, safeStep]);

  const goNext = useCallback(() => {
    if (!canAdvance || (!isIntro && (!current || isLast))) return;
    if (Date.now() - lastStepAdvanceAtRef.current < 320) return;
    if (!isIntro && current) {
      const floor = speedFloorMs(current);
      const elapsed = flushActiveTime();
      if (floor > 0) {
        if (elapsed >= floor) {
          consecutiveFastRef.current = 0;
        } else if (!fastRecordedThisVisitRef.current) {
          fastRecordedThisVisitRef.current = true;
          consecutiveFastRef.current += 1;
          fastQuestionsRef.current.add(current.id);
        }
      }
    }
    clearAutoAdvance();
    lastStepAdvanceAtRef.current = Date.now();
    setSubmitError('');
    setSpeedNudge(false);
    const next = Math.min(safeStep + 1, questions.length);
    pushEntry('survey', next);
    setDirection(1);
    setStep(next);
  }, [canAdvance, clearAutoAdvance, current, flushActiveTime, isIntro, isLast, questions.length, safeStep]);

  const handleSubmit = useCallback(async () => {
    if (submitInFlightRef.current || submitting || !canAdvance) return;
    clearAutoAdvance();
    flushActiveTime();
    const questionMs: Record<string, number> = {};
    let durationMs = 0;
    for (const [qid, ms] of Object.entries(questionMsRef.current)) {
      const cleanMs = Math.max(0, Math.round(ms));
      questionMs[qid] = cleanMs;
      durationMs += cleanMs;
    }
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
        telemetry: {
          durationMs,
          questionMs,
          fastCount: fastQuestionsRef.current.size,
          nudgeShownCount: nudgeShownCountRef.current,
        },
      });
      void trackLinkEvent('survey_complete');
      // This entry is now the finish screen's; the run's questions behind it are stale.
      markDone();
      if (res.coupon !== null || res.reward?.completed) {
        clearPendingSurveyRescue();
        clearReferrerCode();
        notifyRewardUpdated();
      }
      onFinished?.();
      setDone({
        responseId: res.responseId,
        coupon: res.coupon,
        reward: res.reward ?? null,
      });
    } catch (err) {
      const msg = isApiError(err, 'survey_closed')
        ? t('error.survey_closed')
        : isApiError(err, 'network')
          ? t('error.network')
          : t('survey.error');
      setSubmitError(msg);
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  }, [answers, canAdvance, clearAutoAdvance, flushActiveTime, onFinished, submitting, t]);

  const selectSingle = useCallback(
    (question: SurveyQuestion, optionValue: string) => {
      clearAutoAdvance();
      setSubmitError('');
      const nextAnswers: SurveyAnswers = { ...answers, [question.id]: optionValue };
      setAnswers(nextAnswers);

      const holdForNudge = evaluateChoicePace(question);

      const pickedOpt = question.options?.find((o) => o.value === optionValue);
      if (pickedOpt?.otherText) {
        window.requestAnimationFrame(() => otherInputRef.current?.focus());
        return;
      }

      const nextVisible = visibleQuestions(nextAnswers);
      const nextIsLast = qIndex >= nextVisible.length - 1;

      // If the gentle speed-read nudge is showing, hold auto-advance so the visitor sees it
      // and can confirm with Next (Next stays immediately enabled and never blocks).
      if (!nextIsLast && !holdForNudge) {
        const fromStep = safeStep;
        setAutoPending(true);
        autoAdvanceRef.current = window.setTimeout(() => {
          autoAdvanceRef.current = null;
          setAutoPending(false);
          if (stepRef.current !== fromStep || doneRef.current) return;
          lastStepAdvanceAtRef.current = Date.now();
          const next = Math.min(fromStep + 1, nextVisible.length);
          pushEntry('survey', next);
          setDirection(1);
          setStep(next);
        }, AUTO_ADVANCE_MS);
      }
    },
    [answers, clearAutoAdvance, evaluateChoicePace, qIndex, safeStep],
  );

  const toggleMulti = useCallback(
    (question: SurveyQuestion, opt: SurveyOption) => {
      setSubmitError('');
      evaluateChoicePace(question);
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
    },
    [evaluateChoicePace],
  );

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
    if (done !== null || submitting || (!isIntro && !current)) return;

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
        if (current && (current.kind === 'single' || current.kind === 'multi') && current.options) {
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
        // A focused button (an answer, Back, Next) answers Enter itself.
        if (target?.closest('[data-survey-nav], .sflow__option')) return;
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
  }, [canAdvance, current, done, goBack, goNext, handleSubmit, isIntro, isLast, safeStep, selectSingle, submitting, toggleMulti]);

  // Coming back to the last question with text already typed: size the box to it.
  const currentId = current?.id;
  useEffect(() => {
    growToFit(noteRef.current);
  }, [currentId]);

  // Active per-question reading timer: pauses while the browser tab is hidden and accumulates across revisits.
  // On animated step transitions (step > 0), wait briefly for DepthStage zoom-in to settle so transition time
  // does not get counted as reading time.
  useEffect(() => {
    if (done !== null || !currentId) {
      flushActiveTime();
      activeStartRef.current = null;
      activeQuestionIdRef.current = null;
      return;
    }

    activeQuestionIdRef.current = currentId;
    visitElapsedRef.current = 0;
    fastRecordedThisVisitRef.current = false;
    nudgeActiveThisStepRef.current = false;
    setSpeedNudge(false);

    let settleTimer: number | null = null;
    const graceMs = stepRef.current > 0 && !reduced ? STEP_SETTLE_GRACE_MS : 0;

    if (document.visibilityState === 'visible') {
      if (graceMs > 0) {
        activeStartRef.current = null;
        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          if (document.visibilityState === 'visible' && activeQuestionIdRef.current === currentId) {
            activeStartRef.current = nowPerfMs();
          }
        }, graceMs);
      } else {
        activeStartRef.current = nowPerfMs();
      }
    } else {
      activeStartRef.current = null;
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (settleTimer !== null) {
          window.clearTimeout(settleTimer);
          settleTimer = null;
        }
        flushActiveTime();
        activeStartRef.current = null;
      } else if (settleTimer === null) {
        activeStartRef.current = nowPerfMs();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      flushActiveTime();
      activeStartRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentId, done, flushActiveTime, reduced]);

  if (done !== null) {
    return (
      <FinishStage finished>
        <SurveyDone
          responseId={done.responseId}
          initialCoupon={done.coupon}
          initialReward={done.reward}
          onExit={onDoneExit}
        />
      </FinishStage>
    );
  }

  if (!isIntro && !current) {
    return (
      <FinishStage finished={false}>
        <div className="sflow" />
      </FinishStage>
    );
  }

  const activeKey = isIntro ? '__intro__' : current!.id;
  const progress = isIntro ? 0 : questions.length > 0 ? (qIndex + 1) / questions.length : 1;
  const progressLabel = isIntro ? t('survey.intro.heading') : t('survey.progress', { current: qIndex + 1, total: questions.length });
  const headingId = `${headingPrefix}-${activeKey}`;
  const currentSingle = current && typeof answers[current.id] === 'string' ? (answers[current.id] as string) : '';
  const currentMulti = current && Array.isArray(answers[current.id]) ? (answers[current.id] as string[]) : [];
  // Answers already picked when a question arrives (coming back to it) show their tick at rest
  // instead of replaying it; only a fresh tap animates.
  if (current && arrivalRef.current?.id !== current.id) {
    arrivalRef.current = { id: current.id, picked: new Set(currentSingle ? [currentSingle] : currentMulti) };
  }
  const pickedOnArrival = arrivalRef.current?.picked ?? new Set<string>();
  const currentText = current && typeof answers[current.id] === 'string' ? (answers[current.id] as string) : '';
  const currentOtherRaw = current ? answers[otherAnswerKey(current.id)] : undefined;
  const currentOtherText = typeof currentOtherRaw === 'string' ? currentOtherRaw : '';
  const maxLen = current?.maxLength ?? 300;
  const canGoBack = safeStep > 0 || Boolean(onBack);

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      if (!canAdvance || submitting) return;
      if (isLast) void handleSubmit();
      else goNext();
    }
  };

  const hasSelection = current ? (current.kind === 'multi' ? currentMulti.length > 0 : answered) : false;
  const showSkipStyle = !isIntro && !isLast && Boolean(current && !current.required) && !hasSelection;
  const singleOtherPicked = Boolean(
    current && current.kind === 'single' && current.options?.find((o) => o.value === currentSingle)?.otherText,
  );
  // Single-choice questions move on by themselves, so the button only shows when it has a job:
  // the intro screen, the last step, an "other" answer that needs typing, or an answer kept from before.
  const showPrimary =
    isIntro || current!.kind !== 'single' || isLast || singleOtherPicked || (Boolean(currentSingle) && !autoPending);

  const renderOption = (question: SurveyQuestion, opt: SurveyOption, selected: boolean, onPick: () => void): ReactNode => {
    const multi = question.kind === 'multi';
    return (
      <m.div
        key={opt.value}
        className="sflow__option-item"
        data-selected={selected || undefined}
        // No fade of its own: the answers travel in with their question (DepthStage).
        initial={false}
      >
        <button
          type="button"
          role={multi ? 'checkbox' : 'radio'}
          aria-checked={selected}
          data-selected={selected || undefined}
          className={multi ? 'sflow__option u-pop' : 'sflow__option sflow__option--single u-pop'}
          onClick={onPick}
        >
          <span className="sflow__opt-body">
            <span className="sflow__opt-label">{keepTogether(pick(opt.label, lang))}</span>
            {opt.sub && !(selected && opt.otherText) ? (
              <span className="sflow__opt-sub">{keepTogether(pick(opt.sub, lang))}</span>
            ) : null}
          </span>
          <span className={multi ? 'sflow__mark sflow__mark--box' : 'sflow__mark'} aria-hidden="true">
            {selected ? (
              <m.span
                className="sflow__mark-icon"
                initial={reduced || pickedOnArrival.has(opt.value) ? false : { opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={reduced ? { duration: 0 } : spring.hover}
              >
                <Icon name="check" size={multi ? 14 : 18} />
              </m.span>
            ) : null}
          </span>
        </button>
        <AnimatePresence initial={false}>
          {selected && opt.otherText ? (
            <m.div
              key="other"
              className="sflow__other-collapse"
              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={reduced ? { duration: dur.fade } : spring.settle}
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
                  enterKeyHint={isLast ? 'send' : 'next'}
                  onChange={(e) => updateOtherText(question, e.target.value)}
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
  };

  return (
    <FinishStage finished={false}>
      <section ref={sectionRef} className="sflow on-dark" aria-label={t('gate.kicker')}>
        <div className="sflow__top">
          {canGoBack ? (
            <button
              type="button"
              data-survey-nav="back"
              className="sflow__back u-pop"
              disabled={submitting}
              onClick={goBack}
            >
              <Icon name="chevron-left" />
              <span>{t('survey.back')}</span>
            </button>
          ) : null}
          <div
            className="sflow__track"
            role="progressbar"
            aria-valuenow={isIntro ? 0 : qIndex + 1}
            aria-valuemin={0}
            aria-valuemax={questions.length}
            aria-label={progressLabel}
            aria-valuetext={progressLabel}
          >
            <m.div
              className="sflow__fill"
              initial={false}
              animate={{ scaleX: progress }}
              transition={reduced ? { duration: 0 } : spring.settle}
            />
          </div>
        </div>

        <div className="sflow__stage">
          <DepthStage screenKey={activeKey} direction={direction} strength="step" clipTop>
            {isIntro ? (
              <div className="sflow__card sflow__card--intro" aria-labelledby={headingId}>
                <div className="sflow__head">
                  <h2 id={headingId} className="sflow__prompt">
                    {t('survey.intro.heading')}
                  </h2>
                </div>
                <div className="sflow__intro-body">
                  <p>{t('survey.intro.p1')}</p>
                  <p>{t('survey.intro.p2')}</p>
                  <p>{t('survey.intro.p3')}</p>
                </div>
              </div>
            ) : current ? (
              <div className="sflow__card">
                <div className="sflow__head">
                  <h2 id={headingId} className="sflow__prompt">
                    {keepTogether(pick(current.prompt, lang))}
                  </h2>
                  {current.hint ? <p className="sflow__hint">{keepTogether(pick(current.hint, lang))}</p> : null}
                  <AnimatePresence initial={false}>
                    {speedNudge ? (
                      <m.p
                        key="speed-nudge"
                        className="sflow__nudge"
                        role="status"
                        aria-live="polite"
                        initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        transition={reduced ? { duration: dur.fade } : { duration: dur.fade, ease: ease.settle }}
                      >
                        {lang === 'vi'
                          ? 'Đọc kỹ câu hỏi một chút trước khi chọn nha — câu trả lời thật giúp tụi mình chuẩn bị show chuẩn hơn.'
                          : 'Take a quick second to read before picking — thoughtful answers help us plan the show right.'}
                      </m.p>
                    ) : null}
                  </AnimatePresence>
                </div>

                {current.kind === 'single' && current.options ? (
                  <div className="sflow__options" role="radiogroup" aria-labelledby={headingId}>
                    {current.options.map((opt) =>
                      renderOption(current, opt, currentSingle === opt.value, () => selectSingle(current, opt.value)),
                    )}
                  </div>
                ) : null}

                {current.kind === 'multi' && current.options ? (
                  <div className="sflow__options" role="group" aria-labelledby={headingId}>
                    {current.options.map((opt) =>
                      renderOption(current, opt, currentMulti.includes(opt.value), () => toggleMulti(current, opt)),
                    )}
                  </div>
                ) : null}

                {current.kind === 'text' ? (
                  <div className="sflow__text-wrap">
                    <textarea
                      ref={noteRef}
                      rows={4}
                      className="sflow__textarea"
                      aria-labelledby={headingId}
                      value={currentText}
                      maxLength={maxLen}
                      placeholder={current.placeholder ? pick(current.placeholder, lang) : undefined}
                      onChange={(e) => {
                        updateText(current, e.target.value);
                        growToFit(e.currentTarget);
                      }}
                      onKeyDown={onTextareaKeyDown}
                    />
                    {currentText.length >= maxLen - 50 ? (
                      <span className="sflow__char-count" data-near={currentText.length >= maxLen - 10 || undefined}>
                        {currentText.length} / {maxLen}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </DepthStage>
        </div>

        {submitError ? (
          <div className="sflow__error" role="alert">
            <span>{submitError}</span>
            <button type="button" className="sflow__retry u-pop" disabled={submitting} onClick={() => void handleSubmit()}>
              {t('error.retry')}
            </button>
          </div>
        ) : null}

        {/* The main button belongs to its question and swaps with it at once, in its real state
            (a fade showed it grey for half a second). Reduced motion keeps a short fade. */}
        <AnimatePresence mode="wait" initial={false}>
          {showPrimary ? (
            <m.div
              key={activeKey}
              ref={barRef}
              className="sflow__actions"
              // The pinned bar flies as one piece (its fill with it), not just the button inside.
              data-depth-whole=""
              initial={reduced ? { opacity: 0 } : false}
              animate={{ opacity: 1, transition: { duration: reduced ? dur.fade : 0 } }}
              exit={{ opacity: 0, transition: { duration: reduced ? dur.exit : 0 } }}
            >
              {isLast ? (
                <button
                  type="button"
                  data-survey-nav="next"
                  className="sflow__btn sflow__btn--primary u-pop"
                  disabled={!canAdvance || submitting}
                  aria-busy={submitting || undefined}
                  onClick={() => void handleSubmit()}
                >
                  <span>{submitting ? t('survey.submitting') : t('survey.submit')}</span>
                  <Icon name="check" />
                </button>
              ) : (
                <button
                  type="button"
                  data-survey-nav="next"
                  className={`sflow__btn ${showSkipStyle ? 'sflow__btn--skip' : 'sflow__btn--primary'} u-pop`}
                  disabled={!canAdvance || submitting}
                  onClick={goNext}
                >
                  <span>{isIntro ? t('survey.intro.cta') : showSkipStyle ? t('survey.skip') : t('survey.next')}</span>
                  <Icon name="arrow-right" />
                </button>
              )}
            </m.div>
          ) : null}
        </AnimatePresence>
      </section>
    </FinishStage>
  );
}
