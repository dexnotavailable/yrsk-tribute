import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  isApiError,
  isStandIn,
  type StaffSurveySummary,
  type SurveyQualityFilter,
  type SurveyQualityFlag,
  type SurveyQualityStatus,
  type SurveyRecentItem,
  type SurveyReferralCreditStatus,
} from '../api';
import { SURVEY_QUESTIONS, otherAnswerKey, type SurveyQuestion } from '../survey/questions';
import { HelpTip } from './HelpTip';
import { DateFit } from './insights/DateFit';
import { accessDenied, percentage, tallyChoices } from './insights/wave2';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

const FLAG_ORDER: readonly SurveyQualityFlag[] = [
  'too_fast',
  'duplicate_device',
  'ip_burst',
  'straight_line',
  'all_options_mash',
  'budget_mismatch',
  'gibberish_text',
];

type FlagMeta = {
  shortEn: string;
  shortVi: string;
  tone: 'crimson' | 'amber';
  descEn: (row?: SurveyRecentItem) => string;
  descVi: (row?: SurveyRecentItem) => string;
};

type RefStatusMeta = {
  shortEn: string;
  shortVi: string;
  tone: 'emerald' | 'sky' | 'amber' | 'crimson' | 'muted';
  descEn: string;
  descVi: string;
};

const REF_STATUS_META: Record<SurveyReferralCreditStatus, RefStatusMeta> = {
  credited: {
    shortEn: '+5% COUNTED',
    shortVi: 'CỘNG +5%',
    tone: 'emerald',
    descEn: 'This invite counted toward the inviter’s extra +5% discount.',
    descVi: 'Lượt mời này đã được tính cộng thêm +5% giảm giá cho người mời.',
  },
  cap_reached: {
    shortEn: 'AT 25% MAX',
    shortVi: 'ĐÃ TỐI ĐA 25%',
    tone: 'sky',
    descEn: 'This invite was recorded, but the inviter already reached the 3-friend (25% off) discount cap.',
    descVi: 'Lượt mời có được ghi nhận, nhưng người mời đã đạt trần tối đa 3 bạn (giảm 25%).',
  },
  same_device: {
    shortEn: 'SAME DEVICE',
    shortVi: 'TRÙNG THIẾT BỊ',
    tone: 'crimson',
    descEn: 'Blocked from +5% credit: submitted from the same phone or browser already used by the inviter or another signed-in account.',
    descVi: 'Không cộng +5%: gửi từ cùng điện thoại hoặc trình duyệt đã được người mời hoặc một tài khoản khác sử dụng.',
  },
  anonymous: {
    shortEn: 'NOT SIGNED IN',
    shortVi: 'CHƯA ĐĂNG NHẬP',
    tone: 'muted',
    descEn: 'Not counted yet because this person finished without signing in. It will count automatically if they sign in and claim their coupon on the same device.',
    descVi: 'Chưa được tính vì bạn này làm khảo sát ẩn danh. Sẽ tự cộng nếu bạn ấy đăng nhập nhận mã trên cùng thiết bị.',
  },
  self_referral: {
    shortEn: 'SELF-INVITE',
    shortVi: 'TỰ MỜI MÌNH',
    tone: 'crimson',
    descEn: 'Blocked: this person submitted using their own invite link.',
    descVi: 'Không tính: tài khoản này tự mở link mời của chính mình.',
  },
  already_referred: {
    shortEn: 'ALREADY INVITED',
    shortVi: 'ĐÃ CÓ NGƯỜI MỜI',
    tone: 'amber',
    descEn: 'Not counted: this account was already credited under someone else’s invite link.',
    descVi: 'Không tính: tài khoản này trước đó đã được tính cho một link mời khác.',
  },
  no_referrer_coupon: {
    shortEn: 'NO INVITE COUPON',
    shortVi: 'CHƯA CÓ MÃ MỜI',
    tone: 'muted',
    descEn: 'Not counted: the owner of this invite link does not hold an active Wave 2 survey coupon.',
    descVi: 'Không tính: chủ link mời hiện không có mã giảm giá khảo sát Đợt 2.',
  },
  invalid_code: {
    shortEn: 'UNKNOWN CODE',
    shortVi: 'MÃ KHÔNG RÕ',
    tone: 'muted',
    descEn: 'Not counted: this invite code does not match any account.',
    descVi: 'Không tính: mã giới thiệu này không khớp với tài khoản nào.',
  },
  not_credited: {
    shortEn: 'NOT COUNTED',
    shortVi: 'CHƯA TÍNH',
    tone: 'amber',
    descEn: 'This answer carried an invite link, but no referral credit row exists for it.',
    descVi: 'Phản hồi có gắn link mời nhưng chưa có lượt cộng thưởng tương ứng.',
  },
};

const FLAG_META: Record<SurveyQualityFlag, FlagMeta> = {
  duplicate_device: {
    shortEn: 'DUPE DEVICE',
    shortVi: 'TRÙNG THIẾT BỊ',
    tone: 'crimson',
    descEn: (row) =>
      row?.deviceResponseCount && row.deviceResponseCount > 1
        ? `This browser/device submitted ${row.deviceResponseCount} responses to Wave 2; repeat entries after the first are flagged as duplicate device noise.`
        : 'Repeat submission from a browser/device that already completed Wave 2.',
    descVi: (row) =>
      row?.deviceResponseCount && row.deviceResponseCount > 1
        ? `Trình duyệt/thiết bị này đã nộp ${row.deviceResponseCount} lần ở Đợt 2; các lượt lặp lại sau lượt đầu được gắn cờ trùng thiết bị.`
        : 'Phản hồi lặp lại từ trình duyệt/thiết bị đã hoàn thành khảo sát Đợt 2 trước đó.',
  },
  ip_burst: {
    shortEn: 'IP BURST',
    shortVi: 'XẢ CÙNG IP',
    tone: 'crimson',
    descEn: (row) =>
      row?.ipClusterCount && row.ipClusterCount > 1
        ? `${row.ipClusterCount} submissions came from the same IP cluster in a short burst (threshold: 4+).`
        : 'Burst of 4+ survey submissions coming from the same IP cluster.',
    descVi: (row) =>
      row?.ipClusterCount && row.ipClusterCount > 1
        ? `Có ${row.ipClusterCount} lượt nộp đến từ cùng một cụm IP trong thời gian ngắn (ngưỡng cảnh báo: 4+).`
        : 'Có từ 4 lượt nộp trở lên dồn dập từ cùng một cụm địa chỉ IP.',
  },
  too_fast: {
    shortEn: 'TOO FAST',
    shortVi: 'QUÁ NHANH',
    tone: 'crimson',
    descEn: (row) => {
      const sec = typeof row?.durationMs === 'number' ? `${(row.durationMs / 1000).toFixed(1)}s` : null;
      const fast = row?.fastQuestionCount ?? 0;
      if (sec && fast > 0) {
        return `Finished in ${sec} with ${fast} rushed answers below the lenient per-question reading floor.`;
      }
      return 'Completed in under 8 seconds total or rushed through 4+ questions below the reading floor.';
    },
    descVi: (row) => {
      const sec = typeof row?.durationMs === 'number' ? `${(row.durationMs / 1000).toFixed(1)}s` : null;
      const fast = row?.fastQuestionCount ?? 0;
      if (sec && fast > 0) {
        return `Hoàn thành chỉ trong ${sec} với ${fast} câu bấm nhanh hơn ngưỡng đọc tối thiểu.`;
      }
      return 'Hoàn thành dưới 8 giây hoặc bấm lướt quá nhanh từ 4 câu trở lên dưới ngưỡng đọc tối thiểu.';
    },
  },
  all_options_mash: {
    shortEn: 'MASH',
    shortVi: 'TICK HẾT',
    tone: 'amber',
    descEn: () => 'Ticked every single option on 2 or more multi-select questions (all dates, all merch, or all extra acts).',
    descVi: () => 'Tick chọn toàn bộ mọi đáp án ở từ 2 câu chọn nhiều trở lên (tất cả ngày, tất cả merch hoặc tất cả nghệ sĩ).',
  },
  straight_line: {
    shortEn: 'STRAIGHT-LINE',
    shortVi: 'BẤM 1 HÀNG',
    tone: 'amber',
    descEn: () => 'Picked the exact first option (or exact last option) straight down across 5+ single-choice questions.',
    descVi: () => 'Chọn thẳng một mạch đúng đáp án đầu tiên (hoặc cuối cùng) xuyên suốt từ 5 câu chọn một trở lên.',
  },
  budget_mismatch: {
    shortEn: 'BUDGET MISMATCH',
    shortVi: 'LỆCH NGÂN SÁCH',
    tone: 'amber',
    descEn: () => 'Picked the lowest ticket ceiling (150k) while also picking the highest keepsake bundle tier (1.2M–1.5M).',
    descVi: () => 'Chọn mức trần giá vé thấp nhất (150k) nhưng lại chọn gói combo quà cao nhất (1.2M–1.5M).',
  },
  gibberish_text: {
    shortEn: 'GIBBERISH',
    shortVi: 'CHỮ RÁC',
    tone: 'amber',
    descEn: () => 'Free-text note or "Other" input looks like keyboard mash or repeated-character spam (e.g. "asdfghjkl", "aaaaaa").',
    descVi: () => 'Ô ghi chú hoặc mục "Khác" có dấu hiệu gõ bừa bàn phím hoặc lặp ký tự vô nghĩa (vd: "asdfghjkl", "aaaaaa").',
  },
};

function formatDurationSec(durationMs?: number | null): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return '—';
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function csvEscape(value: unknown): string {
  const raw =
    value === null || value === undefined
      ? ''
      : Array.isArray(value)
        ? value.map((v) => String(v)).join('; ')
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function buildSurveyCsv(summary: StaffSurveySummary): string {
  const qIds: string[] = [];
  for (const q of SURVEY_QUESTIONS) {
    qIds.push(q.id);
    if (q.options?.some((o) => o.otherText)) {
      qIds.push(otherAnswerKey(q.id));
    }
  }
  const headers = [
    'id',
    'createdAt',
    'authenticated',
    'userEmail',
    'linkCode',
    'referrerCode',
    'referrerEmail',
    'referralCreditStatus',
    'referralSameIp',
    'couponCode',
    'qualityStatus',
    'qualityFlags',
    'durationSec',
    'fastQuestions',
    'deviceCount',
    'ipClusterCount',
    ...qIds,
  ];
  const lines = [headers.map(csvEscape).join(',')];

  for (const row of summary.recent) {
    const durationSec =
      typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0
        ? (row.durationMs / 1000).toFixed(1)
        : '';
    const base = [
      row.id,
      row.createdAt,
      row.authenticated ? 'true' : 'false',
      row.userEmail ?? '',
      row.linkCode ?? '',
      row.referrerCode ?? '',
      row.referrerEmail ?? '',
      row.referralCreditStatus ?? '',
      row.referrerCode ? (row.referralSameIp ? 'true' : 'false') : '',
      row.couponCode ?? '',
      row.qualityStatus ?? 'clean',
      row.qualityFlags && row.qualityFlags.length > 0 ? row.qualityFlags.join(';') : '',
      durationSec,
      row.fastQuestionCount ?? 0,
      row.deviceResponseCount ?? 1,
      row.ipClusterCount ?? 1,
    ];
    const answers = qIds.map((qid) => row.answers[qid]);
    lines.push([...base, ...answers].map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function formatDateTime(iso: string, lang: StaffLang): string {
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

function formatShortDay(yyyyMmDd: string): string {
  return yyyyMmDd.length >= 10 ? yyyyMmDd.slice(5) : yyyyMmDd;
}

type QuestionBreakdown = {
  question: SurveyQuestion;
  answeredCount: number;
  rows: { value: string; label: string; count: number; pct: number }[];
};

function computeBreakdowns(recent: SurveyRecentItem[], lang: StaffLang): QuestionBreakdown[] {
  const choiceQuestions = SURVEY_QUESTIONS.filter((q) => q.kind === 'single' || q.kind === 'multi');

  return choiceQuestions.map((question) => {
    const knownKeys = new Set(OPTION_LABELS.get(question.id)?.keys());
    const { counts, answeredCount } = tallyChoices(recent, question, knownKeys);
    const rows = (question.options ?? []).map((opt) => {
      const count = counts.get(opt.value) ?? 0;
      const pct = answeredCount > 0 ? (count / answeredCount) * 100 : 0;
      return { value: opt.value, label: opt.label[lang], count, pct };
    });

    for (const [val, count] of counts.entries()) {
      if (!question.options?.some((option) => option.value === val)) {
        const pct = answeredCount > 0 ? (count / answeredCount) * 100 : 0;
        rows.push({ value: val, label: formatAnswerHuman(question.id, val, lang), count, pct });
      }
    }

    return { question, answeredCount, rows };
  });
}

function optionLabelLookup(): Map<string, Map<string, { vi: string; en: string }>> {
  const map = new Map<string, Map<string, { vi: string; en: string }>>();
  for (const q of SURVEY_QUESTIONS) {
    const inner = new Map<string, { vi: string; en: string }>();
    for (const opt of q.options ?? []) {
      inner.set(opt.value, opt.label);
    }
    map.set(q.id, inner);
  }
  // Keep readable labels for any pre-lock legacy price_comfort bracket keys
  const priceLabels = map.get('price_comfort');
  if (priceLabels) {
    priceLabels.set('150k_200k', { vi: '150.000 – 200.000đ (cũ)', en: '150k – 200k VND (legacy)' });
    priceLabels.set('200k_250k', { vi: '200.000 – 250.000đ (cũ)', en: '200k – 250k VND (legacy)' });
    priceLabels.set('250k_350k', { vi: '250.000 – 350.000đ (cũ)', en: '250k – 350k VND (legacy)' });
    priceLabels.set('350k_450k', { vi: '350.000 – 450.000đ (cũ)', en: '350k – 450k VND (legacy)' });
    priceLabels.set('any_price', { vi: 'Bao nhiêu cũng chơi (cũ)', en: 'Any price (legacy)' });
  }
  return map;
}

const OPTION_LABELS = optionLabelLookup();

function formatAnswerHuman(questionId: string, value: unknown, lang: StaffLang): string {
  const dict = OPTION_LABELS.get(questionId);
  if (typeof value === 'string') {
    return dict?.get(value)?.[lang] ?? value;
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === 'string' ? (dict?.get(v)?.[lang] ?? v) : String(v)))
      .join(', ');
  }
  if (value === null || value === undefined) return '—';
  return String(value);
}

const QUESTION_BAR_TONES = [
  'px-meter__fill--sky',
  'px-meter__fill--emerald',
  'px-meter__fill--lavender',
  'px-meter__fill--amber',
  'px-meter__fill--sky',
  'px-meter__fill--lavender',
] as const;

const LOAD_FAILED_SENTINEL = '__SURVEY_LOAD_FAILED__';

export function SurveyTab() {
  const lang = useStaffLang();
  const tx = useStaffCopy();

  const [qualityFilter, setQualityFilter] = useState<SurveyQualityFilter>('clean');
  const [snapshot, setSnapshot] = useState<{ data: StaffSurveySummary; loadedAt: string } | null>(null);
  const summary = snapshot?.data.qualityFilter === qualityFilter ? snapshot.data : null;
  const requestId = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exportedFlash, setExportedFlash] = useState(false);

  const clearDeniedSnapshot = useCallback((err: unknown) => {
    if (!accessDenied(err)) return;
    requestId.current++;
    setSnapshot(null);
    setExpandedId(null);
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.staffSurveySummary('wave2', qualityFilter);
      if (request !== requestId.current) return;
      if (data.qualityFilter !== qualityFilter) throw new Error(LOAD_FAILED_SENTINEL);
      setSnapshot({ data, loadedAt: new Date().toISOString() });
    } catch (err) {
      if (request !== requestId.current) return;
      clearDeniedSnapshot(err);
      setError(isApiError(err) ? `${err.code}: ${err.message}` : LOAD_FAILED_SENTINEL);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [qualityFilter, clearDeniedSnapshot]);

  useEffect(() => {
    setExpandedId(null);
    setExportedFlash(false);
    void load();
  }, [load]);

  const handleSetQuality = useCallback(
    async (responseId: string, override: SurveyQualityStatus | null) => {
      if (mutatingId) return;
      setMutatingId(responseId);
      setActionError(null);
      try {
        await api.staffSetSurveyQuality(responseId, override);
        await load();
      } catch (err) {
        clearDeniedSnapshot(err);
        setActionError(
          isApiError(err)
            ? `${err.code}: ${err.message}`
            : tx('Could not update response quality.', 'Không thể cập nhật trạng thái chất lượng.'),
        );
      } finally {
        setMutatingId(null);
      }
    },
    [load, mutatingId, tx, clearDeniedSnapshot],
  );

  const breakdowns = useMemo(
    () => (summary ? computeBreakdowns(summary.recent, lang) : []),
    [summary, lang],
  );

  const fanNotes = useMemo(() => {
    if (!summary) return [];
    return summary.recent
      .map((item) => {
        const raw = item.answers.staff_note ?? item.answers.song_note ?? item.answers.song_wish;
        const text = typeof raw === 'string' ? raw.trim() : '';
        return text ? { item, text } : null;
      })
      .filter((entry): entry is { item: SurveyRecentItem; text: string } => entry !== null);
  }, [summary]);

  const maxDayTotal = useMemo(() => {
    if (!summary || summary.byDay.length === 0) return 1;
    return Math.max(1, ...summary.byDay.map((d) => d.total));
  }, [summary]);

  const detailCount = summary?.recent.length ?? 0;
  const partial = summary !== null && detailCount < summary.totalResponses;
  const handleExportCsv = () => {
    if (!summary || loading || error) return;
    const csv = buildSurveyCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
    const a = document.createElement('a');
    a.href = url;
    const scope = partial ? `-recent-${detailCount}-of-${summary.totalResponses}` : '';
    a.download = `kodomare-survey-${isStandIn ? 'demo-' : ''}${summary.version}-${qualityFilter}${scope}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportedFlash(true);
    window.setTimeout(() => setExportedFlash(false), 2000);
  };

  const total = summary?.totalResponses ?? 0;
  const authCount = summary?.signedUpResponses ?? 0;
  const anonCount = summary?.anonymousResponses ?? 0;
  const couponsCount = summary?.couponsIssued ?? 0;
  const authPct = total > 0 ? (authCount / total) * 100 : 0;
  const anonPct = total > 0 ? (anonCount / total) * 100 : 0;
  const numLocale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const qualityCounts = snapshot?.data.qualityCounts ?? null;
  const flaggedCount = qualityCounts?.flagged;
  const activeFlagSummary = useMemo(() => {
    if (!qualityCounts?.byFlag) return [];
    return FLAG_ORDER.map((flag) => ({ flag, count: qualityCounts.byFlag[flag] ?? 0 })).filter((x) => x.count > 0);
  }, [qualityCounts]);

  const errorMessage =
    error === LOAD_FAILED_SENTINEL
      ? tx('Failed to load survey telemetry', 'Không tải được dữ liệu khảo sát')
      : error;

  const header = (
    <>
      {/* Header Bar */}
      <div className="px-panel px-panel--tight px-panel--accent-lavender">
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
              <span className="px-led px-led--sky" />
              {tx('SURVEY ANALYTICS', 'THỐNG KÊ KHẢO SÁT')}
              {isStandIn && <span className="px-badge px-badge--amber">{tx('DEMO DATA', 'DỮ LIỆU MẪU')}</span>}
              {summary && (
                <HelpTip
                  underline={false}
                  en="Wave 2 is the live pre-sale fan demand survey covering attendance, ticket pricing comfort, merch interest, and song wishes for Hanoi 2027."
                  vi="Đợt 2 (Wave 2) là khảo sát nhu cầu khán giả trước khi mở bán vé: mức độ tham dự, mức giá mong muốn, merch và góp ý cho đêm diễn Hà Nội 2027."
                >
                  <span className="px-badge px-badge--lavender">{summary.version}</span>
                </HelpTip>
              )}
            </div>
            <div className="px-section-sub">
              {tx(
                'Wave 2 fan demand, pricing comfort, merch demand & song requests',
                'Khảo sát Đợt 2: nhu cầu khán giả, mức giá, merch & yêu cầu bài hát',
              )}
            </div>
          </div>

          <div className="px-toolbar">
            <span className="px-tip-pair">
              <button
                type="button"
                className="px-btn px-btn--amber"
                disabled={!detailCount || loading || !!error || !!mutatingId}
                onClick={handleExportCsv}
              >
                {exportedFlash ? tx('CSV EXPORTED!', 'ĐÃ XUẤT CSV!') : tx('EXPORT CSV', 'XUẤT CSV')}
                {!exportedFlash && summary && ` (${detailCount})`}
              </button>
              <HelpTip
                mode="cue"
                ariaLabel={tx('About CSV export', 'Giải thích Xuất CSV')}
                en="Downloads only the loaded rows for this filter, not older responses outside the sample."
                vi="Chỉ xuất các phản hồi đã tải theo bộ lọc này, không gồm phản hồi cũ ngoài mẫu."
              />
            </span>
            <button
              type="button"
              className="px-btn px-btn--ghost"
              disabled={loading || !!mutatingId}
              onClick={() => void load()}
            >
              {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>
        </div>
      </div>

      {/* Quality / Noise Filter Bar */}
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
          <div className="px-pills" role="group" aria-label={tx('Survey quality filter', 'Bộ lọc chất lượng khảo sát')}>
            <button
              type="button"
              className={`px-pill px-pill--emerald${qualityFilter === 'clean' ? ' px-pill--active' : ''}`}
              aria-pressed={qualityFilter === 'clean'}
              disabled={!!mutatingId}
              onClick={() => setQualityFilter('clean')}
            >
              {tx('CLEAN DATA', 'DỮ LIỆU SẠCH')} ({qualityCounts?.clean.toLocaleString(numLocale) ?? '—'})
            </button>
            <button
              type="button"
              className={`px-pill${qualityFilter === 'all' ? ' px-pill--active' : ''}`}
              aria-pressed={qualityFilter === 'all'}
              disabled={!!mutatingId}
              onClick={() => setQualityFilter('all')}
            >
              {tx('ALL RAW', 'TẤT CẢ THÔ')} ({qualityCounts?.total.toLocaleString(numLocale) ?? '—'})
            </button>
            <button
              type="button"
              className={`px-pill px-pill--crimson${qualityFilter === 'flagged' ? ' px-pill--active' : ''}`}
              aria-pressed={qualityFilter === 'flagged'}
              disabled={!!mutatingId}
              onClick={() => setQualityFilter('flagged')}
            >
              {tx('FLAGGED NOISE', 'NHIỄU BỊ GẮN CỜ')} ({flaggedCount?.toLocaleString(numLocale) ?? '—'})
            </button>
            <HelpTip
              mode="cue"
              ariaLabel={tx('How automatic noise filtering works', 'Giải thích bộ lọc nhiễu tự động')}
              titleEn="Automatic Survey Noise Filter"
              titleVi="Bộ lọc nhiễu khảo sát tự động"
              en="Flags likely spam or duplicate submissions without ever deleting raw data: DUPE DEVICE (2nd+ response from same browser), IP BURST (4+ from one IP cluster), TOO FAST (<8s total or 4+ rushed questions), ALL-OPTIONS MASH (ticking every choice across 2+ multi-selects), STRAIGHT-LINE (all first/last picks across 5+ questions), BUDGET MISMATCH (150k–200k ticket + 1.2M–1.5M bundle), and GIBBERISH TEXT (keyboard mash). Staff can override any row with KEEP, FLAG, or AUTO."
              vi="Tự động gắn cờ các lượt spam hoặc trùng lặp mà KHÔNG BAO GIỜ xóa dữ liệu gốc: TRÙNG THIẾT BỊ (nộp từ lần 2 trở đi trên cùng trình duyệt), XẢ CÙNG IP (4+ lượt từ cùng cụm IP), QUÁ NHANH (dưới 8 giây hoặc bấm lướt 4+ câu), TICK HẾT (chọn sạch mọi đáp án ở 2+ câu chọn nhiều), BẤM 1 HÀNG (chọn thẳng 1 vị trí suốt 5+ câu), LỆCH NGÂN SÁCH (vé 150k–200k nhưng chọn gói quà 1.2M–1.5M) và CHỮ RÁC (gõ bừa bàn phím). Nhân sự luôn có thể ghi đè từng dòng bằng GIỮ LẠI, GẮN CỜ hoặc TỰ ĐỘNG."
            />
          </div>

          <span className={error ? 'px-amber' : 'px-dim'} role="status">
            {summary && snapshot
              ? tx(`${error ? 'Stale · ' : ''}Loaded ${formatDateTime(snapshot.loadedAt, lang)} VN`,
                `${error ? 'Dữ liệu cũ · ' : ''}Đã tải ${formatDateTime(snapshot.loadedAt, lang)} giờ VN`)
              : loading ? tx('Loading responses…', 'Đang tải phản hồi…') : '—'}
          </span>
        </div>

        {summary && (
          <div className={partial ? 'px-section-sub px-amber' : 'px-section-sub'}>
            {partial
              ? tx(`Partial sample: answers, notes and CSV cover the latest ${detailCount} of ${total} matching responses. Daily totals cover all ${total}.`,
                `Mẫu chưa đầy đủ: câu trả lời, lời nhắn và CSV chỉ gồm ${detailCount} / ${total} phản hồi mới nhất theo bộ lọc. Tổng theo ngày tính đủ ${total} phản hồi.`)
              : tx(`All ${total} matching responses loaded.`, `Đã tải đủ ${total} phản hồi theo bộ lọc.`)}
          </div>
        )}

        {summary && qualityFilter === 'clean' && flaggedCount !== undefined && flaggedCount > 0 && (
          <div
            style={{
              marginTop: '10px',
              paddingTop: '10px',
              borderTop: '1px solid var(--px-divider)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="px-dim">
                {lang === 'vi'
                  ? `Ẩn ${flaggedCount} phản hồi bị gắn cờ. Số cờ tự động có thể trùng nhau và gồm cả phản hồi đã được giữ lại.`
                  : `${flaggedCount} flagged responses hidden. Automatic flags can overlap and include manually kept responses.`}
              </span>
              {activeFlagSummary.map(({ flag, count }) => {
                const meta = FLAG_META[flag];
                return (
                  <HelpTip key={flag} underline={false} en={meta.descEn()} vi={meta.descVi()}>
                    <span className={`px-badge px-badge--${meta.tone} px-badge--num`}>
                      {tx(meta.shortEn, meta.shortVi)} ×{count}
                    </span>
                  </HelpTip>
                );
              })}
            </div>
            <button
              type="button"
              className="px-btn px-btn--sm px-btn--ghost"
              disabled={!!mutatingId}
              onClick={() => setQualityFilter('flagged')}
            >
              {tx('INSPECT NOISE →', 'KIỂM TRA NHIỄU →')}
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{actionError}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => setActionError(null)}>
            {tx('DISMISS', 'ĐÓNG')}
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{errorMessage}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void load()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
      )}
    </>
  );

  if (!summary) return header;

  return (
    <>
      {header}
      {qualityFilter === 'clean' && <DateFit summary={summary} />}

      {/* Top 5 KPI Summary Row */}
      <div className="px-kpi-grid">
        <div className="px-kpi px-kpi--lavender">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Total completed Wave 2 survey submissions across both signed-in accounts and anonymous respondents."
              vi="Tổng số lượt nộp khảo sát Đợt 2 đã hoàn thành, tính cả người đăng nhập và người trả lời ẩn danh."
            >
              {tx('TOTAL RESPONSES', 'TỔNG PHẢN HỒI')}
            </HelpTip>
          </div>
          <div className="px-kpi__val">{total.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>
              {tx(`${detailCount} loaded in detail`, `Đã tải chi tiết ${detailCount} phản hồi`)}
            </span>
          </div>
        </div>

        <div className="px-kpi px-kpi--sky">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Respondents who signed in with Google, Discord, Facebook, or email. Only signed-in fans receive the account-bound 10% ticket discount and personal /r/ referral link."
              vi="Khán giả đã đăng nhập khi làm khảo sát. Chỉ tài khoản đã đăng nhập mới nhận được ưu đãi giảm 10% gắn tài khoản và link giới thiệu /r/."
            >
              {tx('SIGNED UP', 'ĐÃ ĐĂNG NHẬP')}
            </HelpTip>
          </div>
          <div className="px-kpi__val px-sky">{authCount.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>{tx('Linked to account', 'Đã gắn tài khoản')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--amber">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Respondents who completed the survey without signing in. Their answers still count toward all charts, but no ticket discount or referral link is issued."
              vi="Khán giả làm khảo sát mà không đăng nhập. Câu trả lời vẫn được tính vào biểu đồ thống kê, nhưng không nhận ưu đãi giảm giá hay link giới thiệu."
            >
              {tx('ANONYMOUS', 'ẨN DANH')}
            </HelpTip>
          </div>
          <div className="px-kpi__val">{anonCount.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>{tx('No login / discount skipped', 'Không đăng nhập / bỏ qua ưu đãi')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--emerald">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Percentage of survey finishers who signed in with an account (Signed Up ÷ Total Responses)."
              vi="Tỷ lệ người hoàn thành khảo sát có đăng nhập tài khoản (Đã đăng nhập ÷ Tổng phản hồi)."
            >
              {tx('SIGNED-UP SHARE %', 'TỶ LỆ ĐĂNG NHẬP %')}
            </HelpTip>
          </div>
          <div className="px-kpi__val px-emerald">
            {percentage(authCount, total)}
          </div>
          <div className="px-kpi__sub">
            <span>{tx('Signed-up ratio', 'Tỷ lệ có tài khoản')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--lavender">
          <div className="px-kpi__label">
            <HelpTip
              cue
              en="Account-bound discounts unlocked by signed-in Wave 2 finishers (10% base off, growing +5% per referred friend up to 25% max)."
              vi="Số ưu đãi gắn tài khoản đã cấp cho khán giả đăng nhập làm xong Đợt 2 (mức nền 10%, tăng +5% mỗi bạn bè giới thiệu tới tối đa 25%)."
            >
              {tx('COUPONS ISSUED', 'ƯU ĐÃI ĐÃ PHÁT')}
            </HelpTip>
          </div>
          <div className="px-kpi__val px-lavender">
            {couponsCount.toLocaleString(numLocale)}
          </div>
          <div className="px-kpi__sub">
            <span>
              {isStandIn ? tx('Demo · filtered', 'Mẫu · đã lọc') : tx('All quality groups', 'Mọi nhóm chất lượng')}
            </span>
          </div>
        </div>
      </div>

      {/* Auth vs Anon Stacked Meter + Daily Mini Bar Chart */}
      <div className="px-grid-2 px-survey-totals">
        <div className="px-panel">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">{tx('SIGNED-UP VS ANONYMOUS', 'ĐÃ ĐĂNG NHẬP VS ẨN DANH')}</div>
              <div className="px-section-sub">
                {tx('Account status for this filter', 'Trạng thái tài khoản theo bộ lọc')}
              </div>
            </div>
            <span className="px-badge px-badge--sky px-badge--num">
              {percentage(authCount, total)} {tx('SIGNED UP', 'CÓ TK')}
            </span>
          </div>

          <div
            className="px-meter px-meter--lg"
            aria-label={tx('Signed up vs anonymous ratio', 'Tỷ lệ đã đăng nhập so với ẩn danh')}
          >
            {authPct > 0 && (
              <div
                className="px-meter__fill px-meter__fill--sky"
                style={{ width: `${authPct}%` }}
                title={
                  lang === 'vi'
                    ? `Đã đăng nhập: ${authCount} (${authPct.toFixed(1)}%)`
                    : `Signed-Up: ${authCount} (${authPct.toFixed(1)}%)`
                }
              />
            )}
            {anonPct > 0 && (
              <div
                className="px-meter__fill px-meter__fill--muted"
                style={{ width: `${anonPct}%` }}
                title={
                  lang === 'vi'
                    ? `Ẩn danh: ${anonCount} (${anonPct.toFixed(1)}%)`
                    : `Anonymous: ${anonCount} (${anonPct.toFixed(1)}%)`
                }
              />
            )}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              marginTop: '12px',
              fontSize: '12px',
            }}
          >
            <span className="px-sky">
              ■ {tx('SIGNED UP', 'ĐÃ ĐĂNG NHẬP')}: <strong>{authCount}</strong> ({percentage(authCount, total)})
            </span>
            <span className="px-dim">
              ■ {tx('ANONYMOUS', 'ẨN DANH')}: <strong>{anonCount}</strong> ({percentage(anonCount, total)})
            </span>
          </div>
        </div>

        <div className="px-panel">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">
                <HelpTip
                  cue
                  en="Daily survey volume stacked by Signed-up (sky blue) and Anonymous (slate) responses so you can spot post spikes."
                  vi="Số lượt hoàn thành khảo sát mỗi ngày, xếp chồng giữa Có tài khoản (xanh dương) và Ẩn danh (xám) để thấy ngay ngày nào bài đăng bùng nổ."
                >
                  {tx('DAILY RESPONSES', 'PHẢN HỒI THEO NGÀY')}
                </HelpTip>
              </div>
              <div className="px-section-sub">
                {tx('Stacked by Signed-up (sky) + Anon (slate)', 'Xếp chồng: Có TK (xanh dương) + Ẩn danh (xám)')}
              </div>
            </div>
            <span className="px-badge px-badge--muted px-badge--num">
              {summary.byDay.length} {tx('ACTIVE DAYS', 'NGÀY CÓ PHẢN HỒI')}
            </span>
          </div>

          {summary.byDay.length === 0 ? (
            <div className="px-empty">{tx('No daily buckets yet.', 'Chưa có dữ liệu theo ngày.')}</div>
          ) : (
            <div
              className="px-bar-chart"
              role="img"
              aria-label={tx('Daily survey response counts', 'Số lượt phản hồi khảo sát theo ngày')}
            >
              {summary.byDay.map((day) => {
                const totalHeight = Math.max(1, Math.round((day.total / maxDayTotal) * 78));
                const authHeight = day.total > 0 ? Math.round((day.auth / day.total) * totalHeight) : 0;
                const anonHeight = Math.max(0, totalHeight - authHeight);
                return (
                  <div
                    key={day.date}
                    className="px-bar-col"
                    title={
                      lang === 'vi'
                        ? `${day.date}: tổng ${day.total} (${day.auth} có TK, ${day.anon} ẩn danh)`
                        : `${day.date}: ${day.total} total (${day.auth} auth, ${day.anon} anon)`
                    }
                  >
                    <span className="px-bar-col__num">{day.total}</span>
                    <div className="px-bar-col__stack" style={{ height: `${totalHeight}px` }}>
                      {anonHeight > 0 && <div className="px-bar-col__anon" style={{ height: `${anonHeight}px` }} />}
                      {authHeight > 0 && <div className="px-bar-col__auth" style={{ height: `${authHeight}px` }} />}
                    </div>
                    <span className="px-bar-col__date">{formatShortDay(day.date)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Wave 2 Answer Breakdown Cards */}
      <div className="px-panel">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <HelpTip
                cue
                en="Percentages are branch-aware: each question divides only by fans who actually reached that branch (so remote fans do not dilute Hanoi pricing answers)."
                vi="Tỷ lệ phần trăm tính theo nhánh câu hỏi: mỗi câu chỉ chia cho đúng số người đã trả lời nhánh đó (khách ở xa không làm loãng câu hỏi giá vé tại Hà Nội)."
              >
                {tx('WAVE 2 ANSWER BREAKDOWN', 'PHÂN TÍCH CÂU TRẢ LỜI ĐỢT 2')}
              </HelpTip>
            </div>
            <div className={partial ? 'px-section-sub px-amber' : 'px-section-sub'}>
              {tx(`Latest ${detailCount} of ${total} · Each base counts valid answers on that branch, once per response.`,
                `${detailCount} / ${total} phản hồi mới nhất · Mỗi câu chỉ tính phản hồi có đáp án hợp lệ ở đúng nhánh, không đếm trùng.`)}
            </div>
          </div>
        </div>

        {!detailCount ? (
          <div className="px-empty">{tx('No answers loaded for this filter.', 'Chưa tải được câu trả lời theo bộ lọc này.')}</div>
        ) : (
          <div className="px-grid-cards px-survey-breakdowns">
            {breakdowns.map((b, idx) => {
              const barTone = QUESTION_BAR_TONES[idx % QUESTION_BAR_TONES.length] ?? 'px-meter__fill--sky';
              return (
                <div
                  key={b.question.id}
                  className="px-panel px-panel--tight"
                  style={{ background: 'var(--px-well)' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '10px',
                      marginBottom: '14px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, lineHeight: 1.42, color: 'var(--px-text)' }}>
                        {b.question.prompt[lang]}
                      </div>
                      <div className="px-muted" style={{ fontSize: '11px', marginTop: '4px', fontWeight: 600 }}>
                        {b.question.kind === 'multi' ? (
                          <HelpTip
                            en="Multi-select question: each fan can pick several options, so option percentages can add up to more than 100%."
                            vi="Câu chọn nhiều: mỗi người có thể tick nhiều đáp án nên tổng phần trăm các dòng có thể vượt quá 100%."
                          >
                            {tx('MULTI-SELECT (% OF RESPONDENTS)', 'CHỌN NHIỀU (% NGƯỜI TRẢ LỜI)')}
                          </HelpTip>
                        ) : (
                          <HelpTip
                            en="Single-choice question: each respondent chooses exactly one option, so percentages add up to 100%."
                            vi="Câu chọn một: mỗi người chỉ chọn 1 đáp án duy nhất nên tổng các dòng bằng 100%."
                          >
                            {tx('SINGLE CHOICE', 'CHỌN MỘT')}
                          </HelpTip>
                        )}
                      </div>
                    </div>
                    <HelpTip
                      underline={false}
                      en={`Sample size: ${b.answeredCount} respondents answered this specific question.`}
                      vi={`Cỡ mẫu: có đúng ${b.answeredCount} khán giả đã trả lời câu hỏi này.`}
                    >
                      <span className="px-badge px-badge--muted px-badge--num">n={b.answeredCount}</span>
                    </HelpTip>
                  </div>

                  <div className="px-breakdown-list">
                    {b.rows.map((r) => (
                      <div key={r.value} className="px-breakdown-row">
                        <div className="px-breakdown-row__meta">
                          <span>{r.label}</span>
                          <span className="px-breakdown-row__counts">
                            <strong style={{ color: 'var(--px-text)' }}>{r.count}</strong> ({b.answeredCount ? `${r.pct.toFixed(0)}%` : '—'})
                          </span>
                        </div>
                        <div className="px-meter">
                          <div className={`px-meter__fill ${barTone}`} style={{ width: `${Math.min(100, r.pct)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Free-Text Staff Notes & Fan Suggestions Highlight */}
      <div className="px-panel px-panel--accent-amber">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <HelpTip
                cue
                en="Optional free-text notes and suggestions fans wrote directly to the organizers at the end of Wave 2 (plus any earlier song requests)."
                vi="Lời nhắn và góp ý tự do khán giả viết gửi trực tiếp cho BTC ở cuối khảo sát Đợt 2 (kèm các yêu cầu bài hát từ đợt trước nếu có)."
              >
                {tx('FAN NOTES & SUGGESTIONS', 'LỜI NHẮN & GÓP Ý TỪ KHÁN GIẢ')}
              </HelpTip>
              <span className="px-count">({fanNotes.length})</span>
            </div>
            <div className="px-section-sub">
              {tx(
                'Optional messages & requests left by fans at the end of the survey',
                'Lời nhắn và góp ý không bắt buộc khán giả để lại ở cuối bài khảo sát',
              )}
            </div>
          </div>
        </div>

        {fanNotes.length === 0 ? (
          <div className="px-empty">
            {tx('No notes in the loaded sample.', 'Không có lời nhắn trong mẫu đã tải.')}
          </div>
        ) : (
          <div className="px-quotes-grid px-survey-notes">
            {fanNotes.map(({ item, text }) => (
              <div key={item.id} className="px-quote">
                <div className="px-quote__text">“{text}”</div>
                <div className="px-quote__meta">
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className={`px-badge ${item.authenticated ? 'px-badge--sky' : 'px-badge--muted'}`}>
                      {item.authenticated ? tx('AUTH', 'CÓ TK') : tx('ANON', 'ẨN DANH')}
                    </span>
                    {item.linkCode && <span className="px-sky px-code">/p/{item.linkCode}</span>}
                    {item.referrerCode && <span className="px-lavender px-code">/r/{item.referrerCode}</span>}
                    {item.couponCode && <span className="px-lavender px-code">{item.couponCode}</span>}
                  </div>
                  <span>{formatDateTime(item.createdAt, lang)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Responses Feed */}
      <div className="px-panel">
        <div className="px-section-head">
          <div>
            <div className="px-section-title">
              <span>{tx('RECENT RESPONSES', 'PHẢN HỒI GẦN ĐÂY')}</span>
              <span className="px-count">({detailCount} / {total})</span>
            </div>
            <div className="px-section-sub">
              {tx('Click any row to inspect full Q&A answers', 'Nhấn XEM ở từng dòng để xem đầy đủ câu trả lời')}
            </div>
          </div>
        </div>

        {detailCount === 0 ? (
          <div className="px-empty">
            {tx('No responses loaded for this filter.', 'Chưa có phản hồi đã tải theo bộ lọc này.')}
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th>{tx('Submitted', 'Thời điểm')}</th>
                  <th>
                    <HelpTip
                      en="Active reading/answering duration across all questions (pauses while tab is hidden). Crimson highlights suspiciously fast completions (<8s or 4+ rushed answers); '—' means legacy pre-telemetry response."
                      vi="Thời lượng đọc và trả lời thực tế (tự tạm dừng khi chuyển tab). Màu đỏ cảnh báo hoàn thành quá nhanh (<8 giây hoặc lướt 4+ câu); '—' là phản hồi cũ trước khi bật đo thời lượng."
                    >
                      {tx('Time', 'Thời lượng')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Automatic data-quality classification. Hover or tap any flag badge for exact reason. Staff can override any response with KEEP, FLAG, or AUTO."
                      vi="Phân loại chất lượng dữ liệu tự động. Di chuột hoặc chạm vào từng nhãn cờ để xem lý do chi tiết. Nhân sự có thể ghi đè bất kỳ dòng nào bằng GIỮ LẠI, GẮN CỜ hoặc TỰ ĐỘNG."
                    >
                      {tx('Quality', 'Chất lượng')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="SIGNED IN (AUTH) means the fan linked an account and earned the ticket discount; ANON means they answered without signing in."
                      vi="CÓ TK nghĩa là khán giả đã đăng nhập và nhận ưu đãi giảm giá vé; ẨN DANH là trả lời không cần tài khoản."
                    >
                      {tx('Status', 'Trạng thái')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="How this fan reached the survey: /p/<code> for staff promo links, /r/<code> for personal friend invite links (with whether the extra +5% counted or why it was blocked), or 'direct' when neither was attached."
                      vi="Cách khán giả vào khảo sát: /p/<code> là link bài đăng của BTC, /r/<code> là link mời cá nhân từ bạn bè (kèm lý do đã cộng +5% hay bị chặn), còn 'trực tiếp' là không gắn link nào."
                    >
                      {tx('Source / Link Code', 'Nguồn / Link')}
                    </HelpTip>
                  </th>
                  <th>
                    <HelpTip
                      en="Discount code attached to this response when the fan finished while signed in (blank for anonymous responses)."
                      vi="Mã giảm giá được gắn cho phản hồi này khi khán giả hoàn thành lúc đã đăng nhập (trống với lượt ẩn danh)."
                    >
                      {tx('Coupon', 'Ưu đãi')}
                    </HelpTip>
                  </th>
                  <th>{tx('Summary', 'Tóm tắt')}</th>
                  <th>{tx('Actions', 'Thao tác')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.recent.map((row) => {
                  const isOpen = expandedId === row.id;
                  const isMutating = mutatingId === row.id;
                  const qStatus: SurveyQualityStatus = row.qualityStatus ?? 'clean';
                  const qOverride = row.qualityOverride ?? null;
                  const qFlags = row.qualityFlags ?? [];
                  const isTooFast = qFlags.includes('too_fast');
                  const locationStr = formatAnswerHuman('location', row.answers.location, lang);
                  const priceStr = row.answers.price_comfort
                    ? formatAnswerHuman('price_comfort', row.answers.price_comfort, lang)
                    : row.answers.remote_note
                      ? formatAnswerHuman('remote_note', row.answers.remote_note, lang)
                      : '—';
                  return (
                    <Fragment key={row.id}>
                      <tr>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(row.createdAt, lang)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span
                            className={`px-mono ${isTooFast ? 'px-crimson' : 'px-dim'}`}
                            style={{ fontWeight: isTooFast ? 700 : 500 }}
                          >
                            {formatDurationSec(row.durationMs)}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            {qStatus === 'clean' ? (
                              qOverride === 'clean' ? (
                                <HelpTip
                                  underline={false}
                                  en={
                                    qFlags.length > 0
                                      ? `Manually marked CLEAN by staff (overriding auto flags: ${qFlags.join(', ')}).`
                                      : 'Manually marked CLEAN by staff.'
                                  }
                                  vi={
                                    qFlags.length > 0
                                      ? `Nhân sự đã duyệt THỦ CÔNG là SẠCH (bỏ qua cờ tự động: ${qFlags.join(', ')}).`
                                      : 'Nhân sự đã duyệt THỦ CÔNG là SẠCH.'
                                  }
                                >
                                  <span className="px-badge px-badge--emerald">
                                    {tx('CLEAN (MANUAL)', 'SẠCH (THỦ CÔNG)')}
                                  </span>
                                </HelpTip>
                              ) : (
                                <span className="px-badge px-badge--emerald">{tx('CLEAN', 'SẠCH')}</span>
                              )
                            ) : qFlags.length > 0 ? (
                              qFlags.map((flag) => {
                                const meta = FLAG_META[flag];
                                return (
                                  <HelpTip
                                    key={flag}
                                    underline={false}
                                    en={meta.descEn(row)}
                                    vi={meta.descVi(row)}
                                  >
                                    <span className={`px-badge px-badge--${meta.tone}`}>
                                      {tx(meta.shortEn, meta.shortVi)}
                                    </span>
                                  </HelpTip>
                                );
                              })
                            ) : (
                              <HelpTip
                                underline={false}
                                en="Manually flagged as noise by staff (no automatic heuristics fired)."
                                vi="Nhân sự đã gắn cờ NHIỄU thủ công (không có quy tắc tự động nào kích hoạt)."
                              >
                                <span className="px-badge px-badge--crimson">
                                  {tx('FLAGGED (MANUAL)', 'NHIỄU (THỦ CÔNG)')}
                                </span>
                              </HelpTip>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className={`px-badge ${row.authenticated ? 'px-badge--sky' : 'px-badge--muted'}`}>
                              {row.authenticated ? tx('AUTH', 'CÓ TK') : tx('ANON', 'ẨN DANH')}
                            </span>
                            {row.userEmail && <span className="px-dim">{row.userEmail}</span>}
                          </div>
                        </td>
                        <td>
                          {row.linkCode || row.referrerCode ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              {row.linkCode && <span className="px-link-code">/p/{row.linkCode}</span>}
                              {row.referrerCode && (
                                <HelpTip
                                  underline={false}
                                  en={
                                    row.referrerEmail
                                      ? `Personal friend invite link owned by ${row.referrerEmail}.`
                                      : 'Personal friend invite link (/r/).'
                                  }
                                  vi={
                                    row.referrerEmail
                                      ? `Link mời bạn bè của tài khoản ${row.referrerEmail}.`
                                      : 'Link mời bạn bè (/r/).'
                                  }
                                >
                                  <span className="px-badge px-badge--lavender px-badge--code">/r/{row.referrerCode}</span>
                                </HelpTip>
                              )}
                              {row.referralCreditStatus && (
                                <HelpTip
                                  underline={false}
                                  en={
                                    row.referrerEmail
                                      ? `${REF_STATUS_META[row.referralCreditStatus].descEn} (Inviter: ${row.referrerEmail})`
                                      : REF_STATUS_META[row.referralCreditStatus].descEn
                                  }
                                  vi={
                                    row.referrerEmail
                                      ? `${REF_STATUS_META[row.referralCreditStatus].descVi} (Người mời: ${row.referrerEmail})`
                                      : REF_STATUS_META[row.referralCreditStatus].descVi
                                  }
                                >
                                  <span className={`px-badge px-badge--${REF_STATUS_META[row.referralCreditStatus].tone}`}>
                                    {tx(
                                      REF_STATUS_META[row.referralCreditStatus].shortEn,
                                      REF_STATUS_META[row.referralCreditStatus].shortVi,
                                    )}
                                  </span>
                                </HelpTip>
                              )}
                              {row.referralSameIp && (
                                <HelpTip
                                  underline={false}
                                  en="Submitted from the same Wi-Fi / internet connection as the inviter. Same Wi-Fi alone does not block credit — only same phone/browser does."
                                  vi="Gửi từ cùng Wi-Fi / mạng internet với người mời. Riêng cùng mạng không tự chặn thưởng — chỉ chặn khi trùng điện thoại hoặc trình duyệt."
                                >
                                  <span className="px-badge px-badge--amber">{tx('SAME WI-FI', 'CÙNG MẠNG')}</span>
                                </HelpTip>
                              )}
                            </div>
                          ) : (
                            <span className="px-muted">{tx('direct', 'trực tiếp')}</span>
                          )}
                        </td>
                        <td>
                          {row.couponCode ? (
                            <span className="px-badge px-badge--lavender px-badge--code">{row.couponCode}</span>
                          ) : (
                            <span className="px-muted">—</span>
                          )}
                        </td>
                        <td className="px-dim">
                          {locationStr} · {priceStr}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {qStatus === 'flagged' ? (
                              <button
                                type="button"
                                className="px-btn px-btn--sm px-btn--emerald"
                                disabled={isMutating}
                                onClick={() => void handleSetQuality(row.id, 'clean')}
                              >
                                {isMutating ? '…' : tx('KEEP', 'GIỮ LẠI')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="px-btn px-btn--sm px-btn--crimson"
                                disabled={isMutating}
                                onClick={() => void handleSetQuality(row.id, 'flagged')}
                              >
                                {isMutating ? '…' : tx('FLAG', 'GẮN CỜ')}
                              </button>
                            )}
                            {qOverride !== null && (
                              <button
                                type="button"
                                className="px-btn px-btn--sm px-btn--ghost"
                                disabled={isMutating}
                                title={tx('Reset to automatic detection', 'Khôi phục phân loại tự động')}
                                onClick={() => void handleSetQuality(row.id, null)}
                              >
                                {tx('AUTO', 'TỰ ĐỘNG')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="px-btn px-btn--sm px-btn--ghost"
                              onClick={() => setExpandedId(isOpen ? null : row.id)}
                            >
                              {isOpen ? tx('HIDE', 'ẨN') : tx('VIEW', 'XEM')}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={8} style={{ background: 'var(--px-well)', padding: '12px 14px' }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                flexWrap: 'wrap',
                                paddingBottom: '10px',
                                marginBottom: '10px',
                                borderBottom: '1px solid var(--px-divider)',
                                fontSize: '12px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                <span className="px-dim">
                                  {tx('Duration:', 'Thời lượng:')}{' '}
                                  <strong className={isTooFast ? 'px-crimson px-mono' : 'px-mono'} style={{ color: isTooFast ? undefined : 'var(--px-text)' }}>
                                    {formatDurationSec(row.durationMs)}
                                  </strong>
                                </span>
                                <span className="px-dim">
                                  {tx('Fast Qs:', 'Câu nhanh:')}{' '}
                                  <strong className="px-mono" style={{ color: 'var(--px-text)' }}>
                                    {row.fastQuestionCount ?? 0}
                                  </strong>
                                </span>
                                <span className="px-dim">
                                  {tx('Nudges:', 'Nhắc đọc:')}{' '}
                                  <strong className="px-mono" style={{ color: 'var(--px-text)' }}>
                                    {row.nudgeShownCount ?? 0}
                                  </strong>
                                </span>
                                <span className="px-dim">
                                  {tx('Device count:', 'Số lượt/thiết bị:')}{' '}
                                  <strong className="px-mono" style={{ color: 'var(--px-text)' }}>
                                    {row.deviceResponseCount ?? 1}
                                  </strong>
                                </span>
                                <span className="px-dim">
                                  {tx('IP cluster:', 'Cụm IP:')}{' '}
                                  <strong className="px-mono" style={{ color: 'var(--px-text)' }}>
                                    {row.ipClusterCount ?? 1}
                                  </strong>
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                {qStatus === 'flagged' ? (
                                  <button
                                    type="button"
                                    className="px-btn px-btn--sm px-btn--emerald"
                                    disabled={isMutating}
                                    onClick={() => void handleSetQuality(row.id, 'clean')}
                                  >
                                    {tx('MARK CLEAN', 'ĐÁNH DẤU SẠCH')}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="px-btn px-btn--sm px-btn--crimson"
                                    disabled={isMutating}
                                    onClick={() => void handleSetQuality(row.id, 'flagged')}
                                  >
                                    {tx('MARK NOISE', 'ĐÁNH DẤU NHIỄU')}
                                  </button>
                                )}
                                {qOverride !== null && (
                                  <button
                                    type="button"
                                    className="px-btn px-btn--sm px-btn--ghost"
                                    disabled={isMutating}
                                    onClick={() => void handleSetQuality(row.id, null)}
                                  >
                                    {tx('RESET AUTO', 'VỀ TỰ ĐỘNG')}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                                gap: '10px',
                              }}
                            >
                              {SURVEY_QUESTIONS.map((q) => {
                                const val = row.answers[q.id];
                                if (val === undefined || val === null || val === '') return null;
                                const otherRaw = q.options?.some((o) => o.otherText)
                                  ? row.answers[otherAnswerKey(q.id)]
                                  : undefined;
                                const otherText =
                                  typeof otherRaw === 'string' && otherRaw.trim() ? otherRaw.trim() : null;
                                return (
                                  <div
                                    key={q.id}
                                    style={{
                                      border: '1px solid var(--px-divider)',
                                      background: 'var(--px-surface)',
                                      padding: '8px 10px',
                                    }}
                                  >
                                    <div className="px-muted px-mono" style={{ fontSize: '10.5px' }} title={q.prompt[lang]}>
                                      {q.id}
                                    </div>
                                    <div style={{ marginTop: '4px', color: 'var(--px-text)' }}>
                                      {formatAnswerHuman(q.id, val, lang)}
                                      {otherText ? ` — ${otherText}` : ''}
                                    </div>
                                  </div>
                                );
                              })}
                              {(['song_note', 'song_wish'] as const).map((legacyKey) => {
                                const val = row.answers[legacyKey];
                                if (typeof val !== 'string' || !val.trim()) return null;
                                return (
                                  <div
                                    key={legacyKey}
                                    style={{
                                      border: '1px solid var(--px-divider)',
                                      background: 'var(--px-surface)',
                                      padding: '8px 10px',
                                    }}
                                  >
                                    <div className="px-muted px-mono" style={{ fontSize: '10.5px' }}>
                                      {legacyKey} ({tx('legacy', 'cũ')})
                                    </div>
                                    <div style={{ marginTop: '4px', color: 'var(--px-text)' }}>{val.trim()}</div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
