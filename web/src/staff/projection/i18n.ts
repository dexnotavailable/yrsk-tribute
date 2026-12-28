/*
  Labels and compact currency / percentage formatting for /staff/projection.
  Reuses the staff console's global EN / VI language state.
*/
import type { StaffLang } from '../i18n';
import { shortDate } from './model/calendar';
import type { KnobDef, MerchItem, PriorPreset, Scenario, ShelfMode, SourceTag } from './model/types';

export type Bi = { en: string; vi: string };

export const pickBi = (lang: StaffLang, bi: Bi): string => (lang === 'vi' ? bi.vi : bi.en);

export const SCENARIO_META: Record<Scenario, { label: Bi; accent: string; poolHint: string }> = {
  worst: { label: { en: 'Worst', vi: 'Thận trọng' }, accent: 'var(--px-crimson)', poolHint: '12k' },
  likely: { label: { en: 'Likely', vi: 'Khả dĩ' }, accent: 'var(--px-sky)', poolHint: '25k' },
  hyper: { label: { en: 'Hyper', vi: 'Bùng nổ' }, accent: 'var(--px-emerald)', poolHint: '46k' },
};

/** What the range on screen means in each mode, so nobody reads a book-end as a forecast. */
export const SPREAD_NOTE: Record<Scenario | 'range', Bi> = {
  worst: {
    en: 'Worst puts every guess at its cautious end at the same time. It is a book-end, not a forecast.',
    vi: 'Thận trọng đặt mọi giả định ở mức xấu cùng lúc. Đây là mốc chặn dưới, không phải dự báo.',
  },
  likely: {
    en: 'Likely puts every guess at its middle value. The P10 to P90 range here shows luck only, not doubt about the guesses.',
    vi: 'Khả dĩ đặt mọi giả định ở mức giữa. Dải P10 đến P90 ở đây chỉ là may rủi, chưa tính độ không chắc của giả định.',
  },
  hyper: {
    en: 'Hyper puts every guess at its good end at the same time. It is a book-end, not a forecast.',
    vi: 'Bùng nổ đặt mọi giả định ở mức tốt cùng lúc. Đây là mốc chặn trên, không phải dự báo.',
  },
  range: {
    en: 'Each run varies the assumptions together. P10–P90 covers the middle 80% of these simulations, not a guarantee about real sales.',
    vi: 'Mỗi lần chạy thay đổi đồng thời các giả định. Dải P10–P90 gồm 80% kết quả mô phỏng ở giữa, không đảm bảo doanh số thực tế.',
  },
};

export const RANGE_LABEL: Bi = { en: 'All guesses varied', vi: 'Mọi giả định cùng đổi' };

export const PRESET_META: Record<PriorPreset, { label: Bi; short: Bi; note: Bi }> = {
  blended: {
    label: { en: 'Blended Ensemble', vi: 'Trung bình 2 nguồn' },
    short: { en: 'Blended', vi: 'Cân bằng' },
    note: {
      en: 'Midpoint between Opus Conservative and Gemini Active priors (default for team planning).',
      vi: 'Trung bình giữa góc nhìn thận trọng (Opus) và chủ động (Gemini) — mặc định cho team.',
    },
  },
  opus_conservative: {
    label: { en: 'Opus Conservative', vi: 'Opus thận trọng' },
    short: { en: 'Conservative', vi: 'Thận trọng' },
    note: {
      en: 'Assumes lower partner-page activation (0.3x), sharper Tết feed drop (0.15x), and no lucky-money bump.',
      vi: 'Giả định đối tác ít đăng (0.3x), Tết tụt mạnh reach (0.15x) và không có hiệu ứng lì xì.',
    },
  },
  gemini_active: {
    label: { en: 'Gemini Active', vi: 'Gemini chủ động' },
    short: { en: 'Active', vi: 'Chủ động' },
    note: {
      en: 'Assumes full partner-page push (1.0x), milder Tết dip (0.65x), and a 1.25x lucky-money wallet bump.',
      vi: 'Giả định fanpage đối tác đăng đều (1.0x), Tết tụt nhẹ (0.65x) và có hiệu ứng lì xì (1.25x).',
    },
  },
};

export const SEGMENT_META: readonly { code: string; color: string; label: Bi; short: Bi }[] = [
  { code: 'A', color: '#5cc8ff', label: { en: 'A · Core Yorushika / Kodomare', vi: 'A · Fan cứng Yorushika / Kodomare' }, short: { en: 'A Core', vi: 'A Fan cứng' } },
  { code: 'B', color: '#34e89e', label: { en: 'B · Adjacent (VnRock, Osu!, Audio)', vi: 'B · Cộng đồng kế cận (VnRock, Osu!)' }, short: { en: 'B Adj', vi: 'B Kế cận' } },
  { code: 'C', color: '#b388ff', label: { en: 'C · J-culture & Festival', vi: 'C · J-culture & Fes' }, short: { en: 'C J-cult', vi: 'C J-cult' } },
  { code: 'D', color: '#ffd166', label: { en: 'D · Guest Bands / VNMC / Discord', vi: 'D · Band khách / VNMC / Discord' }, short: { en: 'D Bands', vi: 'D Band' } },
  { code: 'E', color: '#7e889d', label: { en: 'E · Casual Hanoi Students', vi: 'E · Sinh viên đại chúng HN' }, short: { en: 'E Casual', vi: 'E Đại chúng' } },
];

export const INTENT_META: readonly { key: string; color: string; label: Bi }[] = [
  { key: 'first_week', color: '#34e89e', label: { en: 'Buy week 1', vi: 'Mua tuần đầu' } },
  { key: 'closer_to_date', color: '#5cc8ff', label: { en: 'Sure, closer to date', vi: 'Chắc đi, mua gần ngày' } },
  { key: 'depends', color: '#ffd166', label: { en: 'Depends on schedule', vi: 'Còn tùy lịch / bạn' } },
  { key: 'just_looking', color: '#ff8a5b', label: { en: 'Just looking', vi: 'Chỉ xem thử' } },
  { key: 'cold', color: '#4d5870', label: { en: 'Never surveyed', vi: 'Chưa khảo sát' } },
  { key: 'remote', color: '#6b4754', label: { en: 'Remote (cannot attend)', vi: 'Ở xa (không tới được)' } },
];

export const TIER_META: readonly { key: 'none' | 'early_bird' | 'standard' | 'late' | 'door' | 'vip'; color: string; label: Bi; short: string }[] = [
  { key: 'none', color: '#424959', label: { en: 'No ticket', vi: 'Chưa mua vé' }, short: '—' },
  { key: 'early_bird', color: '#34e89e', label: { en: 'Early Bird', vi: 'Early Bird' }, short: 'EB' },
  { key: 'standard', color: '#5cc8ff', label: { en: 'Standard', vi: 'Standard' }, short: 'STD' },
  { key: 'late', color: '#b388ff', label: { en: 'Late Online', vi: 'Giá cuối' }, short: 'LATE' },
  { key: 'door', color: '#ff8a5b', label: { en: 'At Door', vi: 'Tại cổng' }, short: 'DOOR' },
  { key: 'vip', color: '#ffd166', label: { en: 'VIP Pack', vi: 'VIP Pack' }, short: 'VIP' },
];

export const MERCH_META: Record<MerchItem, { label: Bi; short: Bi; color: string }> = {
  charm: { label: { en: 'Acrylic Charm', vi: 'Móc khóa acrylic' }, short: { en: 'Charm', vi: 'Charm' }, color: '#5cc8ff' },
  tshirt: { label: { en: 'T-Shirt', vi: 'Áo thun' }, short: { en: 'Tee', vi: 'Áo' }, color: '#b388ff' },
  wristband: { label: { en: 'Wristband / Glow', vi: 'Vòng tay / Glow' }, short: { en: 'Band', vi: 'Vòng' }, color: '#34e89e' },
  postcard: { label: { en: 'Postcard / Print', vi: 'Postcard / Print' }, short: { en: 'Card', vi: 'Card' }, color: '#ffd166' },
  tote: { label: { en: 'Tote Bag', vi: 'Túi tote' }, short: { en: 'Tote', vi: 'Tote' }, color: '#ff8a5b' },
};

export const SHELF_MODES: readonly { mode: ShelfMode; label: Bi }[] = [
  { mode: 'preorder', label: { en: 'Pre-order', vi: 'Đặt trước' } },
  { mode: 'booth', label: { en: 'Booth', vi: 'Quầy' } },
  { mode: 'both', label: { en: 'Both', vi: 'Cả hai' } },
  { mode: 'off', label: { en: 'Off', vi: 'Tắt' } },
];

export const AREA_LABELS: readonly Bi[] = [
  { en: 'Tây Hồ', vi: 'Tây Hồ' },
  { en: 'Central (ĐĐ / BĐ / HK)', vi: 'Trung tâm (ĐĐ / BĐ / HK)' },
  { en: 'Cầu Giấy', vi: 'Cầu Giấy' },
  { en: 'Other Hanoi', vi: 'Quận khác HN' },
  { en: 'Travelling in', vi: 'Từ tỉnh khác tới' },
];

export const CHANNEL_LABELS: readonly Bi[] = [
  { en: 'Facebook groups', vi: 'Nhóm Facebook' },
  { en: 'Kodomare page', vi: 'Fanpage Kodomare' },
  { en: 'TikTok / Reels', vi: 'TikTok / Reels' },
  { en: 'Discord', vi: 'Discord' },
  { en: 'Partner pages', vi: 'Fanpage đối tác' },
  { en: 'Guest bands', vi: 'Band khách mời' },
  { en: 'Offline flyers', vi: 'Tờ rơi sự kiện' },
  { en: 'Survey list', vi: 'Danh sách khảo sát' },
  { en: 'Friend link', vi: 'Link bạn bè gửi' },
];

export const VIA_LABELS: readonly Bi[] = [
  { en: 'None', vi: 'Chưa mua' },
  { en: 'Direct checkout', vi: 'Tự mua trực tiếp' },
  { en: 'Joined partner pair', vi: 'Đi kèm bạn (vé đôi)' },
  { en: 'Fan referral link', vi: 'Qua link giới thiệu' },
  { en: 'Walk-up at door', vi: 'Mua trực tiếp tại cổng' },
];

export const STAGE_LABELS_S1: readonly { id: string; label: Bi; accent: string }[] = [
  { id: 'pool', label: { en: 'POOL', vi: 'NGUỒN' }, accent: '#848b9b' },
  { id: 'survey', label: { en: 'DID SURVEY', vi: 'KHẢO SÁT' }, accent: '#c4a7ff' },
  { id: 'saw', label: { en: 'SAW POST', vi: 'THẤY BÀI' }, accent: '#7dd3fc' },
  { id: 'visited', label: { en: 'VISITED', vi: 'VÀO WEB' }, accent: '#60a5fa' },
  { id: 'shared', label: { en: 'SHARED', vi: 'CHIA SẺ' }, accent: '#ffd166' },
  { id: 'bought', label: { en: 'BOUGHT', vi: 'ĐÃ MUA VÉ' }, accent: '#34e89e' },
  { id: 'waitlist', label: { en: 'WAITLIST', vi: 'CHỜ VÉ' }, accent: '#ff5c77' },
];

export const SOURCE_TAG_CLASS: Record<SourceTag, string> = {
  DATA: 'px-badge--emerald',
  BENCHMARK: 'px-badge--sky',
  ASSUMPTION: 'px-badge--amber',
};

export const DATE_LABEL: Record<string, Bi> = {
  '2027-04-03': { en: 'Sat 03/04', vi: 'T7 03/04' },
  '2027-04-04': { en: 'Sun 04/04', vi: 'CN 04/04' },
  '2027-04-10': { en: 'Sat 10/04', vi: 'T7 10/04' },
  '2027-04-11': { en: 'Sun 11/04', vi: 'CN 11/04' },
};

export function fmtM(vnd: number): string {
  const sign = vnd < 0 ? '−' : '';
  const abs = Math.abs(vnd);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${sign}${Math.round(abs)}`;
}

export function fmtSignedM(vnd: number): string {
  if (Math.abs(vnd) < 50_000) return '0M';
  return `${vnd > 0 ? '+' : '−'}${(Math.abs(vnd) / 1_000_000).toFixed(1)}M`;
}

export function fmtVndFull(vnd: number): string {
  return `${Math.round(vnd).toLocaleString('vi-VN')} ₫`;
}

export function fmtPct(share: number, digits = 0): string {
  return `${(share * 100).toFixed(digits)}%`;
}

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function fmtDayRel(day: number, showDay: number): string {
  if (day >= showDay) return 'SHOW';
  return `D${day === 0 ? '+0' : `+${day}`}`;
}

/** A knob value in its own unit. */
export function fmtKnob(val: number, unit: KnobDef['unit']): string {
  if (unit === 'count') return Math.round(val).toLocaleString('en-US');
  if (unit === 'share') return `${(val * 100).toFixed(1)}%`;
  if (unit === 'days') return `${val.toFixed(2)} d`;
  if (unit === 'k') return `${Math.round(val)}k`;
  if (unit === 'pp') return `${val.toFixed(1)} pp`;
  return `${val.toFixed(2)}×`;
}

/**
 * A cash-flow slot as a date. Slots: -1 = before sales open, 0..showDay =
 * sales days, showDay + 1 = settled after the show.
 */
export function slotLabel(slot: number, showDay: number, launchIso: string, vi: boolean): string {
  if (slot < 0) return vi ? 'trước mở bán' : 'before sales open';
  if (slot > showDay) return vi ? 'sau show' : 'after the show';
  return shortDate(slot, launchIso);
}

/** Today's date on the Vietnam calendar (UTC+7), as an ISO day. */
export function vietnamToday(now: number = Date.now()): string {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
}
