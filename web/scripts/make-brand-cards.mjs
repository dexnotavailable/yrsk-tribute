/*
  Generates Kodomare's own branded static PNGs in web/public/:
  - og-teaser.png (1200x630): 05/01 Official Announcement Postcard Open Graph card matching
    the live teaser landing (hiwaeri's extracted vector artwork + creased cotton paper +
    SVN-Calling Code Early Bird date; zero temporary survey CTA so link previews stay valid
    after 07/01 survey close, and zero unreleased prices or venue address).
  - kodomare-icon-512.png (512x512): dark square stacked Kodomare mark (iOS apple-touch-icon & Discord OAuth icon)

  Run from web/:  node scripts/make-brand-cards.mjs [--og-only]
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const ogOnly = process.argv.includes('--og-only');

function findBrowser() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No local Chromium/Edge binary found to render brand PNGs.');
}

function readDataUrl(relPath, mime) {
  const buf = fs.readFileSync(path.join(webRoot, relPath));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const callingReg = readDataUrl('public/fonts/svn-calling-code-regular.otf', 'font/otf');
const callingBold = readDataUrl('public/fonts/svn-calling-code-bold.otf', 'font/otf');
const paperUrl = readDataUrl('public/postcard/paper-texture.webp', 'image/webp');
const airmailLeft = readDataUrl('public/postcard/airmail-left.svg', 'image/svg+xml');
const airmailTop = readDataUrl('public/postcard/airmail-top.svg', 'image/svg+xml');
const airmailRight = readDataUrl('public/postcard/airmail-right.svg', 'image/svg+xml');
const date0404 = readDataUrl('public/postcard/date-0404.svg', 'image/svg+xml');
const jpKodomare = readDataUrl('public/postcard/jp-kodomare.svg', 'image/svg+xml');
const stampsCluster = readDataUrl('public/postcard/stamps-cluster.svg', 'image/svg+xml');
const heroLockup = readDataUrl('public/postcard/hero-lockup.svg', 'image/svg+xml');
const jpKimiE = readDataUrl('public/postcard/jp-kimi-e.svg', 'image/svg+xml');
const logoDataUrl = readDataUrl('public/brand/kodomare-logo-website.webp', 'image/webp');

const ogHtml = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'SVN-Calling Code';
    font-style: normal;
    font-weight: 400;
    src: url('${callingReg}') format('opentype');
  }
  @font-face {
    font-family: 'SVN-Calling Code';
    font-style: normal;
    font-weight: 700;
    src: url('${callingBold}') format('opentype');
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background-color: #f4f6f7;
    background-image: url('${paperUrl}');
    background-size: cover;
    background-position: center;
    color: #2e5389;
    font-family: 'SVN-Calling Code', monospace;
    -webkit-font-smoothing: antialiased;
    position: relative;
    isolation: isolate;
  }
  body::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 10;
    pointer-events: none;
    background-image: url('${paperUrl}');
    background-size: cover;
    background-position: center;
    filter: brightness(0.55) contrast(2.4);
    mix-blend-mode: soft-light;
    opacity: 0.6;
  }
  img { display: block; position: absolute; mix-blend-mode: multiply; filter: saturate(0.9) brightness(1.05); }
  .airmail-left { left: 0; top: 0; height: 630px; width: 13px; object-fit: cover; object-position: left top; }
  .airmail-top { top: 0; left: 287px; width: 473px; height: auto; }
  .airmail-right { top: 0; right: 0; width: 13px; height: auto; }
  .date { left: 50px; top: 24px; width: 326px; height: auto; }
  .jp-left { left: 0; top: 58px; height: 468px; width: auto; }
  .stamps { right: 0; top: 20px; width: 448px; height: auto; }
  .hero { left: 356px; top: 168px; width: 644px; height: auto; }
  .jp-right { right: 0; bottom: 26px; width: 164px; height: auto; }
  .eb {
    position: absolute;
    right: 196px;
    bottom: 92px;
    text-align: right;
    mix-blend-mode: multiply;
    filter: saturate(0.9) brightness(1.05);
  }
  .eb-label {
    font-size: 29px;
    font-weight: 400;
    letter-spacing: 0.13em;
    line-height: 1.28;
    text-transform: uppercase;
  }
  .eb-time {
    margin-top: 4px;
    font-size: 29px;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.24;
    color: #333333;
  }
  .eb-dot {
    color: #2e5389;
  }
  .disclaimer {
    position: absolute;
    left: 34px;
    bottom: 18px;
    font-size: 11px;
    line-height: 1.42;
    color: rgba(46, 83, 137, 0.85);
    mix-blend-mode: multiply;
    filter: saturate(0.9) brightness(1.05);
  }
</style>
</head>
<body>
  <img src="${airmailLeft}" class="airmail-left" alt="" />
  <img src="${airmailTop}" class="airmail-top" alt="" />
  <img src="${airmailRight}" class="airmail-right" alt="" />
  <img src="${date0404}" class="date" alt="" />
  <img src="${jpKodomare}" class="jp-left" alt="" />
  <img src="${stampsCluster}" class="stamps" alt="" />
  <img src="${heroLockup}" class="hero" alt="" />
  <img src="${jpKimiE}" class="jp-right" alt="" />
  <div class="eb">
    <p class="eb-label">MỞ BÁN VÉ EARLY BIRD</p>
    <p class="eb-time">20:00<span class="eb-dot"> · </span>10.01.2027</p>
  </div>
  <p class="disclaimer">
    Sự kiện fan-made tribute không chính thức, không trực thuộc Yorushika.<br />
    Toàn bộ bản quyền âm nhạc thuộc về Yorushika và Universal Music Japan.
  </p>
</body>
</html>`;

const iconHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 512px;
    height: 512px;
    overflow: hidden;
    background-color: #191B20;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .logo-stacked {
    display: block;
    width: 424px;
    height: auto;
  }
</style>
</head>
<body>
  <img src="${logoDataUrl}" alt="Kodomare" class="logo-stacked" />
</body>
</html>`;

const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
try {
  const ogPage = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await ogPage.setContent(ogHtml, { waitUntil: 'load' });
  await ogPage.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await ogPage.screenshot({ path: path.join(webRoot, 'public/og-teaser.png'), type: 'png' });
  await ogPage.close();

  if (!ogOnly) {
    const iconPage = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
    await iconPage.setContent(iconHtml, { waitUntil: 'load' });
    await iconPage.screenshot({ path: path.join(webRoot, 'public/kodomare-icon-512.png'), type: 'png' });
    await iconPage.close();
  }

  console.log(
    ogOnly
      ? 'Generated web/public/og-teaser.png (1200x630).'
      : 'Generated web/public/og-teaser.png (1200x630) and web/public/kodomare-icon-512.png (512x512).',
  );
} finally {
  await browser.close();
}
