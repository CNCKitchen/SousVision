// SPDX-License-Identifier: AGPL-3.0-or-later
// Checks the production build as an offline-capable PWA and at phone size.
//   npm run build && npx vite preview --port 5198 &
//   TC_URL=http://localhost:5198/ node e2e/offline.mjs
import { launch, shot, URL_BASE } from './lib.mjs';

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  — ${detail}` : ''}`);
};

const { browser, context, page, errors } = await launch();
const requests = [];
page.on('request', (r) => requests.push(r.url()));
await page.goto(URL_BASE);
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => page.reload());
await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
check('service worker controls the page', true);
const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
check('web app manifest is installable', manifest.name === 'ThermalCheck' && manifest.display === 'standalone' && manifest.icons.length >= 2);

await context.setOffline(true);
await page.reload();
check('app shell loads without a network connection', await page.locator('.welcome h1').isVisible());
await page.getByRole('button', { name: 'Try the demo image' }).click();
await page.waitForSelector('.viewer canvas.thermal');
check('images can be analysed offline', (await page.locator('.status').innerText()).includes('192 × 256'));
await context.setOffline(false);

const origin = new URL(URL_BASE).origin;
const foreign = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'));
check('no request ever leaves the origin', foreign.length === 0, foreign.join(', '));
check('no JavaScript errors', errors.length === 0, errors.join(' | '));

// Phone-sized layout
const phone = await context.newPage();
await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(URL_BASE);
await phone.getByRole('button', { name: 'Try the demo image' }).click();
await phone.waitForSelector('.viewer canvas.thermal');
await phone.waitForTimeout(300);
const fits = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check('phone layout has no horizontal overflow', fits);
const box = await phone.locator('.viewer .stage').boundingBox();
check('image is visible at phone size', box.width > 150 && box.height > 200, `${Math.round(box.width)}×${Math.round(box.height)}`);
await phone.screenshot({ path: new URL('./screenshots/30-phone.png', import.meta.url).pathname });
await shot(page, '31-offline');

await browser.close();
process.exit(failed ? 1 : 0);
