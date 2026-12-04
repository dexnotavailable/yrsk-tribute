/*
  Generates Kodomare's own branded static PNGs in web/public/:
  - og-teaser.png (1200x630): dark editorial Open Graph preview card for kodomare.com
  - kodomare-icon-512.png (512x512): dark square stacked Kodomare mark (iOS apple-touch-icon & Discord OAuth icon)

  Uses ONLY Kodomare's own vector marks (kodomareLogoWide.ts, kodomareLogo.ts) and
  self-hosted Fontsource fonts (Inter Variable + Newsreader Variable Italic). Zero borrowed art.

  Run from web/:  node scripts/make-brand-cards.mjs
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');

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

function readFontDataUrl(relPath) {
  const buf = fs.readFileSync(path.join(webRoot, relPath));
  return `data:font/woff2;base64,${buf.toString('base64')}`;
}

function loadWebsiteLogoDataUrl() {
  const buf = fs.readFileSync(path.join(webRoot, 'public/brand/kodomare-logo-website.webp'));
  return `data:image/webp;base64,${buf.toString('base64')}`;
}

const interLatin = readFontDataUrl('node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2');
const newsreaderItalic = readFontDataUrl(
  'node_modules/@fontsource-variable/newsreader/files/newsreader-latin-opsz-italic.woff2',
);

const logoDataUrl = loadWebsiteLogoDataUrl();

const ogHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'InterVar';
    src: url('${interLatin}') format('woff2');
    font-weight: 100 900;
    font-style: normal;
  }
  @font-face {
    font-family: 'NewsreaderVar';
    src: url('${newsreaderItalic}') format('woff2');
    font-weight: 200 800;
    font-style: italic;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #080A19 linear-gradient(180deg, #080A19 0%, #191C33 50%, #080A19 100%);
    color: #FFFFFF;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    -webkit-font-smoothing: antialiased;
  }
  .masthead {
    display: inline-grid;
    justify-items: center;
  }
  .title-main {
    grid-row: 1;
    font-family: 'InterVar', sans-serif;
    font-weight: 800;
    font-size: 108px;
    line-height: 0.84;
    letter-spacing: -0.045em;
    color: #FFFFFF;
    white-space: nowrap;
  }
  .title-sub {
    grid-row: 2;
    justify-self: end;
    margin: 2px 6px 0 0;
    font-family: 'NewsreaderVar', Georgia, serif;
    font-style: italic;
    font-weight: 400;
    font-size: 72px;
    line-height: 0.94;
    letter-spacing: -0.01em;
    color: rgba(255, 255, 255, 0.88);
    white-space: nowrap;
  }
  .logo-wrap {
    margin-top: 38px;
    line-height: 0;
  }
  .logo-wide {
    display: block;
    height: 86px;
    width: auto;
  }
  .rule {
    width: 44px;
    height: 1px;
    margin-top: 34px;
    background: rgba(255, 255, 255, 0.26);
  }
  .meta {
    margin-top: 26px;
    display: flex;
    align-items: center;
    gap: 18px;
    font-family: 'InterVar', sans-serif;
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.24em;
    color: rgba(255, 255, 255, 0.72);
  }
  .dot {
    color: rgba(255, 255, 255, 0.36);
  }
</style>
</head>
<body>
  <div class="masthead">
    <span class="title-main">YORUSHIKA</span>
    <span class="title-sub">Tribute</span>
  </div>
  <div class="logo-wrap"><img src="${logoDataUrl}" alt="Kodomare" class="logo-wide" /></div>
  <span class="rule"></span>
  <div class="meta">
    <span>HA NOI, VIETNAM</span>
    <span class="dot">·</span>
    <span>COMING SOON</span>
  </div>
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
    background: #080A19 linear-gradient(180deg, #080A19 0%, #191C33 50%, #080A19 100%);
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
  await ogPage.evaluate(() => document.fonts.ready);
  await ogPage.screenshot({ path: path.join(webRoot, 'public/og-teaser.png'), type: 'png' });
  await ogPage.close();

  const iconPage = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  await iconPage.setContent(iconHtml, { waitUntil: 'load' });
  await iconPage.screenshot({ path: path.join(webRoot, 'public/kodomare-icon-512.png'), type: 'png' });
  await iconPage.close();

  console.log('Generated web/public/og-teaser.png (1200x630) and web/public/kodomare-icon-512.png (512x512).');
} finally {
  await browser.close();
}
