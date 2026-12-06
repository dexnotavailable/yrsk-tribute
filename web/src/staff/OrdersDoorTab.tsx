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
import { HelpTip } from './HelpTip';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

export type OrdersDoorTabProps = {
  mode: 'orders' | 'door';
  role: Role;
  onNavigate: (path: string) => void;
};

type OrderFilter = 'all' | OrderStatus;

const ORDER_FILTERS: readonly {
  id: OrderFilter;
  label: { en: string; vi: string };
  help: { en: string; vi: string };
}[] = [
  {
    id: 'all',
    label: { en: 'ALL', vi: 'TẤT CẢ' },
    help: {
      en: 'Shows every ticket order regardless of payment status.',
      vi: 'Hiển thị toàn bộ đơn đặt vé ở mọi trạng thái thanh toán.',
    },
  },
  {
    id: 'paid',
    label: { en: 'PAID', vi: 'ĐÃ THANH TOÁN' },
    help: {
      en: 'PAID: transfer confirmed, seats permanently assigned, and QR tickets are valid for gate check-in.',
      vi: 'ĐÃ THANH TOÁN: đã nhận tiền, ghế được giữ cố định và mã QR vé đã hợp lệ để soát cổng.',
    },
  },
  {
    id: 'held',
    label: { en: 'HELD', vi: 'GIỮ CHỖ' },
    help: {
      en: 'HELD: buyer selected seats and has a 15-minute temporary hold to complete bank transfer before seats release automatically.',
      vi: 'GIỮ CHỖ (HELD): khách đã chọn ghế và có 15 phút giữ chỗ tạm để chuyển khoản trước khi hệ thống tự nhả ghế.',
    },
  },
  {
    id: 'expired',
    label: { en: 'EXPIRED', vi: 'HẾT HẠN' },
    help: {
      en: 'EXPIRED: the 15-minute payment hold ran out without a confirmed transfer, so seats were automatically released back to the hall.',
      vi: 'HẾT HẠN: hết thời gian giữ chỗ 15 phút mà chưa nhận được tiền, ghế đã tự động trả về sơ đồ khán phòng.',
    },
  },
  {
    id: 'cancelled',
    label: { en: 'CANCELLED', vi: 'ĐÃ HỦY' },
    help: {
      en: 'CANCELLED: order was manually cancelled or revoked by an admin and its seats were freed.',
      vi: 'ĐÃ HỦY: đơn bị Admin hủy hoặc thu hồi thủ công và ghế đã được giải phóng.',
    },
  },
];

const STANDIN_SAMPLE_CODES = [
  { code: 'YRSK2027VIP00001', tag: { en: 'VIP PASS', vi: 'VÉ VIP' } },
  { code: 'YRSK2027STD00002', tag: { en: 'STD PASS', vi: 'VÉ STANDARD' } },
  { code: 'YRSK2027VIP00003', tag: { en: 'USED', vi: 'ĐÃ DÙNG' } },
] as const;

const ERR_ORDERS_LOAD = '__ORDERS_LOAD_FAILED__';
const ERR_CHECKIN_REQ = '__CHECKIN_REQ_FAILED__';
const ERR_CHECKIN_FAILED = '__CHECKIN_FAILED__';
const ERR_LOOKUP_FAILED = '__LOOKUP_FAILED__';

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

function orderStatusLabel(status: OrderStatus, lang: StaffLang): string {
  if (lang === 'en') return status;
  switch (status) {
    case 'paid':
      return 'ĐÃ THANH TOÁN';
    case 'held':
      return 'GIỮ CHỖ';
    case 'expired':
      return 'HẾT HẠN';
    case 'cancelled':
      return 'ĐÃ HỦY';
    default:
      return status;
  }
}

// ---------------------------------------------------------------------------
// Orders Sub-View (admin only)
// ---------------------------------------------------------------------------

function OrdersView() {
  const lang = useStaffLang();
  const tx = useStaffCopy();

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
      setError(isApiError(err) ? `${err.code}: ${err.message}` : ERR_ORDERS_LOAD);
    } finally {
      setLoading(false);
    }
  }, [status, debouncedQ]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const totalSeats = orders.reduce((s, o) => s + o.tickets.length, 0);
  const paidVnd = orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.totalVnd, 0);
  const errorMessage =
    error === ERR_ORDERS_LOAD ? tx('Failed to load orders', 'Không tải được danh sách đơn hàng') : error;

  return (
    <div className="px-panel px-panel--accent-sky">
      <div className="px-section-head">
        <div>
          <div className="px-section-title">
            <span className="px-led px-led--sky" />
            <span>{tx('ORDERS LEDGER', 'SỔ ĐƠN HÀNG')}</span>
            <span className="px-count">({orders.length})</span>
          </div>
          <div className="px-section-sub">
            {lang === 'vi' ? `${totalSeats} ghế đang hiển thị · Đã thu: ` : `${totalSeats} seats in view · Paid sum: `}
            <strong className="px-emerald">{formatVnd(paidVnd, lang)}</strong>
          </div>
        </div>

        <button
          type="button"
          className="px-btn px-btn--sm px-btn--ghost"
          disabled={loading}
          onClick={() => void loadOrders()}
        >
          {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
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
        <div className="px-pills" role="tablist" aria-label={tx('Order status filter', 'Lọc trạng thái đơn hàng')}>
          {ORDER_FILTERS.map((f) => (
            <HelpTip key={f.id} mode="wrap" en={f.help.en} vi={f.help.vi}>
              <button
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
                {f.label[lang]}
              </button>
            </HelpTip>
          ))}
          <HelpTip
            mode="cue"
            ariaLabel={tx('Order status meanings', 'Giải thích trạng thái đơn hàng')}
            en="HELD = 15-min temporary seat lock waiting for bank transfer; PAID = confirmed with live QR tickets; EXPIRED = hold timed out & seats freed; CANCELLED = manually cancelled."
            vi="GIỮ CHỖ = khóa tạm ghế 15 phút chờ chuyển khoản; ĐÃ THANH TOÁN = đã xác nhận kèm QR; HẾT HẠN = quá 15 phút & tự nhả ghế; ĐÃ HỦY = Admin hủy thủ công."
          />
        </div>

        <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', maxWidth: '420px' }}>
          <input
            type="search"
            className="px-input px-input--sm"
            style={{ width: '100%' }}
            placeholder={tx(
              'Search order code, buyer name, phone, email…',
              'Tìm mã đơn, tên khách, SĐT, email…',
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={tx('Search orders', 'Tìm đơn hàng')}
          />
          {query && (
            <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => setQuery('')}>
              {tx('CLEAR', 'XÓA')}
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="px-alert px-alert--crimson" role="alert" style={{ marginBottom: '12px' }}>
          <span>{errorMessage}</span>
        </div>
      )}

      {loading && orders.length === 0 ? (
        <div className="px-empty">{tx('Loading orders…', 'Đang tải danh sách đơn…')}</div>
      ) : orders.length === 0 ? (
        <div className="px-empty">
          {tx('No orders match the current filter.', 'Không có đơn hàng nào khớp bộ lọc.')}
        </div>
      ) : (
        <div className="px-table-wrap">
          <table className="px-table">
            <thead>
              <tr>
                <th>
                  <HelpTip
                    en="Unique YTxxxxxx transfer memo code buyers enter when paying by bank transfer so SePay auto-confirms their order."
                    vi="Mã tham chiếu YTxxxxxx duy nhất mà khách ghi vào nội dung chuyển khoản để SePay tự động xác nhận đơn."
                  >
                    {tx('Order Code', 'Mã đơn')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="HELD = 15-min temporary seat hold waiting for transfer; PAID = confirmed; EXPIRED = hold timed out; CANCELLED = revoked."
                    vi="GIỮ CHỖ = giữ tạm ghế 15 phút chờ chuyển khoản; ĐÃ THANH TOÁN = hợp lệ; HẾT HẠN = quá giờ; ĐÃ HỦY = đã thu hồi."
                  >
                    {tx('Status', 'Trạng thái')}
                  </HelpTip>
                </th>
                <th>{tx('Buyer', 'Người mua')}</th>
                <th>
                  <HelpTip
                    en="Assigned hall seats and ticket tiers. ★VIP marks seats with a VIP merch pack; ✓ means the ticket has already checked in at the door."
                    vi="Ghế ngồi và hạng vé tương ứng. ★VIP có kèm bộ quà VIP; dấu ✓ nghĩa là vé đã được quét check-in tại cổng."
                  >
                    {tx('Seats & Tiers', 'Ghế & Hạng vé')}
                  </HelpTip>
                </th>
                <th className="px-num">{tx('Total VND', 'Tổng tiền')}</th>
                <th>
                  <HelpTip
                    en="When the order was started, when payment was confirmed, or when an active 15-minute hold expires."
                    vi="Thời điểm tạo đơn, thời điểm xác nhận thanh toán, hoặc mốc hết hạn giữ chỗ 15 phút."
                  >
                    {tx('Created / Paid', 'Tạo / Thanh toán')}
                  </HelpTip>
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.code}>
                  <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                    <span className="px-sky px-code">{order.code}</span>
                  </td>

                  <td>
                    <span className={`px-badge ${orderStatusBadge(order.status)}`}>
                      {orderStatusLabel(order.status, lang)}
                    </span>
                  </td>

                  <td>
                    <div style={{ fontWeight: 700 }}>{order.buyer.name}</div>
                    <div className="px-dim" style={{ fontSize: '11px' }}>
                      {order.buyer.phone} · {order.buyer.email}
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {order.tickets.map((t) => {
                        const tierName = t.tier.name[lang] || t.tier.name.en;
                        return (
                          <span
                            key={t.id}
                            className={`px-badge ${t.tier.vip ? 'px-badge--amber' : 'px-badge--muted'}`}
                            title={`${t.holderName} · ${tierName}${t.checkedInAt ? (lang === 'vi' ? ' · Đã check-in' : ' · Checked in') : ''}`}
                          >
                            {t.seat.id}
                            {t.tier.vip ? ' ★VIP' : ` · ${tierName}`}
                            {t.checkedInAt ? ' ✓' : ''}
                          </span>
                        );
                      })}
                    </div>
                  </td>

                  <td className="px-num px-emerald" style={{ fontWeight: 700 }}>
                    {formatVnd(order.totalVnd, lang)}
                  </td>

                  <td style={{ whiteSpace: 'nowrap', fontSize: '11px' }}>
                    <div>
                      {tx('Created:', 'Tạo lúc:')} {formatDateTime(order.createdAt, lang)}
                    </div>
                    {order.paidAt ? (
                      <div className="px-emerald">
                        {tx('Paid:', 'Thanh toán:')} {formatDateTime(order.paidAt, lang)}
                      </div>
                    ) : order.status === 'held' ? (
                      <div className="px-amber">
                        {tx('Hold ends:', 'Hết giữ chỗ:')} {formatDateTime(order.holdExpiresAt, lang)}
                      </div>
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
  const lang = useStaffLang();
  const tx = useStaffCopy();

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
      setScanError(isApiError(err) ? `${err.code}: ${err.message}` : ERR_CHECKIN_REQ);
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
      setLookupError(isApiError(err) ? `${err.code}: ${err.message}` : ERR_LOOKUP_FAILED);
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
      setScanError(isApiError(err) ? `${err.code}: ${err.message}` : ERR_CHECKIN_FAILED);
    } finally {
      setCheckingTicketId(null);
    }
  };

  const scanErrorMessage =
    scanError === ERR_CHECKIN_REQ
      ? tx('Check-in request failed', 'Gửi yêu cầu check-in thất bại')
      : scanError === ERR_CHECKIN_FAILED
        ? tx('Check-in failed', 'Check-in thất bại')
        : scanError;

  const lookupErrorMessage =
    lookupError === ERR_LOOKUP_FAILED ? tx('Ticket lookup failed', 'Tra cứu vé thất bại') : lookupError;

  return (
    <>
      {/* Scanner Card */}
      <div className="px-panel px-panel--accent-emerald">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span className="px-led px-led--emerald" />
              <HelpTip
                cue
                en="Scans a fan's 16-character QR ticket code (via USB/Bluetooth scanner or manual typing) to verify validity and record one-time entry at the gate."
                vi="Quét mã vé QR 16 ký tự của khán giả (bằng máy quét USB/Bluetooth hoặc nhập tay) để xác thực và ghi nhận lượt check-in duy nhất tại cổng."
              >
                {tx('DOOR GATE SCANNER', 'QUÉT VÉ TẠI CỔNG')}
              </HelpTip>
            </div>
            <div className="px-section-sub">
              {tx(
                'Focus stays armed for USB/Bluetooth scanners, or type/paste a 16-char ticket code',
                'Ô nhập luôn sẵn sàng cho máy quét QR USB/Bluetooth, hoặc gõ/dán mã vé 16 ký tự',
              )}
            </div>
          </div>

          <HelpTip
            underline={false}
            en="Total valid tickets successfully checked in from this device during your current gate session."
            vi="Số lượng vé hợp lệ bạn đã quét check-in thành công trên thiết bị này trong phiên làm việc hiện tại."
          >
            <span className="px-badge px-badge--emerald px-badge--num">
              {tx('SESSION PASSES', 'ĐÃ SOÁT PHIÊN NÀY')}: {sessionCount}
            </span>
          </HelpTip>
        </div>

        <form className="px-door-scan-form" onSubmit={handleScanSubmit}>
          <input
            ref={scanInputRef}
            type="text"
            className="px-door-input"
            placeholder={tx('SCAN OR TYPE 16-CHAR TICKET CODE…', 'QUÉT QR HOẶC NHẬP MÃ VÉ 16 KÝ TỰ…')}
            value={scanCode}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label={tx('Ticket code', 'Mã vé')}
            onChange={(e) => setScanCode(e.target.value.toUpperCase())}
          />
          <button
            type="submit"
            className="px-btn px-btn--emerald px-btn--lg"
            disabled={checking || scanCode.trim() === ''}
          >
            {checking ? tx('CHECKING…', 'ĐANG KIỂM TRA…') : tx('SCAN / CHECK IN', 'QUÉT / CHECK-IN')}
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
              {tx('RESET', 'ĐẶT LẠI')}
            </button>
          )}
        </form>

        {/* Dev Stand-In Quick-Test Chips */}
        {isStandIn && (
          <div className="px-sample-chips">
            <span className="px-pixel px-amber" style={{ fontSize: '11px' }}>
              {tx('DEV QUICK TEST:', 'TEST NHANH (DEV):')}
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
                <span className="px-amber">[{sample.tag[lang]}]</span>
              </button>
            ))}
          </div>
        )}

        {scanErrorMessage && (
          <div className="px-alert px-alert--crimson" role="alert" style={{ marginTop: '12px' }}>
            <span>{scanErrorMessage}</span>
          </div>
        )}
      </div>

      {/* Full-Width High-Impact Result Banner */}
      <div ref={bannerRef} aria-live="polite" role="status">
        {result && result.result === 'ok' && (
          <div className="px-door-result px-door-result--ok">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div className="px-door-result__status">
                {tx('ACCESS GRANTED // OK', 'VÉ HỢP LỆ // CHO VÀO')}
              </div>
              <HelpTip
                underline={false}
                en="Ticket passed verification and is now stamped as checked in — scanning this same QR again will trigger an Already Used warning."
                vi="Vé hợp lệ và vừa được đánh dấu đã check-in — nếu quét lại mã QR này lần nữa, hệ thống sẽ báo cảnh báo quét trùng."
              >
                <span className="px-badge px-badge--emerald">{tx('VERIFIED', 'ĐÃ XÁC THỰC')}</span>
              </HelpTip>
            </div>

            {result.ticket.tier.vip && (
              <div className="px-vip-callout">
                {tx('★ VIP — HAND OVER VIP PACK ★', '★ VIP — TRAO BỘ QUÀ VIP ★')}
              </div>
            )}

            <div className="px-door-result__body">
              <div>
                <div className="px-door-holder">{result.ticket.holderName}</div>
                <div className="px-door-meta">
                  <span>
                    {tx('TIER:', 'HẠNG VÉ:')}{' '}
                    <strong className={result.ticket.tier.vip ? 'px-amber' : 'px-emerald'}>
                      {result.ticket.tier.name[lang] || result.ticket.tier.name.en}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    {tx('ORDER:', 'MÃ ĐƠN:')} <strong className="px-code">{result.ticket.orderCode}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    {tx('CHECKED IN:', 'CHECK-IN:')}{' '}
                    <strong>{formatDateTime(result.checkedInAt, lang)}</strong> {tx('by', 'bởi')}{' '}
                    {result.checkedInBy.name}
                  </span>
                </div>
              </div>

              <div className="px-door-seat px-emerald">
                <div className="px-door-seat__code">{result.ticket.seat.id}</div>
                <div className="px-door-seat__label">{result.ticket.seat.level || tx('SEAT', 'GHẾ')}</div>
              </div>
            </div>
          </div>
        )}

        {result && result.result === 'already_used' && (
          <div className="px-door-result px-door-result--already_used">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div className="px-door-result__status">{tx('ALREADY USED', 'VÉ ĐÃ ĐƯỢC QUÉT')}</div>
              <HelpTip
                underline={false}
                en="This QR code was already scanned at the door earlier. Check the exact timestamp and volunteer name below before deciding whether to admit."
                vi="Mã QR này đã từng được quét vào cổng trước đó. Hãy đối chiếu giờ check-in và tên tình nguyện viên bên dưới trước khi xử lý."
              >
                <span className="px-badge px-badge--crimson">{tx('DUPLICATE ENTRY', 'CẢNH BÁO QUÉT TRÙNG')}</span>
              </HelpTip>
            </div>

            <div className="px-alert px-alert--crimson" style={{ fontSize: '14px', fontWeight: 700 }}>
              <span>
                {lang === 'vi'
                  ? `Đã check-in lúc ${formatDateTime(result.checkedInAt, lang)} bởi ${result.checkedInBy.name}`
                  : `Checked in at ${formatDateTime(result.checkedInAt, lang)} by ${result.checkedInBy.name}`}
              </span>
            </div>

            <div className="px-door-result__body">
              <div>
                <div className="px-door-holder">{result.ticket.holderName}</div>
                <div className="px-door-meta">
                  <span>
                    {tx('TIER:', 'HẠNG VÉ:')}{' '}
                    <strong>{result.ticket.tier.name[lang] || result.ticket.tier.name.en}</strong>
                    {result.ticket.tier.vip ? ' (VIP)' : ''}
                  </span>
                  <span>·</span>
                  <span>
                    {tx('ORDER:', 'MÃ ĐƠN:')} <strong className="px-code">{result.ticket.orderCode}</strong>
                  </span>
                </div>
              </div>

              <div className="px-door-seat px-crimson">
                <div className="px-door-seat__code">{result.ticket.seat.id}</div>
                <div className="px-door-seat__label">{result.ticket.seat.level || tx('SEAT', 'GHẾ')}</div>
              </div>
            </div>
          </div>
        )}

        {result && result.result === 'invalid' && (
          <div className="px-door-result px-door-result--invalid">
            <div className="px-door-result__status">{tx('INVALID TICKET CODE', 'MÃ VÉ KHÔNG HỢP LỆ')}</div>
            <div style={{ fontSize: '14px', color: '#ffd0d9' }}>
              {lang === 'vi' ? (
                <>
                  Mã <strong>{lastAttempt ?? '—'}</strong> không khớp vé hợp lệ nào. Kiểm tra lại bằng mục Tra cứu
                  thủ công bên dưới.
                </>
              ) : (
                <>
                  Code <strong>{lastAttempt ?? '—'}</strong> does not match any valid ticket. Verify using Dead-Phone
                  Lookup below.
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dead-Phone Lookup Panel */}
      <div className="px-panel px-panel--accent-sky">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <HelpTip
                cue
                en="Manual backup check-in when an attendee's phone battery died or they cannot open their ticket email. Search by attendee name, YT order code, or phone digits."
                vi="Công cụ check-in dự phòng khi điện thoại khán giả hết pin hoặc không mở được email QR. Tìm theo tên khách, mã đơn YT hoặc số điện thoại."
              >
                {tx('DEAD-PHONE LOOKUP', 'TRA CỨU THỦ CÔNG (HẾT PIN / MẤT QR)')}
              </HelpTip>
            </div>
            <div className="px-section-sub">
              {tx(
                'Search valid tickets by attendee name, order code, or phone digits (min 2 chars)',
                'Tìm vé hợp lệ theo tên khán giả, mã đơn hoặc số điện thoại (tối thiểu 2 ký tự)',
              )}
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
            placeholder={tx('e.g. Minh Anh, 0912, YT104201…', 'vd: Minh Anh, 0912, YT104201…')}
            value={lookupQuery}
            onChange={(e) => setLookupQuery(e.target.value)}
            aria-label={tx('Search attendee tickets', 'Tìm vé khán giả')}
          />
          <button
            type="submit"
            className="px-btn px-btn--sky"
            disabled={lookupBusy || lookupQuery.trim().length < 2}
          >
            {lookupBusy ? tx('SEARCHING…', 'ĐANG TÌM…') : tx('SEARCH', 'TÌM KIẾM')}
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
              {tx('CLEAR', 'XÓA')}
            </button>
          )}
        </form>

        {lookupErrorMessage && (
          <div className="px-alert px-alert--crimson" role="alert" style={{ marginTop: '10px' }}>
            <span>{lookupErrorMessage}</span>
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
                        <span className="px-code">{item.orderCode}</span> · {item.buyerPhone} ·{' '}
                        {item.tier.name[lang] || item.tier.name.en}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {checked ? (
                      <HelpTip
                        underline={false}
                        en="This ticket was already checked in at the gate and cannot be redeemed a second time."
                        vi="Vé này đã được soát check-in tại cổng và không thể sử dụng lần thứ hai."
                      >
                        <span className="px-badge px-badge--crimson px-badge--num">
                          {tx('ALREADY USED', 'ĐÃ DÙNG')} {formatDateTime(item.checkedInAt, lang)}
                        </span>
                      </HelpTip>
                    ) : (
                      <button
                        type="button"
                        className="px-btn px-btn--emerald"
                        disabled={checkingTicketId !== null}
                        onClick={() => void handleLookupCheckIn(item)}
                      >
                        {checkingTicketId === item.id ? tx('CHECKING…', 'ĐANG XỬ LÝ…') : tx('CHECK IN', 'CHECK-IN')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : lookupDone ? (
          <div className="px-empty" style={{ marginTop: '12px' }}>
            {lang === 'vi'
              ? `Không tìm thấy vé hợp lệ nào khớp “${lookupQuery.trim()}”.`
              : `No valid tickets matched “${lookupQuery.trim()}”.`}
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
  const tx = useStaffCopy();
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
          <div
            className="px-subnav"
            role="tablist"
            aria-label={tx('Orders and door switcher', 'Chuyển đổi giữa Sổ đơn hàng và Soát vé')}
          >
            {isAdmin ? (
              <>
                <HelpTip
                  mode="wrap"
                  en="Admin view of all ticket orders, payment statuses (Paid, Held, Expired, Cancelled), buyer contacts, and assigned seats."
                  vi="Sổ quản trị toàn bộ đơn đặt vé, trạng thái thanh toán (Đã thanh toán, Giữ chỗ, Hết hạn, Đã hủy), thông tin người mua và ghế ngồi."
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveMode === 'orders'}
                    className={`px-btn ${effectiveMode === 'orders' ? 'px-btn--sky' : 'px-btn--ghost'}`}
                    onClick={() => onNavigate('/staff/orders')}
                  >
                    {tx('ORDERS LEDGER', 'SỔ ĐƠN HÀNG')}
                  </button>
                </HelpTip>
                <HelpTip
                  mode="wrap"
                  en="Show-day gate mode: scan 16-char QR ticket codes or look up attendees with dead phones to mark one-time check-in."
                  vi="Chế độ cổng sự kiện: quét mã QR 16 ký tự hoặc tra cứu thủ công khi khách hết pin điện thoại để check-in vào cửa."
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveMode === 'door'}
                    className={`px-btn ${effectiveMode === 'door' ? 'px-btn--emerald' : 'px-btn--ghost'}`}
                    onClick={() => onNavigate('/staff/door')}
                  >
                    {tx('DOOR SCAN', 'SOÁT VÉ CỔNG')}
                  </button>
                </HelpTip>
                <HelpTip
                  mode="cue"
                  ariaLabel={tx('About Orders vs Door Scan', 'Giải thích Sổ đơn hàng và Soát vé cổng')}
                  en="Use ORDERS LEDGER to inspect bookings and 15-minute payment holds; switch to DOOR SCAN on show day to check attendees in."
                  vi="Dùng SỔ ĐƠN HÀNG để tra cứu đơn đặt vé và giữ chỗ 15 phút; chuyển sang SOÁT VÉ CỔNG vào ngày diễn để quét QR check-in."
                />
              </>
            ) : (
              <>
                <span className="px-badge px-badge--emerald" style={{ padding: '6px 10px' }}>
                  {tx('DOOR CHECK-IN ACTIVE', 'CHẾ ĐỘ SOÁT VÉ ĐANG BẬT')}
                </span>
                <span className="px-badge px-badge--muted">
                  {tx('ORDERS LOCKED (ADMIN ONLY)', 'ĐƠN HÀNG ĐÃ KHÓA (CHỈ ADMIN)')}
                </span>
              </>
            )}
          </div>

          <span className="px-muted px-mono" style={{ fontSize: '11px' }}>
            {tx('ROUTE', 'ĐƯỜNG DẪN')}: {effectiveMode === 'orders' ? '/staff/orders' : '/staff/door'}
          </span>
        </div>
      </div>

      {effectiveMode === 'orders' ? <OrdersView /> : <DoorView />}
    </>
  );
}
