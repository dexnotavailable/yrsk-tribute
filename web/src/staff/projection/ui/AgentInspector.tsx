/*
  Individual tile inspector drawer.
  Invented cold/Wave-1 profiles are prominently badged EXAMPLE PERSONA so no
  one mistakes synthetic names or schools for real people. Real Wave 2 answers
  display only their anonymized ordinal alias (REAL SURVEY #R-xxx) and bucketed
  survey answers — zero PII, emails, IDs, or free text.
*/
import type { StaffLang } from '../../i18n';
import {
  AREA_LABELS,
  CHANNEL_LABELS,
  INTENT_META,
  MERCH_META,
  pickBi,
  SEGMENT_META,
  TIER_META,
  VIA_LABELS,
} from '../i18n';
import type { Population } from '../model/agents';
import { shortDate, type Calendar } from '../model/calendar';
import { personaFor, realAlias } from '../model/personas';
import type { WorldState } from '../model/step';
import {
  AGE_BANDS,
  AREAS,
  F_BOUGHT,
  F_CHECKED_IN,
  MERCH_ITEMS,
  NEVER,
  SHOW_DATES,
  type DraftConfig,
} from '../model/types';
import type { HitResult } from '../render/layout';

type Props = {
  lang: StaffLang;
  agent: number;
  lastHit: HitResult;
  pop: Population;
  world: WorldState;
  cal: Calendar;
  cfg: DraftConfig;
  currentDay: number;
  onJumpAgent: (agent: number) => void;
  onPickSample: (kind: 'buyer' | 'pinned_buyer' | 'waitlist') => void;
};

const VIBE_TXT = [
  { en: 'Seated hall', vi: 'Ngồi ghế rạp' },
  { en: 'Standing livehouse', vi: 'Đứng livehouse' },
  { en: 'Either', vi: 'Sao cũng được' },
  { en: 'Unknown', vi: 'Chưa rõ' },
] as const;

const SLOT_TXT = [
  { en: 'Afternoon', vi: 'Chiều' },
  { en: 'Evening', vi: 'Tối' },
  { en: 'Either', vi: 'Cả hai' },
  { en: 'Unknown', vi: 'Chưa rõ' },
] as const;

const LOC_TXT = [
  { en: 'Lives in Hanoi', vi: 'Ở Hà Nội' },
  { en: 'Travelling in', vi: 'Từ tỉnh khác tới' },
  { en: 'Unsure if in HN', vi: 'Chưa chắc ở HN' },
  { en: 'Remote', vi: 'Ở xa (online)' },
] as const;

export function AgentInspector({
  lang,
  agent,
  lastHit,
  pop,
  world,
  cal,
  cfg,
  currentDay,
  onJumpAgent,
  onPickSample,
}: Props) {
  const vi = lang === 'vi';

  if (agent < 0 || agent >= pop.n) {
    return (
      <aside className="prj-inspector" aria-label={vi ? 'Hồ sơ cá nhân mô phỏng' : 'Simulated individual inspector'}>
        <div className="prj-panel__head" style={{ paddingBottom: 6 }}>
          <span className="prj-panel__title">{vi ? 'XEM TỪNG NGƯỜI' : 'TILE INSPECTOR'}</span>
          <span className="prj-tag prj-tag--muted">1 TILE = 1</span>
        </div>
        {lastHit?.kind === 'comp' ? (
          <p className="prj-note">
            {vi
              ? 'Ô vàng rỗng này đại diện cho 1 suất vé mời / khách BTC (0₫), tính vào sức chứa phòng nhưng không cộng doanh thu.'
              : 'This hollow amber square represents one complimentary / staff guest pass (0 VND). It uses room capacity with zero ticket revenue.'}
          </p>
        ) : lastHit?.kind === 'leftover' ? (
          <p className="prj-note">
            {vi
              ? `Ô viền rỗng này là 1 món tồn kho chưa bán ở quầy${lastHit.merchItem ? ` (${pickBi(lang, MERCH_META[lastHit.merchItem].label)})` : ''}. Giá vốn đã bị trừ vào lãi ròng.`
              : `This empty bordered slot is one unsold box unit at the booth${lastHit.merchItem ? ` (${pickBi(lang, MERCH_META[lastHit.merchItem].label)})` : ''}. Its printing cost is already deducted from profit.`}
          </p>
        ) : (
          <p className="prj-note">
            {vi
              ? 'Nhấp vào bất kỳ ô vuông nhỏ nào trong hai bảng mô phỏng để xem tuổi, khu vực, mức sẵn sàng chi, bạn đi cùng và hành trình theo từng ngày.'
              : 'Click any square tile on either canvas to inspect its segment, willingness to pay, linked partner, merch picks, and day-by-day log.'}
          </p>
        )}
        <div className="prj-group" style={{ marginTop: 4 }}>
          <button type="button" className="prj-btn-xs prj-btn-xs--emerald" onClick={() => onPickSample('buyer')}>
            {vi ? 'Chọn 1 người mua' : 'Pick random buyer'}
          </button>
          <button type="button" className="prj-btn-xs prj-btn-xs--primary" onClick={() => onPickSample('pinned_buyer')}>
            {vi ? 'Xem bài KS2 mua vé' : 'Pick Wave 2 buyer'}
          </button>
          <button type="button" className="prj-btn-xs" onClick={() => onPickSample('waitlist')}>
            {vi ? 'Xem chờ vé' : 'Pick waitlist'}
          </button>
        </div>
        <div className="prj-kv" style={{ marginTop: 'auto' }}>
          <div className="prj-kv__k">{vi ? 'Ghi chú quyền riêng tư' : 'Privacy note'}</div>
          <div className="prj-note" style={{ fontSize: 11, marginTop: 3 }}>
            {vi
              ? 'Tên, tuổi lẻ và trường học đều được tạo ngẫu nhiên để dễ đọc. Dữ liệu khảo sát thật chỉ giữ mã ẩn danh #R-xxx và các nhóm đáp án.'
              : 'Names, exact ages, and schools are deterministically invented for readability. Real Wave 2 answers carry only alias #R-xxx and bucketed choices.'}
          </div>
        </div>
      </aside>
    );
  }

  const ord = pop.pinnedOrd[agent]!;
  const isReal = ord >= 0;
  const seg = SEGMENT_META[pop.seg[agent] ?? 4]!;
  const ageBand = pop.age[agent] ?? 1;
  const areaIdx = pop.area[agent] ?? 1;
  const areaKey = AREAS[areaIdx] ?? 'central';
  const persona = personaFor(pop.seed, agent, ageBand, areaKey);
  const intent = INTENT_META[pop.intent[agent] ?? 4]!;
  const boughtEver = (world.flags[agent]! & F_BOUGHT) !== 0;
  const boughtNow = world.dayBought[agent]! <= currentDay;
  const checkedIn = (world.flags[agent]! & F_CHECKED_IN) !== 0;
  const tier = TIER_META[world.tier[agent] ?? 0]!;
  const via = VIA_LABELS[world.via[agent] ?? 0]!;
  const partner = pop.dyad[agent]!;
  const partnerOrd = partner >= 0 ? pop.pinnedOrd[partner]! : -1;
  const partnerPersona =
    partner >= 0 ? personaFor(pop.seed, partner, pop.age[partner] ?? 1, AREAS[pop.area[partner] ?? 1] ?? 'central') : null;

  const fmtDay = (d: number) => (d < 0 ? `D${d}` : d >= cal.showDay ? 'SHOW' : `${shortDate(d, cfg.launchDate)} (D+${d})`);

  const log: { day: number; text: string }[] = [];
  if (world.daySurveyed[agent]! < NEVER) {
    log.push({
      day: world.daySurveyed[agent]!,
      text: isReal
        ? vi
          ? `Hoàn thành khảo sát Đợt 2 (${pickBi(lang, intent.label)})`
          : `Completed Wave 2 survey (${pickBi(lang, intent.label)})`
        : vi
          ? `Từng trả lời khảo sát Đợt 1`
          : `Answered Wave 1 survey`,
    });
  }
  if (world.daySaw[agent]! < NEVER) {
    const ch = CHANNEL_LABELS[world.firstChannel[agent] ?? 0] ?? CHANNEL_LABELS[0]!;
    log.push({
      day: world.daySaw[agent]!,
      text: vi
        ? `Thấy bài lần đầu qua ${ch.vi} (tổng ${world.exposures[agent]} lần thấy)`
        : `First exposed via ${ch.en} (${world.exposures[agent]} total views)`,
    });
  }
  if (world.dayVisited[agent]! < NEVER) {
    log.push({ day: world.dayVisited[agent]!, text: vi ? 'Bấm vào trang sự kiện / đặt vé' : 'Visited website / ticketing page' });
  }
  if (world.dayShared[agent]! < NEVER) {
    log.push({ day: world.dayShared[agent]!, text: vi ? 'Chia sẻ link cho bạn bè' : 'Shared link with friends' });
  }
  if (world.dayBought[agent]! < NEVER) {
    log.push({
      day: world.dayBought[agent]!,
      text: vi
        ? `Mua vé ${tier.short} · ${Math.round(world.paidK[agent]!)}k (${via.vi})`
        : `Bought ${tier.short} · ${Math.round(world.paidK[agent]!)}k (${via.en})`,
    });
  }
  if (world.dayWaitlist[agent]! < NEVER) {
    log.push({ day: world.dayWaitlist[agent]!, text: vi ? 'Hết vé bán — rơi vào danh sách chờ' : 'Blocked by cap — placed on waitlist' });
  }
  if (boughtEver) {
    const rank = world.show.arrival[agent]!;
    log.push({
      day: cal.showDay + 1,
      text: checkedIn
        ? vi
          ? `Show day: Check-in thứ #${rank + 1}`
          : `Show day: Checked in (arrival #${rank + 1})`
        : vi
          ? 'Show day: Vắng mặt (no-show)'
          : 'Show day: Did not attend (no-show)',
    });
  }
  log.sort((a, b) => a.day - b.day);

  const datesPicked = SHOW_DATES.filter((_, idx) => (pop.dates[agent]! & (1 << idx)) !== 0).map((d) => `${d.slice(8)}/04`);
  const preMask = world.show.preorderMask[agent]!;
  const boothMask = world.show.boothMask[agent]!;
  const outMask = world.show.stockoutMask[agent]!;

  return (
    <aside className="prj-inspector" aria-label={vi ? 'Hồ sơ cá nhân mô phỏng' : 'Simulated individual inspector'}>
      <div className="prj-group" style={{ justifyContent: 'space-between' }}>
        <span className={`prj-tag ${isReal ? 'prj-tag--DATA' : 'prj-tag--BENCHMARK'}`}>
          {isReal ? realAlias(ord) : 'EXAMPLE PERSONA'}
        </span>
        <span className="prj-tag prj-tag--muted" style={{ borderColor: seg.color, color: seg.color }}>
          {pickBi(lang, seg.short)}
        </span>
      </div>

      <div>
        <div className="prj-inspector__name">{isReal ? `${realAlias(ord)} (${AGE_BANDS[ageBand]})` : `${persona.name}, ${persona.age}`}</div>
        <div className="prj-inspector__sub">
          {isReal
            ? vi
              ? `Hồ sơ ẩn danh từ khảo sát thật · Độ tin cậy ${Math.round(pop.trustW[agent]! * 100)}%`
              : `Anonymized real survey buckets · Trust weight ${Math.round(pop.trustW[agent]! * 100)}%`
            : `${persona.occupation} · ${vi ? 'Ví dụ hư cấu' : 'Invented example'}`}
        </div>
      </div>

      <div className="prj-kv-grid">
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Trạng thái ngày xem' : 'Stage @ cursor'}</div>
          <div className="prj-kv__v" style={{ color: boughtNow ? tier.color : 'var(--px-text)' }}>
            {boughtNow
              ? `${tier.short} · ${Math.round(world.paidK[agent]!)}k`
              : world.dayWaitlist[agent]! <= currentDay
                ? vi
                  ? 'Chờ vé'
                  : 'Waitlist'
                : world.dayShared[agent]! <= currentDay
                  ? vi
                    ? 'Đã chia sẻ'
                    : 'Shared'
                  : world.dayVisited[agent]! <= currentDay
                    ? vi
                      ? 'Đã vào web'
                      : 'Visited'
                    : world.daySaw[agent]! <= currentDay
                      ? vi
                        ? 'Đã thấy bài'
                        : 'Saw post'
                      : world.daySurveyed[agent]! <= currentDay
                        ? vi
                          ? 'Đã khảo sát'
                          : 'Surveyed'
                        : vi
                          ? 'Trong nguồn'
                          : 'In pool'}
          </div>
        </div>
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Trần giá vé (WTP)' : 'Price ceiling'}</div>
          <div className="prj-kv__v">
            {Math.round(pop.wtpK[agent]!)}k{pop.vipCeilK[agent]! > 0 ? ` · VIP ${Math.round(pop.vipCeilK[agent]!)}k` : ''}
          </div>
        </div>
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Ý định ban đầu' : 'Intent bucket'}</div>
          <div className="prj-kv__v" style={{ color: intent.color, fontFamily: 'var(--px-font-sans)', fontSize: 11 }}>
            {pickBi(lang, intent.label)}
          </div>
        </div>
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Mã giảm / Fandom' : 'Coupon / Fandom'}</div>
          <div className="prj-kv__v">
            {pop.couponPct[agent]! > 0 ? `-${pop.couponPct[agent]}%` : '0%'} · {Math.round(pop.fandom[agent]! * 100)}%
          </div>
        </div>
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Khu vực' : 'Area'}</div>
          <div className="prj-kv__v" style={{ fontFamily: 'var(--px-font-sans)', fontSize: 11 }}>
            {pickBi(lang, AREA_LABELS[areaIdx] ?? AREA_LABELS[1]!)}
            <div style={{ fontWeight: 400, color: 'var(--px-text-muted)' }}>{pickBi(lang, LOC_TXT[pop.loc[agent] ?? 0]!)}</div>
          </div>
        </div>
        <div className="prj-kv">
          <div className="prj-kv__k">{vi ? 'Gu sân khấu / Giờ' : 'Vibe / Slot'}</div>
          <div className="prj-kv__v" style={{ fontFamily: 'var(--px-font-sans)', fontSize: 11 }}>
            {pickBi(lang, VIBE_TXT[pop.vibe[agent] ?? 3]!)}
            <div style={{ fontWeight: 400, color: 'var(--px-text-muted)' }}>
              {pickBi(lang, SLOT_TXT[pop.slot[agent] ?? 3]!)} · {pop.firstTimer[agent] ? (vi ? 'Lần đầu' : '1st show') : vi ? 'Đã đi show' : 'Repeat'}
            </div>
          </div>
        </div>
      </div>

      <div className="prj-kv">
        <div className="prj-kv__k">{vi ? 'Ngày rảnh đã chọn' : 'Preferred dates'}</div>
        <div className="prj-kv__v">{datesPicked.length > 0 ? datesPicked.join(', ') : '—'}</div>
      </div>

      {partner >= 0 && (
        <button
          type="button"
          className="prj-btn-xs"
          style={{ borderColor: 'var(--px-amber-bd)', color: 'var(--px-amber)', textAlign: 'left', padding: '6px 8px' }}
          onClick={() => onJumpAgent(partner)}
        >
          {vi ? '↗ Nhảy tới bạn đi cùng: ' : '↗ Jump to linked partner: '}
          {partnerOrd >= 0 ? realAlias(partnerOrd) : partnerPersona?.name}
          {world.joinedWith[agent] === partner ? (vi ? ' (đã đi đôi!)' : ' (bought pair!)') : ''}
        </button>
      )}

      {boughtEver && (
        <div className="prj-kv">
          <div className="prj-kv__k">
            {vi ? 'Merch dự kiến' : 'Merch outcome'} ({Math.round(world.show.merchSpendK[agent]!)}k)
          </div>
          <div className="prj-chips" style={{ marginTop: 4 }}>
            {MERCH_ITEMS.map((item, k) => {
              const bit = 1 << k;
              const nm = pickBi(lang, MERCH_META[item].short);
              if (preMask & bit) return <span key={item} className="prj-tag prj-tag--DATA">PRE {nm}</span>;
              if (boothMask & bit) return <span key={item} className="prj-tag prj-tag--BENCHMARK">BOOTH {nm}</span>;
              if (outMask & bit) return <span key={item} className="prj-tag prj-tag--crimson">OUT {nm}</span>;
              return null;
            })}
            {preMask === 0 && boothMask === 0 && outMask === 0 && (
              <span className="prj-note" style={{ fontSize: 11 }}>{vi ? 'Không mua merch' : 'No merch purchased'}</span>
            )}
          </div>
        </div>
      )}

      <div>
        <div className="prj-group-label" style={{ marginBottom: 5 }}>
          {vi ? 'NHẬT KÝ HÀNH TRÌNH' : 'JOURNEY LOG'}
        </div>
        {log.length === 0 ? (
          <p className="prj-note" style={{ fontSize: 11 }}>
            {vi ? 'Chưa tiếp xúc bài đăng nào trong lần chạy này.' : 'Never reached by a campaign beat in this run.'}
          </p>
        ) : (
          <ul className="prj-log">
            {log.map((entry, idx) => (
              <li key={idx}>
                <span className="prj-log__day">{entry.day > cal.showDay ? 'SHOW' : fmtDay(entry.day).split(' ')[0]}</span>
                <span>{entry.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
