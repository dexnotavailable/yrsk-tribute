import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  isApiError,
  type BankTxCategory,
  type FundStatus,
  type StaffBankTx,
  type StaffPayment,
} from '../api';

type PaymentFilter = 'queued' | 'matched' | 'dismissed' | 'all';
type CategoryFilter = 'all' | BankTxCategory;

const PAYMENT_FILTERS: readonly { id: PaymentFilter; label: string }[] = [
  { id: 'queued', label: 'QUEUED' },
  { id: 'matched', label: 'MATCHED' },
  { id: 'dismissed', label: 'DISMISSED' },
  { id: 'all', label: 'ALL' },
];

const CATEGORIES: readonly { value: BankTxCategory; label: string }[] = [
  { value: 'fund', label: 'FUND' },
  { value: 'ticket', label: 'TICKET' },
  { value: 'expense', label: 'EXPENSE' },
  { value: 'other', label: 'OTHER' },
  { value: 'personal_ignored', label: 'PERSONAL_IGNORED' },
];

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')}đ`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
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

function reasonLabel(reason: string | null): string {
  switch (reason) {
    case 'wrong_amount':
      return 'WRONG AMOUNT';
    case 'unknown_code':
      return 'UNKNOWN CODE';
    case 'no_code':
      return 'NO CODE';
    case 'already_paid':
      return 'ALREADY PAID';
    case 'seats_taken':
      return 'SEATS TAKEN';
    default:
      return reason ? reason.toUpperCase() : 'UNSPECIFIED';
  }
}

type PaymentQueueCardProps = {
  payment: StaffPayment;
  onResolved: (msg: string) => void;
};

function PaymentQueueCard({ payment, onResolved }: PaymentQueueCardProps) {
  const [orderCode, setOrderCode] = useState(payment.orderCode ?? payment.code ?? '');
  const [attachNote, setAttachNote] = useState('');
  const [dismissNote, setDismissNote] = useState('');
  const [busy, setBusy] = useState<'attach' | 'dismiss' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleAttach = async () => {
    const cleanCode = orderCode.trim().toUpperCase();
    if (!cleanCode) {
      setLocalError('Enter an order code (e.g. YT104202) to attach this transfer.');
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
      onResolved(
        `Attached SePay #${payment.sepayId} (${formatVnd(payment.amountVnd)}) to order ${res.payment.orderCode ?? cleanCode}.`,
      );
    } catch (err) {
      setLocalError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to attach payment');
    } finally {
      setBusy(null);
    }
  };

  const handleDismiss = async () => {
    const cleanNote = dismissNote.trim();
    if (!cleanNote) {
      setLocalError('A resolution note is required before dismissing a payment.');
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
      onResolved(`Dismissed SePay #${payment.sepayId} (${formatVnd(payment.amountVnd)}).`);
    } catch (err) {
      setLocalError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to dismiss payment');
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
          <span className="px-badge px-badge--sky">{payment.source}</span>
          <span
            className={`px-badge ${
              payment.status === 'matched'
                ? 'px-badge--emerald'
                : payment.status === 'dismissed'
                  ? 'px-badge--crimson'
                  : 'px-badge--amber'
            }`}
          >
            {payment.status}
          </span>
          {payment.reason && (
            <span className={`px-badge ${reasonBadgeClass(payment.reason)}`}>{reasonLabel(payment.reason)}</span>
          )}
          <span className="px-muted" style={{ fontSize: '11px' }}>
            Bank time: {formatDateTime(payment.bankTime)}
          </span>
        </div>

        <div className="px-pay-card__amount">{formatVnd(payment.amountVnd)}</div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div className="px-pay-card__note" style={{ flex: '1 1 280px' }}>
          {payment.note || <span className="px-muted">(empty transfer note)</span>}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="px-muted" style={{ fontSize: '11px' }}>
            EXTRACTED CODE:
          </span>
          {payment.code ? (
            <span className="px-badge px-badge--sky px-badge--code">{payment.code}</span>
          ) : (
            <span className="px-badge px-badge--muted">NONE</span>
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
            <div className="px-field__label px-emerald">ATTACH TO ORDER</div>
            <div className="px-pay-action-box__row">
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder="Order code (YT…)"
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                aria-label={`Order code for payment ${payment.sepayId}`}
              />
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder="Optional note…"
                value={attachNote}
                onChange={(e) => setAttachNote(e.target.value)}
                aria-label={`Attach note for payment ${payment.sepayId}`}
              />
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--emerald"
                disabled={busy !== null}
                onClick={() => void handleAttach()}
              >
                {busy === 'attach' ? 'ATTACHING…' : 'ATTACH'}
              </button>
            </div>
          </div>

          <div className="px-pay-action-box">
            <div className="px-field__label px-crimson">DISMISS TRANSFER</div>
            <div className="px-pay-action-box__row">
              <input
                type="text"
                className="px-input px-input--sm"
                placeholder="Required reason (e.g. personal transfer)…"
                value={dismissNote}
                onChange={(e) => setDismissNote(e.target.value)}
                aria-label={`Dismiss reason for payment ${payment.sepayId}`}
              />
              <button
                type="button"
                className="px-btn px-btn--sm px-btn--crimson"
                disabled={busy !== null}
                onClick={() => void handleDismiss()}
              >
                {busy === 'dismiss' ? 'DISMISSING…' : 'DISMISS'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="px-dim" style={{ fontSize: '12px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <span>
            Resolved by: <strong style={{ color: 'var(--px-text)' }}>{payment.resolvedBy ?? '—'}</strong>
          </span>
          <span>At: {formatDateTime(payment.resolvedAt)}</span>
          {payment.orderCode && (
            <span>
              Order: <strong className="px-emerald px-code">{payment.orderCode}</strong>
            </span>
          )}
          {payment.resolutionNote && <span>Note: “{payment.resolutionNote}”</span>}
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
  const [displayNote, setDisplayNote] = useState(tx.displayNote ?? '');
  const [category, setCategory] = useState<BankTxCategory>(tx.category);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const flashRef = useRef<number | null>(null);

  useEffect(() => {
    setDisplayNote(tx.displayNote ?? '');
  }, [tx.displayNote]);

  useEffect(() => {
    setCategory(tx.category);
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
      onError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to classify transaction');
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className={category === 'personal_ignored' ? 'px-row--dim' : undefined}>
      <td style={{ whiteSpace: 'nowrap' }}>
        <div className="px-code" style={{ fontWeight: 700 }}>#{tx.sepayId}</div>
        <div className="px-muted" style={{ fontSize: '11px' }}>
          {formatDateTime(tx.bankTime)}
        </div>
      </td>

      <td>
        <span className={`px-badge ${tx.direction === 'in' ? 'px-badge--emerald' : 'px-badge--crimson'}`}>
          {tx.direction === 'in' ? '+IN' : '-OUT'}
        </span>
      </td>

      <td
        className={`px-num ${tx.direction === 'in' ? 'px-emerald' : 'px-crimson'}`}
        style={{ fontWeight: 700 }}
      >
        {tx.direction === 'in' ? '+' : '-'}
        {formatVnd(tx.amountVnd)}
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
          placeholder="Public Sao Ke display note…"
          value={displayNote}
          aria-label={`Display note for SePay ${tx.sepayId}`}
          onChange={(e) => setDisplayNote(e.target.value)}
        />
      </td>

      <td>
        <select
          className="px-select px-select--sm"
          value={category}
          aria-label={`Category for SePay ${tx.sepayId}`}
          onChange={(e) => setCategory(e.target.value as BankTxCategory)}
        >
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </td>

      <td style={{ whiteSpace: 'nowrap' }}>
        {isUnreviewed ? (
          <span className="px-badge px-badge--amber">
            <span className="px-led px-led--amber" />
            UNREVIEWED
          </span>
        ) : (
          <div>
            <span className="px-badge px-badge--emerald">REVIEWED</span>
            {tx.reviewedBy && (
              <div className="px-muted" style={{ fontSize: '10px', marginTop: '2px' }}>
                by {tx.reviewedBy}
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
            {saving ? 'SAVING…' : 'SAVE'}
          </button>
          {savedFlash && <span className="px-saved-flash">SAVED</span>}
        </div>
      </td>
    </tr>
  );
}

export function PaymentsTab() {
  // Section 1: Unmatched Payments
  const [payFilter, setPayFilter] = useState<PaymentFilter>('queued');
  const [payments, setPayments] = useState<StaffPayment[]>([]);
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

  const loadPayments = useCallback(async () => {
    setPayLoading(true);
    setPayError(null);
    try {
      const list = await api.staffPayments(payFilter);
      setPayments(list);
    } catch (err) {
      setPayError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to load payment queue');
    } finally {
      setPayLoading(false);
    }
  }, [payFilter]);

  const loadFund = useCallback(async () => {
    try {
      const status = await api.fundStatus(15);
      setFund(status);
    } catch (err) {
      setBankError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to load fund balance');
    }
  }, []);

  const loadBankTxs = useCallback(async () => {
    setBankLoading(true);
    setBankError(null);
    try {
      const list = await api.staffBankTransactions(catFilter === 'all' ? null : catFilter, onlyUnreviewed);
      setBankTxs(list);
    } catch (err) {
      setBankError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to load bank transactions');
    } finally {
      setBankLoading(false);
    }
  }, [catFilter, onlyUnreviewed]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  useEffect(() => {
    void loadFund();
  }, [loadFund]);

  useEffect(() => {
    void loadBankTxs();
  }, [loadBankTxs]);

  const handlePaymentResolved = (msg: string) => {
    setPayToast(msg);
    void loadPayments();
    void loadFund();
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
    void loadFund();
  };

  const fundPct =
    fund && fund.targetVnd > 0 ? Math.max(0, Math.min(100, (fund.balanceVnd / fund.targetVnd) * 100)) : 0;

  return (
    <>
      {/* SECTION 1: SEPAY UNMATCHED PAYMENT QUEUE */}
      <div className="px-panel px-panel--accent-amber">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span className={`px-led ${payments.length > 0 && payFilter === 'queued' ? 'px-led--amber' : 'px-led--emerald'}`} />
              <span>PAYMENT QUEUE // UNMATCHED</span>
              <span className="px-count">({payments.length})</span>
            </div>
            <div className="px-section-sub">
              Matched <span className="px-code">YTxxxxxx</span> ticket payments confirm automatically — this queue only holds transfers with no matching ticket code (BTC fund inflows, buyer typos, or wrong amount) to attach or dismiss.
            </div>
          </div>

          <div className="px-toolbar">
            <div className="px-pills" role="tablist" aria-label="Payment queue status filter">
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
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="px-btn px-btn--sm px-btn--ghost"
              disabled={payLoading}
              onClick={() => void loadPayments()}
            >
              {payLoading ? '…' : 'REFRESH'}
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
          <div className="px-empty">Loading SePay queue…</div>
        ) : payments.length === 0 ? (
          <div className="px-empty">
            No {payFilter === 'all' ? '' : `${payFilter} `}payments in queue. All clear!
          </div>
        ) : (
          <div className="px-pay-list">
            {payments.map((p) => (
              <PaymentQueueCard key={p.id} payment={p} onResolved={handlePaymentResolved} />
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2: BTC FUND ("SAO KÊ") LEDGER */}
      <div className="px-panel px-panel--accent-emerald">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span className="px-led px-led--emerald" />
              BTC FUND ("SAO KE") LEDGER
            </div>
            <div className="px-section-sub">
              {fund
                ? `${fund.accountLabel} · Last synced ${formatDateTime(fund.lastSyncedAt)}`
                : 'Classify bank movements and set public display notes'}
            </div>
          </div>

          <button
            type="button"
            className="px-btn px-btn--sm px-btn--ghost"
            disabled={bankLoading}
            onClick={() => {
              void loadFund();
              void loadBankTxs();
            }}
          >
            {bankLoading ? 'SYNCING…' : 'REFRESH LEDGER'}
          </button>
        </div>

        {/* Fund Summary Strip */}
        {fund && (
          <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="px-kpi-grid">
              <div className="px-kpi px-kpi--emerald">
                <div className="px-kpi__label">PROJECT FUND BALANCE</div>
                <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                  {formatVnd(fund.balanceVnd)}
                </div>
                <div className="px-kpi__sub">
                  <span>{fundPct.toFixed(1)}% of target</span>
                  <span>{fund.txCount} included tx</span>
                </div>
              </div>

              <div className="px-kpi px-kpi--sky">
                <div className="px-kpi__label">TOTAL INFLOWS</div>
                <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                  +{formatVnd(fund.totalInVnd)}
                </div>
                <div className="px-kpi__sub">
                  <span>Excludes personal_ignored</span>
                </div>
              </div>

              <div className="px-kpi px-kpi--crimson">
                <div className="px-kpi__label">TOTAL OUTFLOWS</div>
                <div className="px-kpi__val px-kpi__val--vnd px-crimson">
                  -{formatVnd(fund.totalOutVnd)}
                </div>
                <div className="px-kpi__sub">
                  <span>Recorded expenses</span>
                </div>
              </div>

              <div className="px-kpi px-kpi--amber">
                <div className="px-kpi__label">TARGET BUDGET</div>
                <div className="px-kpi__val px-kpi__val--vnd px-amber">
                  {formatVnd(fund.targetVnd)}
                </div>
                <div className="px-kpi__sub">
                  <span>Synced {formatDateTime(fund.lastSyncedAt)}</span>
                </div>
              </div>
            </div>

            <div className="px-meter px-meter--lg" aria-label="BTC Fund progress toward target">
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
          <div className="px-pills" role="tablist" aria-label="Bank transaction category filter">
            <button
              type="button"
              role="tab"
              aria-selected={catFilter === 'all'}
              className={`px-pill ${catFilter === 'all' ? 'px-pill--active' : ''}`}
              onClick={() => setCatFilter('all')}
            >
              ALL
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
                {c.label}
              </button>
            ))}
          </div>

          <label className="px-check">
            <input
              type="checkbox"
              checked={onlyUnreviewed}
              onChange={(e) => setOnlyUnreviewed(e.target.checked)}
            />
            UNREVIEWED ONLY
          </label>
        </div>

        {bankError && (
          <div className="px-alert px-alert--crimson" role="alert" style={{ marginBottom: '12px' }}>
            <span>{bankError}</span>
          </div>
        )}

        {bankLoading && bankTxs.length === 0 ? (
          <div className="px-empty">Loading bank transactions…</div>
        ) : bankTxs.length === 0 ? (
          <div className="px-empty">No bank transactions match the current filters.</div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th>SePay ID</th>
                  <th>Dir</th>
                  <th className="px-num">Amount</th>
                  <th>Raw Bank Note</th>
                  <th>Display Note (Inline)</th>
                  <th>Category</th>
                  <th>Review</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {bankTxs.map((tx) => (
                  <BankTxRow key={tx.id} tx={tx} onSaved={handleBankTxSaved} onError={setBankError} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
