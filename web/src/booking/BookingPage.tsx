/*
  The booking page: the header, the dotted path, and one strip that slides
  sideways between the steps (log in, details, tier, seats, pay, done).

  - Only the leaving and the arriving panel are mounted. Forward, the new one
    comes in from the right; back, from the left. The leaving one is lifted out
    of the flow and made inert, so nothing jumps and nothing in it can be used.
  - After a slide, focus moves to the new step's heading, so screen readers
    say where you are and the keyboard carries on from there.
  - The phone's back button goes one step back: each step forward leaves a
    history entry (#buoc-3), and going back through it calls goTo() for the
    step before. From the first step, back leaves the page as usual.
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, m, useIsPresent, useReducedMotion, type Variants } from 'motion/react';
import { SiteHeader } from '../poster/SiteHeader';
import { PlaceholderLabel } from '../components/PlaceholderLabel';
import { LoadingLine } from '../components/LoadingLine';
import { isStandIn } from '../api';
import { useT, type MessageKey } from '../i18n';
import { spring } from '../motion/springs';
import { PATH, canGoTo, getBooking, goTo, startBooking, useBooking, type StepId } from './store';
import { runDemoFromUrl } from './demo';
import { FailureNote } from './FailureNote';
import { StepPath } from './StepPath';
import { LoginStep } from './steps/LoginStep';
import { DetailsStep } from './steps/DetailsStep';
import { TierStep } from './steps/TierStep';
import { SeatsStep } from './steps/SeatsStep';
import { PayStep } from './steps/PayStep';
import { DoneStep } from './steps/DoneStep';
import { SummaryBar } from './SummaryBar';
import './BookingPage.css';

/** The strip, left to right. */
const STRIP: readonly StepId[] = ['login', 'details', 'tier', 'seats', 'pay', 'done'];

/** Steps the phone's back button never walks back out of: an order is held or paid there. */
const NO_STEP_BACK: readonly StepId[] = ['pay', 'done'];

const slide: Variants = {
  enter: (dir: number) => ({ x: dir > 0 ? '104%' : '-104%' }),
  center: { x: 0 },
  exit: (dir: number) => ({ x: dir > 0 ? '-104%' : '104%' }),
};

function stepContent(step: StepId): ReactNode {
  switch (step) {
    case 'login':
      return <LoginStep active />;
    case 'details':
      return <DetailsStep active />;
    case 'tier':
      return <TierStep active />;
    case 'seats':
      return <SeatsStep active />;
    case 'pay':
      return <PayStep active />;
    case 'done':
      return <DoneStep active />;
  }
}

function stepLabel(step: StepId): MessageKey {
  return step === 'login' ? 'login.heading' : (`booking.step.${step}` as MessageKey);
}

type HistoryMark = { bk: number };

function depthOf(state: unknown): number {
  return state && typeof state === 'object' && typeof (state as HistoryMark).bk === 'number' ? (state as HistoryMark).bk : 0;
}

export default function BookingPage() {
  const t = useT();
  const booking = useBooking();
  const lessMotion = useReducedMotion() ?? false;
  const { step, loaded } = booking;

  useEffect(() => {
    document.getElementById('boot')?.remove();
    // A reload on #buoc-3 starts from where the store says, so the old mark goes.
    if (location.hash.startsWith('#buoc-')) history.replaceState(history.state, '', location.pathname + location.search);
    void startBooking().then(runDemoFromUrl);
  }, []);

  // Which way the strip moves, and how many real moves there have been (the first picture is not one).
  const [seen, setSeen] = useState({ step, loaded, dir: 1, moves: 0 });
  if (seen.step !== step || seen.loaded !== loaded) {
    const moved = seen.loaded && loaded && seen.step !== step;
    setSeen({
      step,
      loaded,
      dir: moved ? (STRIP.indexOf(step) > STRIP.indexOf(seen.step) ? 1 : -1) : seen.dir,
      moves: seen.moves + (moved ? 1 : 0),
    });
  }
  const { dir, moves } = seen;

  // Each move: back to the top at once, and a history entry when it went forward.
  const poppedBack = useRef(false);
  /** How many history entries this page has added below the one we are on. */
  const depth = useRef(0);
  useLayoutEffect(() => {
    if (moves === 0) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (dir > 0 && !poppedBack.current) {
      const at = PATH.indexOf(getBooking().step);
      depth.current = depthOf(history.state) + 1;
      history.pushState({ ...history.state, bk: depth.current }, '', `#buoc-${at + 1}`);
    }
    poppedBack.current = false;
  }, [moves, dir]);

  // The phone's back button: one step back, or off the page when there is no step before.
  useEffect(() => {
    const here = location.pathname;
    depth.current = depthOf(history.state);
    const onPop = (event: PopStateEvent) => {
      if (location.pathname !== here) return; // the router is leaving this page: not ours
      const was = depth.current;
      depth.current = depthOf(event.state);
      if (depth.current > was) return; // the browser's forward button: leave the step as it is
      const now = getBooking();
      const at = PATH.indexOf(now.step);
      const before = at > 0 ? PATH[at - 1] : undefined;
      if (before && !NO_STEP_BACK.includes(now.step) && canGoTo(before, now)) {
        poppedBack.current = true;
        if (goTo(before)) return;
        poppedBack.current = false;
      }
      // Nothing to step back to: leave, skipping the entries this page added.
      history.go(-(depth.current + 1));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Once the step scrolls under the path, a line appears beneath it.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const check = () => setScrolled(window.scrollY > 4);
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);

  const starting = !loaded || booking.busy === 'start';
  const startFailed = !starting && booking.failure?.during === 'start';

  return (
    <>
      <SiteHeader arrival="none" play variant="page" />
      <div className="bk" data-standin={isStandIn || undefined}>
        <div className="bk__top" data-scrolled={scrolled || undefined}>
          <StepPath ready={!starting && !startFailed} />
          {isStandIn ? (
            <div className="bk__standin">
              <PlaceholderLabel kind="standin" />
            </div>
          ) : null}
        </div>

        <main className="bk__stage" id="booking" data-step={starting ? 'loading' : step}>
          {starting ? (
            <div className="bk__wait">
              <LoadingLine text={t('booking.loading')} />
            </div>
          ) : startFailed ? (
            <div className="bk__wait">
              <FailureNote during={['start']} onRetry={() => void startBooking()} className="bk__start-failed" />
            </div>
          ) : (
            <AnimatePresence initial={false} custom={dir}>
              <Panel key={step} step={step} dir={dir} arrive={moves > 0} lessMotion={lessMotion} label={t(stepLabel(step))}>
                {stepContent(step)}
              </Panel>
            </AnimatePresence>
          )}
        </main>
      </div>
      <SummaryBar />
    </>
  );
}

type PanelProps = {
  step: StepId;
  dir: number;
  /** True when this panel came in by a move, not as the first picture. */
  arrive: boolean;
  lessMotion: boolean;
  /** Used until the step's own heading is found. */
  label: string;
  children: ReactNode;
};

function Panel({ step, dir, arrive, lessMotion, label, children }: PanelProps) {
  const isPresent = useIsPresent();
  const ref = useRef<HTMLElement>(null);
  const [headingId, setHeadingId] = useState<string | null>(null);

  const findHeading = (): HTMLElement | null => {
    const heading = ref.current?.querySelector<HTMLElement>('h1, h2');
    if (!heading) return null;
    if (!heading.id) heading.id = `bk-${step}-heading`;
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    return heading;
  };

  // Name the section after the step's own heading, whatever the step renders.
  useLayoutEffect(() => {
    const heading = findHeading();
    if (heading) setHeadingId(heading.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusHeading = () => {
    if (!arrive || !ref.current || ref.current.hasAttribute('inert')) return;
    const target = findHeading() ?? ref.current;
    target.focus({ preventScroll: true });
  };

  // With less motion there is no slide to wait for.
  useEffect(() => {
    if (lessMotion) focusHeading();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <m.section
      ref={ref}
      className={isPresent ? 'bk-panel' : 'bk-panel bk-panel--leaving'}
      data-panel={step}
      aria-labelledby={headingId ?? undefined}
      aria-label={headingId ? undefined : label}
      tabIndex={-1}
      inert={!isPresent}
      custom={dir}
      variants={slide}
      initial={lessMotion ? false : 'enter'}
      animate="center"
      exit={lessMotion ? { opacity: 0, transition: { duration: 0 } } : 'exit'}
      transition={spring.slide}
      onAnimationComplete={(definition) => {
        if (definition === 'center') focusHeading();
      }}
    >
      {children}
    </m.section>
  );
}
