// Writes the stand-in hall: venue/stand-in-hall.csv and venue/stand-in-hall.json.
// NOT the real venue. Rạp Đại Nam is reported to have rows A to O downstairs and P to S upstairs;
// the seat counts per row below are guesses that add up to 400. Replace both files with the
// venue's real chart when it arrives. Run: npm run make-hall, then npm run make-seed to turn it
// into a new migration.
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverPath = (p: string) => resolve(dirname(fileURLToPath(import.meta.url)), '..', p);

const SEAT = 10;          // one seat is 10 units wide
const AISLE = 20;         // one centre aisle splits every row into left and right
const ROW_PITCH = 12;     // distance between rows
const LEVEL_GAP = 30;     // extra space between downstairs and upstairs
const DOWNSTAIRS = 'ABCDEFGHIJKLMNO'.split('').map((row) => ({ row, seats: 22 }));
const UPSTAIRS = [{ row: 'P', seats: 16 }, { row: 'Q', seats: 18 }, { row: 'R', seats: 18 }, { row: 'S', seats: 18 }];
const WIDTH = 22 * SEAT + AISLE;

const lines = ['seat_id,level,block,row,number,x,y,zone'];
let y = SEAT / 2;
for (const [level, rows] of [['downstairs', DOWNSTAIRS], ['upstairs', UPSTAIRS]] as const) {
  if (level === 'upstairs') y += LEVEL_GAP;
  for (const { row, seats } of rows) {
    const half = seats / 2;
    const offset = (WIDTH - (seats * SEAT + AISLE)) / 2;
    for (let n = 1; n <= seats; n++) {
      const left = n <= half;
      const x = offset + SEAT / 2 + (n - 1) * SEAT + (left ? 0 : AISLE);
      lines.push([`${row}${n}`, level, left ? 'left' : 'right', row, n, x, y, ''].join(','));
    }
    y += ROW_PITCH;
  }
}

writeFileSync(serverPath('../venue/stand-in-hall.csv'), lines.join('\n') + '\n');
writeFileSync(serverPath('../venue/stand-in-hall.json'), JSON.stringify({
  id: 'stand-in-hall',
  name: 'Stand-in hall (not the real venue)',
  standIn: true,
  note: 'Made up to build against. Rows A-O downstairs and P-S upstairs follow reports about Rạp Đại Nam; seats per row are guesses. Replace with the venue chart.',
  seatsFile: 'stand-in-hall.csv',
  levels: [
    { id: 'downstairs', rows: DOWNSTAIRS.map((r) => r.row) },
    { id: 'upstairs', rows: UPSTAIRS.map((r) => r.row) },
  ],
  width: WIDTH,
}, null, 2) + '\n');
console.log(`Wrote ${lines.length - 1} seats to venue/stand-in-hall.csv`);
