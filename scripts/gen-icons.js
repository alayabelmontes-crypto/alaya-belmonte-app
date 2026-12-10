#!/usr/bin/env node
'use strict';
/**
 * Draws every app icon from the SVG sources in app/resources/:
 *   icon.svg             rounded square: favicon, PWA "any" icons, Apple touch icon
 *   icon-maskable.svg    full square with the mark in the safe zone: PWA "maskable" icon
 *   icon-foreground.svg  transparent, mark in the safe zone: Android adaptive icon foreground
 *
 * Output (all committed, so building the app needs nothing extra):
 *   app/public/favicon.ico (16, 32, 48), favicon.svg, apple-touch-icon.png (180)
 *   app/public/icons/icon-192.png, icon-512.png, maskable-192.png, maskable-512.png
 *   app/resources/icon.png, icon-foreground.png, icon-background.png (1024, for
 *   `npx @capacitor/assets generate --android` once the Android project is added)
 *
 * Needs Playwright with Chromium (used only to draw the SVGs):
 *   node scripts/gen-icons.js
 * To use a real logo later: replace the three SVGs (same sizes) and run this again.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const res = path.join(root, 'app/resources');
const pub = path.join(root, 'app/public');
const BACKGROUND = '#17365d';

function svg(name) {
  return fs.readFileSync(path.join(res, name), 'utf8');
}

/** ICO file holding PNG images (supported by every current browser and Windows). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const e = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, e);
    dir.writeUInt8(size >= 256 ? 0 : size, e + 1);
    dir.writeUInt8(0, e + 2);
    dir.writeUInt8(0, e + 3);
    dir.writeUInt16LE(1, e + 4);
    dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(data.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

async function main() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    console.error('Playwright is needed to draw the icons (npm i -D playwright, then npx playwright install chromium).');
    process.exit(1);
  }
  const browser = await chromium.launch();
  const page = await browser.newPage();

  async function png(source, size, background = 'transparent') {
    await page.setViewportSize({ width: size, height: size });
    const body = source.replace(/width="512" height="512"/, `width="${size}" height="${size}"`);
    await page.setContent(
      `<html><body style="margin:0;background:${background}">${body}</body></html>`,
    );
    return page.locator('svg').screenshot({ omitBackground: background === 'transparent' });
  }

  const icon = svg('icon.svg');
  const maskable = svg('icon-maskable.svg');
  const foreground = svg('icon-foreground.svg');
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    console.log('wrote', path.relative(root, file), data.length, 'bytes');
  };

  write(path.join(pub, 'favicon.svg'), Buffer.from(icon.replace(/\s*<title>.*<\/title>/, '')));
  const small = [];
  for (const size of [16, 32, 48]) small.push({ size, data: await png(icon, size) });
  write(path.join(pub, 'favicon.ico'), ico(small));
  // iOS adds its own rounded corners and shows transparency as black: use the full square.
  write(path.join(pub, 'apple-touch-icon.png'), await png(maskable, 180));
  for (const size of [192, 512]) {
    write(path.join(pub, `icons/icon-${size}.png`), await png(icon, size));
    write(path.join(pub, `icons/maskable-${size}.png`), await png(maskable, size));
  }
  write(path.join(res, 'icon.png'), await png(maskable, 1024));
  write(path.join(res, 'icon-foreground.png'), await png(foreground, 1024));
  write(
    path.join(res, 'icon-background.png'),
    await png(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="100%" height="100%" fill="${BACKGROUND}"/></svg>`, 1024),
  );
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
