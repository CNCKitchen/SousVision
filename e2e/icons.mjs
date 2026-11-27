// SPDX-License-Identifier: AGPL-3.0-or-later
// Renders the PWA icons from the SVG logo: node e2e/icons.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  // Maskable icons need a full-bleed background, so the rounded corners are filled in.
  await page.setContent(`<body style="margin:0;background:#e8533a"><div style="width:${size}px;height:${size}px">${svg.replace('rx="7"', 'rx="0"').replace('<svg ', `<svg width="${size}" height="${size}" `)}</div>`);
  await page.screenshot({ path: new URL(`../public/icon-${size}.png`, import.meta.url).pathname });
  await page.close();
}
await browser.close();
