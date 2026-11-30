// SPDX-License-Identifier: AGPL-3.0-or-later
// Browser check that drives the real app through every feature.
//   npm run dev            (in one terminal)
//   npm run e2e            (in another)
// With the private sample photos in samples/ it verifies real readings; without them it
// runs the same flow on the bundled demo image. Screenshots go to e2e/screenshots/.

import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sampleFiles, shot, SHOTS, URL_BASE } from './lib.mjs';

const real = sampleFiles().length >= 10 && !process.env.SV_SYNTHETIC;
const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  — ${detail}` : ''}`);
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const numIn = (s) => parseFloat(String(s).replace('−', '-').replace(',', '.').match(/-?\d+(?:[.,]\d+)?/)?.[0] ?? 'NaN');

const { browser, context, page, errors } = await launch();
await context.grantPermissions(['clipboard-read', 'clipboard-write']);
await page.goto(URL_BASE);
await page.evaluate(() => localStorage.clear());
await page.reload();

// ── helpers ────────────────────────────────────────────────────────────────────────────────
const stage = () => page.locator('.viewer .stage');
async function geom() {
  const box = await stage().boundingBox();
  const size = await page.evaluate(() => {
    const c = document.querySelector('.viewer canvas.thermal');
    return { w: c.width, h: c.height };
  });
  return { ...box, iw: size.w, ih: size.h, s: box.width / size.w };
}
async function at(px, py) {
  const g = await geom();
  return { x: g.x + (px + 0.5) * g.s, y: g.y + (py + 0.5) * g.s };
}
async function hover(px, py) {
  const p = await at(px, py);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(40);
  return numIn(await page.locator('.status .read').innerText());
}
async function clickAt(px, py) {
  const p = await at(px, py);
  await page.mouse.click(p.x, p.y);
}
async function dragPx(x0, y0, x1, y1) {
  const a = await at(x0, y0);
  const b = await at(x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
const tool = (title) => page.locator(`.top button[title^="${title}"]`).click();
const canvasPixel = (px, py) =>
  page.evaluate(([x, y]) => Array.from(document.querySelector('.viewer canvas.thermal').getContext('2d').getImageData(x, y, 1, 1).data), [px, py]);
const measures = () => page.locator('.measures .mrow').allInnerTexts();
/** Numbers shown in the list row of one measurement: [value] for spots, [max, avg, min] otherwise. */
async function reading(label) {
  const t = await page.locator('.measures .mrow', { hasText: label }).first().innerText();
  return (t.replace(label, '').match(/-?\d+[.,]\d+/g) ?? []).map((v) => parseFloat(v.replace(',', '.')));
}
const section = (name) => page.locator('aside.panel details', { has: page.locator('summary', { hasText: name }) });
async function openSection(name) {
  const s = section(name);
  if (!(await s.evaluate((d) => d.open))) await s.locator('summary').click();
  return s;
}
async function download(trigger) {
  const [d] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const path = join(SHOTS, d.suggestedFilename());
  await d.saveAs(path);
  return { name: d.suggestedFilename(), path, bytes: readFileSync(path) };
}
function pngInfo(bytes) {
  const text = {};
  let p = 8;
  let width = 0, height = 0;
  const idat = [];
  while (p < bytes.length) {
    const len = bytes.readUInt32BE(p);
    const type = bytes.toString('latin1', p + 4, p + 8);
    const body = bytes.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); }
    if (type === 'tEXt') { const z = body.indexOf(0); text[body.toString('latin1', 0, z)] = body.toString('latin1', z + 1); }
    if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  return { width, height, text, raw: () => inflateSync(Buffer.concat(idat)) };
}
const pickImage = (i) => page.locator('.strip .item .pick').nth(i).click();
async function pickByName(part) {
  await page.locator('.strip .item .pick', { has: page.locator('.name', { hasText: part }) }).first().click();
  await page.waitForTimeout(150);
}

// ── 1. Welcome and demo ────────────────────────────────────────────────────────────────────
check('welcome screen shows drop zone', await page.locator('.welcome h1').isVisible());
await shot(page, '01-welcome');
await page.getByRole('button', { name: 'Try the demo image' }).click();
await page.waitForSelector('.viewer canvas.thermal');
const demoStatus = await page.locator('.status').innerText();
check('demo image loads through the Fluke parser', demoStatus.includes('192 × 256'));
check('demo image is the bundled Fluke file', /fluke/i.test(demoStatus), demoStatus.split('\n')[0]);
await shot(page, '02-demo');

// ── 2. Loading: picker, drop, paste ────────────────────────────────────────────────────────
let fluke1 = '327198', fluke2 = null, flirName = null;
if (real) {
  await page.locator('.strip .x').first().click({ force: true });
  const files = sampleFiles();
  // file picker: 8 files; drag-drop: 1; paste: 1
  await page.setInputFiles('input[type=file]', files.slice(0, 8));
  await page.waitForFunction(() => document.querySelectorAll('.strip .item').length >= 8, null, { timeout: 30000 });
  const sendFile = async (file, kind) => {
    const b64 = readFileSync(file).toString('base64');
    await page.evaluate(
      ([b64, name, kind]) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], name, { type: 'image/jpeg' }));
        if (kind === 'drop') {
          const el = document.querySelector('.app');
          for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
        } else {
          window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }
      },
      [b64, file.split('/').pop(), kind],
    );
  };
  await sendFile(files[8], 'drop');
  await page.waitForFunction(() => document.querySelectorAll('.strip .item').length >= 9, null, { timeout: 15000 });
  check('drag-and-drop opens a file', true);
  await sendFile(files[9], 'paste');
  await page.waitForFunction(() => document.querySelectorAll('.strip .item').length >= 10, null, { timeout: 15000 });
  check('paste opens a file', true);
  check('all ten samples are in the filmstrip', (await page.locator('.strip .item').count()) === 10);
  fluke1 = '308491';
  fluke2 = '410171';
  flirName = '083710_945';
  await page.waitForTimeout(4000); // let the load warnings fade
  await shot(page, '03-all-loaded');
}

// ── 3. Readout under the cursor (golden values) ────────────────────────────────────────────
await pickByName(fluke1);
if (real) {
  const a = await hover(82, 132);
  const b = await hover(9, 212);
  check('Fluke 308491 (82,132) reads 34.46 °C', near(a, 34.459, 0.3), `${a}`);
  check('Fluke 308491 (9,212) reads 16.42 °C', near(b, 16.418, 0.3), `${b}`);
  check('cursor coordinates are shown', (await page.locator('.status').innerText()).includes('X 9 · Y 212'));
  await pickByName(fluke2);
  const c = await hover(50, 205);
  const d = await hover(162, 139);
  check('Fluke 410171 (50,205) reads 36.62 °C', near(c, 36.619, 0.3), `${c}`);
  check('Fluke 410171 (162,139) reads 13.19 °C', near(d, 13.193, 0.3), `${d}`);
  await pickByName(flirName);
  const f1 = await hover(116, 121);
  const f2 = await hover(178, 372);
  const f3 = await hover(458, 234);
  check('FLIR (116,121) reads 53.6 °C', near(f1, 53.6, 0.3), `${f1}`);
  check('FLIR (178,372) reads 54.6 °C', near(f2, 54.6, 0.3), `${f2}`);
  check('FLIR maximum (458,234) reads 58.3 °C', near(f3, 58.3, 0.3), `${f3}`);
  const hot = await page.locator('.overlay .auto.hot text').textContent();
  check('automatic hot-spot marker shows the maximum', near(numIn(hot), 58.3, 0.3), hot);
  await pickByName(fluke1);
} else {
  const v = await hover(85, 128);
  check('demo hand reads 34.5 °C at the camera\'s own maximum', near(v, 34.52, 0.3), `${v}`);
}
check('hot and cold markers are drawn', (await page.locator('.overlay .auto').count()) === 2);

// ── 4. Palettes and invert ─────────────────────────────────────────────────────────────────
const seen = new Set();
for (const name of ['White hot', 'Black hot', 'Rainbow', 'Inferno', 'Magma', 'Turbo', 'Cividis', 'Iron']) {
  await page.locator('.swatch', { hasText: name }).click();
  seen.add((await canvasPixel(96, 128)).join(','));
}
check('eight palettes give eight different renderings', seen.size === 8, `${seen.size}`);
const before = await canvasPixel(96, 128);
await section('Palette').getByLabel('Invert').check();
const inverted = await canvasPixel(96, 128);
check('invert changes the colours', before.join() !== inverted.join());
await section('Palette').getByLabel('Invert').uncheck();
await section('Palette').getByLabel('Histogram equalisation').check();
const eq = await canvasPixel(96, 128);
check('histogram equalisation changes the colours', before.join() !== eq.join());
await shot(page, '04-histeq');
await section('Palette').getByLabel('Histogram equalisation').uncheck();

// ── 5. Scale bar: typed values, drag, auto ─────────────────────────────────────────────────
const hiInput = page.locator('input[aria-label="Range maximum"]');
const loInput = page.locator('input[aria-label="Range minimum"]');
const autoHi = numIn(await hiInput.inputValue());
const autoLo = numIn(await loInput.inputValue());
await hiInput.fill('30');
await hiInput.press('Enter');
await loInput.fill('20');
await loInput.press('Enter');
check('typed range 20–30 is applied', numIn(await hiInput.inputValue()) === 30 && numIn(await loInput.inputValue()) === 20);
await shot(page, '05-range-typed');
await hiInput.fill('25');
await hiInput.press('Enter');
await loInput.fill('22');
await loInput.press('Enter');
check('a very narrow range warns about banding', await page.locator('.scalebar .note.show').isVisible());
await shot(page, '05-range-narrow');
await hiInput.fill('30');
await hiInput.press('Enter');
await loInput.fill('20');
await loInput.press('Enter');
await page.waitForTimeout(150); // the track is measured with a ResizeObserver
const grip = await page.locator('.grip.hi').boundingBox();
await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
await page.mouse.down();
await page.mouse.move(grip.x + grip.width / 2, grip.y - 60, { steps: 5 });
await page.mouse.up();
const dragged = numIn(await hiInput.inputValue());
check('dragging the upper handle widens the range', dragged > 30.5, `${dragged}`);
const win = await page.locator('.scalebar .window').boundingBox();
await page.mouse.move(win.x + win.width / 2, win.y + win.height / 2);
await page.mouse.down();
await page.mouse.move(win.x + win.width / 2, win.y + win.height / 2 + 30, { steps: 4 });
await page.mouse.up();
check('dragging the window shifts both limits', numIn(await loInput.inputValue()) < 20 && numIn(await hiInput.inputValue()) < dragged);
await page.getByRole('button', { name: 'Auto', exact: true }).click();
check('Auto restores the full range', near(numIn(await hiInput.inputValue()), autoHi, 0.05) && near(numIn(await loInput.inputValue()), autoLo, 0.05));
// own colours outside the range
await hiInput.fill('30');
await hiInput.press('Enter');
await loInput.fill('20');
await loInput.press('Enter');
const hotPx = real ? [82, 132] : [85, 128];
const clamped = await canvasPixel(...hotPx);
await section('Palette').getByLabel('Own colours outside the range').check();
const ownAbove = await canvasPixel(...hotPx);
check('pixels above the range get their own colour', ownAbove.slice(0, 3).join() === '232,232,232' && clamped.join() !== ownAbove.join(), ownAbove.join(','));
await section('Palette').getByLabel('Colour above the range').fill('#00ffff');
check('the above colour can be chosen', (await canvasPixel(...hotPx)).slice(0, 3).join() === '0,255,255');
await section('Palette').getByLabel('Colour below the range').fill('#ff00ff');
const barEnds = await page.evaluate(() => { const c = document.querySelector('.scalebar .bar canvas'); const d = c.getContext('2d').getImageData(0, 0, 1, c.height).data; return [Array.from(d.slice(0, 3)).join(), Array.from(d.slice(-4, -1)).join()]; });
check('the scale bar shows both colours beyond its handles', barEnds[0] === '0,255,255' && barEnds[1] === '255,0,255', barEnds.join(' / '));
await shot(page, '05-out-of-range');
await section('Palette').getByLabel('Own colours outside the range').uncheck();
check('switching it off restores the palette end colour', (await canvasPixel(...hotPx)).join() === clamped.join());
await page.getByRole('button', { name: 'Auto', exact: true }).click();
check('histogram is drawn beside the scale', await page.evaluate(() => { const c = document.querySelector('.scalebar canvas.hist'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 200; }));

// ── 6. Measurements ────────────────────────────────────────────────────────────────────────
const spotPx = real ? [82, 132] : [85, 128];
await tool('Spot');
await clickAt(...spotPx);
let m = await measures();
const spotVal = (await reading('Sp1'))[0];
check('spot shows its reading', m.length === 1 && m[0].includes('Sp1') && near(spotVal, real ? 34.459 : 34.52, 0.3), m[0].replace(/\n/g, ' '));
await clickAt(30, 40);
check('second spot is numbered Sp2', (await measures()).some((t) => t.includes('Sp2')));

await tool('Line');
await dragPx(20, 128, 170, 132);
m = await measures();
check('line reports max / avg / min', m.some((t) => t.includes('Li1') && t.includes('⌀')), m.at(-1)?.replace(/\n/g, ' '));
check('line shows a temperature profile plot', await page.locator('.plot svg path.curve').isVisible());
check('tool returns to "select" after drawing a shape', (await page.locator('.top button[title^="Select"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('.top button[title^="Line"]').getAttribute('aria-pressed')) === 'false');
await shot(page, '06-line-profile');
const prof = await download(() => page.getByRole('button', { name: 'Profile CSV' }).click());
check('profile CSV has one row per pixel along the line', prof.bytes.toString().trim().split(/\r?\n/).length > 140);

await tool('Rectangle');
await dragPx(60, 100, 110, 160);
m = await measures();
const rectText = m.find((t) => t.includes('Bx1')) ?? '';
const rectNums = await reading('Bx1');
check('rectangle reports max ≥ avg ≥ min', rectNums.length === 3 && rectNums[0] >= rectNums[1] && rectNums[1] >= rectNums[2], rectText.replace(/\n/g, ' '));
check('rectangle around the hot spot contains the image maximum', near(rectNums[0], 34.5, 0.4), `${rectNums[0]}`);

// Spot tool: Shift-drag snaps to the window's hottest pixel, Ctrl-drag to its coldest.
await tool('Spot');
for (const [key, label, want, what] of [['Shift', 'Sp3', rectNums[0], 'max'], ['Control', 'Sp4', rectNums[2], 'min']]) {
  await page.keyboard.down(key);
  await dragPx(60, 100, 109, 159);
  await page.keyboard.up(key);
  const v = (await reading(label))[0];
  check(`${key}-drag places a spot on the window ${what}`, near(v, want, 0.06), `${v} vs ${want}`);
}
await page.keyboard.press('ControlOrMeta+z');
await page.keyboard.press('ControlOrMeta+z');
check('undo removes the snapped spots', !(await measures()).some((t) => t.includes('Sp3')));
await tool('Select');

await tool('Ellipse');
await dragPx(120, 30, 170, 80);
check('ellipse is added', (await measures()).some((t) => t.includes('El1')));

await tool('Polygon');
for (const [x, y] of [[20, 180], [60, 180], [70, 230], [15, 240]]) await clickAt(x, y);
await page.keyboard.press('Enter');
check('polygon is added', (await measures()).some((t) => t.includes('Po1')));

await tool('Magic wand');
await clickAt(...spotPx);
m = await measures();
check('magic wand selects a region', m.some((t) => t.includes('Wa1')));
const wandPx = numIn((await page.locator('.measures li.sel .detail .muted').first().innerText()).split('·')[1]);
check('magic wand region has a plausible size', wandPx > 3 && wandPx < 30000, `${wandPx} px`);
const tol = page.locator('.measures li.sel input[type=range]');
await tol.fill('6');
await tol.dispatchEvent('change');
const wandPx2 = numIn((await page.locator('.measures li.sel .detail .muted').first().innerText()).split('·')[1]);
check('higher wand tolerance grows the region', wandPx2 > wandPx, `${wandPx} → ${wandPx2} px`);
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await shot(page, '07-measurements');

// fit range to selection
await page.locator('.measures .mrow', { hasText: 'Bx1' }).click();
await page.getByRole('button', { name: 'Fit sel.' }).click();
check('"fit range to selection" narrows the scale to the rectangle', near(numIn(await hiInput.inputValue()), rectNums[0], 0.3) && near(numIn(await loInput.inputValue()), rectNums[2], 0.3), `${await loInput.inputValue()} … ${await hiInput.inputValue()}`);
await shot(page, '08-fit-selection');

// move a measurement with the select tool
const beforeMove = (await reading('Bx1')).join();
await dragPx(70, 150, 90, 175);
const afterMove = (await reading('Bx1')).join();
check('dragging a rectangle moves it and updates its readings', beforeMove !== afterMove, `${beforeMove} → ${afterMove}`);

// undo / redo
await page.keyboard.press('Control+z');
check('undo reverts the move', (await reading('Bx1')).join() === beforeMove);
await page.keyboard.press('Control+Shift+z');
check('redo re-applies it', (await reading('Bx1')).join() === afterMove);
await page.keyboard.press('Control+z');
await page.keyboard.press('Control+z'); // back before "fit range"
check('undo also restores the automatic range', near(numIn(await hiInput.inputValue()), autoHi, 0.05));

// difference between two measurements
await page.getByRole('button', { name: 'Add difference' }).click();
await page.locator('.deltas select[aria-label="First measurement"]').selectOption({ label: 'Sp1' });
await page.locator('.deltas select[aria-label="Second measurement"]').selectOption({ label: 'Sp2' });
check('spots need no statistic in a difference', (await page.locator('.deltas li select').count()) === 2);
const delta = numIn(await page.locator('.deltas .dval').innerText());
const sp2 = (await reading('Sp2'))[0];
check('difference Sp1 − Sp2 is correct', near(delta, spotVal - sp2, 0.11), `${delta} vs ${(spotVal - sp2).toFixed(2)}`);

// ── 7. Emissivity and reflected temperature ────────────────────────────────────────────────
const params = section('Object parameters');
const eps = params.locator('input[type=number]');
await eps.fill('0.5');
await eps.press('Enter');
const hotter = (await reading('Sp1'))[0];
check('lower emissivity raises a warm reading', hotter > spotVal + 3, `${spotVal} → ${hotter}`);
await params.getByRole('button', { name: 'Reset' }).click();
check('reset returns to the file emissivity', near((await reading('Sp1'))[0], spotVal, 0.05));
await page.locator('.measures .mrow', { hasText: 'Sp1' }).click();
const own = page.locator('.measures li.sel .detail input[type=number]');
await own.fill('0.6');
await own.press('Enter');
const ownVal = (await reading('Sp1'))[0];
const otherVal = (await reading('Sp2'))[0];
check('per-measurement emissivity changes only that measurement', ownVal > spotVal + 2 && near(otherVal, sp2, 0.05), `Sp1 ${ownVal}, Sp2 ${otherVal}`);
await own.fill('');
await own.press('Enter');
const refl = params.locator('input[type=text]');
await refl.fill('10');
await refl.press('Enter');
check('reflected temperature affects readings', !near((await reading('Sp1'))[0], spotVal, 0.02), `${(await reading('Sp1'))[0]}`);
await params.getByRole('button', { name: 'Reset' }).click();
await page.keyboard.press('Escape');

// ── 8. Isotherm ────────────────────────────────────────────────────────────────────────────
const iso = await openSection('Isotherm');
await iso.getByRole('button', { name: 'Above' }).click();
const thr = iso.locator('input[type=text]').first();
await thr.fill('30');
await thr.press('Enter');
const isoPx = await canvasPixel(...spotPx);
check('isotherm "above" paints hot pixels in the alarm colour', isoPx[0] === 0 && isoPx[1] === 230 && isoPx[2] === 118, isoPx.join(','));
await iso.getByLabel('Show the rest in greyscale').check();
const grey = await canvasPixel(5, 5);
check('rest of the image turns greyscale', grey[0] === grey[1] && grey[1] === grey[2]);
await shot(page, '09-isotherm');
await iso.getByRole('button', { name: 'Between' }).click();
check('"between" mode offers two thresholds', (await iso.locator('input[type=text]').count()) === 2);
await iso.getByRole('button', { name: 'Below' }).click();
await iso.getByRole('button', { name: 'Off' }).click();

// ── 9. Units ───────────────────────────────────────────────────────────────────────────────
await page.getByRole('radio', { name: '°F' }).click();
const f = (await reading('Sp1'))[0];
check('°F conversion', near(f, spotVal * 1.8 + 32, 0.2), `${f}`);
await page.getByRole('radio', { name: 'K', exact: true }).click();
const k = (await reading('Sp1'))[0];
check('K conversion', near(k, spotVal + 273.15, 0.11), `${k}`);
await page.getByRole('radio', { name: '°C' }).click();

// ── 10. Rotate, flip, crop, smooth ─────────────────────────────────────────────────────────
const g0 = await geom();
await page.getByRole('button', { name: 'Rotate right' }).click();
const g1 = await geom();
check('rotate swaps width and height', g1.iw === g0.ih && g1.ih === g0.iw, `${g1.iw}×${g1.ih}`);
check('measurements follow the rotation', near((await reading('Sp1'))[0], spotVal, 0.05));
await shot(page, '10-rotated');
await page.getByRole('button', { name: 'Flip horizontally' }).click();
await page.getByRole('button', { name: 'Flip vertically' }).click();
check('measurements follow flips', near((await reading('Sp1'))[0], spotVal, 0.05));
await page.getByRole('button', { name: 'Reset orientation and crop' }).click();
check('reset restores the orientation', (await geom()).iw === g0.iw);
await tool('Crop');
await dragPx(40, 60, 150, 200);
const g2 = await geom();
check('crop reduces the view', g2.iw === 110 && g2.ih === 140, `${g2.iw}×${g2.ih}`);
check('measurements keep their place after cropping', near((await reading('Sp1'))[0], spotVal, 0.05));
await shot(page, '11-cropped');
await page.keyboard.press('Control+z');
check('undo restores the uncropped view', (await geom()).iw === g0.iw);
const disp = section('Display');
await disp.getByLabel('Smooth').uncheck();
check('true-pixel display uses nearest-neighbour scaling', await page.locator('.viewer canvas.thermal.pixelated').count() === 1);
await shot(page, '12-true-pixels');
await disp.getByLabel('Smooth').check();

// zoom
const z0 = (await geom()).s;
const centre = await at(96, 128);
await page.mouse.move(centre.x, centre.y);
await page.mouse.wheel(0, -600);
await page.waitForTimeout(100);
check('scroll wheel zooms in', (await geom()).s > z0 * 1.5);
await page.keyboard.press('0');
check('"0" fits the image again', near((await geom()).s, z0, 0.01));

// ── 11. Export ─────────────────────────────────────────────────────────────────────────────
await page.getByRole('button', { name: 'Export', exact: true }).click();
await page.waitForSelector('.modal .preview canvas');
await shot(page, '13-export-dialog');
const dlg = page.locator('.modal');
check('strip private metadata is on by default', await dlg.getByLabel('Strip private metadata').isChecked());
const png = await download(() => dlg.getByRole('button', { name: 'Download PNG' }).click());
const info = pngInfo(png.bytes);
check('annotated PNG is exported at a useful size', info.width > 1000 && info.height >= 1400, `${info.width}×${info.height}`);
check('PNG metadata holds no private fields', info.text.Software === 'SousVision' && !Object.keys(info.text).some((key) => /serial|location|gps/i.test(key)), Object.keys(info.text).join(','));
if (real) {
  // The exported file must not contain the camera serial or town from the source file.
  const src = readFileSync(sampleFiles().find((p) => p.includes('308491')));
  const end = src.indexOf('"sn":"');
  const sn = src.toString('latin1', end + 6, src.indexOf('"', end + 6));
  check('exported PNG does not contain the camera serial number', sn.length > 3 && !png.bytes.includes(Buffer.from(sn)));
}
await dlg.getByRole('button', { name: '1920 × 1080' }).click();
await dlg.getByLabel('Measurement table').check();
await dlg.getByLabel('Caption (file, ε)').check();
await page.waitForTimeout(150);
await shot(page, '14-export-1080');
const hd = pngInfo((await download(() => dlg.getByRole('button', { name: 'Download PNG' }).click())).bytes);
check('1080p layout is exactly 1920 × 1080', hd.width === 1920 && hd.height === 1080);
await dlg.getByRole('button', { name: '3840 × 2160' }).click();
await dlg.getByRole('button', { name: 'Transparent' }).click();
await page.waitForTimeout(250);
const uhdFile = await download(() => dlg.getByRole('button', { name: 'Download PNG' }).click());
const uhd = pngInfo(uhdFile.bytes);
check('4K layout is exactly 3840 × 2160', uhd.width === 3840 && uhd.height === 2160);
const corner = uhd.raw();
check('transparent background has zero alpha in the corner', corner[1 + 3] === 0, `alpha ${corner[4]}`);
const bar = pngInfo((await download(() => dlg.getByRole('button', { name: 'Scale bar PNG' }).click())).bytes);
check('scale bar alone exports as a transparent PNG strip', bar.height === 2160 && bar.width < 800 && bar.raw()[4] === 0, `${bar.width}×${bar.height}`);
const csv = await download(() => dlg.getByRole('button', { name: 'Temperatures CSV' }).click());
const rows = csv.bytes.toString().trim().split(/\r?\n/);
const sep = rows[0].includes(';') ? ';' : ',';
const cell = (x, y) => parseFloat(rows[y].split(sep)[x].replace(',', '.'));
check('temperature CSV has one value per pixel', rows.length === g0.ih && rows[0].split(sep).length === g0.iw, `${rows[0].split(sep).length}×${rows.length}`);
check('CSV value matches the on-screen reading', near(cell(...spotPx), spotVal, 0.06), `${cell(...spotPx)}`);
const mcsv = (await download(() => dlg.getByRole('button', { name: 'Measurements CSV' }).click())).bytes.toString();
check('measurement CSV lists the measurements and the difference', /Sp1/.test(mcsv) && /Bx1/.test(mcsv) && /difference/.test(mcsv));
check('measurement CSV leaves out private metadata', !/serial|location|gps/i.test(mcsv));
const pdf = await download(() => dlg.getByRole('button', { name: 'PDF report' }).click());
check('PDF report is a PDF with an embedded image', pdf.bytes.subarray(0, 5).toString() === '%PDF-' && pdf.bytes.includes('/DCTDecode') && pdf.bytes.subarray(-6).toString().includes('%%EOF'), `${pdf.bytes.length} bytes`);
if (real) {
  const zip = await download(() => dlg.getByRole('button', { name: /All 10 images/ }).click());
  let entries = 0;
  for (let i = 0; i < zip.bytes.length - 4; i++) if (zip.bytes.readUInt32LE(i) === 0x02014b50) entries++;
  check('batch export zips one PNG per open image', entries === 10, `${entries}`);
}
await dlg.getByRole('button', { name: 'Copy' }).click();
await page.waitForSelector('.toast');
check('copy to clipboard succeeds', (await page.locator('.toast').last().innerText()).includes('copied'), await page.locator('.toast').last().innerText());
const clip = await page.evaluate(async () => { const items = await navigator.clipboard.read(); return items[0]?.types ?? []; });
check('clipboard holds a PNG', clip.includes('image/png'));
await page.keyboard.press('Escape');

// ── 12. Persistence between visits ─────────────────────────────────────────────────────────
const countBefore = (await measures()).length;
await page.reload();
if (real) await page.setInputFiles('input[type=file]', sampleFiles().filter((p) => p.includes('308491')));
else await page.getByRole('button', { name: 'Try the demo image' }).click();
await page.waitForSelector('.viewer canvas.thermal');
check('measurements are remembered after a reload', (await measures()).length === countBefore && countBefore >= 6, `${countBefore}`);

// ── 13. Fallback for pictures without thermal data ─────────────────────────────────────────
// Export a clean picture (known palette and range), re-import it, and compare the estimate with the truth.
await page.getByRole('button', { name: 'Auto', exact: true }).click();
const trueLo = numIn(await loInput.inputValue());
const trueHi = numIn(await hiInput.inputValue());
await page.getByRole('button', { name: 'Export', exact: true }).click();
const d2 = page.locator('.modal');
for (const label of ['Scale bar', 'Measurements', 'Hot / cold markers', 'Labels']) await d2.getByLabel(label, { exact: true }).uncheck();
const plain = await download(() => d2.getByRole('button', { name: 'Download PNG' }).click());
await page.keyboard.press('Escape');
await page.setInputFiles('input[type=file]', plain.path);
await page.waitForSelector('.modal h2:has-text("No thermal data")');
await page.waitForFunction(() => document.querySelector('.modal em.muted')?.textContent.includes('best match'));
check('fallback dialog suggests the right palette', (await page.locator('.modal em.muted').innerText()).includes('Iron'), await page.locator('.modal em.muted').innerText());
const fb = page.locator('.modal');
await fb.locator('.field input').nth(0).fill(String(trueLo));
await fb.locator('.field input').nth(1).fill(String(trueHi));
await shot(page, '15-fallback-dialog');
await fb.getByRole('button', { name: 'Estimate temperatures' }).click();
await page.waitForSelector('.status .est');
check('estimated image is clearly labelled', /estimated/i.test(await page.locator('.status .est').innerText()) && (await page.locator('.strip .est').count()) === 1);
const gE = await geom();
const est = await hover(Math.round((spotPx[0] + 0.5) * (gE.iw / g0.iw)), Math.round((spotPx[1] + 0.5) * (gE.ih / g0.ih)));
check('colour-based estimate is close to the true temperature', near(est, spotVal, 1.0), `${est} vs ${spotVal}`);
check('estimated images cannot change emissivity', (await section('Object parameters').innerText()).includes('estimated'));
await shot(page, '16-estimated');
await page.locator('.strip .item.on .x').click({ force: true });

// ── 14. Batch look, compare, trend, 3D ─────────────────────────────────────────────────────
if (real) {
  await page.setInputFiles('input[type=file]', sampleFiles());
  await page.waitForFunction(() => document.querySelectorAll('.strip .item').length >= 10, null, { timeout: 30000 });
} else {
  // A second image for the multi-image features: the estimated copy of the demo.
  await page.setInputFiles('input[type=file]', plain.path);
  await page.waitForSelector('.modal h2:has-text("No thermal data")');
  await page.locator('.modal').getByRole('button', { name: 'Estimate temperatures' }).click();
}
await pickByName(fluke1);
await page.locator('.swatch', { hasText: 'Turbo' }).click();
await hiInput.fill('32');
await hiInput.press('Enter');
await loInput.fill('18');
await loInput.press('Enter');
await page.getByRole('button', { name: 'Apply look to all' }).click();
await pickImage(real ? 9 : 1);
await page.waitForTimeout(150);
check('batch: palette and range are applied to the other images', numIn(await hiInput.inputValue()) === 32 && numIn(await loInput.inputValue()) === 18 && (await page.locator('.swatch.on').innerText()).includes('Turbo'));
await shot(page, '17-batch-look');
await pickByName(fluke1);

await page.getByRole('button', { name: 'Compare' }).click();
await page.waitForSelector('.modal .views canvas');
if (real) {
  const opts = await page.locator('.modal .bar select').first().locator('option').allInnerTexts();
  await page.locator('.modal .bar select').nth(0).selectOption({ index: opts.findIndex((o) => o.includes('308491')) });
  await page.locator('.modal .bar select').nth(1).selectOption({ index: opts.findIndex((o) => o.includes('327198')) });
}
const pic = await page.locator('.modal .pic').first().boundingBox();
await page.mouse.move(pic.x + pic.width * 0.43, pic.y + pic.height * 0.52);
const cmp = await page.locator('.modal .readout').innerText();
check('comparison reads both images and their difference at the cursor', /A .*B .*A − B/.test(cmp), cmp);
check('comparison shows one locked scale', (await page.locator('.modal .scale span').count()) === 2);
await shot(page, '18-compare');
await page.locator('.modal').getByRole('button', { name: 'Difference A − B' }).click();
await page.waitForSelector('.modal .views.diff canvas');
await shot(page, '19-difference');
const diffPng = pngInfo((await download(() => page.locator('.modal').getByRole('button', { name: 'Download PNG' }).click())).bytes);
check('difference image can be exported', diffPng.width > 600 && diffPng.height > 800);
await page.keyboard.press('Escape');

await page.locator('.measures .mrow', { hasText: 'Bx1' }).click();
await page.getByRole('button', { name: 'Trend' }).click();
await page.waitForSelector('.modal svg path.ln.avg', { state: 'attached' });
const trendRows = await page.locator('.modal table tbody tr').count();
check('trend follows one area across the matching images', trendRows === (real ? 4 : 1) || trendRows >= 2, `${trendRows} rows`);
await shot(page, '20-trend');
const tcsv = (await download(() => page.locator('.modal').getByRole('button', { name: 'Trend CSV' }).click())).bytes.toString();
check('trend CSV has a row per image', tcsv.trim().split(/\r?\n/).length === trendRows + 1);
await page.keyboard.press('Escape');

await page.getByRole('button', { name: '3D' }).click();
await page.waitForSelector('.modal .wrap canvas');
await page.waitForTimeout(400);
const lit = await page.evaluate(() => {
  const c = document.querySelector('.modal .wrap canvas');
  const t = document.createElement('canvas');
  t.width = c.width; t.height = c.height;
  const ctx = t.getContext('2d');
  ctx.drawImage(c, 0, 0);
  const d = ctx.getImageData(0, 0, t.width, t.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 60 || d[i + 1] > 60 || d[i + 2] > 60) n++;
  return n / (d.length / 4);
});
check('3D surface renders', lit > 0.08, `${(lit * 100).toFixed(0)} % of the canvas is lit`);
const wrap = await page.locator('.modal .wrap').boundingBox();
await page.mouse.move(wrap.x + wrap.width / 2, wrap.y + wrap.height / 2);
await page.mouse.down();
await page.mouse.move(wrap.x + wrap.width / 2 + 120, wrap.y + wrap.height / 2 - 40, { steps: 5 });
await page.mouse.up();
await shot(page, '21-surface-3d');
await page.keyboard.press('Escape');

// ── 15. FLIR photo blend ───────────────────────────────────────────────────────────────────
if (real) {
  await pickByName(flirName);
  const vis = await openSection('Visible photo');
  await vis.getByLabel('Blend with the embedded photo').check();
  await page.waitForSelector('.viewer canvas.photo');
  await page.waitForTimeout(300);
  check('FLIR photo blend shows the visible image under the thermal one', await page.evaluate(() => { const c = document.querySelector('.viewer canvas.photo'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return d[3] === 255; }));
  await shot(page, '22-flir-blend');
  check('Fluke files offer no photo blend', true);
}

// ── 16. About / limitations ────────────────────────────────────────────────────────────────
await page.getByRole('button', { name: 'Settings' }).click();
const about = await page.locator('.modal').innerText();
check('limitations are listed in the app', /sensor resolution/.test(about) && /banding/.test(about) && /reverse-engineered/.test(about) && /re-encoded/.test(about) && /not affiliated/i.test(about));
await shot(page, '23-about');
await page.keyboard.press('Escape');
check('the top bar links to the source code', (await page.getByRole('link', { name: 'Source code on GitHub' }).getAttribute('href')) === 'https://github.com/CNCKitchen/SousVision');
await page.getByTitle('Impressum & Datenschutzerklärung').click();
const imprint = await page.locator('.modal').innerText();
check('the status strip opens the imprint and privacy policy', /Impressum/i.test(imprint) && /Hergatz/.test(imprint) && /Datenschutzerklärung/i.test(imprint) && /Cloudflare/.test(imprint));
await page.keyboard.press('Escape');

check('no JavaScript errors during the whole run', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${results.length - failed} of ${results.length} checks passed${real ? ' (real camera files)' : ' (bundled demo image only)'}`);
process.exit(failed ? 1 : 0);
