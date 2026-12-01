// Renders the three made-up cases into bot/samples/ so the look can be judged:
// kpi-<case>.png (the picture) and kpi-<case>.md (the words that would go with it).
// Also writes sale-pings.md: what the one-line sale pings look like.
//
//   npm run samples            (Vietnamese)
//   npm run samples -- en      (English, written as *-en.*)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WORDS } from '../copy.ts';
import { buildKpiPost } from '../kpi/post.ts';
import { loadPlan } from '../plan.ts';
import type { Lang } from '../settings.ts';
import { FixtureSource } from '../sources/fixture.ts';
import { newTicketNumbers, SalePinger } from '../salePing.ts';

const lang: Lang = process.argv[2] === 'en' ? 'en' : 'vi';
const suffix = lang === 'vi' ? '' : '-en';
const dir = fileURLToPath(new URL('../../samples/', import.meta.url));
const plan = loadPlan();

for (const name of ['ahead', 'on-track', 'behind']) {
  const source = new FixtureSource(name);
  const post = buildKpiPost(plan, await source.snapshot(), lang, true);
  writeFileSync(`${dir}kpi-${name}${suffix}.png`, post.png);
  writeFileSync(
    `${dir}kpi-${name}${suffix}.md`,
    `# KPI post, made-up case "${name}"\n\nWhat the bot would post with \`kpi-${name}${suffix}.png\`:\n\n` +
      '```\n' + post.text + '\n```\n',
  );
  console.log(`${name}: ${post.kpi.status}, sold ${post.kpi.sold}, ${post.png.length} bytes`);
}

// Sale pings, as if the "behind" case's count went from 117 to 118 in the day,
// then on to 120 during quiet hours.
const lines: string[] = [];
const pinger = new SalePinger(plan.capacity, WORDS[lang], (line) => lines.push(line));
pinger.handle(newTicketNumbers(117, 118), false);
pinger.handle(newTicketNumbers(118, 120), true);
pinger.flushHeld();
writeFileSync(
  `${dir}sale-pings${suffix}.md`,
  '# Sale pings\n\nOne line per paid ticket. During quiet hours they are held and rolled into one line at the end of quiet hours.\n\n' +
    '```\n' + lines.join('\n') + '\n```\n',
);
console.log(lines.join('\n'));
