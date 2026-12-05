import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api, isApiError, type StaffSurveySummary, type SurveyRecentItem } from '../api';
import { SURVEY_QUESTIONS, otherAnswerKey, type SurveyQuestion } from '../survey/questions';
import { staffLocale, useStaffCopy, useStaffLang, type StaffLang } from './i18n';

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
  const headers = ['id', 'createdAt', 'authenticated', 'userEmail', 'linkCode', 'couponCode', ...qIds];
  const lines = [headers.map(csvEscape).join(',')];

  for (const row of summary.recent) {
    const base = [
      row.id,
      row.createdAt,
      row.authenticated ? 'true' : 'false',
      row.userEmail ?? '',
      row.linkCode ?? '',
      row.couponCode ?? '',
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
    const counts = new Map<string, number>();
    for (const opt of question.options ?? []) {
      counts.set(opt.value, 0);
    }

    let answeredCount = 0;

    for (const item of recent) {
      const val = item.answers[question.id];
      if (question.kind === 'single') {
        if (typeof val === 'string' && val.trim() !== '') {
          answeredCount += 1;
          counts.set(val, (counts.get(val) ?? 0) + 1);
        }
      } else if (question.kind === 'multi') {
        if (Array.isArray(val) && val.length > 0) {
          answeredCount += 1;
          for (const entry of val) {
            if (typeof entry === 'string' && entry.trim() !== '') {
              counts.set(entry, (counts.get(entry) ?? 0) + 1);
            }
          }
        }
      }
    }

    const knownKeys = new Set((question.options ?? []).map((o) => o.value));
    const rows = (question.options ?? []).map((opt) => {
      const count = counts.get(opt.value) ?? 0;
      const pct = answeredCount > 0 ? (count / answeredCount) * 100 : 0;
      return { value: opt.value, label: opt.label[lang], count, pct };
    });

    // Include any unexpected extra values gracefully
    for (const [val, count] of counts.entries()) {
      if (!knownKeys.has(val) && count > 0) {
        const pct = answeredCount > 0 ? (count / answeredCount) * 100 : 0;
        rows.push({ value: val, label: val, count, pct });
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

  const [summary, setSummary] = useState<StaffSurveySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exportedFlash, setExportedFlash] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.staffSurveySummary();
      setSummary(data);
    } catch (err) {
      setError(isApiError(err) ? `${err.code}: ${err.message}` : LOAD_FAILED_SENTINEL);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  const handleExportCsv = () => {
    if (!summary) return;
    const csv = buildSurveyCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kodomare-survey-${summary.version}-${stamp}.csv`;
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
  const errorMessage =
    error === LOAD_FAILED_SENTINEL
      ? tx('Failed to load survey telemetry', 'Không tải được dữ liệu khảo sát')
      : error;

  return (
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
              {summary && <span className="px-badge px-badge--lavender">{summary.version}</span>}
            </div>
            <div className="px-section-sub">
              {tx(
                'Wave 2 fan demand, pricing comfort, merch demand & song requests',
                'Khảo sát Đợt 2: nhu cầu khán giả, mức giá, merch & yêu cầu bài hát',
              )}
            </div>
          </div>

          <div className="px-toolbar">
            <button
              type="button"
              className="px-btn px-btn--amber"
              disabled={!summary || summary.recent.length === 0}
              onClick={handleExportCsv}
            >
              {exportedFlash ? tx('CSV EXPORTED!', 'ĐÃ XUẤT CSV!') : tx('EXPORT CSV', 'XUẤT CSV')}
            </button>
            <button
              type="button"
              className="px-btn px-btn--ghost"
              disabled={loading}
              onClick={() => void load()}
            >
              {loading ? tx('LOADING…', 'ĐANG TẢI…') : tx('REFRESH', 'LÀM MỚI')}
            </button>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="px-alert px-alert--crimson" role="alert">
          <span>{errorMessage}</span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void load()}>
            {tx('RETRY', 'THỬ LẠI')}
          </button>
        </div>
      )}

      {/* Top 5 KPI Summary Row */}
      <div className="px-kpi-grid">
        <div className="px-kpi px-kpi--lavender">
          <div className="px-kpi__label">{tx('TOTAL RESPONSES', 'TỔNG PHẢN HỒI')}</div>
          <div className="px-kpi__val">{loading && !summary ? '…' : total.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>
              {summary
                ? lang === 'vi'
                  ? `Đã tải chi tiết ${summary.recent.length} phản hồi`
                  : `${summary.recent.length} loaded in detail`
                : '—'}
            </span>
          </div>
        </div>

        <div className="px-kpi px-kpi--sky">
          <div className="px-kpi__label">{tx('SIGNED-UP (AUTH)', 'ĐÃ ĐĂNG NHẬP')}</div>
          <div className="px-kpi__val px-sky">{loading && !summary ? '…' : authCount.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>{tx('Linked to account', 'Đã gắn tài khoản')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--amber">
          <div className="px-kpi__label">{tx('ANONYMOUS', 'ẨN DANH')}</div>
          <div className="px-kpi__val">{loading && !summary ? '…' : anonCount.toLocaleString(numLocale)}</div>
          <div className="px-kpi__sub">
            <span>{tx('No login / coupon skipped', 'Không đăng nhập / bỏ qua mã giảm giá')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--emerald">
          <div className="px-kpi__label">{tx('AUTH SHARE %', 'TỶ LỆ ĐĂNG NHẬP %')}</div>
          <div className="px-kpi__val px-emerald">
            {loading && !summary ? '…' : `${authPct.toFixed(1)}%`}
          </div>
          <div className="px-kpi__sub">
            <span>{tx('Signed-up ratio', 'Tỷ lệ có tài khoản')}</span>
          </div>
        </div>

        <div className="px-kpi px-kpi--lavender">
          <div className="px-kpi__label">{tx('COUPONS ISSUED', 'MÃ GIẢM GIÁ ĐÃ PHÁT')}</div>
          <div className="px-kpi__val px-lavender">
            {loading && !summary ? '…' : couponsCount.toLocaleString(numLocale)}
          </div>
          <div className="px-kpi__sub">
            <span>
              {authCount > 0
                ? lang === 'vi'
                  ? `${((couponsCount / authCount) * 100).toFixed(0)}% người đã đăng nhập`
                  : `${((couponsCount / authCount) * 100).toFixed(0)}% of auth users`
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Auth vs Anon Stacked Meter + Daily Mini Bar Chart */}
      <div className="px-grid-2">
        <div className="px-panel">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">{tx('SIGNED-UP VS ANONYMOUS', 'ĐÃ ĐĂNG NHẬP VS ẨN DANH')}</div>
              <div className="px-section-sub">
                {tx('Account conversion inside the survey funnel', 'Tỷ lệ tạo tài khoản trong phễu khảo sát')}
              </div>
            </div>
            <span className="px-badge px-badge--sky px-badge--num">
              {authPct.toFixed(1)}% {tx('AUTH', 'CÓ TK')}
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
              ■ {tx('AUTH', 'CÓ TK')}: <strong>{authCount}</strong> ({authPct.toFixed(1)}%)
            </span>
            <span className="px-dim">
              ■ {tx('ANON', 'ẨN DANH')}: <strong>{anonCount}</strong> ({anonPct.toFixed(1)}%)
            </span>
            <span className="px-lavender">
              ★ {tx('COUPONS', 'MÃ GIẢM GIÁ')}: <strong>{couponsCount}</strong>
            </span>
          </div>
        </div>

        <div className="px-panel">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">{tx('DAILY RESPONSES', 'PHẢN HỒI THEO NGÀY')}</div>
              <div className="px-section-sub">
                {tx('Stacked by Auth (sky) + Anon (slate)', 'Xếp chồng: Có TK (xanh dương) + Ẩn danh (xám)')}
              </div>
            </div>
            <span className="px-badge px-badge--muted px-badge--num">
              {summary?.byDay.length ?? 0} {tx('DAYS', 'NGÀY')}
            </span>
          </div>

          {!summary || summary.byDay.length === 0 ? (
            <div className="px-empty">{tx('No daily buckets yet.', 'Chưa có dữ liệu theo ngày.')}</div>
          ) : (
            <div
              className="px-bar-chart"
              role="img"
              aria-label={tx('Daily survey response counts', 'Số lượt phản hồi khảo sát theo ngày')}
            >
              {summary.byDay.map((day) => {
                const totalHeight = Math.max(8, Math.round((day.total / maxDayTotal) * 78));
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
            <div className="px-section-title">{tx('WAVE 2 ANSWER BREAKDOWN', 'PHÂN TÍCH CÂU TRẢ LỜI ĐỢT 2')}</div>
            <div className="px-section-sub">
              {lang === 'vi'
                ? `Tính trực tiếp từ ${summary?.recent.length ?? 0} phản hồi đã tải (mẫu số theo nhánh câu hỏi)`
                : `Computed live from ${summary?.recent.length ?? 0} loaded responses (branch-aware denominators)`}
            </div>
          </div>
        </div>

        {breakdowns.length === 0 ? (
          <div className="px-empty">{tx('Waiting for survey responses…', 'Đang chờ phản hồi khảo sát…')}</div>
        ) : (
          <div className="px-grid-cards">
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
                      gap: '8px',
                      marginBottom: '12px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, lineHeight: 1.35, color: 'var(--px-text)' }}>
                        {b.question.prompt[lang]}
                      </div>
                      <div className="px-muted" style={{ fontSize: '11px', marginTop: '3px', fontWeight: 600 }}>
                        {b.question.kind === 'multi'
                          ? tx('MULTI-SELECT (% OF RESPONDENTS)', 'CHỌN NHIỀU (% NGƯỜI TRẢ LỜI)')
                          : tx('SINGLE CHOICE', 'CHỌN MỘT')}
                      </div>
                    </div>
                    <span className="px-badge px-badge--muted px-badge--num">n={b.answeredCount}</span>
                  </div>

                  <div className="px-breakdown-list">
                    {b.rows.map((r) => (
                      <div key={r.value} className="px-breakdown-row">
                        <div className="px-breakdown-row__meta">
                          <span>{r.label}</span>
                          <span className="px-breakdown-row__counts">
                            <strong style={{ color: 'var(--px-text)' }}>{r.count}</strong> ({r.pct.toFixed(0)}%)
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
              <span>{tx('FAN NOTES & SUGGESTIONS', 'LỜI NHẮN & GÓP Ý TỪ KHÁN GIẢ')}</span>
              <span className="px-count">({fanNotes.length})</span>
            </div>
            <div className="px-section-sub">
              {tx(
                'Free-text notes from staff_note (and any legacy song_note responses)',
                'Lời nhắn tự do từ staff_note (và các phản hồi song_note cũ nếu có)',
              )}
            </div>
          </div>
        </div>

        {fanNotes.length === 0 ? (
          <div className="px-empty">
            {tx('No fan notes or suggestions submitted yet.', 'Chưa có lời nhắn hay góp ý nào từ khán giả.')}
          </div>
        ) : (
          <div className="px-quotes-grid">
            {fanNotes.map(({ item, text }) => (
              <div key={item.id} className="px-quote">
                <div className="px-quote__text">“{text}”</div>
                <div className="px-quote__meta">
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className={`px-badge ${item.authenticated ? 'px-badge--sky' : 'px-badge--muted'}`}>
                      {item.authenticated ? tx('AUTH', 'CÓ TK') : tx('ANON', 'ẨN DANH')}
                    </span>
                    {item.linkCode && <span className="px-sky px-code">/p/{item.linkCode}</span>}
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
              <span className="px-count">({summary?.recent.length ?? 0})</span>
            </div>
            <div className="px-section-sub">
              {tx('Click any row to inspect full Q&A answers', 'Nhấn XEM ở từng dòng để xem đầy đủ câu trả lời')}
            </div>
          </div>
        </div>

        {!summary || summary.recent.length === 0 ? (
          <div className="px-empty">
            {tx('No survey responses recorded yet.', 'Chưa ghi nhận phản hồi khảo sát nào.')}
          </div>
        ) : (
          <div className="px-table-wrap">
            <table className="px-table">
              <thead>
                <tr>
                  <th>{tx('Time', 'Thời gian')}</th>
                  <th>{tx('Status', 'Trạng thái')}</th>
                  <th>{tx('Source', 'Nguồn')}</th>
                  <th>{tx('Coupon', 'Mã giảm giá')}</th>
                  <th>{tx('Summary', 'Tóm tắt')}</th>
                  <th>{tx('Detail', 'Chi tiết')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.recent.map((row) => {
                  const isOpen = expandedId === row.id;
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
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className={`px-badge ${row.authenticated ? 'px-badge--sky' : 'px-badge--muted'}`}>
                              {row.authenticated ? tx('AUTH', 'CÓ TK') : tx('ANON', 'ẨN DANH')}
                            </span>
                            {row.userEmail && <span className="px-dim">{row.userEmail}</span>}
                          </div>
                        </td>
                        <td>
                          {row.linkCode ? (
                            <span className="px-link-code">/p/{row.linkCode}</span>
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
                          <button
                            type="button"
                            className="px-btn px-btn--sm px-btn--ghost"
                            onClick={() => setExpandedId(isOpen ? null : row.id)}
                          >
                            {isOpen ? tx('HIDE', 'ẨN') : tx('VIEW', 'XEM')}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={6} style={{ background: 'var(--px-well)', padding: '12px 14px' }}>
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
