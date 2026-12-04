// Where posts go while posting to Discord is off: bot/outbox/ (not committed).
// One .png and one .md per KPI or fund post, and one running sales.log for the sale pings.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pad2, vnParts } from './time.ts';

export const OUTBOX_DIR = fileURLToPath(new URL('../outbox/', import.meta.url));

function stamp(d: Date): string {
  const p = vnParts(d);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}_${pad2(p.hour)}${pad2(p.minute)}`;
}

export function writeKpiToOutbox(when: Date, text: string, png: Buffer): string {
  mkdirSync(OUTBOX_DIR, { recursive: true });
  const base = `${OUTBOX_DIR}${stamp(when)}_kpi`;
  writeFileSync(`${base}.png`, png);
  writeFileSync(`${base}.md`, `${text}\n`);
  return `${base}.png`;
}

export function writeFundToOutbox(when: Date, text: string, png: Buffer): string {
  mkdirSync(OUTBOX_DIR, { recursive: true });
  const base = `${OUTBOX_DIR}${stamp(when)}_fund`;
  writeFileSync(`${base}.png`, png);
  writeFileSync(`${base}.md`, `${text}\n`);
  return `${base}.png`;
}

export function appendSaleToOutbox(when: Date, line: string): void {
  mkdirSync(OUTBOX_DIR, { recursive: true });
  appendFileSync(`${OUTBOX_DIR}sales.log`, `${stamp(when)}  ${line}\n`);
}
