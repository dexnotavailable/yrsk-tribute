import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useLocation, useSearch } from 'wouter';
import {
  api,
  isApiError,
  qrPngDataUrl,
  type StaffLink,
  type StaffReferralRow,
  type StaffReferralStats,
  type StaffUpdateLinkPatch,
} from '../api';
import { HelpTip } from './HelpTip';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

const SHARE_ORIGIN = 'https://kodomare.com';

const PLATFORMS = [
  { value: '', label: { en: '—', vi: '—' } },
  { value: 'facebook', label: { en: 'FB', vi: 'FB' } },
  { value: 'tiktok', label: { en: 'TT', vi: 'TT' } },
  { value: 'instagram', label: { en: 'IG', vi: 'IG' } },
  { value: 'threads', label: { en: 'TH', vi: 'TH' } },
  { value: 'youtube', label: { en: 'YT', vi: 'YT' } },
  { value: 'discord', label: { en: 'DC', vi: 'DC' } },
  { value: 'flyer', label: { en: 'FLYER', vi: 'TỜ RƠI' } },
  { value: 'other', label: { en: 'OTHER', vi: 'KHÁC' } },
] as const;

function normalizePlatform(raw: string | null | undefined): string {
  switch ((raw ?? '').toLowerCase()) {
    case 'fb':
    case 'facebook':
      return 'facebook';
    case 'tt':
    case 'tiktok':
      return 'tiktok';
    case 'ig':
    case 'instagram':
      return 'instagram';
    case 'th':
    case 'threads':
      return 'threads';
    case 'yt':
    case 'youtube':
      return 'youtube';
    case 'dc':
    case 'discord':
      return 'discord';
    case 'flyer':
      return 'flyer';
    case 'other':
      return 'other';
    default:
      return '';
  }
}

function shareUrl(code: string): string {
  return `${SHARE_ORIGIN}/p/${code}`;
}

function referralShareUrl(code: string): string {
  return `${SHARE_ORIGIN}/r/${code}`;
}

function formatDateTimeShort(iso: string | null, lang: StaffLang): string {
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

function formatVnd(amount: number): string {
  if (amount <= 0) return '0đ';
  return `${Math.round(amount).toLocaleString('en-US')}đ`;
}

function detectPlatformFromUrl(url: string): string | null {
  const lower = url.toLowerCase();
  if (lower.includes('facebook.com') || lower.includes('fb.com') || lower.includes('fb.watch')) return 'facebook';
  if (lower.includes('tiktok.com')) return 'tiktok';
  if (lower.includes('instagram.com') || lower.includes('instagr.am')) return 'instagram';
  if (lower.includes('threads.net') || lower.includes('threads.com')) return 'threads';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('discord.gg') || lower.includes('discord.com')) return 'discord';
  return null;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to textarea fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function platformClass(platform: string | null): string {
  switch (normalizePlatform(platform)) {
    case 'facebook':
      return 'px-plat--fb';
    case 'tiktok':
      return 'px-plat--tt';
    case 'instagram':
      return 'px-plat--ig';
    case 'threads':
      return 'px-plat--th';
    case 'youtube':
      return 'px-plat--yt';
    case 'discord':
      return 'px-plat--dc';
    case 'flyer':
      return 'px-plat--flyer';
    default:
      return '';
  }
}

type LinkRowProps = {
  link: StaffLink;
  registerPostUrlRef: (code: string, el: HTMLInputElement | null) => void;
  onUpdated: (updated: StaffLink) => void;
  onError: (msg: string) => void;
};

function LinkRow({ link, registerPostUrlRef, onUpdated, onError }: LinkRowProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();

  const [postUrl, setPostUrl] = useState(link.postUrl ?? '');
  const [label, setLabel] = useState(link.label ?? '');
  const [savingField, setSavingField] = useState<string | null>(null);
  const [savedField, setSavedField] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const flashTimer = useRef<number | null>(null);

  useEffect(() => {
    setPostUrl(link.postUrl ?? '');
  }, [link.postUrl]);

  useEffect(() => {
    setLabel(link.label ?? '');
  }, [link.label]);

  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    };
  }, []);

  const flashSaved = (field: string) => {
    setSavedField(field);
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setSavedField(null), 1600);
  };

  const commitPatch = async (field: string, patch: StaffUpdateLinkPatch) => {
    setSavingField(field);
    try {
      const updated = await api.staffUpdateLink(link.code, patch);
      onUpdated(updated);
      flashSaved(field);
    } catch (err) {
      const msg = isApiError(err)
        ? `${err.code}: ${err.message}`
        : tx('Could not save link update', 'Không thể lưu thay đổi link');
      onError(msg);
    } finally {
      setSavingField(null);
    }
  };

  const handlePostUrlCommit = () => {
    const trimmed = postUrl.trim();
    const prev = (link.postUrl ?? '').trim();
    if (trimmed === prev) return;
    const patch: StaffUpdateLinkPatch = { postUrl: trimmed };
    if (!link.platform && trimmed) {
      const detected = detectPlatformFromUrl(trimmed);
      if (detected) patch.platform = detected;
    }
    void commitPatch('postUrl', patch);
  };

  const handleLabelCommit = () => {
    const trimmed = label.trim();
    const prev = (link.label ?? '').trim();
    if (trimmed === prev) return;
    void commitPatch('label', { label: trimmed });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>, onRevert: () => void) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      onRevert();
      e.currentTarget.blur();
    }
  };

  const handleCopy = async () => {
    await copyText(shareUrl(link.code));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const handleQrDownload = async () => {
    if (qrBusy) return;
    setQrBusy(true);
    try {
      const dataUrl = await qrPngDataUrl(shareUrl(link.code), 720);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `kodomare-p-${link.code}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      onError(err instanceof Error ? err.message : tx('Failed to generate QR PNG', 'Không thể tạo ảnh QR PNG'));
    } finally {
      setQrBusy(false);
    }
  };

  const isReady = !link.claimedBy && !link.archived;
  const doneTotal = link.metrics.surveyCompletedAuth + link.metrics.surveyCompletedAnon;

  return (
    <tr className={link.archived ? 'px-row--archived' : isReady ? 'px-row--ready' : undefined}>
      <td className="px-num px-muted">#{link.seq}</td>

      <td>
        <div className="px-link-cell">
          <span className="px-link-code">/p/{link.code}</span>
          <button
            type="button"
            className={`px-btn px-btn--sm ${copied ? 'px-btn--emerald' : 'px-btn--ghost'}`}
            title={tx(`Copy ${shareUrl(link.code)}`, `Sao chép ${shareUrl(link.code)}`)}
            onClick={() => void handleCopy()}
          >
            {copied ? tx('COPIED', 'ĐÃ CHÉP') : tx('COPY', 'CHÉP')}
          </button>
          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            title={tx('Download printable QR PNG', 'Tải ảnh QR PNG để in')}
            disabled={qrBusy}
            onClick={() => void handleQrDownload()}
          >
            {qrBusy ? '…' : 'QR'}
          </button>
        </div>
      </td>

      <td>
        <select
          aria-label={tx(`Platform for ${link.code}`, `Nền tảng cho ${link.code}`)}
          className={`px-select px-plat-select ${platformClass(link.platform)}`}
          value={normalizePlatform(link.platform)}
          disabled={savingField !== null}
          onChange={(e) => void commitPatch('platform', { platform: e.target.value })}
        >
          {PLATFORMS.map((p) => (
            <option key={p.value || 'none'} value={p.value}>
              {p.label[lang]}
            </option>
          ))}
        </select>
      </td>

      <td style={{ minWidth: '160px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <input
            ref={(el) => registerPostUrlRef(link.code, el)}
            type="url"
            className="px-input px-input--inline"
            value={postUrl}
            placeholder={tx('Paste FB/TikTok/IG post URL…', 'Dán link bài đăng FB/TikTok/IG…')}
            aria-label={tx(`Post URL for ${link.code}`, `Link bài đăng cho ${link.code}`)}
            onChange={(e) => setPostUrl(e.target.value)}
            onBlur={handlePostUrlCommit}
            onKeyDown={(e) => handleKeyDown(e, () => setPostUrl(link.postUrl ?? ''))}
          />
          {savedField === 'postUrl' && <span className="px-saved-flash">{tx('SAVED', 'ĐÃ LƯU')}</span>}
          {link.postUrl && (
            <a
              href={link.postUrl}
              target="_blank"
              rel="noreferrer"
              className="px-btn px-btn--sm px-btn--ghost"
              title={tx('Open post URL in new tab', 'Mở link bài đăng trong tab mới')}
            >
              ↗
            </a>
          )}
        </div>
      </td>

      <td style={{ minWidth: '140px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <input
            type="text"
            className="px-input px-input--inline"
            value={label}
            placeholder={tx('Campaign / post note…', 'Ghi chú chiến dịch / bài đăng…')}
            aria-label={tx(`Label for ${link.code}`, `Nhãn cho ${link.code}`)}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={handleLabelCommit}
            onKeyDown={(e) => handleKeyDown(e, () => setLabel(link.label ?? ''))}
          />
          {(savedField === 'label' || savedField === 'platform') && (
            <span className="px-saved-flash">{tx('SAVED', 'ĐÃ LƯU')}</span>
          )}
        </div>
      </td>

      <td className="px-num" style={{ fontWeight: 700 }}>
        {link.metrics.visits.toLocaleString('en-US')}
      </td>

      <td className="px-num px-dim">{link.metrics.surveyStarts.toLocaleString('en-US')}</td>

      <td className="px-num">
        <div>{doneTotal.toLocaleString('en-US')}</div>
        <div style={{ fontSize: '11px', fontWeight: 600 }} className="px-muted">
          <span className="px-sky">
            {link.metrics.surveyCompletedAuth}
            {tx('A', ' TK')}
          </span>{' '}
          /{' '}
          <span>
            {link.metrics.surveyCompletedAnon}
            {tx('U', ' Ẩn')}
          </span>
        </div>
      </td>

      <td className={`px-num ${link.metrics.conversionPct >= 20 ? 'px-emerald' : 'px-dim'}`}>
        {link.metrics.conversionPct.toFixed(1)}%
      </td>

      <td className="px-num">
        <div>{link.metrics.ticketsSold}</div>
        <div style={{ fontSize: '11px', fontWeight: 600 }} className="px-emerald">
          {formatVnd(link.metrics.revenueVnd)}
        </div>
      </td>

      <td>
        {isReady ? (
          <span className="px-badge px-badge--ready">
            <span className="px-led px-led--emerald" />
            {tx('READY', 'SẴN SÀNG')}
          </span>
        ) : link.archived ? (
          <span className="px-badge px-badge--crimson">{tx('ARCHIVED', 'ĐÃ LƯU TRỮ')}</span>
        ) : (
          <span className="px-dim">{link.claimedBy ?? '—'}</span>
        )}
      </td>

      <td>
        <button
          type="button"
          className={`px-btn px-btn--sm ${link.archived ? 'px-btn--sky' : 'px-btn--crimson'}`}
          disabled={savingField !== null}
          onClick={() => void commitPatch('archived', { archived: !link.archived })}
        >
          {link.archived ? tx('RESTORE', 'KHÔI PHỤC') : tx('ARCHIVE', 'LƯU TRỮ')}
        </button>
      </td>
    </tr>
  );
}

function ReferralRowItem({ row, rank }: { row: StaffReferralRow; rank: number }) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await copyText(referralShareUrl(row.referralCode));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const doneTotal = row.metrics.surveyCompletedAuth + row.metrics.surveyCompletedAnon;
  const maxed = row.creditedReferrals >= 3 || row.discountPct >= 25;

  return (
    <tr>
      <td className="px-num px-muted">#{rank}</td>

      <td>
        <div className="px-link-cell">
          <span className="px-link-code">/r/{row.referralCode}</span>
          <button
            type="button"
            className={`px-btn px-btn--sm ${copied ? 'px-btn--emerald' : 'px-btn--ghost'}`}
            title={tx(`Copy ${referralShareUrl(row.referralCode)}`, `Sao chép ${referralShareUrl(row.referralCode)}`)}
            onClick={() => void handleCopy()}
          >
            {copied ? tx('COPIED', 'ĐÃ CHÉP') : tx('COPY', 'CHÉP')}
          </button>
        </div>
      </td>

      <td>
        <div style={{ fontWeight: 700, color: 'var(--px-text)' }}>
          {row.name || <span className="px-muted">{tx('(no name)', '(chưa có tên)')}</span>}
        </div>
        <div className="px-dim px-code" style={{ fontSize: '11.5px' }}>
          {row.email ?? '—'}
        </div>
      </td>

      <td className="px-num" style={{ fontWeight: 700 }}>
        {row.metrics.visits.toLocaleString('en-US')}
      </td>

      <td className="px-num px-dim">{row.metrics.surveyStarts.toLocaleString('en-US')}</td>

      <td className="px-num">
        <div>{doneTotal.toLocaleString('en-US')}</div>
        <div style={{ fontSize: '11px', fontWeight: 600 }} className="px-muted">
          <span className="px-sky">
            {row.metrics.surveyCompletedAuth}
            {tx('A', ' TK')}
          </span>{' '}
          /{' '}
          <span>
            {row.metrics.surveyCompletedAnon}
            {tx('U', ' Ẩn')}
          </span>
        </div>
      </td>

      <td className="px-num">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <span className={`px-badge px-badge--num ${maxed ? 'px-badge--emerald' : row.creditedReferrals > 0 ? 'px-badge--sky' : 'px-badge--muted'}`}>
            {row.creditedReferrals}/3
          </span>
          <span className={`px-badge px-badge--num ${row.discountPct >= 25 ? 'px-badge--amber' : 'px-badge--lavender'}`}>
            {row.discountPct}%
          </span>
        </div>
      </td>

      <td className={`px-num ${row.metrics.conversionPct >= 20 ? 'px-emerald' : 'px-dim'}`}>
        {row.metrics.conversionPct.toFixed(1)}%
      </td>

      <td className="px-num">
        <div>{row.metrics.ticketsSold}</div>
        <div style={{ fontSize: '11px', fontWeight: 600 }} className="px-emerald">
          {formatVnd(row.metrics.revenueVnd)}
        </div>
      </td>

      <td className="px-dim" style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
        {formatDateTimeShort(row.lastActivityAt, lang)}
      </td>
    </tr>
  );
}

function FanReferralsView() {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const langRef = useRef(lang);
  langRef.current = lang;

  const [stats, setStats] = useState<StaffReferralStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.staffReferralStats(200);
      setStats(data);
    } catch (err) {
      setError(
        isApiError(err)
          ? `${err.code}: ${err.message}`
          : langRef.current === 'vi'
            ? 'Không thể tải thống kê link giới thiệu /r/'
            : 'Failed to load /r/ referral funnel stats',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  const filteredRows = useMemo(() => {
    const list = stats?.referrers ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((r) => {
      if (r.referralCode.toLowerCase().includes(needle)) return true;
      if (r.name && r.name.toLowerCase().includes(needle)) return true;
      if (r.email && r.email.toLowerCase().includes(needle)) return true;
      return false;
    });
  }, [stats, query]);

  const totals = stats?.totals;

  return (
    <>
      {/* Header Bar */}
      <div className="px-panel px-panel--tight px-panel--accent-emerald">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="px-section-title">
              <span className="px-led px-led--emerald" />
              <HelpTip
                cue
                en="Staff-only viral funnel analytics for fan-shared /r/<code> invite links. Separate from staff /p/ campaign links — tracks unique friend clicks, survey starts, signups, +5% boosts, and referred ticket sales."
                vi="Thống kê nội bộ (chỉ BTC xem) cho link giới thiệu /r/<code> của khán giả. Tách biệt với link chiến dịch /p/ — đo lượt click từ bạn bè, mở khảo sát, đăng ký, thưởng +5% và vé bán ra."
              >
                {tx('FAN REFERRALS (/r/) // VIRAL FUNNEL', 'LINK GIỚI THIỆU (/r/) // PHỄU LAN TỎA')}
              </HelpTip>
            </div>
            <div className="px-section-sub">
              {tx(
                'Personal invite links earned by signed-in Wave 2 finishers (+5% per friend, up to 25% max · staff-only metrics)',
                'Link mời bạn bè của khán giả hoàn thành Đợt 2 (+5% mỗi bạn, tối đa 25% · số liệu chỉ hiển thị cho BTC)',
              )}
            </div>
          </div>

          <div className="px-toolbar">
            <button
              type="button"
              className="px-btn px-btn--sm px-btn--ghost"
              disabled={loading}
              onClick={() => void loadReferrals()}
            >
              {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadReferrals()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
      )}

      {/* 5-Card KPI Strip */}
      <div className="px-kpi-grid">
        <div className="px-kpi px-kpi--sky">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Unique visitor clicks across all fan /r/<code> links (separate from staff /p/ campaign links; owner self-clicks are excluded automatically)."
              vi="Tổng lượt khách duy nhất bấm vào các link /r/<code> của khán giả (tách biệt với link /p/ của BTC; tự lọc bỏ lượt chủ link tự bấm)."
            >
              {tx('REFERRAL CLICKS', 'LƯỢT CLICK /r/')}
            </HelpTip>
            {totals && (
              <span className="px-badge px-badge--sky px-badge--num">
                {totals.sharersWithClicks} {tx('SHARING', 'CÓ CLICK')}
              </span>
            )}
          </div>
          <div className="px-kpi__val px-sky">
            {loading && !totals ? '…' : (totals?.visits ?? 0).toLocaleString('en-US')}
          </div>
          <div className="px-kpi__sub">
            <span>
              {totals ? `${totals.activeReferrers} ${tx('total referral codes', 'mã /r/ đã cấp')}` : '—'}
            </span>
          </div>
        </div>

        <div className="px-kpi px-kpi--lavender">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Unique referred friends who clicked a fan's /r/ link and started answering the Wave 2 survey, plus how many signed up."
              vi="Số bạn bè duy nhất vào từ link /r/ và bắt đầu trả lời khảo sát Đợt 2, kèm tổng số lượt đăng ký tài khoản."
            >
              {tx('SURVEY STARTS', 'LƯỢT MỞ KHẢO SÁT')}
            </HelpTip>
          </div>
          <div className="px-kpi__val px-lavender">
            {loading && !totals ? '…' : (totals?.surveyStarts ?? 0).toLocaleString('en-US')}
          </div>
          <div className="px-kpi__sub">
            <span>
              {totals ? `${totals.signups.toLocaleString('en-US')} ${tx('referred sign-ups', 'lượt đăng ký')}` : '—'}
            </span>
          </div>
        </div>

        <div className="px-kpi px-kpi--emerald">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Percentage of /r/ referral clicks that completed the Wave 2 survey (Signed-in + Anonymous completions ÷ Referral Clicks)."
              vi="Phần trăm lượt bấm link /r/ hoàn thành khảo sát Đợt 2 (Tổng hoàn thành Có TK + Ẩn danh ÷ Tổng lượt click /r/)."
            >
              {tx('VIRAL CONVERSION %', 'TỶ LỆ CHUYỂN ĐỔI %')}
            </HelpTip>
          </div>
          <div className="px-kpi__val px-emerald">
            {loading && !totals ? '…' : `${(totals?.conversionPct ?? 0).toFixed(1)}%`}
          </div>
          <div className="px-kpi__sub">
            <span className="px-sky">
              {totals?.surveyCompletedAuth ?? 0} {tx('signed-in', 'có TK')}
            </span>
            <span>·</span>
            <span>
              {totals?.surveyCompletedAnon ?? 0} {tx('anon', 'ẩn danh')}
            </span>
          </div>
        </div>

        <div className="px-kpi px-kpi--amber">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Verified signed-in friends who earned a sharer +5% extra off (10% base -> up to 25% max at 3 friends; self-referrals and duplicate accounts are blocked)."
              vi="Số lượt bạn bè đã đăng nhập và hoàn thành khảo sát giúp chủ link nhận thưởng +5% (mức nền 10% -> tối đa 25% với 3 bạn; chặn tự giới thiệu & trùng tài khoản)."
            >
              {tx('CREDITED BOOSTS', 'LƯỢT THƯỞNG +5%')}
            </HelpTip>
            <span className="px-badge px-badge--amber px-badge--num">+5% / {tx('FRIEND', 'BẠN')}</span>
          </div>
          <div className="px-kpi__val px-amber">
            {loading && !totals ? '…' : (totals?.creditedReferrals ?? 0).toLocaleString('en-US')}
          </div>
          <div className="px-kpi__sub">
            <span>{tx('Cap: 3 boosts (25% max)', 'Trần: 3 lượt (tối đa 25%)')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--emerald">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Confirmed paid tickets and VND revenue from buyers who originally signed up or completed Wave 2 through a fan's /r/ invite link."
              vi="Số vé đã thanh toán và doanh thu VND từ những khán giả đã vào trang qua link giới thiệu /r/ của bạn bè."
            >
              {tx('REFERRED TICKETS / VND', 'VÉ & DOANH THU /r/')}
            </HelpTip>
          </div>
          <div className="px-kpi__val">{loading && !totals ? '…' : totals?.ticketsSold ?? 0}</div>
          <div className="px-kpi__sub">
            <span className="px-emerald" style={{ fontWeight: 700 }}>
              {formatVnd(totals?.revenueVnd ?? 0)}
            </span>
            <span>{tx('attributed sales', 'doanh số ghi nhận')}</span>
          </div>
        </div>
      </div>

      {/* Referrers Leaderboard Table */}
      <div className="px-panel">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span>{tx('REFERRAL SHARERS LEDGER', 'BẢNG XẾP HẠNG NGƯỜI CHIA SẺ /r/')}</span>
              <span className="px-count">({filteredRows.length})</span>
            </div>
            <div className="px-section-sub">
              {tx(
                'Ranked by unique /r/ clicks and credited boosts · click COPY to inspect a fan invite URL',
                'Xếp hạng theo lượt click /r/ và lượt thưởng +5% · bấm CHÉP để sao chép link mời của khán giả',
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flex: '1 1 240px', maxWidth: '380px' }}>
            <input
              type="search"
              className="px-input px-input--sm"
              style={{ width: '100%' }}
              placeholder={tx('Search name, email, or /r/code…', 'Tìm tên, email hoặc mã /r/…')}
              aria-label={tx('Filter referral sharers', 'Lọc danh sách người chia sẻ /r/')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => setQuery('')}>
                {tx('CLEAR', 'XÓA')}
              </button>
            )}
          </div>
        </div>

        {loading && !stats ? (
          <div className="px-empty">{tx('Loading fan referral funnel…', 'Đang tải phễu giới thiệu /r/…')}</div>
        ) : filteredRows.length === 0 ? (
          <div className="px-empty">
            {query.trim()
              ? tx('No sharers match that search.', 'Không tìm thấy người chia sẻ nào khớp bộ lọc.')
              : tx(
                  'No fan referral links have been generated yet. Completed signed-in Wave 2 accounts appear here automatically.',
                  'Chưa có link giới thiệu /r/ nào. Tài khoản hoàn thành khảo sát Đợt 2 sẽ tự động xuất hiện ở đây.',
                )}
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th className="px-num">#</th>
                  <th>
                    <HelpTip
                      en="Personal kodomare.com/r/<code> invite link assigned to each signed-in Wave 2 finisher."
                      vi="Link mời cá nhân kodomare.com/r/<code> cấp riêng cho từng khán giả hoàn thành khảo sát Đợt 2."
                    >
                      {tx('Referral Link', 'Link giới thiệu')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Account holder who owns and shared this /r/ invite link."
                      vi="Chủ tài khoản đang sở hữu và chia sẻ link giới thiệu /r/ này."
                    >
                      {tx('Sharer', 'Người chia sẻ')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Unique visitors who opened this /r/ link (self-clicks by the sharer are excluded)."
                      vi="Số người dùng duy nhất đã bấm vào link /r/ này (không tính chủ link tự bấm)."
                    >
                      {tx('Clicks', 'Lượt click')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Unique referred visitors who started the Wave 2 survey after clicking this /r/ link."
                      vi="Số khách từ link /r/ này đã mở và bắt đầu làm khảo sát Đợt 2."
                    >
                      {tx('Starts', 'Bắt đầu')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Completed Wave 2 surveys from this /r/ link: Signed-in (A — eligible to credit +5%) vs Anonymous (U — no boost)."
                      vi="Lượt hoàn thành Đợt 2 từ link /r/: Có tài khoản (TK — đủ điều kiện cộng +5%) và Ẩn danh (Ẩn — chưa được cộng)."
                    >
                      {tx('Completed (A/U)', 'Hoàn thành (TK/Ẩn)')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Credited friend boosts (out of 3 max) and the sharer's current account discount tier (10% base -> 15% -> 20% -> 25% max)."
                      vi="Số lượt giới thiệu được tính thưởng (tối đa 3) và mức giảm giá hiện tại của chủ link (10% nền -> 15% -> 20% -> 25% tối đa)."
                    >
                      {tx('Credited / Tier', 'Thưởng / Mức giảm')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Viral conversion rate: percentage of unique /r/ clicks that completed the Wave 2 survey (green at 20%+)."
                      vi="Tỷ lệ chuyển đổi lan tỏa: phần trăm lượt click /r/ đã hoàn thành khảo sát Đợt 2 (xanh lá từ 20%)."
                    >
                      {tx('Conv %', 'Tỷ lệ %')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Confirmed paid tickets and VND revenue purchased by friends referred via this /r/ link."
                      vi="Số vé đã thanh toán và doanh thu VND từ những bạn bè được giới thiệu qua link /r/ này."
                    >
                      {tx('Tickets / VND', 'Vé / VND')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Most recent click, survey activity, or credited referral recorded for this /r/ link."
                      vi="Thời điểm gần nhất phát sinh lượt click, khảo sát hoặc cộng thưởng trên link /r/ này."
                    >
                      {tx('Last Activity', 'Hoạt động gần nhất')}
                    </HelpTip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => (
                  <ReferralRowItem key={row.userId} row={row} rank={idx + 1} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export function LinksTab() {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const activeSubTab: 'links' | 'referrals' = useMemo(
    () => (new URLSearchParams(search).get('tab') === 'referrals' ? 'referrals' : 'links'),
    [search],
  );
  const langRef = useRef(lang);
  langRef.current = lang;

  const [links, setLinks] = useState<StaffLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [claiming, setClaiming] = useState(false);
  const [claimFlash, setClaimFlash] = useState<string | null>(null);
  const [spawning, setSpawning] = useState(false);

  const [showCustom, setShowCustom] = useState(false);
  const [customSlug, setCustomSlug] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [creatingCustom, setCreatingCustom] = useState(false);

  const postUrlRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const pendingFocusCode = useRef<string | null>(null);

  const registerPostUrlRef = useCallback((code: string, el: HTMLInputElement | null) => {
    if (el) postUrlRefs.current.set(code, el);
    else postUrlRefs.current.delete(code);
  }, []);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.staffListLinks(showArchived);
      setLinks(data);
    } catch (err) {
      setError(
        isApiError(err)
          ? `${err.code}: ${err.message}`
          : langRef.current === 'vi'
            ? 'Không thể tải danh sách link'
            : 'Failed to load links',
      );
    } finally {
      setLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  // Auto-focus newly claimed link's Post URL input once table updates
  useEffect(() => {
    const code = pendingFocusCode.current;
    if (!code) return;
    const input = postUrlRefs.current.get(code);
    if (input) {
      pendingFocusCode.current = null;
      input.focus();
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [links]);

  const sortedLinks = useMemo(() => [...links].sort((a, b) => b.seq - a.seq), [links]);

  const readyLink = useMemo(
    () => sortedLinks.find((l) => !l.claimedBy && !l.archived) ?? null,
    [sortedLinks],
  );

  const localPreviewOrigin =
    typeof window !== 'undefined' && window.location.hostname !== 'kodomare.com'
      ? window.location.origin
      : null;

  const handleCopyAndClaim = async () => {
    if (!readyLink || claiming) return;
    const targetCode = readyLink.code;
    const fullUrl = shareUrl(targetCode);

    // Copy immediately within click gesture so browsers allow clipboard write
    const copied = await copyText(fullUrl);
    setClaiming(true);
    setError(null);
    setClaimFlash(
      copied
        ? tx(`COPIED + CLAIMED /p/${targetCode}!`, `ĐÃ CHÉP + NHẬN /p/${targetCode}!`)
        : tx(`CLAIMED /p/${targetCode} (COPY BLOCKED)`, `ĐÃ NHẬN /p/${targetCode} (CHẶN SAO CHÉP)`),
    );

    try {
      await api.staffClaimLink(targetCode);
      // Immediately spawn a fresh unclaimed link so the grab bar stays loaded
      try {
        await api.staffCreateLink();
      } catch {
        // Non-fatal: marketer can still click Spawn Ready Link
      }
      pendingFocusCode.current = targetCode;
      await loadLinks();
    } catch (err) {
      setError(isApiError(err) ? `${err.code}: ${err.message}` : tx('Failed to claim link', 'Không thể nhận link'));
    } finally {
      setClaiming(false);
      window.setTimeout(() => setClaimFlash(null), 2600);
    }
  };

  const handleSpawnReady = async () => {
    if (spawning) return;
    setSpawning(true);
    setError(null);
    try {
      await api.staffCreateLink();
      await loadLinks();
    } catch (err) {
      setError(isApiError(err) ? `${err.code}: ${err.message}` : tx('Could not spawn link', 'Không thể tạo link mới'));
    } finally {
      setSpawning(false);
    }
  };

  const handleCreateCustom = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = customSlug.trim().toLowerCase();
    if (!cleaned) {
      setError(
        tx(
          'Enter a custom slug (2–32 chars, a–z, 0–9, -, _).',
          'Nhập mã link tùy chỉnh (2–32 ký tự: a–z, 0–9, -, _).',
        ),
      );
      return;
    }
    setCreatingCustom(true);
    setError(null);
    try {
      const created = await api.staffCreateLink({
        customCode: cleaned,
        label: customLabel.trim() || null,
      });
      setCustomSlug('');
      setCustomLabel('');
      setShowCustom(false);
      pendingFocusCode.current = created.code;
      await loadLinks();
    } catch (err) {
      setError(isApiError(err) ? err.message : tx('Failed to create custom slug', 'Không thể tạo link tùy chỉnh'));
    } finally {
      setCreatingCustom(false);
    }
  };

  const handleRowUpdated = useCallback((updated: StaffLink) => {
    setLinks((prev) =>
      prev
        .map((row) => (row.code === updated.code ? updated : row))
        .filter((row) => showArchived || !row.archived),
    );
  }, [showArchived]);

  const totalVisits = sortedLinks.reduce((s, l) => s + l.metrics.visits, 0);
  const totalTickets = sortedLinks.reduce((s, l) => s + l.metrics.ticketsSold, 0);

  const subnavBar = (
    <div className="px-panel px-panel--tight">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div
          className="px-subnav"
          role="tablist"
          aria-label={tx('Links and referrals switcher', 'Chuyển đổi giữa Link Share (/p/) và Giới thiệu (/r/)')}
        >
          <HelpTip
            mode="wrap"
            en="Staff-managed opaque /p/<code> links for social posts, posters, flyers, and partner shoutouts."
            vi="Link rút gọn /p/<code> do BTC tạo và quản lý để gắn vào bài đăng mạng xã hội, poster, tờ rơi."
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'links'}
              className={`px-btn ${activeSubTab === 'links' ? 'px-btn--amber' : 'px-btn--ghost'}`}
              onClick={() => setLocation('/staff/links')}
            >
              {tx('SHARE LINKS (/p/)', 'LINK SHARE (/p/)')}
            </button>
          </HelpTip>
          <HelpTip
            mode="wrap"
            en="Staff-only viral funnel analytics for fan-shared /r/<code> invite links (clicks, starts, signups, credited +5% boosts, and referred tickets)."
            vi="Thống kê phễu lan tỏa nội bộ cho các link giới thiệu /r/<code> do khán giả chia sẻ (click, mở khảo sát, đăng ký, thưởng +5% và vé bán ra)."
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'referrals'}
              className={`px-btn ${activeSubTab === 'referrals' ? 'px-btn--emerald' : 'px-btn--ghost'}`}
              onClick={() => setLocation('/staff/links?tab=referrals')}
            >
              {tx('FAN REFERRALS (/r/)', 'GIỚI THIỆU (/r/)')}
            </button>
          </HelpTip>
          <HelpTip
            mode="cue"
            ariaLabel={tx('Difference between /p/ and /r/ links', 'Phân biệt link /p/ và link /r/')}
            en="/p/ links track staff marketing posts; /r/ links are personal fan invites (+5% per signed-in friend, max 25%). Both funnels stay strictly separate."
            vi="Link /p/ đo hiệu quả bài đăng của BTC; link /r/ là link mời bạn bè của khán giả (+5% mỗi bạn đăng nhập, tối đa 25%). Hai hệ đo lường hoàn toàn tách biệt."
          />
        </div>

        <span className="px-muted px-mono" style={{ fontSize: '11px' }}>
          {tx('ROUTE', 'ĐƯỜNG DẪN')}: {activeSubTab === 'referrals' ? '/staff/links?tab=referrals' : '/staff/links'}
        </span>
      </div>
    </div>
  );

  if (activeSubTab === 'referrals') {
    return (
      <>
        {subnavBar}
        <FanReferralsView />
      </>
    );
  }

  return (
    <>
      {subnavBar}

      {/* NEXT READY LINK Grab Bar */}
      <div className="px-grab-bar">
        <div className="px-grab-bar__main">
          <div className="px-grab-bar__left">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <HelpTip
                underline={false}
                cue
                en="Opaque /p/ short links hide ugly tracking parameters from fans while still recording visits, survey starts, signups, and ticket sales per post."
                vi="Link rút gọn /p/ ẩn toàn bộ tham số theo dõi dài dòng trước mắt khán giả nhưng vẫn đo chính xác lượt xem, khảo sát, đăng ký và doanh số vé của từng bài."
              >
                <span className="px-badge px-badge--ready">
                  <span className="px-led px-led--emerald" />
                  {tx('NEXT READY LINK', 'LINK SẴN SÀNG TIẾP THEO')}
                </span>
              </HelpTip>
              {readyLink && <span className="px-muted px-count" style={{ fontSize: '12px' }}>#{readyLink.seq}</span>}
              {claimFlash && <span className="px-badge px-badge--emerald">{claimFlash}</span>}
            </div>

            {readyLink ? (
              <>
                <div className="px-grab-bar__url">{shareUrl(readyLink.code)}</div>
                <div className="px-dim" style={{ fontSize: '11px' }}>
                  {tx(
                    '1-click grabs this link, copies it, spawns the next fresh code, and focuses the Post URL cell below.',
                    'Bấm 1 lần để nhận và chép link này, tự tạo sẵn mã mới tiếp theo, rồi nhảy ngay vào ô Link bài đăng bên dưới.',
                  )}
                  {localPreviewOrigin && (
                    <>
                      {' '}
                      · {tx('Local test:', 'Thử local:')}{' '}
                      <a
                        href={`${localPreviewOrigin}/p/${readyLink.code}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-sky"
                        style={{ textDecoration: 'underline' }}
                      >
                        {localPreviewOrigin}/p/{readyLink.code}
                      </a>
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="px-dim" style={{ fontSize: '13px', marginTop: '4px' }}>
                {tx(
                  'All active short links have been claimed. Spawn a fresh code to keep the grab bar armed.',
                  'Tất cả link rút gọn đang hoạt động đều đã được nhận. Tạo thêm mã mới để sẵn sàng lấy nhanh.',
                )}
              </div>
            )}
          </div>

          <div className="px-grab-bar__actions">
            {readyLink ? (
              <span className="px-tip-pair">
                <button
                  type="button"
                  className="px-btn px-btn--amber px-btn--lg"
                  disabled={claiming}
                  onClick={() => void handleCopyAndClaim()}
                >
                  {claiming
                    ? tx('CLAIMING…', 'ĐANG NHẬN…')
                    : claimFlash
                      ? tx('COPIED + CLAIMED!', 'ĐÃ CHÉP + NHẬN!')
                      : tx('COPY & CLAIM', 'CHÉP & NHẬN LINK')}
                </button>
                <HelpTip
                  mode="cue"
                  ariaLabel={tx('How Copy & Claim works', 'Giải thích nút Chép & Nhận link')}
                  en="Assigns this unclaimed /p/ link to your staff name, copies kodomare.com/p/code to your clipboard, automatically prepares the next fresh link, and focuses its Post URL input below."
                  vi="Gán link /p/ chưa dùng này cho tên bạn, chép sẵn kodomare.com/p/mã vào bộ nhớ tạm, tự tạo thêm link mới dự phòng và nhảy ngay vào ô Link bài đăng bên dưới."
                />
              </span>
            ) : (
              <button
                type="button"
                className="px-btn px-btn--amber px-btn--lg"
                disabled={spawning}
                onClick={() => void handleSpawnReady()}
              >
                {spawning ? tx('SPAWNING…', 'ĐANG TẠO…') : tx('SPAWN READY LINK', 'TẠO LINK SẴN SÀNG')}
              </button>
            )}

            <span className="px-tip-pair">
              <button
                type="button"
                className={`px-btn ${showCustom ? 'px-btn--sky' : 'px-btn--ghost'}`}
                onClick={() => setShowCustom((v) => !v)}
              >
                {showCustom ? tx('CLOSE SLUG', 'ĐÓNG TẠO MÃ') : tx('+ CUSTOM SLUG', '+ TẠO LINK RIÊNG')}
              </button>
              <HelpTip
                mode="cue"
                ariaLabel={tx('About Custom Slugs', 'Giải thích Tạo link riêng')}
                en="Create a human-readable link like kodomare.com/p/hanoi-flyer-01 for printed posters, cafe standees, or partner shoutouts."
                vi="Tạo đường dẫn dễ đọc như kodomare.com/p/hanoi-flyer-01 để in lên poster, standee quán cafe hoặc gửi đối tác truyền thông."
              />
            </span>

            <span className="px-tip-pair">
              <label className="px-check">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                />
                {tx('SHOW ARCHIVED', 'HIỆN ĐÃ LƯU TRỮ')}
              </label>
              <HelpTip
                mode="cue"
                ariaLabel={tx('About archived links', 'Giải thích link đã lưu trữ')}
                en="Archived links are hidden to keep this table tidy, but old URLs still redirect fans safely and keep all historical stats."
                vi="Link đã lưu trữ chỉ ẩn khỏi bảng cho gọn — đường dẫn cũ vẫn chuyển hướng bình thường và giữ nguyên toàn bộ số liệu."
              />
            </span>
          </div>
        </div>

        {/* Inline Custom Slug Form */}
        {showCustom && (
          <form className="px-custom-form" onSubmit={(e) => void handleCreateCustom(e)}>
            <div className="px-field" style={{ flex: '1 1 180px' }}>
              <label className="px-field__label" htmlFor="px-custom-slug">
                {tx('CUSTOM SLUG (kodomare.com/p/…)', 'MÃ LINK TÙY CHỈNH (kodomare.com/p/…)')}
              </label>
              <input
                id="px-custom-slug"
                type="text"
                className="px-input"
                placeholder={tx('e.g. hanoi-flyer-01', 'VD: hanoi-flyer-01')}
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
                required
              />
            </div>

            <div className="px-field" style={{ flex: '2 1 240px' }}>
              <label className="px-field__label" htmlFor="px-custom-label">
                {tx('OPTIONAL LABEL', 'NHÃN GHI CHÚ (TÙY CHỌN)')}
              </label>
              <input
                id="px-custom-label"
                type="text"
                className="px-input"
                placeholder={tx('e.g. Cafe QR standee batch 2', 'VD: Standee QR quán cafe đợt 2')}
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
              />
            </div>

            <button type="submit" className="px-btn px-btn--sky" disabled={creatingCustom}>
              {creatingCustom ? tx('CREATING…', 'ĐANG TẠO…') : tx('CREATE', 'TẠO LINK')}
            </button>
          </form>
        )}
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => setError(null)}>
            {tx('DISMISS', 'ĐÓNG')}
          </button>
        </div>
      )}

      {/* Spreadsheet Table Panel */}
      <div className="px-panel">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span>{tx('SHARE LINKS LEDGER', 'DANH SÁCH LINK SHARE & HIỆU QUẢ')}</span>
              <span className="px-count">({sortedLinks.length})</span>
            </div>
            <div className="px-section-sub">
              {tx(
                `Inline edit Post URL or Label (saves on blur or Enter) · ${totalVisits.toLocaleString('en-US')} total visits · ${totalTickets} tickets attributed`,
                `Sửa trực tiếp Link bài đăng hoặc Nhãn (tự lưu khi rời ô hoặc nhấn Enter) · ${totalVisits.toLocaleString('en-US')} tổng lượt xem · ${totalTickets} vé ghi nhận`,
              )}
            </div>
          </div>
          <div className="px-toolbar">
            <button
              type="button"
              className="px-btn px-btn--sm px-btn--ghost"
              disabled={loading}
              onClick={() => void loadLinks()}
            >
              {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>
        </div>

        {loading && sortedLinks.length === 0 ? (
          <div className="px-empty">{tx('Loading attribution links…', 'Đang tải danh sách link…')}</div>
        ) : sortedLinks.length === 0 ? (
          <div className="px-empty">
            {tx(
              'No links yet. Spawn a ready link above to begin tracking posts.',
              'Chưa có link nào. Tạo một link sẵn sàng ở trên để bắt đầu theo dõi bài đăng.',
            )}
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th className="px-num">#</th>
                  <th>
                    <HelpTip
                      en="Opaque kodomare.com/p/<code> short URL. Use COPY to paste into posts or QR to download a crisp 720px PNG for posters."
                      vi="Link rút gọn kodomare.com/p/<code> giúp giấu tham số theo dõi. Bấm CHÉP để dán vào bài hoặc QR để tải ảnh in 720px."
                    >
                      {tx('Short Link', 'Link rút gọn')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Where this link is posted (Facebook, TikTok, Instagram, Threads, YouTube, Discord, or printed Flyer). Auto-detected when you paste a Post URL."
                      vi="Kênh đăng bài (Facebook, TikTok, Instagram, Threads, YouTube, Discord hoặc Tờ rơi). Tự động nhận diện khi bạn dán Link bài đăng."
                    >
                      {tx('Channel', 'Kênh')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Direct link to the social post using this code so teammates can audit creative performance. Saves automatically on blur or Enter."
                      vi="Đường dẫn tới bài đăng gốc đang gắn link này để team dễ đối chiếu nội dung. Tự lưu khi rời ô hoặc nhấn Enter."
                    >
                      {tx('Post URL', 'Link bài đăng')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Short internal campaign or post description (e.g. 'Teaser reel #2' or 'Cafe standee'). Never shown to fans."
                      vi="Tên ngắn mô tả chiến dịch hoặc bài đăng nội bộ (VD: 'Reel teaser #2', 'Standee quán cafe'). Không hiện với khán giả."
                    >
                      {tx('Label', 'Nhãn')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Unique visitors who clicked this /p/ link (deduplicated per visitor so repeat refreshes do not inflate counts)."
                      vi="Số người dùng duy nhất đã bấm vào link /p/ này (lọc trùng để F5 nhiều lần không làm ảo số liệu)."
                    >
                      {tx('Visits', 'Lượt xem')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Unique visitors from this link who opened and started answering the Wave 2 survey."
                      vi="Số khách từ link này đã mở và bắt đầu trả lời khảo sát Đợt 2."
                    >
                      {tx('Starts', 'Bắt đầu')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Completed Wave 2 surveys from this link, split by Signed-in (A — earned the 10–25% account discount) vs Anonymous (U — no account)."
                      vi="Số lượt hoàn thành khảo sát Đợt 2 từ link này, tách giữa Có tài khoản (TK — nhận ưu đãi 10–25%) và Ẩn danh (Ẩn — không đăng nhập)."
                    >
                      {tx('Completed (A/U)', 'Hoàn thành (TK/Ẩn)')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Conversion rate: percentage of unique link visitors who completed the Wave 2 survey. Highlights emerald at 20%+."
                      vi="Tỷ lệ chuyển đổi: phần trăm khách truy cập link đã hoàn thành khảo sát Đợt 2. Hiện xanh lá khi đạt từ 20% trở lên."
                    >
                      {tx('Conv %', 'Tỷ lệ %')}
                    </HelpTip>
                  </th>
                  <th className="px-num">
                    <HelpTip
                      en="Confirmed paid tickets and VND revenue attributed to buyers who originally arrived via this link."
                      vi="Số vé đã thanh toán và doanh thu VND được ghi nhận từ những khán giả lần đầu vào web qua link này."
                    >
                      {tx('Tickets / VND', 'Vé / VND')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="READY = unclaimed code waiting in the grab pool; a staff name = claimed by that teammate; ARCHIVED = hidden from active list."
                      vi="SẴN SÀNG = link chưa ai nhận đang nằm ở thanh lấy nhanh; tên nhân sự = người đã nhận; ĐÃ LƯU TRỮ = đã ẩn khỏi danh sách chính."
                    >
                      {tx('Owner', 'Người nhận')}
                    </HelpTip>
                  </th>
                  <th>{tx('Action', 'Thao tác')}</th>
                </tr>
              </thead>
              <tbody>
                {sortedLinks.map((link) => (
                  <LinkRow
                    key={link.code}
                    link={link}
                    registerPostUrlRef={registerPostUrlRef}
                    onUpdated={handleRowUpdated}
                    onError={setError}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
