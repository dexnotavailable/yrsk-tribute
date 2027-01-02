import { Suspense, lazy, useEffect, useReducer, type ReactNode } from 'react';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import { Route, Switch as Routes, useLocation } from 'wouter';
import { LinkRedirectPage } from './pages/LinkRedirectPage';
import { ReferralRedirectPage } from './pages/ReferralRedirectPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { TeaserPage } from './teaser/TeaserPage';
import { SurveyPage } from './survey/SurveyPage';
import { PinGate } from './preview/PinGate';
import { EmergencyBanner } from './components/EmergencyBanner';
import { useDocumentLang } from './i18n';
import { ROUTES } from './data/event';
import { getSiteMode, useSiteMode } from './state/siteMode';
import { apiReady } from './api';

/*
  The full concert site (home poster, opening, log-in page, preview panel) is not part of the
  teaser, so it is a separate download. A visit that needs it (full mode, or a direct /login or
  /tickets link) fetches it before the first render (main.tsx waits on `appReady`), so those
  pages appear exactly as before, with no blank moment. Anything else that reaches one of them
  later shows nothing until it arrives.
*/
type FullSite = {
  Home: typeof import('./pages/Home').Home;
  LoginPage: typeof import('./pages/LoginPage').LoginPage;
  NotBuilt: typeof import('./pages/NotBuilt').NotBuilt;
  PreviewPanel: typeof import('./preview/PreviewPanel').PreviewPanel;
};
let fullSite: FullSite | null = null;
let fullSiteLoad: Promise<FullSite> | null = null;

function loadFullSite(): Promise<FullSite> {
  fullSiteLoad ??= Promise.all([
    import('./pages/Home'),
    import('./pages/LoginPage'),
    import('./pages/NotBuilt'),
    import('./preview/PreviewPanel'),
  ]).then(([home, login, notBuilt, panel]) => {
    fullSite = { Home: home.Home, LoginPage: login.LoginPage, NotBuilt: notBuilt.NotBuilt, PreviewPanel: panel.PreviewPanel };
    return fullSite;
  });
  return fullSiteLoad;
}

function needsFullSiteAtStart(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return getSiteMode() === 'full' || path === ROUTES.login || path === ROUTES.tickets;
}

/**
  Resolves when everything the first screen needs has loaded. The full site is fetched only once
  the backend can answer (`apiReady`), because some of its files use `api` as they load.
*/
export const appReady: Promise<unknown> = needsFullSiteAtStart() ? apiReady.then(loadFullSite) : Promise.resolve();

function Full({ render }: { render: (site: FullSite) => ReactNode }) {
  const [, loaded] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!fullSite) void loadFullSite().then(loaded);
  }, []);
  return fullSite ? <>{render(fullSite)}</> : null;
}

// Booking and Staff consoles load lazily so the public landing page stays light.
const BookingPage = lazy(() => import('./booking/BookingPage'));
const StaffApp = lazy(() => import('./staff/StaffApp'));

function StaffFallback() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        background: '#111113',
        color: '#a1a1aa',
        display: 'grid',
        placeItems: 'center',
        fontFamily: 'ui-monospace, Consolas, monospace',
        fontSize: '14px',
        letterSpacing: '0.12em',
      }}
    >
      BOOTING STAFF CONSOLE…
    </div>
  );
}

function setHeadMeta(name: string, content: string) {
  let meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.appendChild(meta);
  }
  if (meta.getAttribute('content') !== content) {
    meta.setAttribute('content', content);
  }
}

export function App() {
  useDocumentLang();
  const siteMode = useSiteMode();
  const [location] = useLocation();

  const isStaff = location === ROUTES.staff || location.startsWith(`${ROUTES.staff}/`);
  const isTeaserRoute =
    (siteMode === 'teaser' && location === ROUTES.home) ||
    location === ROUTES.teaser;
  const isDarkRoute =
    isStaff ||
    location === ROUTES.survey ||
    location.startsWith('/p/') ||
    location.startsWith('/r/');
  const isPureSurface = isDarkRoute || isTeaserRoute;

  useEffect(() => {
    const scheme = isDarkRoute ? 'dark' : 'only light';
    document.documentElement.dataset.colorScheme = isDarkRoute ? 'dark' : 'light';
    setHeadMeta('color-scheme', scheme);
    setHeadMeta('supported-color-schemes', scheme);
    setHeadMeta('theme-color', isDarkRoute ? '#191B20' : isTeaserRoute ? '#f4f6f7' : '#ffffff');
    // Clear any inline boot-script ground overrides so CSS rules stay authoritative across routes.
    document.documentElement.style.removeProperty('background');
    document.documentElement.style.removeProperty('color');
    document.body.style.removeProperty('background');
    document.body.style.removeProperty('color');
  }, [isDarkRoute, isTeaserRoute]);

  return (
    <PinGate>
      {/* `m` components + the small feature set keep the animation code light. */}
      {/* reducedMotion="user": people who asked their device for less motion get no movement, only fades. */}
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="user">
          {!isStaff ? <EmergencyBanner /> : null}
          <Routes>
            <Route path={ROUTES.home}>
              {siteMode === 'teaser' ? <TeaserPage /> : <Full render={(site) => <site.Home />} />}
            </Route>
            <Route path={ROUTES.teaser}>
              <TeaserPage />
            </Route>
            <Route path={ROUTES.survey} component={SurveyPage} />
            <Route path="/p/:code" component={LinkRedirectPage} />
            <Route path="/r/:code" component={ReferralRedirectPage} />
            <Route path={ROUTES.privacy} component={PrivacyPage} />
            <Route path={ROUTES.staff}>
              <Suspense fallback={<StaffFallback />}>
                <StaffApp />
              </Suspense>
            </Route>
            <Route path="/staff/:rest*">
              <Suspense fallback={<StaffFallback />}>
                <StaffApp />
              </Suspense>
            </Route>
            <Route path={ROUTES.booking}>
              <Suspense fallback={null}>
                <BookingPage />
              </Suspense>
            </Route>
            <Route path={ROUTES.tickets}>
              <Full render={(site) => <site.NotBuilt message="stub.tickets" />} />
            </Route>
            <Route path={ROUTES.login}>
              <Full render={(site) => <site.LoginPage />} />
            </Route>
            <Route>{siteMode === 'teaser' ? <TeaserPage /> : <Full render={(site) => <site.Home />} />}</Route>
          </Routes>
          {!isPureSurface ? <Full render={(site) => <site.PreviewPanel />} /> : null}
        </MotionConfig>
      </LazyMotion>
    </PinGate>
  );
}
