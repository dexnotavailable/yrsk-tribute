import { Suspense, lazy } from 'react';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import { Route, Switch as Routes } from 'wouter';
import { Home } from './pages/Home';
import { NotBuilt } from './pages/NotBuilt';
import { LoginPage } from './pages/LoginPage';
import { PreviewPanel } from './preview/PreviewPanel';
import { useDocumentLang } from './i18n';
import { ROUTES } from './data/event';

// Booking loads only when someone goes there, so the front page stays light.
const BookingPage = lazy(() => import('./booking/BookingPage'));

export function App() {
  useDocumentLang();
  return (
    // `m` components + the small feature set keep the animation code light.
    // reducedMotion="user": people who asked their device for less motion get no movement, only fades.
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <Routes>
          <Route path={ROUTES.home} component={Home} />
          <Route path={ROUTES.booking}>
            <Suspense fallback={null}>
              <BookingPage />
            </Suspense>
          </Route>
          <Route path={ROUTES.tickets}>
            <NotBuilt message="stub.tickets" />
          </Route>
          <Route path={ROUTES.login} component={LoginPage} />
          <Route component={Home} />
        </Routes>
        <PreviewPanel />
      </MotionConfig>
    </LazyMotion>
  );
}
