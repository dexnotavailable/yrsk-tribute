import './accounts.css';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  api,
  isApiError,
  type AccountDetail,
  type AccountSummary,
  type AdminTicket,
  type AdminTicketStatus,
  type Coupon,
  type Hall,
  type Role,
  type Seat,
  type Tier,
} from '../api';
import { SURVEY_QUESTIONS, otherAnswerKey } from '../survey/questions';
import { notifyRewardUpdated } from '../teaser/referral';
import { HelpTip } from './HelpTip';
import { staffLocale, staffRoleHelp, staffRoleLabel, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

export type AccountsTabProps = {
  currentUserId: string;
};

type RoleFilter = 'all' | Role;
type PriceMode = 'tier' | 'comp' | 'custom';
type GrantReason = 'comp' | 'guest' | 'door' | 'manual';
type CouponDiscountMode = 'vnd' | 'pct';

const ROLE_FILTERS: readonly { id: RoleFilter; label: { en: string; vi: string }; activeTone: string }[] = [
  { id: 'all', label: { en: 'ALL', vi: 'TẤT CẢ' }, activeTone: '' },
  { id: 'buyer', label: { en: 'BUYER', vi: 'KHÁN GIẢ' }, activeTone: '' },
  { id: 'marketing', label: { en: 'MKTG', vi: 'MKTG' }, activeTone: '' },
  { id: 'door', label: { en: 'DOOR', vi: 'SOÁT VÉ' }, activeTone: 'px-pill--emerald' },
  { id: 'admin', label: { en: 'ADMIN', vi: 'ADMIN' }, activeTone: 'px-pill--amber' },
  { id: 'stats', label: { en: 'STATS', vi: 'STATS' }, activeTone: 'px-pill--lavender' },
];

const ALL_ROLES: readonly { value: Role; label: string }[] = [
  { value: 'buyer', label: 'buyer' },
  { value: 'marketing', label: 'marketing' },
  { value: 'door', label: 'door' },
  { value: 'admin', label: 'admin' },
  { value: 'stats', label: 'stats' },
];

const GRANT_REASONS: readonly { value: GrantReason; label: { en: string; vi: string } }[] = [
  { value: 'comp', label: { en: 'comp — Complimentary', vi: 'comp — Vé tặng miễn phí' } },
  { value: 'guest', label: { en: 'guest — Guest / Band / VIP', vi: 'guest — Khách mời / Band / VIP' } },
  { value: 'door', label: { en: 'door — Door / Box Office', vi: 'door — Quầy vé / Tại cửa' } },
  { value: 'manual', label: { en: 'manual — Manual Adjustment', vi: 'manual — Cấp thủ công' } },
];

// ---------------------------------------------------------------------------
// Formatting & Lookup Helpers
// ---------------------------------------------------------------------------

function pickLocalText(text: { en: string; vi: string }, lang: StaffLang): string {
  if (lang === 'vi') {
    const vi = text.vi?.trim();
    if (vi && vi !== '[copy needed]') return vi;
  }
  return text.en;
}

function formatVnd(amount: number, lang: StaffLang = 'en'): string {
  return `${Math.round(amount).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')}đ`;
}

function formatDateTime(iso: string | null, lang: StaffLang): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(staffLocale(lang), {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatLevelLabel(level: string, lang: StaffLang): string {
  if (!level) return lang === 'vi' ? 'Khán phòng' : 'Hall';
  if (lang === 'vi') {
    const normalized = level.trim().toLowerCase().replace(/[\s-]+/g, '_');
    switch (normalized) {
      case 'ground':
      case 'floor':
      case 'main':
      case 'main_floor':
      case 'stalls':
      case 'orchestra':
        return 'Tầng trệt';
      case 'balcony':
      case 'mezzanine':
      case 'upper':
        return 'Ban công';
      case 'floor_1':
      case 'level_1':
      case 'tier_1':
        return 'Tầng 1';
      case 'floor_2':
      case 'level_2':
      case 'tier_2':
        return 'Tầng 2';
      default:
        break;
    }
  }
  return level
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function roleBadgeClass(role: Role): string {
  switch (role) {
    case 'admin':
      return 'px-badge--amber';
    case 'marketing':
      return 'px-badge--sky';
    case 'door':
      return 'px-badge--emerald';
    case 'stats':
      return 'px-badge--lavender';
    case 'buyer':
    default:
      return 'px-badge--muted';
  }
}

function providerChipClass(provider: string): string {
  switch (provider.toLowerCase()) {
    case 'google':
      return 'px-acc-provider--google';
    case 'discord':
      return 'px-acc-provider--discord';
    case 'facebook':
      return 'px-acc-provider--facebook';
    case 'email':
    default:
      return 'px-acc-provider--email';
  }
}

function ticketStatusBadge(
  status: AdminTicketStatus,
  lang: StaffLang,
  checkedInAt?: string | null,
): { cls: string; label: string } {
  const vi = lang === 'vi';
  if (checkedInAt || status === 'checked_in') {
    return { cls: 'px-badge--sky', label: vi ? 'ĐÃ CHECK-IN' : 'CHECKED IN' };
  }
  switch (status) {
    case 'valid':
      return { cls: 'px-badge--emerald', label: vi ? 'HỢP LỆ' : 'VALID' };
    case 'held':
      return { cls: 'px-badge--amber', label: vi ? 'ĐANG GIỮ' : 'HELD' };
    case 'released':
      return { cls: 'px-badge--muted', label: vi ? 'ĐÃ NHẢ' : 'RELEASED' };
    case 'cancelled':
    default:
      return { cls: 'px-badge--crimson', label: vi ? 'ĐÃ HỦY' : 'CANCELLED' };
  }
}

function couponStatusBadge(status: string): string {
  switch (status.toLowerCase()) {
    case 'active':
      return 'px-badge--emerald';
    case 'used':
      return 'px-badge--sky';
    case 'revoked':
      return 'px-badge--crimson';
    default:
      return 'px-badge--muted';
  }
}

function couponStatusLabel(status: string, lang: StaffLang): string {
  if (lang === 'en') return status;
  switch (status.toLowerCase()) {
    case 'active':
      return 'HIỆU LỰC';
    case 'used':
      return 'ĐÃ DÙNG';
    case 'revoked':
      return 'ĐÃ THU HỒI';
    case 'expired':
      return 'HẾT HẠN';
    default:
      return status;
  }
}

function formatCouponDiscount(c: Coupon, lang: StaffLang): string {
  const hasVnd = c.discountVnd !== null && c.discountVnd !== undefined && c.discountVnd > 0;
  const hasPct = c.discountPct !== null && c.discountPct !== undefined && c.discountPct > 0;
  if (hasVnd && hasPct) {
    return `${formatVnd(c.discountVnd!, lang)} + ${c.discountPct}%`;
  }
  if (hasPct) {
    return lang === 'vi' ? `GIẢM ${c.discountPct}%` : `${c.discountPct}% OFF`;
  }
  if (c.discountVnd !== null && c.discountVnd !== undefined) {
    return lang === 'vi' ? `GIẢM ${formatVnd(c.discountVnd, lang)}` : `${formatVnd(c.discountVnd, lang)} OFF`;
  }
  return '—';
}

function isTierSoldOut(tier: Tier): boolean {
  return tier.left === 0 || tier.status === 'sold_out';
}

function formatTierOptionLabel(tier: Tier, lang: StaffLang): string {
  const leftText =
    tier.left === null
      ? lang === 'vi'
        ? 'không giới hạn'
        : 'unlimited'
      : tier.left === 0
        ? lang === 'vi'
          ? 'HẾT VÉ'
          : 'SOLD OUT'
        : lang === 'vi'
          ? `còn ${tier.left}`
          : `${tier.left} left`;
  return `${pickLocalText(tier.name, lang)} — ${formatVnd(tier.priceVnd, lang)} · ${leftText}`;
}

function pickDefaultTierId(tiers: readonly Tier[]): string {
  const onSale = tiers.find((t) => !isTierSoldOut(t) && t.status === 'on_sale');
  if (onSale) return onSale.id;
  const available = tiers.find((t) => !isTierSoldOut(t));
  if (available) return available.id;
  return tiers[0]?.id ?? '';
}

function friendlyError(err: unknown, fallback: string, lang: StaffLang): string {
  const vi = lang === 'vi';
  if (isApiError(err)) {
    switch (err.code) {
      case 'cannot_demote_self':
        return vi
          ? 'Bạn không thể tự hạ quyền tài khoản Admin của chính mình.'
          : 'You cannot demote your own admin account.';
      case 'tier_sold_out':
        return vi ? 'Hạng vé này đã hết vé.' : err.message || 'That ticket tier is sold out.';
      case 'seat_taken':
        return vi
          ? 'Ghế này đã có người đặt — đã làm mới sơ đồ ghế live.'
          : err.message || 'That seat is already taken — live seat map refreshed.';
      case 'seat_blocked':
        return vi
          ? 'Ghế này đang bị khóa và không thể gán.'
          : err.message || 'That seat is blocked and cannot be assigned.';
      case 'checked_in':
        return vi
          ? 'Vé này đã check-in nên không thể chỉnh sửa.'
          : err.message || 'This ticket is already checked in and cannot be edited.';
      case 'already_cancelled':
        return vi ? 'Vé này đã bị hủy trước đó.' : err.message || 'This ticket is already cancelled.';
      case 'code_taken':
        return vi ? 'Mã coupon này đã tồn tại.' : err.message || 'That coupon code already exists.';
      case 'not_found':
        return vi ? 'Không tìm thấy bản ghi.' : err.message || 'Record not found.';
      case 'bad_request':
        return err.message || fallback;
      default:
        return `${err.code}: ${err.message}`;
    }
  }
  return err instanceof Error ? err.message : fallback;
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

const OPTION_LABELS: Map<string, Map<string, { en: string; vi: string }>> = (() => {
  const map = new Map<string, Map<string, { en: string; vi: string }>>();
  for (const q of SURVEY_QUESTIONS) {
    const inner = new Map<string, { en: string; vi: string }>();
    for (const opt of q.options ?? []) {
      inner.set(opt.value, opt.label);
    }
    map.set(q.id, inner);
  }
  return map;
})();

function formatSurveyAnswer(questionId: string, value: unknown, lang: StaffLang): string {
  const dict = OPTION_LABELS.get(questionId);
  const resolve = (v: string) => {
    const entry = dict?.get(v);
    return entry ? pickLocalText(entry, lang) : v;
  };
  if (typeof value === 'string') {
    return resolve(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === 'string' ? resolve(v) : String(v)))
      .join(', ');
  }
  if (value === null || value === undefined) return '—';
  return String(value);
}

type SeatOptGroup = {
  key: string;
  label: string;
  seats: Seat[];
};

function buildFreeSeatGroups(hall: Hall | null, filter: string, lang: StaffLang): {
  totalFree: number;
  filteredCount: number;
  groups: SeatOptGroup[];
  firstMatchId: string;
} {
  if (!hall) {
    return { totalFree: 0, filteredCount: 0, groups: [], firstMatchId: '' };
  }

  const allFree = hall.seats.filter((s) => s.state === 'free');
  const needle = filter.trim().toLowerCase();

  const matching = needle
    ? allFree.filter((s) => {
        const idLower = s.id.toLowerCase();
        const rowLower = `row ${s.row.toLowerCase()}`;
        const hangLower = `hàng ${s.row.toLowerCase()}`;
        const levelLower = s.level.toLowerCase();
        return (
          idLower.includes(needle) ||
          rowLower.includes(needle) ||
          hangLower.includes(needle) ||
          levelLower.includes(needle) ||
          `${levelLower} ${idLower}`.includes(needle)
        );
      })
    : allFree;

  const byKey = new Map<string, Seat[]>();
  for (const s of matching) {
    const key = `${s.level}::${s.row}`;
    const bucket = byKey.get(key);
    if (bucket) {
      bucket.push(s);
    } else {
      byKey.set(key, [s]);
    }
  }

  const rowPrefix = lang === 'vi' ? 'Hàng' : 'Row';
  const seenKeys = new Set<string>();
  const groups: SeatOptGroup[] = [];

  for (const levelDef of hall.layout.levels) {
    const levelLabel = formatLevelLabel(levelDef.id, lang);
    for (const row of levelDef.rows) {
      const key = `${levelDef.id}::${row}`;
      const seats = byKey.get(key);
      if (!seats || seats.length === 0) continue;
      seenKeys.add(key);
      seats.sort((a, b) => a.number - b.number);
      groups.push({
        key,
        label: `${levelLabel} · ${rowPrefix} ${row}`,
        seats,
      });
    }
  }

  // Fallback for any live seats outside layout.levels order
  for (const [key, seats] of byKey.entries()) {
    if (seenKeys.has(key) || seats.length === 0) continue;
    const sample = seats[0];
    if (!sample) continue;
    seats.sort((a, b) => a.number - b.number);
    groups.push({
      key,
      label: `${formatLevelLabel(sample.level, lang)} · ${rowPrefix} ${sample.row}`,
      seats,
    });
  }

  const firstMatchId = groups[0]?.seats[0]?.id ?? '';
  return {
    totalFree: allFree.length,
    filteredCount: matching.length,
    groups,
    firstMatchId,
  };
}

// ---------------------------------------------------------------------------
// Small Reusable Controls
// ---------------------------------------------------------------------------

type CopyBtnProps = {
  value: string;
  label?: string;
  title?: string;
};

function CopyBtn({ value, label, title }: CopyBtnProps) {
  const tx = useStaffCopy();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    void copyText(value).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <button
      type="button"
      className={`px-acc-micro-btn ${copied ? 'px-acc-micro-btn--copied' : ''}`}
      title={title ?? tx(`Copy ${value}`, `Sao chép ${value}`)}
      onClick={handleClick}
    >
      {copied ? tx('COPIED', 'ĐÃ CHÉP') : (label ?? tx('COPY', 'SAO CHÉP'))}
    </button>
  );
}

type SeatSelectProps = {
  idPrefix: string;
  hall: Hall | null;
  value: string;
  onChange: (seatId: string) => void;
  currentSeat?: { id: string; level: string; row: string } | null;
  disabled?: boolean;
};

function SeatSelect({ idPrefix, hall, value, onChange, currentSeat = null, disabled = false }: SeatSelectProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [seatFilter, setSeatFilter] = useState('');

  const { totalFree, filteredCount, groups } = useMemo(
    () => buildFreeSeatGroups(hall, seatFilter, lang),
    [hall, seatFilter, lang],
  );

  const handleFilterChange = (nextFilter: string) => {
    setSeatFilter(nextFilter);
    const nextData = buildFreeSeatGroups(hall, nextFilter, lang);
    if (nextData.filteredCount > 0) {
      const stillInFree = nextData.groups.some((g) => g.seats.some((s) => s.id === value));
      if (!stillInFree && nextData.firstMatchId) {
        onChange(nextData.firstMatchId);
      }
    }
  };

  const freeBadgeText = seatFilter.trim()
    ? tx(`${filteredCount} / ${totalFree} free`, `${filteredCount} / ${totalFree} trống`)
    : tx(`${totalFree} free`, `${totalFree} trống`);

  return (
    <div className="px-acc-seat-picker">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <label className="px-field__label" htmlFor={`${idPrefix}-select`}>
          <HelpTip
            cue
            en="Lists only currently free seats from the live hall map so two people can never be assigned the same seat."
            vi="Chỉ liệt kê các ghế hiện còn trống trên sơ đồ khán phòng live để đảm bảo không bao giờ gán trùng ghế."
          >
            {tx('LIVE SEAT', 'GHẾ LIVE')}
          </HelpTip>
        </label>
        <span className="px-badge px-badge--muted px-badge--num">{freeBadgeText}</span>
      </div>
      <div className="px-acc-seat-picker__row">
        <input
          id={`${idPrefix}-filter`}
          type="text"
          className="px-input px-input--sm"
          placeholder={tx('Filter (B, A12…)', 'Lọc ghế (B, A12…)')}
          aria-label={tx('Filter free seats', 'Lọc ghế còn trống')}
          value={seatFilter}
          disabled={disabled || !hall}
          onChange={(e) => handleFilterChange(e.target.value)}
        />
        <select
          id={`${idPrefix}-select`}
          className="px-select px-select--sm px-code"
          value={value}
          disabled={disabled || !hall || (totalFree === 0 && !currentSeat)}
          onChange={(e) => onChange(e.target.value)}
        >
          {currentSeat && (
            <optgroup label={tx('Current Seat', 'Ghế hiện tại')}>
              <option value={currentSeat.id}>
                {currentSeat.id} ({tx('current', 'hiện tại')} · {formatLevelLabel(currentSeat.level, lang)}{' '}
                {tx('Row', 'Hàng')} {currentSeat.row})
              </option>
            </optgroup>
          )}
          {groups.length === 0 ? (
            !currentSeat && (
              <option value="">
                {!hall
                  ? tx('Loading live hall…', 'Đang tải sơ đồ ghế…')
                  : totalFree === 0
                    ? tx('No free seats available', 'Không còn ghế trống')
                    : tx('No free seats match filter', 'Không có ghế trống khớp bộ lọc')}
              </option>
            )
          ) : (
            groups.map((group) => (
              <optgroup key={group.key} label={group.label}>
                {group.seats.map((seat) => (
                  <option key={seat.id} value={seat.id}>
                    {seat.id}
                  </option>
                ))}
              </optgroup>
            ))
          )}
        </select>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add Ticket Inline Form (Live Tiers + Live Free Seats)
// ---------------------------------------------------------------------------

type AddTicketFormProps = {
  account: AccountSummary;
  tiers: readonly Tier[];
  hall: Hall | null;
  liveLoading: boolean;
  onGranted: (message: string) => Promise<void>;
  onRefreshLive: (silent?: boolean) => Promise<void>;
  onCancel: () => void;
};

function AddTicketForm({
  account,
  tiers,
  hall,
  liveLoading,
  onGranted,
  onRefreshLive,
  onCancel,
}: AddTicketFormProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const defaultHolder = account.name || account.email.split('@')[0] || '';
  const [tierId, setTierId] = useState<string>(() => pickDefaultTierId(tiers));
  const [seatId, setSeatId] = useState<string>(() => buildFreeSeatGroups(hall, '', 'en').firstMatchId);
  const [holderName, setHolderName] = useState<string>(defaultHolder);
  const [priceMode, setPriceMode] = useState<PriceMode>('tier');
  const [customVnd, setCustomVnd] = useState<string>('0');
  const [reason, setReason] = useState<GrantReason>('manual');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tiers.length === 0) return;
    const cur = tiers.find((t) => t.id === tierId);
    if (!cur || isTierSoldOut(cur)) {
      const next = pickDefaultTierId(tiers);
      if (next !== tierId) setTierId(next);
    }
  }, [tierId, tiers]);

  useEffect(() => {
    if (!hall) return;
    const stillFree = Boolean(seatId) && hall.seats.some((s) => s.id === seatId && s.state === 'free');
    if (!stillFree) {
      const next = buildFreeSeatGroups(hall, '', 'en').firstMatchId;
      if (next !== seatId) setSeatId(next);
    }
  }, [seatId, hall]);

  const selectedTier = useMemo(
    () => tiers.find((t) => t.id === tierId) ?? null,
    [tiers, tierId],
  );

  const allTiersSoldOut = tiers.length > 0 && tiers.every((t) => isTierSoldOut(t));
  const freeSeatsCount = useMemo(
    () => (hall ? hall.seats.filter((s) => s.state === 'free').length : 0),
    [hall],
  );

  const effectivePrice = useMemo<number | null>(() => {
    if (priceMode === 'comp') return 0;
    if (priceMode === 'tier') return selectedTier ? selectedTier.priceVnd : null;
    const trimmed = customVnd.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round(parsed);
  }, [priceMode, selectedTier, customVnd]);

  const handlePriceModeChange = (next: PriceMode) => {
    setPriceMode(next);
    if (next === 'comp') {
      setReason('comp');
    } else if (next === 'custom' && customVnd === '0' && selectedTier) {
      setCustomVnd(String(selectedTier.priceVnd));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (!selectedTier) {
      setError(tx('Select a live ticket tier.', 'Vui lòng chọn hạng vé live.'));
      return;
    }
    if (isTierSoldOut(selectedTier)) {
      setError(
        tx(
          `Tier "${selectedTier.name.en}" is sold out.`,
          `Hạng vé "${pickLocalText(selectedTier.name, 'vi')}" đã hết vé.`,
        ),
      );
      return;
    }
    if (!seatId.trim()) {
      setError(tx('Select a free seat from the live hall.', 'Vui lòng chọn một ghế trống trên sơ đồ live.'));
      return;
    }
    if (effectivePrice === null) {
      setError(tx('Enter a valid non-negative VND price.', 'Vui lòng nhập giá VND hợp lệ (không âm).'));
      return;
    }

    setBusy(true);
    try {
      const res = await api.staffGrantTicket({
        userId: account.id,
        tierId: selectedTier.id,
        seatId: seatId.trim().toUpperCase(),
        holderName: holderName.trim() || null,
        priceVnd: effectivePrice,
        reason,
      });
      await onGranted(
        tx(
          `Granted seat ${res.ticket.seatId} (${res.ticket.tierName.en}, ${formatVnd(res.ticket.priceVnd, 'en')}) · Order ${res.order.code}`,
          `Đã cấp ghế ${res.ticket.seatId} (${pickLocalText(res.ticket.tierName, 'vi')}, ${formatVnd(res.ticket.priceVnd, 'vi')}) · Đơn ${res.order.code}`,
        ),
      );
    } catch (err) {
      setError(friendlyError(err, tx('Failed to grant ticket.', 'Không thể cấp vé.'), lang));
      if (
        isApiError(err) &&
        (err.code === 'tier_sold_out' || err.code === 'seat_taken' || err.code === 'seat_blocked')
      ) {
        void onRefreshLive();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="px-acc-subform" onSubmit={(e) => void handleSubmit(e)}>
      <div className="px-acc-subform__title">
        <span>{tx('+ GRANT LIVE-TIER TICKET', '+ CẤP VÉ THEO HẠNG LIVE')}</span>
        <button type="button" className="px-acc-micro-btn" onClick={onCancel}>
          {tx('CLOSE', 'ĐÓNG')}
        </button>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
        </div>
      )}

      {allTiersSoldOut && (
        <div className="px-alert px-alert--amber">
          <span>
            {tx(
              'All live ticket tiers are currently sold out.',
              'Tất cả hạng vé live hiện đã hết vé.',
            )}
          </span>
        </div>
      )}

      {hall && freeSeatsCount === 0 && (
        <div className="px-alert px-alert--amber">
          <span>
            {tx(
              'No free seats remain in the live hall.',
              'Sơ đồ khán phòng hiện không còn ghế trống.',
            )}
          </span>
        </div>
      )}

      <div className="px-acc-form-grid">
        <div className="px-field px-acc-field-full">
          <label className="px-field__label" htmlFor="px-grant-tier">
            <HelpTip
              cue
              en="Ticket tiers loaded live from the database with real prices and remaining quota. Sold-out tiers are automatically disabled."
              vi="Danh sách hạng vé tải trực tiếp từ hệ thống kèm giá và số lượng còn lại thực tế. Hạng đã hết vé tự động khóa."
            >
              {tx('LIVE TIER', 'HẠNG VÉ LIVE')}
            </HelpTip>
          </label>
          <select
            id="px-grant-tier"
            className="px-select px-select--sm"
            value={tierId}
            disabled={busy || liveLoading || tiers.length === 0}
            onChange={(e) => setTierId(e.target.value)}
          >
            {tiers.length === 0 ? (
              <option value="">
                {liveLoading
                  ? tx('Loading live tiers…', 'Đang tải hạng vé live…')
                  : tx('No live tiers available', 'Không có hạng vé live khả dụng')}
              </option>
            ) : (
              tiers.map((t) => (
                <option key={t.id} value={t.id} disabled={isTierSoldOut(t)}>
                  {formatTierOptionLabel(t, lang)}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="px-field px-acc-field-full">
          <SeatSelect
            idPrefix="px-grant-seat"
            hall={hall}
            value={seatId}
            onChange={setSeatId}
            disabled={busy || liveLoading}
          />
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-grant-holder">
            {tx('HOLDER NAME', 'TÊN NGƯỜI GIỮ VÉ')}
          </label>
          <input
            id="px-grant-holder"
            type="text"
            className="px-input px-input--sm"
            maxLength={60}
            placeholder={tx('Ticket holder name', 'Tên người giữ vé')}
            value={holderName}
            disabled={busy}
            onChange={(e) => setHolderName(e.target.value)}
          />
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-grant-reason">
            <HelpTip
              cue
              en="Internal audit tag saved on the granted order (comp = free gift, guest = band/VIP guest, door = box office, manual = admin adjustment)."
              vi="Nhãn lý do lưu vào lịch sử đơn (comp = vé tặng, guest = khách mời/band, door = tại cổng, manual = điều chỉnh thủ công)."
            >
              {tx('REASON', 'LÝ DO')}
            </HelpTip>
          </label>
          <select
            id="px-grant-reason"
            className="px-select px-select--sm"
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value as GrantReason)}
          >
            {GRANT_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label[lang]}
              </option>
            ))}
          </select>
        </div>

        <div className="px-field px-acc-field-full">
          <span className="px-field__label">
            <HelpTip
              cue
              en="Live Tier Price records the standard ticket price; 0đ COMP issues a complimentary free ticket (guests, winners, staff); Custom VND records a custom agreed amount."
              vi="Giá hạng vé live ghi nhận đúng giá vé hiện hành; 0đ Vé tặng (COMP) cấp vé miễn phí cho khách mời/BTC; Tùy chỉnh VND nhập số tiền riêng."
            >
              {tx('PRICE MODE', 'CHẾ ĐỘ GIÁ')}
            </HelpTip>
          </span>
          <div className="px-acc-seg" role="radiogroup" aria-label={tx('Ticket price mode', 'Chế độ giá vé')}>
            <HelpTip
              mode="wrap"
              en="Records the ticket at the selected tier's live face-value price."
              vi="Ghi nhận vé theo đúng giá gốc hiện tại của hạng vé đã chọn."
            >
              <button
                type="button"
                role="radio"
                aria-checked={priceMode === 'tier'}
                className={`px-acc-seg__btn ${priceMode === 'tier' ? 'px-acc-seg__btn--active' : ''}`}
                disabled={busy}
                onClick={() => handlePriceModeChange('tier')}
              >
                {tx('LIVE TIER PRICE', 'GIÁ HẠNG VÉ LIVE')}
                {selectedTier ? ` (${formatVnd(selectedTier.priceVnd, lang)})` : ''}
              </button>
            </HelpTip>
            <HelpTip
              mode="wrap"
              en="Complimentary 0đ free ticket (for guests, performers, giveaway winners, or crew). Does not inflate ticket revenue."
              vi="Vé tặng miễn phí 0đ (dành cho khách mời, nghệ sĩ, người trúng giveaway hoặc BTC). Không làm ảo doanh thu bán vé."
            >
              <button
                type="button"
                role="radio"
                aria-checked={priceMode === 'comp'}
                className={`px-acc-seg__btn ${priceMode === 'comp' ? 'px-acc-seg__btn--active' : ''}`}
                disabled={busy}
                onClick={() => handlePriceModeChange('comp')}
              >
                {tx('0đ COMP', '0đ VÉ TẶNG')}
              </button>
            </HelpTip>
            <HelpTip
              mode="wrap"
              en="Enter any custom VND amount (for example, a discounted cash payment or negotiated group rate)."
              vi="Nhập số tiền VND tùy chỉnh (ví dụ: thanh toán tiền mặt đã giảm giá hoặc mức giá ưu đãi riêng)."
            >
              <button
                type="button"
                role="radio"
                aria-checked={priceMode === 'custom'}
                className={`px-acc-seg__btn ${priceMode === 'custom' ? 'px-acc-seg__btn--active' : ''}`}
                disabled={busy}
                onClick={() => handlePriceModeChange('custom')}
              >
                {tx('CUSTOM VND', 'TÙY CHỈNH VND')}
              </button>
            </HelpTip>
          </div>
        </div>

        {priceMode === 'custom' && (
          <div className="px-field px-acc-field-full">
            <label className="px-field__label" htmlFor="px-grant-custom-vnd">
              {tx('CUSTOM AMOUNT (VND)', 'SỐ TIỀN TÙY CHỈNH (VND)')}
            </label>
            <input
              id="px-grant-custom-vnd"
              type="number"
              min={0}
              step={1000}
              className="px-input px-input--sm"
              placeholder={tx('e.g. 150000', 'vd: 150000')}
              value={customVnd}
              disabled={busy}
              onChange={(e) => setCustomVnd(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="px-acc-form-footer">
        <span className="px-acc-help">
          {tx(
            'Issues a paid ticket immediately from live tier & seat inventory.',
            'Phát hành ngay vé đã thanh toán từ quỹ hạng vé & ghế trống live.',
          )}
        </span>
        <div className="px-toolbar">
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" disabled={busy} onClick={onCancel}>
            {tx('CANCEL', 'HỦY')}
          </button>
          <button
            type="submit"
            className="px-btn px-btn--sm px-btn--amber"
            disabled={busy || liveLoading || !selectedTier || isTierSoldOut(selectedTier) || !seatId}
          >
            {busy
              ? tx('GRANTING…', 'ĐANG CẤP…')
              : effectivePrice !== null
                ? tx(
                    `GRANT TICKET · ${formatVnd(effectivePrice, 'en')}`,
                    `CẤP VÉ · ${formatVnd(effectivePrice, 'vi')}`,
                  )
                : tx('GRANT TICKET', 'CẤP VÉ')}
          </button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Per-Ticket Card with Inline Edit & Revoke
// ---------------------------------------------------------------------------

type TicketRowCardProps = {
  ticket: AdminTicket;
  tiers: readonly Tier[];
  hall: Hall | null;
  liveLoading: boolean;
  onMutated: (message: string) => Promise<void>;
  onRefreshLive: (silent?: boolean) => Promise<void>;
};

function TicketRowCard({
  ticket,
  tiers,
  hall,
  liveLoading,
  onMutated,
  onRefreshLive,
}: TicketRowCardProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [mode, setMode] = useState<'idle' | 'edit' | 'revoke'>('idle');
  const [holderName, setHolderName] = useState(ticket.holderName);
  const [seatId, setSeatId] = useState(ticket.seatId);
  const [tierId, setTierId] = useState(ticket.tierId);
  const [revokeReason, setRevokeReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHolderName(ticket.holderName);
    setSeatId(ticket.seatId);
    setTierId(ticket.tierId);
  }, [ticket.holderName, ticket.seatId, ticket.tierId]);

  useEffect(() => {
    if (!hall || seatId === ticket.seatId) return;
    const stillFree = hall.seats.some((s) => s.id === seatId && s.state === 'free');
    if (!stillFree) {
      setSeatId(ticket.seatId);
    }
  }, [hall, seatId, ticket.seatId]);

  const isCheckedIn = ticket.status === 'checked_in' || Boolean(ticket.checkedInAt);
  const isClosed = ticket.status === 'cancelled' || ticket.status === 'released';
  const canMutate = !isClosed && !isCheckedIn;

  const badge = ticketStatusBadge(ticket.status, lang, ticket.checkedInAt);
  const displayTierName = pickLocalText(ticket.tierName, lang);

  const cardToneClass = isClosed
    ? 'px-acc-ticket-card--cancelled'
    : isCheckedIn
      ? 'px-acc-ticket-card--checked'
      : ticket.status === 'held'
        ? 'px-acc-ticket-card--held'
        : ticket.vip
          ? 'px-acc-ticket-card--vip'
          : '';

  const openEdit = () => {
    setError(null);
    setHolderName(ticket.holderName);
    setSeatId(ticket.seatId);
    setTierId(ticket.tierId);
    const opening = mode !== 'edit';
    setMode(opening ? 'edit' : 'idle');
    if (opening) {
      void onRefreshLive(true);
    }
  };

  const openRevoke = () => {
    setError(null);
    setRevokeReason('');
    setMode((prev) => (prev === 'revoke' ? 'idle' : 'revoke'));
  };

  const hasEditChanges =
    holderName.trim() !== ticket.holderName ||
    seatId.trim().toUpperCase() !== ticket.seatId ||
    tierId !== ticket.tierId;

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const cleanHolder = holderName.trim();
    if (!cleanHolder) {
      setError(tx('Holder name cannot be blank.', 'Tên người giữ vé không được để trống.'));
      return;
    }

    const nextSeat = seatId.trim().toUpperCase();
    if (!nextSeat) {
      setError(tx('Select a seat.', 'Vui lòng chọn ghế.'));
      return;
    }

    setBusy(true);
    try {
      const res = await api.staffUpdateTicket({
        ticketId: ticket.id,
        holderName: cleanHolder !== ticket.holderName ? cleanHolder : null,
        seatId: nextSeat !== ticket.seatId ? nextSeat : null,
        tierId: tierId !== ticket.tierId ? tierId : null,
      });
      setMode('idle');
      await onMutated(
        tx(
          `Updated ticket #${res.ticket.id} → ${res.ticket.seatId} · ${res.ticket.tierName.en} · ${res.ticket.holderName}`,
          `Đã cập nhật vé #${res.ticket.id} → ${res.ticket.seatId} · ${pickLocalText(res.ticket.tierName, 'vi')} · ${res.ticket.holderName}`,
        ),
      );
    } catch (err) {
      setError(friendlyError(err, tx('Failed to update ticket.', 'Không thể cập nhật vé.'), lang));
      if (
        isApiError(err) &&
        (err.code === 'seat_taken' || err.code === 'seat_blocked' || err.code === 'tier_sold_out')
      ) {
        void onRefreshLive();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const cleanReason = revokeReason.trim();
    if (!cleanReason) {
      setError(
        tx(
          'A revoke reason is required (e.g. "Refunded / duplicate grant").',
          'Cần nhập lý do thu hồi (vd: "Hoàn tiền / cấp trùng").',
        ),
      );
      return;
    }

    setBusy(true);
    try {
      await api.staffRevokeTicket(ticket.id, cleanReason);
      setMode('idle');
      await onMutated(
        tx(
          `Revoked ticket #${ticket.id} (seat ${ticket.seatId} released).`,
          `Đã thu hồi vé #${ticket.id} (đã nhả ghế ${ticket.seatId}).`,
        ),
      );
    } catch (err) {
      setError(friendlyError(err, tx('Failed to revoke ticket.', 'Không thể thu hồi vé.'), lang));
    } finally {
      setBusy(false);
    }
  };

  const currentSeatObj = useMemo(
    () => ({ id: ticket.seatId, level: ticket.level, row: ticket.row }),
    [ticket.seatId, ticket.level, ticket.row],
  );

  const hasCurrentTierInList = tiers.some((t) => t.id === ticket.tierId);

  return (
    <div className={`px-acc-ticket-card ${cardToneClass}`}>
      <div className="px-acc-ticket-card__top">
        <div className="px-acc-ticket-card__left">
          <span className={`px-badge px-badge--num ${ticket.vip ? 'px-badge--amber' : 'px-badge--sky'}`}>
            {ticket.seatId}
          </span>
          <span className={`px-badge ${ticket.vip ? 'px-badge--amber' : 'px-badge--muted'}`}>
            {ticket.vip
              ? displayTierName.trim().toUpperCase() === 'VIP'
                ? '★ VIP'
                : `★ VIP · ${displayTierName}`
              : displayTierName}
          </span>
          <span className={`px-badge ${badge.cls}`}>{badge.label}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="px-acc-ticket-card__price">{formatVnd(ticket.priceVnd, lang)}</span>
          {ticket.priceVnd === 0 && ticket.status !== 'cancelled' && (
            <HelpTip
              underline={false}
              en="Complimentary 0đ ticket issued free of charge by staff (guest, performer, winner, or crew)."
              vi="Vé tặng miễn phí 0đ do BTC cấp (khách mời, nghệ sĩ, người thắng giveaway hoặc nhân sự)."
            >
              <span className="px-badge px-badge--muted">{tx('COMP', 'VÉ TẶNG')}</span>
            </HelpTip>
          )}
        </div>
      </div>

      <div className="px-acc-ticket-card__meta">
        <div>
          <span className="px-acc-ticket-card__holder">{ticket.holderName}</span>
          <span className="px-muted" style={{ marginLeft: '8px' }}>
            {formatLevelLabel(ticket.level, lang)} · {tx('Row', 'Hàng')} {ticket.row}
          </span>
        </div>

        {canMutate && (
          <div className="px-acc-ticket-card__actions">
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'edit' ? 'px-btn--sky' : 'px-btn--ghost'}`}
              onClick={openEdit}
            >
              {mode === 'edit' ? tx('CLOSE', 'ĐÓNG') : tx('EDIT', 'SỬA')}
            </button>
            <HelpTip
              mode="wrap"
              en="Cancels this ticket's QR code immediately so it cannot be scanned at the door, and releases its seat back to the live hall map."
              vi="Hủy ngay mã QR của vé này để không thể quét tại cổng, đồng thời trả lại ghế trống về sơ đồ khán phòng live."
            >
              <button
                type="button"
                className={`px-btn px-btn--sm ${mode === 'revoke' ? 'px-btn--crimson' : 'px-btn--ghost'}`}
                onClick={openRevoke}
              >
                {tx('REVOKE', 'THU HỒI')}
              </button>
            </HelpTip>
          </div>
        )}
      </div>

      <div className="px-acc-ticket-card__codes">
        <span>
          {tx('Order:', 'Đơn:')} <span className="px-code px-sky">{ticket.orderCode}</span>
        </span>
        {ticket.code && (
          <span className="px-acc-inline">
            <span>QR:</span>
            <span className="px-code" style={{ color: 'var(--px-text)' }}>
              {ticket.code}
            </span>
            <CopyBtn value={ticket.code} title={tx('Copy 16-char QR code', 'Sao chép mã QR 16 ký tự')} />
          </span>
        )}
        {ticket.checkedInAt && (
          <span className="px-sky">
            {tx('Checked in:', 'Check-in lúc:')}{' '}
            <strong className="px-count">{formatDateTime(ticket.checkedInAt, lang)}</strong>
          </span>
        )}
      </div>

      {mode === 'edit' && (
        <form className="px-acc-subform px-acc-subform--sky" onSubmit={(e) => void handleSaveEdit(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-sky)' }}>
            <span>{tx(`EDIT TICKET #${ticket.id}`, `SỬA VÉ #${ticket.id}`)}</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-grid">
            <div className="px-field px-acc-field-full">
              <label className="px-field__label" htmlFor={`px-tk-holder-${ticket.id}`}>
                {tx('HOLDER NAME', 'TÊN NGƯỜI GIỮ VÉ')}
              </label>
              <input
                id={`px-tk-holder-${ticket.id}`}
                type="text"
                className="px-input px-input--sm"
                maxLength={60}
                value={holderName}
                disabled={busy}
                onChange={(e) => setHolderName(e.target.value)}
              />
            </div>

            <div className="px-field px-acc-field-full">
              <SeatSelect
                idPrefix={`px-tk-seat-${ticket.id}`}
                hall={hall}
                value={seatId}
                onChange={setSeatId}
                currentSeat={currentSeatObj}
                disabled={busy || liveLoading}
              />
            </div>

            <div className="px-field px-acc-field-full">
              <label className="px-field__label" htmlFor={`px-tk-tier-${ticket.id}`}>
                <HelpTip
                  cue
                  en="Move this ticket to another available live tier. Sold-out tiers are disabled."
                  vi="Đổi vé này sang một hạng vé live khác còn chỗ. Hạng đã hết vé tự động khóa."
                >
                  {tx('LIVE TIER', 'HẠNG VÉ LIVE')}
                </HelpTip>
              </label>
              <select
                id={`px-tk-tier-${ticket.id}`}
                className="px-select px-select--sm"
                value={tierId}
                disabled={busy || liveLoading}
                onChange={(e) => setTierId(e.target.value)}
              >
                {!hasCurrentTierInList && (
                  <option value={ticket.tierId}>
                    {displayTierName} ({tx('current', 'hiện tại')})
                  </option>
                )}
                {tiers.map((t) => {
                  const isCurrent = t.id === ticket.tierId;
                  const disabledOpt = isTierSoldOut(t) && !isCurrent;
                  return (
                    <option key={t.id} value={t.id} disabled={disabledOpt}>
                      {formatTierOptionLabel(t, lang)}
                      {isCurrent ? tx(' (current)', ' (hiện tại)') : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="px-acc-form-footer">
            <span className="px-acc-help">
              {tx(
                'Updates holder, seat, or tier on live inventory.',
                'Cập nhật tên người giữ vé, ghế hoặc hạng vé trên hệ thống live.',
              )}
            </span>
            <div className="px-toolbar">
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setMode('idle');
                }}
              >
                {tx('CANCEL', 'HỦY')}
              </button>
              <button
                type="submit"
                className="px-btn px-btn--sm px-btn--sky"
                disabled={busy || !hasEditChanges}
              >
                {busy ? tx('SAVING…', 'ĐANG LƯU…') : tx('SAVE TICKET', 'LƯU VÉ')}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'revoke' && (
        <form className="px-acc-subform px-acc-subform--crimson" onSubmit={(e) => void handleConfirmRevoke(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-crimson)' }}>
            <span>
              {tx(
                `REVOKE TICKET #${ticket.id} (${ticket.seatId})`,
                `THU HỒI VÉ #${ticket.id} (${ticket.seatId})`,
              )}
            </span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-field">
            <label className="px-field__label" htmlFor={`px-tk-revoke-${ticket.id}`}>
              {tx('REVOKE REASON (REQUIRED)', 'LÝ DO THU HỒI (BẮT BUỘC)')}
            </label>
            <input
              id={`px-tk-revoke-${ticket.id}`}
              type="text"
              className="px-input px-input--sm"
              placeholder={tx('Refunded / duplicate grant', 'Hoàn tiền / cấp trùng')}
              value={revokeReason}
              disabled={busy}
              onChange={(e) => setRevokeReason(e.target.value)}
              autoFocus
            />
          </div>

          <div className="px-acc-form-footer">
            <span className="px-acc-help" style={{ color: '#ffc2cd' }}>
              {tx(
                `Cancels QR code and releases seat ${ticket.seatId} back to live hall.`,
                `Hủy mã QR và nhả ghế ${ticket.seatId} về lại sơ đồ khán phòng live.`,
              )}
            </span>
            <div className="px-toolbar">
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setMode('idle');
                }}
              >
                {tx('CANCEL', 'HỦY')}
              </button>
              <button
                type="submit"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy || !revokeReason.trim()}
              >
                {busy ? tx('REVOKING…', 'ĐANG THU HỒI…') : tx('CONFIRM REVOKE', 'XÁC NHẬN THU HỒI')}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grant Coupon Inline Form + Per-Coupon Card
// ---------------------------------------------------------------------------

type GrantCouponFormProps = {
  userId: string;
  onGranted: (message: string) => Promise<void>;
  onCancel: () => void;
};

function GrantCouponForm({ userId, onGranted, onCancel }: GrantCouponFormProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [customCode, setCustomCode] = useState('');
  const [discountMode, setDiscountMode] = useState<CouponDiscountMode>('vnd');
  const [amount, setAmount] = useState('20000');
  const [maxUses, setMaxUses] = useState('1');
  const [reason, setReason] = useState('staff_grant');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleModeChange = (next: CouponDiscountMode) => {
    setDiscountMode(next);
    if (next === 'pct' && (amount === '20000' || Number(amount) > 100)) {
      setAmount('10');
    } else if (next === 'vnd' && Number(amount) <= 100) {
      setAmount('20000');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const parsedAmt = Number(amount.trim());
    if (discountMode === 'pct') {
      if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || parsedAmt > 100) {
        setError(tx('Discount % must be between 1 and 100.', 'Phần trăm giảm phải từ 1 đến 100.'));
        return;
      }
    } else {
      if (!Number.isFinite(parsedAmt) || parsedAmt < 0) {
        setError(tx('Discount VND must be 0 or greater.', 'Số tiền giảm VND phải từ 0 trở lên.'));
        return;
      }
    }

    const parsedUses = Math.round(Number(maxUses.trim()));
    if (!Number.isFinite(parsedUses) || parsedUses < 1) {
      setError(tx('Max uses must be at least 1.', 'Số lượt dùng tối đa phải ít nhất là 1.'));
      return;
    }

    setBusy(true);
    try {
      const res = await api.staffManageCoupon({
        action: 'grant',
        userId,
        couponCode: customCode.trim().toUpperCase() || null,
        discountVnd: discountMode === 'vnd' ? Math.round(parsedAmt) : null,
        discountPct: discountMode === 'pct' ? parsedAmt : null,
        maxUses: parsedUses,
        reason: reason.trim() || null,
      });
      await onGranted(
        tx(
          `Issued coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon, 'en')}).`,
          `Đã phát hành coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon, 'vi')}).`,
        ),
      );
    } catch (err) {
      setError(friendlyError(err, tx('Failed to grant coupon.', 'Không thể cấp coupon.'), lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="px-acc-subform px-acc-subform--lavender" onSubmit={(e) => void handleSubmit(e)}>
      <div className="px-acc-subform__title" style={{ color: 'var(--px-lavender)' }}>
        <span>{tx('+ GRANT COUPON', '+ CẤP COUPON')}</span>
        <button type="button" className="px-acc-micro-btn" onClick={onCancel}>
          {tx('CLOSE', 'ĐÓNG')}
        </button>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="px-acc-form-grid">
        <div className="px-field px-acc-field-full">
          <label className="px-field__label" htmlFor="px-cpn-code">
            {tx(
              'CUSTOM CODE (OPTIONAL — BLANK AUTO-GENERATES)',
              'MÃ TÙY CHỈNH (TÙY CHỌN — ĐỂ TRỐNG SẼ TỰ TẠO)',
            )}
          </label>
          <input
            id="px-cpn-code"
            type="text"
            className="px-input px-input--sm px-code"
            placeholder={tx('e.g. KODOMARE-VIP10', 'vd: KODOMARE-VIP10')}
            maxLength={32}
            value={customCode}
            disabled={busy}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
          />
        </div>

        <div className="px-field px-acc-field-full">
          <span className="px-field__label">
            <HelpTip
              cue
              en="VND Amount deducts a fixed VND sum per order; % Off deducts a percentage (1–100%) from the ticket subtotal."
              vi="Giảm theo VND trừ trực tiếp một số tiền cố định; Giảm theo % trừ phần trăm (1–100%) trên tổng tiền vé."
            >
              {tx('DISCOUNT MODE', 'KIỂU GIẢM GIÁ')}
            </HelpTip>
          </span>
          <div className="px-acc-seg" role="radiogroup" aria-label={tx('Coupon discount mode', 'Kiểu giảm giá coupon')}>
            <button
              type="button"
              role="radio"
              aria-checked={discountMode === 'vnd'}
              className={`px-acc-seg__btn px-acc-seg__btn--lavender ${
                discountMode === 'vnd' ? 'px-acc-seg__btn--active' : ''
              }`}
              disabled={busy}
              onClick={() => handleModeChange('vnd')}
            >
              {tx('VND AMOUNT', 'GIẢM THEO VND')}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={discountMode === 'pct'}
              className={`px-acc-seg__btn px-acc-seg__btn--lavender ${
                discountMode === 'pct' ? 'px-acc-seg__btn--active' : ''
              }`}
              disabled={busy}
              onClick={() => handleModeChange('pct')}
            >
              {tx('% OFF', 'GIẢM THEO %')}
            </button>
          </div>
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-cpn-amt">
            {discountMode === 'pct' ? tx('DISCOUNT % (1–100)', 'GIẢM % (1–100)') : tx('DISCOUNT VND', 'GIẢM VND')}
          </label>
          <input
            id="px-cpn-amt"
            type="number"
            min={discountMode === 'pct' ? 1 : 0}
            max={discountMode === 'pct' ? 100 : undefined}
            step={discountMode === 'pct' ? 1 : 5000}
            className="px-input px-input--sm"
            value={amount}
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-cpn-uses">
            <HelpTip
              cue
              en="1 = Single-use personal coupon; 2 or more = Multi-use shareable coupon that can be redeemed across multiple orders."
              vi="1 = Coupon dùng 1 lần cá nhân; từ 2 trở lên = Coupon nhiều lượt (Multi) có thể dùng trên nhiều đơn hàng."
            >
              {tx('MAX USES', 'SỐ LƯỢT TỐI ĐA')}
            </HelpTip>
          </label>
          <input
            id="px-cpn-uses"
            type="number"
            min={1}
            step={1}
            className="px-input px-input--sm"
            value={maxUses}
            disabled={busy}
            onChange={(e) => setMaxUses(e.target.value)}
            required
          />
        </div>

        <div className="px-field px-acc-field-full">
          <label className="px-field__label" htmlFor="px-cpn-reason">
            {tx('SOURCE / REASON', 'NGUỒN / LÝ DO')}
          </label>
          <input
            id="px-cpn-reason"
            type="text"
            className="px-input px-input--sm"
            placeholder={tx('staff_grant, apology, influencer…', 'staff_grant, xin lỗi, influencer…')}
            maxLength={60}
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </div>

      <div className="px-acc-form-footer">
        <span className="px-acc-help">
          {tx(
            'Max uses > 1 marks the coupon shareable.',
            'Số lượt tối đa > 1 sẽ đánh dấu coupon có thể chia sẻ.',
          )}
        </span>
        <div className="px-toolbar">
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" disabled={busy} onClick={onCancel}>
            {tx('CANCEL', 'HỦY')}
          </button>
          <button type="submit" className="px-btn px-btn--sm px-btn--lavender" disabled={busy}>
            {busy ? tx('ISSUING…', 'ĐANG PHÁT HÀNH…') : tx('ISSUE COUPON', 'PHÁT HÀNH COUPON')}
          </button>
        </div>
      </div>
    </form>
  );
}

type CouponRowCardProps = {
  coupon: Coupon;
  onMutated: (message: string) => Promise<void>;
};

function CouponRowCard({ coupon, onMutated }: CouponRowCardProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [mode, setMode] = useState<'idle' | 'edit' | 'revoke'>('idle');
  const [editPct, setEditPct] = useState<string>(
    coupon.discountPct !== null && coupon.discountPct !== undefined ? String(coupon.discountPct) : '',
  );
  const [editVnd, setEditVnd] = useState<string>(
    coupon.discountVnd !== null && coupon.discountVnd !== undefined ? String(coupon.discountVnd) : '',
  );
  const [editMaxUses, setEditMaxUses] = useState<string>(String(coupon.maxUses ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEditPct(
      coupon.discountPct !== null && coupon.discountPct !== undefined ? String(coupon.discountPct) : '',
    );
    setEditVnd(
      coupon.discountVnd !== null && coupon.discountVnd !== undefined ? String(coupon.discountVnd) : '',
    );
    setEditMaxUses(String(coupon.maxUses ?? 1));
  }, [coupon.discountPct, coupon.discountVnd, coupon.maxUses]);

  const isActive = coupon.status.toLowerCase() === 'active';
  const usesCount = coupon.usesCount ?? 0;
  const maxUses = coupon.maxUses ?? 1;

  const cardToneClass =
    coupon.status.toLowerCase() === 'revoked'
      ? 'px-acc-coupon-card--revoked'
      : coupon.status.toLowerCase() === 'used'
        ? 'px-acc-coupon-card--used'
        : '';

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const pctRaw = editPct.trim();
    const vndRaw = editVnd.trim();
    const nextPct = pctRaw === '' ? null : Number(pctRaw);
    const nextVnd = vndRaw === '' ? null : Math.round(Number(vndRaw));
    const nextMaxUses = Math.round(Number(editMaxUses.trim()));

    if (nextPct === null && nextVnd === null) {
      setError(tx('Specify at least a discount % or VND amount.', 'Cần nhập ít nhất mức giảm % hoặc số tiền VND.'));
      return;
    }
    if (nextPct !== null && (!Number.isFinite(nextPct) || nextPct <= 0 || nextPct > 100)) {
      setError(tx('Discount % must be between 1 and 100.', 'Phần trăm giảm phải từ 1 đến 100.'));
      return;
    }
    if (nextVnd !== null && (!Number.isFinite(nextVnd) || nextVnd < 0)) {
      setError(tx('Discount VND must be >= 0.', 'Số tiền giảm VND phải >= 0.'));
      return;
    }
    if (!Number.isFinite(nextMaxUses) || nextMaxUses < 1) {
      setError(tx('Max uses must be >= 1.', 'Số lượt tối đa phải >= 1.'));
      return;
    }

    setBusy(true);
    try {
      const res = await api.staffManageCoupon({
        action: 'update',
        couponCode: coupon.code,
        discountPct: nextPct,
        discountVnd: nextVnd,
        maxUses: nextMaxUses,
      });
      setMode('idle');
      await onMutated(
        tx(
          `Updated coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon, 'en')}).`,
          `Đã cập nhật coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon, 'vi')}).`,
        ),
      );
    } catch (err) {
      setError(friendlyError(err, tx('Failed to update coupon.', 'Không thể cập nhật coupon.'), lang));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await api.staffManageCoupon({
        action: 'revoke',
        couponCode: coupon.code,
      });
      setMode('idle');
      await onMutated(tx(`Revoked coupon ${coupon.code}.`, `Đã thu hồi coupon ${coupon.code}.`));
    } catch (err) {
      setError(friendlyError(err, tx('Failed to revoke coupon.', 'Không thể thu hồi coupon.'), lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`px-acc-coupon-card ${cardToneClass}`}>
      <div className="px-acc-coupon-card__top">
        <div className="px-acc-inline">
          <span className="px-badge px-badge--lavender px-badge--code">{coupon.code}</span>
          <CopyBtn value={coupon.code} title={tx('Copy coupon code', 'Sao chép mã coupon')} />
          <span className={`px-badge ${couponStatusBadge(coupon.status)}`}>
            {couponStatusLabel(coupon.status, lang)}
          </span>
          {coupon.shareable || maxUses > 1 ? (
            <HelpTip
              underline={false}
              en="Multi-use shareable coupon (max uses > 1): can be redeemed across multiple orders up to its limit."
              vi="Coupon nhiều lượt (tối đa > 1 lượt): có thể dùng cho nhiều đơn hàng cho tới khi hết lượt."
            >
              <span className="px-badge px-badge--muted">{tx('MULTI', 'NHIỀU LƯỢT')}</span>
            </HelpTip>
          ) : (
            <HelpTip
              underline={false}
              en="Single-use personal coupon (1 use only)."
              vi="Coupon cá nhân dùng duy nhất 1 lần."
            >
              <span className="px-badge px-badge--muted">{tx('SINGLE', '1 LƯỢT')}</span>
            </HelpTip>
          )}
        </div>

        <span className="px-acc-coupon-card__discount">{formatCouponDiscount(coupon, lang)}</span>
      </div>

      <div className="px-acc-coupon-card__meta">
        <div className="px-acc-inline" style={{ gap: '10px' }}>
          <span>
            {tx('Uses:', 'Đã dùng:')}{' '}
            <strong className="px-count" style={{ color: 'var(--px-text)' }}>
              {usesCount} / {maxUses}
            </strong>
          </span>
          <span>
            {tx('Source:', 'Nguồn:')} <span className="px-code">{coupon.source}</span>
          </span>
          <span>{formatDateTime(coupon.createdAt, lang)}</span>
        </div>

        {isActive && (
          <div className="px-acc-ticket-card__actions">
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'edit' ? 'px-btn--lavender' : 'px-btn--ghost'}`}
              onClick={() => {
                setError(null);
                setMode((prev) => (prev === 'edit' ? 'idle' : 'edit'));
              }}
            >
              {mode === 'edit' ? tx('CLOSE', 'ĐÓNG') : tx('EDIT', 'SỬA')}
            </button>
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'revoke' ? 'px-btn--crimson' : 'px-btn--ghost'}`}
              onClick={() => {
                setError(null);
                setMode((prev) => (prev === 'revoke' ? 'idle' : 'revoke'));
              }}
            >
              {tx('REVOKE', 'THU HỒI')}
            </button>
          </div>
        )}
      </div>

      {mode === 'edit' && (
        <form className="px-acc-subform px-acc-subform--lavender" onSubmit={(e) => void handleSaveEdit(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-lavender)' }}>
            <span>{tx(`EDIT COUPON ${coupon.code}`, `SỬA COUPON ${coupon.code}`)}</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-grid px-acc-form-grid--3">
            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-vnd-${coupon.code}`}>
                {tx('DISCOUNT VND', 'GIẢM VND')}
              </label>
              <input
                id={`px-cpn-vnd-${coupon.code}`}
                type="number"
                min={0}
                step={5000}
                placeholder={tx('blank = none', 'để trống = không')}
                className="px-input px-input--sm"
                value={editVnd}
                disabled={busy}
                onChange={(e) => setEditVnd(e.target.value)}
              />
            </div>

            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-pct-${coupon.code}`}>
                {tx('DISCOUNT %', 'GIẢM %')}
              </label>
              <input
                id={`px-cpn-pct-${coupon.code}`}
                type="number"
                min={1}
                max={100}
                step={1}
                placeholder={tx('blank = none', 'để trống = không')}
                className="px-input px-input--sm"
                value={editPct}
                disabled={busy}
                onChange={(e) => setEditPct(e.target.value)}
              />
            </div>

            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-max-${coupon.code}`}>
                {tx('MAX USES', 'SỐ LƯỢT TỐI ĐA')}
              </label>
              <input
                id={`px-cpn-max-${coupon.code}`}
                type="number"
                min={1}
                step={1}
                className="px-input px-input--sm"
                value={editMaxUses}
                disabled={busy}
                onChange={(e) => setEditMaxUses(e.target.value)}
              />
            </div>
          </div>

          <div className="px-acc-form-footer">
            <span className="px-acc-help">
              {tx(
                'Leave VND or % blank to clear that discount field.',
                'Để trống VND hoặc % để xóa mức giảm tương ứng.',
              )}
            </span>
            <div className="px-toolbar">
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setMode('idle');
                }}
              >
                {tx('CANCEL', 'HỦY')}
              </button>
              <button type="submit" className="px-btn px-btn--sm px-btn--lavender" disabled={busy}>
                {busy ? tx('SAVING…', 'ĐANG LƯU…') : tx('SAVE COUPON', 'LƯU COUPON')}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'revoke' && (
        <div className="px-acc-subform px-acc-subform--crimson">
          <div className="px-acc-subform__title" style={{ color: 'var(--px-crimson)' }}>
            <span>{tx(`REVOKE COUPON ${coupon.code}?`, `THU HỒI COUPON ${coupon.code}?`)}</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-footer">
            <span className="px-acc-help" style={{ color: '#ffc2cd' }}>
              {tx(
                'Marks this coupon revoked so it can no longer be redeemed.',
                'Đánh dấu coupon đã bị thu hồi để không thể sử dụng nữa.',
              )}
            </span>
            <div className="px-toolbar">
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setMode('idle');
                }}
              >
                {tx('CANCEL', 'HỦY')}
              </button>
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy}
                onClick={() => void handleRevoke()}
              >
                {busy ? tx('REVOKING…', 'ĐANG THU HỒI…') : tx('CONFIRM REVOKE', 'XÁC NHẬN THU HỒI')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Account Inspector Drawer (4 Sections)
// ---------------------------------------------------------------------------

type AccountInspectorProps = {
  currentUserId: string;
  userId: string;
  summaryHint: AccountSummary | null;
  detail: AccountDetail | null;
  loading: boolean;
  error: string | null;
  tiers: readonly Tier[];
  hall: Hall | null;
  liveLoading: boolean;
  liveError: string | null;
  onClose: () => void;
  onRetryDetail: () => void;
  onRefreshLive: (silent?: boolean) => Promise<void>;
  onAccountSaved: (updated: AccountSummary) => void;
  onAfterTicketMutation: (message: string) => Promise<void>;
  onAfterCouponMutation: (message: string) => Promise<void>;
};

function AccountInspector({
  currentUserId,
  userId,
  summaryHint,
  detail,
  loading,
  error,
  tiers,
  hall,
  liveLoading,
  liveError,
  onClose,
  onRetryDetail,
  onRefreshLive,
  onAccountSaved,
  onAfterTicketMutation,
  onAfterCouponMutation,
}: AccountInspectorProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const account = detail?.account ?? summaryHint;
  const isSelf = account?.id === currentUserId;

  // Section 1: Contact & Role state
  const [nameInput, setNameInput] = useState(account?.name ?? '');
  const [phoneInput, setPhoneInput] = useState(account?.phone ?? '');
  const [roleInput, setRoleInput] = useState<Role>(account?.role ?? 'buyer');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  // Section 2, 3 & 4 collapsible sub-forms & flashes
  const [showAddTicket, setShowAddTicket] = useState(false);
  const [ticketFlash, setTicketFlash] = useState<string | null>(null);
  const [showGrantCoupon, setShowGrantCoupon] = useState(false);
  const [couponFlash, setCouponFlash] = useState<string | null>(null);
  const [showResetSurvey, setShowResetSurvey] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [resetRevokeCoupon, setResetRevokeCoupon] = useState(true);
  const [resetClearReferrals, setResetClearReferrals] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [surveyFlash, setSurveyFlash] = useState<string | null>(null);

  // Reset sub-forms when switching inspected user
  useEffect(() => {
    setShowAddTicket(false);
    setTicketFlash(null);
    setShowGrantCoupon(false);
    setCouponFlash(null);
    setShowResetSurvey(false);
    setResetReason('');
    setResetRevokeCoupon(true);
    setResetClearReferrals(false);
    setResetError(null);
    setSurveyFlash(null);
    setProfileError(null);
    setProfileSavedFlash(false);
  }, [userId]);

  // Sync profile inputs whenever account detail loads/updates
  useEffect(() => {
    if (!account) return;
    setNameInput(account.name ?? '');
    setPhoneInput(account.phone ?? '');
    setRoleInput(account.role);
  }, [account?.id, account?.name, account?.phone, account?.role]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!account || profileBusy) return;
    setProfileError(null);

    if (isSelf && roleInput !== 'admin') {
      setProfileError(
        tx(
          'You cannot demote your own admin account.',
          'Bạn không thể tự hạ quyền tài khoản Admin của chính mình.',
        ),
      );
      return;
    }

    const trimmedName = nameInput.trim();
    const trimmedPhone = phoneInput.trim();
    const nextName: string | null = trimmedName !== '' ? trimmedName : account.name ? '' : null;
    const nextPhone: string | null = trimmedPhone !== '' ? trimmedPhone : account.phone ? '' : null;

    setProfileBusy(true);
    try {
      const res = await api.staffUpdateAccount({
        userId: account.id,
        name: nextName,
        phone: nextPhone,
        role: isSelf ? 'admin' : roleInput,
      });
      onAccountSaved(res.account);
      setProfileSavedFlash(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setProfileSavedFlash(false), 2000);
    } catch (err) {
      setProfileError(
        friendlyError(err, tx('Failed to save account changes.', 'Không thể lưu thay đổi tài khoản.'), lang),
      );
    } finally {
      setProfileBusy(false);
    }
  };

  const handleTicketGranted = async (msg: string) => {
    setShowAddTicket(false);
    setTicketFlash(msg);
    await onAfterTicketMutation(msg);
  };

  const handleTicketMutated = async (msg: string) => {
    setTicketFlash(msg);
    await onAfterTicketMutation(msg);
  };

  const handleCouponGranted = async (msg: string) => {
    setShowGrantCoupon(false);
    setCouponFlash(msg);
    await onAfterCouponMutation(msg);
  };

  const handleCouponMutated = async (msg: string) => {
    setCouponFlash(msg);
    await onAfterCouponMutation(msg);
  };

  const hasWave2Coupon = useMemo(
    () =>
      Boolean(
        detail?.coupons.some(
          (c) =>
            c.source === 'wave2_survey' ||
            c.source === 'survey_wave2' ||
            c.source === 'survey:wave2',
        ),
      ),
    [detail?.coupons],
  );

  const canResetSurvey = Boolean(
    detail && (detail.survey !== null || hasWave2Coupon || (detail.account.referralCount ?? 0) > 0),
  );

  const handleConfirmResetSurvey = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || resetBusy) return;
    setResetBusy(true);
    setResetError(null);
    try {
      const res = await api.staffResetSurvey({
        userId: detail.account.id,
        reason: resetReason.trim() || null,
        revokeCoupon: resetRevokeCoupon,
        clearEarnedReferrals: resetClearReferrals,
        surveyVersion: 'wave2',
      });
      setShowResetSurvey(false);
      setResetReason('');
      setResetRevokeCoupon(true);
      setResetClearReferrals(false);

      const parts: string[] = [];
      if (res.responsesDeleted > 0) {
        parts.push(
          tx(
            `${res.responsesDeleted} response${res.responsesDeleted === 1 ? '' : 's'} removed`,
            `đã xóa ${res.responsesDeleted} bài khảo sát`,
          ),
        );
      }
      if (res.couponCleared) parts.push(tx('Wave 2 discount cleared', 'đã xóa ưu đãi Wave 2'));
      if (res.incomingReferralCleared) {
        parts.push(tx('incoming referral rolled back', 'đã hoàn tác lượt referral đến'));
      }
      if (res.earnedReferralsCleared > 0) {
        parts.push(
          tx(
            `${res.earnedReferralsCleared} earned referral${res.earnedReferralsCleared === 1 ? '' : 's'} cleared`,
            `đã xóa ${res.earnedReferralsCleared} lượt referral đã tích lũy`,
          ),
        );
      }
      const detailNote = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      setSurveyFlash(
        tx(
          `Survey reset — account can now redo Wave 2 from scratch.${detailNote}`,
          `Đã reset khảo sát — tài khoản có thể làm lại Wave 2 từ đầu.${detailNote}`,
        ),
      );

      onAccountSaved(res.account);
      notifyRewardUpdated();
      await onAfterCouponMutation(tx('Survey reset', 'Đã reset khảo sát'));
    } catch (err) {
      setResetError(
        friendlyError(err, tx('Failed to reset Wave 2 survey.', 'Không thể reset khảo sát Wave 2.'), lang),
      );
    } finally {
      setResetBusy(false);
    }
  };

  const surveyKnownKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const q of SURVEY_QUESTIONS) {
      keys.add(q.id);
      if (q.options?.some((o) => o.otherText)) {
        keys.add(otherAnswerKey(q.id));
      }
    }
    return keys;
  }, []);
  const extraSurveyEntries = useMemo(() => {
    if (!detail?.survey) return [];
    return Object.entries(detail.survey.answers).filter(
      ([key, val]) => !surveyKnownKeys.has(key) && val !== undefined && val !== null && val !== '',
    );
  }, [detail?.survey, surveyKnownKeys]);

  const freeSeatCount = useMemo(
    () => (hall ? hall.seats.filter((s) => s.state === 'free').length : null),
    [hall],
  );

  return (
    <div
      className="px-acc-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={
        account
          ? tx(`Account inspector for ${account.email}`, `Chi tiết tài khoản ${account.email}`)
          : tx('Account inspector', 'Chi tiết tài khoản')
      }
      onClick={onClose}
    >
      <aside className="px-acc-drawer" onClick={(e) => e.stopPropagation()}>
        {/* Sticky Drawer Header */}
        <div className="px-acc-drawer__head">
          <div className="px-acc-drawer__title-block">
            <div className="px-acc-drawer__eyebrow">
              <span className="px-led px-led--sky" />
              <span>{tx('ACCOUNT INSPECTOR', 'CHI TIẾT TÀI KHOẢN')}</span>
              {account && (
                <HelpTip
                  underline={false}
                  en={staffRoleHelp(account.role).en}
                  vi={staffRoleHelp(account.role).vi}
                >
                  <span className={`px-badge ${roleBadgeClass(account.role)}`}>
                    {staffRoleLabel(account.role, lang)}
                  </span>
                </HelpTip>
              )}
              {isSelf && <span className="px-badge px-badge--amber">{tx('YOU', 'BẠN')}</span>}
              {account && (account.referralCount ?? 0) > 0 && (
                <HelpTip
                  underline={false}
                  en="Signed-in friends who completed the Wave 2 survey via this account's /r/ referral link. Each friend adds +5% off (up to 3 friends = 25% max discount)."
                  vi="Số bạn bè đã đăng nhập và làm xong khảo sát Đợt 2 qua link /r/ của tài khoản này. Mỗi bạn cộng thêm +5% giảm giá (tối đa 3 bạn = 25%)."
                >
                  <span className="px-badge px-badge--emerald px-badge--num">
                    {tx(
                      `${account.referralCount} REFERRAL${account.referralCount === 1 ? '' : 'S'}`,
                      `${account.referralCount} REFERRAL`,
                    )}
                  </span>
                </HelpTip>
              )}
              {account?.referralCode && (
                <HelpTip
                  underline={false}
                  en="Personal referral link (/r/<code>): when friends sign in and finish Wave 2 through this link, this account earns +5% extra off per friend (max 25% total)."
                  vi="Link giới thiệu cá nhân (/r/<code>): khi bạn bè đăng nhập và hoàn thành khảo sát Đợt 2 qua link này, tài khoản nhận thêm +5% mỗi bạn (tối đa 25%)."
                >
                  <span className="px-badge px-badge--muted px-badge--code">/r/{account.referralCode}</span>
                </HelpTip>
              )}
              {account?.referralCode && account.referralMetrics && (
                <HelpTip
                  underline={false}
                  en={`Staff-only /r/${account.referralCode} funnel: ${account.referralMetrics.visits} unique clicks, ${account.referralMetrics.surveyStarts} survey starts, ${account.referralMetrics.signups} sign-ups, ${account.referralMetrics.surveyCompletedAuth} signed-in + ${account.referralMetrics.surveyCompletedAnon} anon completions (${account.referralMetrics.conversionPct.toFixed(1)}% conv), ${account.referralMetrics.ticketsSold} referred tickets (${formatVnd(account.referralMetrics.revenueVnd, 'en')}).`}
                  vi={`Phễu /r/${account.referralCode} (chỉ BTC xem): ${account.referralMetrics.visits} lượt click duy nhất, ${account.referralMetrics.surveyStarts} mở khảo sát, ${account.referralMetrics.signups} đăng ký, ${account.referralMetrics.surveyCompletedAuth} xong có TK + ${account.referralMetrics.surveyCompletedAnon} ẩn danh (${account.referralMetrics.conversionPct.toFixed(1)}% CĐ), ${account.referralMetrics.ticketsSold} vé giới thiệu (${formatVnd(account.referralMetrics.revenueVnd, 'vi')}).`}
                >
                  <span className="px-badge px-badge--sky px-badge--num">
                    {account.referralMetrics.visits} {tx('clicks', 'click')} · {account.referralMetrics.surveyStarts}{' '}
                    {tx('starts', 'mở KS')} · {account.referralMetrics.conversionPct.toFixed(1)}% {tx('conv', 'CĐ')}
                  </span>
                </HelpTip>
              )}
            </div>

            <div className="px-acc-drawer__name">
              {account?.name ? account.name : <span className="px-muted">{tx('(no name)', '(chưa có tên)')}</span>}
            </div>

            {account && (
              <div className="px-acc-email-row">
                <span className="px-code px-acc-email" style={{ color: 'var(--px-text)' }}>
                  {account.email}
                </span>
                <CopyBtn value={account.email} title={tx('Copy email', 'Sao chép email')} />
                <a
                  href={`mailto:${account.email}`}
                  className="px-acc-micro-btn px-acc-micro-btn--mail"
                  title={tx(`Email ${account.email}`, `Gửi email tới ${account.email}`)}
                >
                  {tx('✉ MAIL', '✉ EMAIL')}
                </a>
                {account.phone && (
                  <>
                    <span className="px-muted">·</span>
                    <span className="px-acc-phone">{account.phone}</span>
                    <CopyBtn value={account.phone} title={tx('Copy phone', 'Sao chép số điện thoại')} />
                  </>
                )}
              </div>
            )}

            {account && (
              <div className="px-acc-drawer__meta">
                <span>
                  {tx('Joined:', 'Tham gia:')}{' '}
                  <strong className="px-count">{formatDateTime(account.createdAt, lang)}</strong>
                </span>
                {account.lastSignInAt && (
                  <span>
                    {tx('Last sign-in:', 'Đăng nhập gần nhất:')}{' '}
                    <strong className="px-count">{formatDateTime(account.lastSignInAt, lang)}</strong>
                  </span>
                )}
                {account.firstSource && (
                  <HelpTip
                    underline={false}
                    en="First tracked /p/ marketing share link that brought this fan to kodomare.com."
                    vi="Link share /p/ đầu tiên đã đưa khán giả này tới kodomare.com."
                  >
                    <span className="px-acc-source-tag">/p/{account.firstSource}</span>
                  </HelpTip>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            onClick={onClose}
            aria-label={tx('Close account inspector', 'Đóng bảng chi tiết tài khoản')}
          >
            ✕ ESC
          </button>
        </div>

        {/* Scrollable Inspector Body */}
        <div className="px-acc-drawer__body">
          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
              <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={onRetryDetail}>
                {tx('RETRY', 'THỬ LẠI')}
              </button>
            </div>
          )}

          {loading && !detail ? (
            <div className="px-empty">
              {tx(
                'Loading full account dossier, live tiers & hall inventory…',
                'Đang tải hồ sơ tài khoản, hạng vé live & sơ đồ ghế…',
              )}
            </div>
          ) : (
            detail && (
              <>
                {/* SECTION 1: Contact & Role */}
                <section className="px-acc-section px-acc-section--sky">
                  <div className="px-acc-section__head">
                    <div className="px-acc-section__title">
                      <span>{tx('01 // CONTACT & ROLE', '01 // LIÊN HỆ & VAI TRÒ')}</span>
                    </div>
                    {profileSavedFlash && <span className="px-saved-flash">{tx('✓ SAVED', '✓ ĐÃ LƯU')}</span>}
                  </div>

                  {profileError && (
                    <div className="px-alert px-alert--crimson" role="alert">
                      <span>{profileError}</span>
                    </div>
                  )}

                  <form className="px-acc-form-grid" onSubmit={(e) => void handleSaveProfile(e)}>
                    <div className="px-field">
                      <label className="px-field__label" htmlFor="px-acc-name">
                        {tx('FULL NAME', 'HỌ VÀ TÊN')}
                      </label>
                      <input
                        id="px-acc-name"
                        type="text"
                        className="px-input px-input--sm"
                        maxLength={60}
                        placeholder={tx('(no name)', '(chưa có tên)')}
                        value={nameInput}
                        disabled={profileBusy}
                        onChange={(e) => setNameInput(e.target.value)}
                      />
                    </div>

                    <div className="px-field">
                      <label className="px-field__label" htmlFor="px-acc-phone">
                        {tx('PHONE', 'SỐ ĐIỆN THOẠI')}
                      </label>
                      <input
                        id="px-acc-phone"
                        type="tel"
                        className="px-input px-input--sm"
                        placeholder="09xxxxxxxx"
                        value={phoneInput}
                        disabled={profileBusy}
                        onChange={(e) => setPhoneInput(e.target.value)}
                      />
                    </div>

                    <div className="px-field px-acc-field-full">
                      <label className="px-field__label" htmlFor="px-acc-role">
                        <HelpTip
                          cue
                          en="Controls which /staff tabs this account can open: BUYER = fan only; MARKETING = HQ + Links + Survey; DOOR = gate check-in; ADMIN = full access; STATS = read-only metrics."
                          vi="Quyết định tài khoản này mở được mục nào trên /staff: KHÁN GIẢ = không vào được /staff; MARKETING = Tổng quan + Link + Khảo sát; SOÁT VÉ = quét cổng; ADMIN = toàn quyền; THỐNG KÊ = chỉ đọc."
                        >
                          {tx('STAFF ROLE', 'VAI TRÒ TÀI KHOẢN')}
                        </HelpTip>
                      </label>
                      <select
                        id="px-acc-role"
                        className="px-select px-select--sm"
                        value={isSelf ? 'admin' : roleInput}
                        disabled={profileBusy || isSelf}
                        onChange={(e) => setRoleInput(e.target.value as Role)}
                      >
                        {ALL_ROLES.map((r) => (
                          <option key={r.value} value={r.value} disabled={isSelf && r.value !== 'admin'}>
                            {staffRoleLabel(r.value, lang)}
                          </option>
                        ))}
                      </select>
                      {isSelf && (
                        <span className="px-acc-help">
                          {tx(
                            'You cannot demote your own admin account.',
                            'Bạn không thể tự hạ quyền tài khoản Admin của chính mình.',
                          )}
                        </span>
                      )}
                    </div>

                    <div className="px-acc-form-footer px-acc-field-full">
                      <div className="px-acc-inline">
                        <HelpTip
                          en="Sign-in providers linked to this account (Google, Discord, Facebook, or Email/Password)."
                          vi="Các phương thức đăng nhập đang liên kết với tài khoản này (Google, Discord, Facebook hoặc Email)."
                        >
                          <span className="px-muted" style={{ fontSize: '11px', fontWeight: 600 }}>
                            {tx('Providers:', 'Đăng nhập:')}
                          </span>
                        </HelpTip>
                        {detail.account.providers.map((p) => (
                          <span key={p} className={`px-acc-provider ${providerChipClass(p)}`}>
                            {p}
                          </span>
                        ))}
                      </div>
                      <button type="submit" className="px-btn px-btn--sm px-btn--sky" disabled={profileBusy}>
                        {profileBusy ? tx('SAVING…', 'ĐANG LƯU…') : tx('SAVE', 'LƯU')}
                      </button>
                    </div>
                  </form>
                </section>

                {/* SECTION 2: Tickets + Add Ticket (Live Tiers) */}
                <section className="px-acc-section px-acc-section--emerald">
                  <div className="px-acc-section__head">
                    <div>
                      <div className="px-acc-section__title">
                        <HelpTip
                          cue
                          en="Tickets attached to this account. Adding or editing a ticket pulls directly from live tiers and free seats in the hall map."
                          vi="Danh sách vé thuộc tài khoản này. Cấp mới hoặc chỉnh sửa đều lấy trực tiếp từ hạng vé và ghế trống live trên khán phòng."
                        >
                          {tx('02 // TICKETS', '02 // VÉ')}
                        </HelpTip>
                        <span className="px-count">({detail.tickets.length})</span>
                      </div>
                      <div className="px-section-sub">
                        {tx('Live hall:', 'Khán phòng live:')}{' '}
                        <strong className="px-count">
                          {liveLoading && freeSeatCount === null
                            ? tx('loading…', 'đang tải…')
                            : freeSeatCount !== null
                              ? tx(`${freeSeatCount} free seats`, `${freeSeatCount} ghế trống`)
                              : tx('unavailable', 'không khả dụng')}
                        </strong>
                        {tiers.length > 0 && (
                          <>
                            {' '}
                            · <strong className="px-count">{tiers.length}</strong>{' '}
                            {tx('live tiers', 'hạng vé live')}
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`px-btn px-btn--sm ${showAddTicket ? 'px-btn--ghost' : 'px-btn--amber'}`}
                      onClick={() => {
                        setTicketFlash(null);
                        const opening = !showAddTicket;
                        setShowAddTicket(opening);
                        if (opening) {
                          void onRefreshLive(true);
                        }
                      }}
                    >
                      {showAddTicket ? tx('HIDE FORM', 'ẨN FORM') : tx('+ ADD TICKET', '+ CẤP VÉ')}
                    </button>
                  </div>

                  {liveError && (
                    <div className="px-alert px-alert--amber" role="alert">
                      <span>
                        {tx('Live hall/tiers warning:', 'Cảnh báo ghế/hạng vé live:')} {liveError}
                      </span>
                      <button
                        type="button"
                        className="px-btn px-btn--sm px-btn--ghost"
                        onClick={() => void onRefreshLive()}
                      >
                        {tx('RETRY', 'THỬ LẠI')}
                      </button>
                    </div>
                  )}

                  {ticketFlash && (
                    <div className="px-alert px-alert--emerald" role="status">
                      <span>{ticketFlash}</span>
                      <button
                        type="button"
                        className="px-acc-micro-btn"
                        onClick={() => setTicketFlash(null)}
                      >
                        OK
                      </button>
                    </div>
                  )}

                  {showAddTicket && (
                    <AddTicketForm
                      account={detail.account}
                      tiers={tiers}
                      hall={hall}
                      liveLoading={liveLoading}
                      onGranted={handleTicketGranted}
                      onRefreshLive={onRefreshLive}
                      onCancel={() => setShowAddTicket(false)}
                    />
                  )}

                  {detail.tickets.length === 0 ? (
                    <div className="px-empty">
                      {tx('No tickets on this account yet.', 'Tài khoản này chưa có vé nào.')}
                    </div>
                  ) : (
                    <div className="px-acc-card-list">
                      {detail.tickets.map((tk) => (
                        <TicketRowCard
                          key={`${tk.orderCode}-${tk.id}`}
                          ticket={tk}
                          tiers={tiers}
                          hall={hall}
                          liveLoading={liveLoading}
                          onMutated={handleTicketMutated}
                          onRefreshLive={onRefreshLive}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* SECTION 3: Coupons */}
                <section className="px-acc-section px-acc-section--lavender">
                  <div className="px-acc-section__head">
                    <div className="px-acc-section__title">
                      <HelpTip
                        cue
                        en="Discount codes tied to this account — includes Wave 2 survey/referral rewards (10–25% off) and any manual staff coupons."
                        vi="Mã giảm giá gắn với tài khoản này — gồm ưu đãi khảo sát/referral Đợt 2 (10–25%) và các mã do BTC cấp riêng."
                      >
                        {tx('03 // COUPONS', '03 // COUPON')}
                      </HelpTip>
                      <span className="px-count">({detail.coupons.length})</span>
                    </div>

                    <button
                      type="button"
                      className={`px-btn px-btn--sm ${showGrantCoupon ? 'px-btn--ghost' : 'px-btn--lavender'}`}
                      onClick={() => {
                        setCouponFlash(null);
                        setShowGrantCoupon((prev) => !prev);
                      }}
                    >
                      {showGrantCoupon ? tx('HIDE FORM', 'ẨN FORM') : tx('+ GRANT COUPON', '+ CẤP COUPON')}
                    </button>
                  </div>

                  {couponFlash && (
                    <div className="px-alert px-alert--emerald" role="status">
                      <span>{couponFlash}</span>
                      <button
                        type="button"
                        className="px-acc-micro-btn"
                        onClick={() => setCouponFlash(null)}
                      >
                        OK
                      </button>
                    </div>
                  )}

                  {showGrantCoupon && (
                    <GrantCouponForm
                      userId={detail.account.id}
                      onGranted={handleCouponGranted}
                      onCancel={() => setShowGrantCoupon(false)}
                    />
                  )}

                  {detail.coupons.length === 0 ? (
                    <div className="px-empty">
                      {tx('No coupons issued to this account.', 'Chưa có coupon nào được cấp cho tài khoản này.')}
                    </div>
                  ) : (
                    <div className="px-acc-card-list">
                      {detail.coupons.map((cpn) => (
                        <CouponRowCard
                          key={cpn.code}
                          coupon={cpn}
                          onMutated={handleCouponMutated}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* SECTION 4: Wave 2 Survey */}
                <section className="px-acc-section px-acc-section--amber">
                  <div className="px-acc-section__head">
                    <div className="px-acc-section__title">
                      <HelpTip
                        cue
                        en="By default each account can submit Wave 2 only once. Admins can inspect answers here or reset the survey so an account can test/redo it from scratch."
                        vi="Mặc định mỗi tài khoản chỉ được làm khảo sát Đợt 2 một lần. Admin có thể xem câu trả lời hoặc Reset để tài khoản làm lại từ đầu."
                      >
                        {tx('04 // WAVE 2 SURVEY', '04 // KHẢO SÁT WAVE 2')}
                      </HelpTip>
                      {detail.survey && (
                        <span className="px-badge px-badge--lavender">{detail.survey.version}</span>
                      )}
                    </div>

                    {canResetSurvey && (
                      <span className="px-tip-pair">
                        <button
                          type="button"
                          className={`px-btn px-btn--sm ${showResetSurvey ? 'px-btn--ghost' : 'px-btn--crimson'}`}
                          onClick={() => {
                            setResetError(null);
                            setShowResetSurvey((prev) => !prev);
                          }}
                        >
                          {showResetSurvey ? tx('CLOSE', 'ĐÓNG') : tx('RESET SURVEY', 'RESET KHẢO SÁT')}
                        </button>
                        <HelpTip
                          mode="cue"
                          ariaLabel={tx('What Reset Survey does', 'Giải thích nút Reset khảo sát')}
                          en="Deletes this account's Wave 2 submission so it can retake the survey once more. Also lets you clear its unused Wave 2 discount and roll back any incoming referral bonus cleanly."
                          vi="Xóa bài khảo sát Đợt 2 của tài khoản để có thể làm lại từ đầu. Cho phép xóa luôn ưu đãi Đợt 2 chưa dùng và hoàn tác lượt referral đến để test sạch sẽ."
                        />
                      </span>
                    )}
                  </div>

                  {surveyFlash && (
                    <div className="px-alert px-alert--emerald" role="status">
                      <span>{surveyFlash}</span>
                      <button
                        type="button"
                        className="px-btn px-btn--sm px-btn--ghost"
                        onClick={() => setSurveyFlash(null)}
                      >
                        OK
                      </button>
                    </div>
                  )}

                  {showResetSurvey && (
                    <form
                      className="px-acc-subform px-acc-subform--crimson"
                      onSubmit={(e) => void handleConfirmResetSurvey(e)}
                    >
                      <div className="px-acc-subform__title" style={{ color: 'var(--px-crimson)' }}>
                        <span>
                          {tx(
                            'RESET WAVE 2 SURVEY // ALLOW REDO',
                            'RESET KHẢO SÁT WAVE 2 // CHO LÀM LẠI',
                          )}
                        </span>
                      </div>

                      {resetError && (
                        <div className="px-alert px-alert--crimson" role="alert">
                          <span>{resetError}</span>
                        </div>
                      )}

                      <div className="px-field">
                        <label className="px-field__label" htmlFor={`px-reset-reason-${detail.account.id}`}>
                          {tx('REASON (OPTIONAL)', 'LÝ DO (TÙY CHỌN)')}
                        </label>
                        <input
                          id={`px-reset-reason-${detail.account.id}`}
                          type="text"
                          className="px-input px-input--sm"
                          value={resetReason}
                          onChange={(e) => setResetReason(e.target.value)}
                          placeholder={tx('Test reset / allow redo', 'Reset để test / cho làm lại')}
                          maxLength={160}
                        />
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <span className="px-tip-pair">
                          <label className="px-check" style={{ flex: 1 }}>
                            <input
                              type="checkbox"
                              checked={resetRevokeCoupon}
                              onChange={(e) => setResetRevokeCoupon(e.target.checked)}
                            />
                            <span>
                              {tx(
                                'Clear unused Wave 2 discount (allows full re-test)',
                                'Xóa ưu đãi Wave 2 chưa sử dụng (cho phép test lại từ đầu)',
                              )}
                            </span>
                          </label>
                          <HelpTip
                            mode="cue"
                            ariaLabel={tx('About clearing Wave 2 discount', 'Giải thích xóa ưu đãi Wave 2')}
                            en="Revokes this account's unused Wave 2 survey discount and rolls back the +5% bonus it granted to whoever referred them, so a fresh submission awards it cleanly again."
                            vi="Thu hồi ưu đãi Đợt 2 chưa dùng của tài khoản này và hoàn tác mức +5% đã cộng cho người giới thiệu, giúp lần làm lại cấp ưu đãi sạch như mới."
                          />
                        </span>

                        <span className="px-tip-pair">
                          <label className="px-check" style={{ flex: 1 }}>
                            <input
                              type="checkbox"
                              checked={resetClearReferrals}
                              onChange={(e) => setResetClearReferrals(e.target.checked)}
                            />
                            <span>
                              {tx(
                                'Also clear earned friend referrals (reset to 0/3)',
                                'Xóa luôn lượt referral bạn bè đã tích lũy (đặt lại 0/3)',
                              )}
                            </span>
                          </label>
                          <HelpTip
                            mode="cue"
                            ariaLabel={tx('About clearing earned referrals', 'Giải thích xóa lượt referral tích lũy')}
                            en="Resets this account's own earned friend referral counter back to 0/3 (leaving it unchecked keeps referrals they already earned from friends)."
                            vi="Đặt lại bộ đếm bạn bè đã giới thiệu thành công của tài khoản này về 0/3 (bỏ tick để giữ nguyên các lượt referral đã tích lũy)."
                          />
                        </span>
                      </div>

                      <div className="px-acc-form-footer">
                        <span className="px-acc-help">
                          {tx(
                            'Removes Wave 2 response so this account can retake the survey once more.',
                            'Xóa bài khảo sát Wave 2 để tài khoản này có thể làm lại khảo sát một lần nữa.',
                          )}
                        </span>
                        <div className="px-acc-inline">
                          <button
                            type="button"
                            className="px-btn px-btn--sm px-btn--ghost"
                            disabled={resetBusy}
                            onClick={() => setShowResetSurvey(false)}
                          >
                            {tx('CANCEL', 'HỦY')}
                          </button>
                          <button
                            type="submit"
                            className="px-btn px-btn--sm px-btn--crimson"
                            disabled={resetBusy}
                          >
                            {resetBusy ? tx('RESETTING…', 'ĐANG RESET…') : tx('CONFIRM RESET', 'XÁC NHẬN RESET')}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {!detail.survey ? (
                    <div className="px-acc-help" style={{ padding: '4px 0' }}>
                      {tx(
                        'No Wave 2 survey submitted by this account.',
                        'Tài khoản này chưa nộp khảo sát Wave 2.',
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="px-acc-survey-meta">
                        <span>
                          {tx('Submitted:', 'Đã nộp:')}{' '}
                          <strong className="px-count" style={{ color: 'var(--px-text)' }}>
                            {formatDateTime(detail.survey.createdAt, lang)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          {tx('Source:', 'Nguồn:')}{' '}
                          {detail.survey.linkCode ? (
                            <span className="px-link-code">/p/{detail.survey.linkCode}</span>
                          ) : (
                            <span className="px-muted">{tx('direct', 'trực tiếp')}</span>
                          )}
                        </span>
                      </div>

                      <div className="px-acc-survey-grid">
                        {SURVEY_QUESTIONS.map((q) => {
                          const val = detail.survey?.answers[q.id];
                          if (val === undefined || val === null || val === '') return null;
                          const otherRaw = q.options?.some((o) => o.otherText)
                            ? detail.survey?.answers[otherAnswerKey(q.id)]
                            : undefined;
                          const otherText =
                            typeof otherRaw === 'string' && otherRaw.trim() ? otherRaw.trim() : null;
                          return (
                            <div key={q.id} className="px-acc-survey-qa">
                              <div className="px-acc-survey-qa__q">{q.id}</div>
                              <div className="px-acc-survey-qa__prompt">{pickLocalText(q.prompt, lang)}</div>
                              <div className="px-acc-survey-qa__a">
                                {formatSurveyAnswer(q.id, val, lang)}
                                {otherText ? ` — ${otherText}` : ''}
                              </div>
                            </div>
                          );
                        })}
                        {extraSurveyEntries.map(([key, val]) => (
                          <div key={key} className="px-acc-survey-qa">
                            <div className="px-acc-survey-qa__q">{key}</div>
                            <div className="px-acc-survey-qa__a">{formatSurveyAnswer(key, val, lang)}</div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              </>
            )
          )}
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Accounts Ledger View (/staff/accounts)
// ---------------------------------------------------------------------------

export function AccountsTab({ currentUserId }: AccountsTabProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const langRef = useRef<StaffLang>(lang);
  langRef.current = lang;

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');

  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Inspector state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Live ticket sources (api.tiers() + api.hall())
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [hall, setHall] = useState<Hall | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const listReqRef = useRef(0);
  const detailReqRef = useRef(0);

  // Debounce search (~220ms)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(query.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadAccounts = useCallback(
    async (silent = false) => {
      const reqId = ++listReqRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await api.staffListAccounts(
          debouncedQ || null,
          roleFilter === 'all' ? null : roleFilter,
          200,
        );
        if (reqId !== listReqRef.current) return;
        setAccounts(res.accounts);
        setTotal(res.total);
      } catch (err) {
        if (reqId !== listReqRef.current) return;
        const curLang = langRef.current;
        setError(
          friendlyError(
            err,
            curLang === 'vi' ? 'Không thể tải danh sách tài khoản.' : 'Failed to load accounts ledger.',
            curLang,
          ),
        );
      } finally {
        if (reqId === listReqRef.current) {
          setLoading(false);
        }
      }
    },
    [debouncedQ, roleFilter],
  );

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const loadLiveInventory = useCallback(async (silent = false) => {
    if (!silent) setLiveLoading(true);
    setLiveError(null);
    try {
      const [liveTiers, liveHall] = await Promise.all([api.tiers(), api.hall()]);
      setTiers(liveTiers);
      setHall(liveHall);
    } catch (err) {
      if (!silent) {
        const curLang = langRef.current;
        setLiveError(
          friendlyError(
            err,
            curLang === 'vi'
              ? 'Không thể tải hạng vé live hoặc sơ đồ khán phòng.'
              : 'Could not load live tiers or hall map.',
            curLang,
          ),
        );
      }
    } finally {
      if (!silent) setLiveLoading(false);
    }
  }, []);

  const loadAccountDetail = useCallback(async (userId: string) => {
    const reqId = ++detailReqRef.current;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await api.staffAccountDetail(userId);
      if (reqId !== detailReqRef.current) return;
      setDetail(data);
    } catch (err) {
      if (reqId !== detailReqRef.current) return;
      const curLang = langRef.current;
      setDetailError(
        friendlyError(
          err,
          curLang === 'vi' ? 'Không thể tải chi tiết tài khoản.' : 'Failed to load account detail.',
          curLang,
        ),
      );
    } finally {
      if (reqId === detailReqRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  const openInspector = useCallback(
    (userId: string) => {
      setSelectedUserId(userId);
      setDetail((prev) => (prev?.account.id === userId ? prev : null));
      void loadAccountDetail(userId);
      void loadLiveInventory();
    },
    [loadAccountDetail, loadLiveInventory],
  );

  const closeInspector = useCallback(() => {
    detailReqRef.current += 1;
    setSelectedUserId(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  }, []);

  // Close drawer on Escape
  useEffect(() => {
    if (!selectedUserId) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeInspector();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedUserId, closeInspector]);

  // Silently refresh live tiers & free seats on window focus while inspector drawer is open
  useEffect(() => {
    if (!selectedUserId) return;
    const onFocus = () => {
      void loadLiveInventory(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLiveInventory(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [selectedUserId, loadLiveInventory]);

  const handleAccountSaved = useCallback(
    (updated: AccountSummary) => {
      setDetail((prev) => (prev && prev.account.id === updated.id ? { ...prev, account: updated } : prev));
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      void loadAccounts(true);
    },
    [loadAccounts],
  );

  const handleAfterTicketMutation = useCallback(async () => {
    const tasks: Promise<unknown>[] = [loadLiveInventory(), loadAccounts(true)];
    if (selectedUserId) {
      tasks.push(loadAccountDetail(selectedUserId));
    }
    await Promise.all(tasks);
  }, [selectedUserId, loadLiveInventory, loadAccountDetail, loadAccounts]);

  const handleAfterCouponMutation = useCallback(async () => {
    const tasks: Promise<unknown>[] = [loadAccounts(true)];
    if (selectedUserId) {
      tasks.push(loadAccountDetail(selectedUserId));
    }
    await Promise.all(tasks);
  }, [selectedUserId, loadAccountDetail, loadAccounts]);

  const selectedSummary = useMemo(
    () => (selectedUserId ? accounts.find((a) => a.id === selectedUserId) ?? null : null),
    [accounts, selectedUserId],
  );

  const handleRowKeyDown = (e: KeyboardEvent<HTMLTableRowElement>, userId: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openInspector(userId);
    }
  };

  return (
    <>
      {/* Top Panel / Filter Bar */}
      <div className="px-panel px-panel--accent-amber">
        <div className="px-acc-filters">
          <div className="px-acc-filters__top">
            <div>
              <div className="px-section-title">
                <span className="px-led px-led--amber" />
                <span>{tx('ACCOUNTS LEDGER', 'DANH SÁCH TÀI KHOẢN')}</span>
                <span className="px-count">({total.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')})</span>
              </div>
              <div className="px-section-sub">
                {tx(
                  'Inspect fans & staff, manage roles, grant live-tier tickets, and issue coupons',
                  'Tra cứu khán giả & staff, phân quyền, cấp vé theo hạng live và phát hành coupon',
                )}
                {accounts.length < total && (
                  <>
                    {' '}
                    ·{' '}
                    {lang === 'vi' ? (
                      <>
                        Đang hiển thị <strong className="px-count">{accounts.length}</strong> /{' '}
                        <strong className="px-count">{total}</strong> tài khoản đầu
                      </>
                    ) : (
                      <>
                        Showing first <strong className="px-count">{accounts.length}</strong> of{' '}
                        <strong className="px-count">{total}</strong>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              className="px-btn px-btn--ghost"
              disabled={loading}
              onClick={() => void loadAccounts()}
            >
              {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>

          <div className="px-acc-filters__controls">
            <div className="px-acc-search-wrap">
              <input
                type="search"
                className="px-input px-input--sm px-acc-search-input"
                placeholder={tx(
                  'Search email, name, phone, order/ticket code, or /p/source…',
                  'Tìm email, tên, SĐT, mã đơn/vé hoặc nguồn /p/…',
                )}
                aria-label={tx('Search accounts', 'Tìm kiếm tài khoản')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={!query && !debouncedQ}
                onClick={() => {
                  setQuery('');
                  setDebouncedQ('');
                }}
              >
                {tx('CLEAR', 'XÓA')}
              </button>
            </div>

            <div className="px-pills" role="group" aria-label={tx('Filter accounts by role', 'Lọc tài khoản theo vai trò')}>
              {ROLE_FILTERS.map((rf) => {
                const active = roleFilter === rf.id;
                const help =
                  rf.id === 'all'
                    ? {
                        en: 'Show all registered accounts (fans + every staff role).',
                        vi: 'Hiển thị toàn bộ tài khoản đã đăng ký (cả khán giả và nhân sự).',
                      }
                    : staffRoleHelp(rf.id);
                return (
                  <HelpTip key={rf.id} mode="wrap" en={help.en} vi={help.vi}>
                    <button
                      type="button"
                      className={`px-pill ${rf.activeTone} ${active ? 'px-pill--active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setRoleFilter(rf.id)}
                    >
                      {rf.label[lang]}
                    </button>
                  </HelpTip>
                );
              })}
              <HelpTip
                mode="cue"
                ariaLabel={tx('Role filter explanations', 'Giải thích các vai trò')}
                en="BUYER = fan; MKTG = Links & Survey; DOOR = Gate check-in; ADMIN = Full ops & finance; STATS = Read-only metrics."
                vi="KHÁN GIẢ = người mua vé; MKTG = Link & Khảo sát; SOÁT VÉ = quét cổng; ADMIN = toàn quyền vận hành & tài chính; STATS = chỉ đọc số liệu."
              />
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadAccounts()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
      )}

      {/* Accounts Ledger Table */}
      <div className="px-panel">
        {loading && accounts.length === 0 ? (
          <div className="px-empty">
            {tx('Loading accounts ledger…', 'Đang tải danh sách tài khoản…')}
          </div>
        ) : accounts.length === 0 ? (
          <div className="px-empty">
            {tx('No accounts match the current filter.', 'Không có tài khoản nào khớp bộ lọc hiện tại.')}
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th>{tx('Account', 'Tài khoản')}</th>
                  <th>{tx('Phone', 'Điện thoại')}</th>
                  <th>
                    <HelpTip
                      en="Access permission level: BUYER (fan), MARKETING (Links + Survey), DOOR (gate scanner), ADMIN (full console), or STATS (read-only)."
                      vi="Quyền truy cập: KHÁN GIẢ (người xem), MARKETING (Link + Khảo sát), SOÁT VÉ (quét cổng), ADMIN (toàn quyền) hoặc THỐNG KÊ (chỉ đọc)."
                    >
                      {tx('Role', 'Vai trò')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Login providers (Google, Discord, Facebook, Email) plus the /p/<code> share link(s) that brought this user in (first → latest)."
                      vi="Phương thức đăng nhập (Google, Discord, Facebook, Email) kèm link share /p/<code> đã đưa người dùng tới web (đầu tiên → gần nhất)."
                    >
                      {tx('Auth / Source', 'Đăng nhập / Nguồn')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="W2 DONE means this account finished the Wave 2 survey; the purple badge counts active unused coupons/discounts on this account."
                      vi="ĐÃ LÀM W2 nghĩa là tài khoản đã hoàn thành khảo sát Đợt 2; nhãn tím là số ưu đãi/coupon còn hiệu lực trên tài khoản."
                    >
                      {tx('Survey / Coupons', 'Khảo sát / Coupon')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Confirmed valid seats, any temporary 15-minute held seats, and total VND paid across orders."
                      vi="Số vé hợp lệ đã thanh toán, số vé đang giữ chỗ tạm 15 phút và tổng tiền VND đã thanh toán."
                    >
                      {tx('Tickets', 'Vé')}
                    </HelpTip>
                  </th>
                  <th>{tx('Joined', 'Ngày tham gia')}</th>
                  <th className="px-num">{tx('Inspect', 'Chi tiết')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((acc) => {
                  const isSelected = selectedUserId === acc.id;
                  const hasDistinctSources =
                    acc.firstSource !== null &&
                    acc.lastSource !== null &&
                    acc.firstSource !== acc.lastSource;
                  const singleSource = acc.firstSource ?? acc.lastSource;

                  return (
                    <tr
                      key={acc.id}
                      tabIndex={0}
                      className={`px-acc-row ${isSelected ? 'px-acc-row--selected' : ''}`}
                      aria-selected={isSelected}
                      onClick={() => openInspector(acc.id)}
                      onKeyDown={(e) => handleRowKeyDown(e, acc.id)}
                    >
                      {/* 1. Account */}
                      <td>
                        <div className="px-acc-identity">
                          <div className="px-acc-name-row">
                            {acc.name ? (
                              <span className="px-acc-name">{acc.name}</span>
                            ) : (
                              <span className="px-muted">{tx('(no name)', '(chưa có tên)')}</span>
                            )}
                            {acc.id === currentUserId && (
                              <span className="px-badge px-badge--amber">{tx('YOU', 'BẠN')}</span>
                            )}
                          </div>
                          <div className="px-acc-email-row">
                            <span className="px-code px-acc-email">{acc.email}</span>
                            <CopyBtn value={acc.email} title={tx('Copy email address', 'Sao chép địa chỉ email')} />
                            <a
                              href={`mailto:${acc.email}`}
                              className="px-acc-micro-btn px-acc-micro-btn--mail"
                              title={tx(`Send email to ${acc.email}`, `Gửi email tới ${acc.email}`)}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {tx('✉ MAIL', '✉ EMAIL')}
                            </a>
                          </div>
                        </div>
                      </td>

                      {/* 2. Phone */}
                      <td>
                        {acc.phone ? (
                          <div className="px-acc-phone-row">
                            <span className="px-acc-phone">{acc.phone}</span>
                            <CopyBtn value={acc.phone} title={tx('Copy phone number', 'Sao chép số điện thoại')} />
                          </div>
                        ) : (
                          <span className="px-muted">—</span>
                        )}
                      </td>

                      {/* 3. Role */}
                      <td>
                        <span className={`px-badge ${roleBadgeClass(acc.role)}`}>
                          {staffRoleLabel(acc.role, lang)}
                        </span>
                      </td>

                      {/* 4. Auth / Source */}
                      <td>
                        <div className="px-acc-stack">
                          <div className="px-acc-inline">
                            {acc.providers.map((p) => (
                              <span key={p} className={`px-acc-provider ${providerChipClass(p)}`}>
                                {p}
                              </span>
                            ))}
                          </div>
                          {hasDistinctSources ? (
                            <span className="px-acc-source-tag">
                              /p/{acc.firstSource} → /p/{acc.lastSource}
                            </span>
                          ) : singleSource ? (
                            <span className="px-acc-source-tag">/p/{singleSource}</span>
                          ) : (
                            <span className="px-muted" style={{ fontSize: '11px' }}>
                              {tx('direct', 'trực tiếp')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 5. Survey / Coupons */}
                      <td>
                        <div className="px-acc-stack">
                          {acc.surveyCompleted ? (
                            <span className="px-badge px-badge--emerald">{tx('W2 DONE', 'ĐÃ LÀM W2')}</span>
                          ) : (
                            <span className="px-muted">—</span>
                          )}
                          {acc.activeCoupons > 0 && (
                            <span className="px-badge px-badge--lavender px-badge--num">
                              {acc.activeCoupons}{' '}
                              {tx(acc.activeCoupons === 1 ? 'COUPON' : 'COUPONS', 'COUPON')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 6. Tickets */}
                      <td>
                        {acc.ticketsValid > 0 || acc.ticketsHeld > 0 ? (
                          <div className="px-acc-stack">
                            <div className="px-acc-ticket-nums">
                              <span>
                                {acc.ticketsValid} {tx('valid', 'hợp lệ')}
                              </span>
                              {acc.ticketsHeld > 0 && (
                                <span className="px-amber">
                                  +{acc.ticketsHeld} {tx('held', 'đang giữ')}
                                </span>
                              )}
                            </div>
                            <span className="px-acc-vnd">{formatVnd(acc.totalPaidVnd, lang)}</span>
                          </div>
                        ) : (
                          <span className="px-muted px-count">0</span>
                        )}
                      </td>

                      {/* 7. Joined */}
                      <td>
                        <span className="px-acc-date">{formatDateTime(acc.createdAt, lang)}</span>
                      </td>

                      {/* 8. Accessible Inspect Button */}
                      <td className="px-num">
                        <button
                          type="button"
                          className={`px-btn px-btn--sm ${isSelected ? 'px-btn--sky' : 'px-btn--ghost'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openInspector(acc.id);
                          }}
                        >
                          {isSelected ? tx('OPEN', 'ĐANG MỞ') : tx('VIEW', 'XEM')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slide-In Account Inspector Drawer */}
      {selectedUserId && (
        <AccountInspector
          currentUserId={currentUserId}
          userId={selectedUserId}
          summaryHint={selectedSummary}
          detail={detail}
          loading={detailLoading}
          error={detailError}
          tiers={tiers}
          hall={hall}
          liveLoading={liveLoading}
          liveError={liveError}
          onClose={closeInspector}
          onRetryDetail={() => void loadAccountDetail(selectedUserId)}
          onRefreshLive={loadLiveInventory}
          onAccountSaved={handleAccountSaved}
          onAfterTicketMutation={handleAfterTicketMutation}
          onAfterCouponMutation={handleAfterCouponMutation}
        />
      )}
    </>
  );
}
