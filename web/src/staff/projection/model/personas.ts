/*
  A readable example person for a tile, made up from the seed. Every card is
  badged EXAMPLE PERSONA: the name, exact age and school or job are invented to
  make the numbers human, never taken from anyone. Real survey answers show
  only an alias and their answer buckets.
*/
import { hash32 } from './rng';
import { S } from './rng';

const FAMILY = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô', 'Dương', 'Lý', 'Phan', 'Trịnh'];
const MIDDLE = ['Minh', 'Thu', 'Ngọc', 'Đức', 'Khánh', 'Thanh', 'Hải', 'Quang', 'Bảo', 'Phương', 'Gia', 'Hoài', 'Tuệ', 'An'];
const GIVEN = ['Anh', 'Huy', 'Linh', 'Trang', 'Nam', 'Vy', 'Long', 'Hà', 'Phong', 'My', 'Dương', 'Tâm', 'Khoa', 'Châu', 'Ngân', 'Sơn', 'Hân', 'Quân', 'Nhi', 'Tú'];

const HIGH_SCHOOLS: Record<string, string[]> = {
  tay_ho: ['THPT Chu Văn An', 'THPT Tây Hồ'],
  central: ['THPT Việt Đức', 'THPT Trần Phú', 'THPT Phan Đình Phùng'],
  cau_giay: ['THPT Yên Hòa', 'THPT Cầu Giấy'],
  other: ['THPT Kim Liên', 'THPT Nhân Chính', 'THPT Lê Quý Đôn - Hà Đông'],
  out_of_town: ['THPT chuyên Trần Phú (Hải Phòng)', 'THPT chuyên Bắc Ninh', 'THPT chuyên Lê Hồng Phong (Nam Định)'],
};
const UNIVERSITIES: Record<string, string[]> = {
  tay_ho: ['HUST', 'UET-VNU', 'NEU'],
  central: ['HUST', 'NEU', 'NUCE'],
  cau_giay: ['UET-VNU', 'ULIS', 'AJC', 'HNUE'],
  other: ['FTU', 'HANU', 'PTIT', 'FPT University'],
  out_of_town: ['ĐH Hàng hải (Hải Phòng)', 'ĐH Thái Nguyên', 'ĐH Vinh'],
};
const JOBS = ['Junior developer', 'Designer', 'Office staff', 'Freelancer', 'Teacher', 'Barista', 'Marketing executive', 'Accountant', 'Sound engineer', 'Illustrator'];

export type Persona = { name: string; age: number; occupation: string };

export function personaFor(seed: number, agent: number, ageBand: number, area: string): Persona {
  const h = (k: number) => hash32(seed, agent, k, S.persona);
  const name = `${FAMILY[h(1) % FAMILY.length]} ${MIDDLE[h(2) % MIDDLE.length]} ${GIVEN[h(3) % GIVEN.length]}`;
  const age = ageBand === 0 ? 15 + (h(4) % 3) : ageBand === 1 ? 18 + (h(4) % 8) : ageBand === 2 ? 26 + (h(4) % 5) : 31 + (h(4) % 8);
  let occupation: string;
  if (age < 18) {
    const list = HIGH_SCHOOLS[area] ?? HIGH_SCHOOLS.central!;
    occupation = `${list[h(5) % list.length]}, lớp ${age - 5}`;
  } else if (age <= 22 || (age <= 25 && h(6) % 3 !== 0)) {
    const list = UNIVERSITIES[area] ?? UNIVERSITIES.central!;
    occupation = `Student, ${list[h(5) % list.length]}`;
  } else {
    occupation = JOBS[h(5) % JOBS.length] ?? 'Office staff';
  }
  return { name, age, occupation };
}

export function realAlias(ord: number): string {
  return `REAL SURVEY #R-${String(ord).padStart(3, '0')}`;
}
