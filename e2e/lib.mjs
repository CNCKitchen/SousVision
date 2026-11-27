// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared helpers for the browser checks.
import { chromium } from 'playwright-core';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('..', import.meta.url).pathname;
export const SHOTS = join(ROOT, 'e2e', 'screenshots');
export const SAMPLES = join(ROOT, 'samples');
export const URL_BASE = process.env.TC_URL ?? 'http://localhost:5199/';

export function sampleFiles(prefix = '') {
  if (!existsSync(SAMPLES)) return [];
  return readdirSync(SAMPLES)
    .filter((f) => f.startsWith(prefix) && /\.jpe?g$/i.test(f))
    .sort()
    .map((f) => join(SAMPLES, f));
}

export async function launch(opts = {}) {
  mkdirSync(SHOTS, { recursive: true });
  // Uses the installed Chrome; set TC_CHANNEL= to use a Playwright-managed Chromium instead.
  const channel = process.env.TC_CHANNEL ?? 'chrome';
  const browser = await chromium.launch({ channel: channel || undefined, args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return { browser, context, page, errors };
}

export const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
