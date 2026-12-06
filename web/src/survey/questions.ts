/*
  Declarative branching survey schema for Kodomare Wave 2.
  Supports `single`, `multi`, and `text` questions with `showIf(answers)` branching
  and inline `otherText` free-text input on choice options.
  Every string is bilingual (Vietnamese first, English second).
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
  /** Reveals an inline text input when this option is selected (stored under `<questionId>_other`). */
  otherText?: boolean;
  /** Placeholder text for the inline `otherText` input. */
  otherPlaceholder?: LocalText;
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

/** Answer key used to store custom text entered for an `otherText` option. */
export function otherAnswerKey(questionId: string): string {
  return `${questionId}_other`;
}

export const SURVEY_QUESTIONS: readonly SurveyQuestion[] = [
  {
    id: 'location',
    kind: 'single',
    required: true,
    prompt: {
      vi: 'Tháng 4/2027 bạn có ở Hà Nội không?',
      en: 'Will you be in Hanoi in April 2027?',
    },
    options: [
      { value: 'hanoi', label: { vi: 'Ở Hà Nội', en: 'Living in Hanoi' } },
      { value: 'travel', label: { vi: 'Từ tỉnh/TP khác ra Hà Nội xem', en: 'Traveling to Hanoi for the show' } },
      { value: 'unsure', label: { vi: 'Chưa chắc, còn xem lịch', en: 'Not sure yet — depends on schedule' } },
      { value: 'remote', label: { vi: 'Không thể tới Hà Nội đợt đó', en: 'Cannot be in Hanoi then' } },
    ],
  },
  {
    id: 'hanoi_area',
    kind: 'multi',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn mong muốn show được tổ chức ở khu vực nào?',
      en: 'Which areas of Hanoi would you prefer for the show?',
    },
    hint: {
      vi: 'Có thể chọn nhiều khu vực.',
      en: 'You can pick more than one.',
    },
    options: [
      { value: 'tay_ho', label: { vi: 'Khu vực Tây Hồ', en: 'Tây Hồ area' } },
      {
        value: 'central',
        label: {
          vi: 'Khu vực Hoàn Kiếm / Ba Đình / Hai Bà Trưng',
          en: 'Hoàn Kiếm / Ba Đình / Hai Bà Trưng',
        },
      },
      { value: 'cau_giay', label: { vi: 'Khu vực Cầu Giấy', en: 'Cầu Giấy area' } },
      {
        value: 'other',
        label: { vi: 'Khác', en: 'Other' },
        otherText: true,
        otherPlaceholder: {
          vi: 'vd: Đống Đa, Thanh Xuân…',
          en: 'e.g. Đống Đa, Thanh Xuân…',
        },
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
    id: 'venue_vibe',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn thích show kiểu nào hơn?',
      en: 'What kind of show do you prefer?',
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
    id: 'date_fit',
    kind: 'multi',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn mong muốn show được tổ chức vào ngày nào?',
      en: 'Which dates would work for you?',
    },
    hint: {
      vi: 'Sự kiện chỉ diễn ra trong 1 ngày.',
      en: 'The show takes place on one day only.',
    },
    options: [
      { value: '2027-04-03', label: { vi: 'Thứ 7, 03/04/2027', en: 'Saturday, 3 Apr 2027' } },
      { value: '2027-04-04', label: { vi: 'Chủ Nhật, 04/04/2027', en: 'Sunday, 4 Apr 2027' } },
      { value: '2027-04-10', label: { vi: 'Thứ 7, 10/04/2027', en: 'Saturday, 10 Apr 2027' } },
      { value: '2027-04-11', label: { vi: 'Chủ Nhật, 11/04/2027', en: 'Sunday, 11 Apr 2027' } },
    ],
  },
  {
    id: 'time_slot',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn tiện đi xem vào khung giờ nào hơn?',
      en: 'What time of day works better for you?',
    },
    options: [
      { value: 'afternoon', label: { vi: 'Chiều (14:00 – 17:30)', en: 'Afternoon (14:00 – 17:30)' } },
      { value: 'evening', label: { vi: 'Tối (18:00 – 21:30)', en: 'Evening (18:00 – 21:30)' } },
      { value: 'either', label: { vi: 'Chiều hay tối đều được', en: 'Either works for me' } },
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
      vi: 'Giá vé cao nhất bạn vẫn sẵn sàng mua là bao nhiêu?',
      en: "What's the highest ticket price you'd still buy?",
    },
    hint: {
      vi: 'Các hạng VIP cao hơn sẽ có kèm quà kỷ niệm.',
      en: 'Higher VIP tiers come with keepsake gifts.',
    },
    options: [
      { value: '150k', label: { vi: '150.000đ', en: '150,000 VND' } },
      { value: '200k', label: { vi: '200.000đ', en: '200,000 VND' } },
      { value: '250k', label: { vi: '250.000đ', en: '250,000 VND' } },
      { value: '350k', label: { vi: '350.000đ', en: '350,000 VND' } },
      { value: '450k_plus', label: { vi: '450.000đ trở lên', en: '450,000 VND or more' } },
    ],
  },
  {
    id: 'purchase_intent',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Khi vé mở bán, bạn sẽ…',
      en: "When tickets go on sale, you'll probably…",
    },
    options: [
      { value: 'first_week', label: { vi: 'Mua ngay tuần đầu mở bán', en: 'Buy in the first week' } },
      { value: 'closer_to_date', label: { vi: 'Chắc chắn đi, nhưng gần ngày mới mua', en: 'Going for sure, buying closer to the date' } },
      { value: 'depends', label: { vi: 'Còn tùy lịch và bạn đi cùng', en: "Depends on my schedule and who's coming" } },
      { value: 'just_looking', label: { vi: 'Chỉ xem thử trước thôi', en: 'Just looking for now' } },
    ],
  },
  {
    id: 'gift_bundle_budget',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Nếu có gói combo vé kèm quà kỷ niệm giới hạn, bạn sẵn sàng chi tầm bao nhiêu?',
      en: 'If we offer a limited ticket + keepsake gift bundle, how much would you spend?',
    },
    hint: {
      vi: 'Tính tổng cả vé và quà. Quà do tụi mình làm riêng cho show, không bán lẻ.',
      en: 'Total for ticket and gifts together. Made just for the show, not sold separately.',
    },
    options: [
      {
        value: 'standard_only',
        label: {
          vi: 'Mình chỉ cần vé thường thôi',
          en: 'Just a standard ticket is enough',
        },
      },
      {
        value: '400k_600k',
        label: {
          vi: 'Khoảng 400.000 – 600.000đ',
          en: 'Around 400,000 – 600,000 VND',
        },
      },
      {
        value: '800k_1000k',
        label: {
          vi: 'Khoảng 800.000 – 1.000.000đ',
          en: 'Around 800,000 – 1,000,000 VND',
        },
      },
      {
        value: '1200k_1500k',
        label: {
          vi: 'Khoảng 1.200.000 – 1.500.000đ',
          en: 'Around 1,200,000 – 1,500,000 VND',
        },
      },
      {
        value: 'depends',
        label: {
          vi: 'Tùy mẫu quà lúc công bố',
          en: 'Depends on the designs at launch',
        },
      },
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
    options: [
      { value: 'tshirt', label: { vi: 'Áo thun tribute', en: 'Tribute T-shirt' } },
      { value: 'lightstick', label: { vi: 'Lightstick / vòng tay', en: 'Lightstick / wristband' } },
      { value: 'charm', label: { vi: 'Móc khoá / charm acrylic', en: 'Acrylic charm / keychain' } },
      { value: 'postcard', label: { vi: 'Poster / bộ postcard art', en: 'Poster / art postcard set' } },
      { value: 'tote', label: { vi: 'Túi tote vải', en: 'Canvas tote bag' } },
    ],
  },
  {
    id: 'other_acts',
    kind: 'multi',
    required: false,
    prompt: {
      vi: 'Ngoài Yorushika, bạn muốn thưởng thức thêm những nghệ sĩ hay thể loại nào khác trong đêm nhạc?',
      en: 'Besides Yorushika, what else would you like to see at the show?',
    },
    options: [
      {
        value: 'v_rock',
        label: { vi: 'V-Rock', en: 'V-Rock' },
        sub: { vi: 'Rock Việt / Indie Rock Việt', en: 'Vietnamese rock / indie rock' },
      },
      {
        value: 'j_pop_rock',
        label: { vi: 'Các nghệ sĩ J-Pop / J-Rock khác', en: 'Other J-Pop / J-Rock artists' },
        sub: {
          vi: 'ZUTOMAYO, YOASOBI, Eve, RADWIMPS, Official HIGE DANDism…',
          en: 'ZUTOMAYO, YOASOBI, Eve, RADWIMPS, Official HIGE DANDism…',
        },
      },
      {
        value: 'other_genres',
        label: { vi: 'Thể loại khác (không chỉ riêng rock)', en: 'Other genres (not just rock)' },
        sub: {
          vi: 'Acoustic, city pop, ballad, jazz, anime soundtrack…',
          en: 'Acoustic, city pop, ballad, jazz, anime soundtrack…',
        },
      },
      {
        value: 'other',
        label: { vi: 'Khác / gợi ý cụ thể', en: 'Other / specific suggestion' },
        otherText: true,
        otherPlaceholder: {
          vi: 'Nghệ sĩ, band hoặc thể loại…',
          en: 'Artists, bands or genres…',
        },
      },
    ],
  },
  {
    id: 'staff_note',
    kind: 'text',
    required: false,
    maxLength: 500,
    prompt: {
      vi: 'Bạn còn muốn góp ý, nhắn gửi hay đề xuất thêm điều gì với tụi mình (BTC) không?',
      en: "Anything else you'd like to add, suggest, or send to the staff team?",
    },
    placeholder: {
      vi: 'Mọi ý tưởng về địa điểm, quà tặng, bài hát hay lời nhắn cho Kodomare…',
      en: 'Any ideas on venue, gifts, setlist, or a message for the Kodomare crew…',
    },
  },
];

/** Returns only the questions visible given the visitor's current answers. */
export function visibleQuestions(answers: SurveyAnswers): SurveyQuestion[] {
  return SURVEY_QUESTIONS.filter((q) => (q.showIf ? q.showIf(answers) : true));
}

/** Strips hidden branch answers before submitting so stored responses stay clean. */
export function cleanVisibleAnswers(answers: SurveyAnswers): SurveyAnswers {
  const shown = visibleQuestions(answers);
  const out: SurveyAnswers = {};

  for (const q of shown) {
    const val = answers[q.id];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) out[q.id] = trimmed;
    } else if (Array.isArray(val) && val.length > 0) {
      out[q.id] = val;
    }

    const hasSelectedOther = (q.options ?? []).some(
      (opt) =>
        opt.otherText &&
        (q.kind === 'single' ? val === opt.value : Array.isArray(val) && val.includes(opt.value)),
    );
    if (hasSelectedOther) {
      const otherKey = otherAnswerKey(q.id);
      const otherVal = answers[otherKey];
      if (typeof otherVal === 'string' && otherVal.trim()) {
        out[otherKey] = otherVal.trim();
      }
    }
  }

  return out;
}
