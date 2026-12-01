/*
  Every Vietnamese line on the public site lives in this file.
  Rules (docs/design.md, "Words"): sentence case, short, a fact or an action.
  No all-capitals. A line nobody on the team has written yet is '[copy needed]'.
  Lines marked WAITING are candidates that Dex has not approved yet.
*/
export const vi = {
  // The opening
  'boot.loading': 'Đang lên dây đàn…', // WAITING: candidate 1. Candidate 2: 'Chờ xíu, mây đang bay tới…'
  'opening.continue.tap': 'Chạm để tiếp tục',
  'opening.continue.click': 'Bấm để tiếp tục',
  'opening.wait': 'Đang lên dây đàn…', // WAITING: same line as boot.loading
  'opening.lang': 'Ngôn ngữ',
  'opening.lang.en': 'English',
  'opening.lang.vi': 'Tiếng Việt',
  'opening.music': 'Nhạc',
  'opening.music.on': 'Nhạc đang bật',
  'opening.music.off': 'Nhạc đang tắt',

  // Header
  'header.home': 'Về đầu trang',
  'header.login': 'Đăng nhập',
  'header.logout': 'Đăng xuất',
  'header.tickets': 'Vé của tôi',

  // Poster
  'poster.kicker': 'Yorushika Tribute',
  'poster.band': 'kodomare band',
  'poster.book': 'Đặt vé',
  'poster.programme': 'Xem chương trình',
  'poster.tickets': 'Xem vé',
  'poster.time': '{date}, {time}',
  'poster.venue.pending': '[Tên rạp]',
  'poster.title.note': 'tên tạm',

  // Programme
  'programme.heading': 'Chương trình',
  'programme.set': 'Phần {n}',
  'programme.guest': 'Khách mời {n}',
  'programme.hidden': 'Bài hát chưa công bố',
  'programme.doors': 'Mở cửa {time}',
  'programme.ends': 'Kết thúc {time}',

  // Guest bands
  'guests.heading': 'Ban nhạc khách mời',
  'guests.soon': 'Sắp công bố',
  'guests.name.pending': '[Tên ban nhạc]',

  // Good to know
  'know.heading': 'Cần biết',
  'know.ages.title': 'Mọi lứa tuổi',
  'know.ages.body': 'Ai cũng vào được, không giới hạn tuổi.',
  'know.parking.title': 'Gửi xe',
  'know.parking.body': '[copy needed]', // depends on the venue, which is not chosen yet
  'know.refund.title': 'Không hoàn vé',
  'know.refund.body': 'Vé đã mua không được hoàn lại.',

  // Seats sold
  'hall.heading': 'Số ghế đã bán',
  'hall.count': '{sold} / {capacity} ghế',
  'hall.capacity.pending': '[sức chứa]',
  'hall.mark': 'Mốc {n}',
  'hall.reward.pending': '[copy needed]',

  // Last screen
  'last.support': 'Cần hỗ trợ? Viết cho chúng mình:',

  // Labels on things that are not final
  'label.placeholder': 'placeholder',
  'label.sample': 'nội dung mẫu',

  // Pages that are not built yet (preview only)
  'stub.booking': 'Phần đặt vé chưa được dựng trong bản xem trước này.',
  'stub.tickets': 'Trang vé chưa được dựng trong bản xem trước này.',
  'stub.login': 'Trang đăng nhập chưa được dựng trong bản xem trước này.',
  'stub.back': 'Về trang chính',
} as const;

export type MessageKey = keyof typeof vi;
