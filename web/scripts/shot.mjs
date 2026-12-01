/*
  Takes a picture of a page in a real browser, without a window. For checking
  screens at phone and wide sizes while building.

      node scripts/shot.mjs --url http://localhost:5173/?opening=none --size 390x844 --out D:/Dex/Temp/yrsk-web/shots/poster-phone.png

  Options
    --url <address>          page to open (required)
    --out <file.png>         where to save (required)
    --size <WxH>             viewport, default 1440x900. Under 700 wide it behaves like a touch phone.
    --wait <ms>              pause after load before the first step, default 800
    --steps "<list>"         things to do, separated by ";" , each followed by a picture if it ends with "!"
                             click:X,Y   tap a point          key:Enter     press a key
                             scroll:Y    scroll to Y pixels   wait:MS       pause
                             press:CSS   click an element     hover:X,Y     move the mouse
                             shot:NAME   save a picture now as <out>-NAME.png
    --full                   capture the whole page, not just the screen
    --less-motion            behave as a visitor who asked for less motion
    --fresh                  start with empty storage (a first-time visitor). Default.
    --storage '<json>'       localStorage entries to set before load, e.g. '{"yrsk.prefs.v1":"{...}"}'
    --console                print the page's console errors

  Uses the Chrome or Edge already on this PC (playwright-core, no browser download).
*/
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const next = process.argv[index + 1];
  return next === undefined || next.startsWith('--') ? true : next;
}

const url = arg('url');
const out = arg('out');
if (!url || !out) {
  console.error('Need --url and --out. See the top of this file.');
  process.exit(2);
}
const [width, height] = String(arg('size', '1440x900')).split('x').map(Number);
const phone = width < 700;

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
    } catch {
      // try the next one
    }
  }
  throw new Error('Neither Chrome nor Edge could be started.');
}

const browser = await launch();
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: phone ? 2 : 1,
  isMobile: phone,
  hasTouch: phone,
  reducedMotion: arg('less-motion', false) ? 'reduce' : 'no-preference',
  locale: 'vi-VN',
});
const storage = arg('storage');
if (typeof storage === 'string') {
  await context.addInitScript((entries) => {
    for (const [key, value] of Object.entries(JSON.parse(entries))) localStorage.setItem(key, value);
  }, storage);
}
const page = await context.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

await mkdir(path.dirname(path.resolve(out)), { recursive: true });
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(Number(arg('wait', 800)));

const base = out.replace(/\.png$/i, '');
const steps = typeof arg('steps') === 'string' ? arg('steps').split(';').map((step) => step.trim()).filter(Boolean) : [];
for (const step of steps) {
  const [verb, ...rest] = step.split(':');
  const value = rest.join(':');
  if (verb === 'click' || verb === 'hover') {
    const [x, y] = value.split(',').map(Number);
    if (verb === 'hover') await page.mouse.move(x, y, { steps: 8 });
    else if (phone) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  } else if (verb === 'press') {
    await page.click(value);
  } else if (verb === 'key') {
    await page.keyboard.press(value);
  } else if (verb === 'scroll') {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Number(value));
  } else if (verb === 'wait') {
    await page.waitForTimeout(Number(value));
  } else if (verb === 'shot') {
    await page.screenshot({ path: `${base}-${value}.png` });
    console.log(`saved ${base}-${value}.png`);
  } else {
    console.error(`Unknown step: ${step}`);
  }
}

await page.screenshot({ path: out, fullPage: Boolean(arg('full', false)) });
console.log(`saved ${out}`);
if (arg('console', false) || errors.length) {
  console.log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'no console errors');
}
await browser.close();
