import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  isApiError,
  isStandIn,
  type CheckInResult,
  type Order,
  type OrderStatus,
  type Role,
  type SearchTicketResult,
} from '../api';

export type OrdersDoorTabProps = {
  mode: 'orders' | 'door';
  role: Role;
  onNavigate: (path: string) => void;
};

type OrderFilter = 'all' | OrderStatus;

const ORDER_FILTERS: readonly { id: OrderFilter; label: string }[] = [
  { id: 'all', label: 'ALL' },
  { id: 'paid', label: 'PAID' },
  { id: 'held', label: 'HELD' },
  { id: 'expired', label: 'EXPIRED' },
  { id: 'cancelled', label: 'CANCELLED' },
];

const STANDIN_SAMPLE_CODES = [
  { code: 'YRSK2027VIP00001', tag: 'VIP PASS' },
  { code: 'YRSK2027STD00002', tag: 'STD PASS' },
  { code: 'YRSK2027VIP00003', tag: 'USED' },
] as const;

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
    second: '2-digit',
    hour12: false,
  });
}

function orderStatusBadge(status: OrderStatus): string {
  switch (status) {
    case 'paid':
      return 'px-badge--emerald';
    case 'held':
      return 'px-badge--amber';
    case 'cancelled':
      return 'px-badge--crimson';
    case 'expired':
    default:
      return 'px-badge--muted';
  }
}

// ---------------------------------------------------------------------------
// Orders Sub-View (admin only)
// ---------------------------------------------------------------------------

function OrdersView() {
  const [status, setStatus] = useState<OrderFilter>('all');
  const [query, setQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(query.trim()), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.staffOrders(status === 'all' ? null : status, debouncedQ || null);
      setOrders(data);
    } catch (err) {
      setError(isApiError(err) ? `${err.code}: ${err.message}` : 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [status, debouncedQ]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const totalSeats = orders.reduce((s, o) => s + o.tickets.length, 0);
  const paidVnd = orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.totalVnd, 0);

  return (
    <div className="px-panel px-panel--accent-sky">
      <div className="px-section-head">
        <div>
          <div className="px-section-title">
            <span className="px-led px-led--sky" />
            <span>ORDERS LEDGER</span>
            <span className="px-count">({orders.length})</span>
          </div>
          <div className="px-section-sub">
            {totalSeats} seats in view · Paid sum: <strong className="px-emerald">{formatVnd(paidVnd)}</strong>
          </div>
        </div>

        <button
          type="button"
          className="px-btn px-btn--sm px-btn--ghost"
          disabled={loading}
          onClick={() => void loadOrders()}
        >
          {loading ? 'LOADING…' : 'REFRESH'}
        </button>
      </div>

      {/* Filters & Search */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
          marginBottom: '14px',
        }}
      >
        <div className="px-pills" role="tablist" aria-label="Order status filter">
          {ORDER_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={status === f.id}
              className={`px-pill ${
                f.id === 'paid'
                  ? 'px-pill--emerald'
                  : f.id === 'held'
                    ? 'px-pill--amber'
                    : f.id === 'cancelled'
                      ? 'px-pill--crimson'
                      : ''
              } ${status === f.id ? 'px-pill--active' : ''}`}
              onClick={() => setStatus(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', maxWidth: '420px' }}>
          <input
            type="search"
            className="px-input px-input--sm"
            style={{ width: '100%' }}
            placeholder="Search order code, buyer name, phone, email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search orders"
          />
          {query && (
            <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => setQuery('')}>
              CLEAR
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-alert px-alert--crimson" role="alert" style={{ marginBottom: '12px' }}>
          <span>{error}</span>
        </div>
      )}

      {loading && orders.length === 0 ? (
        <div className="px-empty">Loading orders…</div>
      ) : orders.length === 0 ? (
        <div className="px-empty">No orders match the current filter.</div>
      ) : (
        <div className="px-table-wrap">
          <table className="px-table">
            <thead>
              <tr>
                <th>Order Code</th>
                <th>Status</th>
                <th>Buyer</th>
                <th>Seats & Tiers</th>
                <th className="px-num">Total VND</th>
                <th>Created / Paid</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.code}>
                  <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                    <span className="px-sky px-code">{order.code}</span>
                  </td>

                  <td>
                    <span className={`px-badge ${orderStatusBadge(order.status)}`}>{order.status}</span>
                  </td>

                  <td>
                    <div style={{ fontWeight: 700 }}>{order.buyer.name}</div>
                    <div className="px-dim" style={{ fontSize: '11px' }}>
                      {order.buyer.phone} · {order.buyer.email}
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {order.tickets.map((t) => (
                        <span
                          key={t.id}
                          className={`px-badge ${t.tier.vip ? 'px-badge--amber' : 'px-badge--muted'}`}
                          title={`${t.holderName} · ${t.tier.name.en}${t.checkedInAt ? ' · Checked in' : ''}`}
                        >
                          {t.seat.id}
                          {t.tier.vip ? ' ★VIP' : ` · ${t.tier.name.en}`}
                          {t.checkedInAt ? ' ✓' : ''}
                        </span>
                      ))}
                    </div>
                  </td>

                  <td className="px-num px-emerald" style={{ fontWeight: 700 }}>
                    {formatVnd(order.totalVnd)}
                  </td>

                  <td style={{ whiteSpace: 'nowrap', fontSize: '11px' }}>
                    <div>Created: {formatDateTime(order.createdAt)}</div>
                    {order.paidAt ? (
                      <div className="px-emerald">Paid: {formatDateTime(order.paidAt)}</div>
                    ) : order.status === 'held' ? (
                      <div className="px-amber">Hold ends: {formatDateTime(order.holdExpiresAt)}</div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Door Check-In Sub-View (door & admin, mobile-first!)
// ---------------------------------------------------------------------------

function DoorView() {
  const [scanCode, setScanCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [sessionCount, setSessionCount] = useState(0);

  // Dead-phone lookup state
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState<SearchTicketResult[]>([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupDone, setLookupDone] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [checkingTicketId, setCheckingTicketId] = useState<number | null>(null);

  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scanInputRef.current?.focus();
  }, []);

  const runCodeCheckIn = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean || checking) return;
    setChecking(true);
    setScanError(null);
    setLastAttempt(clean);
    try {
      const res = await api.checkIn({ code: clean });
      setResult(res);
      if (res.result === 'ok') {
        setSessionCount((n) => n + 1);
      }
      setScanCode('');
      window.setTimeout(() => scanInputRef.current?.focus(), 40);
    } catch (err) {
      setScanError(isApiError(err) ? `${err.code}: ${err.message}` : 'Check-in request failed');
    } finally {
      setChecking(false);
    }
  };

  const handleScanSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runCodeCheckIn(scanCode);
  };

  const runLookup = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setLookupResults([]);
      setLookupDone(false);
      setLookupError(null);
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    try {
      const list = await api.searchTickets(trimmed);
      setLookupResults(list);
      setLookupDone(true);
    } catch (err) {
      setLookupError(isApiError(err) ? `${err.code}: ${err.message}` : 'Ticket lookup failed');
    } finally {
      setLookupBusy(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void runLookup(lookupQuery);
    }, 240);
    return () => window.clearTimeout(t);
  }, [lookupQuery, runLookup]);

  const handleLookupCheckIn = async (ticket: SearchTicketResult) => {
    if (checkingTicketId !== null) return;
    setCheckingTicketId(ticket.id);
    setScanError(null);
    setLastAttempt(`${ticket.orderCode} / ${ticket.seat.id}`);
    try {
      const res = await api.checkIn({ ticketId: ticket.id });
      setResult(res);
      if (res.result === 'ok') {
        setSessionCount((n) => n + 1);
        setLookupResults((prev) =>
          prev.map((row) => (row.id === ticket.id ? { ...row, checkedInAt: res.checkedInAt } : row)),
        );
      } else if (res.result === 'already_used') {
        setLookupResults((prev) =>
          prev.map((row) => (row.id === ticket.id ? { ...row, checkedInAt: res.checkedInAt } : row)),
        );
      }
      bannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      setScanError(isApiError(err) ? `${err.code}: ${err.message}` : 'Check-in failed');
    } finally {
      setCheckingTicketId(null);
    }
  };

  return (
    <>
      {/* Scanner Card */}
      <div className="px-panel px-panel--accent-emerald">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span className="px-led px-led--emerald" />
              DOOR GATE SCANNER
            </div>
            <div className="px-section-sub">
              Focus stays armed for USB/Bluetooth scanners, or type/paste a 16-char ticket code
            </div>
          </div>

          <span className="px-badge px-badge--emerald px-badge--num">SESSION PASSES: {sessionCount}</span>
        </div>

        <form className="px-door-scan-form" onSubmit={handleScanSubmit}>
          <input
            ref={scanInputRef}
            type="text"
            className="px-door-input"
            placeholder="SCAN OR TYPE 16-CHAR TICKET CODE…"
            value={scanCode}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Ticket code"
            onChange={(e) => setScanCode(e.target.value.toUpperCase())}
          />
          <button
            type="submit"
            className="px-btn px-btn--emerald px-btn--lg"
            disabled={checking || scanCode.trim() === ''}
          >
            {checking ? 'CHECKING…' : 'SCAN / CHECK IN'}
          </button>
          {(scanCode || result) && (
            <button
              type="button"
              className="px-btn px-btn--ghost px-btn--lg"
              onClick={() => {
                setScanCode('');
                setResult(null);
                setScanError(null);
                scanInputRef.current?.focus();
              }}
            >
              RESET
            </button>
          )}
        </form>

        {/* Dev Stand-In Quick-Test Chips */}
        {isStandIn && (
          <div className="px-sample-chips">
            <span className="px-pixel px-amber" style={{ fontSize: '10px' }}>
              DEV QUICK TEST:
            </span>
            {STANDIN_SAMPLE_CODES.map((sample) => (
              <button
                key={sample.code}
                type="button"
                className="px-btn px-btn--sm px-btn--ghost"
                disabled={checking}
                onClick={() => {
                  setScanCode(sample.code);
                  void runCodeCheckIn(sample.code);
                }}
              >
                <span className="px-sky">{sample.code}</span>
                <span className="px-amber">[{sample.tag}]</span>
              </button>
            ))}
          </div>
        )}

        {scanError && (
          <div className="px-alert px-alert--crimson" role="alert" style={{ marginTop: '12px' }}>
            <span>{scanError}</span>
          </div>
        )}
      </div>

      {/* Full-Width High-Impact Result Banner */}
      <div ref={bannerRef} aria-live="polite" role="status">
        {result && result.result === 'ok' && (
          <div className="px-door-result px-door-result--ok">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div className="px-door-result__status">ACCESS GRANTED // OK</div>
              <span className="px-badge px-badge--emerald">VERIFIED</span>
            </div>

            {result.ticket.tier.vip && (
              <div className="px-vip-callout">★ VIP — HAND OVER VIP PACK ★</div>
            )}

            <div className="px-door-result__body">
              <div>
                <div className="px-door-holder">{result.ticket.holderName}</div>
                <div className="px-door-meta">
                  <span>
                    TIER: <strong className={result.ticket.tier.vip ? 'px-amber' : 'px-emerald'}>{result.ticket.tier.name.en}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    ORDER: <strong className="px-code">{result.ticket.orderCode}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    CHECKED IN: <strong>{formatDateTime(result.checkedInAt)}</strong> by {result.checkedInBy.name}
                  </span>
                </div>
              </div>

              <div className="px-door-seat px-emerald">
                <div className="px-door-seat__code">{result.ticket.seat.id}</div>
                <div className="px-door-seat__label">{result.ticket.seat.level || 'SEAT'}</div>
              </div>
            </div>
          </div>
        )}

        {result && result.result === 'already_used' && (
          <div className="px-door-result px-door-result--already_used">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div className="px-door-result__status">ALREADY SCANNED</div>
              <span className="px-badge px-badge--crimson">DUPLICATE ENTRY</span>
            </div>

            <div className="px-alert px-alert--crimson" style={{ fontSize: '14px', fontWeight: 700 }}>
              <span>
                Checked in at {formatDateTime(result.checkedInAt)} by {result.checkedInBy.name}
              </span>
            </div>

            <div className="px-door-result__body">
              <div>
                <div className="px-door-holder">{result.ticket.holderName}</div>
                <div className="px-door-meta">
                  <span>
                    TIER: <strong>{result.ticket.tier.name.en}</strong>
                    {result.ticket.tier.vip ? ' (VIP)' : ''}
                  </span>
                  <span>·</span>
                  <span>
                    ORDER: <strong className="px-code">{result.ticket.orderCode}</strong>
                  </span>
                </div>
              </div>

              <div className="px-door-seat px-crimson">
                <div className="px-door-seat__code">{result.ticket.seat.id}</div>
                <div className="px-door-seat__label">{result.ticket.seat.level || 'SEAT'}</div>
              </div>
            </div>
          </div>
        )}

        {result && result.result === 'invalid' && (
          <div className="px-door-result px-door-result--invalid">
            <div className="px-door-result__status">INVALID TICKET CODE</div>
            <div style={{ fontSize: '14px', color: '#ffd0d9' }}>
              Code <strong>{lastAttempt ?? '—'}</strong> does not match any valid ticket. Verify using Dead-Phone Lookup below.
            </div>
          </div>
        )}
      </div>

      {/* Dead-Phone Lookup Panel */}
      <div className="px-panel px-panel--accent-sky">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">DEAD-PHONE LOOKUP</div>
            <div className="px-section-sub">
              Search valid tickets by attendee name, order code, or phone digits (min 2 chars)
            </div>
          </div>
        </div>

        <form
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            void runLookup(lookupQuery);
          }}
        >
          <input
            type="search"
            className="px-input"
            style={{ flex: '1 1 240px' }}
            placeholder="e.g. Minh Anh, 0912, YT104201…"
            value={lookupQuery}
            onChange={(e) => setLookupQuery(e.target.value)}
            aria-label="Search attendee tickets"
          />
          <button
            type="submit"
            className="px-btn px-btn--sky"
            disabled={lookupBusy || lookupQuery.trim().length < 2}
          >
            {lookupBusy ? 'SEARCHING…' : 'SEARCH'}
          </button>
          {lookupQuery && (
            <button
              type="button"
              className="px-btn px-btn--ghost"
              onClick={() => {
                setLookupQuery('');
                setLookupResults([]);
                setLookupDone(false);
              }}
            >
              CLEAR
            </button>
          )}
        </form>

        {lookupError && (
          <div className="px-alert px-alert--crimson" role="alert" style={{ marginTop: '10px' }}>
            <span>{lookupError}</span>
          </div>
        )}

        {lookupResults.length > 0 ? (
          <div className="px-lookup-list">
            {lookupResults.map((item) => {
              const checked = item.checkedInAt !== null;
              return (
                <div
                  key={item.id}
                  className={`px-lookup-item ${checked ? 'px-lookup-item--checked' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <span
                      className={`px-badge px-badge--num ${item.tier.vip ? 'px-badge--amber' : 'px-badge--sky'}`}
                      style={{ fontSize: '13px', padding: '5px 10px' }}
                    >
                      {item.seat.id}
                    </span>

                    <div>
                      <div style={{ fontWeight: 700, fontSize: '14px' }}>
                        {item.holderName}{' '}
                        {item.tier.vip && <span className="px-badge px-badge--amber">★ VIP</span>}
                      </div>
                      <div className="px-dim" style={{ fontSize: '12px' }}>
                        <span className="px-code">{item.orderCode}</span> · {item.buyerPhone} · {item.tier.name.en}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {checked ? (
                      <span className="px-badge px-badge--crimson px-badge--num">
                        USED {formatDateTime(item.checkedInAt)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="px-btn px-btn--emerald"
                        disabled={checkingTicketId !== null}
                        onClick={() => void handleLookupCheckIn(item)}
                      >
                        {checkingTicketId === item.id ? 'CHECKING…' : 'CHECK IN'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : lookupDone ? (
          <div className="px-empty" style={{ marginTop: '12px' }}>
            No valid tickets matched “{lookupQuery.trim()}”.
          </div>
        ) : null}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Combined Tab Shell
// ---------------------------------------------------------------------------

export function OrdersDoorTab({ mode, role, onNavigate }: OrdersDoorTabProps) {
  const isAdmin = role === 'admin';
  const effectiveMode: 'orders' | 'door' = isAdmin ? mode : 'door';

  return (
    <>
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
          <div className="px-subnav" role="tablist" aria-label="Orders and door switcher">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveMode === 'orders'}
                  className={`px-btn ${effectiveMode === 'orders' ? 'px-btn--sky' : 'px-btn--ghost'}`}
                  onClick={() => onNavigate('/staff/orders')}
                >
                  ORDERS LEDGER
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveMode === 'door'}
                  className={`px-btn ${effectiveMode === 'door' ? 'px-btn--emerald' : 'px-btn--ghost'}`}
                  onClick={() => onNavigate('/staff/door')}
                >
                  DOOR SCAN
                </button>
              </>
            ) : (
              <>
                <span className="px-badge px-badge--emerald" style={{ padding: '6px 10px' }}>
                  DOOR CHECK-IN ACTIVE
                </span>
                <span className="px-badge px-badge--muted">ORDERS LOCKED (ADMIN ONLY)</span>
              </>
            )}
          </div>

          <span className="px-muted px-pixel" style={{ fontSize: '10px' }}>
            ROUTE: {effectiveMode === 'orders' ? '/staff/orders' : '/staff/door'}
          </span>
        </div>
      </div>

      {effectiveMode === 'orders' ? <OrdersView /> : <DoorView />}
    </>
  );
}
