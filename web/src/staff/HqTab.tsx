import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  isApiError,
  type FundStatus,
  type Progress,
  type Role,
  type SiteBanner,
  type SiteBannerLevel,
  type StaffLink,
  type StaffStats,
  type StaffSurveySummary,
} from '../api';
import './bannerControl.css';
import { staffLocale, staffRoleLabel, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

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

function formatPct(num: number, den: number): string {
  if (den <= 0) return '0.0%';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function formatTimeShort(iso: string | null, lang: StaffLang): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(staffLocale(lang), {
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
  const [survey, setSurvey] = useState<FeedState<StaffSurveySummary>>({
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
      lastSyncAtRef.current = Date.now();
      if (!silent) setRefreshing(true);

      const tasks: Promise<void>[] = [];

      if (canMarketing) {
        if (!silent) setLinks((prev) => ({ ...prev, loading: true, error: null }));
        tasks.push(
          api
            .staffListLinks(false)
            .then((data) => setLinks({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              if (!silent) {
                setLinks((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );

        if (!silent) setSurvey((prev) => ({ ...prev, loading: true, error: null }));
        tasks.push(
          api
            .staffSurveySummary()
            .then((data) => setSurvey({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              if (!silent) {
                setSurvey((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );
      }

      if (isAdmin) {
        if (!silent) setStats((prev) => ({ ...prev, loading: true, error: null }));
        tasks.push(
          api
            .stats()
            .then((data) => setStats({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              if (!silent) {
                setStats((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );

        if (!silent) setFund((prev) => ({ ...prev, loading: true, error: null }));
        tasks.push(
          api
            .fundStatus(6)
            .then((data) => setFund({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              if (!silent) {
                setFund((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );

        if (!silent) setBannerFeed((prev) => ({ ...prev, loading: true, error: null }));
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
              if (!silent) {
                setBannerFeed((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );
      }

      if (role === 'door') {
        if (!silent) setDoorProgress((prev) => ({ ...prev, loading: true, error: null }));
        tasks.push(
          api
            .progress()
            .then((data) => setDoorProgress({ data, error: null, loading: false }))
            .catch((err: unknown) => {
              if (!silent) {
                setDoorProgress((prev) => ({ data: prev.data, error: errLabel(err, langRef.current), loading: false }));
              }
            }),
        );
      }

      await Promise.allSettled(tasks);
      setLastSynced(
        new Date().toLocaleTimeString(staffLocale(langRef.current), {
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
  const couponsIssued = survey.data?.couponsIssued ?? 0;

  const signupConvDisplay =
    totalVisits > 0
      ? formatPct(totalSignups, totalVisits)
      : formatPct(surveyAuth, surveyTotal);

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

  const feedFailures = [
    links.error ? `${tx('LINKS', 'LINK SHARE')}: ${links.error}` : null,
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
              <span className="px-led px-led--emerald" />
              {tx('MISSION CONTROL // HQ', 'TRUNG TÂM ĐIỀU HÀNH // TỔNG QUAN')}
            </div>
            <div className="px-section-sub">
              {tx(
                'Kodomare Yorushika Tribute · Hanoi · 11 Apr 2027 · Auto-sync 60s',
                'Kodomare Yorushika Tribute · Hà Nội · 11/04/2027 · Tự đồng bộ 60s',
              )}
              {lastSynced ? tx(` · Synced ${lastSynced}`, ` · Đồng bộ lúc ${lastSynced}`) : ''}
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
                {tx('EXPORT SURVEY', 'XUẤT KHẢO SÁT')}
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
            <strong className="px-pixel">{tx('PARTIAL TELEMETRY:', 'THIẾU MỘT SỐ DỮ LIỆU:')}</strong>{' '}
            {feedFailures.join(' · ')}
          </span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadAll()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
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
                {tx('EMERGENCY BANNER // LIVE SITE BROADCAST', 'BANNER KHẨN CẤP // PHÁT TOÀN TRANG')}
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
                <span className="px-badge px-badge--muted">
                  <span className="px-led px-banner-led--muted" />
                  {tx('OFF', 'ĐANG TẮT')}
                </span>
              ) : liveBannerLevel === 'critical' ? (
                <span className="px-badge px-badge--crimson">
                  <span className="px-led px-led--crimson" />
                  {tx('RED ALERT LIVE', 'ĐANG PHÁT (ĐỎ)')}
                </span>
              ) : (
                <span className="px-badge px-badge--amber">
                  <span className="px-led px-led--amber" />
                  {tx('YELLOW LIVE', 'ĐANG PHÁT (VÀNG)')}
                </span>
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
            <span className="px-badge px-badge--emerald">
              {tx('ROLE', 'VAI TRÒ')}: {staffRoleLabel(role, lang)}
            </span>
          </div>

          <div className="px-kpi-grid" style={{ marginBottom: '16px' }}>
            <div className="px-kpi px-kpi--emerald">
              <div className="px-kpi__label">
                <span>{tx('TICKETS SOLD', 'VÉ ĐÃ BÁN')}</span>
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
                    : tx('Loading hall progress…', 'Đang tải tiến độ khán phòng…')}
                </span>
              </div>
            </div>

            <div className="px-kpi px-kpi--amber">
              <div className="px-kpi__label">
                <span>{tx('VIP PACK REMINDER', 'NHẮC TRAO QUÀ VIP')}</span>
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
              <span>{tx('UNIQUE LINK VISITS', 'LƯỢT TRUY CẬP LINK')}</span>
              {links.error ? (
                <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
              ) : (
                <span className="px-badge px-badge--sky px-badge--num">
                  {claimedLinksCount} {tx('LIVE', 'ĐANG CHẠY')}
                </span>
              )}
            </div>
            <div className="px-kpi__val px-sky">
              {links.loading && !links.data ? '…' : totalVisits.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span>
                {totalStarts.toLocaleString('en-US')} {tx('survey starts', 'lượt mở khảo sát')}
              </span>
              <span>
                {readyLinksCount} {tx('ready', 'sẵn sàng')}
              </span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <span>{tx('SURVEY COMPLETED', 'KHẢO SÁT HOÀN THÀNH')}</span>
              {survey.error && <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>}
            </div>
            <div className="px-kpi__val px-lavender">
              {survey.loading && !survey.data ? '…' : surveyTotal.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span className="px-sky">
                {surveyAuth} {tx('AUTH', 'ĐĂNG NHẬP')}
              </span>
              <span>·</span>
              <span>
                {surveyAnon} {tx('ANON', 'ẨN DANH')}
              </span>
            </div>
          </div>

          <div className="px-kpi px-kpi--emerald">
            <div className="px-kpi__label">
              <span>{tx('SIGN-UP CONV %', 'TỶ LỆ ĐĂNG KÝ %')}</span>
              <span className="px-badge px-badge--emerald">
                {totalVisits > 0
                  ? tx('SIGNUP/VISIT', 'ĐK / TRUY CẬP')
                  : tx('AUTH SHARE', 'TỶ LỆ CÓ TK')}
              </span>
            </div>
            <div className="px-kpi__val px-emerald">
              {(links.loading && !links.data) || (survey.loading && !survey.data) ? '…' : signupConvDisplay}
            </div>
            <div className="px-kpi__sub">
              <span>
                {totalVisits > 0
                  ? tx(
                      `${totalSignups} sign-ups / ${totalVisits} visits`,
                      `${totalSignups} đăng ký / ${totalVisits} lượt xem`,
                    )
                  : tx(`${surveyAuth} auth / ${surveyTotal} total`, `${surveyAuth} có TK / ${surveyTotal} tổng`)}
              </span>
              <span>
                {tx('Survey auth:', 'Khảo sát có TK:')} {formatPct(surveyAuth, surveyTotal)}
              </span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <span>{tx('COUPONS ISSUED', 'MÃ GIẢM GIÁ ĐÃ PHÁT')}</span>
              <span className="px-badge px-badge--lavender px-badge--num">{tx('10% OFF', 'GIẢM 10%')}</span>
            </div>
            <div className="px-kpi__val">
              {survey.loading && !survey.data ? '…' : couponsIssued.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span>
                {tx('Claim rate:', 'Tỷ lệ nhận mã:')} {formatPct(couponsIssued, surveyTotal)}
              </span>
              <span>{survey.data?.version ?? 'wave2'}</span>
            </div>
          </div>

          {isAdmin && (
            <>
              <div className="px-kpi px-kpi--emerald">
                <div className="px-kpi__label">
                  <span>{tx('EVENT FUND BALANCE', 'SỐ DƯ QUỸ SỰ KIỆN')}</span>
                  {fund.error ? (
                    <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
                  ) : (
                    <span className="px-badge px-badge--emerald px-badge--num">{fundPct.toFixed(0)}%</span>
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
                  <span>{tx('TICKETS SOLD & REV', 'VÉ ĐÃ BÁN & DOANH THU')}</span>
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
                    {stats.data ? formatVnd(stats.data.moneyInVnd) : '—'}
                  </span>
                  <span>{stats.data ? `${stats.data.ticketsHeld} ${tx('held', 'đang giữ')}` : ''}</span>
                </div>
              </div>

              <button
                type="button"
                className={`px-kpi px-kpi--clickable ${
                  queuedCount > 0 ? 'px-kpi--crimson' : 'px-kpi--emerald'
                }`}
                onClick={() => onNavigate('/staff/payments')}
              >
                <div className="px-kpi__label">
                  <span>{tx('UNMATCHED QUEUE', 'CHỜ ĐỐI SOÁT')}</span>
                  {stats.error ? (
                    <span className="px-badge px-badge--crimson">{tx('OFFLINE', 'MẤT KẾT NỐI')}</span>
                  ) : queuedCount > 0 ? (
                    <span className="px-badge px-badge--crimson">
                      <span className="px-led px-led--crimson" />
                      {tx('REVIEW', 'CẦN DUYỆT')}
                    </span>
                  ) : (
                    <span className="px-badge px-badge--emerald">{tx('CLEAR', 'TRỐNG')}</span>
                  )}
                </div>
                <div className={`px-kpi__val ${queuedCount > 0 ? 'px-crimson' : 'px-emerald'}`}>
                  {stats.loading && !stats.data ? '…' : queuedCount}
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
                    {queuedCount > 0
                      ? tx('Attach or dismiss', 'Gắn đơn hoặc bỏ qua')
                      : tx('All clear', 'Không có giao dịch chờ')}
                  </span>
                  <span className="px-amber px-pixel">{tx('OPEN →', 'MỞ →')}</span>
                </div>
              </button>
            </>
          )}
        </div>
      )}

      {/* Lower Telemetry Grid */}
      {canMarketing && (
        <div className={isAdmin ? 'px-grid-2' : undefined}>
          {/* Top Links Snapshot */}
          <div className="px-panel">
            <div className="px-section-head">
              <div>
                <div className="px-section-title">{tx('TOP ATTRIBUTION LINKS', 'TOP LINK HIỆU QUẢ NHẤT')}</div>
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
                {tx(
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
                      <th className="px-num">{tx('Conv', 'Tỷ lệ')}</th>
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
                        <td className="px-num px-emerald">{l.metrics.conversionPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Admin: Recent Fund Ledger & Tier Split */}
          {isAdmin && (
            <div className="px-panel">
              <div className="px-section-head">
                <div>
                  <div className="px-section-title">{tx('BTC FUND & TIER PULSE', 'QUỸ BTC & PHÂN BỔ HẠNG VÉ')}</div>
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
                  {tx('SAO KE →', 'SAO KÊ →')}
                </button>
              </div>

              {fund.data && (
                <div
                  style={{
                    display: 'flex',
                    gap: '14px',
                    flexWrap: 'wrap',
                    marginBottom: '12px',
                    fontSize: '12px',
                  }}
                >
                  <span className="px-emerald" style={{ fontWeight: 700 }}>
                    {tx('IN:', 'THU:')} +{formatVnd(fund.data.totalInVnd)}
                  </span>
                  <span className="px-crimson" style={{ fontWeight: 700 }}>
                    {tx('OUT:', 'CHI:')} -{formatVnd(fund.data.totalOutVnd)}
                  </span>
                  <span className="px-dim">
                    {tx('TIERS:', 'HẠNG VÉ:')}{' '}
                    {stats.data?.byTier.map((t) => `${t.id.toUpperCase()} ${t.sold}`).join(' · ') || '—'}
                  </span>
                </div>
              )}

              {fund.data && fund.data.recent.length > 0 ? (
                <div className="px-table-wrap">
                  <table className="px-table">
                    <thead>
                      <tr>
                        <th>{tx('Dir', 'Thu/Chi')}</th>
                        <th>{tx('Note', 'Nội dung')}</th>
                        <th>{tx('Cat', 'Mục')}</th>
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
                          <td className="px-dim" style={{ maxWidth: '220px' }}>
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
