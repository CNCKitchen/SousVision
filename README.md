# SousVision

Analyse thermal images in your browser. Drop a picture from a supported camera, change the colour palette, narrow the temperature range for more contrast, and measure with spots, lines and areas.

SousVision reads the per-pixel temperature data that the camera embeds in the file. It does not guess from the colours of the picture. Everything runs locally: files are never uploaded, and the app works offline once it has loaded.

![SousVision showing the built-in demo image, a hand taken with a Fluke TC01A, with a spot, a line and a rectangle](docs/screenshot.png)

## Supported cameras

| Camera | App / format | Thermal data | Status |
| --- | --- | --- | --- |
| Fluke TC01A | iSee (Android) JPEG | 192 × 256 values, 1/16 K steps | Verified against the values the app shows |
| infiRay T3 | Xtherm (Android, from the module maker), PNG with an appended blob | 384 × 288 temperatures in °C | Verified against the values the app shows; emissivity cannot be re-applied |
| Other infiRay modules with the Xtherm app | same format | varies | Untested; other sensor sizes are recognised from a fixed list, and a layout that does not fit is reported rather than guessed |
| FLIR ONE Pro (gen 3) | FLIR radiometric JPEG | 160 × 120 sensor, stored upscaled as 640 × 480 | Verified against the values FLIR shows |
| Other FLIR cameras writing radiometric JPEG | same format | varies | Untested; the app says so when it opens one |
| Anything else | any picture | none | Temperatures can be *estimated* from colours, clearly labelled |

Always use the original file from the camera app. Messengers, photo apps and screenshots re-encode the picture and throw the thermal data away.

## Using it

1. Open the app and drop one or more images on it. Pasting and the **Open** button work too. **Try the demo image** loads a real Fluke TC01A picture if you have no file at hand.
2. Pick a palette on the right. Drag the ends of the scale bar to narrow or widen the temperature range, type exact limits, or press **Auto**.
3. Pick a tool in the toolbar and click or drag on the image. Measurements appear in the list with their readings.
4. **Export** gives you an annotated PNG, a video frame, CSV files or a PDF report.

### Features

- **Loading**: drag and drop, paste, file picker; several files at once with a filmstrip.
- **Readout**: temperature under the cursor, automatic hot and cold spot markers.
- **Palettes**: Iron, White hot, Black hot, Rainbow, Inferno, Magma, Turbo, Cividis; invert; histogram-equalised colour mode; optional own colours for everything above and below the range.
- **Scale bar**: draggable ends, drag the window to shift it, scroll to zoom the range, typed values, Auto, fit range to the selected measurement, histogram beside the bar.
- **Measurements**: spots, lines with a temperature profile plot, rectangles, ellipses, polygons and magic-wand areas with min / max / average; differences between two measurements.
- **Object parameters**: emissivity and reflected temperature for the whole image and per measurement.
- **Isotherms / alarms**: highlight everything above, below or between thresholds.
- **View**: °C / °F / K, rotate, flip, crop, smooth or true-pixel display, zoom and pan.
- **Undo / redo**, and measurements are remembered per file between visits (in this browser only).
- **FLIR photo blend**: mix the thermal image with the embedded visible-light photo, using the alignment stored in the file.
- **Several images**: apply one palette and range to all, side-by-side comparison with a locked scale, difference image (A − B), trend of one area across a sequence.
- **Export**: annotated PNG, copy to clipboard, 1920 × 1080 and 3840 × 2160 video frames with optional transparent background, the scale bar alone as a transparent PNG, per-pixel temperatures as CSV, measurements as CSV, line profile CSV, PDF report, all open images as a ZIP.
- **3D surface view** of the temperatures.

### Keyboard

| Keys | Action |
| --- | --- |
| `V` `S` `L` `R` `E` `P` `W` `C` | Select, spot, line, rectangle, ellipse, polygon, magic wand, crop |
| `A` / `F` | Auto range / fit range to the selected measurement |
| `Ctrl/⌘ Z`, `Ctrl/⌘ Shift Z` | Undo, redo |
| `Delete` | Remove the selected measurement |
| `←` `→` | Previous / next image |
| scroll, drag, `0` | Zoom, pan, fit to window |
| `Ctrl/⌘ C`, `Ctrl/⌘ E`, `O` | Copy image, export, open files |
| `Esc` | Cancel the current tool or dialog |

## Limitations

- **Resolution is the sensor's.** Fluke TC01A: 256 × 192. infiRay T3: 384 × 288. FLIR ONE Pro: 160 × 120, which the camera upscales to 640 × 480. The tool cannot add detail.
- **Narrowing the range only redistributes colour** over the data that was captured. Fluke files step in 0.0625 K, so narrow ranges show banding. The scale bar warns when fewer than about 100 levels are left.
- **Recolouring does not improve the camera's absolute accuracy**, and saturated pixels cannot be recovered. Readings outside the range a FLIR camera says it is calibrated for are flagged.
- **Emissivity matters.** Readings on shiny or low-emissivity surfaces depend strongly on emissivity and reflected temperature. The material presets are typical values, not exact ones.
- **All formats are reverse-engineered** and may break with app or firmware updates. Other camera models are untested.
- **Re-encoded files lose the embedded data.** Temperatures estimated from colours are rough guesses, thrown off by JPEG compression, overlays and logos.
- **Not affiliated** with Fluke, FLIR or infiRay, and not a calibrated measuring instrument. Product names are used only to describe compatibility.

## Privacy

- No backend, no analytics, no external requests. A content security policy restricts the page to its own origin.
- Camera files can contain personal data. Fluke iSee files hold the camera serial number, a place name and, when the phone had a fix, a **GPS position** (in the binary footer). FLIR files hold the camera serial number and may hold GPS in EXIF. infiRay files hold the module serial number.
- The app lists these under **File info** marked as *private* and hides the values until you ask for them.
- **Strip private metadata** is on by default. Exports are drawn fresh, so nothing from the original file leaks into them; with the option on, private fields are also kept out of PNG text fields, CSV files and the PDF report.
- Measurements and settings are stored in this browser's local storage, keyed by a hash of the file. Nothing else is stored.

## How it handles the data

These are the decisions built into the tool, so you know what a number means.

- A **spot** reads exactly one pixel. An **area** covers every pixel whose centre lies inside the shape. A **line** reads the pixels under it without interpolation.
- **Fit range to selection** sets the scale to exactly the minimum and maximum of the measurement.
- **Smooth** display interpolates the coloured picture between sensor pixels; it does not change any reading. **True pixels** shows the data as stored.
- **Histogram equalisation** uses a clipped (plateau) histogram so that large uniform areas do not take the whole palette. The scale bar becomes non-linear in this mode.
- **Emissivity** can be changed after capture because the Fluke and FLIR files store the signal before correction (see the format notes). infiRay files store the temperatures the camera computed, so there its emissivity is only reported; estimated images cannot be re-corrected either.
- **Rotate, flip and crop** move measurements with the picture. A crop that cuts through an area measures only what is left of it.
- **Difference images** use A's pixel grid; B is stretched (nearest pixel) when the sizes differ.
- **Trend** measures the same position in every open image of the same size, ordered by capture time.
- **Undo** covers measurements, range, palette, emissivity, orientation and crop.
- **Estimation from colours** scales the picture down to at most 640 pixels and maps each colour to the nearest palette colour between the two limits you enter.
- The Fluke app's own min/max record is taken a pixel or so away from the true extremes of the stored frame, so SousVision's image minimum and maximum can differ from the app's by up to about 0.3 K while individual pixels agree.

## File format notes

All formats were reverse-engineered from sample files. The FLIR parser was written with the public [ExifTool FLIR tag documentation](https://exiftool.org/TagNames/FLIR.html) as a reference; no code was copied. For infiRay the offsets below come from the files themselves; the meaning of the calibration floats and the camera's own conversion were checked against [IR-Py-Thermal](https://github.com/diminDDL/IR-Py-Thermal) (GPL-3.0), which documents the same camera family on its UVC stream, and against [OpenRMH-IRCAM](https://github.com/Cyclotronic/OpenRMH-IRCAM) (MIT), which describes the same conversion independently but does not read these app files. Neither contributed code to SousVision; the infiRay parser reads no more than the offsets listed here.

### Fluke TC01A (iSee app)

An ordinary JPEG (1080 × 1440, scale bar and logo baked in) followed by a trailer after the JPEG end marker. The end is found by walking the JPEG segments, because `FF D9` also occurs inside the trailer.

| Part | Content |
| --- | --- |
| u32 LE | version (2) |
| u32 LE + bytes | length, then UTF-8 JSON of about 600 KB |
| u32 LE + bytes | length, then a second JSON (`HT_target` / `LT_target`, all zeros) |
| 190 bytes | binary footer |

- `temperatureDataJson` is a string holding a JSON array of 98,304 signed bytes. Read as uint16 LE they are 192 × 256 values, row-major, in the JPEG's orientation. `Kelvin = raw / 64`; values are multiples of 4, so the real step is 1/16 K.
- The values are apparent temperatures, **not** emissivity-corrected. The app's displayed value is reproduced by `T_obj = ((T⁴ − (1 − ε) · T_refl⁴) / ε)^¼`.
- Footer: 8 zero bytes, u32 JPEG length, u16 `1`, u16 JPEG width, u16 JPEG height, 14-character timestamp, f32 emissivity, f32 reflected temperature in °C, space-padded strings for make (offset 50) and model (offset 82), then two float64 values at offsets 146 and 154 holding longitude and latitude.
- The footer stores the JPEG's size, not the sensor's. The sensor size is derived from the number of values and the JPEG's aspect ratio.
- Other JSON keys include `minMaxTempDataString`, `highTemp`, `lowTemp` (empty in some files), `paletteSaveInfo`, `distance`, `grayArrayGson` (8-bit preview), `sn` and `province` (private).

### infiRay T3 (Xtherm app)

The app saves a **PNG with a `.jpg` extension** — the extension is a lie, the bytes are a PNG — and appends a fixed 1 535 212-byte blob after the `IEND` chunk. The blob start is found by walking the PNG chunk table, not by searching for the `IEND` bytes, which occur inside the blob too; a JPEG would be walked by segments.

| Offset | Content |
| --- | --- |
| 0 | uint16 LE raw frame, 384 × 288 sensor counts (221 184 bytes) |
| +221 184 | frame statistics: hot and cold count with the pixel each was found at, average, centre count |
| +223 488 | camera block: `cal_00`, shutter and detector temperature codes, `cal_01…cal_05` at +6, then the settings in force — correction +26, reflected temperature +30, ambient +34, humidity +38, **emissivity +42**, distance +46 — and the strings firmware +48, serial +64, module +80 |
| +224 266 | u8 flag, f32 max, f32 min, f32 centre, `char[14]` timestamp. The three values are the camera's readings rounded to 0.1 °C and can differ from the matrix by up to ~0.6 K. |
| +224 293 | **float32 LE temperature matrix in °C**, 384 × 288, row-major, landscape |
| … | zero padding (11 non-zero bytes in 868 374) |
| end − 177 | footer: magic `InfIRaY`, module name `char[32]`, serial `char[32]`, 3 per-file bytes, 17-byte app signature |

- The parser locates the header through its 14-digit timestamp and checks the matrix against the header's min/max, so a shifted layout in a future app version is reported instead of read as nonsense.
- The blob stores no width or height. The sensor size is the one from a fixed list (384 × 288, 256 × 192, 512 × 384, 640 × 512, 320 × 240, 160 × 120, 128 × 96) whose pixel count matches the matrix and whose values fit the header's min/max. The frame is landscape; the app shows it rotated.
- The camera's own conversion can be rebuilt from the file: `cal_00`, the shutter and detector codes, `cal_01…cal_05` and the settings above are all it takes, and doing so reproduces the stored matrix to a few thousandths of a kelvin on our samples. SousVision deliberately does not do this.
- **The camera's own °C matrix is the signal**, so emissivity and reflected temperature are reported as stored but cannot be re-applied. Re-deriving temperatures would only duplicate what the file already holds, and in one of three reference files the raw frame and the matrix are demonstrably not the same instant, so the raw path is not always the same picture.
- **Where the app comes from**: Xtherm is distributed by the module maker, not through Google Play — the vendor site is [xinfiray.online](http://xinfiray.online/), with a direct APK download ([XthermNew_release_v6.9.250714.apk](http://coss.xinfiray.cn/apk/XthermNew_release_v6.9.250714.apk)). Camera modules are sold under many brand names; the app that ships with them writes the format above.
- The PNG is the palette-rendered thermal picture, not a visible-light photo, so there is no photo blend for these files.
- Not decoded: the palette and the annotation data, the header's flag byte, three statistics fields, and the per-file bytes in the footer. The 20-byte footer tail is **not** a checksum — SHA-1, MD5, CRC32, Adler32 and byte sums over every plausible range were checked against it.
- Other infiRay-family formats keep the same data somewhere else: JPEG `APP` markers ([Thermal-Master-P2-Extractor](https://github.com/greg-randall/Thermal-Master-P2-Extractor)) or the `.irg` container ([thermview](https://github.com/v0l/thermview)). Both are documented for their own containers, not for this one, and no public reader for this variant was found.

### FLIR radiometric JPEG

APP1 segments starting with `FLIR\0`: byte 6 is the segment index, byte 7 the last index, payload from byte 8. Concatenated in index order they form an "FFF" blob.

- Header: `FFF\0`, 16 bytes creator, u32 version at 20, u32 index offset at 24, u32 record count at 28. Byte order varies; it is detected by the version being 100–199.
- Index entries are 32 bytes: u16 type, u16 subtype, u32 version, u32 id, u32 offset, u32 length.
- **Record 0x01, raw data**: width u16 at 2, height u16 at 4, data at +32 as a 16-bit greyscale PNG whose samples are byte-swapped. It is decoded with a small built-in PNG decoder, since a canvas would truncate to 8 bits.
- **Record 0x20, camera info** (little-endian): emissivity 0x20, distance 0x24, reflected temperature 0x28, atmospheric temperature 0x2C, IR window temperature 0x30, IR window transmission 0x34, relative humidity 0x3C, Planck R1 0x58, B 0x5C, F 0x60, atmospheric constants from 0x70, calibrated range max/min 0x90/0x94, model string 0xD4, serial 0x104, Planck O (i32) 0x308, Planck R2 0x30C.
- **Record 0x0E**: embedded visible-light JPEG at +32. **Record 0x2A**: alignment (f32 scale, i16 offset X, i16 offset Y, in photo pixels from the photo's centre).
- Conversion, with `planck(T) = R1 / (R2 · (exp(B / T) − F)) − O`:

  ```
  obj = S / ε / τa / τw
        − (1 − ε) / ε · planck(T_refl)
        − (1 − τa) / (ε · τa) · planck(T_atm)
        − (1 − τw) / (ε · τa · τw) · planck(T_window)
  T   = B / ln(R1 / (R2 · (obj + O)) + F)
  ```

  The window term is essential for the FLIR ONE (τw = 0.8): without it a 58 °C spot reads 52 °C. τa is the standard atmospheric transmission from distance, humidity and the five constants.
- Not decoded: record 0x21 (the spot measurements placed in the FLIR app) and record 0x22 (palette).

## Development

Requires Node.js 24 or newer.

```sh
npm install
npm run dev        # development server
npm test           # unit tests
npm run check      # type check
npm run build      # production build in dist/
npm run licenses   # licence check of shipped dependencies
```

### Architecture

A static, client-side app: Vite, TypeScript and Svelte 5, Canvas 2D for the image, an SVG overlay for measurements, WebGL 2 for the 3D view.

- [src/lib/core/](src/lib/core/) – the internal model and all the maths: radiometry, palettes, rendering, transforms, measurement statistics. No DOM, fully unit-tested.
- [src/lib/parsers/](src/lib/parsers/) – one plugin per file format. Each turns a file into the common `ThermalImage` (signal array, a radiometry model that converts it to Kelvin, metadata, optional visible photo). To support another camera, add a plugin and register it in [src/lib/parsers/index.ts](src/lib/parsers/index.ts).
- [src/lib/state/](src/lib/state/) – app state, undo history and per-file storage.
- [src/lib/export/](src/lib/export/) – PNG / CSV / ZIP export and a small PDF writer.
- [src/lib/components/](src/lib/components/) – the user interface.
- [src/lib/demo/](src/lib/demo/) – builders for synthetic files in both formats, used by the tests.
- [src/assets/demo/](src/assets/demo/) – the demo image, a real Fluke TC01A file whose serial number, place name and GPS position were blanked.

Input files are treated as untrusted: all reads are bounds-checked, sizes are limited, the PNG inflater refuses to produce more than the header claims, and the parsers are fuzzed in the tests.

### Tests and sample files

Real camera files contain personal data and are **not** in this repository, apart from the demo image, whose private fields were blanked. `samples/` is git-ignored.

- Without samples, the tests build synthetic Fluke, FLIR and infiRay files that follow the documented layouts and run the real parsers on them, and check the demo image against the camera's own readings. This is what CI does.
- With your own files in `samples/`, extra tests check them. The golden values in [tests/parsers.test.ts](tests/parsers.test.ts) refer to the author's files and are skipped when those are absent.

Browser checks drive the built app through every feature with Playwright:

```sh
npm run dev                # in one terminal
npm run e2e                # in another; uses the installed Chrome
```

Screenshots and exported files land in `e2e/screenshots/` (git-ignored). Set `SV_SYNTHETIC=1` to run on the demo image only, `SV_CHANNEL=` to use a Playwright-managed Chromium, and `SV_URL` to test another address such as `vite preview`. `e2e/offline.mjs` checks the offline PWA and the phone layout against a production build.

### Deployment

The app is static files, served on Cloudflare by a Worker that has no script of its own ([wrangler.jsonc](wrangler.jsonc)). [public/_headers](public/_headers) sets the security headers and caching.

- **From the command line:** `npx wrangler login` once, then `npm run deploy`, which builds and uploads `dist/`.
- **On every push:** in the Cloudflare dashboard, go to *Workers & Pages → Create → Import a repository*, pick this repository and keep the defaults: build command `npm run build`, deploy command `npx wrangler deploy`. Pushes to `main` then go live, and other branches get preview URLs.

The "Source code" link in the app, which the AGPL asks for, comes from `repository` in [package.json](package.json). Set `VITE_REPO_URL` at build time to point it elsewhere. The build uses relative paths, so `dist/` also works from any subfolder on another static host.

## Licence

SousVision is free software under the [GNU Affero General Public License v3.0 or later](LICENSE). If you run a modified version for others, the AGPL asks you to offer them its source.

Code that ships in the app: Svelte, fflate and workbox-window, all MIT. Colour maps: Inferno and Magma (CC0), Cividis (Nuñez et al., as distributed with matplotlib), Turbo (Apache-2.0); Iron and Rainbow are generic gradients defined in this project. Build tools are MIT, ISC, BSD or Apache-2.0, with one exception: `lightningcss` (MPL-2.0), which Vite uses for CSS minification at build time and which is not part of the app.

Fluke, FLIR and infiRay are trademarks of their owners. This project is not affiliated with or endorsed by any of them and uses no vendor logos or code.
