// SPDX-License-Identifier: AGPL-3.0-or-later
// Regenerates docs/screenshot.png from the synthetic demo image (no private photos involved).
import { launch, URL_BASE, ROOT } from './lib.mjs';
import { join } from 'node:path';
const { browser, page } = await launch({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 2 });
await page.goto(URL_BASE);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByRole('button', { name: 'Try the demo image' }).click();
await page.waitForSelector('.viewer canvas.thermal');
const stage = await page.locator('.viewer .stage').boundingBox();
const at = (x, y) => ({ x: stage.x + ((x + 0.5) / 192) * stage.width, y: stage.y + ((y + 0.5) / 256) * stage.height });
const tool = (t) => page.locator(`.toolbar button[title^="${t}"]`).click();
const drag = async (a, b) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
};
await tool('Spot');
await page.mouse.click(at(119, 113).x, at(119, 113).y);
await tool('Rectangle');
await drag(at(58, 150), at(116, 202));
await tool('Line');
await drag(at(40, 60), at(150, 150));
const hi = page.locator('input[aria-label="Range maximum"]');
await hi.fill('60');
await hi.press('Enter');
await page.mouse.move(at(170, 230).x, at(170, 230).y);
await page.waitForTimeout(300);
await page.screenshot({ path: join(ROOT, 'docs', 'screenshot.png') });
await browser.close();
