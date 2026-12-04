// Builds one SePay fund ("sao kê") post from the current fund data source and writes it to bot/outbox/. Never posts.
//
//   npm run fund
//   FUND_FIXTURE=summary npm run fund   (bash)   /   $env:FUND_FIXTURE='summary'; npm run fund   (PowerShell)
import { buildFundPost } from '../fund/post.ts';
import { makeFundSource } from '../fund/source.ts';
import { writeFundToOutbox } from '../outbox.ts';
import { loadSettings } from '../settings.ts';

const s = loadSettings();
const source = makeFundSource(s);
const { snapshot, kind } = await source.snapshot();
const post = buildFundPost(snapshot, s.lang, kind);
const file = writeFundToOutbox(new Date(), post.text, post.png);
console.log(`${source.label}: balance=${snapshot.balanceVnd}, tx=${snapshot.txCount}`);
console.log(post.text);
console.log(`written: ${file}`);
