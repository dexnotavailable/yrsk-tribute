import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  isApiError,
  type BankTxCategory,
  type FundStatus,
  type StaffBankTx,
  type StaffPayment,
} from '../api';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

type PaymentFilter = 'queued' | 'matched' | 'dismissed' | 'all';
type CategoryFilter = 'all' | BankTxCategory;

const PAYMENT_FILTERS: readonly { id: PaymentFilter; label: { en: string; vi: string } }[] = [
  { id: 'queued', label: { en: 'QUEUED', vi: 'CHƯA KHỚP' } },
  { id: 'matched', label: { en: 'MATCHED', vi: 'ĐÃ KHỚP' } },
  { id: 'dismissed', label: { en: 'DISMISSED', vi: 'ĐÃ BỎ QUA' } },
  { id: 'all', label: { en: 'ALL', vi: 'TẤT CẢ' } },
];

const AUTO_SYNC_MS = 60_000;
const MIN_FOCUS_SYNC_GAP_MS = 15_000;

function formatClockTime(lang: StaffLang): string {
  return new Date().toLocaleTimeString(staffLocale(lang), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

const CATEGORIES: readonly { value: BankTxCategory; label: { en: string; vi: string } }[] = [
  { value: 'fund', label: { en: 'FUND', vi: 'QUỸ CHUNG' } },
  { value: 'ticket', label: { en: 'TICKET', vi: 'TIỀN VÉ' } },
  { value: 'expense', label: { en: 'EXPENSE', vi: 'CHI PHÍ' } },
  { value: 'other', label: { en: 'OTHER', vi: 'KHÁC' } },
  { value: 'personal_ignored', label: { en: 'PERSONAL_IGNORED', vi: 'CÁ NHÂN (BỎ QUA)' } },
];

function formatVnd(amount: number, lang: StaffLang): string {
  return `${Math.round(amount).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')}đ`;
}

function formatDateTime(iso: string | null, lang: StaffLang): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(staffLocale(lang), {
    year: '2-digit',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function reasonBadgeClass(reason: string | null): string {
  switch (reason) {
    case 'wrong_amount':
    case 'seats_taken':
      return 'px-badge--crimson';
    case 'unknown_code':
    case 'no_code':
      return 'px-badge--amber';
    case 'already_paid':
      return 'px-badge--sky';
    default:
      return 'px-badge--muted';
  }
}

function reasonLabel(reason: string | null, lang: StaffLang): string {
  const vi = lang === 'vi';
  switch (reason) {
    case 'wrong_amount':
      return vi ? 'SAI SỐ TIỀN' : 'WRONG AMOUNT';
    case 'unknown_code':
      return vi ? 'MÃ KHÔNG TỒN TẠI' : 'UNKNOWN CODE';
    case 'no_code':
      return vi ? 'THIẾU MÃ ĐƠN' : 'NO CODE';
    case 'already_paid':
      return vi ? 'ĐÃ THANH TOÁN' : 'ALREADY PAID';
    case 'seats_taken':
      return vi ? 'GHẾ ĐÃ CÓ NGƯỜI ĐẶT' : 'SEATS TAKEN';
    default:
      return reason ? reason.toUpperCase() : vi ? 'CHƯA RÕ LÝ DO' : 'UNSPECIFIED';
  }
}

function paymentStatusLabel(status: StaffPayment['status'], lang: StaffLang): string {
  if (lang !== 'vi') return status;
  switch (status) {
    case 'queued':
      return 'CHƯA KHỚP';
    case 'matched':
      return 'ĐÃ KHỚP';
    case 'dismissed':
      return 'ĐÃ BỎ QUA';
  }
}

function paymentSourceLabel(source: StaffPayment['source'], lang: StaffLang): string {
  if (lang !== 'vi') return source;
  switch (source) {
    case 'poll':
      return 'ĐỒNG BỘ';
    case 'webhook':
      return 'WEBHOOK';
    case 'test':
      return 'THỬ NGHIỆM';
  }
}

type PaymentQueueCardProps = {
  payment: StaffPayment;
  onResolved: (msg: string) => void;
};

function PaymentQueueCard({ payment, onResolved }: PaymentQueueCardProps) {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const [orderCode, setOrderCode] = useState(payment.orderCode ?? payment.code ?? '');
  const [attachNote, setAttachNote] = useState('');
  const [dismissNote, setDismissNote] = useState('');
  const [busy, setBusy] = useState<'attach' | 'dismiss' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleAttach = async () => {
    const cleanCode = orderCode.trim().toUpperCase();
    if (!cleanCode) {
      setLocalError(
        tx(
          'Enter an order code (e.g. YT104202) to attach this transfer.',
          'Vui lòng nhập mã đơn (VD: YT104202) để gắn giao dịch chuyển khoản này.',
        ),
      );
      return;
    }
    setBusy('attach');
    setLocalError(null);
    try {
      const res = await api.resolvePayment({
        paymentId: payment.id,
        action: 'attach',
        orderCode: cleanCode,
        note: attachNote.trim() || null,
      });
      const resolvedCode = res.payment.orderCode ?? cleanCode;
      onResolved(
        tx(
          `Attached SePay #${payment.sepayId} (${formatVnd(payment.amountVnd, lang)}) to order ${resolvedCode}.`,
          `Đã gắn SePay #${payment.sepayId} (${formatVnd(payment.amountVnd, lang)}) vào đơn ${resolvedCode}.`,
        ),
      );
    } catch (err) {
      setLocalError(
        isApiError(err) ? `${err.code}: ${err.message}` : tx('Failed to attach payment', 'Không thể gắn giao dịch vào đơn'),
      );
    } finally {
      setBusy(null);
    }
  };

  const handleDismiss = async () => {
    const cleanNote = dismissNote.trim();
    if (!cleanNote) {
      setLocalError(
        tx(
          'A resolution note is required before dismissing a payment.',
          'Cần nhập ghi chú xử lý trước khi bỏ qua giao dịch.',
        ),
      );
      return;
    }
    setBusy('dismiss');
    setLocalError(null);
    try {
      await api.resolvePayment({
        paymentId: payment.id,
        action: 'dismiss',
        note: cleanNote,
      });
      onResolved(
        tx(
          `Dismissed SePay #${payment.sepayId} (${formatVnd(payment.amountVnd, lang)}).`,
          `Đã bỏ qua SePay #${payment.sepayId} (${formatVnd(payment.amountVnd, lang)}).`,
        ),
      );
    } catch (err) {
      setLocalError(
        isApiError(err) ? `${err.code}: ${err.message}` : tx('Failed to dismiss payment', 'Không thể bỏ qua giao dịch'),
      );
    } finally {
      setBusy(null);
    }
  };

  const cardStatusClass =
    payment.status === 'matched'
      ? 'px-pay-card--matched'
      : payment.status === 'dismissed'
        ? 'px-pay-card--dismissed'
        : '';

  return (
    <div className={`px-pay-card ${cardStatusClass}`}>
      <div className="px-pay-card__top">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className="px-badge px-badge--muted px-badge--code">SEPAY #{payment.sepayId}</span>
          <span className="px-badge px-badge--sky">{paymentSourceLabel(payment.source, lang)}</span>
          <span
            className={`px-badge ${
              payment.status === 'matched'
                ? 'px-badge--emerald'
                : payment.status === 'dismissed'
                  ? 'px-badge--crimson'
                  : 'px-badge--amber'
            }`}
          >
            {paymentStatusLabel(payment.status, lang)}
          </span>
          {payment.reason && (
            <span className={`px-badge ${reasonBadgeClass(payment.reason)}`}>{reasonLabel(payment.reason, lang)}</span>
          )}
          <span className="px-muted" style={{ fontSize: '11px' }}>
            {tx('Bank time:', 'Giờ ngân hàng:')} {formatDateTime(payment.bankTime, lang)}
          </span>
        </div>

        <div className="px-pay-card__amount">{formatVnd(payment.amountVnd, lang)}</div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div className="px-pay-card__note" style={{ flex: '1 1 280px' }}>
          {payment.note || <span className="px-muted">{tx('(empty transfer note)', '(không có nội dung chuyển khoản)')}</span>}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="px-muted" style={{ fontSize: '11px' }}>
            {tx('EXTRACTED CODE:', 'MÃ TRÍCH XUẤT:')}
          </span>
          {payment.code ? (
            <span className="px-badge px-badge--sky px-badge--code">{payment.code}</span>
          ) : (
            <span className="px-badge px-badge--muted">{tx('NONE', 'KHÔNG CÓ')}</span>
          )}
        </div>
      </div>

      {localError && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{localError}</span>
        </div>
      )}

      {payment.status === 'queued' ? (
        <div className="px-pay-actions">
          <div className="px-pay-action-box">
            <div className="px-field__label px-emerald">{tx('ATTACH TO ORDER', 'GẮN VÀO ĐƠN HÀNG')}</div>
            <div className="px-pay-action-box__row">
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder={tx('Order code (YT…)', 'Mã đơn (YT…)')}
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                aria-label={tx(`Order code for payment ${payment.sepayId}`, `Mã đơn cho giao dịch SePay ${payment.sepayId}`)}
              />
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder={tx('Optional note…', 'Ghi chú (không bắt buộc)…')}
                value={attachNote}
                onChange={(e) => setAttachNote(e.target.value)}
                aria-label={tx(`Attach note for payment ${payment.sepayId}`, `Ghi chú gắn đơn cho giao dịch SePay ${payment.sepayId}`)}
              />
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--emerald"
                disabled={busy !== null}
                onClick={() => void handleAttach()}
              >
                {busy === 'attach' ? tx('ATTACHING…', 'ĐANG GẮN…') : tx('ATTACH', 'GẮN ĐƠN')}
              </button>
            </div>
          </div>

          <div className="px-pay-action-box">
            <div className="px-field__label px-crimson">{tx('DISMISS TRANSFER', 'BỎ QUA GIAO DỊCH')}</div>
            <div className="px-pay-action-box__row">
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder={tx('Required reason (e.g. personal transfer)…', 'Lý do bắt buộc (VD: chuyển khoản cá nhân)…')}
                value={dismissNote}
                onChange={(e) => setDismissNote(e.target.value)}
                aria-label={tx(`Dismiss reason for payment ${payment.sepayId}`, `Lý do bỏ qua giao dịch SePay ${payment.sepayId}`)}
              />
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy !== null}
                onClick={() => void handleDismiss()}
              >
                {busy === 'dismiss' ? tx('DISMISSING…', 'ĐANG BỎ QUA…') : tx('DISMISS', 'BỎ QUA')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="px-dim" style={{ fontSize: '12px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <span>
            {tx('Resolved by:', 'Người xử lý:')}{' '}
            <strong style={{ color: 'var(--px-text)' }}>{payment.resolvedBy ?? '—'}</strong>
          </span>
          <span>
            {tx('At:', 'Lúc:')} {formatDateTime(payment.resolvedAt, lang)}
          </span>
          {payment.orderCode && (
            <span>
              {tx('Order:', 'Đơn:')} <strong className="px-emerald px-code">{payment.orderCode}</strong>
            </span>
          )}
          {payment.resolutionNote && (
            <span>
              {tx('Note:', 'Ghi chú:')} “{payment.resolutionNote}”
            </span>
          )}
        </div>
      )}
    </div>
  );
}

type BankTxRowProps = {
  tx: StaffBankTx;
  onSaved: (updated: StaffBankTx) => void;
  onError: (msg: string) => void;
};

function BankTxRow({ tx, onSaved, onError }: BankTxRowProps) {
  const lang = useStaffLang();
  const t = useStaffCopy();
  const [displayNote, setDisplayNote] = useState(tx.displayNote ?? '');
  const [category, setCategory] = useState<BankTxCategory>(tx.category);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const flashRef = useRef<number | null>(null);
  const prevServerNoteRef = useRef(tx.displayNote ?? '');
  const prevServerCatRef = useRef<BankTxCategory>(tx.category);

  useEffect(() => {
    const nextServerNote = tx.displayNote ?? '';
    if (nextServerNote !== prevServerNoteRef.current) {
      // Only sync from server if user hasn't diverged from the previous server value
      setDisplayNote((cur) => (cur === prevServerNoteRef.current ? nextServerNote : cur));
      prevServerNoteRef.current = nextServerNote;
    }
  }, [tx.displayNote]);

  useEffect(() => {
    if (tx.category !== prevServerCatRef.current) {
      setCategory((cur) => (cur === prevServerCatRef.current ? tx.category : cur));
      prevServerCatRef.current = tx.category;
    }
  }, [tx.category]);

  useEffect(() => {
    return () => {
      if (flashRef.current !== null) window.clearTimeout(flashRef.current);
    };
  }, []);

  const isDirty = category !== tx.category || displayNote.trim() !== (tx.displayNote ?? '').trim();
  const isUnreviewed = tx.reviewedAt === null;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await api.classifyBankTx({
        txId: tx.id,
        category,
        displayNote: displayNote.trim() || null,
      });
      onSaved(updated);
      setSavedFlash(true);
      if (flashRef.current !== null) window.clearTimeout(flashRef.current);
      flashRef.current = window.setTimeout(() => setSavedFlash(false), 1800);
    } catch (err) {
      onError(
        isApiError(err) ? `${err.code}: ${err.message}` : t('Failed to classify transaction', 'Không thể phân loại giao dịch'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className={category === 'personal_ignored' ? 'px-row--dim' : undefined}>
      <td style={{ whiteSpace: 'nowrap' }}>
        <div className="px-code" style={{ fontWeight: 700 }}>#{tx.sepayId}</div>
        <div className="px-muted" style={{ fontSize: '11px' }}>
          {formatDateTime(tx.bankTime, lang)}
        </div>
      </td>

      <td>
        <span className={`px-badge ${tx.direction === 'in' ? 'px-badge--emerald' : 'px-badge--crimson'}`}>
          {tx.direction === 'in' ? t('+IN', '+THU') : t('-OUT', '-CHI')}
        </span>
      </td>

      <td
        className={`px-num ${tx.direction === 'in' ? 'px-emerald' : 'px-crimson'}`}
        style={{ fontWeight: 700 }}
      >
        {tx.direction === 'in' ? '+' : '-'}
        {formatVnd(tx.amountVnd, lang)}
      </td>

      <td style={{ minWidth: '190px', maxWidth: '280px' }}>
        <div style={{ wordBreak: 'break-word' }} className="px-dim">
          {tx.rawNote}
        </div>
        {tx.orderCode && (
          <span className="px-badge px-badge--sky px-badge--code" style={{ marginTop: '4px' }}>
            {tx.orderCode}
          </span>
        )}
      </td>

      <td style={{ minWidth: '210px' }}>
        <input
          type="text"
          className="px-input px-input--sm"
          style={{ width: '100%' }}
          placeholder={t('Public Sao Ke display note…', 'Ghi chú hiển thị trên Sao kê công khai…')}
          value={displayNote}
          aria-label={t(`Display note for SePay ${tx.sepayId}`, `Ghi chú hiển thị cho SePay ${tx.sepayId}`)}
          onChange={(e) => setDisplayNote(e.target.value)}
        />
      </td>

      <td>
        <select
          className="px-select px-select--sm"
          value={category}
          aria-label={t(`Category for SePay ${tx.sepayId}`, `Phân loại cho SePay ${tx.sepayId}`)}
          onChange={(e) => setCategory(e.target.value as BankTxCategory)}
        >
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label[lang]}
            </option>
          ))}
        </select>
      </td>

      <td style={{ whiteSpace: 'nowrap' }}>
        {isUnreviewed ? (
          <span className="px-badge px-badge--amber">
            <span className="px-led px-led--amber" />
            {t('UNREVIEWED', 'CHỜ DUYỆT')}
          </span>
        ) : (
          <div>
            <span className="px-badge px-badge--emerald">{t('REVIEWED', 'ĐÃ DUYỆT')}</span>
            {tx.reviewedBy && (
              <div className="px-muted" style={{ fontSize: '10px', marginTop: '2px' }}>
                {t('by', 'bởi')} {tx.reviewedBy}
              </div>
            )}
          </div>
        )}
      </td>

      <td style={{ whiteSpace: 'nowrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            className={`px-btn px-btn--sm ${isDirty || isUnreviewed ? 'px-btn--amber' : 'px-btn--ghost'}`}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? t('SAVING…', 'ĐANG LƯU…') : t('SAVE', 'LƯU')}
          </button>
          {savedFlash && <span className="px-saved-flash">{t('SAVED', 'ĐÃ LƯU')}</span>}
        </div>
      </td>
    </tr>
  );
}

export function PaymentsTab() {
  const lang = useStaffLang();
  const tx = useStaffCopy();
  const langRef = useRef(lang);
  langRef.current = lang;

  // Section 1: Unmatched Payments
  const [payFilter, setPayFilter] = useState<PaymentFilter>('queued');
  const [payments, setPayments] = useState<StaffPayment[]>([]);
  const [queuedCount, setQueuedCount] = useState<number | null>(null);
  const [payLoading, setPayLoading] = useState(true);
  const [payError, setPayError] = useState<string | null>(null);
  const [payToast, setPayToast] = useState<string | null>(null);

  // Section 2: BTC Fund Ledger
  const [fund, setFund] = useState<FundStatus | null>(null);
  const [catFilter, setCatFilter] = useState<CategoryFilter>('all');
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [bankTxs, setBankTxs] = useState<StaffBankTx[]>([]);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError] = useState<string | null>(null);

  // Live auto-sync clock
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const lastSyncAtRef = useRef(0);

  const loadPayments = useCallback(
    async (silent = false) => {
      if (!silent) {
        setPayLoading(true);
        setPayError(null);
      }
      try {
        if (payFilter === 'queued') {
          const list = await api.staffPayments('queued');
          setPayments(list);
          setQueuedCount(list.length);
        } else if (payFilter === 'all') {
          const list = await api.staffPayments('all');
          setPayments(list);
          setQueuedCount(list.filter((p) => p.status === 'queued').length);
        } else {
          const [list, queuedList] = await Promise.all([
            api.staffPayments(payFilter),
            api.staffPayments('queued'),
          ]);
          setPayments(list);
          setQueuedCount(queuedList.length);
        }
        if (silent) setPayError(null);
      } catch (err) {
        if (!silent) {
          setPayError(
            isApiError(err)
              ? `${err.code}: ${err.message}`
              : langRef.current === 'vi'
                ? 'Không thể tải hàng đợi đối soát'
                : 'Failed to load payment queue',
          );
        }
      } finally {
        if (!silent) setPayLoading(false);
      }
    },
    [payFilter],
  );

  const loadFund = useCallback(async (silent = false) => {
    try {
      const status = await api.fundStatus(15);
      setFund(status);
    } catch (err) {
      if (!silent) {
        setBankError(
          isApiError(err)
            ? `${err.code}: ${err.message}`
            : langRef.current === 'vi'
              ? 'Không thể tải số dư quỹ'
              : 'Failed to load fund balance',
        );
      }
    }
  }, []);

  const loadBankTxs = useCallback(
    async (silent = false) => {
      if (!silent) {
        setBankLoading(true);
        setBankError(null);
      }
      try {
        const list = await api.staffBankTransactions(catFilter === 'all' ? null : catFilter, onlyUnreviewed);
        setBankTxs(list);
        if (silent) setBankError(null);
      } catch (err) {
        if (!silent) {
          setBankError(
            isApiError(err)
              ? `${err.code}: ${err.message}`
              : langRef.current === 'vi'
                ? 'Không thể tải danh sách giao dịch ngân hàng'
                : 'Failed to load bank transactions',
          );
        }
      } finally {
        if (!silent) setBankLoading(false);
      }
    },
    [catFilter, onlyUnreviewed],
  );

  const syncAll = useCallback(
    async (silent = false) => {
      lastSyncAtRef.current = Date.now();
      await Promise.allSettled([loadPayments(silent), loadFund(silent), loadBankTxs(silent)]);
      setLastSynced(formatClockTime(langRef.current));
    },
    [loadPayments, loadFund, loadBankTxs],
  );

  useEffect(() => {
    lastSyncAtRef.current = Date.now();
    void loadPayments(false).then(() => setLastSynced(formatClockTime(langRef.current)));
  }, [loadPayments]);

  useEffect(() => {
    void loadFund(false);
  }, [loadFund]);

  useEffect(() => {
    lastSyncAtRef.current = Date.now();
    void loadBankTxs(false).then(() => setLastSynced(formatClockTime(langRef.current)));
  }, [loadBankTxs]);

  // Silent 60s auto-sync while visible + throttled focus/visibilitychange refresh
  useEffect(() => {
    const maybeSilentSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAtRef.current < MIN_FOCUS_SYNC_GAP_MS) return;
      void syncAll(true);
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncAll(true);
      }
    }, AUTO_SYNC_MS);

    window.addEventListener('focus', maybeSilentSync);
    document.addEventListener('visibilitychange', maybeSilentSync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', maybeSilentSync);
      document.removeEventListener('visibilitychange', maybeSilentSync);
    };
  }, [syncAll]);

  const handlePaymentResolved = (msg: string) => {
    setPayToast(msg);
    void syncAll(true);
    window.setTimeout(() => setPayToast(null), 4000);
  };

  const handleBankTxSaved = (updated: StaffBankTx) => {
    setBankTxs((prev) =>
      prev
        .map((row) => (row.id === updated.id ? updated : row))
        .filter((row) => {
          if (catFilter !== 'all' && row.category !== catFilter) return false;
          if (onlyUnreviewed && row.reviewedAt !== null) return false;
          return true;
        }),
    );
    // Live-refresh fund status so balance & progress bar update immediately
    void loadFund(true);
  };

  const fundPct =
    fund && fund.targetVnd > 0 ? Math.max(0, Math.min(100, (fund.balanceVnd / fund.targetVnd) * 100)) : 0;

  const hasQueued = (queuedCount ?? 0) > 0;
  const isAllClearCompact = !hasQueued && payFilter === 'queued' && payments.length === 0 && !payLoading;
  const activePayFilterLabel =
    PAYMENT_FILTERS.find((f) => f.id === payFilter)?.label[lang] ?? payFilter.toUpperCase();

  const autoSyncBadge = (
    <span
      className="px-badge px-badge--muted px-badge--num"
      title={tx(
        'Silently refreshes every 60s and when returning to this tab',
        'Tự động làm mới mỗi 60 giây và khi quay lại tab này',
      )}
    >
      {tx('AUTO-SYNC 60S', 'TỰ ĐỒNG BỘ 60S')}
      {lastSynced ? ` · ${lastSynced}` : ''}
    </span>
  );

  const paymentQueuePanel = (
    <div
      className={`px-panel ${
        hasQueued
          ? 'px-panel--accent-amber'
          : isAllClearCompact
            ? 'px-panel--tight px-panel--accent-emerald'
            : 'px-panel--accent-emerald'
      }`}
    >
      <div
        className="px-section-head"
        style={isAllClearCompact && !payToast && !payError ? { marginBottom: '10px' } : undefined}
      >
        <div>
          <div className="px-section-title">
            <span className={`px-led ${hasQueued ? 'px-led--amber' : 'px-led--emerald'}`} />
            <span>
              {hasQueued
                ? tx('PAYMENT QUEUE // UNMATCHED', 'ĐỐI SOÁT THANH TOÁN // CHƯA KHỚP')
                : payFilter === 'queued'
                  ? tx('PAYMENT QUEUE // ALL CLEAR', 'ĐỐI SOÁT THANH TOÁN // ĐÃ XỬ LÝ HẾT')
                  : tx(
                      `PAYMENT QUEUE // ALL CLEAR · ${payFilter.toUpperCase()}`,
                      `ĐỐI SOÁT THANH TOÁN // ĐÃ XỬ LÝ HẾT · ${activePayFilterLabel}`,
                    )}
            </span>
            <span className="px-count">({payments.length})</span>
          </div>
          <div className="px-section-sub">
            {lang === 'vi' ? (
              <>
                Chuyển khoản mua vé đúng mã <span className="px-code">YTxxxxxx</span> sẽ tự động xác nhận, còn khoản
                thu ngoài vé sẽ tự ghi nhận vào Quỹ BTC. Hàng đợi này chỉ giữ lại giao dịch sai mã đơn, sai số tiền
                hoặc thiếu mã khi đang có đơn giữ chỗ.
              </>
            ) : (
              <>
                Matched <span className="px-code">YTxxxxxx</span> ticket payments confirm automatically and non-ticket
                inflows auto-file into the BTC Fund. This queue only flags broken ticket codes, wrong amounts, or
                uncoded transfers while a checkout hold is active.
              </>
            )}
          </div>
        </div>

        <div className="px-toolbar">
          <div
            className="px-pills"
            role="tablist"
            aria-label={tx('Payment queue status filter', 'Lọc trạng thái hàng đợi thanh toán')}
          >
            {PAYMENT_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={payFilter === f.id}
                className={`px-pill ${
                  f.id === 'queued'
                    ? 'px-pill--amber'
                    : f.id === 'matched'
                      ? 'px-pill--emerald'
                      : f.id === 'dismissed'
                        ? 'px-pill--crimson'
                        : ''
                } ${payFilter === f.id ? 'px-pill--active' : ''}`}
                onClick={() => setPayFilter(f.id)}
              >
                {f.label[lang]}
              </button>
            ))}
          </div>
          {hasQueued && autoSyncBadge}
          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            disabled={payLoading}
            onClick={() => {
              lastSyncAtRef.current = Date.now();
              void loadPayments(false).then(() => setLastSynced(formatClockTime(langRef.current)));
            }}
          >
            {payLoading ? '…' : tx('REFRESH', 'LÀM MỚI')}
          </button>
        </div>
      </div>

      {payToast && (
        <div className="px-alert px-alert--emerald" role="status" style={{ marginBottom: '12px' }}>
          <span>{payToast}</span>
        </div>
      )}

      {payError && (
        <div className="px-alert px-alert--crimson" role="alert" style={{ marginBottom: '12px' }}>
          <span>{payError}</span>
        </div>
      )}

      {payLoading && payments.length === 0 ? (
        <div className="px-empty">{tx('Loading SePay queue…', 'Đang tải hàng đợi SePay…')}</div>
      ) : payments.length === 0 ? (
        <div className="px-empty" style={isAllClearCompact ? { padding: '14px 16px' } : undefined}>
          {payFilter === 'queued'
            ? tx(
                'All clear — 0 unmatched transfers waiting. Switch to MATCHED, DISMISSED, or ALL to inspect past transfers.',
                'Đã xử lý hết — không có giao dịch chưa khớp nào đang chờ. Chuyển sang ĐÃ KHỚP, ĐÃ BỎ QUA hoặc TẤT CẢ để xem lịch sử.',
              )
            : payFilter === 'matched'
              ? tx('No matched payments found.', 'Không tìm thấy giao dịch đã khớp nào.')
              : payFilter === 'dismissed'
                ? tx('No dismissed payments found.', 'Không tìm thấy giao dịch đã bỏ qua nào.')
                : tx('No payments found.', 'Chưa có giao dịch thanh toán nào.')}
        </div>
      ) : (
        <div className="px-pay-list">
          {payments.map((p) => (
            <PaymentQueueCard key={p.id} payment={p} onResolved={handlePaymentResolved} />
          ))}
        </div>
      )}
    </div>
  );

  const btcFundPanel = (
    <div className="px-panel px-panel--accent-emerald">
      <div className="px-section-head">
        <div>
          <div className="px-section-title">
            <span className="px-led px-led--emerald" />
            {tx('BTC FUND ("SAO KE") LEDGER', 'SỔ QUỸ BTC ("SAO KÊ")')}
          </div>
          <div className="px-section-sub">
            {fund
              ? tx(
                  `${fund.accountLabel} · Bank synced ${formatDateTime(fund.lastSyncedAt, lang)}`,
                  `${fund.accountLabel} · Đồng bộ ngân hàng lúc ${formatDateTime(fund.lastSyncedAt, lang)}`,
                )
              : tx(
                  'Classify bank movements and set public display notes',
                  'Phân loại giao dịch ngân hàng và đặt ghi chú hiển thị công khai',
                )}
          </div>
        </div>

        <div className="px-toolbar">
          {!hasQueued && autoSyncBadge}
          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            disabled={bankLoading}
            onClick={() => void syncAll(false)}
          >
            {bankLoading ? tx('SYNCING…', 'ĐANG ĐỒNG BỘ…') : tx('REFRESH LEDGER', 'LÀM MỚI SỔ QUỸ')}
          </button>
        </div>
      </div>

      {/* Fund Summary Strip */}
      {fund && (
        <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="px-kpi-grid">
            <div className="px-kpi px-kpi--emerald">
              <div className="px-kpi__label">{tx('PROJECT FUND BALANCE', 'SỐ DƯ QUỸ DỰ ÁN')}</div>
              <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                {formatVnd(fund.balanceVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>
                  {tx(`${fundPct.toFixed(1)}% of target`, `Đạt ${fundPct.toFixed(1)}% mục tiêu`)}
                </span>
                <span>
                  {tx(`${fund.txCount} included tx`, `${fund.txCount} giao dịch tính quỹ`)}
                </span>
              </div>
            </div>

            <div className="px-kpi px-kpi--sky">
              <div className="px-kpi__label">{tx('TOTAL INFLOWS', 'TỔNG THU')}</div>
              <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                +{formatVnd(fund.totalInVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>{tx('Excludes personal_ignored', 'Không tính khoản cá nhân (bỏ qua)')}</span>
              </div>
            </div>

            <div className="px-kpi px-kpi--crimson">
              <div className="px-kpi__label">{tx('TOTAL OUTFLOWS', 'TỔNG CHI')}</div>
              <div className="px-kpi__val px-kpi__val--vnd px-crimson">
                -{formatVnd(fund.totalOutVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>{tx('Recorded expenses', 'Chi phí đã ghi nhận')}</span>
              </div>
            </div>

            <div className="px-kpi px-kpi--amber">
              <div className="px-kpi__label">{tx('TARGET BUDGET', 'NGÂN SÁCH MỤC TIÊU')}</div>
              <div className="px-kpi__val px-kpi__val--vnd px-amber">
                {formatVnd(fund.targetVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>
                  {tx(
                    `Synced ${formatDateTime(fund.lastSyncedAt, lang)}`,
                    `Đồng bộ ${formatDateTime(fund.lastSyncedAt, lang)}`,
                  )}
                </span>
              </div>
            </div>
          </div>

          <div
            className="px-meter px-meter--lg"
            aria-label={tx('BTC Fund progress toward target', 'Tiến độ Quỹ BTC so với mục tiêu')}
          >
            <div className="px-meter__fill px-meter__fill--emerald" style={{ width: `${fundPct}%` }} />
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
        <div
          className="px-pills"
          role="tablist"
          aria-label={tx('Bank transaction category filter', 'Lọc phân loại giao dịch ngân hàng')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={catFilter === 'all'}
            className={`px-pill ${catFilter === 'all' ? 'px-pill--active' : ''}`}
            onClick={() => setCatFilter('all')}
          >
            {tx('ALL', 'TẤT CẢ')}
          </button>
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              role="tab"
              aria-selected={catFilter === c.value}
              className={`px-pill ${catFilter === c.value ? 'px-pill--active' : ''}`}
              onClick={() => setCatFilter(c.value)}
            >
              {c.label[lang]}
            </button>
          ))}
        </div>

        <label className="px-check">
          <input
            type="checkbox"
            checked={onlyUnreviewed}
            onChange={(e) => setOnlyUnreviewed(e.target.checked)}
          />
          {tx('UNREVIEWED ONLY', 'CHỈ CHỜ DUYỆT')}
        </label>
      </div>

      {bankError && (
        <div className="px-alert px-alert--crimson" role="alert" style={{ marginBottom: '12px' }}>
          <span>{bankError}</span>
        </div>
      )}

      {bankLoading && bankTxs.length === 0 ? (
        <div className="px-empty">{tx('Loading bank transactions…', 'Đang tải giao dịch ngân hàng…')}</div>
      ) : bankTxs.length === 0 ? (
        <div className="px-empty">
          {tx('No bank transactions match the current filters.', 'Không có giao dịch ngân hàng nào khớp bộ lọc hiện tại.')}
        </div>
      ) : (
        <div className="px-table-wrap">
          <table className="px-table">
            <thead>
              <tr>
                <th>{tx('SePay ID', 'Mã SePay')}</th>
                <th>{tx('Dir', 'Thu/Chi')}</th>
                <th className="px-num">{tx('Amount', 'Số tiền')}</th>
                <th>{tx('Raw Bank Note', 'Nội dung gốc')}</th>
                <th>{tx('Display Note (Inline)', 'Ghi chú Sao kê')}</th>
                <th>{tx('Category', 'Phân loại')}</th>
                <th>{tx('Review', 'Duyệt')}</th>
                <th>{tx('Action', 'Thao tác')}</th>
              </tr>
            </thead>
            <tbody>
              {bankTxs.map((row) => (
                <BankTxRow key={row.id} tx={row} onSaved={handleBankTxSaved} onError={setBankError} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return hasQueued ? (
    <>
      {paymentQueuePanel}
      {btcFundPanel}
    </>
  ) : (
    <>
      {btcFundPanel}
      {paymentQueuePanel}
    </>
  );
}
