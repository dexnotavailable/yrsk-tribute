/*
  Display-only line-break care for survey text. The stored values never change; this only swaps
  some ordinary spaces and hyphens for non-breaking ones so a narrow phone does not leave a short
  last word alone on a line or split a place or genre name.
*/
const NBSP = '\u00a0';
const NB_HYPHEN = '\u2011';

// Hanoi district and place names that must stay on one line.
const PLACES = ['Hai Bà Trưng', 'Hoàn Kiếm', 'Ba Đình', 'Tây Hồ', 'Cầu Giấy', 'Đống Đa', 'Thanh Xuân', 'Hà Nội'];

export function keepTogether(text: string): string {
  let out = text;
  for (const place of PLACES) out = out.split(place).join(place.replace(/ /g, NBSP));
  // Genre names never split at their hyphen: J-Pop, J-Rock, V-Rock.
  out = out.replace(/\b([JV])-(Pop|Rock)\b/g, `$1${NB_HYPHEN}$2`);
  // A currency unit stays with its number.
  out = out.replace(/ (VNĐ|VND)\b/g, `${NBSP}$1`);
  // A two-word aside in brackets stays whole: "(ưu tiên)", "(not just rock)" is three, left alone.
  out = out.replace(/\(([^()\s]+) ([^()\s]+)\)/g, `($1${NBSP}$2)`);
  // A short last word (up to four letters) never sits alone: "thôi", "xem", "VNĐ".
  out = out.replace(/ (\S{1,4})$/u, `${NBSP}$1`);
  return out;
}
