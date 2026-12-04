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
    id: 'hanoi_area',
    kind: 'single',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn mong muốn show được tổ chức ở khu vực nào?',
      en: 'Which area of Hanoi would you prefer for the show?',
    },
    hint: {
      vi: 'Để tụi mình ưu tiên địa điểm thuận tiện di chuyển nhất.',
      en: 'Helps us pick a venue area that is easiest to reach.',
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
        sub: { vi: 'Tự điền khu vực bạn mong muốn', en: 'Type your preferred area' },
        otherText: true,
        otherPlaceholder: {
          vi: 'Nhập khu vực bạn mong muốn (vd: Đống Đa, Thanh Xuân…)',
          en: 'Type your preferred area (e.g. Đống Đa, Thanh Xuân…)',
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
    id: 'date_fit',
    kind: 'multi',
    required: true,
    showIf: (answers) => answers.location !== 'remote',
    prompt: {
      vi: 'Bạn mong muốn show được tổ chức vào ngày nào? (có thể chọn nhiều đáp án)',
      en: 'Which dates would you prefer for the show? (select all that apply)',
    },
    hint: {
      vi: 'LƯU Ý: Sự kiện chỉ diễn ra trong 1 ngày.',
      en: 'Note: The show takes place on one day only.',
    },
    options: [
      { value: '2027-04-10', label: { vi: 'Thứ 7, ngày 10/04/2027', en: 'Saturday, 10 Apr 2027' } },
      { value: '2027-04-11', label: { vi: 'Chủ Nhật, ngày 11/04/2027 (ưu tiên)', en: 'Sunday, 11 Apr 2027 (preferred)' } },
      { value: '2027-04-03', label: { vi: 'Thứ 7, ngày 03/04/2027', en: 'Saturday, 3 Apr 2027' } },
      { value: '2027-04-04', label: { vi: 'Chủ Nhật, ngày 04/04/2027', en: 'Sunday, 4 Apr 2027' } },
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
    prompt: {
      vi: 'Mức chi phí bạn sẵn sàng chi trả cho live show này?',
      en: 'What ticket price feels comfortable for this live show?',
    },
    hint: {
      vi: 'Bật mí: những "tier VIP" sẽ có quà~',
      en: 'Psst: higher VIP tiers come with exclusive gifts~',
    },
    options: [
      { value: '150k_200k', label: { vi: '150.000 - 200.000 VNĐ', en: '150,000 – 200,000 VND' } },
      { value: '200k_250k', label: { vi: '200.000 - 250.000 VNĐ', en: '200,000 – 250,000 VND' } },
      { value: '250k_300k', label: { vi: '250.000 - 300.000 VNĐ', en: '250,000 – 300,000 VND' } },
      { value: '300k_450k', label: { vi: '300.000 - 450.000 VNĐ', en: '300,000 – 450,000 VND' } },
      { value: 'any_price', label: { vi: 'Bao nhiêu cũng chơi', en: 'Any price — count me in' } },
    ],
  },
  {
    id: 'gift_bundle_budget',
    kind: 'single',
    required: true,
    prompt: {
      vi: 'Nếu chúng mình có các gói quà kỷ niệm giới hạn đi kèm vé, bạn sẵn sàng dành ngân sách ở mức nào?',
      en: 'If we offer limited-edition keepsake gift bundles with tickets, what budget feels comfortable for you?',
    },
    hint: {
      vi: 'Quà do chính team tự vẽ và chăm chút tỉ mỉ riêng cho đêm nhạc, không bán lẻ bên ngoài — xứng đáng để giữ làm kỷ niệm lâu dài.',
      en: 'Every keepsake is hand-drawn and crafted by our team just for the show, never sold separately — made to be worth keeping.',
    },
    options: [
      {
        value: 'standard_only',
        label: {
          vi: 'Mình chỉ cần vé xem diễn cơ bản thôi',
          en: 'A standard show ticket is enough for me',
        },
      },
      {
        value: '350k_500k',
        label: {
          vi: 'Khoảng 350.000đ – 500.000đ',
          en: 'Around 350,000 – 500,000 VND',
        },
      },
      {
        value: '800k_1000k',
        label: {
          vi: 'Khoảng 800.000đ – 1.000.000đ',
          en: 'Around 800,000 – 1,000,000 VND',
        },
      },
      {
        value: '1000k_1500k',
        label: {
          vi: 'Khoảng 1.000.000đ – 1.500.000đ',
          en: 'Around 1,000,000 – 1,500,000 VND',
        },
      },
      {
        value: 'depends',
        label: {
          vi: 'Tuỳ mẫu thiết kế và ngân sách lúc công bố',
          en: 'Depends on the designs & my budget at launch',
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
    id: 'other_acts',
    kind: 'multi',
    required: false,
    prompt: {
      vi: 'Ngoài Yorushika, bạn muốn thưởng thức thêm những nghệ sĩ hay thể loại nào khác trong đêm nhạc?',
      en: 'Besides Yorushika, what else would you like to see at the show?',
    },
    hint: {
      vi: 'Có thể chọn nhiều đáp án hoặc bỏ qua nếu bạn chỉ muốn nghe Yorushika.',
      en: "Select all that apply, or skip if you're here purely for Yorushika.",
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
          vi: 'Nhập tên nghệ sĩ, band hoặc thể loại bạn muốn xem…',
          en: "Type specific artists, bands, or genres you'd like to see…",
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
    hint: {
      vi: 'Không bắt buộc — viết ngắn hay dài đều được.',
      en: 'Optional — short or long, anything helps.',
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
