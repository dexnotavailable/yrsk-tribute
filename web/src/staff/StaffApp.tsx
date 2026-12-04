import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './pixel.css';

import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { api, isApiError, isStandIn, setStandInRole, type Role } from '../api';
import { logOut, refreshSession, setPreviewSession, useSession } from '../state/session';
import { OAuthButtons } from '../teaser/OAuthButtons';
import { AccountsTab } from './AccountsTab';
import { HqTab } from './HqTab';
import { LinksTab } from './LinksTab';
import { OrdersDoorTab } from './OrdersDoorTab';
import { PaymentsTab } from './PaymentsTab';
import { SurveyTab } from './SurveyTab';

type StaffRole = 'admin' | 'marketing' | 'door';

function isStaffRole(role: Role): role is StaffRole {
  return role === 'admin' || role === 'marketing' || role === 'door';
}

function roleBadgeClass(role: Role): string {
  switch (role) {
    case 'admin':
      return 'px-badge--amber';
    case 'marketing':
      return 'px-badge--sky';
    case 'door':
      return 'px-badge--emerald';
    default:
      return 'px-badge--crimson';
  }
}

function loginErrorText(err: unknown): string {
  if (isApiError(err)) {
    switch (err.code) {
      case 'wrong_login':
        return 'Incorrect email or password.';
      case 'confirm_email':
        return 'This email must be confirmed before signing in.';
      case 'too_many_attempts':
        return 'Too many login attempts. Wait a moment and try again.';
      case 'network':
        return 'Cannot reach the authentication server. Check your connection.';
      case 'bad_request':
        return err.message || 'Check your email and password format.';
      default:
        return `${err.code}: ${err.message}`;
    }
  }
  return err instanceof Error ? err.message : 'Sign-in failed.';
}

function PixelBrandMark() {
  return (
    <div className="px-brand__icon" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <rect x="2" y="2" width="3" height="12" fill="#5cc8ff" />
        <rect x="6" y="6" width="3" height="3" fill="#ffd166" />
        <rect x="9" y="3" width="3" height="3" fill="#34e89e" />
        <rect x="9" y="10" width="3" height="4" fill="#b388ff" />
        <rect x="12" y="2" width="2" height="2" fill="#ffd166" />
      </svg>
    </div>
  );
}

type RoleLockCardProps = {
  route: string;
  currentRole: StaffRole;
  allowedRoles: readonly StaffRole[];
  onGoHome: () => void;
};

function RoleLockCard({ route, currentRole, allowedRoles, onGoHome }: RoleLockCardProps) {
  return (
    <div className="px-panel px-panel--accent-crimson" style={{ maxWidth: '580px', margin: '18px auto', width: '100%' }}>
      <div className="px-section-head">
        <div>
          <div className="px-section-title px-crimson">
            <span className="px-led px-led--crimson" />
            CLEARANCE LOCKED // {route.toUpperCase()}
          </div>
          <div className="px-section-sub">This console module is restricted to authorized roles.</div>
        </div>
        <span className={`px-badge ${roleBadgeClass(currentRole)}`}>CURRENT: {currentRole}</span>
      </div>

      <p className="px-dim" style={{ marginBottom: '14px' }}>
        Required clearance:{' '}
        <strong style={{ color: 'var(--px-text)' }}>{allowedRoles.map((r) => r.toUpperCase()).join(' or ')}</strong>.
        No restricted requests were sent.
      </p>

      <button type="button" className="px-btn px-btn--sky" onClick={onGoHome}>
        ← RETURN TO HQ
      </button>
    </div>
  );
}

const DEV_SWITCH_ROLES: readonly { role: Role; short: string }[] = [
  { role: 'admin', short: 'ADMIN' },
  { role: 'marketing', short: 'MKTG' },
  { role: 'door', short: 'DOOR' },
  { role: 'buyer', short: 'BUYER' },
];

type NavTabDef = {
  id: string;
  index: string;
  label: string;
  href: (role: StaffRole) => string;
  match: (path: string) => boolean;
  allowed: readonly StaffRole[];
};

const NAV_TABS: readonly NavTabDef[] = [
  {
    id: 'hq',
    index: '01',
    label: 'HQ',
    href: () => '/staff',
    match: (path) => path === '/staff',
    allowed: ['admin', 'marketing', 'door'],
  },
  {
    id: 'links',
    index: '02',
    label: 'LINKS',
    href: () => '/staff/links',
    match: (path) => path === '/staff/links',
    allowed: ['marketing', 'admin'],
  },
  {
    id: 'survey',
    index: '03',
    label: 'SURVEY',
    href: () => '/staff/survey',
    match: (path) => path === '/staff/survey',
    allowed: ['marketing', 'admin'],
  },
  {
    id: 'payments',
    index: '04',
    label: 'FINANCE',
    href: () => '/staff/payments',
    match: (path) => path === '/staff/payments',
    allowed: ['admin'],
  },
  {
    id: 'orders-door',
    index: '05',
    label: 'ORDERS & DOOR',
    href: (role) => (role === 'admin' ? '/staff/orders' : '/staff/door'),
    match: (path) => path === '/staff/orders' || path === '/staff/door',
    allowed: ['admin', 'door'],
  },
  {
    id: 'accounts',
    index: '06',
    label: 'ACCOUNTS',
    href: () => '/staff/accounts',
    match: (path) => path === '/staff/accounts',
    allowed: ['admin'],
  },
];

export function StaffApp() {
  const session = useSession();
  const [location, setLocation] = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    document.getElementById('boot')?.remove();
    const prevTitle = document.title;
    document.title = 'Kodomare // Staff Console';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const handleDevRole = async (role: Role) => {
    setAuthError(null);
    setPreviewSession(null);
    setStandInRole(role);
    await refreshSession();
  };

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await api.login({ email: email.trim(), password });
      setPreviewSession(null);
      await refreshSession();
    } catch (err) {
      setAuthError(loginErrorText(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setPreviewSession(null);
    await logOut();
  };

  // 1. Session handshake
  if (!session.ready) {
    return (
      <div className="px-root">
        <div className="px-gate-wrap">
          <div className="px-gate" style={{ textAlign: 'center', alignItems: 'center' }}>
            <PixelBrandMark />
            <div className="px-gate__title">KODOMARE // STAFF CONSOLE</div>
            <div className="px-status-chip">
              <span className="px-led px-led--sky" />
              AUTHENTICATING SESSION…
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Not logged in -> Pixel Terminal Login Gate
  if (!session.user) {
    const redirectPath = typeof window !== 'undefined' ? window.location.pathname : '/staff';
    return (
      <div className="px-root">
        <div className="px-gate-wrap">
          <div className="px-gate">
            <div className="px-gate__head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <PixelBrandMark />
                <div>
                  <div className="px-gate__title">KODOMARE // STAFF CONSOLE</div>
                  <div className="px-gate__sub">Authorized ops access · English terminal</div>
                </div>
              </div>
              <span className="px-status-chip">
                <span className={`px-led ${isStandIn ? 'px-led--amber' : 'px-led--emerald'}`} />
                {isStandIn ? 'STAND-IN' : 'LIVE'}
              </span>
            </div>

            {authError && (
              <div className="px-alert px-alert--crimson" role="alert">
                <span>{authError}</span>
              </div>
            )}

            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              onSubmit={(e) => void handleEmailLogin(e)}
            >
              <div className="px-field">
                <label className="px-field__label" htmlFor="px-staff-email">
                  STAFF EMAIL
                </label>
                <input
                  id="px-staff-email"
                  type="email"
                  className="px-input"
                  autoComplete="email"
                  placeholder="coordinator@kodomare.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="px-field">
                <label className="px-field__label" htmlFor="px-staff-password">
                  PASSWORD
                </label>
                <input
                  id="px-staff-password"
                  type="password"
                  className="px-input"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="px-btn px-btn--sky px-btn--lg" disabled={authBusy}>
                {authBusy ? 'SIGNING IN…' : 'ENTER CONSOLE'}
              </button>
            </form>

            <div className="px-divider-label">OR SIGN IN WITH</div>

            <div className="px-oauth-wrap">
              <OAuthButtons
                theme="dark"
                langOverride="en"
                redirectPath={redirectPath}
                onError={(msg) => setAuthError(msg || null)}
              />
            </div>

            {isStandIn && (
              <div className="px-dev-box">
                <div className="px-dev-box__title">
                  <span className="px-led px-led--amber" />
                  DEV QUICK LOGIN (STAND-IN SANDBOX)
                </div>
                <div className="px-dev-box__grid">
                  <button
                    type="button"
                    className="px-btn px-btn--amber px-btn--sm"
                    onClick={() => void handleDevRole('admin')}
                  >
                    ADMIN
                  </button>
                  <button
                    type="button"
                    className="px-btn px-btn--sky px-btn--sm"
                    onClick={() => void handleDevRole('marketing')}
                  >
                    MARKETING
                  </button>
                  <button
                    type="button"
                    className="px-btn px-btn--emerald px-btn--sm"
                    onClick={() => void handleDevRole('door')}
                  >
                    DOOR
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
              <Link href="/" className="px-dim" style={{ textDecoration: 'underline' }}>
                ← Return to public site
              </Link>
              <span className="px-muted px-pixel" style={{ fontSize: '10.5px' }}>
                YRSK · HANOI 2027
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. Logged in as buyer or non-staff role -> Access Denied Card
  if (!isStaffRole(session.user.role)) {
    return (
      <div className="px-root">
        <div className="px-gate-wrap">
          <div className="px-gate px-gate--denied">
            <div className="px-gate__head">
              <div>
                <div className="px-gate__title px-crimson">ACCESS DENIED // STAFF ROLE REQUIRED</div>
                <div className="px-gate__sub">
                  This console requires admin, marketing, or door clearance.
                </div>
              </div>
              <span className="px-badge px-badge--crimson">{session.user.role}</span>
            </div>

            <div
              style={{
                background: 'var(--px-well)',
                border: '2px solid var(--px-border)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div className="px-muted px-pixel" style={{ fontSize: '10.5px' }}>
                SIGNED IN ACCOUNT
              </div>
              <div style={{ fontWeight: 700 }}>{session.user.email}</div>
              <div className="px-dim" style={{ fontSize: '12px' }}>
                Role: <span className="px-crimson">{session.user.role.toUpperCase()}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="px-btn px-btn--crimson" onClick={() => void handleLogout()}>
                SIGN OUT
              </button>
              <Link href="/" className="px-btn px-btn--ghost">
                ← PUBLIC SITE
              </Link>
            </div>

            {isStandIn && (
              <div className="px-dev-box">
                <div className="px-dev-box__title">
                  <span className="px-led px-led--amber" />
                  DEV ROLE SWITCHER (STAND-IN)
                </div>
                <div className="px-dev-box__grid">
                  <button
                    type="button"
                    className="px-btn px-btn--amber px-btn--sm"
                    onClick={() => void handleDevRole('admin')}
                  >
                    ADMIN
                  </button>
                  <button
                    type="button"
                    className="px-btn px-btn--sky px-btn--sm"
                    onClick={() => void handleDevRole('marketing')}
                  >
                    MARKETING
                  </button>
                  <button
                    type="button"
                    className="px-btn px-btn--emerald px-btn--sm"
                    onClick={() => void handleDevRole('door')}
                  >
                    DOOR
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. Authenticated Staff Console
  const role: StaffRole = session.user.role;
  const currentUserId = session.user.id;
  const normalizedPath = location.replace(/\/+$/, '') || '/staff';
  const visibleTabs = NAV_TABS.filter((tab) => tab.allowed.includes(role));

  const renderRouteBody = () => {
    if (normalizedPath === '/staff') {
      return <HqTab role={role} onNavigate={setLocation} />;
    }
    if (normalizedPath === '/staff/links') {
      if (role === 'marketing' || role === 'admin') return <LinksTab />;
      return (
        <RoleLockCard
          route="/staff/links"
          currentRole={role}
          allowedRoles={['marketing', 'admin']}
          onGoHome={() => setLocation('/staff')}
        />
      );
    }
    if (normalizedPath === '/staff/survey') {
      if (role === 'marketing' || role === 'admin') return <SurveyTab />;
      return (
        <RoleLockCard
          route="/staff/survey"
          currentRole={role}
          allowedRoles={['marketing', 'admin']}
          onGoHome={() => setLocation('/staff')}
        />
      );
    }
    if (normalizedPath === '/staff/payments') {
      if (role === 'admin') return <PaymentsTab />;
      return (
        <RoleLockCard
          route="/staff/payments"
          currentRole={role}
          allowedRoles={['admin']}
          onGoHome={() => setLocation('/staff')}
        />
      );
    }
    if (normalizedPath === '/staff/orders') {
      if (role === 'admin') {
        return <OrdersDoorTab mode="orders" role={role} onNavigate={setLocation} />;
      }
      return (
        <RoleLockCard
          route="/staff/orders"
          currentRole={role}
          allowedRoles={['admin']}
          onGoHome={() => setLocation(role === 'door' ? '/staff/door' : '/staff')}
        />
      );
    }
    if (normalizedPath === '/staff/door') {
      if (role === 'door' || role === 'admin') {
        return <OrdersDoorTab mode="door" role={role} onNavigate={setLocation} />;
      }
      return (
        <RoleLockCard
          route="/staff/door"
          currentRole={role}
          allowedRoles={['door', 'admin']}
          onGoHome={() => setLocation('/staff')}
        />
      );
    }
    if (normalizedPath === '/staff/accounts') {
      if (role === 'admin') {
        return <AccountsTab currentUserId={currentUserId} />;
      }
      return (
        <RoleLockCard
          route="/staff/accounts"
          currentRole={role}
          allowedRoles={['admin']}
          onGoHome={() => setLocation('/staff')}
        />
      );
    }
    return (
      <div className="px-panel px-panel--accent-amber" style={{ maxWidth: '520px', margin: '18px auto', width: '100%' }}>
        <div className="px-section-head">
          <div className="px-section-title px-amber">UNKNOWN MODULE // {normalizedPath}</div>
        </div>
        <p className="px-dim" style={{ marginBottom: '14px' }}>
          That staff console address does not match any active module.
        </p>
        <button type="button" className="px-btn px-btn--sky" onClick={() => setLocation('/staff')}>
          ← RETURN TO HQ
        </button>
      </div>
    );
  };

  return (
    <div className="px-root">
      <div className="px-shell">
        <header className="px-topbar">
          <div className="px-topbar__inner">
            <div className="px-brand">
              <PixelBrandMark />
              <div>
                <div className="px-brand__title">
                  KODOMARE <span className="px-brand__slash">//</span> OPS
                </div>
              </div>
              <span className="px-status-chip">
                <span className={`px-led ${isStandIn ? 'px-led--amber' : 'px-led--emerald'}`} />
                {isStandIn ? 'STAND-IN' : 'ONLINE'}
              </span>
            </div>

            <div className="px-topbar__right">
              <div className="px-user-pill" title={`${session.user.email} · ${role}`}>
                <span className="px-user-pill__email">{session.user.email}</span>
                <span>·</span>
                <span className={`px-badge ${roleBadgeClass(role)}`}>{role}</span>
              </div>

              {isStandIn && (
                <div className="px-role-switcher" role="group" aria-label="Dev stand-in role switcher">
                  <span className="px-role-switcher__tag">DEV</span>
                  {DEV_SWITCH_ROLES.map((item) => (
                    <button
                      key={item.role}
                      type="button"
                      className={`px-role-switcher__btn ${
                        role === item.role ? 'px-role-switcher__btn--active' : ''
                      }`}
                      onClick={() => void handleDevRole(item.role)}
                    >
                      {item.short}
                    </button>
                  ))}
                </div>
              )}

              <Link href="/" className="px-btn px-btn--sm px-btn--ghost">
                SITE ↗
              </Link>

              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                onClick={() => void handleLogout()}
              >
                LOGOUT
              </button>
            </div>
          </div>

          <nav className="px-nav" aria-label="Staff console sections">
            <div className="px-nav__inner">
              {visibleTabs.map((tab) => {
                const active = tab.match(normalizedPath);
                const dest = tab.href(role);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`px-nav__tab ${active ? 'px-nav__tab--active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setLocation(dest)}
                  >
                    <span className="px-nav__index">{tab.index}</span>
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        <main className="px-main">{renderRouteBody()}</main>
      </div>
    </div>
  );
}

export default StaffApp;
