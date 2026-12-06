import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  isApiError,
  type BankTxCategory,
  type FundStatus,
  type StaffBankTx,
  type StaffPayment,
} from '../api';
import { HelpTip } from './HelpTip';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

type PaymentFilter = 'queued' | 'matched' | 'dismissed' | 'all';
type CategoryFilter = 'all' | BankTxCategory;

const PAYMENT_FILTERS: readonly {
  id: PaymentFilter;
  label: { en: string; vi: string };
  help: { en: string; vi: string };
}[] = [
  {
    id: 'queued',
    label: { en: 'QUEUED', vi: 'CHƯA KHỚP' },
    help: {
      en: 'Unmatched bank transfers waiting for an admin to attach to a ticket order or dismiss with a note.',
      vi: 'Các giao dịch chưa tự khớp đơn vé, đang chờ Admin gắn thủ công vào đơn hoặc bỏ qua kèm ghi chú.',
    },
  },
  {
    id: 'matched',
    label: { en: 'MATCHED', vi: 'ĐÃ KHỚP' },
    help: {
      en: 'Transfers already linked to a ticket order (either auto-matched by YTxxxxxx code or attached manually).',
      vi: 'Các giao dịch đã khớp thành công với đơn vé (tự động theo mã YTxxxxxx hoặc Admin gắn thủ công).',
    },
  },
  {
    id: 'dismissed',
    label: { en: 'DISMISSED', vi: 'ĐÃ BỎ QUA' },
    help: {
      en: 'Transfers cleared from the unmatched queue with a staff note (e.g. non-ticket transfer or refund handled separately).',
      vi: 'Các giao dịch đã được Admin loại khỏi hàng đợi kèm ghi chú xử lý (VD: chuyển khoản ngoài vé hoặc đã hoàn tiền riêng).',
    },
  },
  {
    id: 'all',
    label: { en: 'ALL', vi: 'TẤT CẢ' },
    help: {
      en: 'Shows every SePay payment record across Queued, Matched, and Dismissed.',
      vi: 'Hiển thị toàn bộ giao dịch SePay ở cả 3 trạng thái: Chưa khớp, Đã khớp và Đã bỏ qua.',
    },
  },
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

const CATEGORIES: readonly {
  value: BankTxCategory;
  label: { en: string; vi: string };
  help: { en: string; vi: string };
}[] = [
  {
    value: 'fund',
    label: { en: 'FUND', vi: 'QUỸ CHUNG' },
    help: {
      en: 'FUND: organizer contributions, donations, or sponsorships. COUNTS toward the show fund total.',
      vi: 'QUỸ CHUNG (FUND): đóng góp BTC, tài trợ hoặc ủng hộ quỹ. CÓ TÍNH vào tổng Quỹ sự kiện.',
    },
  },
  {
    value: 'ticket',
    label: { en: 'TICKET', vi: 'TIỀN VÉ' },
    help: {
      en: 'TICKET: fan ticket purchase transfers. COUNTS toward the show fund total.',
      vi: 'TIỀN VÉ (TICKET): tiền chuyển khoản mua vé từ khán giả. CÓ TÍNH vào tổng Quỹ sự kiện.',
    },
  },
  {
    value: 'expense',
    label: { en: 'EXPENSE', vi: 'CHI PHÍ' },
    help: {
      en: 'EXPENSE: venue deposits, sound/lighting, printing, or production costs. SUBTRACTED from the show fund total.',
      vi: 'CHI PHÍ (EXPENSE): cọc địa điểm, âm thanh ánh sáng, in ấn và vận hành. TRỪ KHỎI tổng Quỹ sự kiện.',
    },
  },
  {
    value: 'other',
    label: { en: 'OTHER', vi: 'KHÁC' },
    help: {
      en: 'OTHER: miscellaneous show-related bank movements (e.g. bank interest or small adjustments). COUNTS toward the show fund total.',
      vi: 'KHÁC (OTHER): các khoản thu/chi liên quan đến sự kiện không thuộc 3 nhóm trên. CÓ TÍNH vào tổng Quỹ sự kiện.',
    },
  },
  {
    value: 'personal_ignored',
    label: { en: 'PERSONAL (EXCLUDED)', vi: 'CÁ NHÂN (BỎ QUA)' },
    help: {
      en: 'PERSONAL_IGNORED: unrelated personal transfers on this bank account. EXCLUDED from the show fund total and hidden from public Sao kê.',
      vi: 'CÁ NHÂN / BỎ QUA (PERSONAL_IGNORED): giao dịch cá nhân không thuộc sự kiện. KHÔNG TÍNH vào Quỹ và ẩn khỏi Sao kê công khai.',
    },
  },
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

function reasonHelp(reason: string | null): { en: string; vi: string } {
  switch (reason) {
    case 'wrong_amount':
      return {
        en: 'The transfer matched a real YTxxxxxx order code, but the VND amount did not equal the order total. Verify the difference before attaching or dismissing.',
        vi: 'Giao dịch có mã đơn YTxxxxxx hợp lệ nhưng số tiền chuyển không khớp tổng đơn. Kiểm tra lại phần chênh lệch trước khi gắn đơn hoặc bỏ qua.',
      };
    case 'unknown_code':
      return {
        en: 'A YT-style code appeared in the bank memo, but no order with that code exists (likely a typo by the buyer). Find the real order code in 05 Orders and attach it.',
        vi: 'Nội dung chuyển khoản có mã dạng YT nhưng không khớp đơn nào trong hệ thống (thường do khách gõ nhầm). Tìm đúng mã đơn ở 05 Đơn hàng rồi gắn vào.',
      };
    case 'no_code':
      return {
        en: 'No YTxxxxxx order code was found in the transfer memo while an active checkout hold existed. Check if it belongs to a held order or dismiss it if it is a fund transfer.',
        vi: 'Không thấy mã đơn YTxxxxxx trong nội dung chuyển khoản khi đang có đơn giữ chỗ. Kiểm tra xem có thuộc đơn nào không, hoặc bỏ qua nếu là tiền quỹ.',
      };
    case 'already_paid':
      return {
        en: 'The referenced order was already paid earlier (possible duplicate transfer from the buyer). Check before refunding or dismissing.',
        vi: 'Mã đơn này đã được thanh toán trước đó (có thể khách chuyển trùng 2 lần). Kiểm tra kỹ trước khi hoàn tiền hoặc bỏ qua.',
      };
    case 'seats_taken':
      return {
        en: 'The original 15-minute hold expired and another buyer already took those seats. Contact the buyer to pick new seats or refund.',
        vi: 'Đơn giữ chỗ 15 phút đã hết hạn và ghế đã có người khác mua. Liên hệ khách chọn ghế mới hoặc hoàn tiền.',
      };
    default:
      return {
        en: 'This transfer could not be auto-confirmed and needs an admin to inspect and either attach or dismiss it.',
        vi: 'Giao dịch này không thể tự xác nhận vé và cần Admin kiểm tra để gắn vào đơn hoặc bỏ qua.',
      };
  }
}

function sourceHelp(source: StaffPayment['source']): { en: string; vi: string } {
  switch (source) {
    case 'webhook':
      return {
        en: 'WEBHOOK: pushed to our server instantly by SePay seconds after the bank received the transfer.',
        vi: 'WEBHOOK: SePay tự động báo tức thì về máy chủ ngay vài giây sau khi ngân hàng nhận được tiền.',
      };
    case 'poll':
      return {
        en: 'POLL (SYNC): pulled during a scheduled or manual bank sync check with SePay as a backup to webhooks.',
        vi: 'ĐỒNG BỘ (POLL): được kéo về trong lượt quét đối soát định kỳ với SePay để dự phòng cho webhook.',
      };
    case 'test':
      return {
        en: 'TEST: simulated payment injected in sandbox / testing mode.',
        vi: 'THỬ NGHIỆM (TEST): giao dịch giả lập dùng để kiểm thử luồng thanh toán.',
      };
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

  const srcHelp = sourceHelp(payment.source);
  const rsnHelp = payment.reason ? reasonHelp(payment.reason) : null;

  return (
    <div className={`px-pay-card ${cardStatusClass}`}>
      <div className="px-pay-card__top">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <HelpTip
            underline={false}
            en="Unique bank transaction reference assigned by SePay (Vietnam bank webhook & sync service)."
            vi="Mã định danh giao dịch duy nhất từ SePay (dịch vụ tự động đồng bộ biến động số dư ngân hàng)."
          >
            <span className="px-badge px-badge--muted px-badge--code">SEPAY #{payment.sepayId}</span>
          </HelpTip>
          <HelpTip underline={false} en={srcHelp.en} vi={srcHelp.vi}>
            <span className="px-badge px-badge--sky">{paymentSourceLabel(payment.source, lang)}</span>
          </HelpTip>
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
          {payment.reason && rsnHelp && (
            <HelpTip underline={false} en={rsnHelp.en} vi={rsnHelp.vi}>
              <span className={`px-badge ${reasonBadgeClass(payment.reason)}`}>{reasonLabel(payment.reason, lang)}</span>
            </HelpTip>
          )}
          <span className="px-muted" style={{ fontSize: '11.5px' }}>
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
          <span className="px-muted" style={{ fontSize: '11.5px' }}>
            <HelpTip
              en="Order code (YTxxxxxx) our parser spotted inside the bank transfer memo. Blank/NONE means the buyer omitted or mistyped it."
              vi="Mã đơn (YTxxxxxx) hệ thống tự trích xuất từ nội dung chuyển khoản. KHÔNG CÓ nghĩa là khách quên ghi hoặc ghi sai định dạng."
            >
              {tx('EXTRACTED CODE:', 'MÃ TRÍCH XUẤT:')}
            </HelpTip>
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
            <div className="px-field__label px-emerald">
              <HelpTip
                cue
                en="Manually links this transfer to a buyer's order code, marks the order PAID, and activates their QR tickets immediately."
                vi="Gắn thủ công khoản chuyển khoản này vào mã đơn của khách, đánh dấu ĐÃ THANH TOÁN và kích hoạt ngay mã QR vé."
              >
                {tx('ATTACH TO ORDER', 'GẮN VÀO ĐƠN HÀNG')}
              </HelpTip>
            </div>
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
            <div className="px-field__label px-crimson">
              <HelpTip
                cue
                en="Clears this transfer from the unmatched queue without issuing tickets. Requires a short reason for the admin audit log."
                vi="Loại giao dịch này khỏi hàng đợi đối soát mà không phát hành vé. Bắt buộc nhập lý do ngắn để lưu lịch sử kiểm tra."
              >
                {tx('DISMISS TRANSFER', 'BỎ QUA GIAO DỊCH')}
              </HelpTip>
            </div>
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
    <HelpTip
      underline={false}
      en="Silently refreshes the payment queue, BTC fund balance, and bank ledger every 60 seconds and whenever you switch back to this tab — without wiping any notes you are typing."
      vi="Tự động làm mới âm thầm hàng đợi thanh toán, số dư quỹ và sao kê mỗi 60 giây hoặc khi bạn quay lại tab này — không làm mất ghi chú bạn đang gõ."
    >
      <span className="px-badge px-badge--muted px-badge--num">
        {tx('AUTO-SYNC 60S', 'TỰ ĐỒNG BỘ 60S')}
        {lastSynced ? ` · ${lastSynced}` : ''}
      </span>
    </HelpTip>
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
            <HelpTip
              cue
              en="Valid YTxxxxxx ticket transfers confirm automatically, and non-ticket inflows auto-file directly into the BTC Fund ledger below. Only broken ticket codes, wrong amounts, or uncoded transfers during an active checkout hold stop here."
              vi="Chuyển khoản đúng mã vé YTxxxxxx tự động xác nhận vé; khoản thu ngoài vé tự ghi thẳng vào Sổ Quỹ BTC. Chỉ giao dịch sai mã, lệch tiền hoặc thiếu mã khi đang có đơn giữ chỗ mới dừng ở hàng đợi này."
            >
              {hasQueued
                ? tx('PAYMENT QUEUE // UNMATCHED', 'ĐỐI SOÁT THANH TOÁN // CHƯA KHỚP')
                : payFilter === 'queued'
                  ? tx('PAYMENT QUEUE // ALL CLEAR', 'ĐỐI SOÁT THANH TOÁN // ĐÃ XỬ LÝ HẾT')
                  : tx(
                      `PAYMENT QUEUE // ALL CLEAR · ${payFilter.toUpperCase()}`,
                      `ĐỐI SOÁT THANH TOÁN // ĐÃ XỬ LÝ HẾT · ${activePayFilterLabel}`,
                    )}
            </HelpTip>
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
              <HelpTip key={f.id} mode="wrap" en={f.help.en} vi={f.help.vi}>
                <button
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
              </HelpTip>
            ))}
            <HelpTip
              mode="cue"
              ariaLabel={tx('Queue status definitions', 'Giải thích các trạng thái hàng đợi')}
              en="QUEUED = waiting for admin review; MATCHED = confirmed to an order; DISMISSED = cleared with a note; ALL = full history."
              vi="CHƯA KHỚP = đang chờ Admin duyệt; ĐÃ KHỚP = đã gắn vào đơn vé; ĐÃ BỎ QUA = đã loại kèm ghi chú; TẤT CẢ = toàn bộ lịch sử."
            />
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
            <HelpTip
              cue
              en="Full bank transaction log ('Sao kê') synced via SePay. Classifying rows and writing clean public notes updates the live Project Fund balance and transparency ledger."
              vi="Sổ giao dịch ngân hàng ('Sao kê') đồng bộ từ SePay. Phân loại từng dòng và đặt ghi chú dễ hiểu sẽ cập nhật trực tiếp Số dư Quỹ dự án và bảng sao kê minh bạch."
            >
              {tx('BTC FUND ("SAO KÊ") LEDGER', 'SỔ QUỸ BTC ("SAO KÊ")')}
            </HelpTip>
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
        <div style={{ marginBottom: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="px-kpi-grid">
            <div className="px-kpi px-kpi--emerald">
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="Accumulated net balance of the concert fund: Total Inflows minus Total Outflows across included categories (FUND, TICKET, EXPENSE, OTHER). Excludes PERSONAL (EXCLUDED)."
                  vi="Số dư lũy kế ròng của quỹ sự kiện: Tổng thu trừ Tổng chi trong các mục được tính (Quỹ chung, Tiền vé, Chi phí, Khác). Không tính giao dịch Cá nhân (bỏ qua)."
                >
                  {tx('PROJECT FUND BALANCE', 'SỐ DƯ QUỸ DỰ ÁN')}
                </HelpTip>
              </div>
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
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="Accumulated incoming credits counted toward the show (FUND, TICKET, and OTHER inflows). Any transaction marked PERSONAL (EXCLUDED) is left out."
                  vi="Tổng tiền thu vào được tính cho sự kiện (Quỹ chung, Tiền vé và Khác). Mọi khoản gắn nhãn Cá nhân (bỏ qua) đều được loại trừ."
                >
                  {tx('TOTAL INFLOWS', 'TỔNG THU')}
                </HelpTip>
              </div>
              <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                +{formatVnd(fund.totalInVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>{tx('Excludes personal transfers', 'Không tính khoản cá nhân (bỏ qua)')}</span>
              </div>
            </div>

            <div className="px-kpi px-kpi--crimson">
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="Total show production expenses paid out from the bank account (venue deposits, gear, printing, logistics)."
                  vi="Tổng chi phí tổ chức sự kiện đã thanh toán ra từ tài khoản (cọc địa điểm, thiết bị, in ấn, hậu cần)."
                >
                  {tx('TOTAL OUTFLOWS', 'TỔNG CHI')}
                </HelpTip>
              </div>
              <div className="px-kpi__val px-kpi__val--vnd px-crimson">
                -{formatVnd(fund.totalOutVnd, lang)}
              </div>
              <div className="px-kpi__sub">
                <span>{tx('Recorded expenses', 'Chi phí đã ghi nhận')}</span>
              </div>
            </div>

            <div className="px-kpi px-kpi--amber">
              <div className="px-kpi__label">
                <HelpTip
                  cue
                  en="Planned concert production budget target. The green progress bar below tracks how close the current Project Fund Balance is."
                  vi="Mục tiêu ngân sách dự kiến để tổ chức concert. Thanh tiến độ xanh bên dưới cho thấy Quỹ hiện tại đã đạt bao nhiêu phần trăm."
                >
                  {tx('TARGET BUDGET', 'NGÂN SÁCH MỤC TIÊU')}
                </HelpTip>
              </div>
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
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '16px',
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
            <HelpTip key={c.value} mode="wrap" en={c.help.en} vi={c.help.vi}>
              <button
                type="button"
                role="tab"
                aria-selected={catFilter === c.value}
                className={`px-pill ${catFilter === c.value ? 'px-pill--active' : ''}`}
                onClick={() => setCatFilter(c.value)}
              >
                {c.label[lang]}
              </button>
            </HelpTip>
          ))}
          <HelpTip
            mode="cue"
            ariaLabel={tx('Category accounting rules', 'Giải thích cách tính từng phân loại')}
            en="FUND, TICKET, and OTHER add to the show fund; EXPENSE subtracts from it; PERSONAL (EXCLUDED) is completely ignored from the show fund and public Sao kê."
            vi="QUỸ CHUNG, TIỀN VÉ và KHÁC được cộng vào quỹ; CHI PHÍ trừ khỏi quỹ; CÁ NHÂN (BỎ QUA) không tính vào quỹ và ẩn khỏi Sao kê công khai."
          />
        </div>

        <span className="px-tip-pair">
          <label className="px-check">
            <input
              type="checkbox"
              checked={onlyUnreviewed}
              onChange={(e) => setOnlyUnreviewed(e.target.checked)}
            />
            {tx('UNREVIEWED ONLY', 'CHỈ CHỜ DUYỆT')}
          </label>
          <HelpTip
            mode="cue"
            ariaLabel={tx('About Unreviewed Only filter', 'Giải thích bộ lọc Chỉ chờ duyệt')}
            en="Shows only newly synced bank entries that no admin has verified yet. Clicking SAVE on a row marks it REVIEWED."
            vi="Chỉ hiện các giao dịch mới đồng bộ chưa có Admin nào kiểm tra. Nhấn LƯU ở mỗi dòng để xác nhận và đánh dấu ĐÃ DUYỆT."
          />
        </span>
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
                <th>
                  <HelpTip
                    en="Unique transaction number synced from SePay along with the exact bank timestamp."
                    vi="Số thứ tự giao dịch duy nhất đồng bộ từ SePay kèm thời gian ghi nhận tại ngân hàng."
                  >
                    {tx('SePay #', 'Mã SePay')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="+IN means money received into the bank account; -OUT means money paid out."
                    vi="+THU là tiền chuyển vào tài khoản; -CHI là tiền thanh toán ra."
                  >
                    {tx('Dir', 'Thu/Chi')}
                  </HelpTip>
                </th>
                <th className="px-num">
                  <HelpTip
                    en="Transfer amount in VND. Adds to or subtracts from the accumulated fund balance unless categorized as Personal (Excluded)."
                    vi="Số tiền giao dịch (VND). Được cộng hoặc trừ vào số dư lũy kế Quỹ dự án trừ khi phân loại Cá nhân (bỏ qua)."
                  >
                    {tx('Amount', 'Số tiền')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="Unedited transfer description straight from the bank statement (internal reference only)."
                    vi="Nội dung chuyển khoản gốc từ ngân hàng gửi về (chỉ hiển thị nội bộ để đối chiếu)."
                  >
                    {tx('Raw Bank Note', 'Nội dung gốc')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="Clean, human-friendly label shown on the public Sao kê page instead of messy bank codes. Edit inline and click SAVE."
                    vi="Mô tả ngắn gọn, dễ hiểu để hiển thị trên trang Sao kê công khai thay cho nội dung gốc. Gõ trực tiếp rồi nhấn LƯU."
                  >
                    {tx('Public Sao Kê Note', 'Ghi chú Sao kê')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="FUND, TICKET, EXPENSE, and OTHER count toward the show fund balance; PERSONAL (EXCLUDED) is excluded from totals and public Sao kê."
                    vi="QUỸ CHUNG, TIỀN VÉ, CHI PHÍ và KHÁC được tính vào số dư Quỹ; CÁ NHÂN (BỎ QUA) không tính vào tổng và ẩn khỏi Sao kê công khai."
                  >
                    {tx('Category', 'Phân loại')}
                  </HelpTip>
                </th>
                <th>
                  <HelpTip
                    en="UNREVIEWED means no admin has confirmed this row yet. Clicking SAVE updates the ledger and marks it REVIEWED."
                    vi="CHỜ DUYỆT nghĩa là chưa có Admin nào xác nhận dòng này. Nhấn LƯU để cập nhật sổ quỹ và đánh dấu ĐÃ DUYỆT."
                  >
                    {tx('Review', 'Duyệt')}
                  </HelpTip>
                </th>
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
