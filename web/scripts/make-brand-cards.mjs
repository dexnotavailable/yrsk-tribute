/*
  Generates Kodomare's own branded static PNGs in web/public/:
  - og-teaser.png (1200x630): dark editorial Open Graph preview card matching the live teaser landing
  - kodomare-icon-512.png (512x512): dark square stacked Kodomare mark (iOS apple-touch-icon & Discord OAuth icon)

  Uses ONLY Kodomare's own hand-drawn artwork by hiwaeri (public/brand/title-lockup.webp,
  public/brand/kodomare-logo-website.webp) and self-hosted Be Vietnam Pro. Zero borrowed art.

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

const bvpVi = readDataUrl('node_modules/@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-500-normal.woff2', 'font/woff2');
const bvpLatinExt = readDataUrl('node_modules/@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-ext-500-normal.woff2', 'font/woff2');
const bvpLatin = readDataUrl('node_modules/@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-500-normal.woff2', 'font/woff2');

const titleLockupDataUrl = readDataUrl('public/brand/title-lockup.webp', 'image/webp');
const logoDataUrl = readDataUrl('public/brand/kodomare-logo-website.webp', 'image/webp');

const ogHtml = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Be Vietnam Pro';
    font-style: normal;
    font-weight: 500;
    src: url('${bvpVi}') format('woff2');
    unicode-range: U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB;
  }
  @font-face {
    font-family: 'Be Vietnam Pro';
    font-style: normal;
    font-weight: 500;
    src: url('${bvpLatinExt}') format('woff2');
    unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF;
  }
  @font-face {
    font-family: 'Be Vietnam Pro';
    font-style: normal;
    font-weight: 500;
    src: url('${bvpLatin}') format('woff2');
    unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background-color: #191B20;
    color: #F6F3EA;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding-bottom: 6px;
    -webkit-font-smoothing: antialiased;
    --title-w: 560px;
  }
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  /* Matches TitleLockup.css (1600 x 1058, solid #F6F3EA bone-white mask, no glow/filter). */
  .title-lockup {
    width: var(--title-w);
    aspect-ratio: 1600 / 1058;
    background-color: #F6F3EA;
    -webkit-mask-image: url('${titleLockupDataUrl}');
    mask-image: url('${titleLockupDataUrl}');
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: 0 0;
    mask-position: 0 0;
  }
  /* Matches TeaserPage.css desktop optical baseline alignment under the lower-left of the title. */
  .meta {
    width: var(--title-w);
    margin-top: calc(var(--title-w) * -0.0165 - 1.15em);
    text-align: left;
    font-family: 'Be Vietnam Pro', system-ui, sans-serif;
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.28em;
    line-height: 1.6;
    color: rgba(246, 243, 234, 0.64);
    text-transform: uppercase;
    white-space: nowrap;
  }
  .logo-wrap {
    margin-top: 56px;
    line-height: 0;
  }
  .logo-wide {
    display: block;
    height: 64px;
    width: auto;
  }
</style>
</head>
<body>
  <div class="hero">
    <div class="title-lockup" role="img" aria-label="Yorushika Tribute"></div>
    <p class="meta">HÀ NỘI · 2027</p>
  </div>
  <div class="logo-wrap"><img src="${logoDataUrl}" alt="Kodomare" class="logo-wide" /></div>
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
    // Wait one animation frame after image/mask decoding so the WebP mask is guaranteed painted.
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
