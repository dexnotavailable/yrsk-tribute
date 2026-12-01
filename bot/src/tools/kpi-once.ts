// Builds one KPI post from the current data source and writes it to bot/outbox/. Never posts.
//
//   npm run kpi
//   FIXTURE=ahead npm run kpi        (bash)   /   $env:FIXTURE='ahead'; npm run kpi   (PowerShell)
import { buildKpiPost } from '../kpi/post.ts';
import { writeKpiToOutbox } from '../outbox.ts';
import { loadPlan } from '../plan.ts';
import { loadSettings } from '../settings.ts';
import { makeSource } from '../sources/index.ts';

const s = loadSettings();
const source = makeSource(s);
const post = buildKpiPost(loadPlan(), await source.snapshot(), s.lang, true);
const file = writeKpiToOutbox(new Date(), post.text, post.png);
console.log(`${source.label}: ${post.kpi.status}, ${post.kpi.sold}/${post.kpi.capacity}`);
console.log(post.text);
console.log(`written: ${file}`);
