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
  'lang.switch': 'Ngôn ngữ / Language', // fixed, the same in both languages: above the switch and as its spoken name
  'opening.music': 'Nhạc',
  'opening.music.on': 'Nhạc đang bật',
  'opening.music.off': 'Nhạc đang tắt',

  // Header
  'header.home': 'Về đầu trang',
  'header.login': 'Đăng nhập',
  'header.logout': 'Đăng xuất',
  'header.tickets': 'Vé của tôi',
  'header.lang.en': 'EN', // the small marks beside the header's language switch
  'header.lang.vi': 'VI',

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
  'hall.count.numbers': '{sold} / {capacity}',
  'hall.count.unit': 'ghế',
  'hall.capacity.pending': '[sức chứa]',
  'hall.mark': 'Mốc {n}',
  'hall.reward.pending': '[copy needed]',

  // Last screen
  'last.support': 'Cần hỗ trợ? Viết cho chúng mình:',
  'last.when': '{date}, {time}, {venue}',

  // Labels on things that are not final
  'label.placeholder': 'placeholder',
  'label.sample': 'nội dung mẫu',

  // Pages that are not built yet (preview only)
  'stub.booking': 'Phần đặt vé chưa được dựng trong bản xem trước này.',
  'stub.tickets': 'Trang vé chưa được dựng trong bản xem trước này.',
  'stub.login': 'Trang đăng nhập chưa được dựng trong bản xem trước này.',
  'stub.back': 'Về trang chính',

  // ---- Booking. Every line below is WAITING for a read-through by the team. ----
  'label.standin': 'máy chủ giả lập',

  // The path at the top
  'booking.step.details': 'Thông tin',
  'booking.step.tier': 'Hạng vé',
  'booking.step.seats': 'Chọn ghế',
  'booking.step.pay': 'Thanh toán',
  'booking.step.done': 'Xong',
  'booking.path': 'Các bước đặt vé',
  'booking.loading': 'Đang mở quầy vé…',

  // Log in
  'login.heading': 'Đăng nhập để đặt vé',
  'login.tab.login': 'Đăng nhập',
  'login.tab.register': 'Tạo tài khoản',
  'login.email': 'Email',
  'login.password': 'Mật khẩu',
  'login.password.hint': 'Ít nhất 8 ký tự.',
  'login.submit.login': 'Đăng nhập',
  'login.submit.register': 'Tạo tài khoản',
  'login.google': 'Tiếp tục với Google',
  'login.facebook': 'Tiếp tục với Facebook',
  'login.social.wait': 'Google và Facebook chưa dùng được trong bản xem trước.',
  'login.logout': 'Đăng xuất',
  'login.signed_in': 'Bạn đang đăng nhập là',

  // Step 1: your details
  'details.heading': 'Thông tin của bạn',
  'details.name': 'Tên hoặc biệt danh',
  'details.name.hint': 'Chỉ dùng để gọi tên bạn lúc soát vé.',
  'details.phone': 'Số điện thoại',
  'details.email': 'Email',
  'details.next': 'Tiếp tục',
  'field.required': 'Cần điền ô này.',
  'field.email': 'Email chưa đúng dạng.',
  'field.phone': 'Số điện thoại chưa đúng.',
  'field.password': 'Mật khẩu cần ít nhất 8 ký tự.',

  // Step 2: tier
  'tier.heading': 'Chọn hạng vé',
  'tier.left': 'Còn {left} / {quantity} vé',
  'tier.opens.after': 'Mở bán khi {tier} hết',
  'tier.opens.at': 'Mở bán {when}',
  'tier.sold_out': 'Đã hết',
  'tier.ended': 'Đã ngừng bán',
  'tier.count': 'Số vé {tier}',
  'tier.more': 'Thêm một vé {tier}',
  'tier.fewer': 'Bớt một vé {tier}',
  'tier.next_price': 'Lên {price} từ {when}',
  'tier.max': 'Mỗi đơn tối đa {max} vé.',

  // The bar at the bottom
  'summary.tickets': '{n} vé',
  'summary.total': 'Tổng',
  'summary.to_seats': 'Chọn ghế',
  'summary.to_pay': 'Thanh toán',
  'summary.pick_more': 'Chọn thêm {n} ghế',
  'summary.back': 'Quay lại',
  'summary.label': 'Bạn đã chọn',
  'summary.seat': 'Ghế {seat}',

  // Step 3: seats
  'seats.heading': 'Chọn ghế',
  'seats.stage': 'Sân khấu',
  'seats.zoom_in': 'Phóng to',
  'seats.zoom_out': 'Thu nhỏ',
  'seats.reset': 'Xem cả khán phòng',
  'seats.legend.free': 'Còn trống',
  'seats.legend.yours': 'Ghế của bạn',
  'seats.legend.taken': 'Đã có người',
  'seats.seat': 'Hàng {row}, ghế {number}',
  'seats.seat.free': 'còn trống',
  'seats.seat.yours': 'bạn đã chọn',
  'seats.seat.taken': 'đã có người',
  'seats.level.downstairs': 'Tầng dưới',
  'seats.level.upstairs': 'Tầng trên',
  'seats.standin': 'Sơ đồ mẫu, chưa phải rạp thật.',
  'seats.loading': 'Đang trải sơ đồ ghế…',
  'seats.map': 'Sơ đồ ghế',

  // Step 4: pay
  'pay.heading': 'Chuyển khoản',
  'pay.order': 'Mã đơn',
  'pay.bank': 'Ngân hàng',
  'pay.account': 'Số tài khoản',
  'pay.account_name': 'Chủ tài khoản',
  'pay.amount': 'Số tiền',
  'pay.note': 'Nội dung chuyển khoản',
  'pay.copy': 'Chép',
  'pay.copied': 'Đã chép',
  'pay.copy.what': 'Chép {what}',
  'pay.save_qr': 'Lưu ảnh QR',
  'pay.hold': 'Ghế được giữ thêm {time}',
  'pay.no_refund': 'Vé đã mua không được hoàn lại.',
  'pay.waiting': 'Trang này tự nhận ra khi tiền về.',
  'pay.no_account': 'Tài khoản nhận tiền chưa được cài. Bản xem trước dùng nút thử bên dưới.',
  'pay.test': 'Giả lập đã chuyển khoản',
  'pay.cancel': 'Huỷ đơn và chọn lại ghế',
  'pay.expired.title': 'Hết thời gian giữ ghế',
  'pay.expired.body': 'Ghế đã được trả lại. Nếu bạn đã chuyển khoản, vé vẫn về khi ghế còn trống. Không thấy vé thì viết cho {email}.',
  'pay.expired.again': 'Chọn lại ghế',

  // Step 5: done
  'done.stamp': 'Đã thanh toán',
  'done.heading': 'Vé đã về tài khoản của bạn',
  'done.tickets': 'Xem vé',
  'done.again': 'Đặt thêm vé',

  // What went wrong, by the server's code. Says what happened and what to do next.
  'error.network': 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
  'error.bad_response': 'Máy chủ trả lời lạ. Thử lại sau ít phút.',
  'error.bad_request': 'Có thông tin chưa hợp lệ. Xem lại rồi thử lại.',
  'error.login_needed': 'Phiên đăng nhập đã hết. Đăng nhập lại để tiếp tục.',
  'error.wrong_login': 'Email hoặc mật khẩu không đúng.',
  'error.email_taken': 'Email này đã có tài khoản. Hãy đăng nhập.',
  'error.too_many_attempts': 'Thử sai quá nhiều lần. Chờ ít phút rồi thử lại.',
  'error.confirm_email': 'Hãy mở thư xác nhận trong hộp thư của bạn, rồi đăng nhập lại.',
  'error.seat_taken': 'Ghế {seats} vừa có người khác giữ. Chọn ghế khác nhé.',
  'error.seat_blocked': 'Ghế {seats} không còn bán. Chọn ghế khác nhé.',
  'error.tier_not_on_sale': 'Hạng vé này hiện không mở bán. Chọn hạng khác.',
  'error.tier_sold_out': 'Hạng vé này không còn đủ vé. Giảm số lượng hoặc chọn hạng khác.',
  'error.too_many_seats': 'Mỗi đơn tối đa {max} ghế.',
  'error.order_not_held': 'Đơn này không còn chờ thanh toán.',
  'error.not_allowed': 'Tài khoản này không được làm việc đó.',
  'error.not_found': 'Không tìm thấy.',
  'error.not_yet': 'Phần này chưa dùng được.',
  'error.not_configured': 'Máy chủ chưa cài xong phần này.',
  'error.checked_in': 'Vé này đã soát rồi nên không đổi tên được.',
  'error.retry': 'Thử lại',
  'error.dismiss': 'Đóng',
} as const;

export type MessageKey = keyof typeof vi;
