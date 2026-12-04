/*
  Declarative branching survey schema for Kodomare Wave 2.
  Supports `single`, `multi`, and `text` questions with `showIf(answers)` branching.
  Every string is bilingual (Vietnamese first, English second).

  DRAFT — finalize after 5 Dec meeting.
*/
import type { LocalText } from '../api/types';

export const SURVEY_VERSION = 'wave2';

export type SurveyAnswerValue = string | string[];
export type SurveyAnswers = Record<string, SurveyAnswerValue>;

export type SurveyOption = {
  value: string;
  label: LocalText;
  /** Optional short clarification shown below the option label. */
  sub?: LocalText;
  /** For `multi`: selecting this option clears other selections (e.g., "None"). */
  exclusive?: boolean;
};

export type SurveyQuestion = {
  id: string;
  kind: 'single' | 'multi' | 'text';
  required?: boolean;
  prompt: LocalText;
  hint?: LocalText;
  placeholder?: LocalText;
  maxLength?: number;
  options?: SurveyOption[];
  /** Return false to skip this question based on earlier answers. */
  showIf?: (answers: SurveyAnswers) => boolean;
};

// DRAFT — finalize after 5 Dec meeting
export const SURVEY_QUESTIONS: readonly SurveyQuestion[] = [
  {
    id: 'location',
    kind: 'single',
    required: true,
    prompt: {
      vi: 'Tháng 4/2027 bạn có ở Hà Nội không?',
      en: 'Will you be in Hanoi in April 2027?',
    },
    hint: {
      vi: 'Để tụi mình ước lượng quy mô phòng diễn phù hợp.',
      en: 'Helps us plan the right venue size and setup.',
    },
    options: [
      { value: 'hanoi', label: { vi: 'Ở Hà Nội', en: 'Living in Hanoi' } },
      { value: 'travel', label: { vi: 'Từ tỉnh/TP khác ra Hà Nội xem', en: 'Traveling to Hanoi for the show' } },
      { value: 'unsure', label: { vi: 'Chưa chắc, còn xem lịch', en: 'Not sure yet — depends on schedule' } },
      { value: 'remote', label: { vi: 'Không thể tới Hà Nội đợt đó', en: 'Cannot be in Hanoi then' } },
    ],
  },
  {
    id: 'venue_vibe',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn thích không gian đêm nhạc kiểu nào hơn?',
      en: 'What kind of concert space do you prefer?',
    },
    hint: {
      vi: 'Tụi mình đang khảo sát vài không gian khác nhau tại Hà Nội.',
      en: 'We are currently scouting a few spaces in Hanoi.',
    },
    options: [
      {
        value: 'seated_theater',
        label: { vi: 'Ghế ngồi kiểu nhà hát', en: 'Seated theater' },
        sub: { vi: 'Thoải mái, nghe rõ và nhìn trọn sân khấu', en: 'Comfortable seats with an unobstructed stage view' },
      },
      {
        value: 'standing_livehouse',
        label: { vi: 'Đứng kiểu livehouse', en: 'Standing livehouse' },
        sub: { vi: 'Gần ban nhạc, không khí sôi nổi hơn', en: 'Closer to the band, higher live energy' },
      },
      {
        value: 'either',
        label: { vi: 'Sao cũng được, miễn âm thanh hay', en: 'Either works if the sound is great' },
      },
    ],
  },
  {
    id: 'remote_note',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location === 'remote',
    prompt: {
      vi: 'Dù ở xa, bạn có muốn theo dõi show theo cách khác không?',
      en: 'Even from afar, how would you like to follow the show?',
    },
    options: [
      { value: 'recording', label: { vi: 'Xem full video / livestream sau show', en: 'Watch full concert video or livestream' } },
      { value: 'online_merch', label: { vi: 'Đặt merch kỷ niệm ship toàn quốc', en: 'Order keepsake merch with nationwide shipping' } },
      { value: 'other_city', label: { vi: 'Mong Kodomare diễn thêm ở thành phố khác', en: 'Hope Kodomare plays in another city too' } },
      { value: 'cheering', label: { vi: 'Chỉ ghé ủng hộ tinh thần thôi', en: 'Just cheering you on from afar' } },
    ],
  },
  {
    id: 'group_size',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn dự định đi cùng bao nhiêu người?',
      en: 'How many people do you plan to come with?',
    },
    options: [
      { value: 'solo', label: { vi: 'Đi một mình', en: 'Going solo' } },
      { value: 'pair', label: { vi: 'Đi 2 người', en: '2 people' } },
      { value: 'small_group', label: { vi: 'Nhóm 3–4 người', en: 'Group of 3–4' } },
      { value: 'big_group', label: { vi: 'Nhóm 5 người trở lên', en: 'Group of 5+' } },
    ],
  },
  {
    id: 'price_comfort',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Mức giá vé bạn thấy hợp lý cho đêm nhạc ~3 tiếng?',
      en: 'What ticket price feels comfortable for a ~3-hour live show?',
    },
    hint: {
      vi: 'Gồm ban nhạc chính và các ban nhạc khách mời.',
      en: 'Includes the main tribute set plus guest bands.',
    },
    options: [
      { value: '150k_200k', label: { vi: '150.000đ – 200.000đ', en: '150k – 200k VND' } },
      { value: '200k_300k', label: { vi: '200.000đ – 300.000đ', en: '200k – 300k VND' } },
      { value: '300k_450k', label: { vi: '300.000đ – 450.000đ (có gói VIP / quà)', en: '300k – 450k VND (with VIP pack)' } },
      { value: '450k_plus', label: { vi: 'Trên 450.000đ nếu sản xuất & âm thanh đỉnh', en: '450k+ VND for top production & sound' } },
    ],
  },
  {
    id: 'merch_interest',
    kind: 'multi',
    required: false,
    prompt: {
      vi: 'Bạn muốn thấy món merch kỷ niệm nào tại show?',
      en: 'Which keepsake merch items would you want at the show?',
    },
    hint: {
      vi: 'Chọn nhiều mục hoặc bỏ qua nếu chưa cần.',
      en: 'Pick as many as you like, or skip.',
    },
    options: [
      { value: 'tshirt', label: { vi: 'Áo thun tribute', en: 'Tribute T-shirt' } },
      { value: 'lightstick', label: { vi: 'Lightstick / vòng tay', en: 'Lightstick / wristband' } },
      { value: 'charm', label: { vi: 'Móc khoá / charm acrylic', en: 'Acrylic charm / keychain' } },
      { value: 'postcard', label: { vi: 'Poster / bộ postcard art', en: 'Poster / art postcard set' } },
      { value: 'tote', label: { vi: 'Túi tote vải', en: 'Canvas tote bag' } },
      { value: 'none', label: { vi: 'Không cần merch', en: 'No merch needed' }, exclusive: true },
    ],
  },
  {
    id: 'song_note',
    kind: 'text',
    required: false,
    maxLength: 300,
    prompt: {
      vi: 'Bài Yorushika nào bạn muốn nghe live nhất, hoặc lời nhắn cho Kodomare?',
      en: 'Which Yorushika song do you most want live, or any note for Kodomare?',
    },
    hint: {
      vi: 'Không bắt buộc — viết ngắn hay dài đều được.',
      en: 'Optional — a song title or quick note.',
    },
    placeholder: {
      vi: 'Ví dụ: Hana ni Bourei, Haru Dorobou…',
      en: 'e.g. Hana ni Bourei, Haru Dorobou…',
    },
  },
];

/** Returns only the questions visible given the visitor's current answers. */
export function visibleQuestions(answers: SurveyAnswers): SurveyQuestion[] {
  return SURVEY_QUESTIONS.filter((q) => (q.showIf ? q.showIf(answers) : true));
}

/** Strips hidden branch answers before submitting so stored responses stay clean. */
export function cleanVisibleAnswers(answers: SurveyAnswers): SurveyAnswers {
  const shown = new Set(visibleQuestions(answers).map((q) => q.id));
  const out: SurveyAnswers = {};
  for (const [key, val] of Object.entries(answers)) {
    if (!shown.has(key)) continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) out[key] = trimmed;
    } else if (Array.isArray(val) && val.length > 0) {
      out[key] = val;
    }
  }
  return out;
}
