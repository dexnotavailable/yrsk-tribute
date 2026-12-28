import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './pixel.css';

import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { api, isApiError, isStandIn, setStandInRole, type Role } from '../api';
import { logOut, refreshSession, setPreviewSession, useSession } from '../state/session';
import { OAuthButtons } from '../teaser/OAuthButtons';
import { AccountsTab } from './AccountsTab';
import { HelpTip } from './HelpTip';
import { HqTab } from './HqTab';
import { StaffLangSwitch, staffRoleHelp, staffRoleLabel, useStaffCopy, useStaffLang, type StaffLang } from './i18n';
import { LinksTab } from './LinksTab';
import { OrdersDoorTab } from './OrdersDoorTab';
import { PaymentsTab } from './PaymentsTab';
import { SurveyTab } from './SurveyTab';
import { useSiteMode } from '../state/siteMode';

const ProjectionTab = lazy(() => import('./projection/ProjectionTab'));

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

function loginErrorText(err: unknown, lang: StaffLang): string {
  const vi = lang === 'vi';
  if (isApiError(err)) {
    switch (err.code) {
      case 'wrong_login':
        return vi ? 'Email hoặc mật khẩu không đúng.' : 'Incorrect email or password.';
      case 'confirm_email':
        return vi
          ? 'Email này cần được xác nhận trước khi đăng nhập.'
          : 'This email must be confirmed before signing in.';
      case 'too_many_attempts':
        return vi
          ? 'Đăng nhập sai quá nhiều lần. Vui lòng chờ một lát rồi thử lại.'
          : 'Too many login attempts. Wait a moment and try again.';
      case 'network':
        return vi
          ? 'Không thể kết nối tới máy chủ xác thực. Kiểm tra lại mạng nhé.'
          : 'Cannot reach the authentication server. Check your connection.';
      case 'bad_request':
        return err.message || (vi ? 'Kiểm tra lại định dạng email và mật khẩu.' : 'Check your email and password format.');
      default:
        return `${err.code}: ${err.message}`;
    }
  }
  return err instanceof Error ? err.message : vi ? 'Đăng nhập thất bại.' : 'Sign-in failed.';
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
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const currentHelp = staffRoleHelp(currentRole);
  return (
    <div className="px-panel px-panel--accent-crimson" style={{ maxWidth: '580px', margin: '18px auto', width: '100%' }}>
      <div className="px-section-head">
        <div>
          <div className="px-section-title px-crimson">
            <span className="px-led px-led--crimson" />
            <HelpTip
              cue
              en="This tab is locked for your current role so sensitive tools (like bank finance or account editing) stay protected. Ask an Admin to update your role in 06 Accounts if you need access."
              vi="Mục này đang khóa với vai trò hiện tại để bảo vệ các công cụ nhạy cảm (như tài chính hay quản lý tài khoản). Nhờ Admin đổi vai trò ở mục 06 Tài khoản nếu bạn cần truy cập."
            >
              {tx('ACCESS RESTRICTED', 'KHÔNG ĐỦ QUYỀN TRUY CẬP')}
            </HelpTip>{' '}
            // {route.toUpperCase()}
          </div>
          <div className="px-section-sub">
            {tx(
              'This console module is restricted to authorized roles.',
              'Mục này chỉ dành cho các vai trò được phân quyền.',
            )}
          </div>
        </div>
        <HelpTip en={currentHelp.en} vi={currentHelp.vi} underline={false}>
          <span className={`px-badge ${roleBadgeClass(currentRole)}`}>
            {tx('CURRENT', 'HIỆN TẠI')}: {staffRoleLabel(currentRole, lang)}
          </span>
        </HelpTip>
      </div>

      <p className="px-dim" style={{ marginBottom: '16px', lineHeight: 1.55 }}>
        {tx('Required role:', 'Vai trò yêu cầu:')}{' '}
        <strong style={{ color: 'var(--px-text)' }}>
          {allowedRoles.map((r) => staffRoleLabel(r, lang)).join(lang === 'vi' ? ' hoặc ' : ' or ')}
        </strong>
        . {tx('No restricted requests were sent.', 'Không có yêu cầu trái quyền nào được gửi.')}
      </p>

      <button type="button" className="px-btn px-btn--sky" onClick={onGoHome}>
        {tx('← RETURN TO HQ', '← VỀ TỔNG QUAN')}
      </button>
    </div>
  );
}

const DEV_SWITCH_ROLES: readonly { role: Role; short: { en: string; vi: string } }[] = [
  { role: 'admin', short: { en: 'ADMIN', vi: 'ADMIN' } },
  { role: 'marketing', short: { en: 'MKTG', vi: 'MKTG' } },
  { role: 'door', short: { en: 'DOOR', vi: 'SOÁT VÉ' } },
  { role: 'buyer', short: { en: 'BUYER', vi: 'KHÁCH' } },
];

type NavTabDef = {
  id: string;
  index: string;
  label: { en: string; vi: string };
  href: (role: StaffRole) => string;
  match: (path: string) => boolean;
  allowed: readonly StaffRole[];
};

const NAV_TABS: readonly NavTabDef[] = [
  {
    id: 'hq',
    index: '01',
    label: { en: 'HQ', vi: 'TỔNG QUAN' },
    href: () => '/staff',
    match: (path) => path === '/staff',
    allowed: ['admin', 'marketing', 'door'],
  },
  {
    id: 'links',
    index: '02',
    label: { en: 'LINKS', vi: 'LINK SHARE' },
    href: () => '/staff/links',
    match: (path) => path === '/staff/links',
    allowed: ['marketing', 'admin'],
  },
  {
    id: 'survey',
    index: '03',
    label: { en: 'SURVEY', vi: 'KHẢO SÁT' },
    href: () => '/staff/survey',
    match: (path) => path === '/staff/survey',
    allowed: ['marketing', 'admin'],
  },
  {
    id: 'payments',
    index: '04',
    label: { en: 'FINANCE', vi: 'TÀI CHÍNH' },
    href: () => '/staff/payments',
    match: (path) => path === '/staff/payments',
    allowed: ['admin'],
  },
  {
    id: 'orders-door',
    index: '05',
    label: { en: 'ORDERS & DOOR', vi: 'ĐƠN & SOÁT VÉ' },
    href: (role) => (role === 'admin' ? '/staff/orders' : '/staff/door'),
    match: (path) => path === '/staff/orders' || path === '/staff/door',
    allowed: ['admin', 'door'],
  },
  {
    id: 'accounts',
    index: '06',
    label: { en: 'ACCOUNTS', vi: 'TÀI KHOẢN' },
    href: () => '/staff/accounts',
    match: (path) => path === '/staff/accounts',
    allowed: ['admin'],
  },
  {
    id: 'projection',
    index: '07',
    label: { en: 'PROJECTION', vi: 'DỰ BÁO' },
    href: () => '/staff/projection',
    match: (path) => path === '/staff/projection',
    allowed: ['marketing', 'admin'],
  },
];

export function StaffApp() {
  const session = useSession();
  const siteMode = useSiteMode();
  const [location, setLocation] = useLocation();
  const lang = useStaffLang();
  const tx = useStaffCopy();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    document.getElementById('boot')?.remove();
    const prevTitle = document.title;
    document.title = lang === 'vi' ? 'Kodomare // Bảng điều khiển BTC' : 'Kodomare // Staff Console';
    return () => {
      document.title = prevTitle;
    };
  }, [lang]);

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
      setAuthError(loginErrorText(err, lang));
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
      <div className="px-root" data-lang={lang}>
        <div className="px-gate-wrap">
          <div className="px-gate" style={{ textAlign: 'center', alignItems: 'center' }}>
            <PixelBrandMark />
            <div className="px-gate__title">KODOMARE // {tx('STAFF CONSOLE', 'BẢNG ĐIỀU KHIỂN BTC')}</div>
            <div className="px-status-chip">
              <span className="px-led px-led--sky" />
              {tx('AUTHENTICATING SESSION…', 'ĐANG XÁC THỰC PHIÊN…')}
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
      <div className="px-root" data-lang={lang}>
        <div className="px-gate-wrap">
          <div className="px-gate">
            <div className="px-gate__head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <PixelBrandMark />
                <div>
                  <div className="px-gate__title">KODOMARE // {tx('STAFF CONSOLE', 'BẢNG ĐIỀU KHIỂN BTC')}</div>
                  <div className="px-gate__sub">
                    {tx('Authorized ops access · Staff terminal', 'Cổng vận hành nội bộ · Ban Tổ Chức')}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <StaffLangSwitch />
                <HelpTip
                  underline={false}
                  en={
                    isStandIn
                      ? 'Demo / Stand-in mode: running on safe fake data in your browser. Nothing here touches the real Supabase database.'
                      : 'Live mode: connected to the real Supabase database for kodomare.com. Changes made here take effect immediately.'
                  }
                  vi={
                    isStandIn
                      ? 'Chế độ Giả lập (Demo): đang chạy bằng dữ liệu mẫu an toàn ngay trên trình duyệt, không ảnh hưởng dữ liệu thật.'
                      : 'Chế độ Trực tuyến (Live): đang kết nối trực tiếp tới cơ sở dữ liệu thật của kodomare.com. Mọi thay đổi sẽ có hiệu lực ngay.'
                  }
                >
                  <span className="px-status-chip">
                    <span className={`px-led ${isStandIn ? 'px-led--amber' : 'px-led--emerald'}`} />
                    {isStandIn ? tx('STAND-IN', 'GIẢ LẬP') : 'LIVE'}
                  </span>
                </HelpTip>
              </div>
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
                  {tx('STAFF EMAIL', 'EMAIL THÀNH VIÊN BTC')}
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
                  {tx('PASSWORD', 'MẬT KHẨU')}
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
                {authBusy ? tx('SIGNING IN…', 'ĐANG ĐĂNG NHẬP…') : tx('ENTER CONSOLE', 'ĐĂNG NHẬP BẢNG ĐIỀU KHIỂN')}
              </button>
            </form>

            <div className="px-divider-label">{tx('OR SIGN IN WITH', 'HOẶC ĐĂNG NHẬP BẰNG')}</div>

            <div className="px-oauth-wrap">
              <OAuthButtons
                theme="dark"
                langOverride={lang}
                redirectPath={redirectPath}
                onError={(msg) => setAuthError(msg || null)}
              />
            </div>

            {isStandIn && (
              <div className="px-dev-box">
                <div className="px-dev-box__title">
                  <span className="px-led px-led--amber" />
                  <HelpTip
                    cue
                    en="Local sandbox shortcut: pick any role to test the staff console without real accounts or touching production data."
                    vi="Lối tắt kiểm thử nội bộ: chọn nhanh một vai trò để trải nghiệm bảng điều khiển bằng dữ liệu giả lập, không ảnh hưởng dữ liệu thật."
                  >
                    {tx('DEV QUICK LOGIN (STAND-IN SANDBOX)', 'ĐĂNG NHẬP NHANH DEV (CHẾ ĐỘ GIẢ LẬP)')}
                  </HelpTip>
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
                    {tx('DOOR', 'SOÁT VÉ')}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
              <Link href="/" className="px-dim" style={{ textDecoration: 'underline' }}>
                {tx('← Return to public site', '← Về trang chính')}
              </Link>
              <span className="px-muted px-pixel" style={{ fontSize: '10.5px' }}>
                YRSK · {tx('HANOI 2027', 'HÀ NỘI 2027')}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. Logged in as buyer or non-staff role -> Access Denied Card
  if (!isStaffRole(session.user.role)) {
    const deniedRoleHelp = staffRoleHelp(session.user.role);
    return (
      <div className="px-root" data-lang={lang}>
        <div className="px-gate-wrap">
          <div className="px-gate px-gate--denied">
            <div className="px-gate__head">
              <div>
                <div className="px-gate__title px-crimson">
                  {tx('ACCESS DENIED // STAFF ROLE REQUIRED', 'KHÔNG CÓ QUYỀN TRUY CẬP // CẦN TÀI KHOẢN BTC')}
                </div>
                <div className="px-gate__sub">
                  {tx(
                    'This console requires admin, marketing, or door clearance.',
                    'Trang này chỉ dành cho tài khoản có quyền Admin, Marketing hoặc Soát vé.',
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <StaffLangSwitch />
                <HelpTip en={deniedRoleHelp.en} vi={deniedRoleHelp.vi} underline={false}>
                  <span className="px-badge px-badge--crimson">{staffRoleLabel(session.user.role, lang)}</span>
                </HelpTip>
              </div>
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
                {tx('SIGNED IN ACCOUNT', 'TÀI KHOẢN ĐANG ĐĂNG NHẬP')}
              </div>
              <div style={{ fontWeight: 700 }}>{session.user.email}</div>
              <div className="px-dim" style={{ fontSize: '12px' }}>
                {tx('Role:', 'Vai trò:')}{' '}
                <span className="px-crimson">{staffRoleLabel(session.user.role, lang)}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="px-btn px-btn--crimson" onClick={() => void handleLogout()}>
                {tx('SIGN OUT', 'ĐĂNG XUẤT')}
              </button>
              <Link href="/" className="px-btn px-btn--ghost">
                {tx('← PUBLIC SITE', '← TRANG CHÍNH')}
              </Link>
            </div>

            {isStandIn && (
              <div className="px-dev-box">
                <div className="px-dev-box__title">
                  <span className="px-led px-led--amber" />
                  {tx('DEV ROLE SWITCHER (STAND-IN)', 'CHUYỂN QUYỀN DEV (GIẢ LẬP)')}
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
                    {tx('DOOR', 'SOÁT VÉ')}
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
  const staffViewKey = `${currentUserId}:${role}`;
  const normalizedPath = location.replace(/\/+$/, '') || '/staff';
  const visibleTabs = NAV_TABS.filter((tab) => tab.allowed.includes(role));
  const activeRoleHelp = staffRoleHelp(role);

  const renderRouteBody = () => {
    if (normalizedPath === '/staff') {
      return <HqTab key={staffViewKey} role={role} onNavigate={setLocation} />;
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
      if (role === 'marketing' || role === 'admin') return <SurveyTab key={staffViewKey} />;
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
    if (normalizedPath === '/staff/projection') {
      if (role === 'marketing' || role === 'admin') {
        return (
          <Suspense
            fallback={
              <div className="px-panel" style={{ padding: '24px', textAlign: 'center' }}>
                <span className="px-mono px-dim">{tx('LOADING SIMULATOR…', 'ĐANG TẢI BỘ MÔ PHỎNG…')}</span>
              </div>
            }
          >
            <ProjectionTab key={staffViewKey} role={role} />
          </Suspense>
        );
      }
      return (
        <RoleLockCard
          route="/staff/projection"
          currentRole={role}
          allowedRoles={['marketing', 'admin']}
          onGoHome={() => setLocation(role === 'door' ? '/staff/door' : '/staff')}
        />
      );
    }
    return (
      <div className="px-panel px-panel--accent-amber" style={{ maxWidth: '520px', margin: '18px auto', width: '100%' }}>
        <div className="px-section-head">
          <div className="px-section-title px-amber">
            {tx('UNKNOWN MODULE', 'KHÔNG TÌM THẤY MỤC')} // {normalizedPath}
          </div>
        </div>
        <p className="px-dim" style={{ marginBottom: '14px' }}>
          {tx(
            'That staff console address does not match any active module.',
            'Đường dẫn bảng điều khiển này không khớp với mục nào đang hoạt động.',
          )}
        </p>
        <button type="button" className="px-btn px-btn--sky" onClick={() => setLocation('/staff')}>
          {tx('← RETURN TO HQ', '← VỀ TỔNG QUAN')}
        </button>
      </div>
    );
  };

  return (
    <div className="px-root" data-lang={lang}>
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
              <HelpTip
                underline={false}
                en={
                  isStandIn
                    ? 'Stand-in (Demo) mode: using safe local mock data in this browser tab. Nothing touches real accounts, payments, or live banners.'
                    : 'Online (Live) mode: connected directly to the real Supabase backend for kodomare.com. Every change is live immediately.'
                }
                vi={
                  isStandIn
                    ? 'Chế độ Giả lập (Demo): đang dùng dữ liệu mẫu trên trình duyệt này. Mọi thao tác không ảnh hưởng tới tài khoản, tiền hay banner thật.'
                    : 'Chế độ Trực tuyến (Live): đang kết nối trực tiếp với hệ thống thật của kodomare.com. Mọi thay đổi có hiệu lực ngay lập tức.'
                }
              >
                <span className="px-status-chip">
                  <span className={`px-led ${isStandIn ? 'px-led--amber' : 'px-led--emerald'}`} />
                  {isStandIn ? tx('STAND-IN', 'GIẢ LẬP') : tx('ONLINE', 'TRỰC TUYẾN')}
                </span>
              </HelpTip>
              <HelpTip
                underline={false}
                en={
                  siteMode === 'teaser'
                    ? 'Public site mode is LIVE TEASER: visitors on kodomare.com see the Phase 1 dark poster teaser and Wave 2 survey.'
                    : 'Public site mode is PREVIEW (FULL SITE): this tab renders the full concert homepage & ticketing preview instead of the Phase 1 teaser.'
                }
                vi={
                  siteMode === 'teaser'
                    ? 'Chế độ trang công khai: TEASER LIVE — khách vào kodomare.com sẽ thấy trang teaser poster tối và khảo sát Đợt 2.'
                    : 'Chế độ trang công khai: BẢN XEM TRƯỚC (FULL SITE) — tab này đang hiển thị đầy đủ trang chủ concert & bản xem trước đặt vé.'
                }
              >
                <span className="px-status-chip">
                  <span className={`px-led ${siteMode === 'teaser' ? 'px-led--sky' : 'px-led--amber'}`} />
                  {siteMode === 'teaser' ? tx('SITE: TEASER', 'WEB: TEASER') : tx('SITE: PREVIEW', 'WEB: XEM TRƯỚC')}
                </span>
              </HelpTip>
            </div>

            <div className="px-topbar__right">
              <div className="px-user-pill" title={`${session.user.email} · ${staffRoleLabel(role, lang)}`}>
                <span className="px-user-pill__email">{session.user.email}</span>
                <span>·</span>
                <HelpTip en={activeRoleHelp.en} vi={activeRoleHelp.vi} underline={false}>
                  <span className={`px-badge ${roleBadgeClass(role)}`}>{staffRoleLabel(role, lang)}</span>
                </HelpTip>
              </div>

              {isStandIn && (
                <div
                  className="px-role-switcher"
                  role="group"
                  aria-label={tx('Dev stand-in role switcher', 'Chuyển quyền giả lập Dev')}
                >
                  <HelpTip
                    en="Dev role simulator (Stand-in only): switch between Admin, Marketing, Door, and Buyer views locally to test permissions."
                    vi="Bộ giả lập vai trò (chỉ ở chế độ Giả lập): chuyển nhanh giữa Admin, Marketing, Soát vé và Khách để kiểm tra phân quyền."
                  >
                    <span className="px-role-switcher__tag">DEV</span>
                  </HelpTip>
                  {DEV_SWITCH_ROLES.map((item) => (
                    <button
                      key={item.role}
                      type="button"
                      className={`px-role-switcher__btn ${
                        role === item.role ? 'px-role-switcher__btn--active' : ''
                      }`}
                      onClick={() => void handleDevRole(item.role)}
                    >
                      {item.short[lang]}
                    </button>
                  ))}
                </div>
              )}

              <StaffLangSwitch />

              <Link href="/" className="px-btn px-btn--sm px-btn--ghost">
                {tx('SITE ↗', 'TRANG CHÍNH ↗')}
              </Link>

              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                onClick={() => void handleLogout()}
              >
                {tx('LOGOUT', 'ĐĂNG XUẤT')}
              </button>
            </div>
          </div>

          <nav className="px-nav" aria-label={tx('Staff console sections', 'Các mục bảng điều khiển BTC')}>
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
                    <span>{tab.label[lang]}</span>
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
