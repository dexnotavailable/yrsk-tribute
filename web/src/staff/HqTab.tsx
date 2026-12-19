import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  isApiError,
  isStandIn,
  type FundStatus,
  type Progress,
  type Role,
  type SiteBanner,
  type SiteBannerLevel,
  type StaffLink,
  type StaffReferralStats,
  type StaffStats,
} from '../api';
import './bannerControl.css';
import { HelpTip } from './HelpTip';
import { HqSignals, loadHqSurvey } from './insights/HqSignals';
import { accessDenied, percentage as formatPct } from './insights/wave2';
import { staffLocale, staffRoleHelp, staffRoleLabel, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

export type HqTabProps = {
  role: Role;
  onNavigate: (path: string) => void;
};

type FeedState<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
};

const AUTO_SYNC_MS = 60_000;
const MIN_FOCUS_SYNC_GAP_MS = 15_000;

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')}đ`;
}

function formatTimeShort(iso: string | null, lang: StaffLang): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(staffLocale(lang), {
    timeZone: 'Asia/Ho_Chi_Minh',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function errLabel(err: unknown, lang: StaffLang): string {
  if (isApiError(err)) return `${err.code}`;
  return err instanceof Error ? err.message : lang === 'vi' ? 'không khả dụng' : 'unavailable';
}

function failedFeed<T>(previous: FeedState<T>, err: unknown, lang: StaffLang): FeedState<T> {
  return { data: accessDenied(err) ? null : previous.data, error: errLabel(err, lang), loading: false };
}

function bannerErrText(err: unknown, lang: StaffLang): string {
  if (isApiError(err)) {
    return err.message ? `${err.code}: ${err.message}` : err.code;
  }
  return err instanceof Error
    ? err.message
    : lang === 'vi'
      ? 'Không thể cập nhật banner.'
      : 'Failed to update banner.';
}

function platformLabel(platform: string, lang: StaffLang): string {
  if (lang === 'en') return platform;
  switch (platform.toLowerCase()) {
    case 'flyer':
      return 'tờ rơi';
    case 'other':
      return 'khác';
    default:
      return platform;
  }
}

function fundCategoryLabel(category: string, lang: StaffLang): string {
  if (lang === 'en') return category;
  switch (category.toLowerCase()) {
    case 'fund':
      return 'quỹ';
    case 'ticket':
      return 'vé';
    case 'expense':
      return 'chi phí';
    case 'other':
      return 'khác';
    case 'personal_ignored':
      return 'cá nhân';
    default:
      return category;
  }
}

function BannerPreviewIcon({ level }: { level: SiteBannerLevel }) {
  if (level === 'critical') {
    return (
      <svg
        className="px-banner-preview-icon"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M5.24 1.75h5.52l3.49 3.49v5.52l-3.49 3.49H5.24l-3.49-3.49V5.24l3.49-3.49Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M8 4.8v3.7" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
        <circle cx="8" cy="11.15" r="0.9" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg
      className="px-banner-preview-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M7.13 2.5a1 1 0 0 1 1.74 0l5.4 9.5A1 1 0 0 1 13.4 13.5H2.6a1 1 0 0 1-.87-1.5l5.4-9.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M8 6v3.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="8" cy="11.3" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function HqTab({ role, onNavigate }: HqTabProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const langRef = useRef(lang);
  langRef.current = lang;

  const canMarketing = role === 'marketing' || role === 'admin';
  const isAdmin = role === 'admin';
  const canDoor = role === 'door' || role === 'admin';

  const [links, setLinks] = useState<FeedState<StaffLink[]>>({
    data: null,
    error: null,
    loading: canMarketing,
  });
  const [referrals, setReferrals] = useState<FeedState<StaffReferralStats>>({
    data: null,
    error: null,
    loading: canMarketing,
  });
  const [survey, setSurvey] = useState<FeedState<Awaited<ReturnType<typeof loadHqSurvey>>>>({
    data: null,
    error: null,
    loading: canMarketing,
  });
  const [stats, setStats] = useState<FeedState<StaffStats>>({
    data: null,
    error: null,
    loading: isAdmin,
  });
  const [fund, setFund] = useState<FeedState<FundStatus>>({
    data: null,
    error: null,
    loading: isAdmin,
  });
  const [doorProgress, setDoorProgress] = useState<FeedState<Progress>>({
    data: null,
    error: null,
    loading: role === 'door',
  });
  const [bannerFeed, setBannerFeed] = useState<FeedState<SiteBanner>>({
    data: null,
    error: null,
    loading: isAdmin,
  });
  const [bannerLevel, setBannerLevel] = useState<SiteBannerLevel>('warning');
  const [bannerVi, setBannerVi] = useState('');
  const [bannerEn, setBannerEn] = useState('');
  const [bannerPreviewLang, setBannerPreviewLang] = useState<'vi' | 'en'>('vi');
  const [bannerBusy, setBannerBusy] = useState<'publish' | 'disable' | null>(null);
  const [bannerActionError, setBannerActionError] = useState<string | null>(null);
  const [bannerFlash, setBannerFlash] = useState<string | null>(null);
  const bannerFlashTimerRef = useRef<number | null>(null);
  const bannerDirtyRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const pendingRole = useRef<Role | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    return () => {
      if (bannerFlashTimerRef.current !== null) {
        window.clearTimeout(bannerFlashTimerRef.current);
      }
    };
  }, []);

  const flashBannerStatus = useCallback((label: string) => {
    if (bannerFlashTimerRef.current !== null) {
      window.clearTimeout(bannerFlashTimerRef.current);
    }
    setBannerFlash(label);
    bannerFlashTimerRef.current = window.setTimeout(() => {
      setBannerFlash(null);
      bannerFlashTimerRef.current = null;
    }, 2600);
  }, []);

  const loadAll = useCallback(
    async (silent = false) => {
      if (pendingRole.current === role) return;
      pendingRole.current = role;
      lastSyncAtRef.current = Date.now();
      if (!silent) setRefreshing(true);

      const tasks: Promise<void>[] = [];

      if (canMarketing) {
        if (!silent) setLinks((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .staffListLinks(false)
            .then((data) => setLinks({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setLinks((prev) => failedFeed(prev, err, langRef.current));
            }),
        );

        if (!silent) setSurvey((prev) => ({ ...prev, loading: true }));
        tasks.push(
          loadHqSurvey()
            .then((data) => setSurvey({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setSurvey((prev) => failedFeed(prev, err, langRef.current));
            }),
        );

        if (!silent) setReferrals((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .staffReferralStats(10)
            .then((data) => setReferrals({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setReferrals((prev) => failedFeed(prev, err, langRef.current));
            }),
        );
      }

      if (isAdmin) {
        if (!silent) setStats((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .stats()
            .then((data) => setStats({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setStats((prev) => failedFeed(prev, err, langRef.current));
            }),
        );

        if (!silent) setFund((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .fundStatus(6)
            .then((data) => setFund({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setFund((prev) => failedFeed(prev, err, langRef.current));
            }),
        );

        if (!silent) setBannerFeed((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .siteBanner()
            .then((data) => {
              setBannerFeed({ data, error: null, loading: false });
              // Never clobber unsaved Emergency Banner edits while Dex is typing
              if (!bannerDirtyRef.current) {
                setBannerLevel(data.level);
                setBannerVi(data.message.vi);
                setBannerEn(data.message.en);
              }
            })
            .catch((err: unknown) => {
              setBannerFeed((prev) => failedFeed(prev, err, langRef.current));
              if (accessDenied(err) && !bannerDirtyRef.current) {
                setBannerLevel('warning');
                setBannerVi('');
                setBannerEn('');
              }
            }),
        );
      }

      if (role === 'door') {
        if (!silent) setDoorProgress((prev) => ({ ...prev, loading: true }));
        tasks.push(
          api
            .progress()
            .then((data) => setDoorProgress({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              setDoorProgress((prev) => failedFeed(prev, err, langRef.current));
            }),
        );
      }

      await Promise.allSettled(tasks);
      if (pendingRole.current !== role) return;
      pendingRole.current = null;
      setLastSynced(
        new Date().toLocaleTimeString(staffLocale(langRef.current), {
          timeZone: 'Asia/Ho_Chi_Minh',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      );
      if (!silent) setRefreshing(false);
    },
    [canMarketing, isAdmin, role],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Silent 60s auto-sync while visible + throttled focus/visibilitychange refresh
  useEffect(() => {
    const maybeSilentSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAtRef.current < MIN_FOCUS_SYNC_GAP_MS) return;
      void loadAll(true);
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(true);
      }
    }, AUTO_SYNC_MS);

    window.addEventListener('focus', maybeSilentSync);
    document.addEventListener('visibilitychange', maybeSilentSync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', maybeSilentSync);
      document.removeEventListener('visibilitychange', maybeSilentSync);
    };
  }, [loadAll]);

  // Derived marketing metrics
  const linkRows = links.data ?? [];
  const totalVisits = linkRows.reduce((sum, l) => sum + l.metrics.visits, 0);
  const totalSignups = linkRows.reduce((sum, l) => sum + l.metrics.signups, 0);
  const totalStarts = linkRows.reduce((sum, l) => sum + l.metrics.surveyStarts, 0);
  const claimedLinksCount = linkRows.filter((l) => l.claimedBy !== null).length;
  const readyLinksCount = linkRows.filter((l) => l.claimedBy === null && !l.archived).length;

  const surveyTotal = survey.data?.totalResponses ?? 0;
  const surveyAuth = survey.data?.signedUpResponses ?? 0;
  const surveyAnon = survey.data?.anonymousResponses ?? 0;
  const surveyFlaggedHidden = survey.data?.qualityCounts?.flagged ?? 0;
  const couponsIssued = survey.data?.couponsIssued ?? 0;

  const ticketPreview = isStandIn || stats.data?.preview === true;

  // Derived finance & ticketing metrics
  const fundPct =
    fund.data && fund.data.targetVnd > 0
      ? Math.max(0, Math.min(100, (fund.data.balanceVnd / fund.data.targetVnd) * 100))
      : 0;

  const queuedCount = stats.data?.queuedPayments ?? 0;

  const topLinks = [...linkRows]
    .filter((l) => l.claimedBy !== null || l.metrics.visits > 0)
    .sort((a, b) => b.metrics.visits - a.metrics.visits)
    .slice(0, 5);

  const topReferrers = (referrals.data?.referrers ?? [])
    .filter((r) => r.metrics.visits > 0 || r.creditedReferrals > 0)
    .slice(0, 3);
  const refTotals = referrals.data?.totals ?? null;

  const feedFailures = [
    links.error ? `${tx('LINKS', 'LINK SHARE')}: ${links.error}` : null,
    referrals.error ? `${tx('REFERRALS', 'GIỚI THIỆU')}: ${referrals.error}` : null,
    survey.error ? `${tx('SURVEY', 'KHẢO SÁT')}: ${survey.error}` : null,
    stats.error ? `${tx('STATS', 'THỐNG KÊ')}: ${stats.error}` : null,
    fund.error ? `${tx('FUND', 'QUỸ BTC')}: ${fund.error}` : null,
    bannerFeed.error ? `BANNER: ${bannerFeed.error}` : null,
    doorProgress.error ? `${tx('HALL', 'KHÁN PHÒNG')}: ${doorProgress.error}` : null,
  ].filter((v): v is string => v !== null);

  // Derived emergency banner control state
  const bannerData = bannerFeed.data;
  const isBannerLive = Boolean(bannerData?.enabled);
  const liveBannerLevel: SiteBannerLevel = bannerData?.level ?? 'warning';
  const trimmedVi = bannerVi.trim();
  const trimmedEn = bannerEn.trim();
  const hasDraftMessage = trimmedVi.length > 0 || trimmedEn.length > 0;
  const previewMessage = bannerPreviewLang === 'en' ? trimmedEn || trimmedVi : trimmedVi || trimmedEn;

  const broadcastBannerChange = (updated: SiteBanner) => {
    window.dispatchEvent(new CustomEvent('yrsk:banner-changed', { detail: updated }));
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('yrsk:banner');
        ch.postMessage(updated);
        ch.close();
      } catch {
        // ignore BroadcastChannel restrictions
      }
    }
    try {
      localStorage.setItem('yrsk.banner.ping', JSON.stringify({ ts: Date.now(), banner: updated }));
    } catch {
      // ignore private-mode storage refusal
    }
  };

  const handlePublishBanner = async (e: FormEvent) => {
    e.preventDefault();
    if (bannerBusy) return;
    if (!trimmedVi && !trimmedEn) {
      setBannerActionError(
        tx(
          'Enter at least a primary (VI) or English message before publishing.',
          'Nhập ít nhất nội dung chính (VI) hoặc tiếng Anh trước khi bật banner.',
        ),
      );
      return;
    }

    const wasLive = isBannerLive;
    setBannerBusy('publish');
    setBannerActionError(null);
    try {
      const updated = await api.staffSetBanner({
        enabled: true,
        level: bannerLevel,
        messageVi: trimmedVi,
        messageEn: trimmedEn,
      });
      setBannerFeed({ data: updated, error: null, loading: false });
      bannerDirtyRef.current = false;
      setBannerLevel(updated.level);
      setBannerVi(updated.message.vi);
      setBannerEn(updated.message.en);
      broadcastBannerChange(updated);
      flashBannerStatus(wasLive ? tx('UPDATED', 'ĐÃ CẬP NHẬT') : tx('LIVE!', 'ĐANG PHÁT!'));
    } catch (err) {
      setBannerActionError(bannerErrText(err, lang));
    } finally {
      setBannerBusy(null);
    }
  };

  const handleDisableBanner = async () => {
    if (bannerBusy) return;
    setBannerBusy('disable');
    setBannerActionError(null);
    try {
      const updated = await api.staffSetBanner({
        enabled: false,
        level: bannerLevel,
        messageVi: trimmedVi,
        messageEn: trimmedEn,
      });
      setBannerFeed({ data: updated, error: null, loading: false });
      bannerDirtyRef.current = false;
      setBannerLevel(updated.level);
      setBannerVi(updated.message.vi);
      setBannerEn(updated.message.en);
      broadcastBannerChange(updated);
      flashBannerStatus(tx('DISABLED', 'ĐÃ TẮT'));
    } catch (err) {
      setBannerActionError(bannerErrText(err, lang));
    } finally {
      setBannerBusy(null);
    }
  };

  return (
    <>
      {/* Command Bar */}
      <div className="px-panel px-panel--tight px-panel--accent-sky">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="px-section-title">
              <span className={feedFailures.length || isStandIn ? 'px-led px-led--amber' : 'px-led px-led--emerald'} />
              {tx('MISSION CONTROL // HQ', 'TRUNG TÂM ĐIỀU HÀNH // TỔNG QUAN')}
              {isStandIn && <span className="px-badge px-badge--amber">{tx('DEMO DATA', 'DỮ LIỆU MẪU')}</span>}
            </div>
            <div className="px-section-sub">
              {tx('Kodomare Yorushika Tribute · Hanoi · 11 Apr 2027 (tentative) · ', 'Kodomare Yorushika Tribute · Hà Nội · 11/04/2027 (dự kiến) · ')}
              <HelpTip
                en="HQ numbers refresh silently every 60 seconds and when you switch back to this tab, without clearing any unsaved Emergency Banner text."
                vi="Số liệu Tổng quan tự động làm mới âm thầm mỗi 60 giây và khi bạn quay lại tab này, không làm mất nội dung Banner bạn đang soạn dở."
              >
                {tx('Auto-sync 60s', 'Tự đồng bộ 60s')}
              </HelpTip>
              {lastSynced ? tx(` · Checked ${lastSynced} VN`, ` · Kiểm tra lúc ${lastSynced} giờ VN`) : ''}
            </div>
          </div>

          <div className="px-toolbar">
            {canMarketing && (
              <button type="button" className="px-btn px-btn--amber" onClick={() => onNavigate('/staff/links')}>
                {tx('GRAB NEXT LINK', 'LẤY LINK MỚI')}
                {readyLinksCount > 0 ? ` (${readyLinksCount})` : ''}
              </button>
            )}
            {canMarketing && (
              <button type="button" className="px-btn px-btn--lavender" onClick={() => onNavigate('/staff/survey')}>
                {tx('SURVEY & CSV', 'KHẢO SÁT & CSV')}
              </button>
            )}
            {canDoor && (
              <button type="button" className="px-btn px-btn--emerald" onClick={() => onNavigate('/staff/door')}>
                {tx('DOOR CHECK-IN', 'SOÁT VÉ CỔNG')}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                className={queuedCount > 0 ? 'px-btn px-btn--crimson' : 'px-btn px-btn--sky'}
                onClick={() => onNavigate('/staff/payments')}
              >
                {tx('REVIEW PAYMENTS', 'DUYỆT THANH TOÁN')}
                {queuedCount > 0 ? ` (${queuedCount})` : ''}
              </button>
            )}
            <button
              type="button"
              className="px-btn px-btn--ghost"
              disabled={refreshing}
              onClick={() => void loadAll()}
            >
              {refreshing ? tx('SYNCING…', 'ĐANG ĐỒNG BỘ…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>
        </div>
      </div>

      {/* Partial Feed Degradation Notice (never crashes HQ) */}
      {feedFailures.length > 0 && (
        <div className="px-alert px-alert--amber" role="status">
          <span>
            <strong>{tx('Partial data · Previous values may remain:', 'Dữ liệu chưa đầy đủ · Có thể còn số liệu cũ:')}</strong>{' '}
            {feedFailures.join(' · ')}
          </span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadAll()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
      )}

      {canMarketing && survey.data && (
        <HqSignals
          snapshot={survey.data}
          loadedAt={formatTimeShort(survey.data.loadedAt, lang)}
          stale={Boolean(survey.error)}
          onNavigate={onNavigate}
        />
      )}

      {/* Admin-Only Emergency Banner Control Card */}
      {isAdmin && (
        <section
          aria-label={tx('Emergency Banner Broadcast Control', 'Điều khiển Banner Thông báo Khẩn')}
          className={`px-panel px-panel--tight px-banner-card ${
            !isBannerLive
              ? 'px-banner-card--off'
              : liveBannerLevel === 'critical'
                ? 'px-panel--accent-crimson'
                : 'px-panel--accent-amber'
          }`}
        >
          <div className="px-banner-head">
            <div className="px-banner-head__left">
              <div className="px-section-title">
                <HelpTip
                  cue
                  en="Broadcasts a sticky announcement bar at the top of every public page on kodomare.com right away. Visitors with the site open see updates automatically without reloading."
                  vi="Ghim ngay một thanh thông báo nổi trên cùng mọi trang công khai của kodomare.com. Khách đang mở trang sẽ thấy cập nhật ngay mà không cần tải lại."
                >
                  {tx('EMERGENCY BANNER // LIVE SITE BROADCAST', 'BANNER KHẨN CẤP // PHÁT TOÀN TRANG')}
                </HelpTip>
              </div>
              <div className="px-section-sub">
                {tx(
                  'Sticky top notice across all public pages (Teaser, Survey, Home, Booking)',
                  'Thanh thông báo ghim trên cùng mọi trang công khai (Teaser, Khảo sát, Trang chủ, Đặt vé)',
                )}
              </div>
            </div>

            <div className="px-banner-head__right">
              {bannerData?.updatedAt && (
                <span className="px-banner-updated">
                  {tx('Updated', 'Cập nhật')} {formatTimeShort(bannerData.updatedAt, lang)}
                </span>
              )}
              {!isBannerLive ? (
                <HelpTip
                  underline={false}
                  en="Banner is currently OFF — public pages show no top announcement bar."
                  vi="Banner đang TẮT — các trang công khai hiện không hiển thị thanh thông báo."
                >
                  <span className="px-badge px-badge--muted">
                    <span className="px-led px-banner-led--muted" />
                    {tx('OFF', 'ĐANG TẮT')}
                  </span>
                </HelpTip>
              ) : liveBannerLevel === 'critical' ? (
                <HelpTip
                  underline={false}
                  en="Red Critical alert is LIVE on kodomare.com right now. Click DISABLE BANNER when the incident is resolved."
                  vi="Cảnh báo Đỏ khẩn cấp đang PHÁT TRỰC TIẾP trên kodomare.com. Nhấn TẮT BANNER khi sự cố đã được xử lý."
                >
                  <span className="px-badge px-badge--crimson">
                    <span className="px-led px-led--crimson" />
                    {tx('RED ALERT LIVE', 'ĐANG PHÁT (ĐỎ)')}
                  </span>
                </HelpTip>
              ) : (
                <HelpTip
                  underline={false}
                  en="Yellow Warning notice is LIVE on kodomare.com right now. Click DISABLE BANNER to hide it from visitors."
                  vi="Thông báo Vàng đang PHÁT TRỰC TIẾP trên kodomare.com. Nhấn TẮT BANNER để ẩn khỏi trang công khai."
                >
                  <span className="px-badge px-badge--amber">
                    <span className="px-led px-led--amber" />
                    {tx('YELLOW LIVE', 'ĐANG PHÁT (VÀNG)')}
                  </span>
                </HelpTip>
              )}
            </div>
          </div>

          {bannerActionError && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{bannerActionError}</span>
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                onClick={() => setBannerActionError(null)}
              >
                {tx('DISMISS', 'ĐÓNG')}
              </button>
            </div>
          )}

          <form className="px-banner-form" onSubmit={(e) => void handlePublishBanner(e)}>
            <div className="px-banner-controls-row">
              <div
                className="px-banner-severity"
                role="group"
                aria-label={tx('Banner severity', 'Mức độ cảnh báo banner')}
              >
                <span className="px-tip-pair">
                  <HelpTip
                    mode="wrap"
                    en="Yellow Warning: use for important heads-ups like door opening shifts, queue guidance, or ticket window reminders."
                    vi="Vàng (Cảnh báo): dùng cho thông báo quan trọng như đổi giờ mở cửa, hướng dẫn xếp hàng hoặc nhắc lịch mở bán vé."
                  >
                    <button
                      type="button"
                      aria-pressed={bannerLevel === 'warning'}
                      disabled={bannerBusy !== null}
                      className={`px-banner-sev-btn px-banner-sev-btn--warning ${
                        bannerLevel === 'warning' ? 'px-banner-sev-btn--active' : ''
                      }`}
                      onClick={() => {
                        bannerDirtyRef.current = true;
                        setBannerLevel('warning');
                        setBannerActionError(null);
                      }}
                    >
                      <span className="px-banner-swatch px-banner-swatch--warning" aria-hidden="true" />
                      {tx('YELLOW · WARNING', 'VÀNG · CẢNH BÁO')}
                    </button>
                  </HelpTip>
                  <HelpTip
                    mode="cue"
                    ariaLabel={tx('About Yellow Warning banner', 'Giải thích banner Vàng Cảnh báo')}
                    en="Yellow Warning: use for important heads-ups like door opening shifts, queue guidance, or ticket window reminders."
                    vi="Vàng (Cảnh báo): dùng cho thông báo quan trọng như đổi giờ mở cửa, hướng dẫn xếp hàng hoặc nhắc lịch mở bán vé."
                  />
                </span>
                <span className="px-tip-pair">
                  <HelpTip
                    mode="wrap"
                    en="Red Critical: high-urgency alert for severe show-day disruptions (weather, delays, emergency venue changes, or payment downtime)."
                    vi="Đỏ (Khẩn cấp): cảnh báo mức cao nhất cho sự cố khẩn (thời tiết xấu, hoãn giờ diễn, đổi địa điểm gấp hoặc bảo trì thanh toán)."
                  >
                    <button
                      type="button"
                      aria-pressed={bannerLevel === 'critical'}
                      disabled={bannerBusy !== null}
                      className={`px-banner-sev-btn px-banner-sev-btn--critical ${
                        bannerLevel === 'critical' ? 'px-banner-sev-btn--active' : ''
                      }`}
                      onClick={() => {
                        bannerDirtyRef.current = true;
                        setBannerLevel('critical');
                        setBannerActionError(null);
                      }}
                    >
                      <span className="px-banner-swatch px-banner-swatch--critical" aria-hidden="true" />
                      {tx('RED · CRITICAL', 'ĐỎ · KHẨN CẤP')}
                    </button>
                  </HelpTip>
                  <HelpTip
                    mode="cue"
                    ariaLabel={tx('About Red Critical banner', 'Giải thích banner Đỏ Khẩn cấp')}
                    en="Red Critical: high-urgency alert for severe show-day disruptions (weather, delays, emergency venue changes, or payment downtime)."
                    vi="Đỏ (Khẩn cấp): cảnh báo mức cao nhất cho sự cố khẩn (thời tiết xấu, hoãn giờ diễn, đổi địa điểm gấp hoặc bảo trì thanh toán)."
                  />
                </span>
              </div>

              {bannerFlash && (
                <span className="px-saved-flash" role="status" aria-live="polite">
                  {bannerFlash}
                </span>
              )}
            </div>

            <div className="px-banner-inputs">
              <div className="px-field">
                <label className="px-field__label" htmlFor="px-banner-msg-vi">
                  {tx('PRIMARY MESSAGE (VIETNAMESE / DEFAULT)', 'NỘI DUNG CHÍNH (TIẾNG VIỆT / MẶC ĐỊNH)')}
                </label>
                <input
                  id="px-banner-msg-vi"
                  type="text"
                  className="px-input"
                  placeholder="Thông báo: Giờ mở cửa sự kiện thay đổi sang 18:30…"
                  value={bannerVi}
                  disabled={bannerBusy !== null}
                  onChange={(e) => {
                    bannerDirtyRef.current = true;
                    setBannerVi(e.target.value);
                    if (bannerActionError) setBannerActionError(null);
                  }}
                />
              </div>

              <div className="px-field">
                <div className="px-banner-field-head">
                  <label className="px-field__label" htmlFor="px-banner-msg-en">
                    {tx('ENGLISH MESSAGE', 'NỘI DUNG TIẾNG ANH')}
                  </label>
                  <span className="px-banner-helper">
                    {tx(
                      'Optional — falls back to primary message if blank',
                      'Không bắt buộc — để trống sẽ dùng nội dung chính',
                    )}
                  </span>
                </div>
                <input
                  id="px-banner-msg-en"
                  type="text"
                  className="px-input"
                  placeholder="Notice: Event doors now open at 18:30…"
                  value={bannerEn}
                  disabled={bannerBusy !== null}
                  onChange={(e) => {
                    bannerDirtyRef.current = true;
                    setBannerEn(e.target.value);
                    if (bannerActionError) setBannerActionError(null);
                  }}
                />
              </div>
            </div>

            <div className="px-banner-preview-box">
              <div className="px-banner-preview-head">
                <span className="px-field__label">{tx('LIVE PREVIEW', 'XEM TRƯỚC TRỰC TIẾP')}</span>
                {hasDraftMessage && (
                  <div
                    className="px-banner-preview-lang"
                    role="group"
                    aria-label={tx('Preview language', 'Ngôn ngữ xem trước')}
                  >
                    <button
                      type="button"
                      aria-pressed={bannerPreviewLang === 'vi'}
                      className={`px-banner-lang-btn ${
                        bannerPreviewLang === 'vi' ? 'px-banner-lang-btn--active' : ''
                      }`}
                      onClick={() => setBannerPreviewLang('vi')}
                    >
                      VI
                    </button>
                    <button
                      type="button"
                      aria-pressed={bannerPreviewLang === 'en'}
                      className={`px-banner-lang-btn ${
                        bannerPreviewLang === 'en' ? 'px-banner-lang-btn--active' : ''
                      }`}
                      onClick={() => setBannerPreviewLang('en')}
                    >
                      EN
                    </button>
                  </div>
                )}
              </div>

              {hasDraftMessage ? (
                <div
                  className={`px-banner-preview-strip ${
                    bannerLevel === 'critical'
                      ? 'px-banner-preview-strip--critical'
                      : 'px-banner-preview-strip--warning'
                  }`}
                >
                  <BannerPreviewIcon level={bannerLevel} />
                  <span className="px-banner-preview-text">{previewMessage}</span>
                </div>
              ) : (
                <div className="px-banner-preview-strip px-banner-preview-strip--empty">
                  {tx(
                    'Preview appears here once you type a message…',
                    'Bản xem trước sẽ hiện ở đây khi bạn nhập nội dung…',
                  )}
                </div>
              )}
            </div>

            <div className="px-banner-actions">
              <div className="px-banner-actions__btns">
                <button
                  type="submit"
                  className={`px-btn ${bannerLevel === 'critical' ? 'px-banner-btn--red' : 'px-btn--amber'}`}
                  disabled={bannerBusy !== null || bannerFeed.loading}
                >
                  {bannerBusy === 'publish'
                    ? isBannerLive
                      ? tx('UPDATING…', 'ĐANG CẬP NHẬT…')
                      : tx('PUBLISHING…', 'ĐANG BẬT…')
                    : isBannerLive
                      ? tx('UPDATE LIVE', 'CẬP NHẬT BANNER')
                      : tx('PUBLISH BANNER', 'BẬT BANNER')}
                </button>

                {isBannerLive && (
                  <button
                    type="button"
                    className="px-btn px-btn--ghost"
                    disabled={bannerBusy !== null}
                    onClick={() => void handleDisableBanner()}
                  >
                    {bannerBusy === 'disable' ? tx('DISABLING…', 'ĐANG TẮT…') : tx('DISABLE BANNER', 'TẮT BANNER')}
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Door-Only Focused Readiness View */}
      {role === 'door' && (
        <div className="px-panel px-panel--accent-emerald">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">
                {tx('DOOR CHECK-IN CONSOLE READY', 'SẴN SÀNG SOÁT VÉ CỔNG')}
              </div>
              <div className="px-section-sub">
                {tx(
                  'Your account has Door volunteer clearance. Jump straight to scanner or dead-phone lookup.',
                  'Tài khoản của bạn có quyền Tình nguyện viên Soát vé. Mở ngay máy quét QR hoặc tra cứu khi khách hết pin điện thoại.',
                )}
              </div>
            </div>
            <HelpTip en={staffRoleHelp(role).en} vi={staffRoleHelp(role).vi} underline={false}>
              <span className="px-badge px-badge--emerald">
                {tx('ROLE', 'VAI TRÒ')}: {staffRoleLabel(role, lang)}
              </span>
            </HelpTip>
          </div>

          <div className="px-kpi-grid" style={{ marginBottom: '18px' }}>
            <div className="px-kpi px-kpi--emerald">
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="Valid tickets including complimentary tickets, compared with venue capacity."
                  vi="Vé hợp lệ, gồm cả vé tặng, so với sức chứa khán phòng."
                >
                  {tx('VALID TICKETS', 'VÉ HỢP LỆ')}
                </HelpTip>
                {(isStandIn || doorProgress.data?.preview) && (
                  <span className="px-badge px-badge--amber">{tx('PREVIEW', 'THỬ NGHIỆM')}</span>
                )}
                {doorProgress.error && <span className="px-badge px-badge--crimson">{tx('ERR', 'LỖI')}</span>}
              </div>
              <div className="px-kpi__val px-emerald">
                {doorProgress.data ? `${doorProgress.data.ticketsSold} / ${doorProgress.data.seatsTotal}` : '—'}
              </div>
              <div className="px-kpi__sub">
                <span>
                  {doorProgress.data
                    ? tx(
                        `${formatPct(doorProgress.data.ticketsSold, doorProgress.data.seatsTotal)} hall filled`,
                        `Đã lấp đầy ${formatPct(doorProgress.data.ticketsSold, doorProgress.data.seatsTotal)} khán phòng`,
                      )
                    : doorProgress.loading ? tx('Loading hall progress…', 'Đang tải tiến độ khán phòng…') : '—'}
                </span>
              </div>
            </div>

            <div className="px-kpi px-kpi--amber">
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="VIP tickets include an exclusive merch pack. When scanned at the door, the screen pulses gold so volunteers remember to hand over the pack."
                  vi="Vé VIP đi kèm bộ quà merch độc quyền. Khi quét tại cổng, màn hình sẽ nháy vàng nổi bật để tình nguyện viên nhớ trao quà."
                >
                  {tx('VIP PACK REMINDER', 'NHẮC TRAO QUÀ VIP')}
                </HelpTip>
              </div>
              <div className="px-kpi__val px-amber px-pixel" style={{ fontSize: '15px' }}>
                {tx('WATCH AMBER BANNER', 'CHÚ Ý CẢNH BÁO VÀNG')}
              </div>
              <div className="px-kpi__sub">
                <span>
                  {tx(
                    'VIP scans flash gold — hand over the VIP merch pack at the gate.',
                    'Quét vé VIP sẽ sáng màu vàng — nhớ trao bộ quà merch VIP ngay tại cổng.',
                  )}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="px-btn px-btn--emerald px-btn--lg"
            onClick={() => onNavigate('/staff/door')}
          >
            {tx('OPEN DOOR SCANNER & LOOKUP →', 'MỞ QUÉT QR & TRA CỨU CỔNG →')}
          </button>
        </div>
      )}

      {/* KPI Stat Tiles (Marketing & Admin) */}
      {canMarketing && (
        <div className="px-kpi-grid">
          <div className="px-kpi px-kpi--sky">
            <div className="px-kpi__label">
              <HelpTip
                cue
                en="Visits summed across non-archived /p/ links. A visitor can count on multiple links."
                vi="Tổng lượt truy cập các link /p/ chưa lưu trữ. Một người có thể được tính ở nhiều link."
              >
                {tx('LINK VISITS', 'LƯỢT TRUY CẬP LINK')}
              </HelpTip>
              {links.error ? (
                <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
              ) : (
                <HelpTip
                  underline={false}
                  en="Number of claimed /p/ links currently active in posts (out of all non-archived links)."
                  vi="Số link /p/ đã được nhân sự nhận và gắn vào bài đăng đang chạy."
                >
                  <span className="px-badge px-badge--sky px-badge--num">
                    {links.data ? claimedLinksCount : '—'} {tx('ACTIVE LINKS', 'LINK CHẠY')}
                  </span>
                </HelpTip>
              )}
            </div>
            <div className="px-kpi__val px-sky">
              {links.data ? totalVisits.toLocaleString('en-US') : links.loading ? '…' : '—'}
            </div>
            <div className="px-kpi__sub">
              <span>
                {links.data ? totalStarts.toLocaleString('en-US') : '—'} {tx('survey starts', 'lượt mở khảo sát')}
              </span>
              <span>
                {links.data ? readyLinksCount : '—'} {tx('ready', 'sẵn sàng')}
              </span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <HelpTip
                cue
                en="Clean completed Wave 2 fan surveys (auto-flagged spam/duplicate noise hidden by default), split between signed-in accounts and anonymous respondents."
                vi="Số lượt hoàn thành khảo sát Đợt 2 sạch (đã tự động ẩn các lượt nhiễu/trùng), chia theo người có tài khoản và người trả lời ẩn danh."
              >
                {tx('SURVEY FINISH', 'KHẢO SÁT HOÀN THÀNH')}
              </HelpTip>
              {survey.error && <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>}
            </div>
            <div className="px-kpi__val px-lavender">
              {survey.data ? surveyTotal.toLocaleString('en-US') : survey.loading ? '…' : '—'}
            </div>
            <div className="px-kpi__sub">
              <span className="px-sky">
                {survey.data ? surveyAuth : '—'} {tx('SIGNED IN', 'ĐĂNG NHẬP')}
              </span>
              <span>·</span>
              <span>
                {survey.data ? surveyAnon : '—'} {tx('ANON', 'ẨN DANH')}
              </span>
              {surveyFlaggedHidden > 0 && (
                <>
                  <span>·</span>
                  <HelpTip
                    en={`${surveyFlaggedHidden} auto-flagged noise or duplicate responses are hidden from clean totals. Open 03 Survey → Flagged Noise to inspect or keep any row.`}
                    vi={`${surveyFlaggedHidden} phản hồi nhiễu hoặc trùng thiết bị đang được ẩn khỏi số liệu sạch. Mở mục 03 Khảo sát → Nhiễu bị gắn cờ để kiểm tra hoặc giữ lại.`}
                  >
                    <span className="px-muted">
                      {lang === 'vi' ? `ẩn ${surveyFlaggedHidden} nhiễu` : `${surveyFlaggedHidden} noise hidden`}
                    </span>
                  </HelpTip>
                </>
              )}
            </div>
          </div>

          <div className="px-kpi px-kpi--emerald">
            <div className="px-kpi__label">
              <HelpTip
                cue
                en="Sign-up events divided by visits across active /p/ links. Not the share of survey responses linked to accounts."
                vi="Lượt đăng ký chia cho lượt truy cập của các link /p/ đang dùng. Khác với tỷ lệ phản hồi có tài khoản."
              >
                {tx('LINK SIGNUPS', 'ĐĂNG KÝ QUA LINK')}
              </HelpTip>
              <span className="px-badge px-badge--emerald">
                {tx('SIGNUP/VISIT', 'ĐK / TRUY CẬP')}
              </span>
            </div>
            <div className="px-kpi__val px-emerald">
              {links.loading && !links.data ? '…' : formatPct(totalSignups, totalVisits)}
            </div>
            <div className="px-kpi__sub">
              <span>
                {links.data
                  ? tx(
                      `${totalSignups} sign-ups / ${totalVisits} visits`,
                      `${totalSignups} đăng ký / ${totalVisits} lượt xem`,
                    )
                  : '—'}
              </span>
              <span>
                {tx('Survey signed-in:', 'Khảo sát có TK:')} {formatPct(surveyAuth, surveyTotal)}
              </span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <HelpTip
                cue
                en="Account-bound discounts unlocked by signed-in fans who finished Wave 2: 10% base discount + 5% extra per referred friend who signs in and finishes Wave 2 (up to 25% max for 3 friends)."
                vi="Ưu đãi gắn trực tiếp vào tài khoản của khán giả hoàn thành khảo sát Đợt 2: giảm sẵn 10% + thêm 5% cho mỗi bạn bè đăng nhập và làm khảo sát qua link giới thiệu (tối đa 25% với 3 bạn)."
              >
                {tx('SURVEY COUPONS', 'ƯU ĐÃI KHẢO SÁT')}
              </HelpTip>
              <span className="px-badge px-badge--lavender px-badge--num">{tx('10–25% OFF', 'GIẢM 10–25%')}</span>
            </div>
            <div className="px-kpi__val">
              {survey.data ? couponsIssued.toLocaleString('en-US') : survey.loading ? '…' : '—'}
            </div>
            <div className="px-kpi__sub">
              <span>
                {isStandIn ? tx('Demo · filtered', 'Mẫu · đã lọc') : tx('All quality groups', 'Mọi nhóm chất lượng')}
              </span>
              <span>{survey.data?.version ?? 'wave2'}</span>
            </div>
          </div>

          {isAdmin && (
            <>
              <div className="px-kpi px-kpi--emerald">
                <div className="px-kpi__label">
                  <HelpTip
                    cue
                    en="Net balance of the show's BTC fund (included bank inflows minus recorded expenses, excluding personal_ignored transfers) tracked against the concert target budget."
                    vi="Số dư ròng của Quỹ BTC (tổng thu hợp lệ trừ chi phí đã ghi nhận, không tính khoản cá nhân bỏ qua) so với mục tiêu ngân sách sự kiện."
                  >
                    {tx('PROJECT FUND', 'SỐ DƯ QUỸ SỰ KIỆN')}
                  </HelpTip>
                  {fund.error ? (
                    <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
                  ) : (
                    <span className="px-badge px-badge--emerald px-badge--num">
                      {fund.data ? formatPct(fund.data.balanceVnd, fund.data.targetVnd) : '—'}
                    </span>
                  )}
                </div>
                <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                  {fund.loading && !fund.data ? '…' : fund.data ? formatVnd(fund.data.balanceVnd) : '—'}
                </div>
                <div className="px-meter" aria-label={tx('Fund progress toward target', 'Tiến độ quỹ so với mục tiêu')}>
                  <div className="px-meter__fill px-meter__fill--emerald" style={{ width: `${fundPct}%` }} />
                </div>
                <div className="px-kpi__sub">
                  <span>
                    {tx('Target:', 'Mục tiêu:')} {fund.data ? formatVnd(fund.data.targetVnd) : '—'}
                  </span>
                  <span>{fund.data ? `${fund.data.txCount} ${tx('tx', 'GD')}` : ''}</span>
                </div>
              </div>

              <div className="px-kpi px-kpi--sky">
                <div className="px-kpi__label">
                  <HelpTip
                    cue
                    en="Valid tickets include comps. Matched payments are separate from ticket value and are not net receipts."
                    vi="Vé hợp lệ gồm cả vé tặng. Thanh toán đã khớp không đồng nghĩa với giá trị vé hoặc tiền thực thu sau điều chỉnh."
                  >
                    {tx('VALID TICKETS', 'VÉ HỢP LỆ')}
                  </HelpTip>
                  {ticketPreview && <span className="px-badge px-badge--amber">{tx('PREVIEW', 'THỬ NGHIỆM')}</span>}
                  {stats.error && <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>}
                </div>
                <div className="px-kpi__val">
                  {stats.loading && !stats.data
                    ? '…'
                    : stats.data
                      ? `${stats.data.ticketsSold} / ${stats.data.seatsTotal}`
                      : '—'}
                </div>
                <div className="px-kpi__sub">
                  <span className="px-emerald" style={{ fontWeight: 700 }}>
                    {tx('Matched:', 'Đã khớp:')} {stats.data ? formatVnd(stats.data.moneyInVnd) : '—'}
                  </span>
                  <span>{stats.data ? `${stats.data.ticketsHeld} ${tx('held', 'đang giữ')}` : ''}</span>
                </div>
              </div>

              <div
                role="button"
                tabIndex={0}
                className={`px-kpi px-kpi--clickable ${
                  queuedCount > 0 ? 'px-kpi--crimson' : 'px-kpi--emerald'
                }`}
                onClick={() => onNavigate('/staff/payments')}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onNavigate('/staff/payments');
                  }
                }}
              >
                <div className="px-kpi__label">
                  <HelpTip
                    cue
                    en="Bank transfers that need manual review in 04 Finance — only broken ticket codes, wrong amounts, or uncoded transfers during an active checkout hold stop here. Non-ticket fund transfers auto-file into BTC Fund."
                    vi="Các khoản chuyển khoản cần Admin kiểm tra thủ công ở mục 04 Tài chính — chỉ giữ lại giao dịch sai mã vé, lệch tiền hoặc thiếu mã khi đang có đơn giữ chỗ. Tiền quỹ không phải vé sẽ tự vào Sổ Quỹ BTC."
                  >
                    {tx('PAYMENT QUEUE', 'HÀNG ĐỢI ĐỐI SOÁT')}
                  </HelpTip>
                  {stats.error ? (
                    <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
                  ) : !stats.data ? null : queuedCount > 0 ? (
                    <span className="px-badge px-badge--crimson">
                      <span className="px-led px-led--crimson" />
                      {tx('REVIEW', 'CẦN DUYỆT')}
                    </span>
                  ) : (
                    <span className="px-badge px-badge--emerald">{tx('CLEAR', 'TRỐNG')}</span>
                  )}
                </div>
                <div className={`px-kpi__val ${queuedCount > 0 ? 'px-crimson' : 'px-emerald'}`}>
                  {stats.data ? queuedCount : stats.loading ? '…' : '—'}
                </div>
                <div className="px-kpi__hint">
                  {lang === 'vi' ? (
                    <>
                      Giao dịch khớp mã <span className="px-code">YTxxxxxx</span> tự xác nhận vé &amp; tiền vào không
                      phải vé tự ghi Quỹ BTC — chỉ các khoản sai mã, lệch số tiền hoặc thiếu mã khi đang giữ chỗ mới nằm
                      chờ ở đây.
                    </>
                  ) : (
                    <>
                      Matched <span className="px-code">YTxxxxxx</span> tickets confirm auto &amp; non-ticket inflows
                      auto-file into BTC Fund — only broken codes, wrong amounts, or uncoded hold transfers wait here.
                    </>
                  )}
                </div>
                <div className="px-kpi__sub">
                  <span>
                    {!stats.data ? '—' : queuedCount > 0
                      ? tx('Attach or dismiss', 'Gắn đơn hoặc bỏ qua')
                      : tx('All clear', 'Không có giao dịch chờ')}
                  </span>
                  <span className="px-amber px-pixel">{tx('OPEN →', 'MỞ →')}</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Lower Telemetry Grid */}
      {canMarketing && (
        <div className="px-grid-2">
          {/* Top Links Snapshot */}
          <div className="px-panel">
            <div className="px-section-head">
              <div>
                <div className="px-section-title">
                  <HelpTip
                    cue
                    en="Top 5 tracked /p/ share links ranked by unique visitors. Manage all links and grab fresh codes in 02 Links."
                    vi="Top 5 link share /p/ có lượt truy cập duy nhất cao nhất. Quản lý toàn bộ và lấy link mới ở mục 02 Link Share."
                  >
                    {tx('TOP SHARE LINKS', 'TOP LINK HIỆU QUẢ NHẤT')}
                  </HelpTip>
                </div>
                <div className="px-section-sub">
                  {tx(
                    'Ranked by unique visits across active posts',
                    'Xếp hạng theo lượt truy cập duy nhất trên các bài đăng',
                  )}
                </div>
              </div>
              <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => onNavigate('/staff/links')}>
                {tx('MANAGE ALL →', 'QUẢN LÝ TẤT CẢ →')}
              </button>
            </div>

            {topLinks.length === 0 ? (
              <div className="px-empty">
                {links.error ? tx('Link feed unavailable.', 'Không tải được số liệu link.') : links.loading ? '…' : tx(
                  'No link traffic recorded yet. Claim a link in LINKS to start tracking.',
                  'Chưa có lượt truy cập nào. Nhận một link ở mục LINK SHARE để bắt đầu theo dõi.',
                )}
              </div>
            ) : (
              <div className="px-table-wrap">
                <table className="px-table">
                  <thead>
                    <tr>
                      <th>Link</th>
                      <th>{tx('Label', 'Nhãn')}</th>
                      <th className="px-num">{tx('Visits', 'Lượt xem')}</th>
                      <th className="px-num">{tx('Done', 'Hoàn thành')}</th>
                      <th className="px-num">
                        <HelpTip
                          en="Percentage of unique visitors from this link who completed the Wave 2 survey."
                          vi="Phần trăm lượt khách truy cập từ link này đã hoàn thành khảo sát Đợt 2."
                        >
                          {tx('Conv %', 'Tỷ lệ %')}
                        </HelpTip>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {topLinks.map((l) => (
                      <tr key={l.code}>
                        <td>
                          <span className="px-link-code">/p/{l.code}</span>
                          {l.platform && (
                            <span
                              className="px-badge px-badge--muted"
                              style={{ marginLeft: '6px', fontSize: '9px' }}
                            >
                              {platformLabel(l.platform, lang)}
                            </span>
                          )}
                        </td>
                        <td className="px-dim">{l.label ?? '—'}</td>
                        <td className="px-num">{l.metrics.visits.toLocaleString('en-US')}</td>
                        <td className="px-num">
                          {l.metrics.surveyCompletedAuth + l.metrics.surveyCompletedAnon}
                        </td>
                        <td className="px-num px-emerald">{l.metrics.visits ? `${l.metrics.conversionPct.toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Viral Fan Referrals (/r/) Pulse */}
          <div className="px-panel px-panel--accent-emerald">
            <div className="px-section-head">
              <div>
                <div className="px-section-title">
                  <HelpTip
                    cue
                    en="Staff-only snapshot of fan-shared /r/<code> viral invite links: total unique friend clicks, verified +5% boosts, conversion rate, and top 3 sharers. Separate from staff /p/ campaign links."
                    vi="Tóm tắt nội bộ (chỉ BTC xem) về phễu lan tỏa từ link mời /r/<code> của khán giả: tổng lượt click, lượt cộng thưởng +5%, tỷ lệ chuyển đổi và top 3 người chia sẻ. Tách biệt với link /p/."
                  >
                    {tx('VIRAL REFERRALS (/r/)', 'PHỄU GIỚI THIỆU (/r/)')}
                  </HelpTip>
                </div>
                <div className="px-section-sub">
                  {refTotals
                    ? tx(
                        `${refTotals.sharersWithClicks} of ${refTotals.activeReferrers} sharers driving clicks · staff-only`,
                        `${refTotals.sharersWithClicks} / ${refTotals.activeReferrers} người chia sẻ có lượt click · chỉ BTC xem`,
                      )
                    : tx('Fan-to-fan invite funnel snapshot', 'Tóm tắt lượt mời bạn bè của khán giả')}
                </div>
              </div>
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                onClick={() => onNavigate('/staff/links?tab=referrals')}
              >
                {tx('VIEW ALL →', 'XEM TẤT CẢ →')}
              </button>
            </div>

            {refTotals && (
              <div
                style={{
                  display: 'flex',
                  gap: '14px',
                  flexWrap: 'wrap',
                  marginBottom: '14px',
                  fontSize: '12.5px',
                }}
              >
                <span className="px-sky" style={{ fontWeight: 700 }}>
                  {tx('CLICKS:', 'CLICK:')} {refTotals.visits.toLocaleString('en-US')}
                </span>
                <span className="px-amber" style={{ fontWeight: 700 }}>
                  {tx('BOOSTS:', 'THƯỞNG +5%:')} {refTotals.creditedReferrals}
                </span>
                <span className="px-emerald" style={{ fontWeight: 700 }}>
                  {tx('COMPLETIONS / VISITS:', 'HOÀN THÀNH / LƯỢT XEM:')} {refTotals.visits ? `${refTotals.conversionPct.toFixed(1)}%` : '—'}
                </span>
                {refTotals.ticketsSold > 0 && survey.data?.sales.mode === 'live' && !survey.error && (
                  <span className="px-dim">
                    {refTotals.ticketsSold} {tx('valid tickets · face value', 'vé hợp lệ · mệnh giá')} {formatVnd(refTotals.revenueVnd)}
                  </span>
                )}
              </div>
            )}

            {topReferrers.length === 0 ? (
              <div className="px-empty">
                {referrals.error
                  ? tx('Referral funnel feed unavailable right now.', 'Tạm chưa tải được số liệu phễu giới thiệu /r/.')
                  : referrals.loading ? '…' : tx(
                      'No /r/ referral clicks recorded yet. Fan invite activity appears here as soon as sharers post their links.',
                      'Chưa có lượt click link /r/ nào. Hoạt động mời bạn bè sẽ hiện ngay khi khán giả bắt đầu chia sẻ link.',
                    )}
              </div>
            ) : (
              <div className="px-table-wrap">
                <table className="px-table">
                  <thead>
                    <tr>
                      <th>{tx('Sharer', 'Người chia sẻ')}</th>
                      <th>{tx('Link', 'Link')}</th>
                      <th className="px-num">{tx('Clicks', 'Click')}</th>
                      <th className="px-num">{tx('Boosts', 'Thưởng')}</th>
                      <th className="px-num">{tx('Conv %', 'Tỷ lệ %')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topReferrers.map((r) => (
                      <tr
                        key={r.userId}
                        style={{ cursor: 'pointer' }}
                        onClick={() => onNavigate('/staff/links?tab=referrals')}
                      >
                        <td style={{ fontWeight: 700 }}>
                          <div className="px-truncate" style={{ maxWidth: '170px' }}>
                            {r.name || r.email || '—'}
                          </div>
                        </td>
                        <td>
                          <span className="px-link-code">/r/{r.referralCode}</span>
                        </td>
                        <td className="px-num">{r.metrics.visits.toLocaleString('en-US')}</td>
                        <td className="px-num">
                          <span className="px-amber">{r.creditedReferrals}/3</span>
                        </td>
                        <td className="px-num px-emerald">{r.metrics.visits ? `${r.metrics.conversionPct.toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Admin: Recent Fund Ledger & Tier Split */}
          {isAdmin && (
            <div className="px-panel" style={{ gridColumn: '1 / -1' }}>
              <div className="px-section-head">
                <div>
                  <div className="px-section-title">
                    <HelpTip
                      cue
                      en="Latest 5 bank movements counted in the BTC Fund ('Sao kê') plus confirmed ticket counts per tier. Open 04 Finance to classify or edit public notes."
                      vi="5 giao dịch gần nhất được tính vào Quỹ BTC (Sao kê) cùng số vé đã bán theo từng hạng. Mở 04 Tài chính để phân loại hoặc sửa ghi chú công khai."
                    >
                      {tx('BTC FUND & TIER PULSE', 'QUỸ BTC & PHÂN BỔ HẠNG VÉ')}
                    </HelpTip>
                  </div>
                  <div className="px-section-sub">
                    {fund.data
                      ? `${fund.data.accountLabel} · ${tx('Synced', 'Đồng bộ')} ${formatTimeShort(fund.data.lastSyncedAt, lang)}`
                      : tx('Bank ledger snapshot', 'Tóm tắt sao kê ngân hàng')}
                  </div>
                </div>
                <button
                  type="button"
                  className="px-btn px-btn--sm px-btn--ghost"
                  onClick={() => onNavigate('/staff/payments')}
                >
                  {tx('SAO KÊ →', 'SAO KÊ →')}
                </button>
              </div>

              {fund.data && (
                <div
                  style={{
                    display: 'flex',
                    gap: '14px',
                    flexWrap: 'wrap',
                    marginBottom: '14px',
                    fontSize: '12.5px',
                  }}
                >
                  <span className="px-emerald" style={{ fontWeight: 700 }}>
                    {tx('IN:', 'THU:')} +{formatVnd(fund.data.totalInVnd)}
                  </span>
                  <span className="px-crimson" style={{ fontWeight: 700 }}>
                    {tx('OUT:', 'CHI:')} -{formatVnd(fund.data.totalOutVnd)}
                  </span>
                  <span className="px-dim">
                    {ticketPreview ? tx('PREVIEW TIERS:', 'HẠNG VÉ THỬ:') : tx('TIERS:', 'HẠNG VÉ:')}{' '}
                    {stats.data?.byTier.map((t) => `${t.id.toUpperCase()} ${t.sold}`).join(' · ') || '—'}
                  </span>
                </div>
              )}

              {fund.data && fund.data.recent.length > 0 ? (
                <div className="px-table-wrap">
                  <table className="px-table">
                    <thead>
                      <tr>
                        <th>
                          <HelpTip
                            en="+IN means money received into the BTC bank account; -OUT means a recorded show expense paid out."
                            vi="+THU là tiền chuyển vào tài khoản BTC; -CHI là khoản chi phí sự kiện đã thanh toán ra."
                          >
                            {tx('Dir', 'Thu/Chi')}
                          </HelpTip>
                        </th>
                        <th>{tx('Note', 'Nội dung')}</th>
                        <th>
                          <HelpTip
                            en="Ledger category assigned in 04 Finance (Fund, Ticket, Expense, or Other)."
                            vi="Phân loại giao dịch đặt ở mục 04 Tài chính (Quỹ, Vé, Chi phí hoặc Khác)."
                          >
                            {tx('Category', 'Phân loại')}
                          </HelpTip>
                        </th>
                        <th className="px-num">{tx('Amount', 'Số tiền')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fund.data.recent.slice(0, 5).map((entry) => (
                        <tr key={`${entry.id}-${entry.bankTime}`}>
                          <td>
                            <span
                              className={`px-badge ${
                                entry.direction === 'in' ? 'px-badge--emerald' : 'px-badge--crimson'
                              }`}
                            >
                              {entry.direction === 'in' ? tx('+IN', '+THU') : tx('-OUT', '-CHI')}
                            </span>
                          </td>
                          <td className="px-dim" style={{ maxWidth: '360px' }}>
                            <div className="px-truncate" title={entry.note}>
                              {entry.note}
                            </div>
                          </td>
                          <td>
                            <span className="px-badge px-badge--muted">{fundCategoryLabel(entry.category, lang)}</span>
                          </td>
                          <td
                            className={`px-num ${entry.direction === 'in' ? 'px-emerald' : 'px-crimson'}`}
                            style={{ fontWeight: 700 }}
                          >
                            {entry.direction === 'in' ? '+' : '-'}
                            {formatVnd(entry.amountVnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-empty">
                  {tx('No recent bank ledger entries loaded.', 'Chưa có giao dịch sao kê gần đây.')}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
