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

export type AccountsTabProps = {
  currentUserId: string;
};

type RoleFilter = 'all' | Role;
type PriceMode = 'tier' | 'comp' | 'custom';
type GrantReason = 'comp' | 'guest' | 'door' | 'manual';
type CouponDiscountMode = 'vnd' | 'pct';

const ROLE_FILTERS: readonly { id: RoleFilter; label: string; activeTone: string }[] = [
  { id: 'all', label: 'ALL', activeTone: '' },
  { id: 'buyer', label: 'BUYER', activeTone: '' },
  { id: 'marketing', label: 'MKTG', activeTone: '' },
  { id: 'door', label: 'DOOR', activeTone: 'px-pill--emerald' },
  { id: 'admin', label: 'ADMIN', activeTone: 'px-pill--amber' },
  { id: 'stats', label: 'STATS', activeTone: 'px-pill--lavender' },
];

const ALL_ROLES: readonly { value: Role; label: string }[] = [
  { value: 'buyer', label: 'buyer' },
  { value: 'marketing', label: 'marketing' },
  { value: 'door', label: 'door' },
  { value: 'admin', label: 'admin' },
  { value: 'stats', label: 'stats' },
];

const GRANT_REASONS: readonly { value: GrantReason; label: string }[] = [
  { value: 'comp', label: 'comp — Complimentary' },
  { value: 'guest', label: 'guest — Guest / Band / VIP' },
  { value: 'door', label: 'door — Door / Box Office' },
  { value: 'manual', label: 'manual — Manual Adjustment' },
];

// ---------------------------------------------------------------------------
// Formatting & Lookup Helpers
// ---------------------------------------------------------------------------

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')}đ`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatLevelLabel(level: string): string {
  if (!level) return 'Hall';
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
  checkedInAt?: string | null,
): { cls: string; label: string } {
  if (checkedInAt || status === 'checked_in') {
    return { cls: 'px-badge--sky', label: 'CHECKED IN' };
  }
  switch (status) {
    case 'valid':
      return { cls: 'px-badge--emerald', label: 'VALID' };
    case 'held':
      return { cls: 'px-badge--amber', label: 'HELD' };
    case 'released':
      return { cls: 'px-badge--muted', label: 'RELEASED' };
    case 'cancelled':
    default:
      return { cls: 'px-badge--crimson', label: 'CANCELLED' };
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

function formatCouponDiscount(c: Coupon): string {
  const hasVnd = c.discountVnd !== null && c.discountVnd !== undefined && c.discountVnd > 0;
  const hasPct = c.discountPct !== null && c.discountPct !== undefined && c.discountPct > 0;
  if (hasVnd && hasPct) {
    return `${formatVnd(c.discountVnd!)} + ${c.discountPct}%`;
  }
  if (hasPct) {
    return `${c.discountPct}% OFF`;
  }
  if (c.discountVnd !== null && c.discountVnd !== undefined) {
    return `${formatVnd(c.discountVnd)} OFF`;
  }
  return '—';
}

function isTierSoldOut(tier: Tier): boolean {
  return tier.left === 0 || tier.status === 'sold_out';
}

function formatTierOptionLabel(tier: Tier): string {
  const leftText =
    tier.left === null ? 'unlimited' : tier.left === 0 ? 'SOLD OUT' : `${tier.left} left`;
  return `${tier.name.en} — ${formatVnd(tier.priceVnd)} · ${leftText}`;
}

function pickDefaultTierId(tiers: readonly Tier[]): string {
  const onSale = tiers.find((t) => !isTierSoldOut(t) && t.status === 'on_sale');
  if (onSale) return onSale.id;
  const available = tiers.find((t) => !isTierSoldOut(t));
  if (available) return available.id;
  return tiers[0]?.id ?? '';
}

function friendlyError(err: unknown, fallback: string): string {
  if (isApiError(err)) {
    switch (err.code) {
      case 'cannot_demote_self':
        return 'You cannot demote your own admin account.';
      case 'tier_sold_out':
        return err.message || 'That ticket tier is sold out.';
      case 'seat_taken':
        return err.message || 'That seat is already taken — live seat map refreshed.';
      case 'seat_blocked':
        return err.message || 'That seat is blocked and cannot be assigned.';
      case 'checked_in':
        return err.message || 'This ticket is already checked in and cannot be edited.';
      case 'already_cancelled':
        return err.message || 'This ticket is already cancelled.';
      case 'code_taken':
        return err.message || 'That coupon code already exists.';
      case 'not_found':
        return err.message || 'Record not found.';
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

const OPTION_LABELS: Map<string, Map<string, string>> = (() => {
  const map = new Map<string, Map<string, string>>();
  for (const q of SURVEY_QUESTIONS) {
    const inner = new Map<string, string>();
    for (const opt of q.options ?? []) {
      inner.set(opt.value, opt.label.en);
    }
    map.set(q.id, inner);
  }
  return map;
})();

function formatSurveyAnswer(questionId: string, value: unknown): string {
  const dict = OPTION_LABELS.get(questionId);
  if (typeof value === 'string') {
    return dict?.get(value) ?? value;
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === 'string' ? (dict?.get(v) ?? v) : String(v)))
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

function buildFreeSeatGroups(hall: Hall | null, filter: string): {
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
        const levelLower = s.level.toLowerCase();
        return (
          idLower.includes(needle) ||
          rowLower.includes(needle) ||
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

  const seenKeys = new Set<string>();
  const groups: SeatOptGroup[] = [];

  for (const levelDef of hall.layout.levels) {
    const levelLabel = formatLevelLabel(levelDef.id);
    for (const row of levelDef.rows) {
      const key = `${levelDef.id}::${row}`;
      const seats = byKey.get(key);
      if (!seats || seats.length === 0) continue;
      seenKeys.add(key);
      seats.sort((a, b) => a.number - b.number);
      groups.push({
        key,
        label: `${levelLabel} · Row ${row}`,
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
      label: `${formatLevelLabel(sample.level)} · Row ${sample.row}`,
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

function CopyBtn({ value, label = 'COPY', title }: CopyBtnProps) {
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
      title={title ?? `Copy ${value}`}
      onClick={handleClick}
    >
      {copied ? 'COPIED' : label}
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
  const [seatFilter, setSeatFilter] = useState('');

  const { totalFree, filteredCount, groups } = useMemo(
    () => buildFreeSeatGroups(hall, seatFilter),
    [hall, seatFilter],
  );

  const handleFilterChange = (nextFilter: string) => {
    setSeatFilter(nextFilter);
    const nextData = buildFreeSeatGroups(hall, nextFilter);
    if (nextData.filteredCount > 0) {
      const stillInFree = nextData.groups.some((g) => g.seats.some((s) => s.id === value));
      if (!stillInFree && nextData.firstMatchId) {
        onChange(nextData.firstMatchId);
      }
    }
  };

  const freeBadgeText = seatFilter.trim()
    ? `${filteredCount} / ${totalFree} free`
    : `${totalFree} free`;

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
          LIVE SEAT
        </label>
        <span className="px-badge px-badge--muted px-badge--num">{freeBadgeText}</span>
      </div>
      <div className="px-acc-seat-picker__row">
        <input
          id={`${idPrefix}-filter`}
          type="text"
          className="px-input px-input--sm"
          placeholder="Filter (B, A12…)"
          aria-label="Filter free seats"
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
            <optgroup label="Current Seat">
              <option value={currentSeat.id}>
                {currentSeat.id} (current · {formatLevelLabel(currentSeat.level)} Row {currentSeat.row})
              </option>
            </optgroup>
          )}
          {groups.length === 0 ? (
            !currentSeat && (
              <option value="">
                {!hall
                  ? 'Loading live hall…'
                  : totalFree === 0
                    ? 'No free seats available'
                    : 'No free seats match filter'}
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
  const defaultHolder = account.name || account.email.split('@')[0] || '';
  const [tierId, setTierId] = useState<string>(() => pickDefaultTierId(tiers));
  const [seatId, setSeatId] = useState<string>(() => buildFreeSeatGroups(hall, '').firstMatchId);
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
      const next = buildFreeSeatGroups(hall, '').firstMatchId;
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
      setError('Select a live ticket tier.');
      return;
    }
    if (isTierSoldOut(selectedTier)) {
      setError(`Tier "${selectedTier.name.en}" is sold out.`);
      return;
    }
    if (!seatId.trim()) {
      setError('Select a free seat from the live hall.');
      return;
    }
    if (effectivePrice === null) {
      setError('Enter a valid non-negative VND price.');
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
        `Granted seat ${res.ticket.seatId} (${res.ticket.tierName.en}, ${formatVnd(res.ticket.priceVnd)}) · Order ${res.order.code}`,
      );
    } catch (err) {
      setError(friendlyError(err, 'Failed to grant ticket.'));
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
        <span>+ GRANT LIVE-TIER TICKET</span>
        <button type="button" className="px-acc-micro-btn" onClick={onCancel}>
          CLOSE
        </button>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
        </div>
      )}

      {allTiersSoldOut && (
        <div className="px-alert px-alert--amber">
          <span>All live ticket tiers are currently sold out.</span>
        </div>
      )}

      {hall && freeSeatsCount === 0 && (
        <div className="px-alert px-alert--amber">
          <span>No free seats remain in the live hall.</span>
        </div>
      )}

      <div className="px-acc-form-grid">
        <div className="px-field px-acc-field-full">
          <label className="px-field__label" htmlFor="px-grant-tier">
            LIVE TIER
          </label>
          <select
            id="px-grant-tier"
            className="px-select px-select--sm"
            value={tierId}
            disabled={busy || liveLoading || tiers.length === 0}
            onChange={(e) => setTierId(e.target.value)}
          >
            {tiers.length === 0 ? (
              <option value="">{liveLoading ? 'Loading live tiers…' : 'No live tiers available'}</option>
            ) : (
              tiers.map((t) => (
                <option key={t.id} value={t.id} disabled={isTierSoldOut(t)}>
                  {formatTierOptionLabel(t)}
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
            HOLDER NAME
          </label>
          <input
            id="px-grant-holder"
            type="text"
            className="px-input px-input--sm"
            maxLength={60}
            placeholder="Ticket holder name"
            value={holderName}
            disabled={busy}
            onChange={(e) => setHolderName(e.target.value)}
          />
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-grant-reason">
            REASON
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
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="px-field px-acc-field-full">
          <span className="px-field__label">PRICE MODE</span>
          <div className="px-acc-seg" role="radiogroup" aria-label="Ticket price mode">
            <button
              type="button"
              role="radio"
              aria-checked={priceMode === 'tier'}
              className={`px-acc-seg__btn ${priceMode === 'tier' ? 'px-acc-seg__btn--active' : ''}`}
              disabled={busy}
              onClick={() => handlePriceModeChange('tier')}
            >
              LIVE TIER PRICE
              {selectedTier ? ` (${formatVnd(selectedTier.priceVnd)})` : ''}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={priceMode === 'comp'}
              className={`px-acc-seg__btn ${priceMode === 'comp' ? 'px-acc-seg__btn--active' : ''}`}
              disabled={busy}
              onClick={() => handlePriceModeChange('comp')}
            >
              0đ COMP
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={priceMode === 'custom'}
              className={`px-acc-seg__btn ${priceMode === 'custom' ? 'px-acc-seg__btn--active' : ''}`}
              disabled={busy}
              onClick={() => handlePriceModeChange('custom')}
            >
              CUSTOM VND
            </button>
          </div>
        </div>

        {priceMode === 'custom' && (
          <div className="px-field px-acc-field-full">
            <label className="px-field__label" htmlFor="px-grant-custom-vnd">
              CUSTOM AMOUNT (VND)
            </label>
            <input
              id="px-grant-custom-vnd"
              type="number"
              min={0}
              step={1000}
              className="px-input px-input--sm"
              placeholder="e.g. 150000"
              value={customVnd}
              disabled={busy}
              onChange={(e) => setCustomVnd(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="px-acc-form-footer">
        <span className="px-acc-help">
          Issues a paid ticket immediately from live tier &amp; seat inventory.
        </span>
        <div className="px-toolbar">
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" disabled={busy} onClick={onCancel}>
            CANCEL
          </button>
          <button
            type="submit"
            className="px-btn px-btn--sm px-btn--amber"
            disabled={busy || liveLoading || !selectedTier || isTierSoldOut(selectedTier) || !seatId}
          >
            {busy
              ? 'GRANTING…'
              : effectivePrice !== null
                ? `GRANT TICKET · ${formatVnd(effectivePrice)}`
                : 'GRANT TICKET'}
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

  const badge = ticketStatusBadge(ticket.status, ticket.checkedInAt);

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
      setError('Holder name cannot be blank.');
      return;
    }

    const nextSeat = seatId.trim().toUpperCase();
    if (!nextSeat) {
      setError('Select a seat.');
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
        `Updated ticket #${res.ticket.id} → ${res.ticket.seatId} · ${res.ticket.tierName.en} · ${res.ticket.holderName}`,
      );
    } catch (err) {
      setError(friendlyError(err, 'Failed to update ticket.'));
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
      setError('A revoke reason is required (e.g. "Refunded / duplicate grant").');
      return;
    }

    setBusy(true);
    try {
      await api.staffRevokeTicket(ticket.id, cleanReason);
      setMode('idle');
      await onMutated(`Revoked ticket #${ticket.id} (seat ${ticket.seatId} released).`);
    } catch (err) {
      setError(friendlyError(err, 'Failed to revoke ticket.'));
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
              ? ticket.tierName.en.trim().toUpperCase() === 'VIP'
                ? '★ VIP'
                : `★ VIP · ${ticket.tierName.en}`
              : ticket.tierName.en}
          </span>
          <span className={`px-badge ${badge.cls}`}>{badge.label}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="px-acc-ticket-card__price">{formatVnd(ticket.priceVnd)}</span>
          {ticket.priceVnd === 0 && ticket.status !== 'cancelled' && (
            <span className="px-badge px-badge--muted">COMP</span>
          )}
        </div>
      </div>

      <div className="px-acc-ticket-card__meta">
        <div>
          <span className="px-acc-ticket-card__holder">{ticket.holderName}</span>
          <span className="px-muted" style={{ marginLeft: '8px' }}>
            {formatLevelLabel(ticket.level)} · Row {ticket.row}
          </span>
        </div>

        {canMutate && (
          <div className="px-acc-ticket-card__actions">
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'edit' ? 'px-btn--sky' : 'px-btn--ghost'}`}
              onClick={openEdit}
            >
              {mode === 'edit' ? 'CLOSE' : 'EDIT'}
            </button>
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'revoke' ? 'px-btn--crimson' : 'px-btn--ghost'}`}
              onClick={openRevoke}
            >
              REVOKE
            </button>
          </div>
        )}
      </div>

      <div className="px-acc-ticket-card__codes">
        <span>
          Order: <span className="px-code px-sky">{ticket.orderCode}</span>
        </span>
        {ticket.code && (
          <span className="px-acc-inline">
            <span>QR:</span>
            <span className="px-code" style={{ color: 'var(--px-text)' }}>
              {ticket.code}
            </span>
            <CopyBtn value={ticket.code} title="Copy 16-char QR code" />
          </span>
        )}
        {ticket.checkedInAt && (
          <span className="px-sky">
            Checked in: <strong className="px-count">{formatDateTime(ticket.checkedInAt)}</strong>
          </span>
        )}
      </div>

      {mode === 'edit' && (
        <form className="px-acc-subform px-acc-subform--sky" onSubmit={(e) => void handleSaveEdit(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-sky)' }}>
            <span>EDIT TICKET #{ticket.id}</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-grid">
            <div className="px-field px-acc-field-full">
              <label className="px-field__label" htmlFor={`px-tk-holder-${ticket.id}`}>
                HOLDER NAME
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
                LIVE TIER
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
                    {ticket.tierName.en} (current)
                  </option>
                )}
                {tiers.map((t) => {
                  const isCurrent = t.id === ticket.tierId;
                  const disabledOpt = isTierSoldOut(t) && !isCurrent;
                  return (
                    <option key={t.id} value={t.id} disabled={disabledOpt}>
                      {formatTierOptionLabel(t)}
                      {isCurrent ? ' (current)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="px-acc-form-footer">
            <span className="px-acc-help">Updates holder, seat, or tier on live inventory.</span>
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
                CANCEL
              </button>
              <button
                type="submit"
                className="px-btn px-btn--sm px-btn--sky"
                disabled={busy || !hasEditChanges}
              >
                {busy ? 'SAVING…' : 'SAVE TICKET'}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'revoke' && (
        <form className="px-acc-subform px-acc-subform--crimson" onSubmit={(e) => void handleConfirmRevoke(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-crimson)' }}>
            <span>REVOKE TICKET #{ticket.id} ({ticket.seatId})</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-field">
            <label className="px-field__label" htmlFor={`px-tk-revoke-${ticket.id}`}>
              REVOKE REASON (REQUIRED)
            </label>
            <input
              id={`px-tk-revoke-${ticket.id}`}
              type="text"
              className="px-input px-input--sm"
              placeholder="Refunded / duplicate grant"
              value={revokeReason}
              disabled={busy}
              onChange={(e) => setRevokeReason(e.target.value)}
              autoFocus
            />
          </div>

          <div className="px-acc-form-footer">
            <span className="px-acc-help" style={{ color: '#ffc2cd' }}>
              Cancels QR code and releases seat {ticket.seatId} back to live hall.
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
                CANCEL
              </button>
              <button
                type="submit"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy || !revokeReason.trim()}
              >
                {busy ? 'REVOKING…' : 'CONFIRM REVOKE'}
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
        setError('Discount % must be between 1 and 100.');
        return;
      }
    } else {
      if (!Number.isFinite(parsedAmt) || parsedAmt < 0) {
        setError('Discount VND must be 0 or greater.');
        return;
      }
    }

    const parsedUses = Math.round(Number(maxUses.trim()));
    if (!Number.isFinite(parsedUses) || parsedUses < 1) {
      setError('Max uses must be at least 1.');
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
      await onGranted(`Issued coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon)}).`);
    } catch (err) {
      setError(friendlyError(err, 'Failed to grant coupon.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="px-acc-subform px-acc-subform--lavender" onSubmit={(e) => void handleSubmit(e)}>
      <div className="px-acc-subform__title" style={{ color: 'var(--px-lavender)' }}>
        <span>+ GRANT COUPON</span>
        <button type="button" className="px-acc-micro-btn" onClick={onCancel}>
          CLOSE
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
            CUSTOM CODE (OPTIONAL — BLANK AUTO-GENERATES)
          </label>
          <input
            id="px-cpn-code"
            type="text"
            className="px-input px-input--sm px-code"
            placeholder="e.g. KODOMARE-VIP10"
            maxLength={32}
            value={customCode}
            disabled={busy}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
          />
        </div>

        <div className="px-field px-acc-field-full">
          <span className="px-field__label">DISCOUNT MODE</span>
          <div className="px-acc-seg" role="radiogroup" aria-label="Coupon discount mode">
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
              VND AMOUNT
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
              % OFF
            </button>
          </div>
        </div>

        <div className="px-field">
          <label className="px-field__label" htmlFor="px-cpn-amt">
            {discountMode === 'pct' ? 'DISCOUNT % (1–100)' : 'DISCOUNT VND'}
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
            MAX USES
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
            SOURCE / REASON
          </label>
          <input
            id="px-cpn-reason"
            type="text"
            className="px-input px-input--sm"
            placeholder="staff_grant, apology, influencer…"
            maxLength={60}
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </div>

      <div className="px-acc-form-footer">
        <span className="px-acc-help">Max uses &gt; 1 marks the coupon shareable.</span>
        <div className="px-toolbar">
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" disabled={busy} onClick={onCancel}>
            CANCEL
          </button>
          <button type="submit" className="px-btn px-btn--sm px-btn--lavender" disabled={busy}>
            {busy ? 'ISSUING…' : 'ISSUE COUPON'}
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
      setError('Specify at least a discount % or VND amount.');
      return;
    }
    if (nextPct !== null && (!Number.isFinite(nextPct) || nextPct <= 0 || nextPct > 100)) {
      setError('Discount % must be between 1 and 100.');
      return;
    }
    if (nextVnd !== null && (!Number.isFinite(nextVnd) || nextVnd < 0)) {
      setError('Discount VND must be >= 0.');
      return;
    }
    if (!Number.isFinite(nextMaxUses) || nextMaxUses < 1) {
      setError('Max uses must be >= 1.');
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
      await onMutated(`Updated coupon ${res.coupon.code} (${formatCouponDiscount(res.coupon)}).`);
    } catch (err) {
      setError(friendlyError(err, 'Failed to update coupon.'));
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
      await onMutated(`Revoked coupon ${coupon.code}.`);
    } catch (err) {
      setError(friendlyError(err, 'Failed to revoke coupon.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`px-acc-coupon-card ${cardToneClass}`}>
      <div className="px-acc-coupon-card__top">
        <div className="px-acc-inline">
          <span className="px-badge px-badge--lavender px-badge--code">{coupon.code}</span>
          <CopyBtn value={coupon.code} title="Copy coupon code" />
          <span className={`px-badge ${couponStatusBadge(coupon.status)}`}>{coupon.status}</span>
          {(coupon.shareable || maxUses > 1) && <span className="px-badge px-badge--muted">MULTI</span>}
        </div>

        <span className="px-acc-coupon-card__discount">{formatCouponDiscount(coupon)}</span>
      </div>

      <div className="px-acc-coupon-card__meta">
        <div className="px-acc-inline" style={{ gap: '10px' }}>
          <span>
            Uses:{' '}
            <strong className="px-count" style={{ color: 'var(--px-text)' }}>
              {usesCount} / {maxUses}
            </strong>
          </span>
          <span>
            Source: <span className="px-code">{coupon.source}</span>
          </span>
          <span>{formatDateTime(coupon.createdAt)}</span>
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
              {mode === 'edit' ? 'CLOSE' : 'EDIT'}
            </button>
            <button
              type="button"
              className={`px-btn px-btn--sm ${mode === 'revoke' ? 'px-btn--crimson' : 'px-btn--ghost'}`}
              onClick={() => {
                setError(null);
                setMode((prev) => (prev === 'revoke' ? 'idle' : 'revoke'));
              }}
            >
              REVOKE
            </button>
          </div>
        )}
      </div>

      {mode === 'edit' && (
        <form className="px-acc-subform px-acc-subform--lavender" onSubmit={(e) => void handleSaveEdit(e)}>
          <div className="px-acc-subform__title" style={{ color: 'var(--px-lavender)' }}>
            <span>EDIT COUPON {coupon.code}</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-grid px-acc-form-grid--3">
            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-vnd-${coupon.code}`}>
                DISCOUNT VND
              </label>
              <input
                id={`px-cpn-vnd-${coupon.code}`}
                type="number"
                min={0}
                step={5000}
                placeholder="blank = none"
                className="px-input px-input--sm"
                value={editVnd}
                disabled={busy}
                onChange={(e) => setEditVnd(e.target.value)}
              />
            </div>

            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-pct-${coupon.code}`}>
                DISCOUNT %
              </label>
              <input
                id={`px-cpn-pct-${coupon.code}`}
                type="number"
                min={1}
                max={100}
                step={1}
                placeholder="blank = none"
                className="px-input px-input--sm"
                value={editPct}
                disabled={busy}
                onChange={(e) => setEditPct(e.target.value)}
              />
            </div>

            <div className="px-field">
              <label className="px-field__label" htmlFor={`px-cpn-max-${coupon.code}`}>
                MAX USES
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
            <span className="px-acc-help">Leave VND or % blank to clear that discount field.</span>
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
                CANCEL
              </button>
              <button type="submit" className="px-btn px-btn--sm px-btn--lavender" disabled={busy}>
                {busy ? 'SAVING…' : 'SAVE COUPON'}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'revoke' && (
        <div className="px-acc-subform px-acc-subform--crimson">
          <div className="px-acc-subform__title" style={{ color: 'var(--px-crimson)' }}>
            <span>REVOKE COUPON {coupon.code}?</span>
          </div>

          {error && (
            <div className="px-alert px-alert--crimson" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div className="px-acc-form-footer">
            <span className="px-acc-help" style={{ color: '#ffc2cd' }}>
              Marks this coupon revoked so it can no longer be redeemed.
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
                CANCEL
              </button>
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy}
                onClick={() => void handleRevoke()}
              >
                {busy ? 'REVOKING…' : 'CONFIRM REVOKE'}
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
      setProfileError('You cannot demote your own admin account.');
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
      setProfileError(friendlyError(err, 'Failed to save account changes.'));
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
      if (res.responsesDeleted > 0) parts.push(`${res.responsesDeleted} response${res.responsesDeleted === 1 ? '' : 's'} removed`);
      if (res.couponCleared) parts.push('Wave 2 discount cleared');
      if (res.incomingReferralCleared) parts.push('incoming referral rolled back');
      if (res.earnedReferralsCleared > 0) parts.push(`${res.earnedReferralsCleared} earned referral${res.earnedReferralsCleared === 1 ? '' : 's'} cleared`);
      const detailNote = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      setSurveyFlash(`Survey reset — account can now redo Wave 2 from scratch.${detailNote}`);

      onAccountSaved(res.account);
      notifyRewardUpdated();
      await onAfterCouponMutation('Survey reset');
    } catch (err) {
      setResetError(friendlyError(err, 'Failed to reset Wave 2 survey.'));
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
      aria-label={account ? `Account inspector for ${account.email}` : 'Account inspector'}
      onClick={onClose}
    >
      <aside className="px-acc-drawer" onClick={(e) => e.stopPropagation()}>
        {/* Sticky Drawer Header */}
        <div className="px-acc-drawer__head">
          <div className="px-acc-drawer__title-block">
            <div className="px-acc-drawer__eyebrow">
              <span className="px-led px-led--sky" />
              <span>ACCOUNT INSPECTOR</span>
              {account && <span className={`px-badge ${roleBadgeClass(account.role)}`}>{account.role}</span>}
              {isSelf && <span className="px-badge px-badge--amber">YOU</span>}
              {account && (account.referralCount ?? 0) > 0 && (
                <span className="px-badge px-badge--emerald px-badge--num">
                  {account.referralCount} REFERRAL{account.referralCount === 1 ? '' : 'S'}
                </span>
              )}
              {account?.referralCode && (
                <span className="px-badge px-badge--muted px-badge--code">/r/{account.referralCode}</span>
              )}
            </div>

            <div className="px-acc-drawer__name">
              {account?.name ? account.name : <span className="px-muted">(no name)</span>}
            </div>

            {account && (
              <div className="px-acc-email-row">
                <span className="px-code px-acc-email" style={{ color: 'var(--px-text)' }}>
                  {account.email}
                </span>
                <CopyBtn value={account.email} title="Copy email" />
                <a
                  href={`mailto:${account.email}`}
                  className="px-acc-micro-btn px-acc-micro-btn--mail"
                  title={`Email ${account.email}`}
                >
                  ✉ MAIL
                </a>
                {account.phone && (
                  <>
                    <span className="px-muted">·</span>
                    <span className="px-acc-phone">{account.phone}</span>
                    <CopyBtn value={account.phone} title="Copy phone" />
                  </>
                )}
              </div>
            )}

            {account && (
              <div className="px-acc-drawer__meta">
                <span>
                  Joined: <strong className="px-count">{formatDateTime(account.createdAt)}</strong>
                </span>
                {account.lastSignInAt && (
                  <span>
                    Last sign-in: <strong className="px-count">{formatDateTime(account.lastSignInAt)}</strong>
                  </span>
                )}
                {account.firstSource && (
                  <span className="px-acc-source-tag">/p/{account.firstSource}</span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            onClick={onClose}
            aria-label="Close account inspector"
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
                RETRY
              </button>
            </div>
          )}

          {loading && !detail ? (
            <div className="px-empty">Loading full account dossier, live tiers &amp; hall inventory…</div>
          ) : (
            detail && (
              <>
                {/* SECTION 1: Contact & Role */}
                <section className="px-acc-section px-acc-section--sky">
                  <div className="px-acc-section__head">
                    <div className="px-acc-section__title">
                      <span>01 // CONTACT &amp; ROLE</span>
                    </div>
                    {profileSavedFlash && <span className="px-saved-flash">✓ SAVED</span>}
                  </div>

                  {profileError && (
                    <div className="px-alert px-alert--crimson" role="alert">
                      <span>{profileError}</span>
                    </div>
                  )}

                  <form className="px-acc-form-grid" onSubmit={(e) => void handleSaveProfile(e)}>
                    <div className="px-field">
                      <label className="px-field__label" htmlFor="px-acc-name">
                        FULL NAME
                      </label>
                      <input
                        id="px-acc-name"
                        type="text"
                        className="px-input px-input--sm"
                        maxLength={60}
                        placeholder="(no name)"
                        value={nameInput}
                        disabled={profileBusy}
                        onChange={(e) => setNameInput(e.target.value)}
                      />
                    </div>

                    <div className="px-field">
                      <label className="px-field__label" htmlFor="px-acc-phone">
                        PHONE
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
                        STAFF ROLE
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
                            {r.label.toUpperCase()}
                          </option>
                        ))}
                      </select>
                      {isSelf && (
                        <span className="px-acc-help">You cannot demote your own admin account.</span>
                      )}
                    </div>

                    <div className="px-acc-form-footer px-acc-field-full">
                      <div className="px-acc-inline">
                        {detail.account.providers.map((p) => (
                          <span key={p} className={`px-acc-provider ${providerChipClass(p)}`}>
                            {p}
                          </span>
                        ))}
                      </div>
                      <button type="submit" className="px-btn px-btn--sm px-btn--sky" disabled={profileBusy}>
                        {profileBusy ? 'SAVING…' : 'SAVE'}
                      </button>
                    </div>
                  </form>
                </section>

                {/* SECTION 2: Tickets + Add Ticket (Live Tiers) */}
                <section className="px-acc-section px-acc-section--emerald">
                  <div className="px-acc-section__head">
                    <div>
                      <div className="px-acc-section__title">
                        <span>02 // TICKETS</span>
                        <span className="px-count">({detail.tickets.length})</span>
                      </div>
                      <div className="px-section-sub">
                        Live hall:{' '}
                        <strong className="px-count">
                          {liveLoading && freeSeatCount === null
                            ? 'loading…'
                            : freeSeatCount !== null
                              ? `${freeSeatCount} free seats`
                              : 'unavailable'}
                        </strong>
                        {tiers.length > 0 && (
                          <>
                            {' '}
                            · <strong className="px-count">{tiers.length}</strong> live tiers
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
                      {showAddTicket ? 'HIDE FORM' : '+ ADD TICKET'}
                    </button>
                  </div>

                  {liveError && (
                    <div className="px-alert px-alert--amber" role="alert">
                      <span>Live hall/tiers warning: {liveError}</span>
                      <button
                        type="button"
                        className="px-btn px-btn--sm px-btn--ghost"
                        onClick={() => void onRefreshLive()}
                      >
                        RETRY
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
                    <div className="px-empty">No tickets on this account yet.</div>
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
                      <span>03 // COUPONS</span>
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
                      {showGrantCoupon ? 'HIDE FORM' : '+ GRANT COUPON'}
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
                    <div className="px-empty">No coupons issued to this account.</div>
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
                      <span>04 // WAVE 2 SURVEY</span>
                      {detail.survey && (
                        <span className="px-badge px-badge--lavender">{detail.survey.version}</span>
                      )}
                    </div>

                    {canResetSurvey && (
                      <button
                        type="button"
                        className={`px-btn px-btn--sm ${showResetSurvey ? 'px-btn--ghost' : 'px-btn--crimson'}`}
                        onClick={() => {
                          setResetError(null);
                          setShowResetSurvey((prev) => !prev);
                        }}
                      >
                        {showResetSurvey ? 'CLOSE' : 'RESET SURVEY'}
                      </button>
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
                        <span>RESET WAVE 2 SURVEY // ALLOW REDO</span>
                      </div>

                      {resetError && (
                        <div className="px-alert px-alert--crimson" role="alert">
                          <span>{resetError}</span>
                        </div>
                      )}

                      <div className="px-field">
                        <label className="px-field__label" htmlFor={`px-reset-reason-${detail.account.id}`}>
                          REASON (OPTIONAL)
                        </label>
                        <input
                          id={`px-reset-reason-${detail.account.id}`}
                          type="text"
                          className="px-input px-input--sm"
                          value={resetReason}
                          onChange={(e) => setResetReason(e.target.value)}
                          placeholder="Test reset / allow redo"
                          maxLength={160}
                        />
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <label className="px-check">
                          <input
                            type="checkbox"
                            checked={resetRevokeCoupon}
                            onChange={(e) => setResetRevokeCoupon(e.target.checked)}
                          />
                          <span>Clear unused Wave 2 discount (allows full re-test)</span>
                        </label>

                        <label className="px-check">
                          <input
                            type="checkbox"
                            checked={resetClearReferrals}
                            onChange={(e) => setResetClearReferrals(e.target.checked)}
                          />
                          <span>Also clear earned friend referrals (reset to 0/3)</span>
                        </label>
                      </div>

                      <div className="px-acc-form-footer">
                        <span className="px-acc-help">
                          Removes Wave 2 response so this account can retake the survey once more.
                        </span>
                        <div className="px-acc-inline">
                          <button
                            type="button"
                            className="px-btn px-btn--sm px-btn--ghost"
                            disabled={resetBusy}
                            onClick={() => setShowResetSurvey(false)}
                          >
                            CANCEL
                          </button>
                          <button
                            type="submit"
                            className="px-btn px-btn--sm px-btn--crimson"
                            disabled={resetBusy}
                          >
                            {resetBusy ? 'RESETTING…' : 'CONFIRM RESET'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {!detail.survey ? (
                    <div className="px-acc-help" style={{ padding: '4px 0' }}>
                      No Wave 2 survey submitted by this account.
                    </div>
                  ) : (
                    <>
                      <div className="px-acc-survey-meta">
                        <span>
                          Submitted:{' '}
                          <strong className="px-count" style={{ color: 'var(--px-text)' }}>
                            {formatDateTime(detail.survey.createdAt)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Source:{' '}
                          {detail.survey.linkCode ? (
                            <span className="px-link-code">/p/{detail.survey.linkCode}</span>
                          ) : (
                            <span className="px-muted">direct</span>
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
                              <div className="px-acc-survey-qa__prompt">{q.prompt.en}</div>
                              <div className="px-acc-survey-qa__a">
                                {formatSurveyAnswer(q.id, val)}
                                {otherText ? ` — ${otherText}` : ''}
                              </div>
                            </div>
                          );
                        })}
                        {extraSurveyEntries.map(([key, val]) => (
                          <div key={key} className="px-acc-survey-qa">
                            <div className="px-acc-survey-qa__q">{key}</div>
                            <div className="px-acc-survey-qa__a">{formatSurveyAnswer(key, val)}</div>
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
        setError(friendlyError(err, 'Failed to load accounts ledger.'));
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
        setLiveError(friendlyError(err, 'Could not load live tiers or hall map.'));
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
      setDetailError(friendlyError(err, 'Failed to load account detail.'));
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
                <span>ACCOUNTS LEDGER</span>
                <span className="px-count">({total.toLocaleString('en-US')})</span>
              </div>
              <div className="px-section-sub">
                Inspect fans &amp; staff, manage roles, grant live-tier tickets, and issue coupons
                {accounts.length < total && (
                  <>
                    {' '}
                    · Showing first <strong className="px-count">{accounts.length}</strong> of{' '}
                    <strong className="px-count">{total}</strong>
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
              {loading ? 'LOADING…' : 'REFRESH'}
            </button>
          </div>

          <div className="px-acc-filters__controls">
            <div className="px-acc-search-wrap">
              <input
                type="search"
                className="px-input px-input--sm px-acc-search-input"
                placeholder="Search email, name, phone, order/ticket code, or /p/source…"
                aria-label="Search accounts"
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
                CLEAR
              </button>
            </div>

            <div className="px-pills" role="group" aria-label="Filter accounts by role">
              {ROLE_FILTERS.map((rf) => {
                const active = roleFilter === rf.id;
                return (
                  <button
                    key={rf.id}
                    type="button"
                    className={`px-pill ${rf.activeTone} ${active ? 'px-pill--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setRoleFilter(rf.id)}
                  >
                    {rf.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{error}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadAccounts()}>
            RETRY
          </button>
        </div>
      )}

      {/* Accounts Ledger Table */}
      <div className="px-panel">
        {loading && accounts.length === 0 ? (
          <div className="px-empty">Loading accounts ledger…</div>
        ) : accounts.length === 0 ? (
          <div className="px-empty">
            No accounts match the current filter.
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th>Auth / Source</th>
                  <th>Survey / Coupons</th>
                  <th>Tickets</th>
                  <th>Joined</th>
                  <th className="px-num">Inspect</th>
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
                              <span className="px-muted">(no name)</span>
                            )}
                            {acc.id === currentUserId && (
                              <span className="px-badge px-badge--amber">YOU</span>
                            )}
                          </div>
                          <div className="px-acc-email-row">
                            <span className="px-code px-acc-email">{acc.email}</span>
                            <CopyBtn value={acc.email} title="Copy email address" />
                            <a
                              href={`mailto:${acc.email}`}
                              className="px-acc-micro-btn px-acc-micro-btn--mail"
                              title={`Send email to ${acc.email}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              ✉ MAIL
                            </a>
                          </div>
                        </div>
                      </td>

                      {/* 2. Phone */}
                      <td>
                        {acc.phone ? (
                          <div className="px-acc-phone-row">
                            <span className="px-acc-phone">{acc.phone}</span>
                            <CopyBtn value={acc.phone} title="Copy phone number" />
                          </div>
                        ) : (
                          <span className="px-muted">—</span>
                        )}
                      </td>

                      {/* 3. Role */}
                      <td>
                        <span className={`px-badge ${roleBadgeClass(acc.role)}`}>{acc.role}</span>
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
                              direct
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 5. Survey / Coupons */}
                      <td>
                        <div className="px-acc-stack">
                          {acc.surveyCompleted ? (
                            <span className="px-badge px-badge--emerald">W2 DONE</span>
                          ) : (
                            <span className="px-muted">—</span>
                          )}
                          {acc.activeCoupons > 0 && (
                            <span className="px-badge px-badge--lavender px-badge--num">
                              {acc.activeCoupons} {acc.activeCoupons === 1 ? 'COUPON' : 'COUPONS'}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 6. Tickets */}
                      <td>
                        {acc.ticketsValid > 0 || acc.ticketsHeld > 0 ? (
                          <div className="px-acc-stack">
                            <div className="px-acc-ticket-nums">
                              <span>{acc.ticketsValid} valid</span>
                              {acc.ticketsHeld > 0 && (
                                <span className="px-amber">+{acc.ticketsHeld} held</span>
                              )}
                            </div>
                            <span className="px-acc-vnd">{formatVnd(acc.totalPaidVnd)}</span>
                          </div>
                        ) : (
                          <span className="px-muted px-count">0</span>
                        )}
                      </td>

                      {/* 7. Joined */}
                      <td>
                        <span className="px-acc-date">{formatDateTime(acc.createdAt)}</span>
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
                          {isSelected ? 'OPEN' : 'VIEW'}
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
