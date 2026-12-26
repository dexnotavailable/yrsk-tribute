/*
  /dang-nhap: the log-in slip on its own page. The same slip as the booking
  page's first step. Already logged in: the same panel with the account name,
  log out, and the way to booking.
*/
import { useLayoutEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { SiteHeader } from '../poster/SiteHeader';
import { Button } from '../components/Button';
import { LoginSlip } from '../booking/steps/LoginStep';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { logOut, useSession } from '../state/session';
import './LoginPage.css';

export function LoginPage() {
  const t = useT();
  const session = useSession();
  const [, navigate] = useLocation();
  const [leaving, setLeaving] = useState(false);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('boot')?.remove();
  }, []);

  return (
    <>
      <SiteHeader arrival="none" play variant="page" />
      <main className="login-page">
        {session.user && !leaving ? (
          <div className="slip login-page__account">
            <p className="login-page__as">{t('login.signed_in')}</p>
            <h1 className="login-page__name">{session.user.displayName}</h1>
            <div className="login-page__actions">
              <Button tone="marker" size="lg" href={ROUTES.booking}>
                {t('poster.book')}
              </Button>
              <Button tone="paper" onClick={() => void logOut()}>
                {t('login.logout')}
              </Button>
            </div>
          </div>
        ) : (
          <LoginSlip
            level={1}
            onDone={() => {
              setLeaving(true); // keep the slip on screen until the page changes
              navigate(ROUTES.home);
            }}
          />
        )}
      </main>
    </>
  );
}
