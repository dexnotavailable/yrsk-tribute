import { useMemo } from 'react';
import type { StaffSurveySummary } from '../../api';
import { SURVEY_QUESTIONS } from '../../survey/questions';
import { staffLocale, useStaffCopy, useStaffLang } from '../i18n';
import { dateFit, percentage } from './wave2';

const dates = SURVEY_QUESTIONS.find((question) => question.id === 'date_fit')?.options?.map((option) => option.value) ?? [];

export function DateFit({ summary }: { summary: StaffSurveySummary }) {
  const tx = useStaffCopy();
  const lang = useStaffLang();
  const { early, answered, options } = useMemo(() => dateFit(summary, dates), [summary]);
  const day = new Intl.DateTimeFormat(staffLocale(lang), {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Ho_Chi_Minh',
  });
  const partial = summary.recent.length < summary.totalResponses;
  return (
    <section className="px-panel px-panel--accent-sky px-insights" aria-labelledby="survey-date-fit">
      <div className="px-section-head">
        <div>
          <div className="px-section-title" id="survey-date-fit">
            {tx('Date fit · Week-one intent', 'Lịch phù hợp · Nhóm muốn mua vé tuần đầu')}
          </div>
          <div className="px-section-sub">
            {tx(`${answered} of ${early} week-one responses picked a listed date. Includes Hanoi, travelers and those unsure about attending.`,
              `${answered} / ${early} phản hồi muốn mua tuần đầu có chọn ngày. Gồm người ở Hà Nội, từ nơi khác đến và người chưa chắc có mặt.`)}
          </div>
        </div>
        <span className={partial ? 'px-amber' : 'px-dim'}>
          {partial
            ? tx(`Latest ${summary.recent.length} of ${summary.totalResponses} clean only`,
              `Chỉ ${summary.recent.length} / ${summary.totalResponses} phản hồi sạch mới nhất`)
            : tx(`All ${summary.totalResponses} clean responses`, `Toàn bộ ${summary.totalResponses} phản hồi sạch`)}
        </span>
      </div>
      {!answered ? (
        <div className="px-empty">
          {tx('No week-one responses with a usable date in this sample.', 'Mẫu này chưa có phản hồi mua tuần đầu kèm ngày hợp lệ.')}
        </div>
      ) : (
        <>
          <table className="px-insights__dates" aria-labelledby="survey-date-fit">
            <thead>
              <tr>
                <th scope="col">{tx('April 2027', 'Tháng 4/2027')}</th>
                <th scope="col">{tx('Available', 'Đi được')}</th>
                <th scope="col">{tx('Of those, unsure', 'Trong đó chưa chắc')}</th>
                <th scope="col">{tx('Only pick', 'Chỉ chọn ngày này')}</th>
              </tr>
            </thead>
            <tbody>
              {options.map(({ date, available, only, unsure }) => (
                <tr key={date}>
                  <th scope="row"><time dateTime={date}>{day.format(new Date(date))}</time></th>
                  <td>
                    <div className="px-insights__score">
                      <div className="px-meter" aria-hidden="true">
                        <div className="px-meter__fill px-meter__fill--sky" style={{ width: percentage(available, answered) }} />
                      </div>
                      <span><strong className="px-sky">{available}</strong> ({percentage(available, answered)})</span>
                    </div>
                  </td>
                  <td>{unsure}</td>
                  <td className="px-lavender">{only}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-section-sub">
            {tx('Multiple dates allowed. “Only pick” counts responses with no other listed date. These are preferences, not bookings.',
              'Có thể chọn nhiều ngày. “Chỉ chọn ngày này” là số phản hồi không chọn thêm ngày nào khác trong danh sách. Đây là nguyện vọng, chưa phải đặt vé.')}
          </div>
        </>
      )}
    </section>
  );
}
